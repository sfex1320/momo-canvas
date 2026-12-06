/** 本地成品的真实收录桥；隔离资产库和画布边界，不运行模型。 */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
const require=createRequire(import.meta.url),{build}=createRequire(require.resolve('vite/package.json'))('esbuild');
const out=resolve(process.env.MOMO_QA_EVIDENCE??'work/build-cache/ux-d/landing-assets');
await mkdir(out,{recursive:true});
const q=globalThis.__landingAssets={};
const stubs={
  './stores/boardStore':'export const useBoard={getState:()=>globalThis.__landingAssets.board};',
  './stores/assetStore':'export const useAssets={getState:()=>globalThis.__landingAssets.assets};',
  './stores/uiStore':'export const pushError=(...args)=>globalThis.__landingAssets.errors.push(args);',
};
const b=await build({entryPoints:['src/core/localEditLandingAssets.ts'],bundle:true,write:false,format:'cjs',platform:'node',plugins:[{name:'边界替身',setup(build){build.onResolve({filter:/.*/},a=>stubs[a.path]?{path:a.path,namespace:'stub'}:undefined);build.onLoad({filter:/.*/,namespace:'stub'},a=>({contents:stubs[a.path],loader:'js'}));}}]});
const m={exports:{}};new Function('module','exports','require',b.outputFiles[0].text)(m,m.exports,require);
const {collectLocalEditLanding}=m.exports,checks=[];
function setup(){q.calls=[];q.errors=[];q.board={activeId:'b',boards:{b:{}},nodes:[{id:'one',type:'image',data:{src:'png-a'}},{id:'two',type:'image',data:{src:'png-b'}}],updateData(id,patch){this.nodes=this.nodes.map(n=>n.id===id?{...n,data:{...n.data,...patch}}:n);}};q.assets={collect:async(input,guard)=>{guard.assertCurrent();q.calls.push(input);return{id:'asset',...input};}};}
const options=()=>({boardId:'b',operation:'拆件组装',source:'春日海报',groupId:'parts-assembly-b-job',outputs:[{nodeId:'one',src:'png-a',slot:'part-a',name:'主图'},{nodeId:'two',src:'png-b',slot:'part-b::text::line-1',name:'标题'}]});
async function test(name,run){await run();checks.push(name);console.log('PASS '+name);}
await test('组装成员成组、稳定槽位、首张封面、实际操作标签及来源与画布归属',async()=>{setup();await collectLocalEditLanding(options());assert.equal(q.calls.length,2);for(const input of q.calls){assert.equal(input.kind,'image');assert.equal(input.boardId,'b');assert.equal(input.model,'拆件组装');assert.equal(input.deduplicate,true);assert.match(input.prompt,/春日海报 · 拆件组装/);assert.equal(input.group.groupId,'parts-assembly-b-job');}assert.equal(q.calls[0].group.groupSlot,'part-a');assert.equal(q.calls[1].group.groupSlot,'part-b::text::line-1');assert.equal(q.calls[0].group.groupCover,true);assert.equal(q.calls[1].group.groupCover,false);assert.match(q.board.nodes[0].data.reportDetail,/已存入资产库/);});
await test('重做同一组装沿用相同分组与槽位交给资产库替换',async()=>{setup();await collectLocalEditLanding(options());const first=q.calls.map(x=>x.group);q.board.nodes[0].data.src='png-new';const next=options();next.outputs[0].src='png-new';await collectLocalEditLanding(next);assert.deepEqual(q.calls.slice(2).map(x=>x.group),first);});
await test('取消与所有权拦截前不收录，也不产生收录失败提示',async()=>{setup();await collectLocalEditLanding({...options(),assertCurrent:()=>{throw new DOMException('已取消','AbortError');}});assert.equal(q.calls.length,0);assert.equal(q.errors.length,0);q.board.nodes[0].data.src='changed';await collectLocalEditLanding({...options(),outputs:[options().outputs[0]]});assert.equal(q.calls.length,0);});
await test('资产库收录失败不影响成品，写现有错误通道',async()=>{setup();q.assets.collect=async()=>{throw Error('磁盘空间不足');};await collectLocalEditLanding(options());assert.equal(q.board.nodes[0].data.src,'png-a');assert.equal(q.errors.length,2);assert.match(q.errors[0][1],/成品已完成.*磁盘空间不足/);assert.equal(q.board.nodes[0].data.reportDetail,undefined);});
await test('写盘期间变更结果时不发布旧成品或成功提示',async()=>{setup();q.assets.collect=async(input,guard)=>{q.board.nodes[0].data.src='changed';guard.assertCurrent();};await collectLocalEditLanding({...options(),outputs:[options().outputs[0]]});assert.equal(q.errors.length,0);assert.equal(q.board.nodes[0].data.reportDetail,undefined);});
await test('单张矢量重建位图使用实际操作标签，不虚构分组',async()=>{setup();await collectLocalEditLanding({boardId:'b',operation:'矢量重建',source:'春日海报',outputs:[{nodeId:'one',src:'png-a'}]});assert.equal(q.calls.length,1);assert.equal(q.calls[0].group,undefined);assert.equal(q.calls[0].model,'矢量重建');assert.equal(q.calls[0].nodeId,'one');});
for(const [type,data] of [['enhanceLocal',{result:'png-a'}],['imageGen',{results:['other','png-a'],picked:1}]])await test(`矢量原位替换 ${type} 按统一主图读取成功收录`,async()=>{setup();q.board.nodes[0]={id:'one',type,data};await collectLocalEditLanding({boardId:'b',operation:'矢量重建',source:'春日海报',outputs:[{nodeId:'one',src:'png-a'}]});assert.equal(q.calls.length,1);assert.equal(q.calls[0].src,'png-a');assert.match(q.board.nodes[0].data.reportDetail,/已存入资产库/);});
// 运行真实 assembleParts，像素准备已经完成的分支不需要浏览器或全幅渲染。
const assemblyStubs={
  ...stubs,
  './stores/boardStore':'export const useBoard={getState:()=>globalThis.__landingAssets.board,setState:patch=>Object.assign(globalThis.__landingAssets.board,patch)};',
  './nodeEdit':'export const nodeMainImage=n=>n?.data.src;',
  './quickElements':'export const quickElementsBusy=()=>false;',
  './quickElementRules':'export const quickElementReady=()=>true;export const quickElementTextOnly=()=>false;export const quickElementPixelBox=()=>{};',
  './imagePixels':'export const imagePng=async src=>src;',
  './partsPixelClient':'export const runPartsPixelTask=()=>{throw Error("不应重新计算像素")};export const retainPartsPixelSheet=()=>()=>{};',
  './partsAssemble':'export const placementFor=()=>{};',
  './layerGeometry':'export const layerOutputSize=()=>({width:400,height:300});export const layerRect=()=>{};',
  './layering':'export const composePositionedLayers=()=>{throw Error("收录不得额外合成全幅图片")};export const layeredPsdBytes=()=>{};export const exportPhotoshopTiff=()=>{};',
  './utils':'export const isTauri=false;export const dataUrlToBytes=()=>{};export const sanitizeFilename=x=>x;export const uid=()=>String(++globalThis.__landingAssets.sequence);',
  './productionTools':'export const productionPrefs=()=>{};export const productionRun=()=>{};',
  './partsTextLayout':'export const partBitmapSrc=i=>i.result.src;export const partTextState=i=>i.textConversion;export const partTextActive=()=>false;export const preparePartText=()=>{};export const cachePartTextRendered=(a)=>a;',
  './partsFontMatch':'export const partFontIsOpen=()=>false;export const partFontDisplayName=x=>x;export const partFontFallback=()=>{};export const partFontBaseFamily=x=>x;',
  './services/assetFiles':'export const assetsDir=async()=>"G:/synthetic";',
  './stores/uiStore':'export const pushError=(...args)=>globalThis.__landingAssets.errors.push(args);export const toast=()=>{};',
  './services/posterLocal':'export const posterFonts=async()=>[];',
  './partsVector':'export const partMember=()=>{};export const readPartVector=()=>undefined;export const buildPartsSvg=()=>{};',
};
const assemblyBundle=await build({stdin:{contents:"export {assembleParts} from './src/core/partsAssembly';",resolveDir:process.cwd()},bundle:true,write:false,format:'cjs',platform:'node',plugins:[{name:'组装边界替身',setup(build){build.onResolve({filter:/.*/},a=>assemblyStubs[a.path]?{path:a.path,namespace:'assembly-stub'}:undefined);build.onLoad({filter:/.*/,namespace:'assembly-stub'},a=>({contents:assemblyStubs[a.path],loader:'js'}));}}]});
const assemblyModule={exports:{}};new Function('module','exports','require',assemblyBundle.outputFiles[0].text)(assemblyModule,assemblyModule.exports,require);
await test('真实组装提交后收录，重复组装复用成员槽位，草稿守卫拒绝不收录',async()=>{
  setup();q.sequence=0;q.board.snapshot=()=>{};q.board.edges=[];
  const input={id:'job',boardId:'b',sourceNodeId:'source',sourceSrc:'source-png',sourceSize:{width:400,height:300},revision:1,assembly:{outputScale:1,background:'transparent',fingerprint:''},items:['a','b'].map((id,n)=>({id,name:'部件'+id,selected:true,status:'done',box:[n*.5,0,.5,1],placement:{box:[n*.5,0,.5,1],fit:'contain',deviation:0},result:{src:'png-'+id,width:200,height:300,method:'redraw'}}))};
  q.board.nodes=[{id:'source',type:'image',position:{x:0,y:0},data:{src:input.sourceSrc,name:'春日海报',quickElementJob:input}}];
  const assembled=await assemblyModule.exports.assembleParts(input,{},input);
  assert.equal(q.calls.length,2);assert.equal(q.board.nodes.filter(n=>n.parentId===assembled.assembly.groupId).length,2);
  assert.equal(q.calls[0].group.groupSlot,'a');assert.equal(q.calls[1].group.groupSlot,'b');
  const before=q.calls.map(c=>[c.nodeId,c.group.groupId,c.group.groupSlot]);
  const again=await assemblyModule.exports.assembleParts(assembled,{},assembled);
  assert.deepEqual(q.calls.slice(2).map(c=>[c.nodeId,c.group.groupId,c.group.groupSlot]),before);
  await assert.rejects(assemblyModule.exports.assembleParts(input,{},input),/草稿已变化/);
  assert.equal(q.calls.length,4);assert.equal(again.revision,3);assert.deepEqual(q.errors,[]);
});
await writeFile(join(out,'results.json'),JSON.stringify({exitCode:0,checks},null,2));
