import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {execFileSync} from 'node:child_process';
import {build,backend,loadCore} from './vector-structured-test-utils.mjs';
const out=path.resolve(process.env.MOMO_QA_CACHE??'work/build-cache/p12x-final','vision'),evidence=path.resolve(process.env.MOMO_QA_EVIDENCE??process.env.MOMO_QA_OUT??'work/build-cache/vector-structured-p12/vision');
await fs.mkdir(out,{recursive:true});await fs.mkdir(evidence,{recursive:true});
const api=await loadCore();
// 只从本工作区 Git 的固定基线树读取，首次运行即可重建字节对照。
const baseFile=path.join(out,'baseline-core.mjs');
const base=await build({stdin:{contents:"export {structuredRedraw} from './src/core/vectorRebuild/structured/pipeline';export * from './src/core/vectorRebuild/structured/fallback.ts';",resolveDir:process.cwd()},bundle:true,write:false,format:'esm',platform:'node',plugins:[{name:'任务基线',setup(b){b.onLoad({filter:/\.tsx?$/},args=>{const relative=path.relative(process.cwd(),args.path).replaceAll('\\','/');if(!relative.startsWith('src/'))return;return {loader:relative.endsWith('tsx')?'tsx':'ts',contents:execFileSync('git',['show','a42e4cb2:'+relative],{encoding:'utf8',maxBuffer:10*1024*1024})};});}}]});
await fs.writeFile(baseFile,base.outputFiles[0].text);const baseline=await import(pathToFileURL(baseFile).href+'?'+Date.now());
if(process.argv.includes('--probe')){
 const image=await backend.decode(await fs.readFile(path.resolve(process.env.MOMO_QA_IMAGE??'work/build-cache/parts-fixtures/autumn-poster-screenshot.png')));
 const p=api.purify(image.rgba,image.width,image.height,{gradient:'auto',layering:'stacked'});
 const r=baseline.geometricParts(p,image.width,image.height,true);
 const data={width:image.width,height:image.height,parts:r.parts.map(p=>({name:p.part,pixels:p.pixels}))};
 await fs.writeFile(path.join(evidence,'geometry-baseline.json'),JSON.stringify(data,null,2));

 console.log(JSON.stringify(data));process.exit(0);
}
const state={card:{model:'桩视觉',protocol:'codex'},vision:true,block:undefined,text:'',calls:[],gate:[]};globalThis.__vision=state;
const stub=`export const resolveModelCard=()=>globalThis.__vision.card;export const describeModelSelection=(_role,key)=>({source:key?'fallback':'default',missing:globalThis.__vision.missing});export const chatCaps=()=>({vision:globalThis.__vision.vision});export const budgetGate=(...args)=>{globalThis.__vision.gate=args;return {block:globalThis.__vision.block,confirm:globalThis.__vision.confirm}};export const estimateCost=()=>.1;export const chatStream=async(...args)=>{globalThis.__vision.calls.push(args);return {text:globalThis.__vision.text}};`;
const built=await build({entryPoints:['src/core/vectorRebuild/structured/partVision.ts'],bundle:true,write:false,platform:'node',format:'esm',plugins:[{name:'桩',setup(b){b.onResolve({filter:/stores\/settingsStore|modelMeta|capability\/budget|pricing|services\/llm/},()=>({path:'stub',namespace:'stub'}));b.onLoad({filter:/.*/,namespace:'stub'},()=>({contents:stub,loader:'js'}));}}]});
const file=path.join(out,'vision-test.mjs');await fs.writeFile(file,built.outputFiles[0].text);const v=await import(pathToFileURL(file).href+'?'+Date.now());
const rows=[{label:'底板',box:[0,0,1,1]},{label:'标题文字',box:[.2,.2,.3,.3]}];
for(const text of [JSON.stringify({parts:rows}),'```json\n'+JSON.stringify({parts:rows})+'\n```','识别如下：'+JSON.stringify({parts:rows})+' 完毕'])assert.equal(v.parseVisionParts(text).length,2);
assert.equal(v.parseVisionParts(JSON.stringify({parts:[...rows,{label:'坏框',box:[-.1,0,1,1]},{label:'溢出',box:[.9,0,.2,1]},{label:'字符串',box:['0',0,1,1]}]})).length,2);
assert.throws(()=>v.parseVisionParts('{"parts":[]}'),/有效/);
assert.equal(v.parseVisionParts(JSON.stringify({parts:Array.from({length:55},()=>rows[0])})).length,48);
const masks=v.visionPartMasks(rows,20,20);assert.equal(masks[1].mask.reduce((a,b)=>a+b,0),36);assert.deepEqual(masks[1].bbox,[4,4,10,10]);assert.equal(masks[1].source,'vision-2');
assert.throws(()=>v.visionPartMasks(Array.from({length:48},()=>rows[0]),4096,4096),/256MB.*缩小/);
const pixels={width:20,height:20,rgba:new Uint8ClampedArray(1600)};
state.vision=false;await assert.rejects(v.detectPartsByVision(pixels),/支持识图/);state.vision=true;state.block='预算拦截';await assert.rejects(v.detectPartsByVision(pixels),/预算拦截/);state.block=undefined;assert.equal(state.gate[2].billing,'subscription');globalThis.window={confirm:()=>false};state.card.protocol='openai';state.confirm='费用确认';await assert.rejects(v.detectPartsByVision(pixels),{name:'AbortError'});assert.equal(state.gate[2].billing,undefined);state.confirm=undefined;state.card.protocol='codex';
const ctrl=new AbortController();ctrl.abort();await assert.rejects(v.detectPartsByVision(pixels,undefined,ctrl.signal),{name:'AbortError'});assert.equal(state.calls.length,0);state.missing='已失效默认';await assert.rejects(v.detectPartsByVision(pixels),/未改用其他模型/);state.missing=undefined;await assert.rejects(v.detectPartsByVision(pixels,'removed::model'),/未改用其他模型/);assert.equal(state.calls.length,0);

