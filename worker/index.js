import {DurableObject} from 'cloudflare:workers'
import {empty,apply,validEvent,snapshot,configure} from './model.js'
import {send,validSub,createKeys} from './push.js'

const reply=(data,code=200)=>Response.json(data,{status:code,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}})
const error=(message,code=400)=>reply({error:message},code)
const routes=['status','settings','subscribe','remove','test','ingest','remember','logout']
const pagesOrigin='https://vexscan.github.io'
const ttl=400*86400
const sessionName=pages=>pages?'__Host-dusklinePages':'__Host-duskline'
function sessionCookie(pages,id=''){
  const policy=pages?'SameSite=None; Partitioned':'SameSite=Strict'
  return sessionName(pages)+'='+id+'; Path=/; HttpOnly; Secure; '+policy+'; Max-Age='+(id?ttl:0)
}
const enc=new TextEncoder()
const ranges=new Map([['1h',[60,1]],['12h',[720,3]],['1d',[1440,5]],['1w',[10080,30]]])
const minute=60000
async function publicServers(){
  let cursor='',count=0
  // Use occupied public instances only. No server IDs or player tokens are stored.
  for(let page=0;page<5;page++){
    const url=new URL('https://games.roblox.com/v1/games/123549480216251/servers/Public?sortOrder=Asc&excludeFullGames=false&limit=100')
    if(cursor)url.searchParams.set('cursor',cursor)
    const res=await fetch(url,{redirect:'manual',signal:AbortSignal.timeout(3500)})
    if(!res.ok)throw Error('No public server list')
    const body=await res.json()
    if(!Array.isArray(body.data)||body.data.some(r=>!Number.isInteger(r.playing)))throw Error('Bad server list')
    count+=body.data.filter(r=>r.playing>0).length
    cursor=body.nextPageCursor
    if(!cursor)return {servers:count,partial:false}
  }
  return {servers:count,partial:true}
}
async function hash(input){
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',enc.encode(input))),x=>x.toString(16).padStart(2,'0')).join('')
}
export default {
  async scheduled(event,env){
    const worker=env.PULSE.get(env.PULSE.idFromName('duskline'))
    const response=await worker.fetch('https://pulse/poll',{method:'POST',body:'{}'})
    if(!response.ok)throw Error('Roblox polling failed')
  },
  async fetch(req,env){
    const url=new URL(req.url)
    if(!url.pathname.startsWith('/api/'))return env.ASSETS.fetch(req)
    const origin=req.headers.get('Origin')
    const pages=origin===pagesOrigin
    if(origin&&origin!==url.origin&&!pages)return error('Origin denied',403)
    const cookieName=sessionName(pages)
    const cookie=origin&&req.headers.get('Cookie')?.split(';').map(c=>c.trim()).find(c=>c.startsWith(cookieName+'='))?.slice(cookieName.length+1)
    let viaCookie=false
    const route=url.pathname.slice(5)
    const response=async()=>{
      if(req.method==='OPTIONS')return new Response(null,{status:204})
      if(!routes.includes(route)||req.method!=='POST')return error('Unknown action',404)
      const key=route==='ingest'?env.GAME_KEY:env.OWNER_KEY
      if(!key||key.length<24||env.GAME_KEY===env.OWNER_KEY)return error('Set distinct secrets of at least 24 characters in the Worker settings.',503)
      const provided=req.headers.get('Authorization')||''
      const authenticated=crypto.subtle.timingSafeEqual(enc.encode(await hash(provided)),enc.encode(await hash('Bearer '+key)))
      if((route==='remember'||route==='logout')&&!origin)return error('A trusted browser origin is required.',403)
      const headers={}
      if(pages)headers['X-Pages']='1'
      if(!authenticated){
        if(provided||route==='ingest'||route==='remember'||!cookie||!/^[a-f0-9-]{72}$/.test(cookie))return error('Check your owner key.',401)
        headers['X-Session']=await hash(key+':'+(pages?'pages:':'')+cookie)
        viaCookie=true
      }
      if(!req.headers.get('Content-Type')?.startsWith('application/json')||Number(req.headers.get('Content-Length'))>6000)return error('Invalid body')
      const raw=await req.text()
      if(raw.length>6000)return error('Body too large',413)
      let payload
      try{payload=JSON.parse(raw)}catch{return error('Invalid request')}
      if(!payload||typeof payload!=='object')return error('Invalid request')
      const id=env.PULSE.idFromName('duskline')
      return env.PULSE.get(id).fetch('https://pulse/'+route,{method:'POST',body:raw,headers})
    }
    let res
    try{res=await response()}catch{res=error('Monitor temporarily unavailable.',503)}
    const out=new Response(res.body,res)
    if(origin&&req.method==='POST'&&cookie){
      if(route==='logout'||(viaCookie&&res.status===401))out.headers.set('Set-Cookie',sessionCookie(pages))
      else if(viaCookie&&route==='status'&&res.ok)out.headers.set('Set-Cookie',sessionCookie(pages,cookie))
    }
    if(origin){
      out.headers.set('Access-Control-Allow-Origin',origin)
      out.headers.set('Access-Control-Allow-Credentials','true')
      out.headers.set('Access-Control-Allow-Methods','POST, OPTIONS')
      out.headers.set('Access-Control-Allow-Headers','Authorization, Content-Type')
      out.headers.set('Vary','Origin')
    }
    return out
  }
}

