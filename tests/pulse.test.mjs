import {test} from 'node:test'
import assert from 'node:assert/strict'
import {empty,snapshot,apply,configure,validEvent} from '../worker/model.js'
import {send,createKeys,validSub} from '../worker/push.js'

test('Only a new crossing alerts. Counts come from all fresh servers.',()=>{
 const state=empty(),t=Date.now()
 const ping=(n,seq,id=1,ms=10)=>apply(state,{type:'beat',job:'server'+id,players:n,seq},t+ms)
 assert.equal(ping(10,1),undefined)
 assert.equal(ping(5,1,2).type,'ccu')
 assert.equal(ping(6,2,2),undefined)
 assert.equal(ping(1,1,2),undefined)
 assert.equal(snapshot(state,t+20).ccu,16)
 assert.equal(ping(2,3,2,30),undefined)
 assert.equal(ping(5,4,2,40).title,'15 playing now')
 assert.equal(snapshot(state,t+100000).live,false)
 assert.equal(snapshot(state,t+100000).ccu,0)
})
test('Sales, UTC reset, independent switches and valid inputs',()=>{
 const s=empty(),t=Date.UTC(2026,11,24,23,58)
 assert(!configure(s,{ccu:true,sales:true,threshold:0}))
 assert(configure(s,{ccu:true,sales:false,threshold:25}))
 assert.equal(apply(s,{type:'product',amount:10,item:3747706123},t),undefined)
 assert.equal(s.count,1);assert.equal(s.dayRobux,10)
 assert(configure(s,{ccu:false,sales:true,threshold:25}))
 assert.equal(apply(s,{type:'pass',item:2133972474},t).title,'Victory Pass Gold')
 assert.equal(s.dayRobux,10)
 assert.equal(snapshot(s,t+180000).count,0)
 assert(!validEvent({type:'beat',seq:1,job:'bad',players:-1}))
 assert(!validEvent({type:'unknown'}))
})
test('Build an encrypted Web Push request with a synthetic phone, no external delivery',async()=>{
 const keys=await createKeys()
 const kp=await crypto.subtle.generateKey({name:'ECDH',namedCurve:'P-256'},true,['deriveBits'])
 const key=Buffer.from(await crypto.subtle.exportKey('raw',kp.publicKey)).toString('base64url')
 const phone={endpoint:'https://web.push.apple.com/test',keys:{p256dh:key,auth:Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString('base64url')}}
 assert.equal(validSub(phone),true);assert.equal(validSub({...phone,endpoint:'https://example.com/spoof'}),false)
 const result=await send(keys,phone,{title:'Test',body:'Private sample'},async (endpoint,request)=>{
  assert.equal(endpoint,phone.endpoint)
  assert.equal(new Headers(request.headers).get('content-encoding'),'aes128gcm')
  assert(!Buffer.from(request.body).includes('Private sample'))
  return new Response(null,{status:201})
 })
 assert.equal(result,201)
})
