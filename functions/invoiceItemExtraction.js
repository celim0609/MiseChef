// Called only after the OCR callable's workspace/role/attachment checks.
// Optional rows never replace a financial snapshot, accounting state, audit or index.
export async function saveOptionalInvoiceItems({db,invoiceId,workspaceId,expectedRevision,attachmentUrl,expectedItemCount=0,result}) {
 return db.runTransaction(async tx=>{
  const ref=db.collection('invoices').doc(invoiceId),snapshot=await tx.get(ref),current=snapshot.data();
  if(!snapshot.exists||current.workspaceId!==workspaceId)throw new Error('Invoice is outside this workspace.');
  if(current.approvedAt||current.processingStatus==='Archived'||current.importReview)throw new Error('Existing ingredient review or import is preserved.');
  if((current.financialRevision||0)!==expectedRevision||current.fileUrl!==attachmentUrl)throw new Error('Invoice changed during item extraction. Reload before retrying.');
  if(!current.extractedData)throw new Error('Process the financial details before extracting optional items.');
  const previous=current.extractedData.items||[];
  if(previous.length!==expectedItemCount)throw new Error('Item extraction changed. Reload before continuing.');
  if(previous.length&&current.extractedData.itemExtraction?.status==='complete')return {invoice:current,alreadyExtracted:true};
  if(JSON.stringify(result.items.slice(0,previous.length))!==JSON.stringify(previous))throw new Error('Existing item rows must be preserved.');
  const extractedData={...current.extractedData,items:result.items,itemExtraction:result.itemExtraction};
  tx.update(ref,{extractedData});
  return {invoice:{...current,extractedData}};
 });
}
