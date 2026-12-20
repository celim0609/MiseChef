import {HttpsError} from 'firebase-functions/v2/https';
import {recordInvoiceExpense} from './invoiceExpense.js';
import {saveInvoiceAccounting} from './invoiceV4.js';
import {invoiceExpenseSnapshot} from './invoiceExpenseSnapshot.js';
// Preserve the existing confirmed expense-only API for cached Production clients.
// V4 records still pass through the revision, period, role and duplicate protections.
export async function recordCompatibleInvoiceExpense({db,uid,input,now=new Date()}){
 const id=input?.invoiceId;
 if(!uid||typeof id!=='string'||!id||id.includes('/'))throw new HttpsError('permission-denied','Invoice workspace access is required.');
 const document=await db.collection('invoices').doc(id).get(),invoice=document.data();
 if(!document.exists||invoice?.accountingLifecycleVersion!==4||invoice.expenseRecord)return recordInvoiceExpense({db,uid,input,now});
 if(invoice.workspaceId!==input.workspaceId)throw new HttpsError('permission-denied','Invoice is outside this workspace.');
 if(invoice.processingStatus!=='Processed'||invoice.approvedAt||invoice.errorMessage)throw new HttpsError('failed-precondition','Only a reviewed, processed invoice can be recorded as expense only.');
 const expected=invoiceExpenseSnapshot(invoice);
 if(JSON.stringify(expected)!==JSON.stringify(input.expected))throw new HttpsError('failed-precondition','Invoice details changed. Review the saved invoice and confirm again.');
 const result=await saveInvoiceAccounting({db,uid,now,input:{workspaceId:invoice.workspaceId,invoiceId:id,expectedRevision:invoice.financialRevision||0,financial:{supplier:expected.supplier,invoiceNumber:expected.invoiceNumber,invoiceDate:expected.invoiceDate,currency:expected.currency,total:expected.totalMinor/100},verified:true}});
 if(!result.invoice.expenseRecord)throw new HttpsError('failed-precondition',result.invoice.reviewReasons?.join(' ')||'Financial review is required.');
 return {expenseRecord:result.invoice.expenseRecord,alreadyRecorded:false};
}
