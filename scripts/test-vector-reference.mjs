/** 真实draft/media/store/runControl/runner；仅隔离桌面IPC、磁盘和图片解码边界，不运行模型或GUI。 */
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createRequire} from 'node:module';
import {createHash} from 'node:crypto';
const root=path.resolve(fileURLToPath(new URL('..',import.meta.url)));
const main=process.env.VECTOR_REFERENCE_PROJECT??'G:/Project/momo智能画布';
const req=createRequire(path.join(main,'package.json')),{build}=createRequire(req.resolve('vite/package.json'))('esbuild');
const runtime=createRequire('C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/placeholder.js');
const sharp=runtime('sharp'),hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const a=new Uint8Array(await sharp({create:{width:20,height:15,channels:4,background:{r:90,g:30,b:60,alpha:.4}}}).png().toBuffer());
const b=new Uint8Array(await sharp({create:{width:20,height:15,channels:4,background:{r:20,g:160,b:60,alpha:.7}}}).png().toBuffer());
const doubled=new Uint8Array(await sharp(a).resize(40,30).png().toBuffer());
const jpeg=new Uint8Array(await sharp(a).resize(40,30).jpeg().toBuffer());
const allowed=['src/core/types.ts','src/core/vectorRebuild/draft.ts','src/core/vectorRebuild/runner.ts','src/core/vectorRebuild/media.ts','src/core/vectorRebuild/reference.ts','src/core/vectorRebuild.ts','src/modules/canvas/VectorRebuildPanel.tsx'];
const normalize=p=>path.resolve(p).replaceAll('\\','/');
const overrides=new Map(allowed.map(p=>[normalize(path.join(main,p)),path.join(root,p)]));
const assetSource=await fs.readFile(path.join(main,'src/core/services/assetFiles.ts'),'utf8');
const localAsset=assetSource.slice(assetSource.indexOf('export function localAssetPath('),assetSource.indexOf('export type StoredFile'));
const settingsBoundary=`const settings={theme:'light',modelPickerMode:'flat',models:{providers:[],defaults:{}},network:{directAll:false}};export const useSettings=Object.assign(fn=>fn({settings}),{getState:()=>({settings})});export const providersOfRole=()=>[];export const modelKey=(p,m)=>p+'::'+m;export const splitModelKey=k=>{const value=k??'',index=value.indexOf('::');return index<0?{pid:value||undefined}:{pid:value.slice(0,index),model:value.slice(index+2)};};export const resolveModelCard=()=>{throw Error('禁止模型')};`;
const boundary={
 'stores/boardStore':'export const useBoard={getState:()=>globalThis.__q.board.getState(),subscribe:fn=>globalThis.__q.board.subscribe(fn)};',
 'stores/uiStore':'export const pushError=(...args)=>globalThis.__q.errors.push(args);',
 'stores/settingsStore':settingsBoundary,
 'nodeImages':'export const nodeMainImage=node=>node?.data.src;',
 'utils':'export const isTauri=true;export const uid=n=>String(++globalThis.__q.ids).padStart(n,"0");export const errMsg=e=>e instanceof Error?e.message:String(e);',
 'imageInfo':'export async function imageDims(src){const bytes=new Uint8Array(await (await fetch(src)).arrayBuffer());return globalThis.__q.dimensions(bytes);}',
 'services/posterLocal':'export const recognizePoster=async()=>{throw Error("禁止OCR/模型调用")};export const posterFonts=async()=>[];',
 'localModelRegistry':'export const modelFilePath=async id=>"G:/models/"+id+".onnx";export const bundledModelPath=async()=>null;export const resolveLocalModel=async()=>{throw Error("禁止下载")};',
 'services/assetFiles':localAsset+'\nexport const assetsDir=async()=>"G:/assets";export const assetUrl=p=>p;export async function fetchBytes(src){const q=globalThis.__q;const bytes=q.files[src];if(!bytes)throw Error("missing "+src);await q.fetchGates[src]?.promise;return{bytes:new Uint8Array(bytes),mime:"image/png"};}export async function deleteAssetFile(p){globalThis.__q.deleted.push(p);delete globalThis.__q.files[p];}export async function storeAssetFile(bytes){const q=globalThis.__q,path="G:/assets/new-preview-"+(++q.stores)+".png";q.files[path]=new Uint8Array(bytes);await q.storeGate?.promise;q.afterStore?.();return{path,size:bytes.length,width:20,height:15};}',
 '@tauri-apps/plugin-fs':'export const exists=async p=>globalThis.__q.models.has(p)||!!globalThis.__q.files[p];',
 '@tauri-apps/api/path':'export const join=async(...parts)=>parts.join("/");',
 '@tauri-apps/api/core':`export class Channel{};export class Resource{};export async function invoke(cmd,args){
 const q=globalThis.__q;q.invokes.push({cmd,args});if(cmd==='enhance_cancel'||cmd==='vector_rebuild_cancel')return;
 if(cmd==='vector_rebuild_image'){
  q.fitStarted=true;await q.fitGate?.promise;for(const event of q.fitEvents??[])args.onEvent.onmessage?.(event);q.fitFirstEventSent=true;await q.fitResultGate?.promise;if(q.fitError)throw Error(q.fitError);
  const p=args.preparedReference;let receipt=p?{schemaVersion:1,sourceHash:p.sourceHash,referenceHash:p.referenceHash,sourceWidth:p.sourceWidth,sourceHeight:p.sourceHeight,referenceWidth:p.referenceWidth,referenceHeight:p.referenceHeight,paletteColors:p.paletteColors,referenceToSource:[.5,0,0,0,.5,0,0,0,1]}:undefined;
  if(q.receiptMode==='missing')receipt=undefined;if(receipt&&q.receiptMode==='wrong')receipt.referenceHash='0'.repeat(64);if(receipt&&q.receiptMode==='map')receipt.referenceToSource[0]=1;
  return{engine:args.config.engine,engineVersion:'isolated-native-contract',svg:'<svg xmlns="http://www.w3.org/2000/svg" width="20" height="15" viewBox="0 0 20 15"><path d="M0 0H20V15H0Z" fill="#5a1e3c"/></svg>',previewPngBase64:q.previewB64,width:20,height:15,elapsedMs:1,objects:[],objectsTruncated:false,quality:{status:'NEEDS_REVIEW',profile:'isolated-contract',issues:[]},log:[],...(receipt?{preparedReference:receipt}:{})};
 }
 if(cmd!=='enhance_upscale')throw Error('禁止其它IPC '+cmd);q.submitted=true;await q.nativeGate?.promise;q.files[args.outPath]=q.output;for(const event of q.events)args.onEvent.onmessage?.(event);q.firstEventSent=true;await q.resultGate?.promise;if(q.nativeError)throw Error(q.nativeError);return{outPath:args.outPath,width:40,height:30,...q.resultOverride};
 }`,
};
const protocolEntry="export * from './src/core/vectorRebuild/runner';export * from './src/core/vectorRebuild/draft';export * from './src/core/vectorRebuild/store';export * from './src/core/vectorRebuild/media';export {vectorReferenceConfig,assertPreparedReferenceReceipt} from './src/core/vectorRebuild/reference';export {createStore} from 'zustand/vanilla';export {acquireSlot,setMaxConcurrent} from './src/core/runControl';";
const protocolPlugin={name:'候选覆盖与宿主边界',setup(builder){
 builder.onResolve({filter:/.*/},args=>{
  if(boundary[args.path])return{path:args.path,namespace:'boundary'};
  if(!args.path.startsWith('.'))return;
  const resolved=normalize(path.resolve(args.resolveDir||main,args.path));
  const key=Object.keys(boundary).find(key=>resolved===normalize(path.join(main,'src/core',key)));
  if(key)return{path:key,namespace:'boundary'};
  for(const suffix of ['.ts','.tsx',''])if(overrides.has(resolved+suffix))return{path:resolved+suffix};
 });
 builder.onLoad({filter:/.*/,namespace:'boundary'},args=>({contents:boundary[args.path],loader:'ts'}));
 builder.onLoad({filter:/\.[cm]?[jt]sx?$/},async args=>{const overlay=overrides.get(normalize(args.path));return overlay?{contents:await fs.readFile(overlay,'utf8'),loader:overlay.endsWith('.tsx')?'tsx':'ts'}:undefined;});
}};
const bundle=await build({stdin:{contents:protocolEntry,resolveDir:main},bundle:true,platform:'node',format:'esm',write:false,plugins:[protocolPlugin]});
const api=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].text).toString('base64'));
const defer=()=>{let resolve;const promise=new Promise(r=>resolve=r);return{promise,resolve};};
const tick=()=>new Promise(r=>setTimeout(r,0));
const reference=()=>({schemaVersion:1,id:'ref-old',src:'G:/assets/old.png',hash:hash(doubled),width:40,height:30,source:{hash:hash(a),width:20,height:15,revision:0},requestedScale:2,coordinateConvention:'pixel-corner',sourceToReference:[2,0,0,0,2,0,0,0,1],referenceToSource:[.5,0,0,0,.5,0,0,0,1],alpha:'resampled',models:{upscale:'nomosuni-span-multijpg-fp32',dejpeg:'dejpg-realplksr-1x',verification:'path-present-only'},config:{scale:4,tileSize:256,tileOverlap:32,targetLongEdge:40,detailWeight:0,dejpeg:'on',bitDepth:8,faceRestore:'identity',outputFormat:'png',outputDpi:72,emitAssets:false},dejpeg:{requested:true,observedSuccess:false}});
const candidate=()=>({id:'old-candidate',engine:'inkvec-constrained',engineVersion:'previous',svg:'<svg xmlns="http://www.w3.org/2000/svg" width="20" height="15" viewBox="0 0 20 15"><path d="M0 0 C3 0 7 15 20 15 L0 15 Z" fill="#5a1e3c"/></svg>',preview:'G:/assets/preview.png',previewHash:hash(a),width:20,height:15,elapsedMs:1,objects:[],objectsTruncated:false,quality:{status:'unchecked',profile:'old',issues:[]}});
function reset(){
 const draft=api.createVectorRebuildDraft({nodeId:'n',boardId:'board',probe:{src:'G:/source.png',hash:hash(a),width:20,height:15,revision:0}});draft.candidates=[candidate()];draft.reference=reference();
 const q=globalThis.__q={ids:0,stores:0,draft,files:{'G:/source.png':a,'G:/other.png':b,'G:/assets/old.png':doubled,'G:/assets/preview.png':a},fetchGates:{},models:new Set(['nomosuni-span-multijpg-fp32','dejpg-realplksr-1x'].map(id=>'G:/models/'+id+'.onnx')),deleted:[],errors:[],invokes:[],output:doubled,previewB64:Buffer.from(a).toString('base64'),events:[{kind:'log',data:{msg:'去压缩完成（JPEG 块效应已抑制）'}}],dimensions:async bytes=>{const m=await sharp(bytes).metadata();return{w:m.width,h:m.height};}};
 q.board=api.createStore((set)=>({activeId:'board',boards:{board:{}},nodes:[{id:'n',data:{src:'G:/source.png',rev:0,vectorRebuild:structuredClone(draft)}}],edges:[],updateData(id,patch){set(s=>({nodes:s.nodes.map(n=>n.id===id?{...n,data:{...n.data,...patch}}:n)}));}}));return q;
}
const rows=[];
async function test(name,fn){const q=reset();try{await fn(q);rows.push({name,passed:true});console.log('PASS',name);}catch(error){rows.push({name,passed:false,error:String(error)});console.error('FAIL',name,String(error));}}
await test('真实draft往返保留独立参考、原source和旧候选，参考输入不共享',q=>{const d=api.asVectorRebuildDraft(q.draft);assert.deepEqual(d.reference,reference());assert.deepEqual(d.source,q.draft.source);assert.equal(d.candidates[0].id,'old-candidate');d.reference.source.hash='b'.repeat(64);assert.equal(q.draft.reference.source.hash,hash(a));});
await test('参考损坏或来源不符拒绝整份draft，不静默丢字段',q=>{for(const mutate of [r=>r.hash='bad',r=>r.source.hash=hash(b),r=>r.source.revision=1,r=>r.sourceToReference[0]=3,r=>r.width=41,r=>r.dejpeg.observedSuccess=true]){const d=structuredClone(q.draft);mutate(d.reference);assert.equal(api.asVectorRebuildDraft(d),undefined);}});
await test('真实media将当前和历史参考按hash保全且不改输入',async q=>{const shape={nodes:[{data:{vectorRebuild:q.draft,vectorRebuildHistory:[structuredClone(q.draft)]}}]};const before=structuredClone(shape),packed=await api.inlineVectorMedia(shape);assert.ok(packed.nodes[0].data.vectorRebuild.reference.src.startsWith('data:image/png;base64,'));assert.ok(packed.nodes[0].data.vectorRebuildHistory[0].reference.src.startsWith('data:image/png;base64,'));assert.deepEqual(shape,before);q.files['G:/assets/old.png']=b;await assert.rejects(api.inlineVectorMedia(shape),/哈希|内容/);});
if(typeof api.prepareVectorReference!=='function'){rows.push({name:'参考任务入口',passed:false,classification:'missing-feature'});console.error('missing-feature: prepareVectorReference尚不存在；不宣称取消/迟到运行RED');}
else{
 await test('schema1固定256Tile和32 overlap，不依赖自动估算',()=>{const config=api.vectorReferenceConfig({hash:hash(a),width:20,height:15});assert.equal(config.tileSize,256);assert.equal(config.tileOverlap,32);});
 await test('固定在位模型请求2x且独立挂接，原图/候选/旧参考不删',async q=>{const old=structuredClone(q.draft),d=await api.prepareVectorReference(q.draft,()=>{});assert.equal(d.execution,'done');assert.notEqual(d.reference.id,old.reference.id);assert.deepEqual(d.source,old.source);assert.deepEqual(d.candidates.map(x=>x.id),['old-candidate']);assert.deepEqual(q.files['G:/source.png'],a);assert.ok(q.files[old.reference.src]);assert.deepEqual(q.deleted,[]);assert.equal(d.reference.hash,hash(doubled));assert.equal(d.reference.width,40);assert.equal(d.reference.height,30);assert.deepEqual(d.reference.sourceToReference,[2,0,0,0,2,0,0,0,1]);assert.deepEqual(d.reference.referenceToSource,[.5,0,0,0,.5,0,0,0,1]);assert.equal(d.reference.alpha,'resampled');assert.equal(d.reference.dejpeg.observedSuccess,true);const call=q.invokes.find(i=>i.cmd==='enhance_upscale');assert.deepEqual(call.args.inputBytes,a);assert.equal(call.args.config.emitAssets,false);assert.equal(call.args.config.targetLongEdge,40);assert.equal(call.args.config.detailWeight,0);assert.equal(call.args.config.outputFormat,'png');assert.equal(call.args.config.faceRestore,'identity');assert.equal(q.invokes.some(i=>i.cmd==='vector_rebuild_image'),false);});
 await test('无成功事件或明确跳过去压缩均记录未确认',async q=>{q.events=[{kind:'log',data:{msg:'去压缩失败，已跳过：synthetic'}}];const d=await api.prepareVectorReference(q.draft,()=>{});assert.equal(d.reference.dejpeg.requested,true);assert.equal(d.reference.dejpeg.observedSuccess,false);q.draft=d;q.events=[];const next=await api.prepareVectorReference(d,()=>{});assert.equal(next.reference.dejpeg.observedSuccess,false);});
 await test('缺在位模型明确失败且不调用下载/推理，保留旧ref',async q=>{q.models.clear();const d=await api.prepareVectorReference(q.draft,()=>{});assert.equal(d.execution,'failed');assert.match(d.error,/模型|在位/);assert.deepEqual(d.reference,q.draft.reference);assert.equal(q.invokes.some(i=>i.cmd==='enhance_upscale'),false);assert.deepEqual(q.deleted,[]);});
 await test('1536边界允许、1537明确拒绝，原图仍可直接重建',async q=>{assert.doesNotThrow(()=>api.vectorReferenceConfig({hash:hash(a),width:1536,height:10}));assert.throws(()=>api.vectorReferenceConfig({hash:hash(a),width:1537,height:10}),/1536.*原图仍可直接重建/);q.draft.source.width=1537;await assert.rejects(api.prepareVectorReference(q.draft,()=>{}),/1536/);assert.equal(q.invokes.length,0);});
 await test('取消后原生迟到只回收本attempt输出，旧ref仍在',async q=>{q.nativeGate=defer();const p=api.prepareVectorReference(q.draft,()=>{});while(!q.submitted)await tick();api.cancelVectorRebuild(q.draft);q.nativeGate.resolve();const d=await p;assert.notEqual(d.execution,'done');assert.deepEqual(d.reference,q.draft.reference);assert.equal(q.invokes.some(i=>i.cmd==='enhance_cancel'),true);assert.deepEqual(q.deleted,[q.invokes.find(i=>i.cmd==='enhance_upscale').args.outPath]);assert.ok(q.files['G:/assets/old.png']);});
 await test('submit后首事件前取消，首事件补一次本task取消，晚结果不挂接',async q=>{q.nativeGate=defer();q.resultGate=defer();q.events=[{kind:'stage',data:{stage:'首次注册后事件'}},{kind:'log',data:{msg:'后续事件'}}];const p=api.prepareVectorReference(q.draft,()=>{});while(!q.submitted)await tick();api.cancelVectorRebuild(q.draft);const before=q.invokes.filter(i=>i.cmd==='enhance_cancel').length;q.nativeGate.resolve();while(!q.firstEventSent)await tick();const after=q.invokes.filter(i=>i.cmd==='enhance_cancel').length;q.resultGate.resolve();const d=await p;assert.equal(before,1);assert.equal(after,2);assert.notEqual(d.execution,'done');assert.equal(d.reference.id,'ref-old');assert.ok(q.files['G:/assets/old.png']);assert.equal(q.deleted.length,1);});
 await test('换图后的迟到结果不得挂接，原参考和新主图保留',async q=>{q.nativeGate=defer();const p=api.prepareVectorReference(q.draft,()=>{}).catch(()=>null);while(!q.submitted)await tick();q.board.getState().updateData('n',{src:'G:/other.png',rev:1});q.nativeGate.resolve();await p;const node=q.board.getState().nodes[0];assert.equal(node.data.src,'G:/other.png');assert.equal(node.data.vectorRebuild.reference.id,'ref-old');assert.equal(q.deleted.length,1);});
 await test('CAS冲突不覆盖新草稿并回收迟到文件',async q=>{q.nativeGate=defer();const p=api.prepareVectorReference(q.draft,()=>{}).catch(()=>null);while(!q.submitted)await tick();q.board.getState().updateData('n',{vectorRebuild:{...q.board.getState().nodes[0].data.vectorRebuild,operationRevision:88,error:'other-owner'}});q.nativeGate.resolve();await p;assert.equal(q.board.getState().nodes[0].data.vectorRebuild.operationRevision,88);assert.equal(q.board.getState().nodes[0].data.vectorRebuild.error,'other-owner');assert.equal(q.deleted.length,1);});
 await test('已应用承载图不变但原文件内容被外部换掉时拒绝参考',async q=>{q.draft.host={src:'G:/other.png',hash:hash(b),width:20,height:15,revision:0};q.board.getState().updateData('n',{src:'G:/other.png',vectorRebuild:structuredClone(q.draft)});q.nativeGate=defer();const p=api.prepareVectorReference(q.draft,()=>{});while(!q.submitted)await tick();q.files['G:/source.png']=b;q.nativeGate.resolve();const d=await p;assert.equal(d.execution,'failed');assert.equal(d.reference.id,'ref-old');assert.equal(q.deleted.length,1);});
 await test('旧attempt晚finally不清新epoch注册，两个新文件各自回收',async q=>{const first=defer(),second=defer();q.nativeGate=first;const one=api.prepareVectorReference(q.draft,()=>{}).catch(()=>null);while(!q.submitted)await tick();const current=api.readVectorDraft(q.board.getState().nodes[0]);q.nativeGate=second;q.submitted=false;const two=api.prepareVectorReference(current,()=>{}).catch(()=>null);while(!q.submitted)await tick();first.resolve();await one;assert.equal(api.isVectorRebuildRunning(current.id),true);api.cancelVectorRebuild(current);second.resolve();await two;assert.equal(q.deleted.length,2);assert.equal(new Set(q.deleted).size,2);assert.ok(q.files['G:/assets/old.png']);assert.equal(api.isVectorRebuildRunning(current.id),false);});
 await test('错误的返回路径只拒绝，不删除其指向的既有参考',async q=>{q.resultOverride={outPath:'G:/assets/old.png'};const d=await api.prepareVectorReference(q.draft,()=>{});assert.equal(d.execution,'failed');assert.ok(q.files['G:/assets/old.png']);assert.equal(q.deleted.includes('G:/assets/old.png'),false);assert.equal(q.deleted.length,1);});
 await test('原生失败回收新文件且保留旧ref/source/候选',async q=>{q.nativeError='synthetic backend failure';const d=await api.prepareVectorReference(q.draft,()=>{});assert.equal(d.execution,'failed');assert.deepEqual(d.reference,q.draft.reference);assert.equal(d.candidates[0].id,'old-candidate');assert.equal(q.deleted.length,1);assert.ok(q.files['G:/assets/old.png']);});
 await test('实际PNG尺寸或容器不符不能挂接，不能只信结果元数据',async q=>{q.output=a;const d=await api.prepareVectorReference(q.draft,()=>{});assert.equal(d.execution,'failed');assert.equal(d.reference.id,'ref-old');assert.equal(q.deleted.length,1);});
 await test('实际JPEG即使尺寸元数据正确也不冒充PNG参考',async q=>{q.output=jpeg;const d=await api.prepareVectorReference(q.draft,()=>{});assert.equal(d.execution,'failed');assert.equal(d.reference.id,'ref-old');assert.equal(q.deleted.length,1);});
 await test('等待slot即可取消且任务终态保留旧ref',async q=>{api.setMaxConcurrent(1);const release=await api.acquireSlot();const ctrl=new AbortController(),p=api.prepareVectorReference(q.draft,()=>{},ctrl.signal);await tick();ctrl.abort();const d=await p;release();api.setMaxConcurrent(3);assert.notEqual(d.execution,'done');assert.equal(d.reference.id,'ref-old');assert.equal(q.invokes.some(i=>i.cmd==='enhance_upscale'),false);});
}
await test('串联偏好严格往返，缺省不添字段、其它引擎保留偏好',q=>{assert.equal(api.asVectorRebuildDraft(q.draft).referenceRebuild,undefined);q.draft.referenceRebuild={enabled:true,paletteColors:4};assert.deepEqual(api.asVectorRebuildDraft(q.draft).referenceRebuild,{enabled:true,paletteColors:4});for(const preference of [{enabled:1,paletteColors:4},{enabled:true,paletteColors:1},{enabled:true,paletteColors:17},{enabled:true,paletteColors:true}])assert.equal(api.asVectorRebuildDraft({...q.draft,referenceRebuild:preference}),undefined);});
await test('Quality候选冻结独立referenceInput，损坏新字段整份拒绝',q=>{const c={...candidate(),engine:'inkvec-quality',operation:'trace',referenceInput:{reference:reference(),paletteColors:4}};const d={...q.draft,candidates:[c]};assert.deepEqual(api.asVectorRebuildDraft(d).candidates[0].referenceInput,c.referenceInput);for(const mutate of [x=>x.paletteColors=1,x=>x.reference.source.hash=hash(b),x=>x.reference.hash='bad']){const bad=structuredClone(d);mutate(bad.candidates[0].referenceInput);assert.equal(api.asVectorRebuildDraft(bad),undefined);}assert.equal(api.asVectorRebuildDraft({...d,candidates:[{...c,engine:'inkvec-constrained'}]}),undefined);});
await test('media保全每个历史候选的冻结参考，不依赖最新draft.reference',async q=>{q.files['G:/assets/candidate-ref.png']=doubled;const frozen={...reference(),id:'frozen-ref',src:'G:/assets/candidate-ref.png'};q.draft.candidates=[{...candidate(),engine:'inkvec-quality',referenceInput:{reference:frozen,paletteColors:4}}];const shape={vectorRebuild:q.draft,vectorRebuildHistory:[structuredClone(q.draft)]};const packed=await api.inlineVectorMedia(shape);assert.ok(packed.vectorRebuild.candidates[0].referenceInput.reference.src.startsWith('data:image/png;base64,'));assert.ok(packed.vectorRebuildHistory[0].candidates[0].referenceInput.reference.src.startsWith('data:image/png;base64,'));q.files[frozen.src]=b;await assert.rejects(api.inlineVectorMedia(shape),/哈希|内容/);});
await test('真实receipt门逐字段拒绝缺失、错误hash/dims/色数/映射/额外字段',q=>{const input={reference:reference(),paletteColors:4},receipt={schemaVersion:1,sourceHash:hash(a),referenceHash:hash(doubled),sourceWidth:20,sourceHeight:15,referenceWidth:40,referenceHeight:30,paletteColors:4,referenceToSource:[.5,0,0,0,.5,0,0,0,1]};assert.doesNotThrow(()=>api.assertPreparedReferenceReceipt(receipt,input,q.draft.source));for(const value of [undefined,null,{...receipt,sourceHash:hash(b)},{...receipt,referenceWidth:41},{...receipt,paletteColors:true},{...receipt,referenceToSource:[1,0,0,0,1,0,0,0,1]},{...receipt,extra:true}])assert.throws(()=>api.assertPreparedReferenceReceipt(value,input,q.draft.source),/receipt/);});
await test('真实runner复用hash正确缓存仍送original，旧binary缺receipt明确失败',async q=>{q.draft.config.engine='inkvec-quality';q.draft.referenceRebuild={enabled:true,paletteColors:4};q.models.clear();q.receiptMode='missing';q.board.getState().updateData('n',{vectorRebuild:structuredClone(q.draft)});const d=await api.runVectorRebuild(q.draft,()=>{});assert.equal(d.execution,'failed');assert.match(d.error,/receipt/);assert.equal(q.invokes.filter(x=>x.cmd==='enhance_upscale').length,0);const call=q.invokes.find(x=>x.cmd==='vector_rebuild_image');assert.deepEqual(call.args.inputBytes,a);assert.deepEqual(call.args.preparedReference.pngBytes,Array.from(doubled));assert.equal(call.args.preparedReference.sourceHash,hash(a));assert.equal(call.args.preparedReference.paletteColors,4);assert.equal(q.stores,0);});
await test('缺缓存同一runner自动准备，旧binary失败仍保留已挂接参考',async q=>{delete q.draft.reference;q.draft.config.engine='inkvec-quality';q.draft.referenceRebuild={enabled:true,paletteColors:4};q.receiptMode='missing';q.board.getState().updateData('n',{vectorRebuild:structuredClone(q.draft)});const d=await api.runVectorRebuild(q.draft,()=>{});assert.equal(d.execution,'failed');assert.match(d.error,/receipt/);assert.equal(q.invokes.filter(x=>x.cmd==='enhance_upscale').length,1);assert.ok(d.reference);assert.ok(q.files[d.reference.src]);assert.deepEqual(q.deleted,[]);assert.equal(d.candidates.length,1);});
if(process.argv.includes('--pipeline-browser'))await runPipelineBrowserCases();
if(process.argv.includes('--pipeline-browser-build-only'))await runPipelineBrowserCases(true);
if(process.argv.includes('--ui'))await runUiCases();
if(process.argv.includes('--ui-build-only'))await runUiCases(true);
console.log(`${rows.filter(r=>r.passed).length}/${rows.length}项通过`);console.log(JSON.stringify({scope:'真实协议与任务代码；可选真实React本地HTTP组件回归，无模型/桌面GUI验收',rows},null,2));if(rows.some(r=>!r.passed))process.exitCode=1;

