import test from 'node:test';
import {request} from 'node:http';
import assert from 'node:assert/strict';
import {otpHttp} from '../scripts/lunch-whatsapp-otp/http.mjs';
const origin='http://127.0.0.1:4312';
async function harness(t){
 const calls=[];
 const broker={start:async(input,context)=>{calls.push({input,context});return {challengeId:'test'}},verify:async()=>({customToken:'synthetic'}),session:async user=>{if(!user)throw Object.assign(Error('Sign in.'),{code:'unauthenticated'});return {signedIn:true,maskedPhone:'••••0002'}}};
 const auth={verifyIdToken:async(token,checkRevoked)=>{assert.equal(checkRevoked,true);if(token!=='valid-test-token')throw Error('TOKEN MUST NOT LEAK');return {uid:'customer'}}};
 const app=otpHttp({broker,auth,mode:'meta-test',config:{},inbox:new Map([['test','123456']]),origin});
 const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));t.after(()=>new Promise(r=>server.close(r)));
 const send=(path,body={},headers={})=>new Promise((resolve,reject)=>{const req=request({host:'127.0.0.1',port:server.address().port,path,method:'POST',headers:{host:new URL(origin).host,origin,'Content-Type':'application/json',...headers}},res=>{let body='';res.on('data',c=>body+=c);res.on('end',()=>resolve({status:res.statusCode,headers:{get:k=>res.headers[k]?.toString()},json:async()=>JSON.parse(body)}));});req.on('error',reject);req.end(JSON.stringify(body));});
 return {send,calls};
}
test('origin and host checks reject cross-site/different-host requests before any OTP',async t=>{const h=await harness(t);assert.equal((await h.send('/api/start',{}, {origin:'https://attacker.test'})).status,403);assert.equal((await h.send('/api/start',{}, {host:'attacker.test'})).status,403);assert.equal(h.calls.length,0)});
test('context is created from HttpOnly cookies and socket; body and proxy identities are ignored',async t=>{const h=await harness(t),r=await h.send('/api/start',{phone:'+601100000002',requestId:'test-request-0001',consent:true,uid:'merchant',ip:'attacker',browserNonce:'attacker'},{'x-forwarded-for':'attacker'});assert.equal(r.status,200);const {input,context}=h.calls[0];assert.equal(input.uid,undefined);assert.equal(context.uid,undefined);assert.equal(context.ip,'127.0.0.1');assert.notEqual(context.browserNonce,'attacker');assert.match(r.headers.get('set-cookie'),/HttpOnly; SameSite=Strict/);assert.equal((await r.json()).simulatedCode,undefined)});
test('existing verified Firebase session avoids sends; invalid and revoked tokens fail closed',async t=>{const h=await harness(t);const r=await h.send('/api/start',{}, {authorization:'Bearer valid-test-token'});assert.equal((await r.json()).alreadyVerified,true);assert.equal(h.calls.length,0);const invalid=await h.send('/api/start',{}, {authorization:'Bearer invalid'});assert.equal(invalid.status,401);assert.doesNotMatch(JSON.stringify(await invalid.json()),/TOKEN MUST NOT LEAK/);assert.equal(h.calls.length,0);assert.equal((await h.send('/api/session')).status,401)});
test('JSON size and unexpected exceptions do not expose request bodies',async t=>{const h=await harness(t),r=await h.send('/api/start',{padding:'private'.repeat(2000)});assert.equal(r.status,413);assert.deepEqual(await r.json(),{error:'Request too large.'});assert.equal(h.calls.length,0)});
