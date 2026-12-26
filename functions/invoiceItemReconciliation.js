// Optional item discrepancies are review issues, never financial extraction failures.
export function reconcileOptionalItems(result,financial) {
 if(result.itemExtraction.status!=='complete'||!result.items.length)return result;
 const sum=result.items.reduce((n,item)=>n+Math.round(item.total*100),0);
 const candidates=[financial?.subtotalSource!=='missing'?financial?.subtotal:null,financial?.preRoundingSource!=='missing'?financial?.preRoundingTotal:null].filter(v=>typeof v==='number'&&Number.isFinite(v)).map(v=>Math.round(v*100));
 if(candidates.length&&!candidates.includes(sum))return {...result,itemExtraction:{...result.itemExtraction,status:'partial',nextRow:null,message:'Item amounts do not reconcile with the receipt totals. Review the rows before importing ingredients.'}};
 return result;
}
