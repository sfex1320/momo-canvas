// 真实 MCP 任务/工具模块，隔离画布、IPC 和模型，不提交收费请求。
import { createRequire } from 'node:module';
import { mkdtemp, writeFile, rm, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import assert from 'node:assert/strict';
const require = createRequire(import.meta.url);
const { build } = createRequire(require.resolve('vite/package.json'))('esbuild');
const ts = require('typescript');
// 只读选模沿用真实函数与纯模型卡规则；IPC、执行和用户设置仍保持隔离。
const settingsSource = ts.createSourceFile('settingsStore.ts', await readFile(resolve('src/core/stores/settingsStore.ts'), 'utf8'), ts.ScriptTarget.Latest, true);
const settingsHelpers = ['injectLocalGgufProviders', 'flattenCard', 'providersOfRole'].map(name => {
 const node = settingsSource.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === name);
 assert(node, `缺少真实设置只读函数 ${name}`); return node.getText(settingsSource);
}).join('\n');
const settingsReadOnly = `import {isMockProvider} from ${JSON.stringify(resolve('src/core/mockProviderPolicy.ts').replaceAll('\\', '/'))};import {flattenModelCard} from ${JSON.stringify(resolve('src/core/modelCards.ts').replaceAll('\\', '/'))};const useLocalGguf={getState:()=>({models:[]})},useLocalAsr={getState:()=>({status:undefined})},LOCAL_GGUF_PROVIDER_ID="local-gguf";${ts.transpile(settingsHelpers, {target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext})}`;
const listeners = new Set();
const q = { seq: 0, runs: 0, inserts: 0, tips: [], caps: {}, settings: { mcp: { localServer: { enabled: true, port: 39881 } }, models: { providers: [{ id: 'p', name: '测试', apiKey: 'never-export-secret', models: { image: { models: ['test-image'] }, video: { models: ['test-video'] } } }], defaults: {} } } };
const board = { activeId: 'b', boards: { b: { meta: { name: '测试画布' } }, other: { meta: { name: '其他画布' } } }, nodes: [{ id: 'n', type: 'imageGen', data: { prompt: '猫', status: 'idle', modelId: 'p::test-image', results: [] } }], edges: [],
 insertFragment(nodes, edges) { q.inserts++; this.nodes.push(...nodes); this.edges.push(...edges); },
};
q.board = { getState: () => board, subscribe: fn => { listeners.add(fn); return () => listeners.delete(fn); } };
const mocks = {
 '../agentRuntime/canvasBridge': 'export const readAgentBridgeState=async()=>{throw Error("本旧任务回归不启动Agent桥；新桥另有真实原生验收")};',
 '../stores/boardStore': 'export const useBoard=globalThis.__mcpQa.board;export const defaultData=kind=>({status:"idle",results:[],prompt:"",count:1});export const wouldCycle=(edges,source,target)=>{const visit=(id,seen=new Set())=>id===source||(!seen.has(id)&&(seen.add(id),edges.filter(e=>e.source===id).some(e=>visit(e.target,seen))));return visit(target)};',
 '../stores/settingsStore': 'export const useSettings={getState:()=>({settings:globalThis.__mcpQa.settings}),subscribe:()=>()=>{}};export const resolveModelCard=(role,key)=>({id:"p",model:role==="image"?"test-image":"test-video",name:"测试",protocol:"openai"});export const modelKey=(id,m)=>id+"::"+m;',
 '../stores/directorStore': 'export const useDirector={getState:()=>({projects:[],getById:()=>undefined})};',
 '../stores/comfyStore': 'export const useComfy={getState:()=>({templates:globalThis.__mcpQa.templates??[]}),subscribe:()=>()=>{}};',
 '../stores/uiStore': 'export const useUi={getState:()=>({directorProjectId:undefined}),subscribe:()=>()=>{}};export const toast=(s)=>globalThis.__mcpQa.tips.push(s);',
 '../capability': 'export const getCapability=id=>globalThis.__mcpQa.caps[id];export const listCapabilities=()=>Object.values(globalThis.__mcpQa.caps);export const executeCapability=async(id,args,ctx,opts)=>{globalThis.__mcpQa.capCall={id,args,ctx,opts};return {kind:"done",text:"已完成",data:{ok:true}};};',
 '../capability/builtin': '',
 '../runControl': "export const abortNode=()=>false;export const taskSignal=()=>undefined;export const updateTask=()=>{};export const endTask=()=>{};export const beginTask=()=>new AbortController().signal;export const markRunViewed=()=>{};export const isRunTaskError=()=>false;export const configureRunTaskNotifications=()=>{};export const trackRunCommand=async(kind,details,command)=>command();export const useRunTasks={getState:()=>({tasks:globalThis.__mcpQa.inFlight??{}})};useRunTasks.subscribe??=()=>()=>{};",
 '../canvasTask/runnerPolicy': 'export const hasCanvasNodeFlight=(_board,id)=>(globalThis.__mcpQa.flightIds??[]).includes(id);',
 '../agentRuntime/derivedNodeHost': 'export const assertAgentNewDerivedAvailable=async()=>{};',
 '../runner': 'export const collectUpstream=()=>({images:[],videos:[]});export const runCanvasTaskNode=async()=>({status:"done",outputs:[]});export const RUNNABLE_KINDS=["imageGen","videoGen","comfy"];export const orderedInEdges=(id,nodes,edges)=>edges.filter(e=>e.target===id).sort((a,b)=>{const p=id=>nodes.find(n=>n.id===id)?.position??{x:0,y:0};return p(a.source).y-p(b.source).y||p(a.source).x-p(b.source).x});export const flowRunNodeIds=id=>globalThis.__mcpQa.flowIds??[id];export const runFlow=async(id,signal,guard)=>{const q=globalThis.__mcpQa;q.runs++;q.signal=signal;guard?.beforeNode(id);await q.gate;if(q.upstreamFailed){guard?.afterNode(id);return false;}const n=q.board.getState().nodes.find(n=>n.id===id);n.data.status="done";n.data.results=["C:/output/result.png"];for(const fn of q.listeners)fn(q.board.getState());guard?.afterNode(id);return true;};',
 '../utils': 'export const uid=()=>"id"+(++globalThis.__mcpQa.seq);export const isTauri=false;',
 '../errorText': 'export const compactError=e=>String(e?.message??e).slice(0,500);',
 '../services/assetFiles': 'export const localAssetPath=s=>/^[A-Z]:[\\\\/]/i.test(s)?s:null;',
};
globalThis.__mcpQa = q;
mocks['../stores/settingsStore'] += settingsReadOnly;
q.listeners = listeners;
const dir = await mkdtemp(join(tmpdir(), 'momo-local-mcp-'));
try {
 const result = await build({entryPoints:[resolve('src/core/localMcp/tools.ts')],bundle:true,platform:'node',format:'cjs',write:false,plugins:[{name:'隔离服务',setup(b){b.onResolve({filter:/.*/},a=>a.importer.includes('/localMcp/')||a.importer.includes('\\localMcp\\')?Object.hasOwn(mocks,a.path)?{path:a.path,namespace:'mock'}:undefined:undefined);b.onLoad({filter:/.*/,namespace:'mock'},a=>({contents:mocks[a.path],loader:'js',resolveDir:resolve('.')}));}}]});
 const file=join(dir,'tools.cjs');await writeFile(file,result.outputFiles[0].contents);const m=require(file);
 const call=(name,args={})=>m.handleLocalMcpTool(name,args);
 const data=async(name,args)=>(await call(name,args)).structuredContent;
 assert.ok(m.LOCAL_MCP_TOOLS.some(t=>t.name==='momo_submit_task'));
 assert.equal(m.LOCAL_MCP_TOOLS.find(t=>t.name==='momo_agent_state').annotations.readOnlyHint,true);
 const context=await data('momo_workspace');assert.equal(context.boardId,'b');assert.ok(!JSON.stringify(context).includes('never-export-secret'));
 board.nodes[0].data.error='供应商错误，Authorization: Bearer never-export-secret';assert.ok(!JSON.stringify(await data('momo_node_result',{nodeId:'n'})).includes('never-export-secret'),'错误正文中的配置密钥也要脱敏');delete board.nodes[0].data.error;
 assert.equal((await call('momo_task_confirm',{taskId:'x'})).isError,true);
 assert.equal((await call('momo_submit_task',{capability:'canvas.run_node',args:{nodeId:'n'},confirmed:true})).isError,true);
 const first=await data('momo_submit_task',{capability:'canvas.run_node',args:{nodeId:'n'},requestId:'same'});assert.equal(first.status,'awaiting_review');assert.equal(q.runs,0);
 const duplicate=await data('momo_submit_task',{capability:'canvas.run_node',args:{nodeId:'n'},requestId:'same'});assert.equal(duplicate.taskId,first.taskId);
 assert.equal((await call('momo_submit_task',{capability:'canvas.run_node',args:{nodeId:'missing'},requestId:'same'})).isError,true);
 let release;q.gate=new Promise(r=>release=r);const flight=m.approveLocalTask(first.taskId);await Promise.resolve();assert.equal(q.runs,1);
 await call('momo_task_cancel',{taskId:first.taskId});assert.equal(q.signal.aborted,true);release();await flight;assert.equal((await data('momo_task_get',{taskId:first.taskId})).status,'cancelled');
 q.gate=Promise.resolve();const second=await data('momo_submit_task',{capability:'canvas.run_node',args:{nodeId:'n'}});board.nodes[0].data.prompt='新输入';await m.approveLocalTask(second.taskId);assert.equal(q.runs,1);assert.equal((await data('momo_task_get',{taskId:second.taskId})).status,'error');
 const third=await data('momo_submit_task',{capability:'canvas.run_node',args:{nodeId:'n'}});board.activeId='other';await m.approveLocalTask(third.taskId);assert.equal(q.runs,1);board.activeId='b';
 const done=await data('momo_submit_task',{capability:'canvas.run_node',args:{nodeId:'n'}});await m.approveLocalTask(done.taskId);assert.equal((await data('momo_task_get',{taskId:done.taskId})).status,'done');assert.deepEqual((await data('momo_node_result',{nodeId:'n'})).images,['C:/output/result.png']);
 const stale=await data('momo_submit_task',{capability:'canvas.run_node',args:{nodeId:'n'}});q.upstreamFailed=true;await m.approveLocalTask(stale.taskId);assert.equal((await data('momo_task_get',{taskId:stale.taskId})).status,'error','上游失败不能用目标旧done结果虚报完成');q.upstreamFailed=false;
 const draft=await data('momo_submit_task',{capability:'canvas.create_workflow',args:{nodes:[{key:'p',kind:'prompt',data:{text:'白猫'}},{key:'g',kind:'imageGen',data:{prompt:'',count:1}}],edges:[{from:'p',to:'g'}]}});assert.equal(q.inserts,0);await m.approveLocalTask(draft.taskId);assert.equal(q.inserts,1);assert.equal(board.nodes.at(-1).data.modelId,'p::test-image');
 const bad=await call('momo_submit_task',{capability:'canvas.create_workflow',args:{nodes:[{key:'p',kind:'prompt',data:{text:'猫'}}],edges:[{from:'p',to:'p'}]}});assert.equal(bad.isError,true);
 assert.equal((await call('momo_submit_task',{capability:'evil',args:{}})).isError,true);
 q.caps['comfy.template_list']={id:'comfy.template_list',risk:'read',validate:v=>v,confirm:()=>({type:'none'})};q.caps['mcp__loop__call']={id:'mcp__loop__call',risk:'read',source:'mcp'};
 assert.equal((await call('momo_read_capability',{capability:'mcp__loop__call'})).isError,true);
 const fourth=await data('momo_submit_task',{capability:'canvas.run_node',args:{nodeId:'n'}});let stopRelease;q.gate=new Promise(r=>stopRelease=r);const switched=m.approveLocalTask(fourth.taskId);await Promise.resolve();board.activeId='other';for(const fn of listeners)fn(board);assert.equal(q.signal.aborted,true);stopRelease();await switched;assert.equal((await data('momo_task_get',{taskId:fourth.taskId})).status,'cancelled');
 board.activeId='b'; q.gate=Promise.resolve();
 q.inFlight={n:{kind:'imageGen'}};
 assert.equal((await call('momo_submit_task',{capability:'canvas.run_node',args:{nodeId:'n'}})).isError,true,'排队任务不能被外部认领');
 q.inFlight={};q.flightIds=['n'];
 assert.equal((await call('momo_submit_task',{capability:'canvas.run_node',args:{nodeId:'n'}})).isError,true,'入队微任务前的flight锁也必须被保护');q.flightIds=[];
 const queued=await data('momo_submit_task',{capability:'canvas.run_node',args:{nodeId:'n'}});q.inFlight={n:{kind:'imageGen'}};await m.approveLocalTask(queued.taskId);assert.equal((await data('momo_task_get',{taskId:queued.taskId})).status,'error');q.inFlight={};
 board.nodes.push({id:'ref1',type:'imageGen',position:{x:0,y:0},data:{prompt:'白猫',status:'done',results:['a.png','b.png'],picked:0}},{id:'ref2',type:'image',position:{x:0,y:100},data:{src:'c.png'}});board.edges.push({source:'ref1',target:'n'},{source:'ref2',target:'n'});
 const order=await data('momo_submit_task',{capability:'canvas.run_node',args:{nodeId:'n'}});board.nodes.find(n=>n.id==='ref1').position.y=200;await m.approveLocalTask(order.taskId);assert.equal((await data('momo_task_get',{taskId:order.taskId})).status,'error','待审参考槽顺序变化应重新提交');
 const picked=await data('momo_submit_task',{capability:'canvas.run_node',args:{nodeId:'n'}});let pickedRelease;q.gate=new Promise(r=>pickedRelease=r);const pickedFlight=m.approveLocalTask(picked.taskId);await Promise.resolve();board.nodes.find(n=>n.id==='ref1').data.picked=1;for(const fn of listeners)fn(board);assert.equal(q.signal.aborted,true,'静态参考选片变化必须停止后续');pickedRelease();await pickedFlight;assert.equal((await data('momo_task_get',{taskId:picked.taskId})).status,'cancelled');
 const changed=await data('momo_submit_task',{capability:'canvas.run_node',args:{nodeId:'n'}});let changedRelease;q.gate=new Promise(r=>changedRelease=r);const changedFlight=m.approveLocalTask(changed.taskId);await Promise.resolve();board.nodes[0].data.prompt='审阅外新提示词';for(const fn of listeners)fn(board);assert.equal(q.signal.aborted,true,'本轮正常写回豁免不能包含提示词');changedRelease();await changedFlight;assert.equal((await data('momo_task_get',{taskId:changed.taskId})).status,'cancelled');
 for(const [type,field,kind,path] of [['enhanceLocal','result','images','C:/large.png'],['vectorize','result','images','C:/vector.svg'],['sceneComposite','result','images','C:/scene.png'],['audioGen','resultUrl','audios','C:/audio.wav'],['videoDub','resultUrl','videos','C:/dub.mp4'],['videoGen','resultUrl','videos','C:/clip.mp4']]) {board.nodes.push({id:type,type,position:{x:0,y:0},data:{status:'done',[field]:path}});const result=await data('momo_node_result',{nodeId:type});assert.deepEqual(result[kind],[path]);assert.deepEqual(result.files,[path]);}
 q.templates=[{id:'tpl-real',name:'真实模板',params:[{key:'1.seed',input:'seed',label:'种子',kind:'number',value:'never-export-secret'},{key:'2.api_key',input:'api_key',label:'API密钥',kind:'text',value:'never-export-secret'}],variants:[{id:'branch-real',name:'真实分支',params:[]}]}];
 const tplList=await data('momo_read_capability',{capability:'comfy.template_list'});assert.equal(tplList.templates[0].id,'tpl-real');assert.equal(tplList.templates[0].variants[0].id,'branch-real');
 assert.equal(tplList.templates[0].params.length,1);assert.ok(!JSON.stringify(tplList).includes('never-export-secret'),'模板参数值和凭据字段不公开');
 const comfyDraft=await data('momo_submit_task',{capability:'canvas.create_workflow',args:{nodes:[{key:'c',kind:'comfy',data:{templateId:'tpl-real',variantId:'branch-real',params:{seed:1}}}],edges:[]}});q.templates[0].name='模板已修改';await m.approveLocalTask(comfyDraft.taskId);assert.equal((await data('momo_task_get',{taskId:comfyDraft.taskId})).status,'error');
 assert.equal((await call('momo_submit_task',{capability:'director.run_batch',args:{}})).isError,true,'首批复杂批量能力不公开');
 console.log('通过：本机MCP目录、无密钥上下文、审阅与防重、输入/参考顺序冻结、正常输出与静态选片区别、取消迟到保护、排队所有权、原子落图、各媒体结果及Comfy真实ID查询。');
} finally {await rm(dir,{recursive:true,force:true});delete globalThis.__mcpQa;}
