import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import ts from 'typescript';
import {posBusinessSource,posEventContracts} from './posUiScopeTestSupport';
const path='src/modules/store/StorePosPage.tsx';
const source=readFileSync(new URL('./StorePosPage.tsx',import.meta.url),'utf8');
const previous=execFileSync('git',['show',`b3d23a548ac57e22e1055552128efe2b6125da53:${path}`],{encoding:'utf8'});
function blurHandler(text:string,setNewOrderOpen:(value:boolean)=>void){
 const tree=ts.createSourceFile('page.tsx',text,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);let handler='';
 function visit(node:ts.Node){if(ts.isJsxAttribute(node)&&node.name.getText(tree)==='onBlur'&&node.initializer&&ts.isJsxExpression(node.initializer)&&node.initializer.expression)handler=node.initializer.expression.getText(tree);ts.forEachChild(node,visit);}visit(tree);
 assert.ok(handler);return new Function('setNewOrderOpen',ts.transpileModule(`return (${handler});`,{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText)(setNewOrderOpen);
}
test('Safari null-relatedTarget blur before click does not unmount Add Order',()=>{
 let oldOpen=true,open=true;
 const event={relatedTarget:null,currentTarget:{contains:()=>false}};
 blurHandler(previous,value=>{oldOpen=value;})(event);
 blurHandler(source,value=>{open=value;})(event);
 assert.equal(oldOpen,false,'baseline drops the click target before activation');
 assert.equal(open,true,'touch/Safari click target survives the focus transition');
});
test('keyboard focus leaving closes the menu while internal focus stays open',()=>{
 let open=true;const handler=blurHandler(source,value=>{open=value;});
 handler({relatedTarget:{},currentTarget:{contains:()=>true}});assert.equal(open,true);
 handler({relatedTarget:{},currentTarget:{contains:()=>false}});assert.equal(open,false);
});
test('outside-pointer and Escape remain available; financial, delivery and permission code and checkout guards stay identical',()=>{
 assert.match(source,/window.addEventListener\('pointerdown',closeOutside\)/);
 assert.match(source,/window.addEventListener\('keydown',closeEscape\)/);
 assert.equal(posBusinessSource(source),posBusinessSource(previous));
 assert.deepEqual(posEventContracts(source),posEventContracts(previous));
});
