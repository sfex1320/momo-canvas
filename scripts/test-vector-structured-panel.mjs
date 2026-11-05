import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {build,loadCore,backend,out} from './vector-structured-test-utils.mjs';
const bundle=await build({stdin:{contents:"export * from './src/core/vectorRebuild/structuredCandidate';export {asVectorRebuildDraft,normalizeVectorCandidate,VECTOR_REBUILD_ENGINES} from './src/core/vectorRebuild/draft';export {candidateSupportsMove} from './src/modules/canvas/vectorStageView';",resolveDir:process.cwd()},bundle:true,write:false,format:'esm',platform:'node'});
const file=path.join(out,'panel-contract.mjs');await fs.writeFile(file,bundle.outputFiles[0].text);
const api=await import(pathToFileURL(file).href+'?'+Date.now());
const core=await loadCore(),rgba=new Uint8ClampedArray(32*32*4).fill(255);
for(let y=6;y<26;y++)for(let x=8;x<24;x++){const i=(y*32+x)*4;rgba[i]=rgba[i+1]=rgba[i+2]=0;}
const result=await core.structuredRedraw({width:32,height:32,rgba,options:{tolerance:1}},backend);
const structured=api.compactStructuredResult(result,1),svg=api.structuredSvg(structured,32,32);
assert.deepEqual((await backend.renderToPixels(svg,32,32)).rgba,(await backend.renderToPixels(result.svg,32,32)).rgba,'面板分层序列化必须保留核心绘制像素');
assert.ok(structured.parts.length);assert.ok(structured.parts.every(p=>!p.semantic));
assert.equal(api.structuredSvg(api.validateStructured(JSON.parse(JSON.stringify(structured))),32,32),svg);
for(const mutate of [s=>s.unknown=true,s=>s.parts[0].unknown=1,s=>s.options.tolerance=2,s=>s.corrections.push({x:1}),s=>s.offsets.bad=[1,2],s=>s.parts[0].paints[0].d='M0,0<script>',s=>s.metrics.anchors=-1]){
 const bad=structuredClone(structured);mutate(bad);assert.throws(()=>api.validateStructured(bad),/结构化/);
}
const id=structured.parts[0].id,history={past:[],future:[]};
const moved=api.commitPartMove(structured,id,[12,5],history);
assert.deepEqual(api.validateStructured(JSON.parse(JSON.stringify(moved))).offsets[id],[12,5]);
const movedSvg=api.structuredSvg(moved,32,32);
assert.doesNotMatch(movedSvg,/transform=/,'导出偏移展开为绝对坐标');
const expectedSvg=svg.replace(`data-part-id="${id}"`,`transform="translate(12 5)" data-part-id="${id}"`);
assert.deepEqual((await backend.renderToPixels(movedSvg,64,64)).rgba,(await backend.renderToPixels(expectedSvg,64,64)).rgba,'展开偏移与独立 SVG 渲染器 translate(12 5) 逐像素一致');
const undone=api.travelPartMove(moved,history,'undo');assert.deepEqual(undone.offsets,{});
const redone=api.travelPartMove(undone,history,'redo');assert.deepEqual(redone.offsets[id],[12,5]);
assert.equal(api.structuredSvg(redone,32,32),api.structuredSvg(api.validateStructured(JSON.parse(JSON.stringify(redone))),32,32));
assert.match(api.structuredMarkdown(structured),/待复核/);
console.log('PASS：真实无掩码几何回退、严格坏数据拒绝、SVG保存回开逐字节一致、移动持久化及撤销重做');

assert.ok(api.VECTOR_REBUILD_ENGINES.includes('structured-redraw'));
assert.equal(api.candidateSupportsMove({engine:'structured-redraw'}),true);
const source={src:'data:image/png;base64,AA==',hash:'a'.repeat(64),width:32,height:32,revision:1};
const candidate={id:'structured-test',engine:'structured-redraw',svg,structured,engineVersion:'i3',preview:'preview',previewHash:'b'.repeat(64),width:32,height:32,elapsedMs:1,objects:[],objectsTruncated:false,quality:{status:'NEEDS_REVIEW',profile:'structured-redraw',issues:[]}};
const draft={schemaVersion:1,id:'draft-test',nodeId:'node',boardId:'board',source,config:{engine:'structured-redraw',protectDetails:false,tolerance:1,lockedPalette:[]},candidates:[candidate],selectedCandidateId:candidate.id,selectedObjectIds:[],protectedRegions:[],execution:'done',attachment:'draft',operationRevision:0};
assert.equal(api.asVectorRebuildDraft(JSON.parse(JSON.stringify(draft))).candidates[0].svg,svg);
const bad=structuredClone(draft);bad.candidates[0].structured.parts[0].bad=true;assert.throws(()=>api.asVectorRebuildDraft(bad),/结构化/);
const oversized={...candidate,preview:'a'.repeat(5*1024*1024)};assert.throws(()=>api.normalizeVectorCandidate(oversized,source),/5MB/);
const getter={};Object.defineProperty(getter,'x',{get(){throw Error('不应执行访问器');},enumerable:true});assert.throws(()=>api.validateStructured(getter),/访问器/);
console.log('PASS：新引擎类型/草稿严格校验、5MB单候选预算、损坏字段带原因拒绝');
