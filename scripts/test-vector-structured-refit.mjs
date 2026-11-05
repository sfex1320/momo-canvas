import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {build,out,backend} from './vector-structured-test-utils.mjs';
import {loadInput} from './test-vector-structured-parity.mjs';
const bundle=await build({stdin:{contents:"export * from './src/core/vectorRebuild/structured/refit';export * from './src/core/vectorRebuild/structuredCandidate';",resolveDir:process.cwd()},bundle:true,write:false,format:'esm',platform:'node'});
const file=path.join(out,'refit-contract.mjs');await fs.writeFile(file,bundle.outputFiles[0].text);
const api=await import(pathToFileURL(file).href+'?'+Date.now());
assert.equal(api.pointSliderTolerance(0),3);assert.equal(api.pointSliderTolerance(100),.3);
for(let i=1;i<=100;i++){
 assert.ok(api.pointSliderTolerance(i)<api.pointSliderTolerance(i-1));
 const a=api.smoothingParameters(i-1),b=api.smoothingParameters(i);
 assert.ok(b.cornerTurn>=a.cornerTurn&&b.cornerWindowPx>=a.cornerWindowPx&&b.smoothingWeight>=a.smoothingWeight);
}
assert.deepEqual(api.smoothingParameters(50),{cornerTurn:55,cornerWindowPx:4.8,smoothingWeight:.03});
console.log('PASS：点数容差反向单调、平滑参数正向单调、50保持现有参数');
const input=await loadInput('画板 1'),sessions=new api.StructuredRefitSessions();
const base=await sessions.run('board1',input,backend),candidate=api.compactStructuredResult(base,1);
candidate.replay=await api.createReplay(base,input.masks);
await fs.writeFile(path.resolve('work/build-cache/tmp/m1-base.json'),JSON.stringify({base,candidate}));
assert.deepEqual(api.replayMasks(candidate,input.width,input.height),input.masks);
const selected=['手（右）','鞋（左）','文字'].map(name=>{const p=candidate.parts.find(p=>p.name===name);assert.ok(p,name);return p;}),rows=[];
for(const p of selected)for(const smoothing of [0,50,100])for(const slider of [0,25,50,75,100]){
 const adjustment={tolerance:api.pointSliderTolerance(slider),smoothing};
 const r=await sessions.refit('board1',candidate,{[p.id]:adjustment},backend),part=r.parts[0],m=r.candidate.refitMetrics[p.id];
 const row={part:p.name,id:p.id,slider,...adjustment,anchors:part.anchors,corners:part.paths.flatMap(p=>(p.subpaths.length?p.subpaths:[p]).flatMap(p=>p.anchors)).filter(a=>a[2]!==null).length,...m,missingRatio:m.coreMissing/(m.coreBlackPixels||1),extraRatio:m.coreExtra/(m.coreColorPixels||1),elapsedMs:r.elapsedMs};rows.push(row);console.log(JSON.stringify(row));
 await fs.writeFile(path.resolve('work/build-cache/vr-m1-data.json'),JSON.stringify(rows,null,2));
 assert.equal(api.structuredSvg(api.validateStructured(JSON.parse(JSON.stringify(r.candidate))),input.width,input.height),r.svg);
}
for(const p of selected){
 for(const smooth of [0,50,100]){const group=rows.filter(r=>r.id===p.id&&r.smoothing===smooth);for(let i=1;i<group.length;i++)assert.ok(group[i].anchors>=group[i-1].anchors,`${p.name} 点数不减少：${JSON.stringify(group)}`);}
 for(const slider of [0,25,50,75,100]){const group=rows.filter(r=>r.id===p.id&&r.slider===slider);for(let i=1;i<group.length;i++)assert.ok(group[i].corners<=group[i-1].corners,`${p.name} 转角不增加：${JSON.stringify(group)}`);}
}
const hand=selected[0],patch={[hand.id]:{tolerance:2.325,smoothing:100}},edited=await sessions.refit('board1',candidate,patch,backend);
const cold=new api.StructuredRefitSessions(),replayed=await cold.refit('board1',candidate,patch,backend,undefined,input);assert.equal(edited.svg,replayed.svg,'缓存缺失逐字节一致');
assert.equal((await new api.StructuredRefitSessions().refit('reopened',edited.candidate,{[hand.id]:{tolerance:1,smoothing:50}},backend,undefined,input)).svg,api.structuredSvg(candidate,input.width,input.height),'回开已调节草稿再恢复默认');
const bad=structuredClone(candidate);bad.replay.fingerprint='a'.repeat(64);await assert.rejects(()=>new api.StructuredRefitSessions().refit('bad',bad,patch,backend,undefined,input),/逐字节核验失败/);
for(const adjustment of [{tolerance:.29,smoothing:50},{tolerance:3.1,smoothing:50},{tolerance:1,smoothing:101},{tolerance:1,smoothing:NaN},{tolerance:1,smoothing:50,unknown:1}])assert.throws(()=>api.validateStructured({...candidate,adjustments:{[hand.id]:adjustment}}),/无效/);
assert.throws(()=>api.validateStructured({...candidate,adjustments:{missing:{tolerance:1,smoothing:50}}}),/部件不存在/);
const h={past:[],future:[]},applied=api.commitPartRefit(candidate,edited.candidate,h),moved=api.commitPartMove(applied,hand.id,[5,8],h),renamed=api.renameStructuredPart(moved,hand.id,'手部校对',h);
assert.deepEqual(api.travelPartMove(renamed,h,'undo'),moved);assert.deepEqual(api.travelPartMove(moved,h,'undo'),applied);assert.deepEqual(api.travelPartMove(applied,h,'undo'),candidate);assert.deepEqual(api.travelPartMove(candidate,h,'redo'),applied);
await sessions.run('second',input,backend);await sessions.run('third',input,backend);assert.equal(sessions.size,2);assert.equal(sessions.has('board1'),false);
console.log('PASS：45组真实部件单调性、单侧保护、缓存重建逐字节核验及拒绝、严格校验与持久化、共用撤销重做、最近2候选');
