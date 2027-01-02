import express from 'express';
import { randomUUID } from 'node:crypto';

// Loopback-only acceptance server; context and decoded identities are never supplied by JSON.
export function otpHttp({ broker, auth, mode, config, inbox, origin }) {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', false);
  app.use((req,res,next) => {
    res.set({'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','X-Frame-Options':'DENY'});
    if (req.headers.host !== new URL(origin).host) return res.status(403).json({error:'Local preview host required.'});
    if (req.method !== 'GET' && req.headers.origin !== origin) return res.status(403).json({error:'Same-origin request required.'});
    const cookies = Object.fromEntries((req.headers.cookie || '').split(';').map(x=>x.trim().split('=')));
    const uuid = x=>typeof x==='string' && /^[a-f0-9-]{36}$/.test(x);
    const browserNonce=uuid(cookies.waBrowser)?cookies.waBrowser:randomUUID();
    const deviceId=uuid(cookies.waDevice)?cookies.waDevice:randomUUID();
    if (!uuid(cookies.waBrowser)) res.append('Set-Cookie',`waBrowser=${browserNonce}; HttpOnly; SameSite=Strict; Path=/; Max-Age=31536000`);
    if (!uuid(cookies.waDevice)) res.append('Set-Cookie',`waDevice=${deviceId}; HttpOnly; SameSite=Strict; Path=/; Max-Age=31536000`);
    req.waContext={browserNonce,deviceId,ip:req.socket.remoteAddress};
    next();
  });
  app.use(express.json({limit:'8kb',type:'application/json'}));
  const wrap = fn => (req,res,next)=>Promise.resolve(fn(req,res)).catch(next);
  const decoded = async req => {
    const header=req.headers.authorization;
    if (!header) return null;
    if (!header.startsWith('Bearer ')) throw Object.assign(Error('Sign in again.'),{code:'unauthenticated'});
    try { return await auth.verifyIdToken(header.slice(7),true); }
    catch { throw Object.assign(Error('Sign in again.'),{code:'unauthenticated'}); }
  };
  app.get('/api/config',(_req,res)=>res.json({...config,mode}));
  app.post('/api/start',wrap(async(req,res)=>{
    const user=await decoded(req);
    if(user){
      try { const session=await broker.session(user);return res.json({...session,alreadyVerified:true}); }
      catch(error){if(error.code!=='permission-denied')throw error;}
    }
    const result=await broker.start({phone:req.body?.phone,requestId:req.body?.requestId,consent:req.body?.consent===true},{...req.waContext,uid:user?.uid});
    // Simulated code is returned only by this local test harness, never the Meta adapter.
    const simulatedCode=mode==='simulated'?inbox.get(result.challengeId):undefined;
    res.json({...result,...(simulatedCode?{simulatedCode}:{})});
  }));
  app.post('/api/verify',wrap(async(req,res)=>{
    const user=await decoded(req);
    res.json(await broker.verify({challengeId:req.body?.challengeId,code:req.body?.code},{...req.waContext,uid:user?.uid}));
  }));
  app.post('/api/session',wrap(async(req,res)=>res.json(await broker.session(await decoded(req)))));
  app.use((error,_req,res,_next)=>{
    const codes={'invalid-argument':400,'unauthenticated':401,'permission-denied':403,'resource-exhausted':429,'failed-precondition':412,'unavailable':503};
    const status=codes[error.code] || (error.type==='entity.too.large'?413:500);
    // Never echo provider payloads, auth tokens, OTPs, bodies, or unknown exception messages.
    res.status(status).json({error:codes[error.code]?error.message:status===413?'Request too large.':'Verification unavailable.'});
  });
  return app;
}
