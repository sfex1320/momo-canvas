// 真实定义与注册副作用；仅将执行依赖替换为拒绝调用的离线边界，绝不执行能力。
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {syncBuiltinESMExports} from 'node:module';
const root=process.cwd(),out=path.resolve(process.env.MOMO_QA_EVIDENCE??process.env.TEMP??'work/build-cache/qa/capability-meta'),require=createRequire(import.meta.url);
const ts=require('typescript'),esbuild=createRequire(require.resolve('vite/package.json'))('esbuild');
await fs.mkdir(out,{recursive:true});
// 同时阻断 fetch 和 Node 网络入口，连本机服务也不连接。
const deny=()=>{throw Error('能力目录测试禁止网络、模型与执行依赖调用');};
globalThis.fetch=deny;globalThis.WebSocket=class{constructor(){deny();}};
for(const [module,names] of [['node:http',['request','get']],['node:https',['request','get']],['node:net',['connect','createConnection']],['node:tls',['connect']],['node:dgram',['createSocket']]])for(const name of names)require(module)[name]=deny;
syncBuiltinESMExports();
const files=['capability/index','capability/types','capability/builtin','capability/mcp','canvasTask/capabilities','poster/planner','agentRuntime/goalSupervisorHost','agentRuntime/goalContext',
  ...['workbenchTools','assetTools','conversationGroupTools','conversationMediaTools','conversationComfyReferenceTools','conversationRecoveryTools','conversationParameterTools','conversationDesign'].map(n=>'agentRuntime/'+n)];
