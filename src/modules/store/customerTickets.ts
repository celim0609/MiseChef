import { canonicalFulfilmentDestination } from '../../../functions/storeFulfilmentCanonical.js';
import { legacyDailyFulfilments } from '../../../functions/legacyDailyFulfilments.js';
import { getOrderTickets, reorderQrSvg } from './orderTickets';
import { officialTicketLogo } from './officialTicketLogo';
import type { MealOptionSnapshot, StoreOrder, StoreOrderItem } from './types';

export type CustomerTicketLayout = 4 | 6 | 8;
export interface CustomerTicket {
  key: string; orderId: string; fulfilmentId?: string; tripId?: string;
  storeName: string; orderNumber: string; pickupCode: string;
  customerName: string; phone: string; date: string; time: string;
  method: string; address: string; paid: boolean; source: string;
  items: Array<{name: string; quantity: number; modifiers: string[]; remarks: string}>;
  orderRemarks: string; fulfilmentRemarks: string; deliveryInstructions: string;
}
const text = (value: unknown) => typeof value === 'string' ? value.trim() : '';
const options = (meal?: MealOptionSnapshot) => (meal?.selectedMealOptions || []).map(option =>
  `${option.optionGroupType === 'exchange' ? 'Exchange / replacement · ' : ''}${option.optionGroupName}: ${option.optionName}`);
const purchasedItem = (item: StoreOrderItem, quantity: number) => ({name:item.productName,quantity,remarks:text(item.notes),
  modifiers:[...(item.selectedOptions || []).map(option => {
    const perMeal = option.quantity || 1;
    return `${option.groupName}: ${option.optionName}${perMeal > 1 || quantity > 1 ? ` ×${perMeal * quantity} total (${perMeal} per meal)` : ''}`;
  }), ...(item.setSnapshot?.selectedGroups || []).map(group => `${group.groupName}: ${group.productName}`), ...options(item.healthyLunchSnapshot)]});

