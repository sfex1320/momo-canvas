const { completeAgentUnusedModule, actualAgentPlanningContextSource } = await import('file:///' + process.cwd().replaceAll('\\','/') + '/scripts/qa/agent-test-support.mjs');
const { withAgentSignatureMock } = await import('file:///' + process.cwd().replaceAll('\\','/') + '/scripts/qa/agent-test-support.mjs');
const { completeAgentMockExports } = await import('file:///' + process.cwd().replaceAll('\\', '/') + '/scripts/qa/agent-test-support.mjs');
// 真实规划/落图准备入口；仅隔离模型响应和宿主持久化，不声明模型语义已通过。
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFile} from 'node:fs/promises';
import {actualAgentFingerprintSource} from './qa/actual-agent-fingerprint.mjs';
const require=createRequire(import.meta.url),{build}=createRequire(require.resolve('vite/package.json'))('esbuild');
const q=globalThis.__creativeScope={runs:[],serial:0,applied:[],goal:''};
const task=(id,kind,data,dependsOn=[])=>({id,kind,data,goal:id,dependsOn,inputs:[],agent:'script',skills:kind==='llmText'?['builtin-agent-script-writing']:[]});
q.draft={summary:'角色和场景独立正文',questions:[],assumptions:[],tasks:[task('brief','prompt',{text:'资产引用ID：image-node；人物交接方向略'}),task('character','llmText',{op:'custom',custom:'仅输出两人的角色设定，150字以内，不写剧情或分镜'},['brief']),task('scene','llmText',{op:'custom',custom:'仅输出空间场景定义，不写角色表或分镜'},['brief'])]};
q.skills=[{id:'builtin-agent-script-writing',name:'剧本与素材定义',version:'1.1.0',source:'builtin',enabled:true,instructions:await readFile('skills/script-writing/SKILL.md','utf8')}];
q.board={activeId:'board',boards:{board:{}},nodes:[],edges:[]};
const mocks=withAgentSignatureMock({
 './rework':('export const agentReworkPatch=()=>{throw Error("规划阶段不能返工")};'),
 '../stores/boardStore':('export const useBoard={getState:()=>globalThis.__creativeScope.board};'),
 '../stores/agentStore':'export const useAgent={getState:()=>({modelId:"local::qwen"})};',
 '../stores/assetStore':('export const useAssets={getState:()=>({items:[]})};'),
 '../stores/skillStore':'export const useSkills={getState:()=>({skills:globalThis.__creativeScope.skills,init:async()=>{}})};',
 '../stores/comfyStore':'export const useComfy={getState:()=>({templates:[]})};',
 '../services/llm':('export const chatStream=async(_card,messages,opts)=>{const q=globalThis.__creativeScope;q.opts=opts;q.goal=JSON.parse(messages[0].text).goal;return {text:JSON.stringify(q.draft),completion:{protocol:"ollama",complete:true,doneReason:"stop"}}};'),
 '../utils':('export const uid=()=>"id"+(++globalThis.__creativeScope.serial);export const parseJsonLoose=JSON.parse;export const hashDataUrl=()=>"hash";'),
 '../services/assetFiles':('export const assetUrl=p=>p;'),
 '../canvasTask/context':'export const readCanvasContext=()=>({snapshot:{signatures:{}},nodes:[]});',
 '../canvasTask/plan':('export const assertPlanContext=()=>{};'),
 './models':('export const agentModelsSignature=()=>"models";export const exactAgentModel=()=>({protocol:"ollama"});export const agentModelRegistry=()=>[];export const freezeAgentModel=t=>({...t.data,...(t.kind==="llmText"?{modelId:"local::qwen"}:{})});export const safeAgentText=s=>s;'),
 './store':'const q=globalThis.__creativeScope;export const loadAgentRuns=async()=>{};export const useAgentRuns={getState:()=>({runs:q.runs})};export const getAgentRun=id=>q.runs.find(r=>r.id===id);export const changeAgentRuns=async u=>{q.runs=u(q.runs)};export const changeAgentRun=async(id,u)=>{q.runs=q.runs.map(r=>r.id===id?u(r):r)};',
 './bridge':('export const applyAgentNodes=r=>globalThis.__creativeScope.applied.push(structuredClone(r));export const agentTaskConfiguration=()=>{};export const agentTaskNode=()=>{};export const agentTaskOutputFingerprint=()=>{};export const agentTaskSignature=()=>{};export const collectAgentInputAssetIds=()=>[];export const executeAgentTask=()=>{};export const inspectAgentTask=()=>{};export const publishAgentQuality=()=>{};export const reviewAgentOutputs=()=>{};export const restoreAgentComfyOutputs=()=>{};'),
 '../services/comfy':('export const queryComfyJob=()=>{};'),
 '../canvasTask/runnerPolicy':('export const hasCanvasNodeFlight=()=>false;'),
 '../runControl':("export const abortNode=()=>false;export const taskSignal=()=>undefined;export const updateTask=()=>{};export const endTask=()=>{};export const beginTask=()=>new AbortController().signal;export const markRunViewed=()=>{};export const isRunTaskError=()=>false;export const configureRunTaskNotifications=()=>{};export const trackRunCommand=async(kind,details,command)=>command();export const useRunTasks={getState:()=>({tasks:{}})};useRunTasks.subscribe??=()=>()=>{};"),
 '../runner':('export const collectUpstream=()=>({texts:[]});export const collectUpstreamParts=()=>[];'),
 './directorBridge':('export const createAgentDirector=()=>{};export const syncAgentDirector=()=>{};export const prepareAgentDirectorRework=()=>{};'),
});