export class Pulse extends DurableObject {
  polling=null
  constructor(ctx,env){
    super(ctx,env)
    this.sql=ctx.storage.sql
    ctx.blockConcurrencyWhile(async()=>{
      this.exec('CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, value TEXT NOT NULL)')
      this.exec('CREATE TABLE IF NOT EXISTS receipts (id TEXT PRIMARY KEY, t INTEGER NOT NULL)')
      this.exec('CREATE TABLE IF NOT EXISTS pending (id TEXT PRIMARY KEY, data TEXT, tries INTEGER)')
      this.exec('CREATE TABLE IF NOT EXISTS readings (span INTEGER, bucket INTEGER, peak INTEGER, observed INTEGER, PRIMARY KEY(span,bucket)) WITHOUT ROWID')
      if(!this.load('historyV1')){
        this.ctx.storage.transactionSync(()=>{
          const now=Date.now()
          for(const [t,v] of this.load('state')?.samples||[])if(t>=now-10080*minute)this.record(t,v)
          this.store('historyV1',true)
        })
      }
      if(!this.load('keys'))this.store('keys',await createKeys())
    })
  }
  exec(sql,...args){return this.sql.exec(sql,...args).toArray()}
  store(k,v){this.exec('INSERT OR REPLACE INTO kv VALUES(?,?)',k,JSON.stringify(v))}
  load(k){return JSON.parse(this.exec('SELECT value FROM kv WHERE k=?',k)[0]?.value??'null')}
  record(t,n){
    for(const [duration,span] of ranges.values()){
      const bucket=Math.floor(t/(minute*span))*minute*span
      this.exec('INSERT INTO readings VALUES(?,?,?,?) ON CONFLICT(span,bucket) DO UPDATE SET peak=excluded.peak,observed=excluded.observed WHERE excluded.peak>readings.peak',span,bucket,n,t)
      if(t-this.cleaned<3600000)continue
      this.exec('DELETE FROM readings WHERE span=? AND bucket<?',span,bucket-duration*minute)
    }
    if(!this.cleaned||t-this.cleaned>=3600000)this.cleaned=t
  }
  history(requested,now){
    const range=ranges.has(requested)?requested:'1h'
    const [duration,span]=ranges.get(range)
    const from=now-duration*minute
    const points=this.exec('SELECT observed,peak FROM readings WHERE span=? AND bucket>=? AND observed>=? ORDER BY bucket',span,from-span*minute,from)
    return {range,minutes:duration,bin:span,points:points.map(r=>[r.observed,r.peak])}
  }
  async poll(){
    if(this.polling)return this.polling
    const now=Date.now(),s=this.load('state')||empty()
    if(snapshot(s,now).bridge||now-(s.publicAt||0)<48000||now-(this.lastAttempt||0)<15000)return
    this.lastAttempt=now
    this.polling=(async()=>{
      const [res,servers]=await Promise.all([
        fetch('https://games.roblox.com/v1/games?universeIds=10788984436',{
          headers:{Accept:'application/json'},redirect:'manual',signal:AbortSignal.timeout(5200)}),
        publicServers().catch(()=>({servers:null}))
      ])
      if(!res.ok)throw Error('Roblox unavailable')
      const game=(await res.json()).data?.find(g=>g.id===10788984436)
      if(!Number.isSafeInteger(game?.playing)||game.playing<0)throw Error('Missing player total')
      const state=this.load('state')||empty(),time=Date.now()
      if(snapshot(state,time).bridge)return
      const alert=apply(state,{type:'public',players:game.playing,...servers},time)
      const phone=this.load('phone')
      this.ctx.storage.transactionSync(()=>{
        this.store('state',state)
        this.record(time,game.playing)
        if(alert&&phone)this.exec('INSERT INTO pending VALUES(?,?,0)',alert.id,JSON.stringify(alert))
      })
      if(alert&&phone){
        await this.ctx.storage.setAlarm(time+15000)
        this.ctx.waitUntil(this.deliver(alert,phone,this.load('keys'),0))
      }
    })()
    try{await this.polling}finally{this.polling=null}
  }
  async fetch(req){
    const route=new URL(req.url).pathname.slice(1), p=await req.json()
    const pages=req.headers.get('X-Pages')==='1'
    const sid=req.headers.get('X-Session')
    const valid=()=>!sid||(this.load('sessions')||[]).some(s=>s.id===sid&&Date.now()<s.until)
    if(!valid())return error('Sign in again to connect this device.',401)
    if(route==='logout'){
      if(sid)this.store('sessions',(this.load('sessions')||[]).filter(s=>s.id!==sid))
      return reply({ok:true})
    }
    if(route==='status'||route==='poll'||route==='remember'){
      try{await this.poll()}catch{if(route==='poll')return error('No public sample',503)}
      if(route==='poll')return reply({ok:true})
      if(!valid())return error('Device signed out.',401)
      if(sid&&route==='status'){
        const all=this.load('sessions')||[]
        const current=all.find(s=>s.id===sid)
        // Extend the inactivity window, without writing on every dashboard poll.
        if(current&&current.until<Date.now()+(ttl-86400)*1000){
          current.until=Date.now()+ttl*1000
          this.store('sessions',all)
        }
      }
    }
    let issued
    if(route==='remember'){
      issued=crypto.randomUUID()+crypto.randomUUID()
      const id=await hash(this.env.OWNER_KEY+':'+(pages?'pages:':'')+issued)
      const kept=(this.load('sessions')||[]).filter(s=>s.until>Date.now()).sort((a,b)=>a.until-b.until).slice(-63)
      this.store('sessions',[...kept,{id,until:Date.now()+ttl*1000}])
    }
    if(route==='ingest'&&!validEvent(p))return error('Invalid event')
    const eventId=route==='ingest'&&p.type!=='beat'?await hash(p.type+':'+p.id):null
    const now=Date.now(),state=this.load('state')||empty(),keys=this.load('keys'),sub=this.load('phone')
    if(route==='ingest'){
      let alert
      this.ctx.storage.transactionSync(()=>{
        if(eventId){
          if(this.exec('SELECT 1 FROM receipts WHERE id=?',eventId).length)return
          this.exec('INSERT INTO receipts VALUES(?,?)',eventId,now)
          if(state.day!==this.load('pruned')) {
            this.exec('DELETE FROM receipts WHERE t<?',now-30*86400000)
            this.store('pruned',state.day)
          }
        }
        const newBeat=p.type==='beat'&&(!state.jobs[p.job]||state.jobs[p.job].seq<p.seq||now-state.jobs[p.job].time>95000)
        alert=apply(state,p,now)
        if(newBeat)this.record(now,snapshot(state,now).ccu)
        this.store('state',state)
        if(alert&&sub)this.exec('INSERT INTO pending VALUES(?,?,0)',alert.id,JSON.stringify(alert))
      })
      if(alert&&sub){
        await this.ctx.storage.setAlarm(Date.now()+15000)
        this.ctx.waitUntil(this.deliver(alert,sub,keys,0))
      }
      return reply({ok:true})
    }
    if(route==='settings'){
      if(!configure(state,p))return error('Choose a whole number from 1 to 1,000,000.')
      this.store('state',state)
    }else if(route==='subscribe'){
      if(!validSub(p.subscription))return error('Invalid phone subscription.')
      this.store('phone',p.subscription)
    }else if(route==='remove'){
      if(sub&&p.endpoint===sub.endpoint)this.drop()
    }else if(route==='test'){
      if(!sub||p.endpoint!==sub.endpoint)return error('Enable alerts on this phone first.')
      const status=await send(keys,sub,{id:crypto.randomUUID(),type:'test',title:'Duskline Pulse',body:'Test received. Race control is ready.'})
      if(status===404||status===410)this.drop(sub)
      if(status<200||status>299)return error('Push service declined the test. Reconnect this phone.',502)
    }
    const active=this.load('phone')
    const result=reply({...snapshot(state,now),history:this.history(p.range,now),publicKey:keys.publicKey,gameConfigured:!!this.env.GAME_KEY&&this.env.GAME_KEY.length>=24,
      active:!!active&&p.endpoint===active.endpoint,paired:!!active})
    if(issued)result.headers.set('Set-Cookie',sessionCookie(pages,issued))
    return result
  }
  drop(sub){
    if(sub&&this.load('phone')?.endpoint!==sub.endpoint)return
    this.store('phone',null);this.exec('DELETE FROM pending')
  }
  async deliver(alert,sub,keys,tries){
    if(this.load('phone')?.endpoint!==sub.endpoint)return
    let status
    try{status=await send(keys,sub,alert)}catch{status=503}
    if(status===410||status===404)this.drop(sub)
    if((status>=200&&status<300)||tries>=3||Date.now()-alert.at>3600000)this.exec('DELETE FROM pending WHERE id=?',alert.id)
    else this.exec('UPDATE pending SET tries=tries+1 WHERE id=?',alert.id)
  }
  async alarm(){
    const sub=this.load('phone')
    if(!sub)return
    const keys=this.load('keys')
    const work=this.exec('SELECT * FROM pending LIMIT 4')
    await Promise.all(work.map(m=>this.deliver(JSON.parse(m.data),sub,keys,m.tries)))
    if(this.exec('SELECT 1 FROM pending LIMIT 1').length)await this.ctx.storage.setAlarm(Date.now()+30000)
  }
}
