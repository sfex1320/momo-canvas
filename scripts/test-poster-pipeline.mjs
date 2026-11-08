import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {writeFile,mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
const require=createRequire(import.meta.url),{build}=createRequire(require.resolve('vite/package.json'))('esbuild');
const board={activeId:'a',nodes:[{id:'source',type:'image',position:{x:0,y:0},data:{src:'original'}}],boards:{},updateData(id,patch){for(const nodes of [this.nodes,...Object.values(this.boards).map(b=>b.nodes)]){const n=nodes.find(n=>n.id===id);if(n)Object.assign(n.data,patch);}},applyPosterNodes(bid,gid,nodes){assert.equal(bid,this.activeId);this.history++;this.applied=nodes;},history:0};
const q={board,assets:[],seq:0,hook:undefined,failAt:undefined};globalThis.__posterQA=q;
const mocks={
 nodeEdit:`export const nodeMainImage=n=>n?.data.src;`,
 boardStore:`export const useBoard={getState:()=>globalThis.__posterQA.board,subscribe:()=>()=>{}};`,
 assetStore:`export const useAssets={getState:()=>({collect:async input=>{const q=globalThis.__posterQA;const item={id:String(++q.seq),path:input.src,...input};q.assets.push(item);return item;},patchItem:(id,p)=>Object.assign(globalThis.__posterQA.assets.find(a=>a.id===id),p)})};`,
 settingsStore:`export const useSettings={getState:()=>({settings:{comfy:{host:'host'}}})};export const splitModelKey=k=>{const [pid,model]=(k??'').split('::');return {pid,model};};export const providersOfRole=()=>globalThis.__posterQA.imageModels.map(c=>({id:c.id,models:{image:{models:[c.model]}}}));export const resolveModelCard=(role,key)=>globalThis.__posterQA.imageModels.find(c=>c.id===splitModelKey(key).pid)??globalThis.__posterQA.imageModels[0];`,
 imageGeneration:`export async function generateImage(card,req){const q=globalThis.__posterQA;q.modelRequests??=[];q.modelRequests.push({card,req});await q.generateHook?.();return ['model-candidate-'+q.modelRequests.length];}`,
 modelRepair:`export async function modelRepair(src,mask,card,config,signal,onProgress,renderer,generate,onGenerated){signal.throwIfAborted();const result=await generate(card,{operation:'edit',prompt:config.prompt,refImages:[src],signal});await onGenerated?.(result[0]);signal.throwIfAborted();return {src:result[0],method:'model',model:card.model};}`,
 qwen21:`export const posterQwenCard={};export async function runPosterQwen(){throw Error('旧MING恢复测试不得调用Qwen');}`,
 productionTools:`export async function productionRun(){throw Error('旧MING恢复测试不得调用新蒙版引擎');}`,
 localGgufStore:`export const useLocalGguf={getState:()=>({models:[]})};`,
 assetFiles:`export const assetUrl=x=>x;export async function fetchBytes(){return {bytes:new Uint8Array([1])}};`,
 posterLocal:`export async function recognizePoster(src){const q=globalThis.__posterQA;await q.hook?.();if(src==='preview')return q.residual??[];if(q.layerOcr)return q.layerOcr[src]??[];return [{text:'秋日',polygon:[[0,0],[100,0],[100,40],[0,40]],confidence:.9}];}export async function posterFonts(){return []};export async function repairPoster(src){const q=globalThis.__posterQA;q.repairInputs??=[];q.repairInputs.push(src);await q.repairHook?.();return {src:'repaired-'+q.repairInputs.length,method:'telea'}};`,
 utils:`export const uid=()=>String(++globalThis.__posterQA.seq);`,
 ming:`export function posterTemplate(){return {workflow:{}}}export async function decomposePoster(job,host,signal,cb){const q=globalThis.__posterQA;await q.beforePrompt?.();cb.prompt('owned');const layers=[];for(let i=0;i<4;i++){if(q.failAt===i)throw Error('模拟第四层下载失败');await cb.image({nodeId:'22',batchIndex:i,promptId:'owned',src:'layer'+i});layers.push({id:'l'+i,src:'layer'+i,role:i===3?'background':'subject',zIndex:3-i,visible:true,box:[0,0,1,1]});}return layers;}`, 
 textLayout:`export function fontRenderer(){return {}}export async function inspectPosterLayer(){return {width:1024,height:1024}}export async function loadPosterImage(){return globalThis.__posterQA.sourceSize??{width:2048,height:2048}};`,
 export:`export async function renderPosterComposite(){return {toDataURL:()=> 'preview'}}export async function buildPosterPsd(){return new Uint8Array()};`,
};
const result=await build({entryPoints:['src/core/poster/pipeline.ts'],bundle:true,platform:'node',format:'cjs',write:false,packages:'external',plugins:[{name:'fake-host',setup(b){b.onResolve({filter:/.*/},a=>{const key=a.path.split('/').at(-1);if(key in mocks)return {path:key,namespace:'mock'};});b.onLoad({filter:/.*/,namespace:'mock'},a=>({contents:mocks[a.path],loader:'js'}));}}]});
const cache=resolve(process.env.MOMO_QA_CACHE??'work/build-cache/p16-m/poster-pipeline');await mkdir(cache,{recursive:true});const file=resolve(cache,'test.cjs');await writeFile(file,result.outputFiles[0].contents);const api=require(file);
let job=await api.newPoster('source','original');
q.hook=()=>{board.boards.a={nodes:board.nodes};board.nodes=[{id:'other',data:{}}];board.activeId='b';};
job=await api.runPosterStage(job,'analyzing',()=>{});assert.equal(board.nodes[0].data.posterDraft,undefined);assert.equal(board.boards.a.nodes[0].data.posterDraft.texts[0].rawText,'秋日');
board.activeId='a';board.nodes=board.boards.a.nodes;board.boards={};q.hook=undefined;
const before=structuredClone(job);job=api.editPoster(job,{texts:job.texts.map(t=>({...t,confirmedText:'修改后',fontSizePx:77}))});job=api.editPoster(job,before);assert.equal(job.texts[0].confirmedText,'秋日','撤销必须恢复原文，而不是再次应用当前文字');assert.equal(job.texts[0].fontSizePx,before.texts[0].fontSizePx);
job=api.editPoster(job,{splitEngine:'ming',texts:job.texts.map(t=>({...t,confirmed:true})),plan:[{id:'copy',name:'文字',description:'文字',role:'text',text:'秋日',box:[0,0,1,1]},{id:'front',name:'主体',description:'主体',role:'subject',box:[0,0,1,1]},{id:'bg',name:'背景',description:'背景',role:'background',box:[0,0,1,1]}]});
q.failAt=3;await assert.rejects(api.runPosterStage(job,'decomposing',()=>{}),/第四层/);job=api.latestPoster(job);assert.equal(job.partialOutputs.length,3);assert.equal(q.assets.length,3);assert.ok(q.assets.every(a=>a.boardId==='a'));assert.equal(job.stage,'failed');
q.beforePrompt=()=>api.editPoster(api.latestPoster(job),{texts:job.texts.map(t=>({...t,confirmedText:'最新稿'}))});await assert.rejects(api.runPosterStage(job,'decomposing',()=>{}),/输入已修改/);assert.equal(api.latestPoster(job).texts[0].confirmedText,'最新稿','迟到 prompt 回调不能回退草稿');q.beforePrompt=undefined;job=api.latestPoster(job);
q.hook=()=>{api.editPoster(api.latestPoster(job),{texts:[]})};await assert.rejects(api.runPosterStage(job,'analyzing',()=>{}),/输入已修改/);assert.equal(api.latestPoster(job).texts.length,0,'过期结果不能覆盖新输入');q.hook=undefined;
job=api.editPoster(api.latestPoster(job),{separationReviewRequired:false,texts:[],layers:[{id:'base',src:'base',role:'background',zIndex:0,box:[0,0,1,1],visible:true}],stage:'repairing'});
job=await api.runPosterStage(job,'typesetting',()=>{});api.adoptPoster(job);assert.equal(board.history,1);assert.equal(board.applied[0].data.posterJob.outputSize.width,2048);
const textTemplate={...before.texts[0],confirmed:true,mode:'editable'};
job=api.editPoster(job,{texts:[textTemplate],layers:[...job.layers,{id:'pixels',name:'像素文字',src:'oldtext',role:'text',zIndex:1,box:[0,0,1,1],visible:true}],originalTextCleared:true});
job=await api.runPosterStage(job,'typesetting',()=>{});assert.equal(job.layers.find(l=>l.id==='pixels').visible,false);
q.residual=[{text:'残字',polygon:[[0,0],[100,0],[100,40],[0,40]],confidence:.95}];
job=api.editPoster(job,{residualCheckFingerprint:undefined});await assert.rejects(api.runPosterStage(job,'typesetting',()=>{}),/底图仍识别到/);
assert.throws(()=>api.assertPosterExportReady(api.latestPoster(job)),/预览/);
job=api.editPoster(api.latestPoster(job),{issues:[],residualCheckFingerprint:undefined});q.residual=[];
job=await api.runPosterStage(job,'typesetting',()=>{});api.assertPosterExportReady(job);
const failedReview=api.editPoster(job,{issues:[{code:'residual:test',severity:'error',resolved:false,message:'复检仍有残字'}]});
assert.throws(()=>api.adoptPoster(failedReview),/未处理/,'复检失败不能从采用入口绕过导出拦截');
job=api.editPoster(failedReview,{issues:[]});
job=api.editPoster(job,{texts:job.texts.map(t=>({...t,mode:'raster-preserved'}))});job=await api.runPosterStage(job,'typesetting',()=>{});assert.equal(job.layers.find(l=>l.id==='pixels').visible,true,'切回位图必须恢复自动隐藏的原文字层');
job=api.editPoster(job,{texts:[textTemplate,{...textTemplate,id:'art',mode:'raster-preserved',sourceBox:[0,100,100,40],sourcePolygon:[[0,100],[100,100],[100,140],[0,140]]}]});await assert.rejects(api.runPosterStage(job,'typesetting',()=>{}),/混合艺术字/);job=api.latestPoster(job);
board.activeId='b';assert.throws(()=>api.adoptPoster(job));board.activeId='a';
q.hook=()=>api.stopPoster(job.id);await assert.rejects(api.runPosterStage(job,'analyzing',()=>{}));assert.equal(api.latestPoster(job).stage,'cancelled');
q.hook=undefined;q.sourceSize={width:2160,height:3840};const highRes=await api.newPoster('source','original');assert.deepEqual(highRes.outputSize,q.sourceSize,'4K 原图不得自动降为 2K');
// 真实管线必须先做逐层 OCR；失败禁止采用，修正图层后才重新验收并允许导出。
q.sourceSize={width:2048,height:2048};job=await api.newPoster('source','original');
const {isolationFingerprint}=await import('../src/core/poster/isolation.ts');
const reviewed=(id,role,src,productId)=>{const l={id,name:id,role,src,productId,box:[0,0,1,1],visible:true,zIndex:role==='background'?0:1};return {...l,isolationReviewed:isolationFingerprint(l)};};
job=api.editPoster(job,{texts:[textTemplate],originalTextCleared:true,layers:[reviewed('产品','subject','dirty-subject'),reviewed('背景','background','clean-bg')]});
q.layerOcr={'dirty-subject':[{text:'秋日',polygon:[[0,0],[100,0],[100,40],[0,40]],confidence:.99}]};
await assert.rejects(api.runPosterStage(job,'typesetting',()=>{}),/夹带海报文字/);
job=api.latestPoster(job);assert.ok(job.issues.some(i=>i.code.startsWith('isolation-text:')));assert.equal(job.separationTextFingerprint,undefined);assert.throws(()=>api.adoptPoster(job),/预览/);
job=api.editPoster(job,{layers:[reviewed('产品','subject','clean-subject'),reviewed('背景','background','clean-bg')]});
job=await api.runPosterStage(job,'typesetting',()=>{});assert.ok(job.separationTextFingerprint);api.assertPosterExportReady(job);
job=api.editPoster(job,{layers:job.layers.map(l=>l.id==='产品'?reviewed('产品','subject','changed-subject'):l)});
assert.throws(()=>api.assertPosterExportReady(job),/重新检查文字串层/,'换图后即使人工勾选，也不能复用旧 OCR 验收');
job=api.editPoster(job,{layers:[reviewed('产品','subject','clean-subject'),reviewed('背景','background','clean-bg'),reviewed('阴影','decoration','shadow','产品')]});
job=await api.runPosterStage(job,'typesetting',()=>{});const gid=api.adoptPoster(job);
assert.equal(board.applied.find(n=>n.data.posterLayerId==='产品').data.posterProductId,'产品');
assert.equal(board.applied.find(n=>n.data.posterLayerId==='阴影').data.posterProductId,'产品');
assert.equal(board.applied.find(n=>n.data.posterLayerId==='背景').data.posterProductId,undefined);
const {verifyAdoptedPoster}=await import('../src/core/poster/adopted.ts');
verifyAdoptedPoster(job,gid,board.applied);
const altered=structuredClone(board.applied);altered.find(n=>n.data.posterLayerId==='阴影').data.posterProductId=undefined;
assert.throws(()=>verifyAdoptedPoster(job,gid,altered),/重新采用/);

job=await api.newPoster('source','original');
job=api.editPoster(job,{layers:[reviewed('产品','subject','split-product')],layerRepairConfigs:{'产品':{method:'telea',prompt:'',quality:'auto',resolution:'original'}}});
job=await api.repairLayer(job,'产品','mask',()=>{});
assert.equal(job.layers[0].src,'split-product');
job=await api.repairLayer(job,'产品','mask',()=>{});
assert.deepEqual(q.repairInputs,['split-product','repaired-1'],'正式执行第二轮必须传第一轮候选');
assert.equal(job.repairVersions['产品'].length,3);
q.repairHook=()=>api.editPoster(api.latestPoster(job),{layers:[reviewed('产品','subject','changed')]});
await assert.rejects(api.repairLayer(job,'产品','mask',()=>{}),/图层已修改/);
assert.equal(api.latestPoster(job).layers[0].src,'changed');
assert.equal(api.latestPoster(job).repairCandidates['产品'].src,'repaired-2','迟到结果不能覆盖旧候选');
q.repairHook=undefined;
// 真正运行管线负责选基底和当前逐层配置；模型接口为隔离替身，另由像素测试验证真实 modelRepair。
q.imageModels=[{id:'first',model:'first-model',protocol:'openai'},{id:'second',model:'second-model',protocol:'openai'}];
job=await api.newPoster('source','original');
const modelConfig={method:'model',operation:'replace',modelId:'first::first-model',resolution:'original',quality:'auto',prompt:'第一轮补齐瓶身'};
job=api.editPoster(job,{layers:[reviewed('产品','subject','split-product')],layerRepairConfigs:{'产品':modelConfig}});
job=await api.repairLayer(job,'产品','mask',()=>{},'model');
const firstModelCandidate=job.repairCandidates['产品'].src;
job=api.editPoster(job,{layerRepairConfigs:{'产品':{...job.layerRepairConfigs['产品'],modelId:'second::second-model',prompt:'第二轮改成白色陶罐'}}});
job=await api.repairLayer(job,'产品','mask',()=>{},'model');
assert.equal(q.modelRequests[1].req.refImages[0],firstModelCandidate,'换模型的第二轮必须读取第一轮候选，而不是原层');
assert.equal(q.modelRequests[1].card.model,'second-model');assert.equal(q.modelRequests[1].req.prompt,'第二轮改成白色陶罐','必须传当前编辑要求，不能复用第一轮提示词');
assert.equal(job.repairCandidates['产品'].inputSrc,firstModelCandidate);assert.equal(job.repairCandidates['产品'].config.prompt,'第二轮改成白色陶罐');
assert.equal(job.layers[0].src,'split-product','连续生成仍不得覆盖已采用层');
const pending=job.repairCandidates['产品'].src;
q.imageModels=q.imageModels.slice(0,1);
await assert.rejects(api.repairLayer(job,'产品','mask',()=>{},'model'),/不可用/,'失效的显式修补模型不得换默认模型计费');
assert.equal(q.modelRequests.length,2,'配置已失效时不能提交生成请求');
assert.equal(api.latestPoster(job).repairCandidates['产品'].src,pending);
job=api.editPoster(job,{layerRepairConfigs:{'产品':{...job.layerRepairConfigs['产品'],modelId:'first::first-model'}}});
q.generateHook=()=>{throw Error('模拟模型失败');};
await assert.rejects(api.repairLayer(job,'产品','mask',()=>{},'model'),/模拟模型失败/);
assert.equal(api.latestPoster(job).repairCandidates['产品'].src,pending,'失败必须保留可继续编辑的上一候选');
assert.equal(api.latestPoster(job).layers[0].src,'split-product');
q.generateHook=()=>api.stopPoster(job.id);
await assert.rejects(api.repairLayer(job,'产品','mask',()=>{},'model'));
assert.equal(api.latestPoster(job).repairCandidates['产品'].src,pending,'取消不能用迟到结果覆盖上一候选');
assert.equal(api.posterBusy(job.id),false,'失败或取消后要能继续重试');
q.generateHook=undefined;
delete globalThis.__posterQA;
console.log('通过：切画布归属、部分下载保留、陈旧结果拦截、原子采用、取消与持久恢复');
