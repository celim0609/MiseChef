import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {getCustomerOrderTickets,buildCustomerTicketDocument,openCustomerTicketPreview} from './customerTickets';
import {buildTicketDocument,getOrderTickets,REORDER_URL} from './orderTickets';
import {normalizeOrderFulfilments,normalizeStoreOrderItem} from './storeOrderSnapshot';
import OrderTicketPanel from './OrderTicketPanel';
import type {StoreOrder} from './types';
const order={id:'qa',storeId:'store',workspaceId:'store',storeName:'QA Store',orderNumber:'MC-QA',customerName:'Dr <QA> A very long customer name',phone:'+44 20 7946 0958 extension 12345',pickupCode:'QA12',pickupDate:'2026-12-07',pickupTime:'12:13',pickupLocationAddress:'QA Counter',fulfilmentMethod:'pickup',fulfilmentStatus:'New',orderSource:'pos',externalOrder:{source:'whatsapp'},customerRemarks:'General order remarks',notes:'Older replaced remarks',createdAt:'2026-12-03T04:00:00Z',payment:{status:'paid',amountMinor:987654321},items:[{productName:'Rice',quantity:2,selectedOptions:[{groupName:'Add-on',optionName:'Egg',quantity:2,priceAdjustment:98765}],notes:'No garlic',lineTotal:98765},{productName:'Rice',quantity:1,selectedOptions:[{groupName:'Protein',optionName:'Extra chicken'}],notes:'Normal seasoning',lineTotal:98765}]} as unknown as StoreOrder;

