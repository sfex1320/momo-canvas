import assert from 'node:assert/strict';
import path from 'node:path';
import { createRequire } from 'node:module';
const req = createRequire(path.join(process.cwd(), 'package.json'));
const { build } = createRequire(req.resolve('vite'))('esbuild');
const bundle = await build({ entryPoints: ['src/core/maskCanvas.ts'], bundle: true, write: false, platform: 'node', format: 'cjs' });
const m = { exports: {} };new Function('module', 'exports', bundle.outputFiles[0].text)(m, m.exports);
const api = m.exports;
assert.equal(typeof api.editComposePlan, 'function', '需要可测试的合成决策');
const src = { w: 3840, h: 2160 }, pads = { left: .25, right: .25, up: 0, down: 0 };
assert.deepEqual(api.outpaintGeometry(src, pads), { w: 5760, h: 2160, l: 960, r: 960, t: 0, b: 0 });
assert.deepEqual(api.outpaintGeometry({w:321,h:181}, pads), {w:482,h:181,l:80,r:81,t:0,b:0});
assert.equal(api.editComposePlan('inpaint', true, src, { w: 1672, h: 941 }).composited, true);
assert.deepEqual(api.editComposePlan('inpaint', true, src, src).result, src);
assert.equal(api.editComposePlan('inpaint', false, src, src).composited, false);
assert.equal(api.editComposePlan('inpaint', true, src, { w: 1024, h: 1024 }).composited, false);
assert.match(api.editComposePlan('inpaint', true, src, { w: 1024, h: 1024 }).reason, /比例/);
for (const w of [1576, 1624]) assert.equal(api.editComposePlan('inpaint', true, src, { w, h: 900 }).composited, true);
for (const w of [1575, 1625]) assert.equal(api.editComposePlan('inpaint', true, src, { w, h: 900 }).composited, false);
assert.deepEqual(api.editComposePlan('inpaint', false, src, { w: 1024, h: 1024 }).result, { w: 1024, h: 1024 });
const plan = output => api.editComposePlan('outpaint', true, src, output, pads);
assert.equal(plan({ w: 2046, h: 769 }).composited, true);
assert.equal(plan({ w: 1000, h: 1000 }).composited, false);
assert.match(plan({ w: 1000, h: 1000 }).reason, /比例/);
assert.equal(plan({ w: 2706, h: 1000 }).composited, true);
assert.equal(plan({ w: 2707, h: 1000 }).composited, false);
for (const source of [{ w: 16385, h: 1 }, { w: 9000, h: 8000 }]) {
  assert.match(api.editComposePlan('outpaint', true, source, source, { left: 0, right: 0, up: 0, down: 0 }).reason, /安全/);
}
assert.equal(api.editComposePlan('outpaint', true, { w: 8000, h: 8000 }, { w: 800, h: 800 }, { left: 0, right: 0, up: 0, down: 0 }).composited, true);
assert(api.editFeatherWidth(src) > api.editFeatherWidth({ w: 512, h: 512 }));
assert(api.editFeatherWidth({ w: 1, h: 1 }) >= 1);
assert(api.editFeatherWidth({ w: 50000, h: 50000 }) <= 32);
for (const size of [src, { w: 5760, h: 2160 }, { w: 2160, h: 5760 }, { w: 8000, h: 8000 }, { w: 3000, h: 1000 }, { w: 100, h: 300 }]) {
  const v = api.gptOutpaintSize(size);
  assert(v.valid);assert.equal(v.w % 16, 0);assert.equal(v.h % 16, 0);
  assert(v.w * v.h <= 3840 * 2160);assert(Math.max(v.w, v.h) <= 3840);assert(v.w / v.h <= 3 && v.w / v.h >= 1 / 3);
}
assert.equal(api.gptOutpaintSize({ w: 6000, h: 1000 }).valid, false);
assert.equal(api.gptOutpaintSize({ w: 1000, h: 6000 }).valid, false);
assert(api.gptOutpaintSize(src).experimental);
assert(api.brushLimit(src) > 180);
// 使用真实像素混合函数：蒙版外（含透明像素）逐字节不变，边缘向内羽化。
const original = new Uint8ClampedArray([12,34,56,255, 7,8,9,0, 10,20,30,255, 10,20,30,255]);
const generated = new Uint8ClampedArray(16).fill(255), mask = new Uint8ClampedArray(16);
mask[11] = mask[15] = 255;
const mixed = api.inpaintPixels(original.slice(), generated, mask, 4, 1, 1);
assert.deepEqual([...mixed.slice(0,8)], [...original.slice(0,8)]);assert.equal(mixed[8], 255);
const featherSource=new Uint8ClampedArray(9*4), featherOutput=new Uint8ClampedArray(9*4).fill(255), featherMask=new Uint8ClampedArray(9*4);
for(let x=0;x<9;x++){featherSource[x*4+3]=255;if(x>=2&&x<=6)featherMask[x*4+3]=255;}
const feathered=api.inpaintPixels(featherSource,featherOutput,featherMask,9,1,3);
assert.deepEqual([feathered[4],feathered[8],feathered[12],feathered[16],feathered[20],feathered[24],feathered[28]],[0,85,170,255,170,85,0]);
console.log('PASS 合成几何、比例容差、安全上限、羽化、GPT 2.5 尺寸及像素保留');

