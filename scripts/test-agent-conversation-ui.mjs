import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';

const root = process.cwd(), out = process.env.P9D_EVIDENCE ?? path.join(root, 'work/agent-runs/20261018-v2-open-source/agent-single-conversation-ui');
await fs.mkdir(out, { recursive: true });
const panel = await fs.readFile(path.join(root, 'src/modules/agent/AgentPanel.tsx'), 'utf8');
assert(!panel.includes('<AutonomousPanel'), '创作助手必须保持单对话，不能切换替代自主面板');
assert(!panel.includes('<ModelPicker'), '模型与策略入口应集中到设置');
assert(panel.includes('openSettings("agent")'), '设置齿轮必须进入原 Agent 设置页');
assert(panel.includes('<CanvasPlanCards'), '保留原画布计划卡');
assert(panel.includes('<AgentRunFeed'), '对话必须展示原持久任务');
let req = createRequire(path.join(root, 'package.json'));
try { req.resolve('vite'); } catch { req = createRequire('G:/Project/momo智能画布/package.json'); }
const esbuild = createRequire(req.resolve('vite'))('esbuild');

// 沿已有参数控件测试的受控hooks/JSX端口，加载完整真实组件；不接DOM、应用或模型。
async function run({root,out,esbuild}) {
 const qname='__conversationComponentHost';
 const host=`const h=()=>globalThis.${qname};`;
 const engineSource=await fs.readFile(path.join(root,'src/core/agentEngine.ts'),'utf8');
 const sendStart=engineSource.indexOf('export async function sendAgentMessage()'),sendEnd=engineSource.indexOf('\n/** 用户作答 Agent 的提问',sendStart);
 assert(sendStart>0&&sendEnd>sendStart);
 const groupSource=await fs.readFile(path.join(root,'src/core/agentRuntime/groupInputs.ts'),'utf8'),groupStart=groupSource.indexOf('const quarantined=');
 assert(groupStart>0);

 const modules={
  react:host+`export const Fragment='fragment',useMemo=f=>f(),useState=(...a)=>h().useState(...a),useRef=(...a)=>h().useRef(...a),useEffect=(...a)=>h().useEffect(...a);`,
  jsx:`export const jsx=(type,props,key)=>({type,props:props||{},key}),jsxs=jsx,Fragment='fragment';`,
  board:host+`export const useBoard=Object.assign(f=>f(h().board),{getState:()=>h().board});`,
  agent:host+`export const useAgent=Object.assign(f=>f(h().agent),{getState:()=>h().agent,setState:p=>Object.assign(h().agent,p)});`,
  runs:host+`export const useAgentRuns=Object.assign(f=>f(h().store),{getState:()=>h().store});export const getAgentRun=id=>{const r=h().store.runs.find(r=>r.id===id);if(!r)throw Error('missing run');return r};export const loadAgentRuns=async()=>{h().calls.push(['load'])};`,
  runtime:host+`export const allowAgentUnknownCost=async()=>{throw Error('费用授权应由专用回归验证，普通挂载不得调用')};export const answerAgentGoal=async(...a)=>h().calls.push(['answer',...a]),stopAgentRun=async(...a)=>h().calls.push(['stop',...a]);`,
  bridge:host+`export const materializeAgentCanvasRun=async(...a)=>{h().calls.push(['materialize',...a]);if(h().duringMaterialize)await h().duringMaterialize();else h().store.runs.find(r=>r.id===a[0]).applied=true},executeAgentCanvasRun=async(...a)=>h().calls.push(['execute',...a]);`,
  ui:host+`export const useUi=Object.assign(f=>f(h().ui),{getState:()=>h().ui});export const toast=()=>{};`,
  assets:`export const useAssets=Object.assign(f=>f({items:[]}),{getState:()=>({items:[]})});`,
  flow:host+`export const useReactFlow=()=>({fitView:x=>h().calls.push(['locate',x])});`,
  models:`export const safeAgentText=(s,n)=>s.slice(0,n);`,
  voice:host+`export const voiceState={phase:'idle',mode:'call',level:0};export const subscribeVoice=()=>()=>{},stopVoiceCall=()=>h().calls.push(['voiceStop']),startVoiceCall=async()=>h().calls.push(['voiceStart']),voiceInputOnce=async()=>h().calls.push(['dictation']);`,
  engine:host+`const useAgent={getState:()=>h().agent};export const stopAssistant=()=>h().calls.push(['assistantStop']),answerAgentQuestion=(...a)=>h().agent.answer(...a),canvasCenterPos=()=>({x:0,y:0}),genImageOnCanvas=()=>{throw Error('no model allowed')},sendResultToCanvas=()=>{throw Error('no canvas writes')};${engineSource.slice(sendStart,sendEnd)}`,
  refs:`export const generationRefs=()=>[],canvasReferenceImages=()=>[];`,
  files:`export const assetToDataUrl=async()=>{throw Error('no files')},assetUrl=x=>x,videoDuration=async()=>{throw Error('no video')},errMsg=String,fileToDataUrl=async()=>{throw Error('no upload')},getNativeDragAsset=()=>'',importVideoFile=async()=>{throw Error('no import')};`,
  children:`export const CodexConsole='codex',CanvasPlanCards='canvasplans',VoiceDraftReview='voicedraft',Thumb='thumb',ContextMenu='contextmenu';`,
 };
 const pending=['hasPendingAgentAssetReplacement','hasPendingAgentInputRebind','hasPendingAgentSeedUpdate','hasPendingAgentImageSizeUpdate','hasPendingAgentVideoDurationUpdate'];
 modules.group=groupSource.slice(groupStart);
 modules.pending=host+pending.map((n,i)=>`export const ${n}=r=>!!r.pending?.includes(${i});`).join('');
 const source=await fs.readFile(path.join(root,'src/modules/agent/AgentPanel.tsx'),'utf8');
 modules.icons=[...new Set(source.match(/\bIc\w+/g).concat(['IcLoading']))].map(n=>`export const ${n}=()=>null;`).join('');
 const aliases=[[/^react$/,'react'],[/^react\/jsx-runtime$/,'jsx'],[/^@xyflow\/react$/,'flow'],[/stores\/boardStore$/,'board'],[/stores\/agentStore$/,'agent'],[/stores\/uiStore$/,'ui'],[/stores\/assetStore$/,'assets'],[/agentRuntime\/store$/,'runs'],[/agentRuntime\/runtime$/,'runtime'],[/agentRuntime\/canvasBridge$/,'bridge'],[/agentRuntime\/(assetReplacement|inputRebind|seedUpdate|imageSizeUpdate|videoDurationUpdate)$/,'pending'],[/agentRuntime\/groupInputs$/,'group'],[/agentRuntime\/models$/,'models'],[/core\/voiceChat$/,'voice'],[/core\/agentEngine$/,'engine'],[/core\/(agentTurn|nodeImages)$/,'refs'],[/(assetFiles|videoEdit|utils|dragState|VideoNode)$/,'files'],[/(CodexConsole|CanvasPlanCards|VoiceDraftReview|Thumb|ContextMenu)$/,'children'],[/ui\/icons$/,'icons']];
 const built=await esbuild.build({stdin:{contents:`export {AgentPanel} from './src/modules/agent/AgentPanel';export {AgentRunFeed,agentRunFeedBlockReason} from './src/modules/agent/AgentRunFeed';`,loader:'tsx',resolveDir:root},bundle:true,write:false,platform:'node',format:'esm',jsx:'automatic',plugins:[{name:'controlled-existing-ports',setup(b){b.onResolve({filter:/\.css$/},()=>({path:'empty',namespace:'mock'}));b.onResolve({filter:/.*/},a=>{const match=aliases.find(([re])=>re.test(a.path));if(match)return{path:match[1],namespace:'mock'}});b.onLoad({filter:/.*/,namespace:'mock'},a=>({contents:modules[a.path]||'',loader:a.path==='group'?'ts':'js'}))}}]});
 const file=path.join(out,'actual-components.mjs');await fs.writeFile(file,built.outputFiles[0].text);const api=await import(pathToFileURL(file).href+'?v='+Date.now());
 const task=id=>({id,nodeId:'n'+id,goal:'任务'+id,kind:'prompt',status:'pending',attempts:[],data:{},inputs:[],dependsOn:[],quality:[],outputAssetIds:[]});
 const run=(id,extra={})=>({id,boardId:'b',revision:3,status:'paused',mode:'confirm',applied:true,goal:'目标'+id,summary:'实际摘要',questions:[],tasks:[task(id)],events:[],limits:{maxCalls:120},...extra});
 function make(runs=[run('a')]){
  const q={calls:[],instances:new Map(),store:{runs,loaded:true},board:{activeId:'b',nodes:[{id:'na',data:{status:'idle'}}],onNodesChange:x=>q.calls.push(['select',x])},agent:{messages:[],draft:'',attachments:[],referenceMode:'auto',running:false,setDraft:x=>q.agent.draft=x,answer:(id,answer)=>{q.calls.push(['questionAnswer',id,answer]);q.agent.messages.find(m=>m.id===id).question.answer=answer;q.agent.resolver=null;},addAttachments:()=>{},removeAttachment:()=>{},clear:()=>q.calls.push(['clear'])},ui:{openSettings:tab=>q.calls.push(['settings',tab]),setLightbox:()=>{}}};
  q.useState=initial=>{const s=q.instance,i=q.index++;if(!s[i])s[i]={value:typeof initial==='function'?initial():initial};return[s[i].value,v=>{s[i].value=typeof v==='function'?v(s[i].value):v}]};
  q.useRef=initial=>{const s=q.instance,i=q.index++;return s[i]??=( {current:initial} )};
  q.useEffect=(fn,deps)=>{const s=q.instance,i=q.index++;if(!s[i]||deps.some((x,j)=>!Object.is(x,s[i].deps[j]))){const old=s[i];s[i]={deps};q.effects.push(()=>{old?.cleanup?.();s[i].cleanup=fn()})}};
  const expand=(n,p='root')=>{if(Array.isArray(n))return n.map((v,i)=>expand(v,p+':'+(v?.key??i)));if(!n||typeof n!=='object')return n;if(typeof n.type==='function'){q.instance=q.instances.get(p)||[];q.instances.set(p,q.instance);q.index=0;return expand(n.type(n.props),p+'.child')}return{...n,props:{...n.props,children:expand(n.props.children,p+'.children')}}};
  q.render=(which='feed',props={})=>{globalThis[qname]=q;q.effects=[];q.tree=expand({type:which==='panel'?api.AgentPanel:api.AgentRunFeed,props});q.effects.forEach(f=>f());return q.tree};
  q.tick=async(which='feed',props={})=>{for(let i=0;i<10;i++)await Promise.resolve();q.render(which,props)};
  return q;
 }
 const all=(n,p)=>{const result=[];const walk=x=>{if(Array.isArray(x))return x.forEach(walk);if(x&&typeof x==='object'&&x.props){if(p(x))result.push(x);walk(x.props.children)}};walk(n);return result};
 const text=n=>Array.isArray(n)?n.map(text).join(''):n&&typeof n==='object'?text(n.props?.children):n==null||typeof n==='boolean'?'':String(n);
 const button=(q,t)=>all(q.tree,n=>n.type==='button'&&text(n)===t)[0];
 const tests=[];async function test(name,fn){try{await fn();tests.push({name,status:'PASS'})}catch(e){tests.push({name,status:'FAIL',error:String(e.stack||e)})}}
 await test('挂载仅加载原记录，当前画布历史/关联消息去重，保留原聊天输入与计划卡',async()=>{const q=make([run('a'),run('b',{boardId:'other'})]);q.agent.messages=[{id:'m1',role:'assistant',kind:'chat',text:'初稿',agentRunId:'a'},{id:'m2',role:'assistant',kind:'chat',text:'更新',agentRunId:'a'}];q.render('panel');await q.tick('panel');assert.equal(all(q.tree,n=>n.props['data-agent-run-id']==='a').length,1);assert(!text(q.tree).includes('目标b'));assert.equal(all(q.tree,n=>n.type==='textarea').length,1);assert.equal(all(q.tree,n=>n.type==='canvasplans').length,1);assert.equal(all(q.tree,n=>n.type==='voicedraft').length,1);assert(q.calls.every(c=>c[0]==='load'));all(q.tree,n=>n.props['aria-label']==='创作助手设置')[0].props.onClick();assert.deepEqual(q.calls.at(-1),['settings','agent']);});
 await test('旧关键问题只保留选项，唯一主输入经真实sendAgentMessage回答且不触发生成',async()=>{for(const route of ['input','option']){const q=make([]);q.agent.running=true;q.agent.resolver=()=>{};q.agent.messages=[{id:'oldq',role:'assistant',kind:'agent',text:'',question:{text:'选择氛围',options:['温暖','冷静']}}];q.render('panel');assert.equal(all(q.tree,n=>n.type==='textarea').length,1);assert.equal(all(q.tree,n=>n.type==='input'&&n.props.type!=='file').length,0);assert(!button(q,'确定'));if(route==='input'){const input=all(q.tree,n=>n.type==='textarea')[0];assert.match(input.props.placeholder,/在这里输入/);input.props.onChange({target:{value:'  温暖但克制  '}});q.render('panel');all(q.tree,n=>n.type==='textarea')[0].props.onKeyDown({key:'Enter',shiftKey:false,nativeEvent:{isComposing:false},preventDefault(){}});await q.tick('panel');assert.deepEqual(q.calls.filter(c=>c[0]==='questionAnswer'),[['questionAnswer','oldq','温暖但克制']]);assert.equal(q.agent.draft,'');}else{button(q,'冷静').props.onClick();await q.tick('panel');assert.deepEqual(q.calls.filter(c=>c[0]==='questionAnswer'),[['questionAnswer','oldq','冷静']]);}assert(q.calls.every(c=>['load','questionAnswer'].includes(c[0])));}});
 await test('真实原组pending守卫禁用当前与同板继续，终态保留原继续',async()=>{for(const phase of ['prepared','board_saved','conflict']){const q=make([run('a',{groupInputAdoption:{id:'group-tx',phase}})]);q.render();assert.equal(button(q,'继续任务').props.disabled,true);assert.match(text(q.tree),/当前对话/);button(q,'继续任务').props.onClick();await q.tick();assert(q.calls.every(c=>c[0]==='load'));const peer=make([run('a'),run('peer',{groupInputAdoption:{id:'peer-tx',phase}})]);peer.render();assert(all(peer.tree,n=>n.type==='button'&&text(n)==='继续任务').every(n=>n.props.disabled));}for(const phase of ['committed','abandoned']){const q=make([run('a',{groupInputAdoption:{id:'terminal',phase}})]);q.render();assert.equal(button(q,'继续任务').props.disabled,false);}});
 await test('明确继续复用原materialize+execute CAS且双击只提交一次',async()=>{const q=make([run('a',{applied:false})]);q.render();const before=structuredClone(q.store.runs[0]);const click=button(q,'继续任务').props.onClick;click();click();await q.tick();assert.deepEqual(q.calls.filter(c=>c[0]!=='load'),[['materialize','a',3],['execute','a',3]]);assert.deepEqual(q.store.runs[0].limits,before.limits);assert.deepEqual(q.store.runs[0].tasks,before.tasks);});
 await test('切板/晚到revision在materialize await后拒绝执行',async()=>{for(const changed of ['board','revision']){const q=make([run('a',{applied:false})]);q.duringMaterialize=async()=>{q.store.runs[0].applied=true;if(changed==='board')q.board.activeId='other';else q.store.runs[0].revision++};q.render();button(q,'继续任务').props.onClick();await q.tick();assert.equal(q.calls.filter(c=>c[0]==='execute').length,0);}});
 await test('unknown调用/审核/规划、原pending事务与同板peer待核对均不提供可执行继续',()=>{for(const extra of [{tasks:[{...task('a'),attempts:[{status:'unknown'}]}]},{tasks:[{...task('a'),attempts:[{status:'done',contentReviews:[{status:'submitted'}]}]}]},{planningReceipts:[{status:'intent'}]},...pending.map((_,i)=>({pending:[i]})),{applying:true,applied:false}]){const q=make([run('a',extra)]);q.render();assert.equal(button(q,'继续任务').props.disabled,true);assert.match(text(q.tree),/核对|未确认/);assert(q.calls.every(c=>c[0]==='load'));}const q=make([run('a'),run('peer',{pending:[0]})]);q.render();assert(all(q.tree,n=>n.type==='button'&&text(n)==='继续任务').every(n=>n.props.disabled));});
 await test('持久任务关键问题仅首题选项partial作答，唯一主输入与原stop保留',async()=>{for(const many of [false,true]){const questions=[{id:'q',text:'选择风格',options:['甲','乙']},...(many?[{id:'later',text:'选择结局',options:['开放','圆满']}]:[])];const q=make([run('a',{applied:false,status:'waiting_approval',questions})]);const panel=make(structuredClone(q.store.runs));panel.agent.messages=[{id:'linked-question',role:'assistant',kind:'chat',text:'原任务的关键问题',agentRunId:'a'}];panel.render('panel');assert.equal(all(panel.tree,n=>n.type==='textarea').length,1);assert.equal(all(panel.tree,n=>n.type==='input'&&n.props.type!=='file').length,0);q.render();assert.equal(button(q,'继续任务'),undefined);assert.equal(button(q,'确认并继续'),undefined);assert.equal(all(q.tree,n=>n.type==='input'||n.type==='textarea').length,0);assert.match(text(q.tree),/可在主对话中回答/);assert(!text(q.tree).includes('选择结局'));assert(q.calls.every(c=>c[0]==='load'));button(q,'甲').props.onClick();await q.tick();const answers=q.calls.filter(c=>c[0]==='answer');assert.deepEqual(answers,[['answer','a',{q:'甲'},{partial:true,expectedBoardId:'b'}]]);q.store.runs[0].questions[0].answer='甲';q.render();assert(!button(q,'甲'));if(many){assert.match(text(q.tree),/选择结局/);button(q,'开放').props.onClick();await q.tick();assert.deepEqual(q.calls.filter(c=>c[0]==='answer').at(-1),['answer','a',{later:'开放'},{partial:true,expectedBoardId:'b'}]);}}const auto=make([run('a',{status:'ready',mode:'autonomous'})]);auto.render();assert.equal(button(auto,'继续任务'),undefined);assert(auto.calls.every(c=>c[0]==='load'));const w=make([run('a',{status:'running',mode:'autonomous'})]);w.render();assert(!button(w,'继续任务'));assert(w.calls.every(c=>c[0]==='load'));button(w,'停止任务').props.onClick();await w.tick();assert.deepEqual(w.calls.filter(c=>c[0]==='stop'),[['stop','a']]);});
 await test('失败/真实错误和折叠定位可见，成功仅称执行完成；未暴露恢复/返工参数',()=>{const q=make([run('a',{status:'failed',error:'实际服务错误'})]);q.render();assert.match(text(q.tree),/实际服务错误/);assert.equal(all(q.tree,n=>n.type==='details'&&n.props.className==='ag-run-log').length,1);assert.equal(all(q.tree,n=>n.type==='details'&&n.props.className==='ag-run-history')[0].props.open,undefined);button(q,'任务a').props.onClick();assert.equal(q.calls.at(-1)[0],'locate');assert(!/resolveUnknown|恢复上一|更换此项|种子/.test(text(q.tree)));q.store.runs=[run('a',{status:'succeeded'})];q.render();assert.match(text(q.tree),/执行已完成/);assert(!text(q.tree).includes('创作验收完成'));});
 return{at:new Date().toISOString(),scope:'完整真实AgentPanel/AgentRunFeed组件，原接口受控端口；无应用/模型/文件业务IO',tests,pass:tests.filter(t=>t.status==='PASS').length,fail:tests.filter(t=>t.status==='FAIL').length,newModelCalls:0};
}

const result = await run({ root, out, esbuild, panel });
result.sources = await Promise.all(['src/modules/agent/AgentPanel.tsx', 'src/modules/agent/AgentRunFeed.tsx', 'src/modules/agent/autonomous.css'].map(async p => ({path:p,sha256:createHash('sha256').update(await fs.readFile(path.join(root,p))).digest('hex')})));
await fs.writeFile(path.join(out, 'result.json'), JSON.stringify(result,null,2));
console.log(JSON.stringify(result));
if(result.fail) process.exitCode = 1;
