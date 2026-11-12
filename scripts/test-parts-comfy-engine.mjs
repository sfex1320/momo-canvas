/** P11-W5：拆件 Comfy 引擎隔离验收；禁止真实网络、模型及宿主存储。 */
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import path from 'node:path';
const require=createRequire(import.meta.url),{build}=createRequire(require.resolve('vite/package.json'))('esbuild');
const realComfy=path.resolve('src/core/services/comfy.ts').replaceAll('\\','/');
const stubs={
 './stores/boardStore':`export const useBoard={getState:()=>globalThis.__w5.board,subscribe:()=>()=>{}};`,
 './stores/assetStore':`export const useAssets={getState:()=>({collect:async input=>{globalThis.__w5.assets.push(input);return {path:input.src};}})};`,
 './stores/settingsStore':`export const useSettings={getState:()=>({settings:globalThis.__w5.settings})};export const providersOfRole=()=>globalThis.__w5.providers;export const resolveModelCard=()=>{globalThis.__w5.cloudResolve++;return globalThis.__w5.cloud;};export const splitModelKey=key=>({pid:key?.split('::')[0],model:key?.split('::')[1]});`,
 './stores/comfyStore':`export const useComfy={getState:()=>globalThis.__w5.comfy};`,
 './stores/usageStore':`export const useUsage={getState:()=>({record(...a){globalThis.__w5.usage.push(a);}})};`,
 './nodeEdit':`export const nodeMainImage=n=>n?.data.src;`,
 './services/assetFiles':`export const assetUrl=s=>s;export const assetToDataUrl=async s=>s;export const fetchBytes=()=>{throw Error('禁止下载');};`,
 './maskCanvas':`export const loadImg=async()=>({naturalWidth:100,naturalHeight:100});`,
 './imagePixels':`export const imageCanvas=async()=>({width:100,height:100});export const imagePng=async s=>s;export const rasterizeImageBytes=async(bytes,mime)=>{if(mime!=='image/png'||![137,80,78,71,13,10,26,10].every((v,i)=>bytes[i]===v))throw Error('本隔离测试只接收静态PNG，不执行GIF或SVG转换');return{bytes,mime};};`,
 './services/llm':`export const chatStream=()=>{throw Error('禁止对话');};`,
 './imageGeneration':`export const generateImage=async(card,req)=>{globalThis.__w5.cloudRequests.push({card,req});return ['cloud-raw'];};`,
 './pricing':`export const estimateCost=()=>{globalThis.__w5.costCalls++;return 2;};`,
 './capability/budget':`export const budgetGate=(...args)=>{globalThis.__w5.budgetCalls++;globalThis.__w5.budgets.push(args);return {};};`,
 './partsText':`export const checkPartResultText=async(_,r)=>r;export const partTextReference=async(_,__,src)=>({src,preprocessed:false});export const supplementMergedPartText=async j=>j;export const autoCleanPartText=async i=>i;`,
 './partsPixelClient':`export const retainPartsPixelSheet=()=>()=>{};export const runPartsPixelTask=async t=>globalThis.__w5.pixel(t);`,
 './runControl':`export const beginTask=()=>globalThis.__w5.controller.signal;export const endTask=()=>{};export const updateTask=()=>{};export const abortNode=()=>globalThis.__w5.controller.abort();export const acquireSlot=async()=>()=>{};export const useRunTasks={getState:()=>({tasks:{}})};`,
 './utils':`let n=0;export const uid=()=>String(++n);export const errMsg=e=>e.message;export const parseJsonLoose=JSON.parse;export const sanitizeFilename=s=>s;export const isTauri=false;export const toDataUrl=()=>{throw Error('禁止网络');};`,
 './services/comfy':`export {resolveComfyVariantId,extractAndPruneVariant,effectiveParams,analyzeCaps,buildImageEntries,defaultParamValues} from ${JSON.stringify(realComfy)};export const runComfyTemplate=async(host,tpl,values,opts)=>{const w=globalThis.__w5;w.runs.push({host,tpl,values,opts});opts.onProgress?.('隔离进度');if(w.cancel){w.controller.abort();opts.signal.throwIfAborted();}if(w.failure)throw Error(w.failure);return {images:['comfy-raw','unused-raw'],texts:[],videos:[]};};`,
};
const plugin={name:'parts-comfy-isolated',setup(b){b.onResolve({filter:/.*/},a=>{if(a.path===realComfy)return {path:realComfy,namespace:'file'};const match=Object.keys(stubs).find(k=>a.path===k||a.path===k.replace('./','../')||a.path.split('/').pop()===k.split('/').pop());return match?{path:match,namespace:'w5'}:undefined;});b.onLoad({filter:/.*/,namespace:'w5'},a=>({contents:stubs[a.path]}));}};
const bundle=await build({stdin:{contents:`export * from './src/core/partsComfyEngine';export * from './src/core/quickElements';export {quickElementFingerprint,quickElementReady,partRedrawBackground,quickElementRequest} from './src/core/quickElementRules';`,resolveDir:process.cwd()},bundle:true,platform:'node',format:'esm',write:false,plugins:[plugin]});
const api=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].text).toString('base64'));
const wf={
 '1':{class_type:'LoadImage',inputs:{image:'placeholder.png'}},
 '2':{class_type:'CLIPTextEncode',inputs:{text:'saved default'}},
 '3':{class_type:'KSampler',inputs:{positive:['2',0],image:['1',0],seed:12}},
 '4':{class_type:'SaveImage',inputs:{images:['3',0]}},
};
const param=(nodeId,input,kind,value,label=input)=>({key:`${nodeId}.${input}`,nodeId,input,label,kind,value});
const template={id:'独立::tpl',name:'本地重绘',workflow:wf,params:[param('1','image','image','placeholder.png'),param('2','text','text','saved default'),param('3','seed','seed',12)],outputNodeId:'4',createdAt:0};
const clone=x=>structuredClone(x);
let checks=0;
function setup({mode='auto',origin=false,kind='opaque'}={}){
 const pixels=[],w=globalThis.__w5={settings:{comfy:{host:'http://isolation.invalid:8188'}},comfy:{templates:[clone(template)],loaded:true,online:'ok'},providers:[{id:'cloud',models:{image:{models:['img']}}}],cloud:{id:'cloud',name:'云端',role:'image',protocol:'openai',model:'img'},cloudResolve:0,costCalls:0,budgetCalls:0,budgets:[],usage:[],assets:[],runs:[],cloudRequests:[],controller:new AbortController(),board:{activeId:'B',nodes:[],boards:{},updateData(id,p){const n=this.nodes.find(n=>n.id===id);n.data={...n.data,...p};}},pixel(t){pixels.push(t);const alpha={kind:t.type==='mask'&&mode!=='none'?'transparent':kind};if(t.type==='detect')return {uniform:true,background:[230,225,220],parts:[],diagnostics:{warnings:[]}};if(t.type==='crop')return {png:'crop',reference:{w:100,h:100},colors:[[255,255,255]]};if(t.type==='inspect')return {width:100,height:100,alpha};if(t.type==='mask')return {png:'masked',width:100,height:100,alpha};throw Error('意外像素步骤');}};
 const job={version:1,id:'J',boardId:'B',sourceNodeId:'S',sourceSrc:'sheet',sourceSize:{width:100,height:100},revision:0,requirements:'整体要求',config:{modelId:api.partsComfyKey(template.id),resolution:'original',quality:'auto',view:'original'},...(origin?{origin:{src:'origin',nodeId:'O'}}:{}),items:[{id:'a',name:'部件',role:'decoration',description:'保形',box:[0,0,1,1],selected:true,status:'idle',mask:{mode}}]};
 w.board.nodes=[{id:'S',data:{src:'sheet',quickElementJob:job}}];return {w,job,pixels};
}
setup();
assert.equal(api.partsComfyKey(template.id),'comfy-template:'+template.id);assert.equal(api.parsePartsComfyKey(api.partsComfyKey(template.id)),template.id);assert.equal(api.parsePartsComfyKey('cloud::img'),undefined);assert.equal(api.parsePartsComfyKey('comfy-template:'),undefined);checks++;
assert.equal(api.isPartsComfyTemplate(template),true);
for(const patch of [{sourceManaged:true},{workflowId:'synced'},{workflow:{'4':wf['4']}},{workflow:{...wf,'2':{...wf['2'],_meta:{title:'负面提示词'}}}},{variants:[{id:'a',name:'A',outputNodeIds:['4'],nodeIds:[],params:[]},{id:'b',name:'B',outputNodeIds:['4'],nodeIds:[],params:[]}]}])assert.equal(api.isPartsComfyTemplate({...template,...patch}),false);
assert.equal(api.isPartsComfyTemplate({...template,variants:[{id:'only',name:'唯一',outputNodeIds:['4'],nodeIds:[],params:template.params}]}),true);checks++;
{
 const {w}=setup(),key=api.partsComfyKey(template.id);assert.equal(api.partsComfyUnavailable(key),undefined);w.comfy.online='down';assert.match(api.partsComfyUnavailable(key),/离线|未连接/);const c=api.partsRedrawCard(key);assert.equal(c.id,key);assert.equal(c.model,'ComfyUI · 本地重绘');assert.equal(api.partRedrawBackground(c,{mode:'auto'}).background,'opaque');assert.equal(w.cloudResolve,0);w.settings.comfy.host='';assert.match(api.partsComfyUnavailable(key),/地址/);w.comfy.templates=[];assert.match(api.partsComfyUnavailable(key),/模板/);checks++;
}
for(const mode of ['auto','none','ellipse']){
 const {w,job,pixels}=setup({mode,origin:true});const before=clone(w.comfy.templates[0]),progress=[];
 const quote=api.quoteQuickElements(job,['a']);assert.equal(quote.cost,0);assert.equal(w.cloudResolve,0);assert.equal(w.costCalls,0);
 const out=await api.runQuickElements(job,['a'],'redraw',s=>progress.push(s),quote),run=w.runs[0];assert.equal(out.items[0].status,'done');assert.equal(w.runs.length,1);assert.deepEqual(run.opts.upstreamImages,['sheet','crop','origin']);assert.match(run.opts.upstreamTexts[0],/整体要求/);assert.doesNotMatch(run.opts.upstreamTexts[0],/输出真正透明 PNG/);assert.equal(run.values['2.text'],run.opts.upstreamTexts[0]);assert.equal(run.values['1.image'],'');assert.equal(run.values['3.seed'],'');assert.equal(run.opts.resolution,undefined);assert.equal(run.opts.cancelOnAbort,true);assert.equal(run.opts.signal,w.controller.signal);assert.ok(progress.includes('隔离进度'));assert.deepEqual(w.comfy.templates[0],before);assert.equal(w.budgetCalls,0);assert.equal(w.usage.length,0);assert.equal(w.cloudRequests.length,0);assert.equal(out.items[0].result.rawSrc,'comfy-raw');assert.equal(out.items[0].result.src,'masked');assert.equal(out.items[0].result.model,'ComfyUI · 本地重绘');assert.equal(pixels.find(t=>t.type==='mask').mask.mode,mode);checks++;
}
{
 const {w,job}=setup();w.comfy.online='down';const prior={src:'prior',rawSrc:'prior',alpha:{kind:'opaque'}};job.items[0].result=prior;assert.throws(()=>api.quoteQuickElements(job,['a']),/离线|未连接/);assert.equal(job.items[0].result,prior);assert.equal(w.runs.length,0);assert.equal(w.cloudResolve,0);checks++;
}
for(const cancel of [false,true]){
 const {w,job}=setup();const prior={src:'prior',rawSrc:'prior',alpha:{kind:'opaque'}};job.items[0].result=prior;const quote=api.quoteQuickElements(job,['a']);w.cancel=cancel;w.failure=cancel?undefined:'隔离服务失败';const out=await api.runQuickElements(job,['a'],'redraw',()=>{},quote);assert.equal(out.items[0].status,cancel?'stopped':'failed');assert.equal(out.items[0].result,prior);assert.equal(w.cloudRequests.length,0);assert.equal(w.usage.length,0);checks++;
}
{
 const {w,job}=setup();job.config.modelId='cloud::img';const quote=api.quoteQuickElements(job,['a']);assert.equal(quote.cost,2);assert.ok(w.cloudResolve);await api.runQuickElements(job,['a'],'redraw',()=>{},quote);assert.equal(w.cloudRequests.length,1);assert.equal(w.runs.length,0);assert.ok(w.budgetCalls);assert.equal(w.usage.length,1);job.config.modelId='missing::img';assert.throws(()=>api.quoteQuickElements(job,['a']),/不可用/);checks++;
}
{
 const {w,job}=setup();const tpl=w.comfy.templates[0];tpl.workflow['3'].inputs={...tpl.workflow['3'].inputs,width:512,height:768,megapixels:1,hidden_width:900};tpl.params.push(param('3','width','number',512,'宽度'),param('3','height','number',768,'高度'),param('3','megapixels','number',1,'百万像素'));
 const out=await api.runQuickElements(job,['a'],'redraw',()=>{},api.quoteQuickElements(job,['a']));assert.equal(out.items[0].status,'done');const run=w.runs[0];assert.equal(run.values['3.width'],100);assert.equal(run.values['3.height'],100);assert.equal(run.values['3.megapixels'],.01);assert.equal(run.opts.resolution,undefined);assert.equal(run.tpl.workflow['3'].inputs.width,512);assert.equal(run.tpl.workflow['3'].inputs.hidden_width,900);checks++;
}
{
 const {w,job}=setup();const tpl=w.comfy.templates[0];tpl.params=tpl.params.filter(p=>p.key!=='2.text');tpl.workflow['5']={class_type:'CLIPTextEncode',_meta:{title:'负面提示词'},inputs:{text:'negative'}};tpl.workflow['3'].inputs.negative=['5',0];tpl.params.push(param('5','text','text','negative'));const before=clone(tpl);
 const out=await api.runQuickElements(job,['a'],'redraw',()=>{},api.quoteQuickElements(job,['a']));assert.equal(out.items[0].status,'done');assert.equal(w.runs[0].tpl.workflow['2'].inputs.text,w.runs[0].opts.upstreamTexts[0]);assert.equal(w.runs[0].values['5.text'],'negative');assert.deepEqual(tpl,before);checks++;
}
{
 const {job}=setup();
 for(const key of [api.partsComfyKey(template.id),'cloud::img']){
  const chosen={...job,config:{...job.config,modelId:key}},item={...chosen.items[0]};
  item.result={src:'ready',rawSrc:'ready',method:'redraw',width:8,height:8,meetsTarget:false,alpha:{kind:'opaque'},inputFingerprint:api.quickElementFingerprint(chosen,item)};
  assert.equal(api.quickElementReady(chosen,item),true,'不透明和低像素仅提示，沿用原就绪规则');
  assert.equal(api.quickElementReady(chosen,{...item,result:{...item.result,alpha:{kind:'empty'}}}),false);
  assert.equal(api.quickElementReady(chosen,{...item,result:{...item.result,inputFingerprint:'stale'}}),false);
  assert.equal(api.quickElementReady(chosen,{...item,result:undefined}),false);
 }
 const item=job.items[0],fingerprint=api.quickElementFingerprint(job,item),switched={...job,config:{...job.config,modelId:'cloud::img'}};
 assert.notEqual(api.quickElementFingerprint(switched,item),fingerprint,'仅改既有 modelId 即可使指纹失效');
 assert.equal(JSON.parse(fingerprint)[3].modelId,job.config.modelId);
 assert.deepEqual(Object.keys(JSON.parse(fingerprint)[3]).sort(),Object.keys(job.config).sort(),'不新增引擎指纹字段');checks++;
}
{
 const {w,job}=setup(),prior={src:'prior',rawSrc:'prior',alpha:{kind:'opaque'}};job.items[0].result=prior;const quote=api.quoteQuickElements(job,['a']);w.comfy.online='down';
 const out=await api.runQuickElements(job,['a'],'redraw',()=>{},quote);assert.equal(out.items[0].status,'failed');assert.equal(out.items[0].result,prior);assert.match(out.items[0].error,/离线|未连接/);assert.equal(w.runs.length,0);assert.equal(w.cloudRequests.length,0);checks++;
}
{
 const {w,job}=setup();const tpl=w.comfy.templates[0];tpl.workflow['2']={class_type:'CustomString',inputs:{value:'saved'}};tpl.params=tpl.params.filter(p=>p.key!=='2.text');tpl.params.push(param('2','value','text','saved','正面提示词'));
 assert.equal(api.isPartsComfyTemplate(tpl),true);const out=await api.runQuickElements(job,['a'],'redraw',()=>{},api.quoteQuickElements(job,['a']));assert.equal(out.items[0].status,'done');assert.equal(w.runs[0].values['2.value'],w.runs[0].opts.upstreamTexts[0]);tpl.params.at(-1).label='负面提示词';assert.equal(api.isPartsComfyTemplate(tpl),false);tpl.params.at(-1).label='正面提示词';tpl.params.at(-1).widget='combo';assert.equal(api.isPartsComfyTemplate(tpl),false);checks++;
}
{
 const {w,job}=setup();job.config.modelId='comfy-template:';assert.throws(()=>api.quoteQuickElements(job,['a']),/ComfyUI 模板标识无效/);assert.equal(w.cloudResolve,0);checks++;
}
{
 const {w,job}=setup();w.cloud={...w.cloud,protocol:'codex'};job.items.push({...job.items[0],id:'b',config:{modelId:'cloud::img'}});const quote=api.quoteQuickElements(job);assert.equal(quote.cost,2);assert.equal(w.costCalls,1);const out=await api.runQuickElements(job,['a','b'],'redraw',()=>{},quote);assert.ok(out.items.every(i=>i.status==='done'));assert.equal(w.runs.length,1);assert.equal(w.cloudRequests.length,1);assert.ok(w.budgets.every(args=>args[2].billing==='subscription'),'本地模板不改变其余 Codex 项的订阅计费语义');checks++;
}
{
 const {w}=setup();const tpl=w.comfy.templates[0];tpl.workflow['3'].inputs.negative=tpl.workflow['3'].inputs.positive;delete tpl.workflow['3'].inputs.positive;assert.equal(api.isPartsComfyTemplate(tpl),false,'仅连接负面条件的文本参数不能被当作正面入口');checks++;
}
{
 const {w,job}=setup(),key=job.config.modelId,originalCard=api.partsRedrawCard(key);
 for(const resolution of ['original','2K','4K'])for(const bounds of [{w:1000,h:100},{w:100,h:1000}]){
  const config={...job.config,resolution},request=card=>{const r=api.quickElementRequest(card,config,job.items[0],job.sourceSize,{referenceBounds:bounds});return {size:r.size,aspect:r.aspect,prompt:r.prompt};},expected=request(originalCard);
  for(const name of ['gpt-image-2.5','banana','gemini image','banana/gemini image']){
   w.comfy.templates[0].name=name;assert.deepEqual(request(api.partsRedrawCard(key)),expected,`模板名称 ${name} 不应改变尺寸、比例或提示词`);
  }
 }
 assert.deepEqual(api.quoteQuickElements(job,['a']).models,['ComfyUI · banana/gemini image']);checks++;
}
console.log(`P11-W5 Comfy 引擎 ${checks} 组通过（纯模板判定、请求、云端隔离、取消/失败、原始素材和蒙版）`);