async function runPipelineBrowserCases(buildOnly=false){
 const built=await build({stdin:{contents:protocolEntry,resolveDir:main},bundle:true,platform:'browser',format:'iife',globalName:'pipelineApi',write:false,plugins:[protocolPlugin]});
 if(buildOnly){console.log(JSON.stringify({pipelineBrowserBundleBuilt:true,realSvgAudit:true,browserLaunched:false,httpServerStarted:false}));return;}
 const {default:http}=await import('node:http'),{chromium}=runtime('playwright');
 const server=http.createServer((_request,response)=>{response.setHeader('content-type','text/html');response.end('<!doctype html><meta charset="UTF-8"><title>高清参考串联实际生命周期回归</title>');});
 await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
 const origin='http://127.0.0.1:'+server.address().port,userDataDir=path.join(root,'tmp/pipeline-chrome-profile'),cacheDir=path.join(root,'tmp/pipeline-chrome-cache'),downloadsPath=path.join(root,'tmp/downloads');
 for(const p of [userDataDir,cacheDir,downloadsPath]){assert.match(normalize(p),/^G:\//i);await fs.mkdir(p,{recursive:true});}
 console.log(JSON.stringify({pipelineBrowser:'actual runner/store/runControl/SVG DOM audit; only IPC/disk boundaries isolated',origin,userDataDir,cacheDir,downloadsPath,temp:process.env.TEMP,executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true}));
 let browser,stop;
 try{
  browser=await chromium.launchPersistentContext(userDataDir,{executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true,downloadsPath,args:['--disk-cache-dir='+cacheDir]});
  const one=async(name,fn)=>{
   if(stop){rows.push({name,passed:false,classification:'environment-not-run',error:stop});return;}
   const page=await browser.newPage(),pageErrors=[];page.on('pageerror',error=>pageErrors.push(String(error).slice(0,2000)));
   try{
    await page.goto(origin);await page.addScriptTag({content:built.outputFiles[0].text});const seed=reset();
    await page.evaluate(({draft,files,output,previewB64,modelPaths})=>{
     const q=globalThis.__q={draft,files:Object.fromEntries(Object.entries(files).map(([p,v])=>[p,new Uint8Array(v)])),output:new Uint8Array(output),previewB64,models:new Set(modelPaths),ids:0,stores:0,invokes:[],deleted:[],errors:[],events:[{kind:'log',data:{msg:'去压缩完成（JPEG 块效应已抑制）'}}],fetchGates:{}};
     q.dimensions=async bytes=>{const bitmap=await createImageBitmap(new Blob([new Uint8Array(bytes)]));try{return{w:bitmap.width,h:bitmap.height};}finally{bitmap.close();}};
     q.defer=()=>{let resolve;const promise=new Promise(r=>resolve=r);return{promise,resolve};};q.tick=()=>new Promise(r=>setTimeout(r,0));
     q.board=pipelineApi.createStore(set=>({activeId:'board',boards:{board:{}},nodes:[{id:'n',data:{src:'G:/source.png',rev:0,vectorRebuild:structuredClone(draft)}}],edges:[],updateData(id,patch){set(s=>({nodes:s.nodes.map(n=>n.id===id?{...n,data:{...n.data,...patch}}:n)}));}}));
     q.configure=(cached=true,engine='inkvec-quality')=>{q.draft.config.engine=engine;q.draft.config.tolerance=2;q.draft.referenceRebuild={enabled:true,paletteColors:4};if(!cached)delete q.draft.reference;q.board.getState().updateData('n',{vectorRebuild:structuredClone(q.draft)});};
     q.start=()=>{q.finished=false;q.pending=pipelineApi.runVectorRebuild(q.draft,()=>{}).then(d=>q.outcome=d,error=>{q.error=String(error);throw error;}).finally(()=>q.finished=true);return q.pending;};
     q.until=async fn=>{for(let i=0;i<2000;i++){if(fn())return;if(q.finished)throw Error(q.outcome?.error??q.error??'runner prematurely ended');await q.tick();}throw Error('bounded pipeline wait failed');};
    },{draft:seed.draft,files:Object.fromEntries(Object.entries(seed.files).map(([p,v])=>[p,Array.from(v)])),output:Array.from(doubled),previewB64:Buffer.from(a).toString('base64'),modelPaths:[...seed.models]});
    await fn(page);assert.deepEqual(pageErrors,[]);rows.push({name,passed:true});console.log('PASS',name);
   }catch(error){const message=String(error);if(message.includes('ERR_NETWORK_ACCESS_DENIED'))stop=message;rows.push({name,passed:false,...(stop?{classification:'environment-failure'}:{}),error:message,pageErrors});console.error('FAIL',name,message);}
   finally{await page.close();}
  };
  await one('实际浏览器生命周期：缓存复用→真实SVG审计→冻结双输入候选',async page=>{const r=await page.evaluate(async()=>{const q=__q;q.configure();q.models.clear();const d=await q.start(),c=d.candidates.at(-1);return{execution:d.execution,count:d.candidates.length,input:c.referenceInput,phase:q.invokes.map(x=>x.cmd),receiptProof:c.quality.status,original:[...q.invokes.find(x=>x.cmd==='vector_rebuild_image').args.inputBytes],stores:q.stores};});assert.equal(r.execution,'done');assert.equal(r.count,2);assert.equal(r.input.reference.id,'ref-old');assert.equal(r.input.paletteColors,4);assert.equal(r.phase.includes('enhance_upscale'),false);assert.deepEqual(r.original,Array.from(a));assert.equal(r.stores,1);assert.equal(r.receiptProof,'NEEDS_REVIEW');});
  await one('实际浏览器生命周期：缺缓存单次自动准备再拟合，阶段ID不同',async page=>{const r=await page.evaluate(async()=>{const q=__q;q.configure(false);const d=await q.start();const calls=q.invokes.filter(x=>['enhance_upscale','vector_rebuild_image'].includes(x.cmd));return{execution:d.execution,phase:calls.map(x=>x.cmd),ids:calls.map(x=>x.args.taskId),ref:d.reference,kept:!!q.files[d.reference?.src],deleted:q.deleted,referenceInput:d.candidates.at(-1).referenceInput};});assert.equal(r.execution,'done');assert.deepEqual(r.phase,['enhance_upscale','vector_rebuild_image']);assert.notEqual(r.ids[0],r.ids[1]);assert.equal(r.kept,true);assert.deepEqual(r.deleted,[]);assert.equal(r.referenceInput.reference.id,r.ref.id);});
  await one('实际浏览器生命周期：缓存文件缺失自动重备，旧路径不误删',async page=>{const r=await page.evaluate(async()=>{const q=__q;q.configure();delete q.files[q.draft.reference.src];const d=await q.start();return{execution:d.execution,prepared:q.invokes.filter(x=>x.cmd==='enhance_upscale').length,deleted:q.deleted};});assert.equal(r.execution,'done');assert.equal(r.prepared,1);assert.deepEqual(r.deleted,[]);});
  for(const mode of ['missing','wrong','map'])await one('实际浏览器生命周期：拒绝'+mode+' receipt且不创建候选预览',async page=>{const r=await page.evaluate(async mode=>{const q=__q;q.configure();q.receiptMode=mode;const d=await q.start();return{execution:d.execution,error:d.error,count:d.candidates.length,stores:q.stores,ref:d.reference.id};},mode);assert.equal(r.execution,'failed');assert.match(r.error,/receipt/);assert.equal(r.count,1);assert.equal(r.stores,0);assert.equal(r.ref,'ref-old');});
  await one('实际浏览器生命周期：参考阶段早取消补注册取消且不进入拟合',async page=>{const r=await page.evaluate(async()=>{const q=__q;q.configure(false);q.nativeGate=q.defer();const p=q.start();await q.until(()=>q.submitted);pipelineApi.cancelVectorRebuild(q.draft);q.nativeGate.resolve();const d=await p;return{execution:d.execution,cancel:q.invokes.filter(x=>x.cmd==='enhance_cancel').length,fit:q.fitStarted??false,deleted:q.deleted.length,oldStill:!!q.files['G:/assets/old.png']};});assert.equal(r.execution,'canceled');assert.equal(r.cancel,2);assert.equal(r.fit,false);assert.equal(r.deleted,1);assert.equal(r.oldStill,true);});
  await one('实际浏览器生命周期：两阶段切换后取消命令仅指向拟合ID，已备ref保留',async page=>{const r=await page.evaluate(async()=>{const q=__q;q.configure(false);q.fitGate=q.defer();const p=q.start();await q.until(()=>q.fitStarted);pipelineApi.cancelVectorRebuild(q.draft);q.fitGate.resolve();const d=await p,fit=q.invokes.find(x=>x.cmd==='vector_rebuild_image');return{execution:d.execution,kept:!!q.files[d.reference?.src],fitId:fit.args.taskId,cancels:q.invokes.filter(x=>x.cmd.endsWith('_cancel')).map(x=>({cmd:x.cmd,id:x.args.taskId})),stores:q.stores};});assert.equal(r.execution,'canceled');assert.equal(r.kept,true);assert.ok(r.cancels.every(x=>x.cmd==='vector_rebuild_cancel'&&x.id===r.fitId));assert.equal(r.stores,0);});
  await one('实际浏览器生命周期：拟合阶段首事件前取消也补一次且无迟到候选',async page=>{const r=await page.evaluate(async()=>{const q=__q;q.configure();q.fitGate=q.defer();q.fitEvents=[{kind:'stage',data:{stage:'registered'}},{kind:'log',data:{msg:'later'}}];const p=q.start();await q.until(()=>q.fitStarted);pipelineApi.cancelVectorRebuild(q.draft);q.fitGate.resolve();const d=await p;return{execution:d.execution,cancel:q.invokes.filter(x=>x.cmd==='vector_rebuild_cancel').length,count:d.candidates.length};});assert.equal(r.execution,'canceled');assert.equal(r.cancel,2);assert.equal(r.count,1);});
  for(const target of ['source','reference'])await one('实际浏览器生命周期：拟合期间'+target+'同址变内容拒绝迟到',async page=>{const r=await page.evaluate(async target=>{const q=__q;q.configure();q.fitGate=q.defer();const p=q.start();await q.until(()=>q.fitStarted);q.files[target==='source'?q.draft.source.src:q.draft.reference.src]=new Uint8Array(q.files['G:/other.png']);q.fitGate.resolve();const d=await p;return{execution:d.execution,count:d.candidates.length,stores:q.stores};},target);assert.equal(r.execution,'failed');assert.equal(r.count,1);assert.equal(r.stores,0);});
  await one('实际浏览器生命周期：ref已挂接但preview后校验失败，仅回收新preview',async page=>{const r=await page.evaluate(async()=>{const q=__q;q.configure(false);q.afterStore=()=>{const ref=q.board.getState().nodes[0].data.vectorRebuild.reference;q.files[ref.src]=q.files['G:/other.png'];};const d=await q.start();return{execution:d.execution,ref:d.reference,kept:!!q.files[d.reference?.src],deleted:q.deleted,stores:q.stores,count:d.candidates.length};});assert.equal(r.execution,'failed');assert.equal(r.kept,true);assert.equal(r.stores,1);assert.equal(r.deleted.length,1);assert.match(r.deleted[0],/new-preview/);assert.equal(r.deleted.includes(r.ref.src),false);assert.equal(r.count,1);});
  await one('实际浏览器生命周期：拟合失败保留ref，下次开始不重跑清理',async page=>{const r=await page.evaluate(async()=>{const q=__q;q.configure(false);q.fitError='isolated fit failure';const failed=await q.start();q.fitError=undefined;q.draft=failed;const d=await q.start();return{first:failed.execution,execution:d.execution,prep:q.invokes.filter(x=>x.cmd==='enhance_upscale').length,fit:q.invokes.filter(x=>x.cmd==='vector_rebuild_image').length,referenceInput:d.candidates.at(-1).referenceInput};});assert.equal(r.first,'failed');assert.equal(r.execution,'done');assert.equal(r.prep,1);assert.equal(r.fit,2);assert.ok(r.referenceInput);});
  await one('实际浏览器生命周期：准备后尚未送拟合即可取消，不误取消旧阶段',async page=>{const r=await page.evaluate(async()=>{const q=__q;q.configure(false);const gate=q.defer();q.board.subscribe(()=>{const d=q.board.getState().nodes[0].data.vectorRebuild;if(d.reference&&!q.transition){q.transition=true;q.fetchGates[d.source.src]=gate;}});const p=q.start();await q.until(()=>q.transition);pipelineApi.cancelVectorRebuild(q.draft);gate.resolve();const d=await p;return{execution:d.execution,fit:q.fitStarted??false,refKept:!!q.files[d.reference?.src],cancels:q.invokes.filter(x=>x.cmd.endsWith('_cancel')).length};});assert.equal(r.execution,'canceled');assert.equal(r.fit,false);assert.equal(r.refKept,true);assert.equal(r.cancels,0);});
  await one('实际浏览器生命周期：其它引擎保留偏好而继续原图路线',async page=>{const r=await page.evaluate(async()=>{const q=__q;q.configure(true,'inkvec-constrained');const d=await q.start(),call=q.invokes.find(x=>x.cmd==='vector_rebuild_image');return{execution:d.execution,pref:d.referenceRebuild,envelope:call.args.preparedReference,prep:q.invokes.filter(x=>x.cmd==='enhance_upscale').length,referenceInput:d.candidates.at(-1).referenceInput};});assert.equal(r.execution,'done');assert.deepEqual(r.pref,{enabled:true,paletteColors:4});assert.equal(r.envelope,undefined);assert.equal(r.prep,0);assert.equal(r.referenceInput,undefined);});
  await one('实际浏览器生命周期：成功候选冻结旧ref，最新ref更新后归档仍完整校hash',async page=>{const r=await page.evaluate(async()=>{const q=__q;q.configure();const d=await q.start();q.files['G:/assets/newer-ref.png']=q.output;const latest={...d,reference:{...d.reference,id:'newer-ref',src:'G:/assets/newer-ref.png'}};const packed=await pipelineApi.inlineVectorMedia({vectorRebuild:latest,vectorRebuildHistory:[d]});const frozen=d.candidates.at(-1).referenceInput.reference;q.files[frozen.src]=q.files['G:/other.png'];let rejected=false;try{await pipelineApi.inlineVectorMedia({vectorRebuild:latest});}catch{rejected=true;}return{frozenId:frozen.id,latestId:latest.reference.id,packed:packed.vectorRebuild.candidates.at(-1).referenceInput.reference.src,rejected};});assert.equal(r.frozenId,'ref-old');assert.equal(r.latestId,'newer-ref');assert.ok(r.packed.startsWith('data:image/png;base64,'));assert.equal(r.rejected,true);});
 }finally{await browser?.close();await new Promise(resolve=>server.close(resolve));}
}

async function runUiCases(buildOnly=false){
 const {default:http}=await import('node:http'),{chromium}=runtime('playwright');
 const panel='src/modules/canvas/VectorRebuildPanel.tsx',baselineUi=process.argv.includes('--ui-baseline');
 const panelPath=path.join(baselineUi?path.dirname(root):root,panel);
 const panelBytes=await fs.readFile(panelPath);
 if(baselineUi){const manifest=JSON.parse(await fs.readFile(path.join(path.dirname(root),'FROZEN.json'),'utf8'));assert.equal(hash(panelBytes),manifest.files[panel]);}
 const uiBoundary={
   'core':`const q=()=>globalThis.__uiHarness;export const openVectorRebuild=async()=>structuredClone(q().openNext??q().draft);export const saveVectorRebuild=d=>{q().lastSaved=structuredClone(d);return{...d,operationRevision:d.operationRevision+1}};export const prepareVectorReference=async()=>{q().prepareCalls=(q().prepareCalls??0)+1;if(q().failPrepare)throw Error('图片已变化');return structuredClone(q().draft)};export const analyzeVectorStructure=async()=>{throw Error('禁止本机结构模型调用')};export const runVectorRebuild=async d=>{q().runCalls=(q().runCalls??0)+1;if(!q().uiRunTest)throw Error('禁止描摹');q().lastRun=structuredClone(d);return{...d,execution:'done'}};export const runVectorRebuildLocal=runVectorRebuild;export const analyzeVectorText=runVectorRebuild;export const vectorTextFonts=async()=>[];export const cancelVectorRebuild=()=>{};export const applyVectorRebuild=runVectorRebuild;`,
  'stores/uiStore':`export const toast=()=>{};export const pushError=()=>{};export const useUi=Object.assign(fn=>fn({vectorRebuildNodeId:null}),{getState:()=>({setVectorRebuildNodeId(){}})});`,
  'stores/settingsStore':settingsBoundary,
  'stores/boardStore':`export const useBoard={subscribe:()=>()=>{},getState:()=>({activeId:'board',nodes:[{id:'n',data:{vectorRebuild:globalThis.__uiHarness.draft}}]})};`,
  'services/assetFiles':localAsset+`\nexport const fetchBytes=src=>globalThis.__uiHarness.read(src);export const storeAssetFile=async()=>{throw Error('禁止落盘')};`,
 };
 const ui=await build({stdin:{contents:"import React from 'react';import{createRoot}from'react-dom/client';import{VectorRebuildEditor}from'./src/modules/canvas/VectorRebuildPanel';let app;export function mount(){app=createRoot(document.getElementById('app'));app.render(React.createElement(VectorRebuildEditor,{nodeId:'n',onClose:()=>{}}));}export function unmount(){app?.unmount();}",resolveDir:main},bundle:true,platform:'browser',format:'iife',jsx:'automatic',globalName:'referenceUi',outfile:path.join(root,'tmp/ui.js'),write:false,define:{'import.meta.env.DEV':'true'},plugins:[{name:'真实React组件与宿主边界',setup(builder){
  builder.onResolve({filter:/.*/},args=>{
   if(!args.path.startsWith('.'))return;
   const resolved=normalize(path.resolve(args.resolveDir||main,args.path));
   if(resolved===normalize(path.join(main,'src/core/vectorRebuild')))return{path:'core',namespace:'uiBoundary'};
   const key=Object.keys(uiBoundary).find(key=>key!=='core'&&resolved===normalize(path.join(main,'src/core',key)));
   if(key)return{path:key,namespace:'uiBoundary'};
   for(const suffix of ['.ts','.tsx',''])if(overrides.has(resolved+suffix))return{path:resolved+suffix};
  });
  builder.onLoad({filter:/.*/,namespace:'uiBoundary'},args=>({contents:uiBoundary[args.path],loader:'ts'}));
  builder.onLoad({filter:/\.css$/},()=>({contents:'',loader:'css'}));
  builder.onLoad({filter:/\.[jt]sx?$/},async args=>{const candidate=overrides.get(normalize(args.path));return candidate?{contents:normalize(args.path)===normalize(path.join(main,panel))?panelBytes.toString('utf8'):await fs.readFile(candidate,'utf8'),loader:candidate.endsWith('.tsx')?'tsx':'ts'}:undefined;});
 }}]});
 if(buildOnly){console.log(JSON.stringify({uiBundleBuiltOnly:true,jsx:'automatic',panelPath,panelSHA256:hash(panelBytes),browserLaunched:false,httpServerStarted:false}));return;}
 const server=http.createServer((_req,res)=>{res.setHeader('content-type','text/html');res.end('<!doctype html><title>独立参考React组件回归</title><style>.vr-stage{width:640px;height:480px}.vr-stage-box{position:relative}.vr-stage-box>img{width:100%;height:100%;position:absolute}</style><div id="app"></div>');});
 await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
 const base='http://127.0.0.1:'+server.address().port;
 const userDataDir=path.join(root,'tmp',baselineUi?'chrome-ui-baseline':'chrome-ui-candidate'),cacheDir=path.join(root,'tmp','chrome-cache'),downloadsPath=path.join(root,'tmp','downloads');
 for(const dir of [userDataDir,cacheDir,downloadsPath]){assert.match(normalize(dir),/^G:\//i);await fs.mkdir(dir,{recursive:true});}
 console.log(JSON.stringify({uiHarness:'real React, same Chrome and localhost HTTP',baselineUi,panelPath,panelSHA256:hash(panelBytes),executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true,userDataDir,cacheDir,downloadsPath,temp:process.env.TEMP,tmp:process.env.TMP,tmpdir:process.env.TMPDIR,origin:base}));
 let browser;
 try{
  browser=await chromium.launchPersistentContext(userDataDir,{executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true,downloadsPath,args:['--disk-cache-dir='+cacheDir],viewport:{width:1280,height:1000}});
   const setup=async(page,kind='data',bad=false,hold=true,quality=false,entrySeed)=>{
   page.referenceHarnessPhase='navigate';await page.goto(base);page.referenceHarnessPhase='state-setup';
    await page.evaluate(({d,kind,bad,hold,original,refBytes,other,expected,quality,entrySeed})=>{
    const decode=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
    let release;const gate=hold?new Promise(r=>release=r):Promise.resolve();
    const create=URL.createObjectURL.bind(URL),revoke=URL.revokeObjectURL.bind(URL);
    const inputBlob=kind==='blob'?create(new Blob([decode(refBytes)],{type:'image/png'})):undefined;
     if(entrySeed){
      if(entrySeed.engine)d.config.engine=entrySeed.engine;
      if(entrySeed.flatColors!==undefined)d.config.flatColors=entrySeed.flatColors;
      if(entrySeed.removeFlatColors)delete d.config.flatColors;
      if(entrySeed.preference!==undefined)d.referenceRebuild=entrySeed.preference;
      if(entrySeed.sourceWidth){d.source.width=entrySeed.sourceWidth;delete d.reference;}
     }
     d.source.src='data:image/png;base64,'+original;d.host={...d.source};d.candidates[0].preview=d.source.src;d.selectedCandidateId=d.candidates[0].id;
     if(entrySeed?.svg!==undefined)d.candidates[0].svg=entrySeed.svg;
     if(entrySeed?.missingPreview)d.candidates[0].preview='G:/missing-preview.png';
    if(quality)d.config.engine='inkvec-quality';
     if(d.reference){d.reference.src=kind==='blob'?inputBlob:kind==='local'?'http://asset.localhost/G%3A/assets/ref.png':'data:image/png;base64,'+refBytes;d.reference.hash=bad?'0'.repeat(64):expected;}
     const q=globalThis.__uiHarness={draft:d,reads:[],created:[],revoked:[],blobs:{},inputBlob,release:()=>release?.(),other};
     URL.createObjectURL=blob=>{const url=create(blob);q.created.push(url);q.blobs[url]=blob;return url;};URL.revokeObjectURL=url=>{q.revoked.push(url);revoke(url);};
     q.read=async src=>{q.reads.push(src);if(src==='G:/missing-preview.png')throw Error('合成PNG副本缺失');const bytes=src.startsWith('http://asset.localhost/')?decode(refBytes):new Uint8Array(await(await fetch(src)).arrayBuffer());await gate;return{bytes,mime:'image/png'};};
    },{d:{...reset().draft,source:{...reset().draft.source}},kind,bad,hold,quality,entrySeed,original:Buffer.from(a).toString('base64'),refBytes:Buffer.from(doubled).toString('base64'),other:Buffer.from(b).toString('base64'),expected:hash(doubled)});
   page.referenceHarnessPhase='bundle-injection';await page.addScriptTag({content:ui.outputFiles.find(f=>f.path.endsWith('.js'))?.text??ui.outputFiles[0].text});
   page.referenceHarnessPhase='mount';await page.evaluate(()=>referenceUi.mount());
   await page.getByRole('button',{name:'高清参考',exact:true}).waitFor({timeout:5000});page.referenceHarnessPhase='mounted';
  };
  const settle=page=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  let stopReason;
  const uiTest=async(name,fn)=>{
   if(stopReason){rows.push({name,passed:false,classification:'not-run-after-harness-failure',error:stopReason});return;}
   const page=await browser.newPage(),diagnostic={pageErrors:[],consoleErrors:[],requestFailures:[]};page.setDefaultTimeout(5000);
   page.on('pageerror',error=>{if(diagnostic.pageErrors.length<10)diagnostic.pageErrors.push(String(error).slice(0,2000));});
   page.on('console',message=>{if(message.type()==='error'&&diagnostic.consoleErrors.length<10)diagnostic.consoleErrors.push(message.text().slice(0,2000));});
   page.on('requestfailed',request=>{if(diagnostic.requestFailures.length<10)diagnostic.requestFailures.push({url:request.url().slice(0,240),failure:request.failure()?.errorText});});
   try{await fn(page);assert.deepEqual(diagnostic.pageErrors,[],'组件不得有未捕获异常');rows.push({name,passed:true,diagnostic});console.log('PASS',name);}
   catch(error){
    const message=String(error),environment=message.includes('ERR_NETWORK_ACCESS_DENIED'),mountFailed=page.referenceHarnessPhase!=='mounted';
    const classification=environment?'environment-failure':mountFailed?'harness-failure':'functional-failure';
    if(environment||mountFailed)stopReason=classification+': '+message;
    diagnostic.phase=page.referenceHarnessPhase??'before-setup';diagnostic.url=page.url();
    diagnostic.dom=(await page.content().catch(()=>'<unavailable>')).slice(0,10000);
    diagnostic.bodyText=(await page.locator('body').innerText().catch(()=>'<unavailable>')).slice(0,4000);
    const evidence=path.join(root,'logs',`ui-${baselineUi?'baseline':'candidate'}-failure-${rows.length+1}.json`);await fs.mkdir(path.dirname(evidence),{recursive:true});await fs.writeFile(evidence,JSON.stringify({name,classification,error:message,diagnostic},null,2));
    rows.push({name,passed:false,classification,error:message,diagnostic,evidence});console.error('FAIL',classification,name,message,JSON.stringify(diagnostic));
   }finally{await page.close();}
  };
  for(const kind of ['data','blob'])await uiTest(`真实React：${kind}参考加载前不显示raw，hash错误拒绝`,async page=>{
   await setup(page,kind,true,true);await page.getByRole('button',{name:'高清参考',exact:true}).click();await settle(page);
   const pending=await page.evaluate(()=>({reads:__uiHarness.reads.length,images:[...document.querySelectorAll('img[alt="独立高清参考，待复核"]')].map(img=>img.getAttribute('src'))}));
   await page.evaluate(()=>__uiHarness.release());assert.equal(pending.reads,1);assert.deepEqual(pending.images,[]);
   await page.getByRole('alert').filter({hasText:'哈希不符'}).waitFor();assert.equal(await page.locator('img[alt="独立高清参考，待复核"]').count(),0);
  });
   await uiTest('真实React：data参考验hash后使用本attempt新blob，原PNG副本保留且矢量单独显示SVG',async page=>{
   await setup(page);await page.getByRole('button',{name:'高清参考',exact:true}).click();await settle(page);assert.equal(await page.locator('img[alt="独立高清参考，待复核"]').count(),0);await page.evaluate(()=>__uiHarness.release());const image=page.locator('img[alt="独立高清参考，待复核"]');await image.waitFor();assert.ok((await image.getAttribute('src')).startsWith('blob:'));
    await page.getByRole('button',{name:'矢量',exact:true}).click();const candidate=page.locator('img[alt="矢量候选预览"]');await candidate.waitFor();const src=await candidate.getAttribute('src');assert.ok(src.startsWith('blob:'));assert.equal(await page.evaluate(src=>__uiHarness.blobs[src]?.type,src),'image/svg+xml');assert.ok(await page.evaluate(()=>__uiHarness.draft.candidates[0].preview.startsWith('data:image/png;base64,')));assert.deepEqual(await page.evaluate(()=>[...Uint8Array.from(atob(__uiHarness.draft.candidates[0].preview.split(',')[1]),c=>c.charCodeAt(0))]),Array.from(a));
  });
  await uiTest('真实React：local参考仍验hash再持有本轮blob，退出释放owned URL',async page=>{
   await setup(page,'local',false,false);await page.getByRole('button',{name:'高清参考',exact:true}).click();const image=page.locator('img[alt="独立高清参考，待复核"]');await image.waitFor();const owned=await image.getAttribute('src');assert.ok(owned.startsWith('blob:'));await page.getByRole('button',{name:'原图',exact:true}).click();await settle(page);assert.ok(await page.evaluate(url=>__uiHarness.revoked.includes(url),owned));
  });
  await uiTest('真实React：参考读取迟到在退出视图后不创建或泄漏blob',async page=>{
    await setup(page);await page.getByRole('button',{name:'高清参考',exact:true}).click();await settle(page);assert.equal(await page.evaluate(()=>__uiHarness.reads.length),1);await page.getByRole('button',{name:'原图',exact:true}).click();await page.evaluate(()=>__uiHarness.release());await settle(page);assert.deepEqual(await page.evaluate(()=>__uiHarness.created.filter(url=>__uiHarness.blobs[url]?.type!=='image/svg+xml')),[]);assert.equal(await page.locator('img[alt="独立高清参考，待复核"]').count(),0);
  });
  await uiTest('真实React：换源回读无reference草稿后退回原图',async page=>{
   await setup(page,'data',false,false);await page.getByRole('button',{name:'高清参考',exact:true}).click();await settle(page);
   await page.evaluate(()=>{const q=__uiHarness;const next=structuredClone(q.draft);delete next.reference;next.id='new-source-draft';next.source={...next.source,src:'data:image/png;base64,'+q.other,hash:'b'.repeat(64),revision:1};next.host={...next.source};q.openNext=next;q.failPrepare=true;});
   await page.getByRole('button',{name:'准备高清参考',exact:true}).click();await page.waitForFunction(()=>document.querySelector('button.on')?.textContent?.trim()==='原图');assert.equal(await page.getByRole('button',{name:'高清参考',exact:true}).isDisabled(),true);assert.equal(await page.locator('img[alt="原图"]').count(),1);
  });
  await uiTest('真实React：质量勾选及色数由原开始按钮一次转交，UI不嵌套准备任务',async page=>{
   await setup(page,'data',false,false,true);await page.evaluate(()=>__uiHarness.uiRunTest=true);await page.getByRole('checkbox',{name:'先清理高清再拟合',exact:true}).check();const colors=page.getByRole('spinbutton',{name:'参考拟合色数',exact:true});await colors.fill('6');await colors.blur();await page.waitForFunction(()=>__uiHarness.lastSaved?.referenceRebuild?.paletteColors===6);await page.getByRole('button',{name:'叠加',exact:true}).click();await page.getByRole('button',{name:'重新整图重建',exact:true}).click();await page.waitForFunction(()=>!!__uiHarness.lastRun);const r=await page.evaluate(()=>({pref:__uiHarness.lastRun.referenceRebuild,prepareCalls:__uiHarness.prepareCalls??0,source:__uiHarness.lastRun.source.hash}));assert.deepEqual(r.pref,{enabled:true,paletteColors:6});assert.equal(r.prepareCalls,0);assert.equal(r.source,hash(a));
   await page.waitForFunction(()=>document.querySelector('[aria-label="预览视图"] button.on')?.textContent?.trim()==='矢量');assert.match(await page.getByRole('group',{name:'预览视图',exact:true}).getByRole('button',{name:'矢量',exact:true}).getAttribute('class')??'',/(^|\s)on(\s|$)/);
  });
  await uiTest('真实React：显式切质量才初始化参考偏好，旧偏好/旧稿/超尺寸保留且不自动运行',async page=>{
   const variants=[
    {engine:'inkvec-constrained',flatColors:2,expected:{enabled:true,paletteColors:2}},
    {engine:'vtracer-baseline',removeFlatColors:true,expected:{enabled:true,paletteColors:4}},
    {engine:'inkvec-constrained',sourceWidth:1536,flatColors:16,expected:{enabled:true,paletteColors:16}},
    {engine:'inkvec-constrained',flatColors:2,preference:{enabled:false,paletteColors:9},expected:{enabled:false,paletteColors:9}},
    {engine:'vtracer-baseline',flatColors:2,preference:{enabled:true,paletteColors:7},expected:{enabled:true,paletteColors:7}},
    {engine:'inkvec-constrained',sourceWidth:1537,expected:undefined},
    {engine:'inkvec-quality',expected:undefined},
   ];
   const choose=async label=>{await page.locator('.vr-controls label').filter({hasText:'重建引擎'}).locator('.pop-trigger').click();await page.locator('.pop-layer .pop-item').filter({hasText:label}).click();};
   for(const seed of variants){
    await setup(page,'data',false,false,false,seed);await settle(page);
    const initial=await page.evaluate(()=>({saved:__uiHarness.lastSaved,run:__uiHarness.runCalls??0,prepare:__uiHarness.prepareCalls??0,source:__uiHarness.draft.source,candidates:__uiHarness.draft.candidates,regions:__uiHarness.draft.protectedRegions,text:__uiHarness.draft.textRecovery}));
    assert.equal(initial.saved,undefined,'打开旧稿不能自动修改');assert.equal(initial.run,0);assert.equal(initial.prepare,0);
    await choose('质量描摹（实验候选）');await page.waitForFunction(()=>__uiHarness.lastSaved?.config.engine==='inkvec-quality');
    const got=await page.evaluate(()=>({pref:__uiHarness.lastSaved.referenceRebuild,run:__uiHarness.runCalls??0,prepare:__uiHarness.prepareCalls??0,source:__uiHarness.lastSaved.source,candidates:__uiHarness.lastSaved.candidates,regions:__uiHarness.lastSaved.protectedRegions,text:__uiHarness.lastSaved.textRecovery}));
    assert.deepEqual(got.pref,seed.expected);assert.equal(got.run,0);assert.equal(got.prepare,0);
    for(const field of ['source','candidates','regions','text'])assert.deepEqual(got[field],initial[field],field+'必须保留');
    if(seed.sourceWidth===1537)assert.ok((await page.locator('.vr-controls').innerText()).includes('1536'));
    await choose('受约束重建');await page.waitForFunction(()=>__uiHarness.lastSaved?.config.engine==='inkvec-constrained');
    assert.deepEqual(await page.evaluate(()=>__uiHarness.lastSaved.referenceRebuild),seed.expected,'离开质量引擎不清偏好');
    assert.deepEqual(await page.evaluate(()=>({run:__uiHarness.runCalls??0,prepare:__uiHarness.prepareCalls??0})),{run:0,prepare:0});
   }
  });
  await uiTest('真实React：矢量与叠加都显示真实SVG曲线，PNG副本缺失不阻断且卸载回收',async page=>{
   await setup(page,'data',false,false,false,{missingPreview:true});const image=page.locator('img[alt="矢量候选预览"]');await image.waitFor();
   const first=await image.getAttribute('src');assert.ok(first.startsWith('blob:'));
   const data=await page.evaluate(async url=>({type:__uiHarness.blobs[url]?.type,svg:await __uiHarness.blobs[url]?.text(),png:__uiHarness.draft.candidates[0].preview}),first);
   assert.equal(data.type,'image/svg+xml');assert.ok(data.svg.includes('C3 0 7 15 20 15'));assert.equal(data.png,'G:/missing-preview.png');assert.equal(await page.locator('[data-vr-preview-error]').count(),0);
   await page.getByRole('button',{name:'矢量',exact:true}).click();assert.equal(await image.getAttribute('src'),first);
   await page.getByRole('button',{name:'叠加',exact:true}).click();assert.equal(await image.getAttribute('src'),first);assert.equal(await image.getAttribute('data-vr-vector-format'),'svg');
   await page.evaluate(()=>referenceUi.unmount());await settle(page);assert.ok(await page.evaluate(()=>__uiHarness.created.every(url=>__uiHarness.revoked.includes(url))));
  });
  await uiTest('真实React：坏SVG明确拒绝，不用完整PNG副本冒称矢量',async page=>{
   await setup(page,'data',false,false,false,{svg:'<svg xmlns="http://www.w3.org/2000/svg"><script>forbidden</script></svg>'});
   await page.getByRole('alert').filter({hasText:'矢量预览校验失败'}).waitFor();assert.equal(await page.locator('img[alt="矢量候选预览"]').count(),0);
   await page.getByRole('button',{name:'矢量',exact:true}).click();assert.equal(await page.locator('img[alt="矢量候选预览"]').count(),0);assert.ok(await page.evaluate(()=>__uiHarness.draft.candidates[0].preview.startsWith('data:image/png;base64,')));
   await page.evaluate(()=>referenceUi.unmount());await settle(page);assert.ok(await page.evaluate(()=>__uiHarness.created.every(url=>__uiHarness.revoked.includes(url))));
  });
  await uiTest('真实React：同ID换SVG与换候选均清URL，旧decode回调不能污染新稿',async page=>{
   await setup(page,'blob',false,false);const image=page.locator('img[alt="矢量候选预览"]');await image.waitFor();let previous=await image.getAttribute('src');
   await page.evaluate(()=>{const img=document.querySelector('img[alt="矢量候选预览"]'),key=Object.keys(img).find(k=>k.startsWith('__reactProps$'));if(!key)throw Error('未取得实际React图像回调');const callback=img[key].onError;__uiHarness.fireOldDecode=()=>callback({currentTarget:img});});
   for(const mode of ['svg','identity']){
    await page.evaluate(mode=>{const q=__uiHarness,next=structuredClone(q.openNext??q.draft);if(mode==='svg')next.candidates[0].svg=next.candidates[0].svg.replace('C3 0 7 15 20 15','C4 1 8 14 20 15');else{next.candidates[0].id='new-vector-candidate';next.selectedCandidateId=next.candidates[0].id;}q.openNext=next;q.failPrepare=true;},mode);
    await page.getByRole('button',{name:'准备高清参考',exact:true}).click();await page.waitForFunction(old=>{const src=document.querySelector('img[alt="矢量候选预览"]')?.getAttribute('src');return src&&src!==old;},previous);
    const next=await image.getAttribute('src');assert.equal(await page.evaluate(url=>__uiHarness.blobs[url]?.type,next),'image/svg+xml');assert.ok(await page.evaluate(url=>__uiHarness.revoked.includes(url),previous));
    await page.evaluate(()=>__uiHarness.fireOldDecode());await settle(page);assert.equal(await image.getAttribute('src'),next);assert.equal(await page.locator('[data-vr-preview-error]').count(),0);previous=next;
   }
   await page.evaluate(()=>referenceUi.unmount());await settle(page);assert.ok(await page.evaluate(()=>__uiHarness.created.every(url=>__uiHarness.revoked.includes(url))));assert.equal(await page.evaluate(()=>__uiHarness.revoked.includes(__uiHarness.inputBlob)),false,'不回收本组件不拥有的原始blob');
  });
  }finally{await browser?.close();await new Promise(resolve=>server.close(resolve));}
 }
 
 if(process.argv.includes('--typecheck')){
 const ts=req('typescript'),project=path.join(main,'tsconfig.json'),config=ts.readConfigFile(project,ts.sys.readFile);
 if(config.error)throw Error(ts.flattenDiagnosticMessageText(config.error.messageText,'\n'));
 const parsed=ts.parseJsonConfigFileContent(config.config,ts.sys,main,{noEmit:true,incremental:false},project),overlay=new Map();
 for(const [actual,candidate]of overrides)overlay.set(actual.toLowerCase(),await fs.readFile(candidate,'utf8'));
 const key=p=>normalize(p).toLowerCase(),host=ts.createCompilerHost(parsed.options),read=host.readFile,exists=host.fileExists,get=host.getSourceFile;
 host.readFile=p=>overlay.get(key(p))??read(p);host.fileExists=p=>overlay.has(key(p))||exists(p);
 host.getSourceFile=(p,version,onError,fresh)=>overlay.has(key(p))?ts.createSourceFile(p,overlay.get(key(p)),version,true):get(p,version,onError,fresh);
 host.writeFile=()=>{throw Error('候选noEmit不得写Root');};
 const program=ts.createProgram([...new Set([...parsed.fileNames,...overrides.keys()])],parsed.options,host),diagnostics=[...parsed.errors,...ts.getPreEmitDiagnostics(program)];
 if(diagnostics.length){console.error(ts.formatDiagnosticsWithColorAndContext(diagnostics,{getCurrentDirectory:()=>main,getCanonicalFileName:p=>p,getNewLine:()=> '\n'}));process.exitCode=1;}
 console.log(JSON.stringify({check:'TypeScript full-project candidate overlay',typescript:ts.version,overlayFiles:overlay.size,noEmit:true,diagnostics:diagnostics.length}));
}
