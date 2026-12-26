import test from 'node:test';
import assert from 'node:assert/strict';
import {invoiceOcrRequest,INVOICE_OCR_MODEL,parseInvoiceOcrResponse} from './invoiceOcrRequest.js';
test('financial requests use the explicit served model, original bytes, evidence and no item array',()=>{
 const bytes=Buffer.from('original bytes'),r=invoiceOcrRequest({fileBuffer:bytes,mimeType:'image/jpeg'});
 assert.equal(r.model,INVOICE_OCR_MODEL);assert.equal(INVOICE_OCR_MODEL,'gemini-3.5-flash-lite');assert.equal(Buffer.from(r.contents[0].inlineData.data,'base64').toString(),'original bytes');
 for(const label of ['Document No.','DD/MM/YYYY','Rounded Total','RM denotes MYR','Do not extract ingredients or line items','circular evidence'])assert.ok(r.contents[1].text.includes(label));
 assert.ok(!r.config.responseSchema.properties.items);
 for(const key of ['currencyEvidence','subtotalSource','preRoundingTerms','roundingEvidence'])assert.ok(r.config.responseSchema.required.includes(key));
 assert.equal(r.config.maxOutputTokens,4096);assert.equal(r.config.httpOptions.retryOptions.attempts,1);
});
test('optional item pages have strict short decimal values and bounded row ranges',()=>{
 const r=invoiceOcrRequest({fileBuffer:Buffer.from('x'),mimeType:'image/jpeg',stage:'items',startIndex:7,pageSize:6});
 assert.ok(r.contents[1].text.includes('rows 7 through 12'));assert.equal(r.config.maxOutputTokens,2048);assert.equal(r.config.responseSchema.properties.items.items.properties.unitPrice.maxLength,'20');
});
test('truncated, empty and malformed AI responses cannot reach accounting',()=>{
 for(const response of [{text:'{}',candidates:[{finishReason:'MAX_TOKENS'}]},{text:'',candidates:[{finishReason:'STOP'}]},{text:'{"total":8.6,',candidates:[{finishReason:'STOP'}]},{text:'[]',candidates:[{finishReason:'STOP'}]}])assert.throws(()=>parseInvoiceOcrResponse(response));
 assert.deepEqual(parseInvoiceOcrResponse({text:'{"total":8.6}',candidates:[{finishReason:'STOP'}]}),{total:8.6});
});
