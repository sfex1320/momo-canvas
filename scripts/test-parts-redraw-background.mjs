/** P11-W2：背景决策与请求，纯函数测试，不发送模型请求。 */
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),{build}=createRequire(require.resolve('vite/package.json'))('esbuild');
const bundle=await build({entryPoints:['src/core/quickElementRules.ts'],bundle:true,platform:'node',format:'esm',write:false});
const api=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].text).toString('base64'));
assert.equal(typeof api.partRedrawBackground,'function','须有统一背景决策');
const supported={protocol:'openai',model:'gpt-image-2.5'},cards=[supported,{protocol:'openai',model:'gpt-image-2'},{protocol:'gemini',model:'gemini-image'},{protocol:'openai',model:'seedream-4'},{protocol:'openai',model:'flux-kontext'},{protocol:'codex',model:'gpt-image-2.5'}];
const item={id:'a',name:'白花',role:'decoration',description:'保形',box:[0,0,1,1],selected:true,status:'idle'},source={width:500,height:500},config={resolution:'2K',quality:'auto',view:'original'};
let checks=0;
for(const card of cards)for(const mode of ['auto','none','rect','roundRect','ellipse','circle']){
 const decision=api.partRedrawBackground(card,{mode},[[255,255,255],[240,230,220]]),transparent=card===supported&&mode!=='none';
 assert.equal(decision.background,transparent?'transparent':'opaque');
 assert.equal(decision.localMask,!transparent);
 const req=api.quickElementRequest(card,config,{...item,mask:{mode}},source,{background:decision});
 assert.equal(req.background,transparent?'transparent':undefined);
 if(transparent)assert.match(req.prompt,/输出真正透明 PNG/);
 else {assert.doesNotMatch(req.prompt,/输出真正透明 PNG|约留 1% 透明边|多余区域保持透明/);assert.match(req.prompt,mode==='none'?/保留.*原.*背景|原.*背景.*保留/:/纯.*键色|键色.*纯/);}
 checks++;
}
for(const colors of [[[255,255,255]],[[0,0,0]],[[0,255,0]],[[255,0,255]],[[0,0,255]],[[255,255,255],[0,0,0],[0,255,0]]]){
 const d=api.partRedrawBackground(cards[1],{mode:'auto'},colors),candidates=[[255,255,255],[0,0,0],[0,255,0],[255,0,255],[0,0,255]];
 const score=c=>Math.min(...colors.map(x=>c.reduce((sum,v,n)=>sum+(v-x[n])**2,0)));
 assert.equal(score(d.keyColor),Math.max(...candidates.map(score)));checks++;
}
const req=api.quickElementRequest(supported,config,item,source),legacyPrompt=req.prompt;
assert.equal(req.background,'transparent');assert.match(legacyPrompt,/约留 1% 透明边/);
// 隔离模型、磁盘与桌面边界，真实运行队列、保存守卫、请求及结果后处理分支。
const stubs={
 './stores/boardStore':`export const useBoard={getState:()=>globalThis.__p11.state,subscribe:()=>()=>{}};`,
 './stores/assetStore':`export const useAssets={getState:()=>({collect:async input=>({path:input.src})})};`,
 './stores/settingsStore':`export const providersOfRole=()=>[];export const resolveModelCard=()=>globalThis.__p11.card;export const splitModelKey=()=>({});`,
 './stores/usageStore':`export const useUsage={getState:()=>({record(){}})};`,
 './nodeEdit':`export const nodeMainImage=n=>n?.data.src;`,
 './services/assetFiles':`export const assetUrl=s=>s;export const assetToDataUrl=async s=>s;export const fetchBytes=()=>{throw Error('禁止外部下载');};`,
 './maskCanvas':`export const loadImg=async()=>({naturalWidth:100,naturalHeight:100});`,
 './imagePixels':`export const imageCanvas=async()=>({width:100,height:100});export const imagePng=async s=>s;`,
 './services/llm':`export const chatStream=async()=>({text:JSON.stringify({elements:[{index:1,name:'AI替换名称',description:'AI改写',appearance:'不同语义'}]})});`,
 './imageGeneration':`export const generateImage=async(_card,req)=>{globalThis.__p11.requests.push(req);return ['model-raw'];};`,
 './pricing':`export const estimateCost=()=>0;`,
 './capability/budget':`export const budgetGate=()=>({});`,
 './partsText':`export const checkPartResultText=async(_,r)=>r;export const partTextReference=async(_,__,src)=>({src,preprocessed:false});export const supplementMergedPartText=async j=>j;export const autoCleanPartText=async i=>i;`,
 './partsPixelClient':`export const retainPartsPixelSheet=()=>()=>{};export const runPartsPixelTask=async t=>globalThis.__p11.pixel(t);`,
 './runControl':`export const beginTask=()=>new AbortController().signal;export const endTask=()=>{};export const abortNode=()=>{};export const acquireSlot=async()=>()=>{};export const useRunTasks={getState:()=>({tasks:{}})};`,
 './utils':`let n=0;export const uid=()=>String(++n);export const errMsg=e=>e.message;export const parseJsonLoose=JSON.parse;export const sanitizeFilename=s=>s;export const isTauri=false;`,
};
const engineBundle=await build({entryPoints:['src/core/quickElements.ts'],bundle:true,platform:'node',format:'esm',write:false,plugins:[{name:'p11-isolated',setup(b){b.onResolve({filter:/.*/},a=>a.importer.endsWith('quickElements.ts')&&stubs[a.path]?{path:a.path,namespace:'p11-isolated'}:undefined);b.onLoad({filter:/.*/,namespace:'p11-isolated'},a=>({contents:stubs[a.path]}));}}]});
const engine=await import('data:text/javascript;base64,'+Buffer.from(engineBundle.outputFiles[0].text).toString('base64'));
function setup({mode='auto',kind='opaque',fail=false,card=cards[1]}={}){
 const calls=[],requests=[],alpha=kind=>({kind,visibleFraction:1,transparentFraction:kind==='transparent'?.2:0,message:''});
 const p=globalThis.__p11={card,requests,state:{activeId:'B',nodes:[],boards:{},updateData(id,patch){const node=this.nodes.find(n=>n.id===id);node.data={...node.data,...patch};}},
  pixel(t){calls.push(t);switch(t.type){case 'detect':return {uniform:true,background:[230,225,220],parts:[{box:[0,0,1,1],fgBox:[0,0,1,1]}],diagnostics:{warnings:[]}};case 'crop':return {png:'source-crop',reference:{w:100,h:100},colors:[[255,255,255],[220,215,200]]};case 'inspect':return {width:100,height:100,alpha:alpha(kind)};case 'mask':if(fail)throw Error('模拟本地蒙版失败');return {png:'local-masked',width:100,height:100,alpha:alpha(t.mask.mode==='none'?'opaque':'transparent'),notice:t.mask.mode==='none'?'已铺底 #e6e1dc':undefined};default:throw Error('意外像素任务 '+t.type);}}};
 const j={version:1,id:'J',boardId:'B',sourceNodeId:'S',sourceSrc:'sheet',sourceSize:{width:100,height:100},revision:0,requirements:'',config:{...config,resolution:'original'},assembly:{backgroundColor:'#123456'},items:[{...item,name:'部件 1',boxUnlocked:true,mask:{mode}}]};
 p.state.nodes=[{id:'S',data:{src:j.sourceSrc,quickElementJob:j}}];return {j,calls,requests};
}
for(const mode of ['auto','none','ellipse']){
 const {j,calls,requests}=setup({mode,kind:mode==='none'?'transparent':'opaque'});
 const out=await engine.runQuickElements(j,['a'],'redraw',()=>{},{revision:0,cards:new Map([['a',cards[1]]]),cost:0});
 assert.equal(out.items[0].status,'done');assert.equal(out.items[0].boxUnlocked,undefined);
 const result=out.items[0].result;assert.equal(result.rawSrc,'model-raw');assert.equal(result.src,'local-masked');assert.equal(result.mask.mode,mode);
 assert.equal(requests[0].background,undefined);const task=calls.find(t=>t.type==='mask');assert.ok(task);assert.equal(task.mask.mode,mode);assert.equal(task.sheet.src,'sheet');assert.deepEqual(task.item.box,item.box);assert.equal(task.assemblyBackgroundColor,'#123456');
 if(mode!=='none')assert.deepEqual(task.keyColor,api.partRedrawBackground(cards[1],{mode},[[255,255,255],[220,215,200]]).keyColor);
 checks++;
}
{
 const {j,calls}=setup({kind:'transparent',card:supported});
 const out=await engine.runQuickElements(j,['a'],'redraw',()=>{},{revision:0,cards:new Map([['a',supported]]),cost:0});
 assert.equal(out.items[0].result.src,'model-raw');assert.ok(!calls.some(t=>t.type==='mask'));checks++;
}
{
 const {j}=setup({fail:true});const out=await engine.runQuickElements(j,['a'],'redraw',()=>{},{revision:0,cards:new Map([['a',cards[1]]]),cost:0});
 assert.equal(out.items[0].status,'done');assert.equal(out.items[0].result.src,'model-raw');assert.match(out.items[0].result.notice,/本地蒙版未完成.*原始结果已保留/);checks++;
}
{
 const {j,calls}=setup({mode:'none',kind:'transparent'}),old=j.items[0];old.result={src:'adopted',rawSrc:'original-raw',width:100,height:100,method:'redraw',inputFingerprint:api.quickElementFingerprint(j,old),alpha:{kind:'transparent'}};
 const out=await engine.runQuickElements(j,['a'],'clean',()=>{}),task=calls.find(t=>t.type==='mask');assert.equal(task.image.src,'original-raw');assert.equal(out.items[0].result.src,'local-masked');assert.equal(out.items[0].result.rawSrc,'original-raw');assert.equal(out.items[0].result.alpha.kind,'opaque');checks++;
}
{
 const {j}=setup(),old={...j.items[0],boxUnlocked:undefined};old.result={src:'ready',rawSrc:'ready',width:100,height:100,method:'redraw',inputFingerprint:api.quickElementFingerprint(j,old),alpha:{kind:'opaque'}};j.items=[old];
 const local=await engine.detectQuickElementsLocal(j,()=>{});assert.equal(local.items[0],old);assert.equal(local.items.length,1);
 globalThis.document={createElement:()=>({width:100,height:100,toDataURL:()=> 'test-numbered-copy',getContext:()=>({fillRect(){},drawImage(){},strokeRect(){},fillText(){},measureText:()=>({width:10})})})};
 globalThis.__p11.card={protocol:'openai',model:'gpt-4o'};
 const named=await engine.describeQuickElements(local,()=>{});assert.equal(named.items[0],old);assert.equal(named.items[0].result,old.result);
 const ai=await engine.planQuickElements(named,()=>{});assert.equal(ai.items[0],old);assert.equal(ai.items[0].result,old.result);assert.equal(ai.items.length,1);checks+=2;
 assert.throws(()=>engine.editQuickElements(ai,{items:[{...old,box:[.1,.1,.5,.5]}]}),/解锁/);
 const unlocked=engine.editQuickElements(ai,{items:[{...old,boxUnlocked:true,box:[.1,.1,.5,.5]}]});assert.deepEqual(unlocked.items[0].box,[.1,.1,.5,.5]);checks++;
}
console.log(`P11-W2 背景决策及真实批处理分支 ${checks+1} 项通过（模型/桌面/存储隔离）`);