// 隔离执行真实 nodeEdit：仅请求边界、画布解码和外部状态为桩，禁止任何网络。
const q = globalThis.__editCompose = { math: api, calls: [], resolved: [], assets: [], gallery: [], toasts: [], errors: [], commits: [], compositions: [], model: 'gpt-image-2.5', protocol: 'openai', output: {w:1672,h:941} };
const core = path.resolve('src/core');
const ports = new Map([
  // 本专项只执行局部重绘/扩图，人工标记边界不能误跑或拉入其原生依赖。
  ['denoiseLocal', `export const denoiseLocal=()=>{throw Error('本合成测试不执行本地去噪');};`],
  ['agentRuntime/manualMedia', `export const recordAgentManualMark=()=>{throw Error('本合成测试不执行人工标记');};`],
  ['poster/pipeline', `export const editPoster=()=>{},latestPoster=()=>{};`],
  ['stores/localGgufStore', `export const useLocalGguf={getState:()=>({getByName:()=>undefined})};`],
  ['stores/boardStore', `export const useBoard={getState:()=>globalThis.__editCompose.board,subscribe:()=>()=>{}};`],
  ['stores/settingsStore', `export const useSettings={getState:()=>({settings:{save:{autoSave:false}}})};export function resolveModelCard(role,id){const q=globalThis.__editCompose;q.resolved.push({role,id});return {name:'测试服务商',model:q.model,protocol:q.protocol,id:id??'default'};}`],
  ['stores/uiStore', `const q=globalThis.__editCompose;export const useUi={getState:()=>({mediaEdit:q.session,addGallery:item=>q.gallery.push(item),closeMediaEdit:()=>q.session=null})};export const toast=(msg)=>q.toasts.push(msg),pushError=(...e)=>q.errors.push(e);`],
  ['stores/assetStore', `export const useAssets={getState:()=>({collect:async item=>globalThis.__editCompose.assets.push(item)})};`],
  ['imageGeneration', `export async function generateImage(card,request){globalThis.__editCompose.calls.push({card,request});return ['output'];}`],
  ['services/imageSaver', `export const autoSaveImage=async()=>'';`],
  // 绝对路径绕过当前替身，只读几何函数仍使用真实实现；图片解码保持隔离。
  ['imageInfo', `export {mediaNodeWidth} from ${JSON.stringify(path.join(core,'imageInfo.ts'))};export const imageDims=async src=>src==='output'?globalThis.__editCompose.output:{w:3840,h:2160};`],
  ['maskCanvas', `const q=globalThis.__editCompose;export const editComposePlan=(...a)=>q.math.editComposePlan(...a),outpaintGeometry=(...a)=>q.math.outpaintGeometry(...a),gptOutpaintSize=(...a)=>q.math.gptOutpaintSize(...a);export const maskCoverage=async()=>1,composeInpaint=async()=>{q.compositions.push('inpaint');if(q.composeError)throw Error('合成测试失败');return 'inpaint-composed'},composeOutpaint=async()=>'outpaint-composed',annotateMaskOnImage=async()=>'annotated',maskToOpenAiMask=async()=>'mask',maskToMarkup=async()=>{throw Error('本合成测试不执行标注引导');},buildOutpaintCanvas=async()=>({image:'expanded',mask:'mask'});export const chromaKey=()=>{},cropByRect=()=>{},loadImg=()=>{},flattenToSolid=()=>{};`],
  ['nodeImages', `export const nodeMainImage=n=>n?.data.src;`],
  ['utils', `export {errMsg,isTauri,dataUrlToBytes} from ${JSON.stringify(path.join(core,'utils.ts'))};export const uid=()=>"isolated";`],
  ['sound', `export const notifyDone=()=>{};`],
  ['markCanvas', `export const composeMarkedImage=()=>{};`],
  ['resizeMath', `export const resampleImage=()=>{},targetSize=()=>{};`],
  ['stitchCanvas', `export const stitchGrid=()=>{};`],
  ['gridSplitPixels', `export const splitGridCells=()=>{throw Error('本合成测试不执行切图');};`],
  ['gridGeometry', `export const pixelGrid=()=>{},tileLayout=()=>{};`],
  ['gridPresets', `export const presetById=()=>{},buildGridPrompt=()=>{},gridSizePatch=()=>{};`],
]);
const engineBundle = await build({entryPoints:['src/core/nodeEdit.ts'],bundle:true,write:false,platform:'node',format:'cjs',plugins:[{name:'编辑请求隔离',setup(b){
  b.onResolve({filter:/^\./},a=>{const key=path.relative(core,path.resolve(a.resolveDir,a.path)).replaceAll('\\','/').replace(/\.tsx?$/,'');return ports.has(key)?{path:key,namespace:'edit-port'}:undefined;});
  b.onLoad({filter:/.*/,namespace:'edit-port'},a=>({contents:ports.get(a.path),loader:'js',resolveDir:core}));
}}]});
const e={exports:{}};new Function('module','exports','require',engineBundle.outputFiles[0].text)(e,e.exports,req);
const reset=(preserve=true,modelId='chosen-provider::gpt-image-2.5')=>{
  for(const key of ['calls','resolved','assets','gallery','toasts','errors','commits','compositions'])q[key]=[];
  q.model='gpt-image-2.5';q.protocol='openai';q.composeError=false;q.output={w:1672,h:941};
  q.session={nodeId:'n',mode:'inpaint',mask:'mask',prompt:'修复',modelId,preserveInpaint:preserve,preserveOutpaint:preserve,channel:'instruct'};
  q.board={nodes:[{id:'n',type:'image',data:{src:'source',status:'done'}}],updateData(id,patch,opts){if(opts?.commit)q.commits.push(structuredClone(this.nodes[0].data));Object.assign(this.nodes[0].data,patch);}};
};
for(const preserve of [true,false]){
  reset(preserve);await e.exports.applyInpaint('n');assert.deepEqual(q.errors,[]);assert.equal(q.resolved[0].id,'chosen-provider::gpt-image-2.5');assert.equal(q.calls[0].card.id,q.resolved[0].id);
  assert.equal(q.board.nodes[0].data.src,preserve?'inpaint-composed':'output');assert.equal(q.board.nodes[0].data.lastEditReport.composited,preserve);
  assert(q.assets.some(a=>a.src==='output'&&a.prompt.includes('模型原始输出')));if(preserve)assert(q.assets.some(a=>a.src==='inpaint-composed'));
  assert.equal(q.commits.length,1);assert.equal(q.commits[0].src,'source');assert.equal(q.commits[0].lastEditReport,undefined);assert.equal(q.toasts.length,1);
}
for(const output of [{w:1024,h:1024},{w:1575,h:900},{w:1625,h:900}]){
  reset();q.output=output;
  const previous={op:'inpaint',composited:true};q.board.nodes[0].data.lastEditReport=previous;
  await e.exports.applyInpaint('n');
  const data=q.board.nodes[0].data;
  assert.equal(data.src,'source');assert.equal(data.status,'error');assert.equal(data.lastEditReport,previous);
  assert.match(data.error,new RegExp(`模型输出 ${output.w}×${output.h} 与原图比例不一致，未合成；原始输出已收录资产库，可手动采用`));
  assert.equal(q.errors[0][0],'局部重绘');assert.equal(q.errors[0][1],data.error);
  assert.deepEqual(q.compositions,[]);assert.equal(q.commits.length,0);assert.equal(q.toasts.length,0);
  assert(q.assets.some(a=>a.src==='output'&&a.prompt.includes('模型原始输出')));assert(q.gallery.some(a=>a.src==='output'));
  assert.equal(q.assets.length,1);
}
for(const w of [1576,1624]){
  reset();q.output={w,h:900};await e.exports.applyInpaint('n');assert.deepEqual(q.errors,[]);assert.equal(q.board.nodes[0].data.src,'inpaint-composed');
}
reset(false);q.output={w:1024,h:1024};await e.exports.applyInpaint('n');assert.deepEqual(q.errors,[]);assert.equal(q.board.nodes[0].data.src,'output');assert.equal(q.board.nodes[0].data.lastEditReport.composited,false);assert.deepEqual(q.compositions,[]);assert.equal(q.commits.length,1);
reset();q.output={w:2046,h:769};await e.exports.applyOutpaint('n',pads,'延伸','instruct');assert.deepEqual(q.errors,[]);assert.equal(q.calls[0].card.id,'chosen-provider::gpt-image-2.5');assert.equal(q.board.nodes[0].data.src,'outpaint-composed');assert.deepEqual(q.board.nodes[0].data.lastEditReport.result,{w:5760,h:2160});
const requested=q.calls[0].request.size.split('x').map(Number);assert(requested[0]*requested[1]<=3840*2160);assert(requested.every(v=>v%16===0));
reset();q.output={w:1024,h:1024};await e.exports.applyOutpaint('n',pads,'延伸','instruct');assert.equal(q.board.nodes[0].data.src,'output');assert.match(q.toasts[0],/比例/);assert.equal(q.board.nodes[0].data.lastEditReport.composited,false);
reset(false);await e.exports.applyOutpaint('n',pads,'延伸','instruct');assert.equal(q.board.nodes[0].data.src,'output');assert.equal(q.board.nodes[0].data.lastEditReport.composited,false);
reset();await e.exports.applyOutpaint('n',{left:1,right:1,up:0,down:0},'延伸','instruct');assert.equal(q.calls.length,0);assert(q.errors.length);
reset();q.model='legacy-image';await e.exports.applyOutpaint('n',{left:1,right:1,up:0,down:0},'延伸','instruct');assert.equal(q.calls.length,1);assert.equal(q.calls[0].request.size,'auto');
reset(true,undefined);q.session.modelId=undefined;q.protocol='codex';q.model='codex-image';await e.exports.applyInpaint('n');assert.equal(q.resolved[0].id,undefined);assert.equal(q.calls[0].request.size,'auto');assert.equal(q.calls[0].request.mask,undefined);
reset();q.composeError=true;await e.exports.applyInpaint('n');assert.equal(q.board.nodes[0].data.src,'source');assert.match(q.errors[0][1],/本地合成失败/);assert(q.assets.some(a=>a.src==='output'));assert.equal(q.commits.length,0);
console.log('PASS 模型选择透传、默认/Codex、关闭合成、比例拒绝、失败回退、原始资产及可撤销提交');

