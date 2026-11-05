// 原组件受控hooks/JSX隔离回归；agentOutputSlotFor/assetUrl/isTauri直接从现源码抽取原函数文本（esbuild剥类型，宿主注入convertFileSrc），无应用、模型、网络或用户文件IO。
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
import {fileURLToPath,pathToFileURL} from 'node:url';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const out=path.join(root,'work/agent-runs/20261024-current-output-selection');
await fs.mkdir(out,{recursive:true});
const require=createRequire(path.join(root,'package.json'));
const {build}=createRequire(require.resolve('vite/package.json'))('esbuild');
// 只抽取原函数文本，不整包核心Runtime副作用（整包会拉入Zustand/Tauri插件链）；源文件SHA记入result.json。
const extractFn=(source,marker)=>{const at=source.indexOf(marker);assert.ok(at>=0,`现源码缺少 ${marker}`);const open=source.indexOf('{',at);assert.ok(open>at,`现源码函数体起点缺失 ${marker}`);let depth=0;for(let i=open;i<source.length;i++){if(source[i]==='{')depth++;else if(source[i]==='}'&&--depth===0)return source.slice(at,i+1);}assert.fail(`现源码函数体未闭合 ${marker}`);};
const slotSource=await fs.readFile(path.join(root,'src/core/agentRuntime/assetReplacement.ts'),'utf8'),assetFilesSource=await fs.readFile(path.join(root,'src/core/services/assetFiles.ts'),'utf8'),utilsSource=await fs.readFile(path.join(root,'src/core/utils.ts'),'utf8');
const extractedModules={
 'extracted-agent-output-slot':extractFn(slotSource,'export function agentOutputSlotFor('),
 'extracted-asset-url':`import {isTauri} from '__host:utils';\nimport {convertFileSrc} from '__host:tauri';\n${extractFn(assetFilesSource,'export function assetUrl(')}`,
 'hostUtils':utilsSource.match(/^export const isTauri.*$/m)?.[0]??assert.fail('现源码缺少 isTauri 定义'),
};
const qname='__currentOutputSelectionQA',host=`const h=()=>globalThis.${qname};`;
const ready=()=>({status:'ready',affectedTaskIds:[],conflicts:[]});
const mocks={
 react:host+`export const Fragment='fragment',useState=(...a)=>h().useState(...a),useRef=(...a)=>h().useRef(...a),useEffect=(...a)=>h().useEffect(...a),useLayoutEffect=(...a)=>h().useEffect(...a);`,
 jsx:`export const jsx=(type,props,key)=>({type,props:props||{},key}),jsxs=jsx,Fragment='fragment';`,
 board:host+`export const useBoard=Object.assign(f=>h().selectBoard(f),{getState:()=>h().board,subscribe:f=>h().subscribe('board',f)});`,
 assets:host+`export const useAssets=Object.assign(f=>f(h().assetState),{getState:()=>h().assetState,subscribe:f=>h().subscribe('assets',f)});`,
 runs:host+`export const useAgentRuns=Object.assign(f=>f(h().runState),{getState:()=>h().runState,subscribe:f=>h().subscribe('runs',f)});`,
 director:host+`export const useDirector=Object.assign(f=>f(h().director),{getState:()=>h().director,subscribe:f=>h().subscribe('director',f)});`,
 replacement:host+`export {agentOutputSlotFor} from 'actual-asset-replacement';export const hasPendingAgentAssetReplacement=()=>false,agentCommittedAssetReplacements=()=>h().committed;`,
 directorBridge:`export const agentManualDirectorVideoProof=()=>false;`,
 runtime:host+`export const applyAgentOutputRestorePlan=v=>h().calls.applyRestore.push(v),inspectAgentAssetReplacement=async()=>{throw Error('本回归不读取原事务')},recoverAgentAssetReplacement=async()=>{throw Error('本回归不续接原事务')};`,
 canvas:host+`export const previewAgentCanvasOutputReplacement=async(runId,revision,input)=>{h().calls.preview.push({runId,revision,input});return ${JSON.stringify(ready())}},applyAgentCanvasOutputReplacement=()=>{throw Error('本回归不采用新事务')};`,
 preview:host+`export const previewAgentOutputRestoreImpact=async(runId,taskId)=>{h().calls.restore.push({runId,taskId});return {plan:${JSON.stringify(ready())}}};`,
 shared:host+`export const AgentSharedOutputControls=props=>{h().sharedProps=props;return null};`,
 tauri:`export const convertFileSrc=p=>'http://asset.localhost/'+encodeURIComponent(p);`,
 assetfiles:host+`export {assetUrl} from 'actual-asset-files';export const fetchBytes=(...a)=>h().fetchBytes(...a);`,
 blobstore:host+`export const hydrateBoards=s=>h().hydrate?.(s)??s;`,
};
const aliases=[
 [/^react$/,'react'],[/^react\/jsx-runtime$/,'jsx'],[/stores\/boardStore$/,'board'],[/stores\/assetStore$/,'assets'],[/agentRuntime\/store$/,'runs'],[/stores\/directorStore$/,'director'],[/agentRuntime\/assetReplacement$/,'replacement'],[/agentRuntime\/directorBridge$/,'directorBridge'],[/agentRuntime\/runtime$/,'runtime'],[/agentRuntime\/canvasBridge$/,'canvas'],[/agentRuntime\/incrementalPreview$/,'preview'],[/AgentSharedOutputControls$/,'shared'],[/^@tauri-apps\/api\/core$/,'tauri'],[/services\/assetFiles$/,'assetfiles'],[/blobStore$/,'blobstore'],[/^__host:tauri$/,'tauri'],[/^__host:utils$/,'hostUtils'],
];
const built=await build({stdin:{contents:`export {AgentAssetReplacementControls} from './src/modules/agent/AgentAssetReplacementControls';export {assetUrl} from 'actual-asset-files';`,resolveDir:root,loader:'tsx'},bundle:true,write:false,platform:'node',format:'esm',jsx:'automatic',plugins:[{name:'当前输出隔离宿主端口',setup(b){
 b.onResolve({filter:/^actual-asset-replacement$/},()=>({path:'extracted-agent-output-slot',namespace:'current-output-qa'}));
 b.onResolve({filter:/^actual-asset-files$/},()=>({path:'extracted-asset-url',namespace:'current-output-qa'}));
 b.onResolve({filter:/.*/},a=>{const match=aliases.find(([re])=>re.test(a.path));return match?{path:match[1],namespace:'current-output-qa'}:undefined;});
 b.onLoad({filter:/.*/,namespace:'current-output-qa'},a=>{const extracted=extractedModules[a.path];if(extracted!==undefined)return {contents:extracted,loader:'ts',resolveDir:root};assert.ok(mocks[a.path],`隔离宿主缺少模块 ${a.path}`);return {contents:mocks[a.path],loader:'js',resolveDir:root};});
}}]});
const bundle=path.join(out,'actual-components.mjs');
await fs.writeFile(bundle,built.outputFiles[0].text);
globalThis.window={__TAURI_INTERNALS__:{}};
const api=await import(pathToFileURL(bundle).href+'?v='+Date.now());

