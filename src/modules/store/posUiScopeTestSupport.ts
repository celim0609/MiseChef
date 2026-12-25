// Test-only scope comparison for the authorized POS presentation corrections.
import ts from 'typescript';
export function posBusinessSource(source:string){
 const tree=ts.createSourceFile('StorePosPage.tsx',source,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
 return tree.statements.filter(node=>!(ts.isImportDeclaration(node)&&(node.moduleSpecifier as ts.StringLiteral).text==='./posCheckoutPresentation')).map(node=>{
  if(!ts.isFunctionDeclaration(node)||node.name?.text!=='StorePosPage'||!node.body)return node.getText(tree);
  return node.parameters.map(parameter=>parameter.getText(tree)).join(',')+'\n'+node.body.statements.filter(statement=>{
   if(ts.isReturnStatement(statement))return false;
   if(ts.isVariableStatement(statement)&&statement.declarationList.declarations.some(declaration=>['externalMerchandiseMinor','externalCheckoutReasons'].includes(declaration.name.getText(tree))))return false;
   return true;
  }).map(statement=>statement.getText(tree).replace(', selected?:{serviceDate:string;menuDate:string}','').replace('{selected?.serviceDate && last.date!==selected.serviceDate && <p role="status" className="mb-2 text-xs text-amber-800">Selected service date {selected.serviceDate} is for the next Add. Last cart selection: {last.date} · {last.time}. Existing cart dates stay unchanged; edit the cart fulfilment date to reschedule.</p>}','')).join('\n');
 }).join('\n');
}
export function posEventContracts(source:string){
 const tree=ts.createSourceFile('StorePosPage.tsx',source,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX),contracts:string[]=[];
 function visit(node:ts.Node){
  if(ts.isJsxAttribute(node)&&['onClick','onChange','disabled','min','max','step','maxLength'].includes(node.name.getText(tree))){
   const text=node.getText(tree);
   // Source changes may now remove an ineligible hidden code; independently tested.
   if(!text.includes('setExternalSource'))contracts.push(text);
  }
  ts.forEachChild(node,visit);
 }
 visit(tree);return contracts.sort();
}
