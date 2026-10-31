import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';
const root=process.cwd(),out=path.join(root,'work/evidence/layout');await fs.mkdir(out,{recursive:true});
const req=createRequire(path.join(root,'package.json')),esbuild=createRequire(req.resolve('vite'))('esbuild');
const built=await esbuild.build({entryPoints:['src/core/agentRuntime/canvasLayout.ts'],bundle:true,platform:'node',format:'esm',write:false});
const file=path.join(out,'layout.mjs');await fs.writeFile(file,built.outputFiles[0].text);const api=await import(pathToFileURL(file).href+'?v='+Date.now());
const node=(id,x=0,y=0,w=320,h=220,extra={})=>({id,type:'prompt',position:{x,y},measured:{width:w,height:h},data:{status:'idle'},...extra});
const overlap=(a,b)=>a.position.x<b.position.x+b.width&&a.position.x+a.width>b.position.x&&a.position.y<b.position.y+b.height&&a.position.y+a.height>b.position.y;
let nodes=[node('a',0,0,900,500),node('b',0,0,120,800),node('fixed',0,0,1600,900,{draggable:false})],edges=[{id:'ab',source:'a',target:'b'}];
let plan=api.planCanvasLayout(nodes,edges,{scope:'board'}),after=api.materializeWorkbenchTransaction(nodes,edges,plan.transaction);
assert.deepEqual(after.find(n=>n.id==='fixed').position,{x:0,y:0});
for(let i=0;i<after.length;i++)for(let j=i+1;j<after.length;j++){const size=n=>({...n,...api.canvasNodeSize(n,nodes)});assert(!overlap(size(after[i]),size(after[j])));}
assert(after.find(n=>n.id==='b').position.x>=after.find(n=>n.id==='a').position.x+900);
nodes=[node('g',50,60,700,600,{type:'group'}),node('inner',40,50,300,250,{type:'group',parentId:'g'}),node('child',12,20,200,100,{parentId:'inner'}),node('outside',30,30)];
plan=api.planCanvasLayout(nodes,[],{scope:'board'});after=api.materializeWorkbenchTransaction(nodes,[],plan.transaction);
assert.deepEqual(after.find(n=>n.id==='child').position,nodes[2].position);assert.deepEqual(after.find(n=>n.id==='inner').position,nodes[1].position);
plan=api.planCanvasLayout(nodes,[],{scope:'selection',nodeIds:['outside']});after=api.materializeWorkbenchTransaction(nodes,[],plan.transaction);assert.deepEqual(after.filter(n=>n.id!=='outside'),nodes.filter(n=>n.id!=='outside'));
nodes=[node('a'),node('b')];plan=api.planCanvasLayout(nodes,[],{scope:'board',groupTitle:'素材区',names:{a:'主素材'}});after=api.materializeWorkbenchTransaction(nodes,[],plan.transaction);assert.equal(after.find(n=>n.id==='a').data.name,'主素材');assert.equal(after.filter(n=>n.type==='group').length,1);assert(after.find(n=>n.id==='a').parentId);
assert.equal(after.find(n=>n.id==='a').extent,undefined,'普通分区成员应允许拖出脱组');
nodes=[node('a',0,0),node('b',0,0),node('block',0,300,400,250,{draggable:false})];plan=api.planCanvasLayout(nodes,[],{scope:'board',groupTitle:'安全分区'});after=api.materializeWorkbenchTransaction(nodes,[],plan.transaction);assert(!overlap({...after.find(n=>n.type==='group'),...api.canvasNodeSize(after.find(n=>n.type==='group'),after)},{...after.find(n=>n.id==='block'),width:400,height:250}),'分区包围框不能覆盖非成员固定节点');
assert.throws(()=>api.materializeWorkbenchTransaction(nodes,[],{patches:[{id:'missing',position:{x:0,y:0}}]}));
// 固定上游应成为DAG方向锚点，而不是把后继放到它的左侧。
nodes=[node('anchor',1000,0,800,400,{draggable:false}),node('next',0,0,320,220)];plan=api.planCanvasLayout(nodes,[{source:'anchor',target:'next'}],{scope:'board'});after=api.materializeWorkbenchTransaction(nodes,[],plan.transaction);assert(after.find(n=>n.id==='next').position.x>=1880);
// 装载真实Zustand boardStore，只隔离其外部协议/持久化依赖，实际undo保持原实现。
const ts=req('typescript'),source=ts.createSourceFile('boardStore.ts',await fs.readFile('src/core/stores/boardStore.ts','utf8'),ts.ScriptTarget.Latest,true),imports=new Map();
for(const n of source.statements)if(ts.isImportDeclaration(n)&&n.importClause?.namedBindings&&ts.isNamedImports(n.importClause.namedBindings))imports.set(n.moduleSpecifier.text,n.importClause.namedBindings.elements.filter(e=>!e.isTypeOnly).map(e=>(e.propertyName??e.name).text));
const stubs={uid:'()=>"test-id"',saveJSON:'async()=>{}',loadJSON:'async()=>null',loadJSONChecked:'async()=>({ok:true,value:null})',externalizeBoards:'async v=>v',hydrateBoards:'async v=>v',gcBlobs:'async()=>{}',STYLE_CATEGORIES:'[]',genPrefFor:'()=>({})',useDirector:'{getState:()=>({projects:[],archived:[]})}'};
const storeBuilt=await esbuild.build({stdin:{contents:"export {useBoard} from './src/core/stores/boardStore';",resolveDir:root,loader:'ts'},bundle:true,platform:'node',format:'cjs',write:false,packages:'external',plugins:[{name:'原Store外部边界',setup(b){b.onResolve({filter:/.*/},a=>a.importer.replaceAll('\\','/').endsWith('/stores/boardStore.ts')&&a.path.startsWith('.')&&!a.path.endsWith('/canvasLayout')?{path:a.path,namespace:'store-stub'}:undefined);b.onResolve({filter:/.*/},a=>a.kind==='dynamic-import'?{path:a.path,external:true}:undefined);b.onLoad({filter:/.*/,namespace:'store-stub'},a=>({contents:(imports.get(a.path)??[]).map(name=>`export const ${name}=${stubs[name]??'()=>{throw Error("未授权外部路径")}'}`).join(';')}));}}]});
const storeFile=path.join(out,'board-store.cjs');await fs.writeFile(storeFile,storeBuilt.outputFiles[0].text);const {useBoard}=req(storeFile);
nodes=[node('a'),node('b')];useBoard.setState({loaded:true,activeId:'board',boards:{board:{meta:{id:'board',name:'测试',updatedAt:1},nodes,edges:[]}},nodes,edges:[]});
const original=structuredClone(nodes),fingerprint=api.workbenchBoardFingerprint(nodes,[]);plan=api.planCanvasLayout(nodes,[],{scope:'board',groupTitle:'分区',names:{a:'主体'}});
useBoard.getState().applyWorkbenchTransaction('board',fingerprint,plan.transaction);assert(useBoard.getState().canUndo);assert.equal(useBoard.getState().nodes.length,3);
assert.throws(()=>useBoard.getState().applyWorkbenchTransaction('board',fingerprint,plan.transaction));assert.equal(useBoard.getState().nodes.length,3);
useBoard.getState().undo();assert.deepEqual(useBoard.getState().nodes,original);assert.equal(useBoard.getState().canUndo,false);useBoard.getState().redo();assert.equal(useBoard.getState().nodes.length,3);
const unchanged=structuredClone(useBoard.getState().nodes);assert.throws(()=>useBoard.getState().applyWorkbenchTransaction('board',api.workbenchBoardFingerprint(unchanged,[]),{patches:[{id:'a',position:{x:55,y:44}},{id:'missing',position:{x:11,y:22}}]}));assert.deepEqual(useBoard.getState().nodes,unchanged);
console.log('PASS layout: 变尺寸避碰、超大固定节点、DAG方向、嵌套组、局部范围、分区/命名、原子拒绝');
