import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {buildManualOrder} from '../../../functions/manualPosOrders.js';
import {printManualReceipt,printCustomerInvoice} from './posWalkIn';
import {getOrderTickets} from './orderTickets';
import {getStoreOrderBreakdown} from './storeOrderBreakdown';
import type {StoreOrder} from './types';

test('recorded incident receipt and invoice preserve five delivery trips and accepted RM154.70 payable',()=>{
 const fixture=JSON.parse(readFileSync(new URL('../../../functions/fixtures/deliveryTripIncident.json',import.meta.url),'utf8'));
 const built=buildManualOrder({source:'whatsapp',customerName:'Regression',lines:fixture.lines},{store:{id:'s',workspaceId:'s'},products:fixture.products,optionGroups:[],sets:[]},new Date('2026-11-28T04:00:00Z'),{owner:true});
 const order={...built,id:'fixture-only',orderNumber:'INCIDENT',storeName:'Fixture',currency:'MYR',manualOrder:{draft:{}},createdAt:'2026-11-28T04:00:00Z',payment:{status:'paid',amountMinor:15470},total:fixture.expected.total,totals:{merchandiseSubtotal:fixture.expected.subtotal,discountTotal:0,discountedMerchandiseTotal:fixture.expected.subtotal,deliveryFee:fixture.expected.delivery,grandTotal:fixture.expected.total}} as unknown as StoreOrder;
 assert.equal(getOrderTickets(order).length,5);assert.equal(getStoreOrderBreakdown(order).deliveryFee,53);assert.equal(order.payment.amountMinor,15470);
 let html='';const previous=globalThis.window;
 Object.assign(globalThis,{window:{open:()=>({document:{open(){},write(value:string){html=value;},close(){},readyState:'complete'},focus(){},print(){}}),setTimeout:(callback:()=>void)=>callback()}});
 try {for(const print of [printManualReceipt,printCustomerInvoice]) {print(order);assert.match(html,/MYR 101\.70/);assert.match(html,/MYR 53\.00/);assert.match(html,/MYR 154\.70/);assert.equal((html.match(/· delivery/g)||[]).length,5);assert.doesNotMatch(html,/186\.50|84\.80/);}} finally {Object.assign(globalThis,{window:previous});}
});