try{
 mocks['./directorBridge']+='export const agentDirectorOperationActive=()=>false;';
/* 本组落图沿用原受控Bridge，只检查Runtime范围及持久化。 */mocks['./bridge']+='export const validateAgentNodes=run=>{if(run.boardId!==globalThis.__creativeScope.board.activeId)throw Error("原画布变化")};';
mocks['./models']+='\n'+await (await import('./qa/actual-agent-fingerprint.mjs')).actualAgentFingerprintSource()+'\n'+actualAgentPlanningContextSource();
for(const [key,value]of Object.entries(mocks)){const stem=(await import('node:path')).resolve('src/core/agentRuntime',key);for(const suffix of ['.ts','.tsx'])if((await import('node:fs')).existsSync(stem+suffix)){mocks[key]=completeAgentUnusedModule(value,stem+suffix);break;}}
const built=await build({logLimit:0,loader:{'.md':'text'},stdin:{contents:"export * from './src/core/agentRuntime/runtime';export * from './src/core/agentRuntime/content';",resolveDir:process.cwd()},bundle:true,platform:'node',format:'cjs',write:false,plugins:[{name:'规划I/O隔离',setup(b){b.onResolve({filter:/\?agent-test-real$/},a=>({path:a.path.replace(/\?agent-test-real$/,''),namespace:'file'}));b.onResolve({filter:/.*/},a=>Object.hasOwn(mocks,a.path)?{path:a.path,namespace:'mock'}:undefined);b.onLoad({filter:/.*/,namespace:'mock'},a=>({contents:mocks[a.path],loader:'js'}));}}]});
 const mod={exports:{}};new Function('module','exports','require',built.outputFiles[0].text)(mod,mod.exports,require);const api=mod.exports;
 const goal=' 仅作四份正文。每份约150到250字。\n  真实资产ID为ref-asset-42；image-node只是画布节点。\n女性持票递出，男性接稳后女性松手。不要反转，保留全部明确约束。\n环境音仅脚步和远处列车低鸣。背景音乐可保留，音效限制不约束其他音轨。 ';
 const planningSeparator='\n\n本节点模型规划内容（须遵守上面的原始需求和硬性约束）：\n';
 const planned=q.draft.tasks[0].data.text;
 const assertGoalParagraph=(text,original,planning)=>{
  assert.equal(text.slice(0,original.length),original,'原始需求段须逐字保留换行、空格和全部约束');
  assert.equal(text.slice(original.length),planningSeparator+planning,'模型规划只能进入独立的后续段，不混入原始需求段');
  assert.equal(text,original+planningSeparator+planning,'完整源节点不截断用户要求或模型产物');
 };
 const id=await api.proposeAgentGoal(goal,'manual');const run=q.runs.find(r=>r.id===id),brief=run.tasks.find(t=>t.id==='brief');
 assert.equal(q.opts.ollamaNumPredict,4096,'规划DAG必须使用有限token上限，不能在节点规划阶段无限生成正文');
 assert.equal(q.opts.ollamaHeaderTimeoutMs,180000,'本地冷加载等待仍受三分钟总闸和原目标预算约束');
 assert.deepEqual(run.contentPolicy?.environmentSound?.allowed,['脚步','远处列车低鸣'],'原目标环境音白名单必须结构化保留，不能只留在自然语言prompt');
 assert.equal(run.contentPolicy.environmentSound.scope,'environment-sfx','不能扩大为所有音轨禁令');
 assert.equal(run.tasks.find(t=>t.id==='scene').textContract?.kind,'scene','场景拥有独立交付合同，不能因分镜角色/技能串写');
 assertGoalParagraph(brief.data.text,goal,planned);
 const scene=run.tasks.find(t=>t.id==='scene'),character=run.tasks.find(t=>t.id==='character');
 const sceneRequest=api.agentTextRequest(run,scene,{texts:[goal]}),sceneInput=JSON.parse(sceneRequest.user);
 assert.ok(sceneRequest.user.includes('空间尺度'),'真实所选Skill的场景独有正文须实际进入请求，不只是metadata');
 assert.equal(scene.textContract.skillScope.skills[0].status,'applied');assert.equal(scene.textContract.skillScope.skills[0].version,'1.1.0');
 assert.ok(!JSON.stringify(sceneInput.professionalSkillReferences).includes('输出角色定义条目'));assert.ok(!JSON.stringify(sceneInput.professionalSkillReferences).includes('依次交付这四类正文'));
 const review=api.agentTextReviewRequest(run.contentPolicy,scene.textContract,'单份场景正文');assert.deepEqual(JSON.parse(review.user).professionalSkillReferences,sceneInput.professionalSkillReferences,'生成与审核实际消费同一冻结片段');
 assert.ok(!JSON.stringify(JSON.parse(api.agentTextRequest(run,character,{texts:[goal]}).user).professionalSkillReferences).includes('空间尺度'),'人物稿不串入场景专属Skill');
 const old=structuredClone(scene);delete old.textContract.skillScope;assert.equal(JSON.parse(api.agentTextRequest(run,old,{texts:[goal]}).user).professionalSkillReferences,undefined,'旧任务不回填专业范围或改变原请求');
 assertGoalParagraph(q.applied[0].tasks.find(t=>t.id==='brief').data.text,goal,planned);
 for(const t of run.tasks.filter(t=>t.kind==='llmText')){
  const own=q.draft.tasks.find(x=>x.id===t.id).data.custom;
  assert.equal(t.data.custom,own,'已识别的独立正文任务只保留本项指令，不把整套通用技能反复混入');
  assert.equal(t.textContract.instruction,own,'单项合同与实际节点指令保持一致');
  assert.equal(t.data.customMode,'create');assert.equal(t.data.modelId,'local::qwen');
 }
 assert.equal(q.draft.tasks[0].data.text,'资产引用ID：image-node；人物交接方向略','不得修改模型原始响应证据');
 const originalDraft=structuredClone(q.draft),long='字'.repeat(12000);
 q.draft.tasks[0].data.text=long;
 await api.proposeAgentGoal(long,'manual');assert.equal(q.runs.at(-1).tasks.find(t=>t.kind==='prompt').data.text,long,'相同规划不重复拼接，最大长度原目标完整保留');
 q.draft=structuredClone(originalDraft);
 const combinedLimit='字'.repeat(12000-planningSeparator.length-planned.length);
 await api.proposeAgentGoal(combinedLimit,'manual');assertGoalParagraph(q.runs.at(-1).tasks.find(t=>t.kind==='prompt').data.text,combinedLimit,planned);
 assert.equal(q.runs.at(-1).tasks.find(t=>t.kind==='prompt').data.text.length,12000);
 const appliedBefore=q.applied.length;
 await assert.rejects(api.proposeAgentGoal(long,'manual'),/超过12000字/,'拼接超限必须整体拒绝，不能截断或静默丢掉规划');
 assert.equal(q.applied.length,appliedBefore,'超限不得落图');assert.deepEqual(q.draft,originalDraft,'拒绝仍保留模型原回包');
 // 追问答案比原始缺省描述更新，仍须随同完整目标进入源节点。
 q.draft={...q.draft,questions:[{id:'name',text:'人物叫什么',options:[]}]};const asked=await api.proposeAgentGoal(goal,'manual');
 q.draft={...q.draft,questions:[]};await api.answerAgentGoal(asked,{name:'女性阿宁，男性阿川'});
 const answered=q.runs.find(r=>r.id===asked).tasks.find(t=>t.id==='brief').data.text;
 assertGoalParagraph(answered,goal+'\n\n用户已确认的补充要求：\n人物叫什么：女性阿宁，男性阿川',planned);
 console.log('通过：实际规划落图完整目标/真实资产约束保留、通用技能与单项任务优先级、12000字边界、已答要求。');
}finally{delete globalThis.__creativeScope}