const image=await backend.decode(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="48" height="48"><path fill="white" d="M0 0H48V48H0Z"/><path fill="red" d="M10 10H30V30H10Z"/></svg>'));
for(const options of [undefined,{gradient:'off',layering:'cutout'}]){const input={...image,options};const a=await baseline.structuredRedraw(input,backend),b=await api.structuredRedraw({...input,options:{...options,structureOptimize:'off'}},backend);assert.equal(a.svg,b.svg,'显式关闭 P13 结构优化后，缺省/off/cutout 输出字节');assert.deepEqual(a.parts,b.parts);assert.deepEqual(a.plan,b.plan);assert.deepEqual(a.metrics,b.metrics);}
// W6 默认增加结构优化；旧字节合同只在明确关闭新优化时对照，逐字段断言保持。
const auto=await api.structuredRedraw(image,backend);assert.equal(auto.optimization?.active,'after','缺省仍须启用 W6 优化');
const detected=v.visionPartMasks([rows[0],{label:'标题文字',box:[10/48,10/48,20/48,20/48]}],48,48);const result=await api.structuredRedraw({...image,masks:detected,options:{partEngine:'vision'}},backend);
assert.ok(result.parts.some(p=>p.name==='标题文字'));assert.ok(result.parts.some(p=>p.name==='底板'));assert.equal(result.plan.layers.accepted.some(l=>l.basis==='先验'),false);
const laceNamed=await api.structuredRedraw({...image,masks:detected.map((m,i)=>({...m,label:i?'鞋带':m.label})),options:{partEngine:'vision'}},backend);assert.ok(laceNamed.parts.some(p=>p.name==='鞋带'));assert.equal(laceNamed.metrics.shoelaceStrokes,0);assert.equal(laceNamed.plan.parts.some(p=>p.paths.some(q=>q.role==='base-face')),false);
const merged=api.prepareDetections(detected,48);const p=api.purify(image.rgba,48,48);const voted=api.voteParts({...p,transparent:true},merged.detections,48,48,true);assert.equal(voted.allParts[voted.votes[12*48+12]].part,'标题文字');
const refit=await build({stdin:{contents:`export {createReplay,replayMasks} from './src/core/vectorRebuild/structured/refit.ts';export {compactStructuredResult,validateStructured} from './src/core/vectorRebuild/structuredCandidate.ts'`,resolveDir:process.cwd()},bundle:true,write:false,format:'esm',platform:'node'});const rf=path.join(out,'replay-test.mjs');await fs.writeFile(rf,refit.outputFiles[0].text);const replay=await import(pathToFileURL(rf).href);
const candidate=replay.compactStructuredResult(result,1);candidate.replay=await replay.createReplay(result,detected);assert.ok(Buffer.byteLength(JSON.stringify(candidate))<5*1024*1024);assert.equal(replay.validateStructured(candidate).options.partEngine,'vision');assert.deepEqual(replay.replayMasks(candidate,48,48),detected);
const large=v.visionPartMasks(Array.from({length:48},(_,i)=>({label:'矩形'+i,box:[.1,.1,.8,.8]})),1024,1024);const largeReplay=await replay.createReplay(result,large),largeBytes=Buffer.byteLength(JSON.stringify(largeReplay));assert.ok(largeBytes<5*1024*1024,'48张矩形 RLE 低于候选上限');
const parcel=await backend.decode(await fs.readFile(path.resolve(process.env.MOMO_QA_IMAGE??'work/build-cache/parts-fixtures/autumn-poster-screenshot.png'))),pp=api.purify(parcel.rgba,parcel.width,parcel.height);api.detectGradientRegions(pp,parcel.rgba,parcel.width,parcel.height);api.removeNoise(pp.labels,parcel.width,parcel.height,3);
const gb=await build({entryPoints:['src/core/vectorRebuild/structured/fallback.ts'],bundle:true,write:false,format:'esm',platform:'node'}),gf=path.join(out,'geometry-after.mjs');await fs.writeFile(gf,gb.outputFiles[0].text);const g=await import(pathToFileURL(gf).href+'?'+Date.now());const after=g.geometricParts(pp,parcel.width,parcel.height,true);assert.ok(after.parts.length>1);assert.equal(after.parts[0].part,'背景');assert.equal(after.parts.reduce((n,p)=>n+p.pixels,0),parcel.width*parcel.height);assert.equal(after.owners.filter(i=>i<0).length,0);
await fs.writeFile(path.join(evidence,'geometry-after.json'),JSON.stringify({width:parcel.width,height:parcel.height,parts:after.parts.map(p=>({name:p.part,pixels:p.pixels})),rectangleReplayBytes:largeBytes},null,2));
await fs.writeFile(path.join(evidence,'unit-results.json'),JSON.stringify({status:'PASS',parts:result.parts.map(p=>p.name),replayBytes:Buffer.byteLength(JSON.stringify(candidate)),checks:['JSON','非法框','48项','掩码','内存','预算','能力','取消','名称','框优先级','RLE','旧字节']},null,2));
console.log('视觉部件单测通过');
