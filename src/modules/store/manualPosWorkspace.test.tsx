import test from 'node:test';import assert from 'node:assert/strict';import React from 'react';import {renderToStaticMarkup} from 'react-dom/server';
import ManualPosWorkspace,{clampManualPanel,readManualPanel} from './ManualPosWorkspace';import {ManualPosThumbnail} from './ManualPosProductPicker';
test('split preference defaults, corrupt storage and out-of-range values are safe',()=>{
 assert.deepEqual(readManualPanel(null),{ratio:.4,collapsed:false});assert.deepEqual(readManualPanel('broken'),{ratio:.4,collapsed:false});assert.equal(readManualPanel('{"ratio":".6"}').ratio,.4);assert.equal(readManualPanel('{"ratio":20}').ratio,1);assert.deepEqual(readManualPanel('{"ratio":0.57,"collapsed":true}'),{ratio:.57,collapsed:true});
});
test('drag limits retain minimum customer and cart widths in both directions',()=>{
 for(const width of [652,900,1400]){assert.equal(clampManualPanel(-1,width)*width,280);assert.ok(Math.abs(clampManualPanel(2,width)*width-(width-372))<1e-9);assert.equal(clampManualPanel(.4,width),Math.min((width-372)/width,Math.max(280/width,.4)));}
 assert.equal(clampManualPanel(NaN,1000),.4);assert.equal(readManualPanel(JSON.stringify({ratio:clampManualPanel(1,3000)})).ratio,clampManualPanel(1,3000));
});
test('split renders both live panels with an accessible separator and toggle',()=>{
 const html=renderToStaticMarkup(<ManualPosWorkspace><section>Customer fields</section><aside>Cart details</aside></ManualPosWorkspace>);assert.match(html,/role="separator"/);assert.match(html,/aria-orientation="vertical"/);assert.match(html,/aria-expanded="true"/);assert.match(html,/Customer fields/);assert.match(html,/Cart details/);assert.match(html,/--manual-left-width:40%/);
});
test('missing product images render a clean decorative placeholder',()=>{const html=renderToStaticMarkup(<ManualPosThumbnail/>);assert.match(html,/<svg/);assert.ok(!html.includes('<img'));assert.match(html,/aria-hidden="true"/);});
