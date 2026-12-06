// 复现真实多步任务的数据形状，运行实际落图与展示代码；不请求模型。
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import ts from 'typescript';
import {createRequire} from 'node:module';
import {loadAgentTestModule} from './qa/agent-test-support.mjs';

const root=process.cwd(),require=createRequire(import.meta.url),{build}=createRequire(require.resolve('vite/package.json'))('esbuild');
const fixture=JSON.parse(await fs.readFile('scripts/qa/fixtures/agent-canvas-clean.json','utf8'));
const original=JSON.stringify(fixture),text=JSON.stringify({story:fixture.story,shots:fixture.shots});
const run={id:'agent_canvas_clean',boardId:'canvas',conversationId:'conversation',applied:true,revision:2,status:'succeeded',goal:fixture.goal,questions:[],events:[],limits:{maxCalls:20},tasks:fixture.tasks.map(t=>({...structuredClone(t),inputs:[],nodeId:'agent_canvas_clean_'+t.id,status:'succeeded',attempts:[],outputAssetIds:[],quality:[{rule:'fresh-output',passed:true,evidence:'由本轮严格单步执行器返回，未采用节点旧 done'},{rule:'asset-registration',passed:true,evidence:'实际收录本轮结果'}]}))};
run.tasks[0].data.text=fixture.goal;
run.tasks[1].data.result=text;
const {agentQualityReportText,agentTechnicalRecordText}=await loadAgentTestModule('src/core/agentRuntime/qualityReportText.ts');
const bridge=ts.createSourceFile('bridge.ts',await fs.readFile('src/core/agentRuntime/bridge.ts','utf8'),ts.ScriptTarget.Latest,true);
const declaration=bridge.statements.find(n=>ts.isFunctionDeclaration(n)&&n.name?.text==='publishAgentQuality');
assert(declaration,'保留原发布入口及其调用方');
const board={activeId:run.boardId,nodes:[],edges:[],insertFragment(nodes,edges){this.nodes.push(...nodes);this.edges.push(...edges);},updateData(id,data){Object.assign(this.nodes.find(n=>n.id===id).data,data);}};
const publish=new Function('useBoard','defaultData','agentQualityReportText',ts.transpile(declaration.getText(bridge).replace(/^export\s+/,''),{target:ts.ScriptTarget.ES2022})+';return publishAgentQuality;')({getState:()=>board},()=>({status:'idle'}),agentQualityReportText);
const results=[];
async function check(name,fn){try{await fn();results.push({name,passed:true});}catch(error){results.push({name,passed:false,error:String(error.stack??error)});}}
await check('新任务和返工质量发布均不增加画布便签',()=>{publish(run);publish({...run,revision:3,status:'ready'});assert.equal(board.nodes.length,0);});
await check('旧便签不删除、不迁移、不更新',()=>{const old={id:run.id+'_quality',type:'note',position:{x:500,y:100},data:{name:'Agent 质量与交付报告',text:'用户保留的旧报告',status:'idle'}};board.nodes=[old];const before=structuredClone(old);publish(run);assert.deepEqual(board.nodes,[before]);board.nodes=[];});

