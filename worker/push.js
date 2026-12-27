import {buildPushPayload} from '@block65/webcrypto-web-push'
export async function createKeys(){
  const pair=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign','verify'])
  const raw=new Uint8Array(await crypto.subtle.exportKey('raw',pair.publicKey))
  return {privateJWK:await crypto.subtle.exportKey('jwk',pair.privateKey),
    publicKey:btoa(String.fromCharCode(...raw)).replaceAll('+','-').replaceAll('/','_').replaceAll('=','')}
}
export function validSub(sub){
  try {
    const u=new URL(sub.endpoint)
    const approved=['fcm.googleapis.com','updates.push.services.mozilla.com','push.services.mozilla.com','web.push.apple.com','push.apple.com']
    return u.protocol==='https:'&&!u.port&&!u.username&&!u.password&&!u.hash&&sub.endpoint.length<=1900
      &&(approved.includes(u.hostname)||u.hostname.endsWith('.push.apple.com')||u.hostname.endsWith('.notify.windows.com'))
      &&/^[a-zA-Z0-9_-]{87}$/.test(sub.keys.p256dh)&&/^[a-zA-Z0-9_-]{22}$/.test(sub.keys.auth)
  }catch{return false}
}
export async function send(keys,sub,alert,transport=fetch){
  if(!validSub(sub))return 400
  const payload=await buildPushPayload({data:alert,options:{ttl:alert.type==='ccu'?300:3600,urgency:'high'}},sub,
    {subject:'https://github.com/VexScan/duskline-pulse',privateKey:keys.privateJWK.d,publicKey:keys.publicKey})
  const res=await transport(sub.endpoint,{...payload,redirect:'manual',signal:AbortSignal.timeout(6500)})
  await res.body?.cancel()
  return res.status
}
