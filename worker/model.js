const names = {
  2132366782:'Meridian',2128890971:'Red Bison',2129512182:'2× CR',2130360103:'2× REP',
  2129263795:'Workshop Club',2133972474:'Victory Pass Gold',
  3747706123:'500 CR',3747706760:'1,500 CR',3747706959:'3,500 CR',
  3749427305:'Pocket CR',3749427720:'Launch Kit',3749427947:'Pit Kit',
  3749428271:'Mentor',3749428390:'Full Crew',3752636911:'Apex Livery Pack',3752637365:'Infinite Run'
}
export const empty = () => ({
  jobs:{},samples:[],recent:[],lastBeat:0,settings:{sales:true,ccu:true,threshold:15},
  day:'',peak:0,count:0,dayRobux:0
})
const int=(n,a,b)=>Number.isSafeInteger(n)&&n>=a&&n<=b
export function validEvent(e){
  if(e?.type==='beat') return typeof e.job==='string' && /^[0-9a-f-]{16,64}$/i.test(e.job)
    && int(e.players,0,2000) && int(e.seq,1,1e10)
  return (e?.type==='pass'||e?.type==='product') && int(e.item,1,Number.MAX_SAFE_INTEGER)
    && typeof e.id==='string' && /^[a-zA-Z0-9_.:-]{6,150}$/.test(e.id)
    && (e.amount==null||int(e.amount,0,1e10))
}
export function configure(s,body){
  if(typeof body?.sales!=='boolean'||typeof body.ccu!=='boolean'||!int(body.threshold,1,1000000)) return false
  s.settings={sales:body.sales,ccu:body.ccu,threshold:body.threshold}
  return true
}
function prune(s,now){
  let total=0
  for(const [key,job] of Object.entries(s.jobs)){
    if(now-job.time>95000)delete s.jobs[key]
    else total+=job.players
  }
  const day=new Date(now).toISOString().slice(0,10)
  if(s.day!==day){s.peak=total;s.day=day;s.count=s.dayRobux=0}
  return total
}
export function snapshot(s,now){
  const connected=prune(s,now)
  const bridge=!!s.lastBeat&&now-s.lastBeat<=95000
  const publicCCU=!bridge&&!!s.publicAt&&now-s.publicAt<=175000
  const ccu=publicCCU?s.publicPlayers:connected
  return {ccu,lastBeat:s.lastBeat,live:bridge||publicCCU,bridge,source:bridge?'servers':publicCCU?'roblox':'waiting',
    lastSample:bridge?s.lastBeat:s.publicAt||s.lastBeat,
    servers:publicCCU?s.publicServers??null:Object.values(s.jobs).filter(j=>j.players>0).length,
    partial:publicCCU&&s.publicPartial===true,
    samples:s.samples.filter(row=>now-row[0]<3600000),recent:s.recent,settings:s.settings,
    count:s.count,dayRobux:s.dayRobux,peak:s.peak}
}
// This runs serially in one Durable Object. Each server reports its own population.
export function apply(s,e,now){
  const current=snapshot(s,now)
  const alert={at:now,type:e.type,id:crypto.randomUUID()}
  if(e.type==='beat'||e.type==='public'){
    if(e.type==='public'){
      if(current.bridge||!int(e.players,0,100000000)||now<=(s.publicAt||0))return
      s.publicAt=now;s.publicPlayers=e.players
      s.publicServers=int(e.servers,0,1000000)?e.servers:null
      s.publicPartial=!!e.partial
    }else{
      const prior=s.jobs[e.job]
      if(prior&&prior.seq>=e.seq)return
      s.jobs[e.job]={players:e.players,seq:e.seq,time:now}
      s.lastBeat=now
    }
    const n=snapshot(s,now).ccu
    s.peak=Math.max(s.peak,n)
    const bucket=Math.floor(now/60000)*60000
    if(s.samples.at(-1)?.[0]===bucket)s.samples.at(-1)[1]=Math.max(n,s.samples.at(-1)[1])
    else s.samples.push([bucket,n])
    if(s.samples.length>60)s.samples.shift()
    if(e.type==='public'&&!current.live)return
    if(!(s.settings.ccu&&current.ccu<s.settings.threshold&&n>=s.settings.threshold))return
    alert.type='ccu';alert.title=n+' playing now';alert.body='Duskline reached your '+s.settings.threshold+' CCU target.'
  } else {
    s.count++
    const amount=e.type==='product'?e.amount:null
    if(amount!=null)s.dayRobux+=amount
    alert.title=names[e.item]||('Item '+e.item)
    alert.body=e.type==='pass'?'Game pass sold':'Developer product sold'+(amount==null?'':' · '+amount+' Robux')
  }
  s.recent.unshift(alert)
  s.recent.length=Math.min(40,s.recent.length)
  if(alert.type==='ccu'||s.settings.sales)return alert
}
