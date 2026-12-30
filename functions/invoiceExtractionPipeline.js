import {invoiceOcrRequest,parseInvoiceOcrResponse,INVOICE_OCR_MODEL} from './invoiceOcrRequest.js';
import {normalizeInvoiceOcr} from './invoiceOcrNormalization.js';
import {applyFinancialEvidence} from './invoiceFinancialEvidence.js';
export const MAX_ITEM_PAGES=12;
export const ITEM_PAGE_SIZE=6;
function validateItemPage(value,startIndex,limit) {
 if(!Array.isArray(value.items)||value.items.length>limit||typeof value.hasMore!=='boolean')throw new Error('Invalid item page.');
 if(!value.items.length&&value.hasMore)throw new Error('Item pagination made no progress.');
 for(const [i,row] of value.items.entries()) {
  if(row.rowNumber!==startIndex+i||typeof row.name!=='string'||!row.name.trim()||row.name.length>240)throw new Error('Item pagination returned overlapping or missing rows.');
  for(const key of ['quantity','unitPrice','total'])if(typeof row[key]!=='string'||row[key].length>20||!/^([0-9]+(\.[0-9]{1,6})?)?$/.test(row[key]))throw new Error('Item page contains an invalid printed decimal.');
 }
}
export async function runInvoiceExtraction({generate,fileBuffer,mimeType,mode='financial',existingItems=[],onAttempt=()=>{},now=Date.now,budgetMs=90000}) {
 const started=now(),events=[];let lastResponse;
 async function invoke(stage,startIndex=1,pageSize=ITEM_PAGE_SIZE) {
  let last;
  for(let attempt=1;attempt<=2;attempt++) {
   const remaining=budgetMs-(now()-started);
   if(remaining<1000)throw new Error('Invoice extraction time budget reached.');
   const effectivePageSize=attempt===2?Math.max(1,Math.floor(pageSize/2)):pageSize;
   const request=invoiceOcrRequest({fileBuffer,mimeType,stage,startIndex,pageSize:effectivePageSize,attempt});
   request.config.httpOptions.timeout=Math.min(20000,remaining);
   let response,error;
   try {response=await generate(request);lastResponse=response;const value=parseInvoiceOcrResponse(response);if(stage==='items')validateItemPage(value,startIndex,effectivePageSize);if(stage==='currency'&&['grossTotalEvidence','paymentEvidence','roundingEvidence','finalTotalEvidence'].some(key=>typeof value[key]==='string'&&/^[+−-]?\s*(?:(?:RM|MYR)\s*)?\d+\.\d{2}$/.test(value[key].trim())))throw new Error('Settlement evidence must retain its printed line label, not an isolated amount.');events.push({stage,startIndex,attempt,status:'success',requestedModel:request.model,returnedModel:response.modelVersion||'',finishReason:response.candidates?.[0]?.finishReason});await onAttempt({request,response,stage,startIndex,attempt});return {value,response};}
   catch(e){last=e;error=e.message;events.push({stage,startIndex,attempt,status:'failed',requestedModel:request.model,returnedModel:response?.modelVersion||'',error});await onAttempt({request,response,stage,startIndex,attempt,error});}
  }
  throw last;
 }
 if(mode==='items') {
  const items=structuredClone(existingItems);let complete=false,error='';
  for(let page=0;page<MAX_ITEM_PAGES;page++) {
   try {
    const {value}=await invoke('items',items.length+1);
    if(!Array.isArray(value.items)||value.items.length>ITEM_PAGE_SIZE||typeof value.hasMore!=='boolean')throw new Error('Invalid item page.');
    if(!value.items.length&&value.hasMore)throw new Error('Item pagination made no progress.');
    for(const [i,row] of value.items.entries())if(row.rowNumber!==items.length+i+1||typeof row.name!=='string'||!row.name.trim()||row.name.length>240)throw new Error('Item pagination returned overlapping or missing rows.');
    const normalized=normalizeInvoiceOcr({items:value.items,financialWarnings:[]}).items;
    items.push(...normalized);
    if(!value.hasMore){complete=true;break;}
   }catch(e){error=e.message;break;}
  }
  return {items,itemExtraction:{status:complete?'complete':items.length?'partial':'failed',message:complete?'':error||'Item page limit reached; remaining rows need manual review.',pages:events.filter(e=>e.status==='success').length,attempts:events.length,nextRow:complete?null:items.length+1},events,lastResponse};
 }
 const {value:raw,response}=await invoke('financial');
 let verification=null,currencyResponse=null;
 try{const read=await invoke('currency');verification=read.value;currencyResponse=read.response;}catch{}
 const invoice=applyFinancialEvidence(normalizeInvoiceOcr(raw),raw,verification);
 const returnedModel=response.modelVersion||'';
 if(returnedModel!==INVOICE_OCR_MODEL&&!returnedModel.startsWith(INVOICE_OCR_MODEL+'-'))invoice.financialWarnings.push('AI model version could not be verified. Review the financial extraction.');
 invoice.modelDiagnostics={requestedModel:INVOICE_OCR_MODEL,returnedModel,attempts:events.length};
 const evidence=response=>response?{text:typeof response.text==='string'?response.text.slice(0,32000):'',requestedModel:INVOICE_OCR_MODEL,returnedModel:response.modelVersion||'',finishReason:response.candidates?.[0]?.finishReason||''}:null;
 invoice.processingEvidence={financial:evidence(response),currency:evidence(currencyResponse),attempts:events};
 invoice.itemExtraction={status:'not-requested',message:'Ingredient extraction is optional.',pages:0,attempts:0};
 invoice.items=[];
 return {invoice,raw,currencyVerification:verification,events,lastResponse};
}
