import type {PromotionCodeSnapshot} from './promotionCodeTypes';

// Explain the existing checkout guards; this projection never relaxes validation or prices an order.
export function posCheckoutBlockers(state:{creating:boolean;loading:boolean;hasItems:boolean;promotionReady:boolean;promotionError?:string;priceError?:string;code:string;codeApplied:boolean;codeBusy:boolean;codeError?:string;fullWeekPaymentConflict:boolean;feeReady:boolean;feeError?:string;hasRequiredOptions:boolean;lineErrors:string[]}){
 const reasons=[state.creating?'Saving this order. Please wait.':'',state.loading?'Loading the Store catalog.':'',!state.hasItems?'Add an item to continue.':'',!state.promotionReady?state.promotionError||'Wait for automatic promotion pricing to load.':'',state.priceError||'',state.code.trim()&&!state.codeApplied?(state.codeBusy?'Checking the promotion code.':state.codeError||'Apply or remove the promotion code before continuing. Dates, meals or discounts may have changed.'):'',state.fullWeekPaymentConflict?'5-Day Plans require the existing externally-paid workflow.':'',!state.feeReady?state.feeError||'Refresh the delivery estimate or enter an authorized manual delivery fee.':'',!state.hasRequiredOptions?'Complete the required product or set options.':'',...state.lineErrors.filter(Boolean)];
 return [...new Set(reasons.filter(Boolean))];
}

// Use the server-preview snapshot for code totals, just as the existing order submission does.
export function posCheckoutMerchandiseMinor(subtotal:number,discountMinor:number,snapshot:PromotionCodeSnapshot|null){
 return snapshot?.finalMerchandiseMinor ?? Math.round(subtotal*100)-discountMinor;
}

export function posCartScheduleNotice(mainDate:string,itemDate?:string){
 return mainDate&&itemDate&&mainDate!==itemDate?`Own fulfilment date: ${itemDate}. Main date ${mainDate} does not change this item; edit its fulfilment date below.`:'';
}
