const { completeAgentUnusedModule, actualAgentPlanningContextSource } = await import('file:///' + process.cwd().replaceAll('\\','/') + '/scripts/qa/agent-test-support.mjs');
const { withAgentSignatureMock } = await import('file:///' + process.cwd().replaceAll('\\','/') + '/scripts/qa/agent-test-support.mjs');
const { completeAgentMockExports } = await import('file:///' + process.cwd().replaceAll('\\', '/') + '/scripts/qa/agent-test-support.mjs');
// 真实Bridge隔离回归；模型、图库及媒体解码为内存端口，不修改应用数据。
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {actualAgentFingerprintSource} from './qa/actual-agent-fingerprint.mjs';
import {readFile} from 'node:fs/promises';
import path from 'node:path';
const require=createRequire(process.cwd()+'/package.json'),{build}=createRequire(require.resolve('vite/package.json'))('esbuild');
const entry=process.argv[2]??fileURLToPath(new URL('../src/core/agentRuntime/bridge.ts',import.meta.url));
const q=globalThis.__reviewStability={};
const mocks=withAgentSignatureMock({
 // 本组无持久输入事务/依赖；只隔离Runtime的文件/Store入口，原Bridge提交前后assertCurrent仍真实执行。
 './runtime':`export async function verifyAgentTaskInputBinding(id,signal,taskId){signal.throwIfAborted();const r=globalThis.__reviewStability.run;if(r.id!==id||!r.tasks.some(t=>t.id===taskId))throw Error('原fixture任务身份不符');if(['inputRebind','inputRebindBatch','assetReplacement','staticTextAdoption','seedUpdate','imageSizeUpdate','videoDurationUpdate'].some(k=>r[k]!==undefined)||r.tasks.some(t=>t.inputs.length||t.dependsOn.length||t.groupInputs))throw Error('本组宿主不能替代真实输入事务/来源核验')}`,
 // 原fixture只含image/llmText；误入视频完整解码必须失败，质量算法仍编译真实mediaQuality。
 './videoDecodeHost':`export async function readAgentFullVideoDecode(){throw Error('本组非视频回归不得进入原生解码端口')}`,
 './designDelivery':`export async function verifyAgentDesignSourcesForSubmit(){throw Error('本组非设计回归不得进入设计提交分支')}`,
 '../stores/boardStore':`export const useBoard={getState:()=>globalThis.__reviewStability.board};export const defaultData=()=>({});export const NODE_INPUTS={};export const outPortType=()=>"image";`,
 '../stores/assetStore':`export const useAssets={getState:()=>({items:globalThis.__reviewStability.items,collect:async()=>{throw Error('检查不得调用图库写入')}})};`,
 '../stores/comfyStore':`export const useComfy={getState:()=>({templates:[]})};`,
 '../runControl':("export const abortNode=()=>false;export const taskSignal=()=>undefined;export const updateTask=()=>{};export const endTask=()=>{};export const beginTask=()=>new AbortController().signal;export const markRunViewed=()=>{};export const isRunTaskError=()=>false;export const configureRunTaskNotifications=()=>{};export const trackRunCommand=async(kind,details,command)=>command();export const useRunTasks={getState:()=>({tasks:{}})};useRunTasks.subscribe??=()=>()=>{};"),
 // 真实视频预检静态引用类；本组无视频flight，禁止构造/借用原执行策略。
 '../canvasTask/runnerPolicy':`export const hasCanvasNodeFlight=()=>false;export class CanvasRunnerPolicy{constructor(){throw Error('本组非视频提交不得构造运行策略')}}`,
 '../canvasTask/plan':`export const assertPlanContext=()=>{};export const semanticSignature=()=>"semantic";`,
 '../aiWire':(`export const applyWirePlan=()=>{throw Error('检查不得落图')};`),
 '../runner':(`const q=globalThis.__reviewStability;export const collectUpstream=()=>({texts:['目标'],images:[],videos:[],audios:[]});export const runCanvasTaskNode=async(_id,opts)=>{await opts.beforeSubmit?.();q.actualSubmissions=(q.actualSubmissions??0)+1;await q.onRun?.();return {status:'done',outputs:['old-output'],assetIds:['asset'],modelResponseText:q.modelResponseText}};`),
 '../imageInfo':`export const imageDims=async()=>{await globalThis.__reviewStability.onReview?.();return {w:512,h:512}};`,
 '../videoEdit':`export const videoDuration=async()=>2;`,
 '../services/assetFiles':(`export const assetToDataUrl=async p=>p;export const assetUrl=p=>p;`),
 '../services/videoGen':`export const videoEngineCapability=()=>({});`,
 '../services/comfy':(`export const recoverComfyJobResult=async()=>{throw Error('检查不请求历史或生成')};`),
 '../comfyRuntime':`export const loadComfyRuntime=async()=>{};export const useComfyRuntime={getState:()=>({})};`,
 '../comfyOutput':`export const comfyOutputRoots=()=>[];`,
 // 原纯policy依赖的配置/UI模块仅静态编译，非本组的ID分配或错误端口一律报错。
 '../utils':`export const hashDataUrl=s=>s;export const isTauri=false;export const parseJsonLoose=JSON.parse;export const uid=()=>{throw Error('本组不得分配配置/UI身份')};export const errMsg=()=>{throw Error('本组不得进入配置/UI错误端口')};`,
 './models':`export const exactAgentModel=()=>({});export const agentFingerprint=JSON.stringify;export const agentModelsSignature=()=>"models";export const inspectAgentModel=()=>({});export const safeAgentText=s=>s;`,
 './store':`export const getAgentRun=id=>{const r=globalThis.__reviewStability.run;if(r.id!==id)throw Error('任务不存在');return r};export const useAgentRuns={getState:()=>({runs:[globalThis.__reviewStability.run]})};`,
});
mocks['../stores/skillStore']='export const useSkills={getState:()=>({skills:globalThis.__reviewStability.skills??[]})};';
mocks['./models']=mocks['./models'].replace('export const agentFingerprint=JSON.stringify;','')+'\n'+await actualAgentFingerprintSource();
for(const [key,value]of Object.entries(mocks)){const stem=(await import('node:path')).resolve('src/core/agentRuntime',key);for(const suffix of ['.ts','.tsx'])if((await import('node:fs')).existsSync(stem+suffix)){mocks[key]=completeAgentUnusedModule(value,stem+suffix);break;}}
const built=await build({loader:{'.md':'text'},stdin:{contents:`export * from ${JSON.stringify(entry)};export {compileAgentSkillContract} from './src/core/agentRuntime/skillContracts';`,resolveDir:process.cwd()},bundle:true,platform:'node',format:'cjs',write:false,logLevel:'error',plugins:[{name:'仅隔离宿主端口',setup(b){b.onResolve({filter:/\?agent-test-real$/},a=>({path:a.path.replace(/\?agent-test-real$/,''),namespace:'file'}));b.onResolve({filter:/.*/},a=>Object.hasOwn(mocks,a.path)?{path:a.path,namespace:'host'}:undefined);b.onLoad({filter:/.*/,namespace:'host'},a=>({contents:mocks[a.path],loader:'js'}));}}]});
const m={exports:{}};new Function('module','exports','require',built.outputFiles[0].text)(m,m.exports,require);const api=m.exports;
function reset(){
 q.onReview=undefined;q.onRun=undefined;q.modelResponseText=undefined;q.actualSubmissions=0;q.skills=[];
 q.task={id:'shot',nodeId:'node',kind:'imageGen',goal:'目标',data:{prompt:'原输入'},inputs:[],dependsOn:[],status:'running',attempts:[{id:'attempt',status:'submitted'}],outputAssetIds:[],quality:[]};
 q.run={id:'run',boardId:'board',revision:1,status:'running',tasks:[q.task]};
 q.board={activeId:'board',boards:{board:{}},nodes:[{id:'node',type:'imageGen',data:{status:'done',prompt:'原输入',results:['old-output']}}],edges:[]};
 q.items=[{id:'asset',kind:'image',path:'old-output',nodeId:'node',boardId:'board'}];
}
const result={status:'done',outputs:['old-output'],assetIds:['asset']};
let count=0,failures=0;
async function check(name,fn){try{await fn();count++;console.log('PASS '+name)}catch(e){failures++;console.log('FAIL '+name+': '+e.message)}}
try{
 await check('稳定原产物通过并保留原fingerprint',async()=>{reset();const r=await api.reviewAgentOutputs(q.run,q.task,result);assert.ok(r.quality.every(x=>x.passed));assert.equal(r.outputFingerprint,api.agentTaskOutputFingerprint(q.run,q.task))});
 const changes={
  '解码期间替换输出':()=>{q.board.nodes[0].data.results=['USER_NEW_OUTPUT']},
  '解码期间修改输入':()=>{q.board.nodes[0].data.prompt='新输入'},
  '解码期间切换画布':()=>{q.board.activeId='other'},
  '解码期间删除节点':()=>{q.board.nodes=[]},
  '解码期间节点改类型':()=>{q.board.nodes[0].type='videoGen'},
  '解码期间任务换节点':()=>{q.run={...q.run,tasks:[{...q.task,nodeId:'other'}]}},
  '解码期间任务换版本':()=>{q.run={...q.run,revision:2}},
  '解码期间原对象版本变更':()=>{q.run.revision++},
  '解码期间任务换画布归属':()=>{q.run={...q.run,boardId:'other'}},
  '解码期间最新尝试变化':()=>{q.run={...q.run,tasks:[{...q.task,attempts:[...q.task.attempts,{id:'another'}]}]}},
 };
 for(const [name,change]of Object.entries(changes))await check(name,async()=>{reset();const run=q.run,task=q.task;q.onReview=change;await assert.rejects(api.reviewAgentOutputs(run,task,result));});
 await check('execute在质量检查期间取消',async()=>{reset();const c=new AbortController();q.onReview=()=>c.abort();await assert.rejects(api.executeAgentTask(q.run,q.task,async()=>{},c.signal));});
 await check('忽略signal的执行器返回后仍核对原输入',async()=>{reset();q.onRun=()=>{q.board.nodes[0].data.prompt='服务返回时已改输入'};await assert.rejects(api.executeAgentTask(q.run,q.task,async()=>{},new AbortController().signal));});
 await check('文本回包后取消沿异常保留raw且不覆盖正文',async()=>{reset();const c=new AbortController();q.modelResponseText='BRIDGE_RAW';q.task.kind='llmText';q.board.nodes[0].type='llmText';q.board.nodes[0].data={status:'done',op:'custom',customMode:'create',custom:'只写场景',result:'用户当前正文'};q.onRun=()=>c.abort();await assert.rejects(api.executeAgentTask(q.run,q.task,async()=>{},c.signal),e=>{assert.equal(e.modelResponseText,'BRIDGE_RAW');return true});assert.equal(q.board.nodes[0].data.result,'用户当前正文')});
 const actualSkill={id:'builtin-agent-script-writing',name:'写作',version:'1.1.0',source:'builtin',enabled:true,instructions:await readFile(path.resolve(process.env.MOMO_REVIEW_SOURCE_ROOT??process.cwd(),'skills/script-writing/SKILL.md'),'utf8')};
 const skillTask=()=>{reset();q.skills=[structuredClone(actualSkill)];q.task.kind='llmText';q.task.data={op:'custom',custom:'只写场景'};q.board.nodes[0].type='llmText';q.board.nodes[0].data={...q.task.data,status:'done',result:'old-output'};q.run.contentPolicy={version:1,source:'目标',referenceAssetIds:[]};q.task.textContract={kind:'scene',instruction:'只写场景'};q.task.textContract.skillScope=api.compileAgentSkillContract(q.task.textContract,q.skills)};
 for(const mutation of ['disabled','deleted','edited'])await check('新提交前来源'+mutation+'阻止模型请求',async()=>{skillTask();if(mutation==='deleted')q.skills=[];else if(mutation==='disabled')q.skills[0].enabled=false;else q.skills[0].instructions+='修改';await assert.rejects(api.executeAgentTask(q.run,q.task,async()=>{},new AbortController().signal),/技能|来源|审阅/);assert.equal(q.actualSubmissions,0)});
 await check('保存提交意图期间来源变化仍拦截真实请求',async()=>{skillTask();await assert.rejects(api.executeAgentTask(q.run,q.task,async()=>{q.skills[0].enabled=false},new AbortController().signal));assert.equal(q.actualSubmissions,0)});
 await check('提交后live技能改变不重写当前冻结规则或丢弃回包',async()=>{skillTask();const before=structuredClone(q.task.textContract.skillScope);q.onRun=()=>{q.skills=[]};const r=await api.executeAgentTask(q.run,q.task,async()=>{},new AbortController().signal);assert.equal(r.status,'done');assert.deepEqual(q.task.textContract.skillScope,before);assert.equal(q.actualSubmissions,1)});
 await check('范围进入两个签名，旧无范围不被回填',async()=>{skillTask();const input=api.agentTaskSignature(q.run,q.task),config=api.agentTaskConfiguration(q.run,q.task);q.task.textContract.skillScope.skills[0].sections[0].text+='变更';assert.notEqual(api.agentTaskSignature(q.run,q.task),input);assert.notEqual(api.agentTaskConfiguration(q.run,q.task),config);delete q.task.textContract.skillScope;const legacy=api.agentTaskSignature(q.run,q.task);q.skills=[actualSkill];assert.equal(api.agentTaskSignature(q.run,q.task),legacy)});
 if(failures)throw Error(`${failures}项失败，${count}项通过`);console.log(`通过 ${count} 项真实Bridge产物稳定性回归`);
}finally{delete globalThis.__reviewStability}
