// Disposable Beta-only acceptance. Never accesses Production and never recovers historical invoices.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFileSync,writeFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {PDFDocument,StandardFonts} from 'pdf-lib';
const require=createRequire(new URL('../../functions/package.json',import.meta.url));
const {initializeApp,applicationDefault}=require('firebase-admin/app');
const {getFirestore}=require('firebase-admin/firestore');
const {getAuth}=require('firebase-admin/auth');
const {getStorage}=require('firebase-admin/storage');
const expected=process.argv[2],projectId='misechef-beta-fa4bf';assert.match(expected||'',/^[a-f0-9]{40}$/);assert.ok(!process.env.FIRESTORE_EMULATOR_HOST);
const manifest=await (await fetch(`https://${projectId}.web.app/.well-known/misechef-beta-release.json?invoice-v4=${Date.now()}`,{cache:'no-store'})).json();assert.equal(manifest.sourceCommit,expected);
const config=await (await fetch(`https://${projectId}.web.app/__/firebase/init.json`)).json();const env={VITE_FIREBASE_PROJECT_ID:config.projectId,VITE_FIREBASE_API_KEY:config.apiKey,VITE_FIREBASE_STORAGE_BUCKET:config.storageBucket};assert.equal(env.VITE_FIREBASE_PROJECT_ID,projectId);
const app=initializeApp({credential:applicationDefault(),projectId,storageBucket:env.VITE_FIREBASE_STORAGE_BUCKET});const db=getFirestore(app),auth=getAuth(app),bucket=getStorage(app).bucket();
const runId='invoice-v4-qa-'+Date.now(),password=randomUUID()+'aA1!',email=runId+'@example.test',workspaceId=runId;const files=[],invoiceIds=[];let uid,token;
const report={candidateSha:expected,runId,checks:[],cleanup:false};
const check=label=>{report.checks.push(label);console.log(label);};
async function call(name,data){const response=await fetch(`https://us-central1-${projectId}.cloudfunctions.net/${name}`,{method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${token}`},body:JSON.stringify({data})});const value=await response.json();if(!response.ok||value.error)throw new Error(`${name}: ${JSON.stringify(value.error||value)}`);return value.result||value.data;}
async function pdf(number,missing=false){const doc=await PDFDocument.create(),page=doc.addPage([595,842]),font=await doc.embedFont(StandardFonts.Helvetica);const lines=['SYNTHETIC QA INVOICE - NO REAL PURCHASE','Supplier: Invoice V4 Disposable QA','Invoice number: '+number,'Invoice date: 2026-12-06',...(missing?['Total: unreadable - requires review']:['Currency: MYR','Subtotal: MYR 12.34','Tax: MYR 0.00','TOTAL PAYABLE: MYR 12.34'])];lines.forEach((line,i)=>page.drawText(line,{x:40,y:790-i*32,size:14,font}));return Buffer.from(await doc.save());}
async function upload(number,missing=false){const bytes=await pdf(number,missing);const {invoice}=await call('createInvoiceUpload',{workspaceId,fileName:number+'.pdf',fileType:'PDF',size:bytes.length});invoiceIds.push(invoice.id);const path=`users/${uid}/costing/invoices/${invoice.id}/${invoice.storageFileName}`;files.push(path);const downloadToken=randomUUID();await bucket.file(path).save(bytes,{metadata:{contentType:'application/pdf',metadata:{firebaseStorageDownloadTokens:downloadToken}}});const fileUrl=`https://firebasestorage.googleapis.com/v0/b/${bucket.name}/o/${encodeURIComponent(path)}?alt=media&token=${downloadToken}`;await db.doc('invoices/'+invoice.id).update({fileUrl});return invoice.id;}
const read=async id=>(await db.doc('invoices/'+id).get()).data();
try {
 const user=await auth.createUser({email,password,displayName:'SYNTHETIC Invoice V4 QA'});uid=user.uid;
 const login=await (await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${env.VITE_FIREBASE_API_KEY}`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email,password,returnSecureToken:true})})).json();assert.ok(login.idToken,'QA login');token=login.idToken;
 await db.doc('workspaces/'+workspaceId).create({id:workspaceId,name:'SYNTHETIC Invoice V4 QA',ownerId:uid,subscriptionPlan:'business',subscriptionStatus:'active',currency:'MYR',country:'MY'});
 await db.doc(`workspaceMembers/${workspaceId}_${uid}`).create({workspaceId,userId:uid,role:'Owner',status:'Active'});
 const id=await upload('V4-QA-RECORD');await call('parseInvoiceToJson',{invoiceId:id});let v=await read(id);assert.equal(v.accountingState,'Recorded',JSON.stringify(v.reviewReasons));assert.equal(v.expenseRecord.totalMinor,1234);check('Upload + Process records one validated purchase');
 const original=structuredClone(v.originalFinancialSnapshot);await Promise.all([call('parseInvoiceToJson',{invoiceId:id}),call('parseInvoiceToJson',{invoiceId:id})]);v=await read(id);assert.equal(v.expenseRecord.totalMinor,1234);assert.deepEqual(v.originalFinancialSnapshot,original);assert.equal((await db.collection('invoiceAuditLogs').where('invoiceId','==',id).get()).size,1);check('Concurrent reprocessing preserves one expense and original financial snapshot');
 const missing=await upload('V4-QA-MISSING',true);await call('parseInvoiceToJson',{invoiceId:missing});let m=await read(missing);assert.equal(m.accountingState,'Needs Review');assert.ok(!m.expenseRecord);check('Unreadable financial information produces actionable Needs Review without posting');
 const financial={supplier:'Invoice V4 Disposable QA',invoiceNumber:'V4-QA-MISSING',invoiceDate:'2026-12-06',currency:'MYR',total:15};await call('saveInvoiceFinancials',{workspaceId,invoiceId:missing,expectedRevision:m.financialRevision||0,financial,reason:'Synthetic attachment verified for save acceptance',verified:true});m=await read(missing);assert.equal(m.expenseRecord.totalMinor,1500);check('Correct + Save automatically records the purchase');
 await call('saveInvoiceFinancials',{workspaceId,invoiceId:missing,expectedRevision:m.financialRevision,financial:{...financial,total:20,invoiceDate:'2026-12-05'},reason:'Synthetic explicit date and amount correction',verified:true});m=await read(missing);assert.equal(m.expenseRecord.totalMinor,2000);assert.equal(m.expenseRecord.invoiceDate,'2026-12-05');assert.equal(m.originalFinancialSnapshot.totalMinor,1500);assert.equal(m.expenseRecord.accountingId,missing);const audits=await db.collection('invoiceAuditLogs').where('invoiceId','==',missing).get();assert.ok(audits.docs.some(d=>d.data().action==='FinancialCorrection'&&d.data().previousValues.totalMinor===1500&&d.data().correctedValues.totalMinor===2000));check('Financial correction retains accounting identity, original snapshot and previous/new audit');
 const duplicate=await upload('V4-QA-RECORD');await call('parseInvoiceToJson',{invoiceId:duplicate});const d=await read(duplicate);assert.ok(!d.expenseRecord);assert.equal(d.accountingState,'Needs Review');assert.match(d.reviewReasons.join(' '),/duplicate/i);check('Duplicate supplier invoice is blocked');
 const historical=await upload('V4-QA-HISTORICAL');await db.doc('invoices/'+historical).update({accountingLifecycleVersion:3});await call('parseInvoiceToJson',{invoiceId:historical});assert.ok(!(await read(historical)).expenseRecord);const preview=await call('previewInvoiceRecovery',{workspaceId});assert.equal(preview.readOnly,true);assert.equal(preview.recoveryEnabled,false);assert.ok(preview.invoices.every(r=>r.recoveryAllowed===false));check('Historical processing remains unrecorded; recovery preview executes no recovery');
 report.status='passed';
} catch(error){report.status='failed';report.error=error.message;console.error(error.message);process.exitCode=1;}
finally {
 for(const collection of ['invoiceExpenseIndex','invoiceAuditLogs','invoices']) {const docs=await db.collection(collection).where('workspaceId','==',workspaceId).get();for(const doc of docs.docs)await doc.ref.delete();}
 for(const path of files)await bucket.file(path).delete({ignoreNotFound:true});
 if(uid){await db.doc(`workspaceMembers/${workspaceId}_${uid}`).delete();await db.doc('workspaces/'+workspaceId).delete();await auth.deleteUser(uid);await db.doc('users/'+uid).delete();}
 report.cleanup=true;writeFileSync('evidence/invoice-v4/beta-acceptance.json',JSON.stringify(report,null,2));
}