const mocks={
  boardStore:`export const useBoard={getState:()=>globalThis.__canvasCleanBoard};export const defaultData=()=>({status:'idle'});export const edgeClassFor=p=>p;export const NODE_INPUTS={};export const NODE_LABEL={};export const outPortType=()=>null;export const wouldCycle=()=>false;`,
  settingsStore:'export const resolveModelCard=()=>{throw Error("不调用模型")};export const useSettings={getState:()=>{throw Error("落图不读取网络设置")}};',
  llm:'export const chatOnce=()=>{throw Error("不调用模型")};export const chatStream=chatOnce;',
  runControl:'export const trackRunCommand=()=>{throw Error("不执行任务")};',
};
const bundle=await build({stdin:{contents:"export {applyWirePlan} from './src/core/aiWire';",resolveDir:root},bundle:true,platform:'node',format:'cjs',write:false,logLevel:'silent',plugins:[{name:'仅隔离落图IO',setup(b){b.onResolve({filter:/.*/},a=>{const key=a.path.split('/').at(-1);return Object.hasOwn(mocks,key)?{path:key,namespace:'canvas-clean'}:undefined;});b.onLoad({filter:/.*/,namespace:'canvas-clean'},a=>({contents:mocks[a.path],loader:'js'}));}}]});
const module={exports:{}};new Function('module','exports','require',bundle.outputFiles[0].text)(module,module.exports,require);
board.boards={[run.boardId]:{}};globalThis.__canvasCleanBoard=board;
await check('真实Wire落图短名、长目标和输入不变',()=>{
  const plan={summary:'故事与两幅插图',nodes:run.tasks.map(t=>({ref:t.id,kind:t.kind,note:t.goal,data:t.data})),edges:run.tasks.flatMap(t=>t.dependsOn.map(from=>({from,to:t.id,port:from==='forest'?'image':'text'})))};
  const before=JSON.stringify(plan);
  module.exports.applyWirePlan(plan,{x:100,y:100},{boardId:run.boardId,existingRefs:{},nodeIds:Object.fromEntries(run.tasks.map(t=>[t.id,t.nodeId]))});
  for(const n of board.nodes){assert(Array.from(n.data.name).length<=16,n.data.name);assert(!/shots|画质|核对|预算|生成要求|执行要求/iu.test(n.data.name),n.data.name);}
  assert.equal(board.nodes[1].data.name,'故事');
  assert.match(board.nodes[2].data.name,/插图\s*1/u);assert.match(board.nodes[3].data.name,/插图\s*2/u);
  assert.equal(board.nodes[1].data.result,text,'下游仍读原结构');assert.equal(board.nodes[0].data.text,fixture.goal,'原话逐字保留');
  assert.equal(JSON.stringify(plan),before,'短名不能改写目标/提示词/合同');assert.equal(board.edges.length,4,'实际A→B依赖保持');
});
await check('标题适用于其他场景与能力，不按样本特判',async()=>{
  const api=await loadAgentTestModule('src/core/agentRuntime/taskDisplayTitle.ts');assert.equal(typeof api.agentCanvasTaskTitle,'function');
  for(const [kind,goal,data] of [['imageGen','绘制第3张海报：星际旅行；画质用高档，核对数量。',{}],['llmText','写一段品牌简介，并提供 JSON 格式。',{op:'custom'}],['imageGen',fixture.discardedStoryboardGoal,{}],['videoGen','根据shots生成短片，使用低画质；核对声音与预算。',{}],['comfy','执行模板生成风景图，核对输出数量。',{}]]){
    const title=api.agentCanvasTaskTitle({kind,goal,data});assert(Array.from(title).length<=16,title);assert(!/shots|JSON|画质|核对|预算|执行模板/iu.test(title),title);
  }
});
await check('结构化正文可读，原文不变',async()=>{const api=await loadAgentTestModule('src/core/canvasTask/textContract.ts');assert.equal(typeof api.agentTextDisplayText,'function');const display=api.agentTextDisplayText(text);assert(display.includes(fixture.story));for(const s of fixture.shots)assert(display.includes(s.prompt));assert(!/[{}]/u.test(display));assert.equal(board.nodes.find(n=>n.id===run.tasks[1].nodeId)?.data.result,text);});
await check('详细记录保留原质量检查而非简化的结论',async()=>{const report=agentQualityReportText(run);for(const token of ['fresh-output','严格单步执行器','asset-registration',fixture.goal])assert(report.includes(token),token);const technical=agentTechnicalRecordText(run);assert(technical.includes(report),'技术全文必须逐字包含原质量报告');const [feed,details,qualitySource]=await Promise.all(['src/modules/agent/AgentRunFeed.tsx','src/modules/agent/AgentRunDetails.tsx','src/core/agentRuntime/qualityReportText.ts'].map(file=>fs.readFile(file,'utf8')));assert.match(feed,/<AgentRunDetails\s+run=\{run\}\s+view=\{presentation\}/u);assert.match(details,/agentTechnicalRecordText\(run/u);assert.match(details,/<pre className="ag-run-technical-text">\{technicalText\}<\/pre>/u);assert.match(qualitySource,/agentQualityReportText\(run\)/u);assert.match(details,/详细记录/u);});
assert.equal(JSON.stringify(fixture),original);
const summary={passed:results.filter(r=>r.passed).length,failed:results.filter(r=>!r.passed).length,results,titles:board.nodes.map(n=>n.data.name),networkRequests:0};
if(process.env.MOMO_QA_EVIDENCE){await fs.mkdir(process.env.MOMO_QA_EVIDENCE,{recursive:true});await fs.writeFile(path.join(process.env.MOMO_QA_EVIDENCE,'canvas-clean.json'),JSON.stringify(summary,null,2));}
console.log(JSON.stringify(summary,null,2));process.exitCode=summary.failed?1:0;