const real=new Set(files.map(n=>path.resolve(root,'src/core',n+'.ts'))),boundaries=new Map();
const target=(file,spec)=>path.resolve(path.dirname(file),spec+(path.extname(spec)?'':spec.endsWith('capability')?'/index.ts':'.ts'));
for(const file of real){const source=ts.createSourceFile(file,await fs.readFile(file,'utf8'),ts.ScriptTarget.Latest,true);for(const node of source.statements){
  if(!ts.isImportDeclaration(node)||node.importClause?.isTypeOnly)continue;
  const spec=node.moduleSpecifier.text,key=target(file,spec);if(real.has(key))continue;
  const names=boundaries.get(key)??new Set();boundaries.set(key,names);
  if(node.importClause?.name)names.add('default');
  for(const item of node.importClause?.namedBindings?.elements??[])if(!item.isTypeOnly)names.add((item.propertyName??item.name).text);
}}
const special={
  // Host导入时只登记收起回调，不执行它；实际等待仍使用下方拒绝调用的默认桩。
  registerAgentLedgerSettler:'()=>{}',
  useSettings:'{getState:()=>({settings:{mcp:{servers:[{id:"offline",name:"离线桩",enabled:true,url:"http://invalid.test"}]}}})}',
  create:'init=>{let state;const set=fn=>{state={...state,...fn(state)}};state=init(set);return{getState:()=>state}}',
  connectMcpServer:'async()=>({tools:[{name:"probe",description:"离线注册样本",inputSchema:{type:"object",properties:{}}}]})',
  resetMcpSession:'()=>{}',toObjectSchema:'value=>value',
  getAgentRun:'()=>globalThis.__capMetaRun',
  useAgent:'{getState:()=>({conversationId:"meta-conversation"})}',
  useBoard:'{getState:()=>({loaded:true,activeId:"meta-board",nodes:[],edges:[]})}',
  createAgentAssetHandleHost:'()=>({})',
  assertAgentLocalExecutionScopeLive:'()=>{}',assertAgentLocalExecutionTool:'()=>{}',assertAgentLocalExecutionToolArgs:'()=>{}',assertAgentGoalTaskScope:'()=>{}',
  agentGoalProhibitedKinds:'()=>new Set()',
  agentGoalContinuationStage:'run=>({action:run.goalContinuationWindow.action})',
  agentGoalReadOutputInputSchema:'{type:"object",properties:{taskId:{type:"string"}}}',
};
const built=await esbuild.build({stdin:{contents:"import './src/core/capability/builtin';import './src/core/poster/planner';export * from './src/core/capability/index';export {syncMcpCapabilities} from './src/core/capability/mcp';export {createAgentGoalSupervisorPorts} from './src/core/agentRuntime/goalSupervisorHost';",resolveDir:root,loader:'ts'},bundle:true,platform:'node',format:'esm',write:false,plugins:[{name:'离线注册边界',setup(b){
  b.onResolve({filter:/.*/},a=>{
    if(a.kind==='dynamic-import')return{path:a.path,namespace:'禁止动态执行'};
    if(!a.importer)return;
    const key=target(a.importer,a.path);if(real.has(key))return{path:key};
    if(real.has(a.importer)){assert(boundaries.has(key),'未声明的静态边界：'+key);return{path:key,namespace:'离线依赖'};}
  });
  b.onLoad({filter:/.*/,namespace:'禁止动态执行'},()=>({contents:'throw Error("目录测试禁止动态执行");'}));
  b.onLoad({filter:/.*/,namespace:'离线依赖'},a=>({contents:[...boundaries.get(a.path)].map(name=>name==='default'?'export default "离线规则";':`export const ${name}=${special[name]??'()=>{throw Error("禁止调用执行依赖：'+name+'")}'};`).join('\n')}));
}}]});
const bundle=path.join(out,'registration.mjs');await fs.writeFile(bundle,built.outputFiles[0].text);
const api=await import(pathToFileURL(bundle).href+'?v='+Date.now());await api.syncMcpCapabilities();
const all=api.listCapabilities().sort((a,b)=>a.id.localeCompare(b.id)),assistant=api.agentToolCatalog();
const ids=values=>values.map(c=>c.id).sort();
const legacy=assistant.filter(c=>c.risk==='read'||['assets.reuse','assets.organize','canvas.arrange'].includes(c.id));
const descriptors=values=>values.map(({meta:_meta,...c})=>Object.fromEntries(Object.entries(c).filter(([,v])=>typeof v!=='function'))).sort((a,b)=>a.id.localeCompare(b.id));
const snapshot={allIds:ids(all),assistantIds:ids(assistant),goalIds:ids(legacy),assistantDescriptorHash:createHash('sha256').update(JSON.stringify(descriptors(assistant))).digest('hex')};
const fixture=path.join(root,'scripts/fixtures/capability-meta-baseline.json');
if(process.argv.includes('--record-baseline')){assert(all.every(c=>!c.meta),'只能从改动前无元数据的生产注册记录基线');await fs.mkdir(path.dirname(fixture),{recursive:true});await fs.writeFile(fixture,JSON.stringify(snapshot,null,2)+'\n');console.log('已记录改动前真实注册目录：',snapshot);process.exit(0);}
let passed=0;
const baseline=JSON.parse(await fs.readFile(fixture,'utf8'));
await fs.writeFile(path.join(out,'descriptor-snapshot.json'),JSON.stringify({snapshot,descriptors:descriptors(assistant)},null,2));
assert.deepEqual(snapshot,baseline,'全注册/助手目录的非元数据字段必须保持改动前一致');passed++;console.log('PASS 助手目录与改动前完整快照一致：'+assistant.length);
const categories=['read','generate','edit','layout','asset','director','recovery','external'],costs=['none','free-local','subscription','api'],outputs=['text','image','video','audio','canvas','asset','none'];
for(const c of all){assert(c.meta,c.id+' 缺少meta');assert(categories.includes(c.meta.category),c.id+' category非法');assert(costs.includes(c.meta.costClass),c.id+' costClass非法');assert(c.meta.output===undefined||outputs.includes(c.meta.output),c.id+' output非法');assert(c.meta.landsOnCanvas===undefined||typeof c.meta.landsOnCanvas==='boolean');assert(c.meta.goalCallable===undefined||c.meta.goalCallable===true);if(c.source==='mcp'){assert.equal(c.meta.category,'external');assert.equal(c.meta.costClass,'none');}passed++;console.log(`${c.id} → ${c.meta.category}/${c.meta.costClass}；${c.meta.output??'未声明'}；落画布=${c.meta.landsOnCanvas??'未声明'}`);}
assert.equal(typeof api.agentGoalToolCatalog,'function','缺少总控目录入口');
const goals=api.agentGoalToolCatalog();assert.deepEqual(ids(goals),ids(legacy));assert.deepEqual(ids(goals),baseline.goalIds);passed++;
for(const id of ids(assistant))console.log(`${id}：旧=${legacy.some(c=>c.id===id)} 新=${goals.some(c=>c.id===id)}`);
// 检查生产Host的普通目录、有限续接目录和内置reader均真实追加展示字段。
const run=globalThis.__capMetaRun={id:'meta-run',boardId:'meta-board',conversationId:'meta-conversation',goal:'原目标',tasks:[],questions:[],goalSupervisor:{toolReceipts:[]}};
const host=api.createAgentGoalSupervisorPorts(run.id,1000),catalog=host.toolCatalog();
assert.deepEqual(ids(catalog),[...baseline.goalIds,'goal.read_output','goal.read_capability'].sort());
for(const c of catalog){const expected=['goal.read_output','goal.read_capability'].includes(c.id)?{category:'read',costClass:'none'}:api.getCapability(c.id).meta;assert.equal(c.category,expected.category,c.id);assert.equal(c.costClass,expected.costClass,c.id);}passed++;
run.goalContinuationWindow={action:'preview'};const continuation=host.toolCatalog();assert.deepEqual(ids(continuation),['canvas.arrange']);assert.equal(continuation[0].category,'layout');assert.equal(continuation[0].costClass,'free-local');passed++;
run.goalContinuationWindow.action='complete';assert.deepEqual(host.toolCatalog(),[]);delete run.goalContinuationWindow;passed++;
const probes=[['api','spend','api',true,false],['local','spend','free-local',true,true],['subscription','spend','subscription',true,false],['none','spend','none',true,false],['write','write','none',false,false],['hidden','read','none',true,false],['spend-hidden','spend','free-local',true,false]];
try{for(const [name,risk,costClass,goalCallable,expected] of probes){const id='test.meta.'+name;api.registerCapability({id,title:id,description:id,risk,agentCallable:name==='hidden'?false:undefined,agentSpendAllowed:name==='spend-hidden'?undefined:true,meta:{category:'read',costClass,...(goalCallable?{goalCallable:true}:{})},inputSchema:{type:'object',properties:{}},validate:deny,confirm:deny,run:deny});assert.equal(api.agentGoalToolCatalog().some(c=>c.id===id),expected,id);passed++;}
  assert.equal((await host.executeTool(run,'test.meta.local',{},new AbortController().signal)).kind,'blocked','发现本地spend能力也不得改变Host原执行闸');passed++;
}
finally{for(const [name]of probes)api.unregisterCapability('test.meta.'+name);}
assert.deepEqual(ids(api.agentToolCatalog()),baseline.assistantIds);passed++;
await fs.writeFile(path.join(out,'metadata.json'),JSON.stringify(all.map(c=>({id:c.id,risk:c.risk,...c.meta})),null,2)+'\n');
console.log(`PASS capability-meta：${passed}项；真实能力${all.length}，助手${assistant.length}，总控${goals.length}；新旧逐项相同；临时能力已注销。`);
