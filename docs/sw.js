const scope=self.registration.scope
const prefix='duskline-pulse-'+new URL(scope).pathname
const cache=prefix+'-v1'
self.addEventListener('install',event=>event.waitUntil((async()=>{
  const c=await caches.open(cache)
  await c.addAll(['./','./style.css','./app.js','./icon.svg','./touch.png','./icon.png','./manifest.webmanifest','./circuit.svg'])
  await self.skipWaiting()
})()))
self.addEventListener('activate',event=>event.waitUntil((async()=>{
  for(const key of await caches.keys())if(key.startsWith(prefix)&&key!==cache)await caches.delete(key)
  await self.clients.claim()
})()))
self.addEventListener('fetch',e=>{
  const url=new URL(e.request.url)
  if(e.request.method!=='GET'||!url.href.startsWith(scope)||url.pathname.includes('/api/'))return
  e.respondWith(fetch(e.request).catch(async()=>await caches.match(e.request)||await caches.match(scope)))
})
self.addEventListener('push',event=>{
  const p=event.data?.json()||{}
  event.waitUntil(self.registration.showNotification(p.title||'Duskline Pulse',{
    body:p.body||'Open your dashboard',icon:new URL('touch.png',scope).href,tag:p.id||crypto.randomUUID()
  }))
})
self.addEventListener('notificationclick',event=>{
  event.notification.close()
  event.waitUntil((async()=>{
    const windows=await self.clients.matchAll({type:'window'})
    for(const w of windows)if(w.url.startsWith(scope))return w.focus()
    return self.clients.openWindow(scope)
  })())
})
