/** P10d2：签名不含像素/坐标，同时保留内容、连接与阅读顺序变更。 */
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),ts=require('typescript');
const source=(await readFile('src/core/stores/boardSelectors.ts','utf8')).replace("import {useMemo} from 'react';",'const useMemo=f=>f();').replace("import {useBoard} from './boardStore';",'const useBoard=()=>{};');
const code=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ES2022}}).outputText;
const {boardContentSignature:content,boardInputSignature:input,useBoardContentNodes}=await import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'));
const n=(id,type='image',x=0,y=0,parentId)=>({id,type,parentId,position:{x,y},data:{src:id,status:'done'}});
const edge=(source,target)=>({id:source+'-'+target,source,target,sourceHandle:'out',targetHandle:'in'});
let checks=0;const same=(a,b,message)=>{assert.equal(a,b,message);checks++;},different=(a,b,message)=>{assert.notEqual(a,b,message);checks++;};
const nodes=[n('a','image',0,0),n('b','image',0,200),n('target','imageGen'),n('other','image'),n('prompt','prompt',0,-200)],edges=[edge('a','target'),edge('b','target'),edge('prompt','target')];
const move=(nodes,id,position)=>nodes.map(n=>n.id===id?{...n,position}:n);
same(content(nodes),content(move(nodes,'a',{x:5,y:5})),'位置不能使内容面板更新');
same(input(nodes,edges,'target'),input(move(nodes,'a',{x:5,y:5}),edges,'target'),'同阅读顺序的小幅移动不更新输入');
different(input(nodes,edges,'target'),input(move(nodes,'a',{x:5,y:250}),edges,'target'),'跨行拖动必须更新参考顺序');
same(input(nodes,edges,'target'),input(move(nodes,'other',{x:5,y:250}),edges,'target'),'无关节点移动不更新输入');
const change=(id,patch)=>nodes.map(n=>n.id===id?{...n,data:{...n.data,...patch}}:n);
different(content(nodes),content(change('a',{src:'new'})),'换图更新内容面板');
different(input(nodes,edges,'target'),input(change('a',{src:'new'}),edges,'target'),'换图更新依赖输入');
same(input(nodes,edges,'target'),input(change('other',{src:'new'}),edges,'target'),'无关内容不更新单节点输入');
different(input(nodes,edges,'prompt',true),input(change('b',{name:'新图名'}),edges,'prompt',true),'提示词同路参考图标签实时更新');
different(content(nodes),content(nodes.map(n=>n.id==='a'?{...n,selected:true}:n)),'生产面板选集实时更新');
different(content(nodes),content(nodes.slice(1)),'增删节点改变集合');
different(input(nodes,edges,'target'),input(nodes,edges.slice(1),'target'),'删除连接更新输入');
different(input(nodes,edges,'target'),input(nodes,edges.map((e,i)=>i?e:{...e,sourceHandle:'shot-1'}),'target'),'端口变更更新输入');
const group=[n('g','group'),n('nested','group',0,0,'g'),n('a','image',0,0,'nested'),n('b','image',0,200,'nested'),n('target','imageGen'),n('text','prompt')],groupEdges=[edge('g','target'),edge('text','b')];
same(input(group,groupEdges,'target'),input(move(group,'a',{x:10,y:10}),groupEdges,'target'),'组内同序拖动不更新输入');
different(input(group,groupEdges,'target'),input(move(group,'a',{x:10,y:250}),groupEdges,'target'),'嵌套组顺序变化保留');
different(input(group,groupEdges,'target'),input(group.map(n=>n.id==='a'?{...n,parentId:'g'}:n),groupEdges,'target'),'成员归属变化保留');
different(input(group,groupEdges,'target'),input(group.map(n=>n.id==='text'?{...n,data:{text:'新稿'}}:n),groupEdges,'target'),'递归上游内容变化保留');
const shared=[...group,n('first','combine',0,-200),n('second','combine',0,-100)],sharedEdges=[edge('first','target'),edge('second','target'),...groupEdges,edge('a','first'),edge('b','second')];
different(input(shared,sharedEdges,'target'),input(move(shared,'a',{x:10,y:250}),sharedEdges,'target'),'成员先经其他分支访问后，组内顺序仍须独立记录');
const parents=[n('g1','group',0,0),n('g2','group',0,500),n('a','image',0,0,'g1'),n('b','image',0,0,'g2'),n('target','imageGen')],parentEdges=[edge('a','target'),edge('b','target')];
different(input(parents,parentEdges,'target'),input(move(parents,'g1',{x:0,y:1000}),parentEdges,'target'),'移动父组导致绝对阅读顺序变化仍更新');
const large=nodes.map(n=>({...n,data:{src:'data:image/png;base64,'+'a'.repeat(8*1024*1024)}}));
assert.ok(content(large).length<1000&&input(large,edges,'target').length<1000,'短签名不得串入大图');checks++;
same(input(nodes,[...edges,edge('target','a')],'target'),input(nodes,[...edges,edge('target','a')],'target'),'旧循环图安全终止且稳定');
let reads=0;const boardHook=selector=>selector({nodes});boardHook.getState=()=>{reads++;return {nodes};};
assert.deepEqual(useBoardContentNodes(boardHook,false),[],'关闭的内容面板不能缓存包含旧图片的整组节点');checks++;
assert.equal(reads,0,'关闭时不读取和持有节点快照');checks++;
assert.equal(useBoardContentNodes(boardHook,true),nodes,'打开后使用现有节点引用');checks++;
// 精确订阅后，原来由整组 nodes effect 执行的预览作废仍须响应拖动。
for(const file of ['src/modules/agent/AgentSharedOutputControls.tsx','src/modules/studio/scripts/SegmentWriter.tsx']){
 const source=await readFile(file,'utf8'),tree=ts.createSourceFile(file,source,99,true);let effect,clearSource;
 const walk=n=>{if(ts.isCallExpression(n)&&n.expression.getText(tree)==='useEffect'&&n.arguments[0]?.getText(tree).includes('useBoard.subscribe'))effect=n.arguments[0].getText(tree);if(ts.isVariableDeclaration(n)&&n.name.getText(tree)==='clear')clearSource=n.initializer?.getText(tree);ts.forEachChild(n,walk);};walk(tree);
 assert.ok(effect,file+' 必须在无 React 整组订阅时保留原拖动作废');checks++;
 let listener,unsubscribed=false,preview={id:'pending'},reading=true,error='旧错误';const ctrl=new AbortController(),request={current:ctrl};
 const board={subscribe:fn=>{listener=fn;return()=>{unsubscribed=true}}},setPreview=value=>{preview=value};
 const clear=clearSource?new Function('request','setPreview','setReading','setError','return ('+clearSource+');')(request,setPreview,value=>{reading=value},value=>{error=value}):()=>{};
 const stop=new Function('useBoard','setPreview','clear','return ('+effect+')();')(board,setPreview,clear);
 const previous={nodes:[n('moving')],edges:[]};listener({...previous,other:1},previous);assert.ok(preview,'无关 store 字段不清预览');checks++;
 listener({...previous,nodes:move(previous.nodes,'moving',{x:10,y:10})},previous);assert.equal(preview,undefined,'真实 position 更新清除旧预览');checks++;
 if(clearSource){assert.ok(ctrl.signal.aborted&&request.current===null&&!reading&&!error,'拖动取消共享输出在途读取，并复原状态');checks++;}
 stop();assert.ok(unsubscribed,'卸载解除原 store 监听');checks++;
}
console.log(`${checks} 项 boardSelectors 回归通过`);