// Staff-only projection from the purchased order. No profile/catalogue lookups,
// financial fields, internal edit notes or private data in the public QR URL.
export function getCustomerOrderTickets(order: StoreOrder): CustomerTicket[] {
  const days: NonNullable<StoreOrder['fulfilments']> = order.fulfilments || legacyDailyFulfilments(order) || [];
  const recipient = order.delivery?.recipient as {phoneE164?: string; name?: string} | undefined;
  return getOrderTickets(order).map(ticket => {
    const day = days.find(entry => entry.id === ticket.fulfilmentId);
    const weekly = order.weeklyFulfilments?.find(entry => entry.day === ticket.weeklyDay && entry.date === ticket.date);
    const items = day ? day.allocations.map(allocation => {
      const item = order.items[allocation.itemIndex];
      if (!allocation.componentDay) return purchasedItem(item,allocation.quantity);
      const meal = item.weeklyPlanSnapshot!.meals.find(entry => entry.day === allocation.componentDay)!;
      return {name:meal.productName,quantity:allocation.quantity,modifiers:options(meal),remarks:text(item.notes)};
    }) : weekly ? [{name:weekly.productName,quantity:weekly.quantity,modifiers:options(weekly),remarks:''}]
      : order.items.map(item => purchasedItem(item,item.quantity));
    return {key:ticket.key,orderId:order.id,fulfilmentId:ticket.fulfilmentId,tripId:day?.tripId,
      storeName:ticket.storeName,orderNumber:ticket.orderNumber,pickupCode:ticket.method === 'pickup' ? ticket.pickupCode : '',
      customerName:text(order.customerName) || text(recipient?.name) || 'Customer not provided',
      phone:text(order.phone) || (ticket.method === 'delivery' ? text(recipient?.phoneE164) : ''),
      date:ticket.date,time:ticket.time,method:ticket.method,
      address:ticket.method === 'delivery' && day?.destination ? canonicalFulfilmentDestination(order,day).address : text(ticket.address),
      paid:ticket.paid === true,source:ticket.source || 'Online Store',items,
      orderRemarks:text(order.customerRemarks ?? order.notes),
      fulfilmentRemarks:day && !(order.manualOrder && ticket.method === 'delivery') ? text(day.notes) : '',
      deliveryInstructions:ticket.method === 'delivery' ? canonicalFulfilmentDestination(order,day).instructions : ''};
  });
}
const esc = (value: string | number) => String(value).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
const dateLabel = (date: string) => new Intl.DateTimeFormat('en-MY',{timeZone:'Asia/Kuala_Lumpur',weekday:'short',day:'numeric',month:'short',year:'numeric'}).format(new Date(`${date}T12:00:00+08:00`));
export function buildCustomerTicketDocument(tickets: CustomerTicket[], layout: CustomerTicketLayout = 6, reprint = false) {
  if (!tickets.length) throw new Error('Select at least one fulfilment.');
  if (![4,6,8].includes(layout)) throw new Error('Choose 4, 6 or 8 customer tickets per page.');
  const section = (label: string, value: string, kind = '') => value ? `<section class="remarks ${kind}"><b>${label}</b><p>${esc(value)}</p></section>` : '';
  const cards = tickets.map(ticket => `<article class="customer-ticket" data-ticket-key="${esc(ticket.key)}"><div class="ticket-content">
    <header><div class="brand"><div class="logo">${officialTicketLogo}</div><div><b>${esc(ticket.storeName)}</b><div class="order-number">${esc(ticket.orderNumber)} <span class="reprint">${reprint?'REPRINT':''}</span></div></div></div><span class="payment ${ticket.paid?'paid':'unpaid'}">${ticket.paid?'PAID':'PENDING / UNPAID'}</span></header>
    <div class="schedule"><time datetime="${esc(ticket.date)}T${esc(ticket.time)}:00+08:00">${esc(ticket.time || 'Time not provided')}</time><div class="schedule-details"><div class="date">${esc(dateLabel(ticket.date))}</div><strong>${ticket.method === 'delivery'?'Delivery':'Pickup'}</strong></div></div>
    <div class="customer-contact"><div class="customer-name">${esc(ticket.customerName)}</div><div class="customer-phone">${esc(ticket.phone || 'Phone not provided')}</div></div>
    <section class="address ${ticket.method === 'pickup'?'pickup':'delivery'}">${ticket.method === 'delivery'?'<b>DELIVERY ADDRESS</b>':''}<p>${esc(ticket.address || (ticket.method === 'delivery'?'ADDRESS MISSING — VERIFY BEFORE DISPATCH':'Location not specified'))}</p></section>
    <ol class="meals">${ticket.items.map((item,index) => `<li data-meal="${index+1}"><div class="meal-name"><b class="quantity">${esc(item.quantity)} ×</b> <strong>${esc(item.name)}</strong></div>${item.modifiers.length?`<ul class="modifiers">${item.modifiers.map(modifier=>`<li>${esc(modifier.replace(/^Exchange \/ replacement · /,'Exchange · '))}</li>`).join('')}</ul>`:''}${section('Meal remarks',item.remarks,'meal-remarks')}</li>`).join('')}</ol>
    ${section('Order remarks',ticket.orderRemarks)}${section('Fulfilment remarks',ticket.fulfilmentRemarks)}${section('Delivery instructions',ticket.deliveryInstructions,'delivery-remarks')}
    <footer><div><div class="total-meals">Meals: <b>${ticket.items.reduce((sum,item)=>sum+item.quantity,0)}</b></div>${ticket.method === 'pickup'?`<div class="pickup-code">Pickup code <b>${esc(ticket.pickupCode || 'Not provided')}</b></div>`:''}<small>Thank you · ${esc(ticket.source)}</small><small>Scan to order again</small></div><div class="reorder">${reorderQrSvg()}</div></footer>
  </div></article>`).join('');
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="referrer" content="no-referrer"><title>Customer Tickets V2</title><style>
@page{size:A4 portrait;margin:0}*{box-sizing:border-box}html,body{margin:0;color:#000;font-family:Arial,Helvetica,sans-serif}body{background:#ddd;font-size:11pt;line-height:1.12}button,select{font:inherit}nav{padding:12px;background:#fff;position:sticky;top:0;z-index:2;box-shadow:0 1px 4px #888}nav label,nav button{margin-right:12px}nav button{padding:8px 14px}#print-error{display:block;font-weight:bold;margin-top:6px}#print-error:empty{display:none}
.sheet{width:210mm;height:297mm;padding:6mm;background:#fff;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));grid-template-rows:repeat(var(--rows),minmax(0,1fr));break-after:page;page-break-after:always}.sheet:last-of-type{break-after:auto;page-break-after:auto}.sheet.single{grid-template-columns:1fr}.sheet.overfull{height:auto;min-height:297mm;grid-template-rows:auto}.customer-ticket{padding:1.5mm;border:.2mm dashed #555;min-width:0;min-height:0;break-inside:avoid;page-break-inside:avoid;overflow-wrap:anywhere}.ticket-content{display:flex;flex-direction:column;min-height:100%;width:100%}header,.brand,.schedule,footer{display:flex;align-items:center;justify-content:space-between;gap:2mm}.brand{justify-content:flex-start;min-width:0}.brand>div:last-child{line-height:1.05}.brand b{display:block;font-size:10pt;line-height:1.05}.brand small{display:block;font-size:8pt;font-weight:normal}.logo{width:6mm;height:6mm;flex:none}.logo svg{display:block;width:100%;height:100%}.payment{border:.3mm solid #000;padding:.8mm;font-size:8pt;font-weight:bold;flex:none}.order-number{font-size:9.5pt;line-height:1.05;margin:.2mm 0}.reprint{font-weight:bold}.schedule time{font-size:18pt;font-weight:bold;line-height:1.05}.schedule strong{font-size:11pt}.schedule-details{display:flex;align-items:center;gap:1mm;text-align:right}.date{font-size:12pt;font-weight:bold;margin:.3mm 0}.customer-contact{display:flex;flex-wrap:wrap;align-items:baseline;column-gap:2mm}.customer-name{flex:1 1 auto;min-width:0;font-size:13pt;font-weight:bold;white-space:pre-wrap}.customer-phone{font-size:14pt;font-weight:bold;white-space:pre-wrap;max-width:100%;margin:0}.address{font-size:10.5pt;margin:.5mm 0}.address>b{font-size:8pt;letter-spacing:.05em}.address.pickup{font-size:9.5pt;line-height:1.1}.address.pickup p{margin:.2mm 0}.address:has(+.meals){margin:.3mm 0}.address p{margin:.5mm 0;white-space:pre-wrap}.meals{list-style:none;margin:.5mm 0;padding:0}.meals>li{border-top:.2mm solid #777;padding:.5mm 0}.meal-name{font-size:11.5pt}.quantity{font-size:15pt;white-space:nowrap}.modifiers{font-size:10.5pt;list-style:none;margin:.3mm 0 0;padding:0}.modifiers li{white-space:pre-wrap;margin:.3mm 0}.remarks{font-size:11.5pt;margin:.3mm 0;white-space:pre-wrap}.remarks>b{font-size:9pt;margin-right:1mm}.remarks>b:after{content:":"}.remarks p{display:inline;font-weight:bold;margin:0}.meal-remarks{margin-left:1mm}.total-meals{font-size:10pt;font-weight:bold;margin:.5mm 0}footer{margin-top:.4mm;border-top:.2mm solid #000;padding-top:.4mm;flex-shrink:0;font-size:10pt}footer small{display:block;font-size:8pt}.pickup-code{margin-bottom:.3mm}.pickup-code b{font-size:14pt}.qr{width:19mm;height:19mm;display:block;shape-rendering:crispEdges}.reorder{flex:none;text-align:center}.reorder small{font-size:7pt}.measure{position:absolute;left:-10000px;top:0;width:99mm;background:#fff}.measure .customer-ticket{width:99mm}.measure .ticket-content{min-height:0}#tickets[hidden]{display:none!important}
@media screen{.sheet{margin:12px auto;box-shadow:0 1px 5px #777}}@media print{body{background:#fff}nav,.measure{display:none!important}.sheet{margin:0;box-shadow:none}.customer-ticket{color:#000}body[data-overflow="true"] #pages{display:none}}
</style></head><body class="customer-ticket-v2"><nav aria-label="Customer ticket print controls"><label>Tickets per A4 page <select id="layout"><option value="4"${layout===4?' selected':''}>4 (2 × 2)</option><option value="6"${layout===6?' selected':''}>6 (2 × 3)</option><option value="8"${layout===8?' selected':''}>8 (2 × 4)</option></select></label><button id="print" type="button">Print / Save PDF</button><span id="summary" role="status">Preparing ${tickets.length} selected ticket${tickets.length===1?'':'s'}…</span><span id="print-error" role="alert"></span></nav><div id="pages"></div><div id="tickets" hidden>${cards}</div><noscript>Enable JavaScript to paginate these tickets safely. No ticket is printed without a checked layout.</noscript><script>
${customerTicketPaginationScript}
</script></body></html>`;
}

// Measure real rendered content at its fixed physical typography; never shrink
// contact details or silently cut off content. Oversized pages fail closed.
export const customerTicketPaginationScript = String.raw`
const requested=document.getElementById('layout'),pages=document.getElementById('pages'),error=document.getElementById('print-error');
const originals=Array.from(document.querySelectorAll('#tickets>article'));
let ready=false;
window.paginateCustomerTickets=async function(){
 ready=false;document.getElementById('print').disabled=true;await document.fonts.ready;
 const measure=document.createElement('div');measure.className='measure';document.body.append(measure);
 const mm=document.createElement('div');mm.style.width='100mm';measure.append(mm);const scale=mm.getBoundingClientRect().width/100;mm.remove();
 const capacities=[8,6,4,2,1].filter(n=>n<=Number(requested.value));let enlarged=0,overflow=false;
 const records=originals.map(original=>{let capacity=0;for(const n of capacities){const card=original.cloneNode(true);card.style.width=(n===1?198:99)+'mm';measure.append(card);const height=card.getBoundingClientRect().height;const widthOK=card.scrollWidth<=card.clientWidth+1;card.remove();if(widthOK&&height<=285*scale/(n===1?1:n/2)-2){capacity=n;break;}}if(!capacity)overflow=true;if(capacity<Number(requested.value))enlarged++;return{original,capacity:capacity||1,oversized:!capacity};});measure.remove();
 pages.replaceChildren();let sheet,count=0,capacity=0;for(const record of records){if(!sheet||count>=capacity||record.capacity!==capacity){sheet=document.createElement('section');sheet.className='sheet'+(record.capacity===1?' single':'')+(record.oversized?' overfull':'');capacity=record.capacity;sheet.dataset.capacity=String(capacity);sheet.style.setProperty('--rows',String(capacity===1?1:capacity/2));pages.append(sheet);count=0;}sheet.append(record.original.cloneNode(true));count++;}
 for(const card of pages.querySelectorAll('article')){const content=card.querySelector('.ticket-content');const style=getComputedStyle(card);if(content.getBoundingClientRect().height>card.clientHeight-parseFloat(style.paddingTop)-parseFloat(style.paddingBottom)+1||card.scrollWidth>card.clientWidth+1)overflow=true;}
 document.body.dataset.overflow=String(overflow);error.textContent=overflow?'A selected ticket exceeds a full A4 page at readable type sizes. Printing is blocked; the full content is retained. Select fewer items for this ticket or use the full order detail.':'';
 document.getElementById('summary').textContent=originals.length+' selected ticket'+(originals.length===1?'':'s')+' · '+(overflow?'printing blocked':pages.children.length+' A4 page'+(pages.children.length===1?'':'s'))+(enlarged?' · '+enlarged+' tickets enlarged for readability':'');
 document.getElementById('print').disabled=overflow;ready=!overflow;return ready;
};
window.printCustomerTickets=async function(){if(!await window.paginateCustomerTickets())return;window.print();};
requested.addEventListener('change',window.paginateCustomerTickets);document.getElementById('print').addEventListener('click',window.printCustomerTickets);
window.addEventListener('beforeprint',function(){if(!ready)document.body.dataset.overflow='true';});
window.customerTicketsReady=window.paginateCustomerTickets();
`;

export function openCustomerTicketPreview(tickets: CustomerTicket[], layout: CustomerTicketLayout = 6, reprint = false, print = false) {
  const html = buildCustomerTicketDocument(tickets,layout,reprint);
  const popup = window.open('','_blank','width=1000,height=950');
  if (!popup) throw new Error('Allow pop-ups to preview customer tickets.');
  try {popup.opener=null;} catch { /* Keep the document isolated when supported. */ }
  popup.document.open();popup.document.write(html);popup.document.close();
  if (print) popup.setTimeout(()=>{const page=popup as Window & {customerTicketsReady?:Promise<boolean>;printCustomerTickets?:()=>Promise<void>};void page.customerTicketsReady?.then(ok=>{if(ok){page.focus();void page.printCustomerTickets?.();}});},100);
}
