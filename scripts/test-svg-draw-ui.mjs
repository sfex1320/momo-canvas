/** SVG直绘：只替换对话服务边界；助手、画布、校验、保存、资产及严格Agent入口均用生产代码。 */
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {createServer} from './qa/p13-integ-vite.mjs';

const root=process.cwd(),cache=resolve(process.env.MOMO_QA_CACHE??'work/build-cache/stk4-svg/ui');
const evidence=resolve(process.env.MOMO_QA_EVIDENCE??join(cache,'evidence'));
for(const key of ['TEMP','TMP','TMPDIR'])process.env[key]=cache;
await mkdir(cache,{recursive:true});await mkdir(evidence,{recursive:true});
const port=Number(process.env.MOMO_QA_PORT);
assert.ok(Number.isInteger(port)&&port>0&&port<=65535,'通过 MOMO_QA_PORT 提供合法QA端口');
const origin=`http://127.0.0.1:${port}`,cases=[],screenshots=[],pageErrors=[],external=[],moduleErrors=[];
const require=createRequire(import.meta.url);
const svg='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512"><g id="background"><circle cx="256" cy="256" r="240" fill="#2376c9"/></g><g id="subject"><path d="M146 178h194v108a64 64 0 0 1-64 64h-66a64 64 0 0 1-64-64Z" fill="#fff"/><path d="M340 195h20a44 44 0 0 1 0 88h-20" fill="none" stroke="#fff" stroke-width="24"/><path d="M150 378h214" stroke="#fff" stroke-width="16" stroke-linecap="round"/></g><g id="text"><text x="256" y="135" text-anchor="middle" font-family="sans-serif" font-size="36" fill="#fff">COFFEE</text></g></svg>';
const fixture=String.raw`
import React,{createElement as h,useEffect} from 'react';
import {createRoot} from 'react-dom/client';
import {ReactFlowProvider,useReactFlow} from '@xyflow/react';
import {SmartCanvas} from '/src/modules/canvas/SmartCanvas.tsx';
import {AgentPanel} from '/src/modules/agent/AgentPanel.tsx';
import {Workspace} from '/src/ui/Workspace.tsx';
import {Toasts} from '/src/ui/Toasts.tsx';
import {useBoard} from '/src/core/stores/boardStore.ts';
import {useAgent} from '/src/core/stores/agentStore.ts';
import {useSettings,resolveModelCard} from '/src/core/stores/settingsStore.ts';
import {useAssets} from '/src/core/stores/assetStore.ts';
import {useUsage} from '/src/core/stores/usageStore.ts';
import {useUi} from '/src/core/stores/uiStore.ts';
import {useAgentRuns,loadAgentRuns} from '/src/core/agentRuntime/store.ts';
import {sendAgentMessage} from '/src/core/agentEngine.ts';
import {assistantSvgDrawCapability} from '/src/core/assistantSvgDraw.ts';
import {registerCapability,executeCapability,getCapability} from '/src/core/capability/index.ts';
import {validateAgentPlan,validateAgentPlanResources,agentPlanJsonSchema} from '/src/core/agentRuntime/plan.ts';
import {runCanvasTaskNode} from '/src/core/runner.ts';
import {flushRunNotifications} from '/src/core/runControl.ts';
import {updateMockPreferences} from '/src/core/dev/mockPreferences.ts';
import '/src/styles/theme.css';import '/src/styles/base.css';import '/src/modules/shell/shell.css';
window.svgStartup.phase='初始化画布';await useBoard.getState().init();
window.svgStartup.phase='初始化资产库';await useAssets.getState().init();
window.svgStartup.phase='初始化助手会话';await useAgent.getState().initPrefs();
window.svgStartup.phase='初始化Agent记录';await loadAgentRuns();
window.svgStartup.phase='准备隔离测试服务商';updateMockPreferences({enabled:true});
let mockReady=false;
for(let attempt=0;attempt<50;attempt++){try{const card=resolveModelCard('chat','momo-test::qa-svg');if(card.id==='momo-test'&&card.model==='qa-svg'){mockReady=true;break;}}catch{}await new Promise(resolve=>setTimeout(resolve,10));}
if(!mockReady)throw Error('隔离DEV测试服务商的chat卡未准备好');
window.svgStartup.phase='挂载真实组件';
registerCapability(assistantSvgDrawCapability);
let serial=0,fit=()=>{};
const fixedSvg=__FIXED_SVG__;
const snapshot=()=>{const b=useBoard.getState();return {activeId:b.activeId,nodes:b.nodes.map(n=>({id:n.id,type:n.type,data:n.data,selected:n.selected})),edges:b.edges,assets:useAssets.getState().items,messages:useAgent.getState().messages,running:useAgent.getState().running,calls:window.svgUi.calls,usage:useUsage.getState().rows};};
function seed(model='codex',direct=true){
 const boardId='svg-ui-'+(++serial),conversationId='svg-conversation-'+serial;
 const providers=[{id:'qa-api',name:'离线API对话模型',baseUrl:'https://offline.invalid',apiKey:'offline',models:{chat:{protocol:'openai',models:['gpt-5']}}},{id:'codex-membership',name:'Codex会员',baseUrl:'',apiKey:'',models:{chat:{protocol:'codex',models:['codex-chat']}}}];
 const modelId=model==='api'?'qa-api::gpt-5':model==='test'?'momo-test::qa-svg':'codex-membership::codex-chat';
 useSettings.setState(s=>({loaded:true,settings:{...s.settings,theme:'light',codexChatEnabled:true,sound:{...s.settings.sound,enabled:false,speak:false},save:{...s.settings.save,autoSave:false},models:{providers,defaults:{chat:modelId}},budget:{dailyCap:0,perRunCap:0,confirmOverCost:0},retry:{...s.settings.retry,submitMax:0,fallbackImage:'',fallbackVideo:'',fallbackAudio:''}}}));
 const nodes=[],edges=[],meta={id:boardId,name:'直接绘制矢量',createdAt:Date.now(),updatedAt:Date.now()};
 useBoard.setState({activeId:boardId,nodes,edges,boards:{[boardId]:{nodes,edges,meta}},order:[boardId],archived:{},loaded:true});
 useAssets.setState({loaded:true,items:[],trash:[],folders:[]});useUsage.setState({loaded:true,rows:{}});useAgentRuns.setState({loaded:true,runs:[]});
 const user={id:'svg-user-'+serial,role:'user',text:'画一个蓝色圆形的咖啡杯图标',time:Date.now()},assistant={id:'svg-assistant-'+serial,role:'assistant',text:'',time:Date.now()};
 useAgent.setState({conversationId,epoch:serial,messages:direct?[user,assistant]:[],modelId,imageModelId:undefined,attachments:[],mediaAttachments:[],draft:'',running:false,resolver:null,mode:'agent',summary:'',summaryUpto:0,webSearch:false,thinkingOn:false,autonomousPrefsError:undefined,autonomousPrefs:{...useAgent.getState().autonomousPrefs,textRouting:undefined,localExecutionScope:undefined},panelWidth:360});
 useUi.getState().closeMediaEdit();useUi.setState({agentOpen:true,galleryOpen:false,settingsOpen:false,errlogOpen:false,nodeEditNavigation:null,toasts:[]});
 window.svgUi.calls=[];window.svgUi.svgAttempts=0;window.svgUi.mode='normal';window.svgUi.phase='idle';window.svgUi.release=undefined;window.svgUi.baseNodeId=undefined;window.svgUi.clipboard=undefined;
 const controller=new AbortController();window.svgUi.controller=controller;
 const context={channel:'assistant',boardId,signal:controller.signal,assistantTurn:{conversationId,messageId:assistant.id,userMessageId:user.id,images:[]}};
 window.svgUi.context=context;document.documentElement.dataset.theme='light';return context;
}
window.svgUi={seed,snapshot,calls:[],mode:'normal',phase:'idle',clipboard:undefined,
 async request(card,messages,opts={}){
  const route=String(opts.system??'').includes('【输出协议】');
  const call={kind:route?'route':'svg',card:{id:card.id,model:card.model,protocol:card.protocol},messages:structuredClone(messages),system:opts.system??''};this.calls.push(call);
  let text;
  if(route){text=JSON.stringify({action:'tool',tool:'canvas.draw_svg',args:{brief:this.baseNodeId?'把杯子改成绿色，其他部分保持不变':'蓝色圆形的咖啡杯图标',size:'512x512',...(this.baseNodeId?{baseNodeId:this.baseNodeId}:{})}});}
  else {
   if(!String(opts.system??'').includes('<svg')&&!JSON.stringify(messages).includes('<svg'))throw Error('意外的非SVG模型调用');
   const drawAttempt=this.svgAttempts++;
   this.phase='requested';
   if(this.mode==='delay')await new Promise(resolve=>{this.release=resolve;});
   text=this.baseNodeId?fixedSvg.replace('#2376c9','#26865c'):fixedSvg;
   if(this.mode==='dirty')text=text.replace('<g id="subject">','<script>alert(1)</script><foreignObject><div>禁止</div></foreignObject><image href="https://evil.invalid/pixel.png"/><g id="subject" onclick="alert(1)">');
   // 保持可解析且有图形元素，必须由真实栅格化检查发现全透明，而不是只看标签判空。
   if(this.mode==='always-invalid'||this.mode==='repair'&&drawAttempt===0)text='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512"><g id="subject"><circle cx="256" cy="256" r="160" fill="#2376c9" opacity="0"/></g></svg>';
   this.phase='returned';
  }
  opts.onText?.(text,text);return {text,reasoning:''};
 },
 execute:(args,confirmed=false)=>executeCapability('canvas.draw_svg',args,window.svgUi.context,confirmed?{confirmed:true}:undefined),
 getCapability,resolveModelCard,sendAgentMessage,
 userText(text){useAgent.setState(s=>({messages:s.messages.map(message=>message.role==='user'?{...message,text}:message)}));},
 clearRunNotices(){flushRunNotifications();useUi.setState({toasts:[]});},
 sidebar(open){useUi.getState().setAgentOpen(open);},
 theme(theme){document.documentElement.dataset.theme=theme;useSettings.setState(s=>({settings:{...s.settings,theme}}));},
 select(id){useBoard.getState().onNodesChange(useBoard.getState().nodes.map(n=>({type:'select',id:n.id,selected:n.id===id})));fit(id);},
 switchBoard(){const old=useBoard.getState(),id='svg-other-'+serial,nodes=[],edges=[];useBoard.setState({activeId:id,nodes,edges,boards:{...old.boards,[id]:{nodes,edges,meta:{id,name:'另一画布',createdAt:Date.now(),updatedAt:Date.now()}}}});},
 async runPlan(options={}){
  const raw={summary:'直接绘制咖啡图标',assumptions:[],questions:[],tasks:[{id:'coffee',goal:'蓝色咖啡杯图标',kind:'svgDraw',data:{brief:'蓝色圆形的咖啡杯图标',size:'512x512',modelId:useAgent.getState().modelId},dependsOn:[],inputs:[],agent:'production',skills:[]}]};
  const plan=validateAgentPlan(raw,[]);validateAgentPlanResources(plan,{skills:[],comfyTemplates:[],imageNodeIds:[],userText:'画一个蓝色圆形的咖啡杯矢量图标'});
  const task=plan.tasks[0],boardId=useBoard.getState().activeId,node={id:'agent-svg-node',type:'image',position:{x:0,y:0},selected:true,data:{...task.data,status:'idle',agentCapability:'svgDraw'}};
  useBoard.getState().addNode('image',{x:0,y:0},node.data);
  // 固定节点ID让严格入口、产物和资产的归属可逐项核对。
  const current=useBoard.getState(),created=current.nodes.at(-1);useBoard.setState({nodes:current.nodes.map(n=>n.id===created.id?node:n)});
  let submitted=0;const requestAttempts=[],signal=new AbortController().signal;
  const beforeSubmit=async()=>{submitted++;if(options.requestPolicy)return {svgDrawBeforeRequest:async attempt=>{requestAttempts.push(attempt);if(attempt===1&&options.blockSecond)throw Error(options.blockSecond==='retries'?'已达到本轮重试上限，未提交修正请求':'已达到本轮模型调用上限，未提交修正请求');}};};
  const result=await runCanvasTaskNode(node.id,{boardId,agentCapability:'svgDraw',signal,beforeSubmit,assertCurrent:()=>{if(useBoard.getState().activeId!==boardId)throw Error('原画布已变化');}});
  return {plan,result,submitted,requestAttempts,schema:agentPlanJsonSchema([],[]),state:snapshot()};
 }
};
// 浏览器剪贴板是操作系统边界，记录writeText参数；没有替换SVG代码读取或按钮逻辑。
Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async text=>{window.svgUi.clipboard=text;}}});
seed();
function Fit(){const rf=useReactFlow();useEffect(()=>{fit=id=>{void rf.fitView({nodes:id?[{id}]:undefined,padding:.65,maxZoom:1,duration:0});};},[rf]);return null;}
function Fixture(){const open=useUi(s=>s.agentOpen);return h('main',{style:{height:'100vh',display:'flex',flexDirection:'column',background:'var(--bg)',color:'var(--text-1)'}},h('div',{style:{height:48,padding:'0 20px',display:'flex',alignItems:'center',fontFamily:'var(--font-ui)',borderBottom:'1px solid var(--border)'}},'MOMO · 直接绘制矢量'),h(ReactFlowProvider,null,h(Workspace,null,h(SmartCanvas),open?h(AgentPanel):null),h(Fit)),h(Toasts));}
createRoot(document.getElementById('root')).render(h(Fixture));window.svgUi.ready=true;window.svgStartup.phase='已就绪';
`.replace('__FIXED_SVG__',JSON.stringify(svg));

