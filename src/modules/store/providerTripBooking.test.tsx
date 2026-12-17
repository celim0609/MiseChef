import test from 'node:test';import assert from 'node:assert/strict';
import React from 'react';import {renderToStaticMarkup} from 'react-dom/server';
import DeliveryDispatchAction from './DeliveryDispatchAction';
import {deliveryOrderCase} from '../../../functions/fixtures/deliveryOrderCase.js';
import type {StoreOrder} from './types';
test('manual Store trips expose the existing quotation action without relying on a parent Manual flag',()=>{
 const order=deliveryOrderCase() as unknown as StoreOrder,day=order.fulfilments![0];order.manualOrder={revision:1,draft:{},createdBy:'synthetic'};day.deliveryArrangement='store';order.fulfilmentOperations[day.id]={kitchenStatus:'Ready'};
 const render=()=>renderToStaticMarkup(<DeliveryDispatchAction order={order} fulfilmentId={day.id} isUpdating={false} onDispatch={()=>{throw Error('Rendering must not call providers');}}/>);
 assert.match(render(),/Request Lalamove/);delete order.delivery;day.destination={formattedAddress:'Synthetic school',latitude:'3.2',longitude:'101.2'};assert.match(render(),/Request Lalamove/);assert.doesNotMatch(render(),/disabled=""/);
 day.deliveryArrangement='customer';assert.equal(render(),'');day.method='pickup';assert.equal(render(),'');
});
