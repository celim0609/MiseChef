// Extraction remains evidence for staff review; ambiguous instructions never choose an arrangement.
export function reviewPastedDeliveryLine(line) {
 return {...line,extractedMethod:line.method,method:line.method==='delivery'?'':line.method==='customer_delivery'?'delivery':line.method};
}
export function pastedDeliveryFees(preview) {
 return [...(preview.deliveryFee==null?[]:[{amount:preview.deliveryFee,scope:'order'}]),
  ...preview.lines.flatMap(line=>line.deliveryFee==null?[]:[{amount:line.deliveryFee,date:line.date,time:line.time,address:line.address,scope:'trip'}])];
}