const asset=(id,kind='image',mediaPath=`C:/qa/${id}.${kind==='video'?'mp4':'png'}`)=>({id,kind,name:id,path:mediaPath,mime:kind==='video'?'video/mp4':'image/png',size:1,source:'canvas',createdAt:1});
const all=(n,predicate,rows=[])=>{if(Array.isArray(n))n.forEach(v=>all(v,predicate,rows));else if(n&&typeof n==='object'){if(predicate(n))rows.push(n);all(n.props?.children,predicate,rows);}return rows;};
const text=n=>Array.isArray(n)?n.map(text).join(''):n&&typeof n==='object'?text(n.props?.children):n==null||typeof n==='boolean'?'':String(n);
const button=(q,label)=>{const value=all(q.tree,n=>n.type==='button'&&text(n)===label)[0];assert.ok(value,`应有按钮：${label}`);return value;};
const select=(q,label)=>{const labelNode=all(q.tree,n=>n.type==='label'&&text(n).includes(label))[0];assert.ok(labelNode,`应有字段：${label}`);return all(labelNode,n=>Array.isArray(n.props?.options)&&typeof n.props.onChange==='function')[0];};
const optionValues=field=>field.props.options.map(o=>o.value);
const manualBox=q=>all(q.tree,n=>n.type==='input'&&n.props.type==='checkbox')[0];
function makeQ({kind='imageGen',nodeType=kind,nodeData,assets,outputAssetIds,taskStatus='succeeded',runExtra={}}){
 const task={id:'task',nodeId:'node',kind,goal:'当前生产任务',data:{},dependsOn:[],inputs:[],agent:'artist',skills:[],status:taskStatus,attempts:[],outputAssetIds,quality:[]};
 const run={schemaVersion:1,id:'run',boardId:'board',goal:'当前输出回归',mode:'autonomous',status:'succeeded',revision:4,createdAt:1,updatedAt:1,summary:'',assumptions:[],questions:[],tasks:[task],limits:{maxCalls:1,maxCost:1,maxRetries:0,maxParallel:1,perModelParallel:1,timeoutMs:1,allowUnknownCost:false},events:[],applied:true,...runExtra};
 const q={run,task,board:{activeId:'board',nodes:[{id:'node',type:nodeType,position:{x:0,y:0},data:nodeData}]},assetState:{items:assets},runState:{runs:[run]},director:{},committed:runExtra.assetReplacement?[runExtra.assetReplacement]:[],calls:{preview:[],restore:[],applyRestore:[]},acts:[],listeners:{board:new Set(),assets:new Set(),runs:new Set(),director:new Set()},instances:new Map(),props:{run,task,busy:false,act:fn=>q.acts.push(fn)}};
 q.useState=initial=>{const s=q.instance,i=q.index++;if(!s[i])s[i]={value:typeof initial==='function'?initial():initial};return[s[i].value,v=>{s[i].value=typeof v==='function'?v(s[i].value):v;}];};
 q.useRef=initial=>{const s=q.instance,i=q.index++;return s[i]??=({current:initial});};
 q.useEffect=(fn,deps)=>{const s=q.instance,i=q.index++;if(!s[i]||deps.some((v,j)=>!Object.is(v,s[i].deps[j]))){const old=s[i];s[i]={deps};q.effects.push(()=>{old?.cleanup?.();s[i].cleanup=fn();});}};
 q.selectBoard=selector=>{const value=selector(q.board);q.boardSelectors.push(selector);q.boardValues.push(value);return value;};
 q.subscribe=(which,listener)=>{q.listeners[which].add(listener);return()=>q.listeners[which].delete(listener);};
 const expand=(node,p='root')=>{if(Array.isArray(node))return node.map((v,i)=>expand(v,p+':'+(v?.key??i)));if(!node||typeof node!=='object')return node;if(Array.isArray(node.props?.options)&&typeof node.props.onChange==='function')return node;if(typeof node.type==='function'){q.instance=q.instances.get(p)||[];q.instances.set(p,q.instance);q.index=0;return expand(node.type(node.props),p+'.child');}return{...node,props:{...node.props,children:expand(node.props.children,p+'.children')}};};
 q.render=()=>{globalThis[qname]=q;q.effects=[];q.boardSelectors=[];q.boardValues=[];q.tree=expand({type:api.AgentAssetReplacementControls,props:q.props});q.lastBoardSelectors=q.boardSelectors;q.lastBoardValues=q.boardValues;q.effects.forEach(fn=>fn());return q.tree;};
 q.fire=fn=>{globalThis[qname]=q;return fn();};
 q.flush=async()=>{for(let i=0;i<12;i++)await Promise.resolve();q.render();};
 q.emit=which=>{globalThis[qname]=q;for(const listener of [...q.listeners[which]])listener();if(which==='board'){const changed=q.lastBoardSelectors.some((selector,i)=>!Object.is(selector(q.board),q.lastBoardValues[i]));if(changed)q.render();return changed;}q.render();return true;};
 q.open=()=>{q.render();q.fire(()=>button(q,'替换中间产物').props.onClick());q.render();};
 q.change=(field,value)=>q.fire(()=>field.props.onChange({target:{value,checked:value}}));
 q.setSelect=(label,value)=>{q.fire(()=>select(q,label).props.onChange(value));q.render();};
 q.pickNode=picked=>{q.board={...q.board,nodes:[{...q.board.nodes[0],data:{...q.board.nodes[0].data,picked}}]};};
 return q;
}
async function preview(q,manual=false){q.fire(()=>button(q,manual?'预览人工完成影响':'预览产物替换影响').props.onClick());await q.flush();}

