'use strict'
const $=id=>document.getElementById(id)
const num=n=>Number(n).toLocaleString()
const hostPage=location.hostname.endsWith('.github.io')
const iphone=/iPad|iPhone|iPod/.test(navigator.userAgent)||navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1
const installed=matchMedia('(display-mode: standalone)').matches||navigator.standalone
function savedHost(){
  try{
    const url=new URL(localStorage.getItem('dusklineHost')||'')
    if(url.protocol==='https:'&&!url.port&&!url.username&&!url.password&&url.hostname.endsWith('.workers.dev'))return url.origin
  }catch{}
  return ''
}
let root=hostPage?savedHost():location.origin
let token='', reg, device, data, dirty=false, busy=false, installPrompt
const remembered=Symbol('saved session')
const timedSignal=()=>typeof AbortSignal.timeout==='function'?AbortSignal.timeout(14000):undefined
$('host').value=root
$('hostField').hidden=!hostPage
$('host').required=hostPage
$('remember').checked=!!installed
function sample(ccu){
  const n=Math.min(1000000,Math.max(1,Math.floor(Number($('target').value)||15)))
  $('sampleTitle').textContent=ccu?n+' playing now':'Victory Pass Gold'
  $('sampleText').textContent=ccu?'Duskline reached your '+n+' CCU target.':'Game pass sold'
  $('sampleCCU').setAttribute('aria-pressed',String(ccu))
  $('sampleSale').setAttribute('aria-pressed',String(!ccu))
  if(!matchMedia('(prefers-reduced-motion: reduce)').matches)document.querySelector('.sample').animate?.([{opacity:.35,transform:'translateY(-10px)'},{opacity:1,transform:'translateY(0)'}],{duration:240})
}
$('preview').onclick=()=>{$('samples').showModal();sample(false)}
$('sampleSale').onclick=()=>sample(false)
$('sampleCCU').onclick=()=>sample(true)
if('serviceWorker' in navigator){
  navigator.serviceWorker.register('./sw.js',{scope:'./'}).then(()=>navigator.serviceWorker.ready).then(async r=>{
    reg=r
    if(r.pushManager)device=await r.pushManager.getSubscription()
    if(token)refresh()
  }).catch(()=>message('This browser cannot start push notifications.',true))
}
window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();installPrompt=e})
$('install').onclick=async()=>{
  if(installPrompt){await installPrompt.prompt();installPrompt=null}
  else $('help').showModal()
}
for(const btn of document.querySelectorAll('.close'))btn.onclick=()=>btn.closest('dialog').close()
function message(text,failed=false){
  $('status').textContent=text
  $('status').classList.toggle('error',failed)
}
function note(msg=''){$('notice').textContent=msg;$('notice').hidden=!msg}
function setup(){
  $('problem').textContent=''
  $('setup').showModal()
}
$('connect').onclick=()=>token?refresh():setup()
const periods={'1h':[60,1,'1 hour'],'12h':[720,3,'12 hours'],'1d':[1440,5,'1 day'],'1w':[10080,30,'1 week']}
let range='1h',points=[],index=-1,viewVersion=0
const plot=$('plot'),tip=$('tooltip')
const fmt=new Intl.DateTimeFormat(undefined,{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'})
function hidePoint(){
  tip.hidden=$('probe').hidden=$('dot').hidden=true;index=-1
}
function readPoint(i){
  const p=points[i]
  if(!p)return hidePoint()
  index=i
  const when=fmt.format(p.t),label=num(p.value)+' CCU'
  plot.setAttribute('aria-valuenow',String(i))
  plot.setAttribute('aria-valuetext',label+' on '+when)
  $('tipValue').textContent=label;$('tipTime').textContent=when
  tip.hidden=$('probe').hidden=$('dot').hidden=false
  const x=p.x/600*plot.clientWidth
  $('dot').style.top=p.y/110*100+'%'
  $('dot').style.left=$('probe').style.left=x+'px'
  const left=x>plot.clientWidth/2?x-tip.offsetWidth-14:x+14
  tip.style.left=Math.max(0,Math.min(plot.clientWidth-tip.offsetWidth,left))+'px'
}
function inspectPoint(e){
  if(!points.length)return
  const rect=plot.getBoundingClientRect(),x=(e.clientX-rect.left)*600/rect.width
  let best=0
  for(let i=1;i<points.length;i++)if(Math.abs(points[i].x-x)<Math.abs(points[best].x-x))best=i
  readPoint(best)
}
plot.onpointermove=plot.onpointerdown=inspectPoint
plot.onpointerleave=e=>{if(e.pointerType!=='touch')hidePoint()}
plot.onblur=hidePoint
plot.onfocus=()=>{if(points.length&&index<0)readPoint(points.length-1)}
plot.onkeydown=e=>{
  if(e.key==='Escape')return hidePoint()
  const i=index<0?points.length-1:index
  const next={ArrowLeft:i-1,ArrowRight:i+1,Home:0,End:points.length-1}[e.key]
  if(next!==undefined&&points.length){e.preventDefault();readPoint(Math.min(points.length-1,Math.max(0,next)))}
}
document.addEventListener('pointerdown',e=>{if(!plot.contains(e.target))hidePoint()})
function graph(value){
  const [duration,bin,period]=periods[range]
  const samples=value?.history?.range===range?value.history.points:range==='1h'?value?.samples||[]:[]
  const now=Math.max(Date.now(),samples.at(-1)?.[0]||0)
  const high=Math.max(1,...samples.map(s=>s[1]))
  const selected=points[index]?.t
  hidePoint()
  points=samples.map(([t,v])=>({t,value:v,x:Math.max(4,596-(now-t)*592/(duration*60000)),y:101-v*89/high}))
  $('since').textContent=period+' ago'
  $('bucket').textContent=bin+' min peaks'
  $('noReadings').hidden=points.length>0
  $('noReadings').textContent=!value?'Connect to see history':value.history?.range!==range?'Loading history…':'No readings for this period'
  for(const b of $('ranges').children)b.setAttribute('aria-pressed',String(b.dataset.range===range))
  plot.setAttribute('aria-valuemax',String(Math.max(points.length-1,0)))
  plot.setAttribute('aria-valuenow',String(Math.max(points.length-1,0)))
  const end=points.at(-1)
  plot.setAttribute('aria-valuetext',end?num(end.value)+' CCU on '+fmt.format(end.t):'No history')
  const groups=[]
  for(const p of points){
    const last=groups.at(-1)?.at(-1),span=bin*60000
    if(!last||Math.floor(p.t/span)-Math.floor(last.t/span)>1)groups.push([])
    groups.at(-1).push(p)
  }
  let line='',area=''
  $('markers').replaceChildren()
  for(const g of groups){
    const path='M'+g.map(p=>p.x.toFixed(2)+' '+p.y.toFixed(2)).join(' L')
    line+=path
    area+=path+' L'+g.at(-1).x+' 109 L'+g[0].x+' 109 Z'
    if(g.length===1){
      const dot=document.createElement('i')
      dot.style.left=g[0].x/6+'%';dot.style.top=g[0].y/110*100+'%';$('markers').append(dot)
    }
  }
  $('trace').setAttribute('d',line);$('fill').setAttribute('d',area)
  $('head').setAttribute('visibility',end?'visible':'hidden')
  if(end){$('head').setAttribute('cx',end.x);$('head').setAttribute('cy',end.y)}
  if(selected!==undefined)readPoint(points.findIndex(p=>p.t===selected))
}
$('ranges').onclick=async e=>{
  const next=e.target.dataset.range
  if(!periods[next]||next===range||busy)return
  const previous=range,version=++viewVersion,session=token
  hidePoint();range=next;graph(data)
  if(!data||!token)return
  try{
    const result=await call('status')
    if(version===viewVersion&&session===token)render(result)
  }catch{
    if(version===viewVersion&&session===token){
      range=previous;graph(data);note('Could not load that period. Try again.')
    }
  }
}
function activity(items){
  const box=$('feed')
  box.replaceChildren()
  if(!items.length){
    const msg=document.createElement('p')
    msg.textContent=token?'Sales and CCU milestones will appear here.':'Connect your monitor to see private activity.'
    box.append(msg)
  }
  for(const a of items){
    const line=document.createElement('div'),label=document.createElement('div'),sub=document.createElement('small')
    const icon=document.createElement('span'),time=document.createElement('time')
    line.className='event '+a.type
    icon.innerHTML='<svg aria-hidden="true"><use href="#'+(a.type==='ccu'?'graph':'sale')+'"/></svg>'
    label.textContent=a.title;sub.textContent=a.body;label.append(sub)
    time.textContent=new Date(a.at).toLocaleTimeString([],{hour:'numeric',minute:'2-digit'})
    time.title=new Date(a.at).toLocaleString()
    line.append(icon,label,time);box.append(line)
  }
}
function settings(){
  return {sales:$('saleToggle').checked,ccu:$('ccuToggle').checked,threshold:Number($('target').value)}
}
function button(){
  for(const el of ['target','plus','minus'])$(el).disabled=!$('ccuToggle').checked
  $('enable').textContent=!data?'Connect to enable alerts':dirty?'Save alert settings':data.active?'Alerts on this phone':data.paired?'Move alerts to this phone':'Enable notifications'
  $('enable').disabled=busy||!!(data?.active&&!dirty)
  $('controls').hidden=!data?.active
  $('pairBtn').disabled=busy
  $('test').disabled=$('unpair').disabled=busy
}
function render(value){
  data=value
  $('link').textContent=!data?'Connect':data.source==='roblox'?'Roblox':data.live?'Live':'Waiting'
  $('connect').classList.toggle('live',!!data?.live)
  $('count').textContent=data?.live?num(data.ccu):'—'
  const count=data?.servers,plural=count===1?'':'s'
  $('servers').textContent=!data?'Private monitor · connect to view':data.source==='roblox'?
    (Number.isInteger(count)?num(count)+(data.partial?'+':'')+' active public server'+plural:'Public server count unavailable')+' · Roblox':
    data.live?num(count)+' reporting server'+plural:data.lastSample?'Last report '+new Date(data.lastSample).toLocaleTimeString():'Checking Roblox player count…'
  $('peak').textContent=data?num(data.peak):'—'
  const haveSales=data&&(data.lastBeat||data.count||data.bridge)
  $('sales').textContent=haveSales?num(data.count):'—'
  $('robux').textContent=haveSales?num(data.dayRobux):'—'
  $('lock').hidden=!data
  $('updated').textContent=data?'Updated '+new Date().toLocaleTimeString():'DUSKLINE PULSE'
  graph(data);activity(data?.recent||[])
  if(data&&!dirty){
    $('target').value=data.settings.threshold
    $('saleToggle').checked=data.settings.sales
    $('ccuToggle').checked=data.settings.ccu
  }
  if(data&&!data.gameConfigured)note('Set the GAME_KEY secret on the Worker to connect Roblox.')
  else if(data&&data.source==='roblox')note('CCU is from Roblox. Sales need a live server running the Pulse update.')
  else if(data&&!data.live)note('No recent report. Pulse will retry automatically. Join a live server running the Pulse update for sales.')
  else note()
  if(data&&hostPage&&!$('directApp')){
    const a=document.createElement('a')
    a.id='directApp';a.href=root+'/';a.textContent='Phone app · remember me';a.rel='noopener noreferrer';a.target='_blank'
    $('updated').after(a)
  }
  if(!data)$('directApp')?.remove()
  button()
}
async function call(action,body={},auth=token){
  const headers={'Content-Type':'application/json'}
  if(auth!==remembered)headers.Authorization='Bearer '+auth
  const res=await fetch(root+'/api/'+action,{method:'POST',headers,
    redirect:'error',credentials:'include',cache:'no-store',signal:timedSignal(),
    body:JSON.stringify({range,endpoint:device?.endpoint,...body})})
  const json=await res.json().catch(()=>({}))
  if(!res.ok||(!json.settings&&action!=='logout'))throw Object.assign(new Error(json.error||'Check the Worker address and connection.'),{status:res.status})
  return json
}
async function refresh(){
  if(!token)return setup()
  if(busy)return
  const current=token,version=viewVersion
  try{const s=await call('status');if(current===token&&version===viewVersion&&!busy)render(s)}
  catch(e){
    if(current!==token)return
    if(e.status===401){token='';dirty=false;render(null);note('Sign in again to connect this device.')}
    else offline()
  }
}
function offline(){
  $('link').textContent='Offline'
  $('connect').classList.remove('live');$('count').textContent='—'
  note('Could not refresh. Activity may be out of date.')
}
$('pair').onsubmit=async e=>{
  e.preventDefault()
  if(busy)return
  busy=true;button()
  try{
    if(hostPage){
      const dest=new URL($('host').value.trim())
      if(dest.protocol!=='https:'||dest.port||dest.username||dest.password||!dest.hostname.endsWith('.workers.dev'))throw new Error('Use the HTTPS workers.dev address from your own Cloudflare account.')
      root=dest.origin
    }
    const persist=$('remember').checked
    const entered=$('key').value.trim()
    const next=await call(persist?'remember':'status',{},entered)
    let saved=persist
    if(persist){
      try{await call('status',{},remembered)}
      catch{saved=false}
    }
    token=saved?remembered:entered
    $('key').value=''
    if(hostPage)try{localStorage.setItem('dusklineHost',root)}catch{saved=false}
    $('setup').close();render(next)
    if(persist&&!saved)message('Your browser blocked saved sign-in. Install from the direct Worker address in Safari.',true)
    else message((saved?'Device remembered. ':'')+(next.active?'Alerts are enabled. Try sending a test.':'Ready. Enable notifications on your phone.'))
  }catch(err){token='';$('problem').textContent=err.message}
  finally{busy=false;button()}
}
async function action(task){
  if(busy)return
  busy=true;button()
  try{await task()}catch(e){message(e.message,true)}
  finally{busy=false;button()}
}
function change(){
  dirty=true;button()
  message(!token?'Connect to save these settings.':'Changes are ready to save.')
}
for(const id of ['saleToggle','ccuToggle','target'])$(id).oninput=change
for(const [id,d] of [['plus',1],['minus',-1]])$(id).onclick=()=>{
  $('target').value=Math.min(1e6,Math.max(1,Math.floor(Number($('target').value))+d))
  change()
}
$('enable').onclick=()=>action(async()=>{
  if(!data)return setup()
  if(dirty){
    if(!$('target').checkValidity()||!$('target').value)throw Error('Enter a whole number from 1 to 1,000,000.')
    const saved=await call('settings',settings());dirty=false;render(saved)
    return message(saved.active?'Alert settings saved.':'Settings saved. Now enable notifications.')
  }
  if(iphone&&!installed)return $('help').showModal()
  if(!reg?.pushManager||!('Notification' in window))throw Error('Open Pulse in a browser with Web Push, then install it on your home screen.')
  if(await Notification.requestPermission()!=='granted')throw Error('Allow notifications in your phone settings, then try again.')
  const key=Uint8Array.from(atob(data.publicKey.replaceAll('-','+').replaceAll('_','/')+'='),c=>c.charCodeAt(0))
  const oldKey=device?.options.applicationServerKey
  if(oldKey&&new Uint8Array(oldKey).some((b,i)=>b!==key[i])){await device.unsubscribe();device=null}
  device=device||await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:key})
  render(await call('subscribe',{subscription:device.toJSON()}))
  message('Alerts enabled. Send a test to confirm delivery.')
})
$('test').onclick=()=>action(async()=>{render(await call('test'));message('Test accepted by the push service. Check your phone.')})
$('unpair').onclick=()=>action(async()=>{
  const s=await call('remove')
  if(device)await device.unsubscribe()
  device=null;render(s);message('Notifications turned off on this phone.')
})
$('refresh').onclick=refresh
$('lock').onclick=async()=>{
  if(busy)return
  if(token===remembered){
    busy=true;button()
    try{await call('logout')}
    catch(e){if(e.status!==401)return note('Connect to the internet to sign this device out.')}
    finally{busy=false;button()}
  }
  token='';dirty=false;render(null);message('Dashboard locked. Push preferences are unchanged.')
}
$('setup').addEventListener('close',()=>{$('key').value=''})
setInterval(()=>{if(token&&!document.hidden)refresh()},30000)
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&token)refresh()})
window.addEventListener('offline',offline)
window.addEventListener('online',()=>{if(token)refresh()})
render(null)
if(root){
  const connect=$('connect')
  connect.disabled=true
  $('enable').disabled=true
  $('link').textContent='Checking…'
  call('status',{},remembered).then(s=>{
    if(token||$('setup').open)return
    token=remembered;render(s)
    message(s.active?'Alerts are enabled on this phone.':'Ready. Enable notifications on this phone.')
  }).catch(e=>{
    if(e.status!==401)note('Could not check saved sign-in. Refresh to try again.')
  }).finally(()=>{
    connect.disabled=false
    if(!token)$('link').textContent='Connect'
    button()
  })
}
