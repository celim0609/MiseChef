import test from 'node:test';import assert from 'node:assert/strict';
import React from 'react';import {renderToStaticMarkup} from 'react-dom/server';
import DeliveryDispatchAction from './DeliveryDispatchAction';
import {readFileSync} from 'node:fs';
import ts from 'typescript';
const source=readFileSync(new URL('./ManualDeliveryBooking.tsx',import.meta.url),'utf8');
const module:any={};
const fakeService=new Proxy({},{get(){return ()=>{throw Error('Rendering must not call provider services');};}});
new Function('exports','React','useState','DeliveryDispatchAction','storeDeliveryService',ts.transpileModule(source.slice(source.indexOf('export default function')),{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.React}}).outputText)(module,React,React.useState,DeliveryDispatchAction,fakeService);
const ManualDeliveryBooking=module.default;
import {deliveryOrderCase} from '../../../functions/fixtures/deliveryOrderCase.js';
import type {StoreOrder} from './types';
test('manual Store trips expose the existing quotation action without relying on a parent Manual flag',()=>{
 const order=deliveryOrderCase() as unknown as StoreOrder,day=order.fulfilments![0];order.manualOrder={revision:1,draft:{},createdBy:'synthetic'};day.deliveryArrangement='store';order.fulfilmentOperations[day.id]={kitchenStatus:'Ready'};
 const render=()=>renderToStaticMarkup(<DeliveryDispatchAction order={order} fulfilmentId={day.id} isUpdating={false} onDispatch={()=>{throw Error('Rendering must not call providers');}}/>);
 assert.match(render(),/Request Lalamove/);assert.match(renderToStaticMarkup(<ManualDeliveryBooking order={order} fulfilmentId={day.id} canBookDelivery/>),/Request Lalamove/);delete order.delivery;day.destination={formattedAddress:'Synthetic school',latitude:'3.2',longitude:'101.2'};assert.match(render(),/Request Lalamove/);assert.doesNotMatch(render(),/disabled=""/);
 day.deliveryArrangement='customer';assert.equal(render(),'');day.method='pickup';assert.equal(render(),'');
});