const tests=[];
async function test(name,fn){try{await fn();tests.push({name,status:'PASS'});console.log(`PASS ${name}`);}catch(error){tests.push({name,status:'FAIL',error:String(error.stack||error)});console.error(`FAIL ${name}\n${error.stack||error}`);}}
try{
 await test('1 图库逆序仍默认picked，历史/新资产与原因保留且预览传正确oldId',async()=>{
  const history=asset('history'),picked=asset('picked'),external=asset('external');
  const q=makeQ({nodeData:{results:[history.path,picked.path],picked:1},assets:[history,picked,external],outputAssetIds:[history.id,picked.id]});q.open();
  assert.equal(select(q,'当前输出').props.value,'picked','图库首项不得覆盖picked身份');
  assert.deepEqual(optionValues(select(q,'当前输出')),['','picked'],'历史候选不得列作当前有效输出');
  assert.deepEqual(optionValues(select(q,'新资产')),['','history','external'],'历史候选和同类新资产仍可用于明确替换');
  assert.equal(q.sharedProps.oldId,'picked');q.setSelect('新资产','external');q.change(all(q.tree,n=>n.type==='input'&&n.props.placeholder==='采用原因')[0],'  明确换版  ');q.render();await preview(q);
  assert.deepEqual(q.calls.preview[0],{runId:'run',revision:4,input:{taskId:'task',oldAssetId:'picked',newAssetId:'external',reason:'明确换版'}});
 });
 await test('2 当前节点picked变化经订阅刷新默认/共享oldId并清旧预览',async()=>{
  const a=asset('a'),b=asset('b'),c=asset('c'),q=makeQ({nodeData:{results:[a.path,b.path],picked:0},assets:[a,b,c],outputAssetIds:[a.id,b.id]});q.open();q.setSelect('新资产','c');q.change(all(q.tree,n=>n.type==='input'&&n.props.placeholder==='采用原因')[0],'换版');q.render();await preview(q);assert.match(text(q.tree),/状态：ready/);
  q.pickNode(1);assert.equal(q.emit('board'),true,'节点选择器变化必须触发原组件重渲染');
  assert.equal(select(q,'当前输出').props.value,'b');assert.equal(q.sharedProps.oldId,'b');assert.doesNotMatch(text(q.tree),/状态：ready/,'原board subscribe必须清旧预览');
 });
 await test('3 当前图片同时兼容raw path与assetUrl表示',async()=>{
  for(const representation of ['raw','url']){const item=asset(`asset-${representation}`),source=representation==='raw'?item.path:api.assetUrl(item.path);assert.notEqual(api.assetUrl(item.path),undefined);const q=makeQ({nodeData:{results:[source],picked:0},assets:[item],outputAssetIds:[item.id]});q.open();assert.equal(select(q,'当前输出').props.value,item.id,representation);assert.deepEqual(optionValues(select(q,'当前输出')),['',item.id]);assert.equal(q.sharedProps.oldId,item.id);}
 });
 await test('4 显式oldId随picked漂移即失效，不默默改选或传入共享预览',async()=>{
  const a=asset('a'),b=asset('b'),c=asset('c'),q=makeQ({nodeData:{results:[a.path,b.path],picked:0},assets:[a,b,c],outputAssetIds:[a.id,b.id]});q.open();q.setSelect('当前输出','a');q.setSelect('新资产','c');q.change(all(q.tree,n=>n.type==='input'&&n.props.placeholder==='采用原因')[0],'换版');q.render();q.pickNode(1);q.emit('board');q.render();
  assert.equal(select(q,'当前输出').props.value,'','过期选择不得回退到另一个当前资产');assert.equal(q.sharedProps.oldId,'');assert.equal(button(q,'预览产物替换影响').props.disabled,true);
  q.setSelect('当前输出','b');assert.equal(q.sharedProps.oldId,'b');assert.equal(button(q,'预览产物替换影响').props.disabled,false,'用户重新明确选择后恢复可用');
 });
 await test('5 无slot匹配、节点类型或画布归属不匹配均不猜当前资产',async()=>{
  const item=asset('a');
  for(const mode of ['no-match','wrong-type','wrong-board','missing-node']){const q=makeQ({nodeType:mode==='wrong-type'?'videoGen':'imageGen',nodeData:{results:[mode==='no-match'?'C:/qa/other.png':item.path],picked:0},assets:[item],outputAssetIds:[item.id]});if(mode==='wrong-board')q.board.activeId='other';if(mode==='missing-node')q.board.nodes=[];q.open();assert.equal(select(q,'当前输出').props.value,'',mode);assert.deepEqual(optionValues(select(q,'当前输出')),[''],mode);assert.equal(q.sharedProps.oldId,'',mode);}
 });
 await test('6 多资产命中同一当前slot时不按数组顺序猜，明确选择才生效',async()=>{
  const a=asset('dup-a'),b=asset('dup-b', 'image',a.path),q=makeQ({nodeData:{results:[a.path],picked:0},assets:[a,b],outputAssetIds:[a.id,b.id]});q.open();assert.equal(select(q,'当前输出').props.value,'');assert.deepEqual(optionValues(select(q,'当前输出')),['','dup-a','dup-b']);assert.equal(q.sharedProps.oldId,'');q.setSelect('当前输出','dup-b');assert.equal(q.sharedProps.oldId,'dup-b');
 });
 await test('7 视频kind、Comfy唯一视频slot与唯一视频人工完成保持',async()=>{
  const sameImage=asset('same-image'),sameVideo=asset('same-video','video',sameImage.path),otherImage=asset('other-image'),otherVideo=asset('other-video','video');
  const video=makeQ({kind:'videoGen',nodeData:{resultUrl:sameVideo.path},assets:[sameImage,sameVideo,otherImage,otherVideo],outputAssetIds:[sameImage.id,sameVideo.id]});video.open();assert.equal(select(video,'当前输出').props.value,'same-video');assert.deepEqual(optionValues(select(video,'当前输出')),['','same-video']);assert.deepEqual(optionValues(select(video,'新资产')),['','other-video']);
  const comfy=makeQ({kind:'comfy',nodeData:{results:[],picked:0,videoResults:[sameVideo.path,sameVideo.path]},assets:[sameVideo],outputAssetIds:[sameVideo.id]});comfy.open();assert.equal(select(comfy,'当前输出').props.value,'','重复视频slot不能猜唯一身份');comfy.board={...comfy.board,nodes:[{...comfy.board.nodes[0],data:{...comfy.board.nodes[0].data,videoResults:['C:/qa/other.mp4',sameVideo.path]}}]};comfy.emit('board');assert.equal(select(comfy,'当前输出').props.value,'same-video');
  const old=asset('old-video','video'),next=asset('new-video','video'),image=asset('new-image'),manual=makeQ({kind:'videoGen',taskStatus:'pending',nodeData:{resultUrl:old.path},assets:[old,next,image],outputAssetIds:[old.id]});manual.open();manual.setSelect('新资产',next.id);manual.change(all(manual.tree,n=>n.type==='input'&&n.props.placeholder==='采用原因')[0],'人工核对');manual.render();assert.deepEqual(optionValues(select(manual,'新资产')),['',next.id]);manual.change(manualBox(manual),true);manual.render();await preview(manual,true);assert.equal(manual.calls.preview[0].input.operation,'complete-manual');assert.equal(manual.calls.preview[0].input.oldAssetId,old.id);
 });
 await test('8 既有单图人工保护、订阅清授权及恢复行为保持',async()=>{
  const old=asset('old'),next=asset('next'),video=asset('video','video'),q=makeQ({taskStatus:'pending',nodeData:{results:[old.path],picked:0},assets:[old,next,video],outputAssetIds:[old.id]});q.open();assert.equal(select(q,'当前输出').props.value,'old');assert.deepEqual(optionValues(select(q,'新资产')),['','next']);q.setSelect('新资产','next');q.change(all(q.tree,n=>n.type==='input'&&n.props.placeholder==='采用原因')[0],'人工单图');q.render();q.change(manualBox(q),true);q.render();await preview(q,true);assert.deepEqual(q.calls.preview[0].input,{taskId:'task',oldAssetId:'old',newAssetId:'next',reason:'人工单图',operation:'complete-manual'});assert.match(text(q.tree),/状态：ready/);q.emit('assets');assert.equal(manualBox(q).props.checked,false,'原assets subscribe须清人工授权');assert.doesNotMatch(text(q.tree),/状态：ready/);
  const restore=makeQ({nodeData:{results:[old.path],picked:0},assets:[old,next],outputAssetIds:[old.id],runExtra:{assetReplacement:{id:'tx',taskId:'task',phase:'committed'}}});restore.open();restore.fire(()=>button(restore,'预览恢复上一产物').props.onClick());await restore.flush();assert.deepEqual(restore.calls.restore,[{runId:'run',taskId:'task'}]);restore.fire(()=>button(restore,'采用旧版为新事务').props.onClick());assert.equal(restore.acts.length,1);await restore.fire(()=>restore.acts[0]());assert.equal(restore.calls.applyRestore.length,1);
 });
 await test('9 dataURL仅经同一核心fresh媒体/原attempt识别，UI恢复现有选项且不按资产顺序猜',async()=>{
  const item=asset('native'),next=asset('next'),q=makeQ({nodeData:{results:['data:image/png;base64,AQID'],picked:0},assets:[item,next],outputAssetIds:[item.id]});
  q.task.nodeId='run_task';q.task.inputSignature='sig';q.task.attempts=[{id:'attempt',status:'done',signature:'sig',assetIds:[item.id]}];q.board.nodes[0].id=q.task.nodeId;Object.assign(item,{boardId:'board',nodeId:q.task.nodeId,agentRun:{runId:'run',taskId:'task',attemptId:'attempt'}});
  q.fetchBytes=async(_src,g)=>{g?.assertCurrent();return{bytes:new Uint8Array([1,2,3]),mime:'image/png'}};
  q.open();assert.equal(select(q,'当前输出').props.value,'');for(let i=0;i<20;i++)await new Promise(r=>setTimeout(r,2));q.render();assert.equal(select(q,'当前输出').props.value,item.id);assert.deepEqual(optionValues(select(q,'当前输出')),['',item.id]);
 });
 await test('9b 原生Comfy混合输出保留已知视频，同时解析dataURL所选图，多个kind不默认猜',async()=>{
  const item=asset('native'),video=asset('native-video','video'),q=makeQ({kind:'comfy',nodeData:{results:['data:image/png;base64,AQID'],picked:0,videoResults:[video.path],textOut:'保留正文'},assets:[video,item],outputAssetIds:[video.id,item.id]});q.task.nodeId='run_task';q.task.inputSignature='sig';q.task.attempts=[{id:'attempt',status:'done',signature:'sig',assetIds:[item.id,video.id]}];q.board.nodes[0].id=q.task.nodeId;Object.assign(item,{boardId:'board',nodeId:q.task.nodeId,agentRun:{runId:'run',taskId:'task',attemptId:'attempt'}});q.fetchBytes=async(_src,g)=>{g?.assertCurrent();return{bytes:new Uint8Array([1,2,3]),mime:'image/png'}};q.open();for(let i=0;i<20;i++)await new Promise(r=>setTimeout(r,2));q.render();assert.deepEqual(optionValues(select(q,'当前输出')),['',video.id,item.id]);assert.equal(select(q,'当前输出').props.value,'');q.setSelect('当前输出',item.id);assert.equal(select(q,'当前输出').props.value,item.id);
 });
 await test('10 异步身份读取期间改节点、画布、资产版本或原run均不可覆盖新选区',async()=>{
  for(const change of ['node','board','asset','asset-version','run','picked']){
   const item=asset('native'),q=makeQ({nodeData:{results:['data:image/png;base64,AQID'],picked:0},assets:[item],outputAssetIds:[item.id]});q.task.nodeId='run_task';q.task.inputSignature='sig';q.task.attempts=[{id:'attempt',status:'done',signature:'sig',assetIds:[item.id]}];q.board.nodes[0].id=q.task.nodeId;Object.assign(item,{boardId:'board',nodeId:q.task.nodeId,agentRun:{runId:'run',taskId:'task',attemptId:'attempt'}});
   let release;const hold=new Promise(r=>release=r);q.fetchBytes=async(_src,g)=>{await hold;g?.assertCurrent();return{bytes:new Uint8Array([1,2,3]),mime:'image/png'}};q.open();
   if(change==='asset-version')item.contentHash='changed-in-place';if(change==='picked')q.board.nodes[0].data.picked=1;if(change==='node')q.board={...q.board,nodes:[{...q.board.nodes[0],data:{results:[],picked:0}}]};if(change==='board')q.board={...q.board,activeId:'other'};if(change==='asset')q.assetState={items:[]};if(change==='run')q.runState={runs:[{...q.run,revision:q.run.revision+1}]};q.emit(change==='asset'||change==='asset-version'?'assets':change==='run'?'runs':'board');release();for(let i=0;i<12;i++)await new Promise(r=>setTimeout(r,2));q.render();assert.equal(select(q,'当前输出').props.value,'',change);
  }
 });
}finally{
 const sources={};for(const file of ['src/modules/agent/AgentAssetReplacementControls.tsx','scripts/test-agent-current-output-selection.mjs'])sources[file]=createHash('sha256').update(await fs.readFile(path.join(root,file))).digest('hex');
 for(const [file,text] of [['src/core/agentRuntime/assetReplacement.ts',slotSource],['src/core/services/assetFiles.ts',assetFilesSource],['src/core/utils.ts',utilsSource]])sources[file]=createHash('sha256').update(text).digest('hex');
 const result={status:tests.some(t=>t.status==='FAIL')?'FAIL':'PASS',tests,sources,newModelCalls:0,networkRequests:0,boundary:'真实组件受控hooks/JSX逻辑；真实agentOutputSlotFor/assetUrl；不启动App/浏览器，不执行真实React DOM、文件、模型或原生验收。'};
 await fs.writeFile(path.join(out,'result.json'),JSON.stringify(result,null,2));
 delete globalThis[qname];delete globalThis.window;
 console.log(JSON.stringify({status:result.status,passed:tests.filter(t=>t.status==='PASS').length,failed:tests.filter(t=>t.status==='FAIL').length,sources}));
 if(result.status==='FAIL')process.exitCode=1;
}