const fakeLlm=String.raw`
export const chatStream=(card,messages,opts)=>window.svgUi.request(card,messages,opts);
export const chatOnce=async(card,system,text)=>(await chatStream(card,[{role:'user',text}],{system})).text;
export const chatPromptResult=async(card,messages,system,signal)=>(await chatStream(card,messages,{system,signal})).text;
export const OPTIMIZE_SYSTEM='离线测试禁止提示词扩写';
`;
// 基线DEV测试服务商只开放图片/视频；在隔离配置边界提供chat卡，验证相同免确认规则。
// settingsStore仍使用真实注入、解析和exact-model守卫，没有替换选模逻辑或扩展产品功能。
const mockConfiguration=String.raw`
let preferences={enabled:true,delaySeconds:0,failureMode:'none',seed:1};const listeners=new Set();
export const getMockPreferences=()=>preferences;
export const subscribeMockPreferences=listener=>{listeners.add(listener);return()=>listeners.delete(listener);};
export const updateMockPreferences=patch=>{preferences={...preferences,...patch};listeners.forEach(listener=>listener());};
export const getMockProviderCard=()=>({id:'momo-test',name:'隔离测试服务商 · 不计费',baseUrl:'',apiKey:'',models:{chat:{protocol:'mock',models:['qa-svg']},image:{protocol:'mock',models:['测试生图','测试生图（透明）']},video:{protocol:'mock',models:['测试视频']}}});
`;
const server=await createServer({root,configFile:false,cacheDir:join(cache,'vite'),logLevel:'error',esbuild:{jsx:'automatic'},optimizeDeps:{entries:[],noDiscovery:true,include:['react','react/jsx-runtime','react/jsx-dev-runtime','react-dom','react-dom/client','zustand','zustand/shallow','zustand/react/shallow','nanoid','ag-psd','jszip','@xyflow/react','@tauri-apps/api/core','@tauri-apps/api/path','@tauri-apps/api/event','@tauri-apps/api/app','@tauri-apps/api/window','@tauri-apps/plugin-dialog','@tauri-apps/plugin-fs','@tauri-apps/plugin-store','@tauri-apps/plugin-http','@tauri-apps/plugin-opener','@tauri-apps/plugin-updater','@tauri-apps/plugin-process','@crabnebula/tauri-plugin-drag','pdfjs-dist','pdf-lib','opencc-js','opencc-js/t2cn']},
 plugins:[{name:'svg-draw-offline',enforce:'pre',resolveId(id,importer){if(id==='/__svg-draw-fixture.tsx')return '\0svg-draw:fixture';if(/(?:^|\/)dev\/mockPreferences(?:\.ts)?$/.test(id.replaceAll('\\','/')))return '\0svg-draw:mock-config';if(importer?.replaceAll('\\','/').includes('/src/')&&/(?:^|\/)services\/llm(?:\.ts)?$/.test(id.replaceAll('\\','/')))return '\0svg-draw:llm';},load(id){if(id==='\0svg-draw:fixture')return fixture;if(id==='\0svg-draw:llm')return fakeLlm;if(id==='\0svg-draw:mock-config')return mockConfiguration;}}],
 server:{host:'127.0.0.1',port,strictPort:true,hmr:false,open:false,watch:{ignored:['**/work/**','**/docs/**','**/src-tauri/**']}}});
