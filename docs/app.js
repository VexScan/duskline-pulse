'use strict'
const $=id=>document.getElementById(id)
const num=n=>Number(n).toLocaleString()
const hostPage=location.hostname.endsWith('.github.io')
const iphone=/iPad|iPhone|iPod/.test(navigator.userAgent)||navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1
const installed=matchMedia('(display-mode: standalone)').matches||navigator.standalone
let root=hostPage?localStorage.getItem('dusklineHost')||'':location.origin
let token='', reg, device, data, dirty=false, busy=false, installPrompt
$('host').value=root
$('hostField').hidden=!hostPage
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
function graph(samples){
  const now=Math.floor(Date.now()/60000)*60000
  const max=Math.max(1,...samples.map(s=>s[1]))
  let line='',area='',last
  for(const [t,value] of samples){
    if(now-t>=3600000||t>now+60000)continue
    const x=Math.min(596,596-(now-t)/60000*10),y=102-value*91/max
    if(!last||t-last.t>60000){
      if(last)area+=' L'+last.x+' 109Z'
      line+=' M'+x+' '+y
      area+=' M'+x+' 109 L'+x+' '+y
    }else{line+=' L'+x+' '+y;area+=' L'+x+' '+y}
    last={x,y,t}
  }
  if(last)area+=' L'+last.x+' 109Z'
  $('trace').setAttribute('d',line)
  $('fill').setAttribute('d',area)
  $('head').setAttribute('visibility',last?'visible':'hidden')
  if(last){$('head').setAttribute('cx',last.x);$('head').setAttribute('cy',last.y)}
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
  $('link').textContent=!data?'Connect':data.live?'Live':'Waiting'
  $('connect').classList.toggle('live',!!data?.live)
  $('count').textContent=data?.live?num(data.ccu):'—'
  $('servers').textContent=!data?'Private monitor · connect to view':data.live?data.servers+' active server'+(data.servers===1?'':'s'):data.lastBeat?'Last report '+new Date(data.lastBeat).toLocaleTimeString():'Waiting for a game server'
  $('peak').textContent=data?num(data.peak):'—'
  $('sales').textContent=data?num(data.count):'—'
  $('robux').textContent=data?num(data.dayRobux):'—'
  $('lock').hidden=!data
  $('updated').textContent=data?'Updated '+new Date().toLocaleTimeString():'DUSKLINE PULSE'
  graph(data?.samples||[]);activity(data?.recent||[])
  if(data&&!dirty){
    $('target').value=data.settings.threshold
    $('saleToggle').checked=data.settings.sales
    $('ccuToggle').checked=data.settings.ccu
  }
  if(data&&!data.gameConfigured)note('Set the GAME_KEY secret on the Worker to connect Roblox.')
  else note()
  button()
}
async function call(action,body={}){
  const res=await fetch(root+'/api/'+action,{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},
    redirect:'error',credentials:'omit',cache:'no-store',signal:AbortSignal.timeout(12000),
    body:JSON.stringify({endpoint:device?.endpoint,...body})})
  const json=await res.json().catch(()=>({}))
  if(!res.ok||!json.settings)throw new Error(json.error||'Check the Worker address and connection.')
  return json
}
async function refresh(){
  if(!token)return setup()
  if(busy)return
  const current=token
  try{const s=await call('status');if(current===token&&!busy)render(s)}
  catch{if(current===token)offline()}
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
    token=$('key').value.trim()
    const next=await call('status')
    $('key').value=''
    if(hostPage)localStorage.setItem('dusklineHost',root)
    $('setup').close();render(next)
    message(next.active?'Alerts are enabled. Try sending a test.':'Ready. Enable notifications on your phone.')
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
$('lock').onclick=()=>{
  if(busy)return
  token='';dirty=false;render(null);message('Dashboard locked. Push preferences are unchanged.')
}
$('setup').addEventListener('close',()=>{$('key').value=''})
setInterval(()=>{if(token&&!document.hidden)refresh()},30000)
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&token)refresh()})
window.addEventListener('offline',offline)
window.addEventListener('online',()=>{if(token)refresh()})
render(null)
