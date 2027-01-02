import { createRequire } from 'node:module';
import { readFileSync, mkdirSync, writeFileSync, chmodSync, realpathSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { createServer } from 'vite';
import { otpHttp } from './http.mjs';
import { createLunchWhatsAppOtp } from '../../functions/lunchWhatsAppOtp.js';
import { createMetaTestOtpProvider } from '../../functions/lunchWhatsAppProvider.js';
import { waFail } from '../../functions/lunchWhatsAppOtpPolicy.js';
const require=createRequire(new URL('../../functions/package.json',import.meta.url));
const {initializeApp}=require('firebase-admin/app'),{getAuth}=require('firebase-admin/auth'),{getFirestore}=require('firebase-admin/firestore');
const root=dirname(fileURLToPath(import.meta.url));
const projectId='demo-misechef-lunch-whatsapp-otp';
if(process.env.FIREBASE_AUTH_EMULATOR_HOST!=='127.0.0.1:9098'||!/^127\.0\.0\.1:\d+$/.test(process.env.FIRESTORE_EMULATOR_HOST||''))throw Error('Dedicated loopback Auth and Firestore emulators required.');
const app=initializeApp({projectId}),auth=getAuth(app),db=getFirestore(app);
const dataDir=resolve(root,'../../.lunch-preview-data/whatsapp');
mkdirSync(dataDir,{recursive:true,mode:0o700});chmodSync(dataDir,0o700);
const keyPath=resolve(dataDir,'otp-hmac-key');
try{writeFileSync(keyPath,randomBytes(48).toString('hex'),{flag:'wx',mode:0o600})}catch(e){if(e.code!=='EEXIST')throw e;}
chmodSync(keyPath,0o600);
const secret=readFileSync(keyPath,'utf8'),inbox=new Map();
const mode=process.env.WA_PREVIEW_MODE||'simulated';
if(!['simulated','meta-test','disabled'].includes(mode))throw Error('Unsupported isolated delivery mode.');
let provider;
if(mode==='disabled')provider={authorize:async()=>waFail('failed-precondition','New verification codes are paused. Existing verified sessions remain available.'),send:async()=>waFail('failed-precondition','New verification codes are paused.')};
else if(mode==='simulated')provider={authorize:async()=>{},send:async({challengeId,code})=>{inbox.set(challengeId,code);setTimeout(()=>inbox.delete(challengeId),300_000).unref()}};
else {
  // File contains identifiers/attestation only; access token remains in Secret Manager.
  const proof=JSON.parse(readFileSync(resolve(root,'meta-test-proof.local.json'),'utf8'));
  const readAccessToken=async()=>{
    try{return execFileSync('gcloud',['secrets','versions','access','latest','--secret=misechef-whatsapp-test-access-token','--project=misechef-lunch-qa-270101-7ab4'],{encoding:'utf8',stdio:['ignore','pipe','pipe'],timeout:15_000}).trim()}
    catch{throw Error('Meta test credential unavailable.');}
  };
  provider=createMetaTestOtpProvider({proof,readAccessToken});
}
const broker=createLunchWhatsAppOtp({db,auth,authProjectId:projectId,secret,provider});
const origin='http://127.0.0.1:4312';
const http=otpHttp({broker,auth,mode,inbox,origin,config:{firebase:{apiKey:'synthetic-emulator-key',projectId,authDomain:`${projectId}.firebaseapp.com`},authEmulator:'http://127.0.0.1:9098'}});
const vite=await createServer({root,configFile:false,server:{middlewareMode:true,hmr:{port:4313,host:'127.0.0.1'},fs:{allow:[root,realpathSync(resolve(root,'../../node_modules'))]}},appType:'spa'});
http.use(vite.middlewares);
http.listen(4312,'127.0.0.1',()=>console.log(`Isolated OTP acceptance: ${origin} (${mode}; no paid messaging)`));