test('customer contact comes from saved order, follows name, and stays complete at bold 14pt',()=>{
 const before=JSON.stringify(order),ticket=getCustomerOrderTickets(order)[0],html=buildCustomerTicketDocument([ticket]);
 assert.ok(html.indexOf('customer-name')<html.lastIndexOf('customer-phone'));
 assert.ok(html.includes('+44 20 7946 0958 extension 12345'));assert.ok(html.includes('Dr &lt;QA&gt;'));
 assert.match(html,/\.customer-phone\{font-size:14pt;font-weight:bold/);
 assert.equal(JSON.stringify(order),before);
 assert.ok(buildCustomerTicketDocument(getCustomerOrderTickets({...order,phone:''})).includes('Phone not provided'));
});
test('separate customizations, option quantities and instruction categories are never merged',()=>{
 const ticket=getCustomerOrderTickets(order)[0],html=buildCustomerTicketDocument([ticket]);
 assert.equal(ticket.items.length,2);assert.equal(ticket.items[0].remarks,'No garlic');assert.equal(ticket.items[1].remarks,'Normal seasoning');
 assert.match(ticket.items[0].modifiers[0],/Egg ×4 total \(2 per meal\)/);
 assert.equal(ticket.orderRemarks,'General order remarks');assert.ok(!html.includes('Older replaced remarks'));
 assert.ok(html.includes('Total meal quantity: <b>3</b>'));assert.equal((html.match(/class="meal-name"/g)||[]).length,2);
 for(const financial of ['98765','987654321','priceAdjustment','amountMinor','deliveryFee'])assert.ok(!html.includes(financial),financial);
});
test('selected delivery trip retains its own address, instructions and identity through snapshot reload',()=>{
 const raw=[{id:'a',tripId:'saved-trip-a',date:'2026-12-07',time:'12:13',method:'delivery',notes:'Unit A, full first address',destination:{formattedAddress:'Unit A, full first address',deliveryInstructions:'Floor 8. Company A. East door.'},allocations:[{itemIndex:0,quantity:1}]},{id:'b',tripId:'saved-trip-b',date:'2026-12-08',time:'18:17',method:'delivery',notes:'',destination:{formattedAddress:'Unit B, full second address',deliveryInstructions:'Floor 2. Company B. West door.'},allocations:[{itemIndex:1,quantity:1}]}];
 const tickets=getCustomerOrderTickets({...order,manualOrder:{revision:1,draft:{},createdBy:'qa'},delivery:{recipient:{address:'Wrong address',instructions:'Wrong global unit'}},fulfilments:normalizeOrderFulfilments(raw)} as StoreOrder);
 const html=buildCustomerTicketDocument([tickets[1]]);
 assert.equal(tickets[1].tripId,'saved-trip-b');assert.equal(tickets[1].date,'2026-12-08');assert.equal(tickets[1].time,'18:17');
 for(const value of ['Unit B, full second address','Floor 2. Company B. West door.','Normal seasoning'])assert.ok(html.includes(value));
 for(const value of ['Unit A','Wrong address','Wrong global unit','No garlic','Pickup code','QA12'])assert.ok(!html.includes(value),value);
});
test('weekly component prints only purchased meal/options for selected fulfilment and retains daily notes',()=>{
 const item=normalizeStoreOrderItem({productName:'Weekly package',quantity:1,lineTotal:98765,weeklyPlanSnapshot:{meals:[{day:'mon',productName:'Monday chicken',selectedMealOptions:[{optionGroupName:'Protein',optionGroupType:'exchange',optionName:'Vegetarian tofu',priceAdjustmentMinor:98765}]},{day:'tue',productName:'Tuesday fish'}]}});
 const weekly={...order,items:[item],fulfilments:normalizeOrderFulfilments([{id:'mon',date:'2026-12-07',time:'12:19',method:'pickup',notes:'Monday classroom 4B only',allocations:[{itemIndex:0,quantity:1,componentDay:'mon'}]}])};
 const html=buildCustomerTicketDocument(getCustomerOrderTickets(weekly));
 for(const value of ['Monday chicken','Vegetarian tofu','Monday classroom 4B only','12:19'])assert.ok(html.includes(value));
 for(const value of ['Weekly package','Tuesday fish','98765'])assert.ok(!html.includes(value));
});
test('cash pickup unpaid remains clearly unpaid and missing optional remarks do not create empty sections',()=>{
 const pending={...order,phone:'',orderSource:'online',paymentMethodId:'cash_on_pickup',payment:{status:'pending'},notes:'',customerRemarks:'',items:[{...order.items[0],notes:''}]} as StoreOrder;
 const html=buildCustomerTicketDocument(getCustomerOrderTickets(pending));assert.match(html,/payment unpaid">PENDING \/ UNPAID/);assert.ok(!html.includes('class="remarks '));assert.ok(html.includes('Phone not provided'));assert.ok(html.includes('Pickup code'));
});
test('4/6/8 controls default to six, preview calculates pages and never shrinks typography',()=>{
 const ticket=getCustomerOrderTickets(order)[0];
 for(const layout of [4,6,8] as const){const html=buildCustomerTicketDocument([ticket],layout);assert.ok(html.includes(`value="${layout}" selected`));assert.match(html,/@page\{size:A4 portrait/);assert.match(html,/break-inside:avoid/);assert.ok(!html.includes('size-=')&&!html.includes('overflow:hidden'));assert.ok(html.includes('customerTicketsReady'));}
 assert.match(buildCustomerTicketDocument([ticket]),/value="6" selected/);assert.throws(()=>buildCustomerTicketDocument([]),/Select/);
 const panel=renderToStaticMarkup(React.createElement(OrderTicketPanel,{orders:[order]}));assert.match(panel,/Customer preview/);assert.match(panel,/Customer tickets per A4 page/);assert.match(panel,/<option value="6" selected/);
});
test('QR remains the existing public store URL and cannot encode private ticket contact information',()=>{
 const ticket=getCustomerOrderTickets(order)[0],html=buildCustomerTicketDocument([ticket]);const qr=html.match(/<svg class="qr"[\s\S]*?<\/svg>/)?.[0]||'';
 assert.ok(qr.includes('Scan to order again'));assert.ok(!qr.includes(ticket.phone));assert.ok(!qr.includes(ticket.customerName));assert.equal(REORDER_URL,'https://misechef.ai/store/misechef-s-grab-go-store');
 assert.ok(!html.includes('localStorage')&&!html.includes('fetch(')&&!html.includes('postMessage'));
});
test('existing Kitchen document code is byte-identical and customer projection never adds phone to Kitchen output',()=>{
 assert.equal(createHash('sha256').update(readFileSync(new URL('./orderTickets.ts',import.meta.url))).digest('hex'),'5872e3f7472d0c275cdfae59d83aca87dad003504a9cd89d02d68f7a5894539b');
 const before=buildTicketDocument(getOrderTickets(order),'kitchen');getCustomerOrderTickets(order);assert.equal(buildTicketDocument(getOrderTickets(order),'kitchen'),before);assert.ok(!before.includes(order.phone));
});
test('preview opens an isolated document and does not print without the explicit print action',()=>{
 const previous=globalThis.window;let prints=0,html='';
 globalThis.window={open:()=>({opener:null,document:{open(){},write(value:string){html=value;},close(){}},setTimeout(){},print(){prints++;}})} as unknown as Window & typeof globalThis;
 try{openCustomerTicketPreview(getCustomerOrderTickets(order));assert.equal(prints,0);assert.ok(html.includes('MC-QA'));}finally{globalThis.window=previous;}
});