let browser,page;
const snapshot=()=>page.evaluate(()=>window.svgUi.snapshot());
const check=async(name,run)=>{try{const data=await run();cases.push({name,passed:true,...(data===undefined?{}:{data})});console.log('PASS '+name);}catch(error){cases.push({name,passed:false,error:String(error.stack??error),state:await snapshot().then(s=>({activeId:s.activeId,nodes:s.nodes.map(n=>({id:n.id,type:n.type,status:n.data.status,error:n.data.error})),messages:s.messages,calls:s.calls.map(c=>({kind:c.kind,card:c.card}))})).catch(()=>undefined)});console.error('FAIL '+name+': '+error.message);}};
const settled=()=>page.evaluate(async()=>{await Promise.all(document.getAnimations().filter(a=>a.effect?.getComputedTiming().iterations!==Infinity).map(a=>a.finished.catch(()=>{})));for(let i=0;i<4;i++)await new Promise(requestAnimationFrame);});
try{
 await server.listen();
 const {chromium}=require(join(process.env.MOMO_QA_NODE_MODULES??'C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules','playwright'));
 browser=await chromium.launch({headless:true,executablePath:process.env.MOMO_QA_CHROME??'C:/Program Files/Google/Chrome/Application/chrome.exe',downloadsPath:join(cache,'downloads'),args:['--disk-cache-dir='+join(cache,'chrome-cache')]});
 page=await browser.newPage({viewport:{width:1280,height:900},acceptDownloads:true});page.setDefaultTimeout(25000);
 page.on('pageerror',e=>{pageErrors.push(String(e));console.error('BROWSER '+String(e));});
 page.on('console',message=>{if(message.type()==='error')console.error('BROWSER CONSOLE '+message.text());});
 page.on('response',response=>{if(response.status()>=400){const row={status:response.status(),url:response.url()};moduleErrors.push(row);console.error('BROWSER HTTP '+JSON.stringify(row));}});
 await page.route('**/*',route=>{const url=new URL(route.request().url());if(url.origin===origin||['data:','blob:'].includes(url.protocol))return route.continue();external.push(url.href);return route.abort();});
 await page.goto(origin+'/scripts/qa/svg-draw-ui.html', { timeout: 120000 });await page.waitForFunction(()=>window.svgUi?.ready||window.svgStartup?.error,{},{timeout:120000});
 const startup=await page.evaluate(()=>window.svgStartup);if(startup?.error)throw Error('宿主启动失败（'+startup.phase+'）：'+startup.error);

 await check('API先确认，未确认前没有模型提交或画布节点',async()=>{
  const facts=await page.evaluate(async()=>{const h=window.svgUi;h.seed('api');const before=h.snapshot(),pending=await h.execute({brief:'蓝色圆形的咖啡杯图标',size:'512x512'}),after=h.snapshot();return {pending,beforeNodes:before.nodes.length,afterNodes:after.nodes.length,calls:after.calls};});
  assert.equal(facts.pending.kind,'confirm',JSON.stringify(facts));assert.equal(facts.beforeNodes,0);assert.equal(facts.afterNodes,0);assert.equal(facts.calls.length,0);assert.match(facts.pending.prompt,/离线API对话模型|gpt-5/);return facts;
 });
 await check('Codex会员与测试对话模型直绘免确认，SVG真实落图并收资产',async()=>{
  const rows=[];for(const model of ['codex','test']){const f=await page.evaluate(async model=>{const h=window.svgUi;h.seed(model);const result=await h.execute({brief:'蓝色圆形的咖啡杯图标',size:'512x512'});return {result,state:h.snapshot()};},model);assert.equal(f.result.kind,'done',JSON.stringify(f.result));assert.equal(f.result.data.kind,'svg-draw-result');assert.equal(f.result.data.checks.passed,true);const nodes=f.state.nodes.filter(n=>n.type==='image'&&n.data.src);assert.equal(nodes.length,1);assert.match(nodes[0].data.src,/^data:image\/svg\+xml|^blob:|asset/);assert.match(nodes[0].data.svg,/<svg\b/);assert.match(nodes[0].data.report,/矢量 · \d+ 个元素 · 3 个分组/);assert.equal(f.state.calls.length,1);assert.equal(f.state.calls[0].kind,'svg');assert.equal(f.state.assets.length,1);assert.equal(f.state.assets[0].kind,'vector');assert.equal(f.state.assets[0].mime,'image/svg+xml');assert.equal(f.state.assets[0].nodeId,nodes[0].id);rows.push({model,node:nodes[0].id,report:nodes[0].data.report,assetMime:f.state.assets[0].mime});}return rows;
 });
 await check('真实助手一句话调用canvas.draw_svg，交付后不再请求摘要',async()=>{
  await page.evaluate(()=>window.svgUi.seed('codex',false));
  await page.locator('.agent-panel textarea').fill('画一个蓝色圆形的咖啡杯图标');await page.getByRole('button',{name:'发送',exact:true}).click();
  await page.waitForFunction(()=>{const s=window.svgUi.snapshot();return !s.running&&s.messages.some(m=>m.role==='assistant'&&m.results?.length);},null,{timeout:60000});
  const f=await snapshot();assert.deepEqual(f.calls.map(c=>c.kind),['route','svg']);assert.ok(f.calls.every(c=>c.card.id==='codex-membership'&&c.card.model==='codex-chat'));assert.equal(f.messages.at(-1).results.length,1);assert.match(f.messages.at(-1).text,/矢量/);assert.equal(f.nodes.filter(n=>n.type==='image').length,1);assert.equal(f.assets.length,1);await page.evaluate(id=>window.svgUi.select(id),f.nodes[0].id);return {calls:f.calls.map(c=>({kind:c.kind,card:c.card})),assistant:f.messages.at(-1).text,nodeId:f.nodes[0].id};
 });
 await check('SVG节点保存保留代码，复制代码读取当前SVG，悬停含大小和分组名',async()=>{
  const f=await snapshot(),node=f.nodes.find(n=>n.type==='image'&&n.data.src);assert.ok(node);await page.evaluate(id=>window.svgUi.select(id),node.id);await settled();
  const target=page.locator('.react-flow__node[data-id="'+node.id+'"]');await target.hover();
  await target.getByRole('button',{name:/复制代码/}).click();assert.equal(await page.evaluate(()=>window.svgUi.clipboard),node.data.svg);
  const waiting=page.waitForEvent('download');await target.getByRole('button',{name:/保存 SVG/}).click();const download=await waiting;assert.match(download.suggestedFilename(),/\.svg$/i);const path=await download.path();const code=await readFile(path,'utf8');assert.equal(code,node.data.svg);assert.match(code,/<g id="subject"/);
  const titles=await target.locator('[title]').evaluateAll(els=>els.map(el=>el.getAttribute('title')).filter(Boolean));const text=titles.join(' ');assert.match(text,/background/);assert.match(text,/subject/);assert.match(text,/text/);assert.match(text,/字节|KB|KiB|kB|B\b/);assert.ok(await target.locator('.image-media-badge').filter({hasText:/SVG|矢量/}).count());return {filename:download.suggestedFilename(),bytes:Buffer.byteLength(code),titles};
 });
 await check('基于SVG节点修改时带上一版代码，保留原图并生成新版本',async()=>{
  const before=await snapshot(),base=before.nodes.find(n=>n.type==='image'&&n.data.svg);assert.ok(base);
  await page.evaluate(id=>{window.svgUi.baseNodeId=id;},base.id);
  // 第二轮通过真实助手输入创建新的user/asst和ctx，不能复用seed(false)的旧占位身份。
  await page.locator('.agent-panel textarea').fill('把杯子改成绿色，其他部分保持不变');await page.getByRole('button',{name:'发送',exact:true}).click();
  await page.waitForFunction(()=>{const s=window.svgUi.snapshot();return !s.running&&s.messages.at(-1)?.role==='assistant'&&s.messages.at(-1)?.results?.length;},null,{timeout:60000});
  const state=await snapshot(),result=state.messages.at(-1),request=state.calls.at(-1);
  assert.equal(result.results.length,1);assert.match(result.text,/矢量/);assert.equal(state.calls.length,before.calls.length+2,'修改轮只请求一次路由和一次SVG');
  assert.ok(request.messages.some(m=>(m.text??m.content??'').includes(base.data.svg))||request.system.includes(base.data.svg),'同模型收到完整原SVG');assert.equal(state.nodes.find(n=>n.id===base.id).data.svg,base.data.svg);assert.equal(state.nodes.filter(n=>n.type==='image'&&n.data.svg).length,2);assert.equal(state.assets.length,2);return {baseNode:base.id,nodes:state.nodes.length,model:request.card};
 });
 await check('模型输出脚本、事件和外链图片经清洗，真实落图库代码安全',async()=>{
  const f=await page.evaluate(async()=>{const h=window.svgUi;h.seed('codex');h.mode='dirty';const result=await h.execute({brief:'蓝色圆形的咖啡杯图标'});return {result,state:h.snapshot()};});assert.equal(f.result.kind,'done',JSON.stringify(f.result));const code=f.state.nodes.find(n=>n.data.svg)?.data.svg;assert.ok(code);assert.doesNotMatch(code,/<script|onclick|foreignObject|<image|evil\.invalid/);assert.equal(f.state.calls.length,1);return {report:f.state.nodes[0].data.report,assetMime:f.state.assets[0].mime};
 });
 await check('助手空图自动向同一模型修正一次，连续空图不提交第三笔',async()=>{
  const rows=[];for(const mode of ['repair','always-invalid']){
   const f=await page.evaluate(async mode=>{const h=window.svgUi;h.seed('codex');h.mode=mode;const result=await h.execute({brief:'蓝色圆形的咖啡杯图标',size:'512x512'});return {result,state:h.snapshot()};},mode);
   assert.equal(f.state.calls.length,2,mode+'只允许一次修正');assert.ok(f.state.calls.every(c=>c.kind==='svg'&&c.card.id==='codex-membership'&&c.card.model==='codex-chat'));assert.deepEqual(f.state.calls[0].card,f.state.calls[1].card);assert.equal(f.state.calls[0].system,f.state.calls[1].system);
   const correction=f.state.calls[1].messages.at(-1);assert.match(correction.text??correction.content,/校验未通过|可见像素|空图/);assert.ok(f.state.calls[1].messages.some(message=>message.role==='assistant'&&(message.text??message.content??'').includes('opacity="0"')),'修正携带原错误输出');
   if(mode==='repair'){assert.equal(f.result.kind,'done',JSON.stringify(f.result));assert.equal(f.state.assets.length,1);assert.equal(f.state.nodes.filter(n=>n.data.status==='done'&&n.data.svg).length,1);}else{assert.notEqual(f.result.kind,'done');assert.equal(f.state.assets.length,0);assert.equal(f.state.nodes.filter(n=>n.data.svg).length,0);}
   assert.equal(Object.values(f.state.usage).reduce((sum,row)=>sum+row.calls,0),2,'每笔真实对话请求都计入用量');rows.push({mode,status:f.result.kind,calls:f.state.calls.length,assets:f.state.assets.length});
  }return rows;
 });
 await check('助手尊重用户原话的0重试和最多0次请求',async()=>{
  const rows=[];for(const [words,expectedCalls] of [['画一个蓝色圆形的咖啡杯矢量图标，0重试',1],['画一个蓝色圆形的咖啡杯矢量图标，最多0次请求，0重试',0]]){
   const f=await page.evaluate(async words=>{const h=window.svgUi;h.seed('codex');h.mode='repair';h.userText(words);const result=await h.execute({brief:'蓝色圆形的咖啡杯图标',size:'512x512'});return {result,state:h.snapshot()};},words);
   assert.equal(f.state.calls.length,expectedCalls,words);assert.notEqual(f.result.kind,'done');assert.equal(f.state.assets.length,0);rows.push({words,calls:f.state.calls.length,status:f.result.kind});
  }return rows;
 });
 await check('停止或切换画布后到达的SVG不写回画布和资产库',async()=>{
  const rows=[];for(const reason of ['cancel','board']){await page.evaluate(()=>{const h=window.svgUi;h.seed('codex');h.mode='delay';h.pending=h.execute({brief:'蓝色圆形的咖啡杯图标'}).then(result=>({result}),error=>({thrown:String(error)}));});await page.waitForFunction(()=>window.svgUi.phase==='requested');await page.evaluate(reason=>{const h=window.svgUi;if(reason==='cancel')h.controller.abort(new DOMException('测试停止','AbortError'));else h.switchBoard();h.release();},reason);const f=await page.evaluate(async()=>{const h=window.svgUi,outcome=await h.pending;return {outcome,state:h.snapshot()};});assert.equal(f.state.nodes.filter(n=>n.data.status==='done'&&n.data.svg).length,0);assert.equal(f.state.assets.length,0);assert.notEqual(f.outcome.result?.kind,'done');rows.push({reason,outcome:f.outcome,calls:f.state.calls.length});}return rows;
 });
 await check('Agent svgDraw通过真实规划校验并沿严格单步入口执行',async()=>{
  const f=await page.evaluate(async()=>{const h=window.svgUi;h.seed('codex');return h.runPlan();});assert.equal(f.plan.tasks[0].kind,'svgDraw');assert.ok(f.schema.properties.tasks.items.anyOf.some(v=>v.properties.kind.const==='svgDraw'));assert.equal(f.result.status,'done',JSON.stringify(f.result));assert.equal(f.submitted,1);assert.equal(f.state.calls.filter(c=>c.kind==='svg').length,1);const node=f.state.nodes.find(n=>n.id==='agent-svg-node');assert.equal(node.type,'image');assert.equal(node.data.status,'done');assert.ok(node.data.svg);assert.equal(f.state.assets.length,1);assert.equal(f.state.assets[0].mime,'image/svg+xml');return {taskKind:f.plan.tasks[0].kind,status:f.result.status,submitted:f.submitted,report:node.data.report,assetMime:f.state.assets[0].mime};
 });
 await check('Agent逐笔请求钩子授权一次修正，严格提交仍只有一次',async()=>{
  const rows=[];for(const mode of ['repair','always-invalid']){
   const f=await page.evaluate(async mode=>{const h=window.svgUi;h.seed('codex');h.mode=mode;return h.runPlan({requestPolicy:true});},mode);
   assert.equal(f.submitted,1);assert.deepEqual(f.requestAttempts,[0,1]);assert.equal(f.state.calls.filter(c=>c.kind==='svg').length,2);assert.deepEqual(f.state.calls[0].card,f.state.calls[1].card);
   if(mode==='repair'){assert.equal(f.result.status,'done',JSON.stringify(f.result));assert.equal(f.state.assets.length,1);}else{assert.notEqual(f.result.status,'done');assert.equal(f.state.assets.length,0);}
   rows.push({mode,status:f.result.status,submissions:f.submitted,attempts:f.requestAttempts,modelCalls:f.state.calls.length,assets:f.state.assets.length});
  }return rows;
 });
 await check('Agent无逐笔授权或钩子拒绝第二笔时不自动追加请求',async()=>{
  const rows=[];for(const options of [{requestPolicy:false},{requestPolicy:true,blockSecond:'retries'},{requestPolicy:true,blockSecond:'calls'}]){
   const f=await page.evaluate(async options=>{const h=window.svgUi;h.seed('codex');h.mode='repair';return h.runPlan(options);},options);
   assert.equal(f.submitted,1);assert.equal(f.state.calls.filter(c=>c.kind==='svg').length,1);assert.deepEqual(f.requestAttempts,options.requestPolicy?[0,1]:[]);assert.notEqual(f.result.status,'done');assert.equal(f.state.assets.length,0);assert.equal(f.state.nodes.filter(n=>n.data.svg).length,0);
   rows.push({policy:options,status:f.result.status,submissions:f.submitted,attempts:f.requestAttempts,modelCalls:f.state.calls.length});
  }return rows;
 });
 await check('三主题及窄窗口呈现SVG节点、结果说明与可用操作',async()=>{
  // 前面的失败用例会真实触发650ms合并通知；先用生产flush排空已结束任务，再清隔离宿主的可见Toast。
  await page.evaluate(()=>{window.svgUi.clearRunNotices();window.svgUi.seed('codex',false);});await page.locator('.agent-panel textarea').fill('画一个蓝色圆形的咖啡杯图标');await page.getByRole('button',{name:'发送',exact:true}).click();await page.waitForFunction(()=>{const s=window.svgUi.snapshot();return !s.running&&s.nodes.some(n=>n.data.status==='done'&&n.data.svg);},null,{timeout:60000});
  const node=(await snapshot()).nodes.find(n=>n.data.svg),narrowActions=[];await page.evaluate(id=>{window.svgUi.clearRunNotices();window.svgUi.select(id);},node.id);await page.waitForFunction(()=>document.querySelectorAll('.toast').length===0);
  for(const theme of ['light','dark','black'])for(const narrow of [false,true]){
   await page.setViewportSize({width:narrow?760:1280,height:900});await page.evaluate(({theme,id})=>{window.svgUi.theme(theme);window.svgUi.select(id);},{theme,id:node.id});await settled();
   if(narrow){
    await page.evaluate(()=>window.svgUi.sidebar(false));await settled();await page.evaluate(id=>window.svgUi.select(id),node.id);await settled();
    const target=page.locator('.react-flow__node[data-id="'+node.id+'"]');await target.hover();
    for(const name of ['保存 SVG','复制代码']){const button=target.getByRole('button',{name,exact:true});await button.waitFor({state:'visible'});const box=await button.boundingBox();assert.ok(box&&box.x>=-1&&box.x+box.width<=761,'窄窗收起助手后操作按钮仍在窗口内：'+name);narrowActions.push({theme,name,visible:true});}
    await page.evaluate(()=>window.svgUi.sidebar(true));await settled();await page.evaluate(id=>window.svgUi.select(id),node.id);await settled();
   }
   const panel=await page.locator('.agent-panel').boundingBox();assert.ok(panel&&panel.x>=-1&&panel.x+panel.width<=(narrow?761:1281),'助手面板不得水平溢出');
   const overflow=await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1);assert.equal(overflow,false,'页面不得横向溢出');
   await page.evaluate(()=>window.svgUi.clearRunNotices());await page.waitForFunction(()=>document.querySelectorAll('.toast').length===0);await settled();
   const file=`${theme}-${narrow?'narrow':'wide'}.png`;await page.screenshot({path:join(evidence,file),animations:'disabled',fullPage:true});screenshots.push(file);
  }
  return {screenshots:[...screenshots],narrowActions};
 });
 await check('离线边界没有外部访问、未处理浏览器异常或额外模型请求',()=>{assert.deepEqual(external,[]);assert.deepEqual(pageErrors,[]);return {externalRequests:external,pageErrors};});
}catch(error){const startup=await page?.evaluate(()=>({phase:window.svgStartup,body:document.body.innerText})).catch(()=>undefined);cases.push({name:'浏览器宿主',passed:false,error:String(error.stack??error),pageErrors,startup,moduleErrors});console.error(error);if(startup)console.error('STARTUP '+JSON.stringify(startup));}
finally{await browser?.close();await server.close();await writeFile(join(evidence,'summary.json'),JSON.stringify({passed:cases.every(row=>row.passed),cases,screenshots,pageErrors,external,moduleErrors},null,2));}
if(cases.some(row=>!row.passed))process.exitCode=1;
