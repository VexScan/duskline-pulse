import {DurableObject} from 'cloudflare:workers'
import {empty,apply,validEvent,snapshot,configure} from './model.js'
import {send,validSub,createKeys} from './push.js'

const reply=(data,code=200)=>Response.json(data,{status:code,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}})
const error=(message,code=400)=>reply({error:message},code)
const routes=['status','settings','subscribe','remove','test','ingest']
const enc=new TextEncoder()
async function hash(input){
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',enc.encode(input))),x=>x.toString(16).padStart(2,'0')).join('')
}
export default {
  async fetch(req,env){
    const url=new URL(req.url)
    if(!url.pathname.startsWith('/api/'))return env.ASSETS.fetch(req)
    const origin=req.headers.get('Origin')
    if(origin&&origin!==url.origin&&origin!=='https://vexscan.github.io')return error('Origin denied',403)
    const route=url.pathname.slice(5)
    const response=async()=>{
      if(req.method==='OPTIONS')return new Response(null,{status:204})
      if(!routes.includes(route)||req.method!=='POST')return error('Unknown action',404)
      const key=route==='ingest'?env.GAME_KEY:env.OWNER_KEY
      if(!key||key.length<24||env.GAME_KEY===env.OWNER_KEY)return error('Set distinct secrets of at least 24 characters in the Worker settings.',503)
      const provided=req.headers.get('Authorization')||''
      if(!crypto.subtle.timingSafeEqual(enc.encode(await hash(provided)),enc.encode(await hash('Bearer '+key))))return error('Check your connection key.',401)
      if(!req.headers.get('Content-Type')?.startsWith('application/json')||Number(req.headers.get('Content-Length'))>6000)return error('Invalid body')
      const raw=await req.text()
      if(raw.length>6000)return error('Body too large',413)
      let payload
      try{payload=JSON.parse(raw)}catch{return error('Invalid request')}
      if(!payload||typeof payload!=='object')return error('Invalid request')
      const id=env.PULSE.idFromName('duskline')
      return env.PULSE.get(id).fetch('https://pulse/'+route,{method:'POST',body:raw})
    }
    let res
    try{res=await response()}catch{res=error('Monitor temporarily unavailable.',503)}
    const out=new Response(res.body,res)
    if(origin){
      out.headers.set('Access-Control-Allow-Origin',origin)
      out.headers.set('Access-Control-Allow-Methods','POST, OPTIONS')
      out.headers.set('Access-Control-Allow-Headers','Authorization, Content-Type')
      out.headers.set('Vary','Origin')
    }
    return out
  }
}

export class Pulse extends DurableObject {
  constructor(ctx,env){
    super(ctx,env)
    this.sql=ctx.storage.sql
    ctx.blockConcurrencyWhile(async()=>{
      this.exec('CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, value TEXT NOT NULL)')
      this.exec('CREATE TABLE IF NOT EXISTS receipts (id TEXT PRIMARY KEY, t INTEGER NOT NULL)')
      this.exec('CREATE TABLE IF NOT EXISTS pending (id TEXT PRIMARY KEY, data TEXT, tries INTEGER)')
      if(!this.load('keys'))this.store('keys',await createKeys())
    })
  }
  exec(sql,...args){return this.sql.exec(sql,...args).toArray()}
  store(k,v){this.exec('INSERT OR REPLACE INTO kv VALUES(?,?)',k,JSON.stringify(v))}
  load(k){return JSON.parse(this.exec('SELECT value FROM kv WHERE k=?',k)[0]?.value??'null')}
  async fetch(req){
    const route=new URL(req.url).pathname.slice(1), p=await req.json()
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
        alert=apply(state,p,now)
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
    return reply({...snapshot(state,now),publicKey:keys.publicKey,gameConfigured:!!this.env.GAME_KEY&&this.env.GAME_KEY.length>=24,
      active:!!active&&p.endpoint===active.endpoint,paired:!!active})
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
