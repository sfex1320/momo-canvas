/** 联结拟合前后实测；旧实现仅通过bundle加载钩子装入，不覆盖产品源码。 */
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {build,loadCore,backend,out} from './vector-structured-test-utils.mjs';
import {loadInput} from './test-vector-structured-parity.mjs';
const current=await loadCore();
const source=await fs.readFile('src/core/vectorRebuild/structured/occlusion.ts','utf8');
// I3a唯一差别：联结黑边和白芯固定0.3px；隐藏补全保持原值。
const before=source.replace('const rimPaths=contours(rim,w,h).map(points=>fitPath(points,true,{tolerance,','const rimPaths=contours(rim,w,h).map(points=>fitPath(points,true,{tolerance:.3,').replace('const rimFacePaths=contours(rimFace,w,h).map(points=>fitPath(points,true,{tolerance,','const rimFacePaths=contours(rimFace,w,h).map(points=>fitPath(points,true,{tolerance:.3,');
assert.notEqual(source,before);
const bundle=await build({stdin:{contents:"export {structuredRedraw} from './src/core/vectorRebuild/structured/pipeline';",resolveDir:process.cwd()},bundle:true,write:false,format:'esm',platform:'node',plugins:[{name:'i3a-joint-baseline',setup(b){b.onLoad({filter:/structured[\\/]occlusion\.ts$/},()=>({contents:before,loader:'ts'}));}}]});
const file=path.join(out,'i3a-joint-baseline.mjs');await fs.writeFile(file,bundle.outputFiles[0].text);const previous=await import(pathToFileURL(file).href+'?'+Date.now());
const rows=[];
for(const [name,corrections] of [['画板 1',false],['画板 1',true],['画板 2',false],['画板 3',false]]){
 const input=await loadInput(name,{corrections});const old=await previous.structuredRedraw(input,backend),next=await current.structuredRedraw(input,backend);
 const partRows=next.plan.parts.map(p=>{const q=old.plan.parts.find(q=>q.id===p.id),joint=r=>r.paths.filter(p=>p.role.startsWith('joint-')).reduce((n,p)=>n+p.anchors.length,0),total=r=>r.paths.reduce((n,p)=>n+p.anchors.length,0);assert.deepEqual(p.paths.filter(p=>!p.role.startsWith('joint-')),q.paths.filter(p=>!p.role.startsWith('joint-')),'只能修改联结路径');return {id:p.id,part:p.part,before:total(q),after:total(p),jointBefore:joint(q),jointAfter:joint(p)};});
 const metrics=r=>({coreMissing:r.metrics.core.coreMissingBlackRatio,coreExtra:r.metrics.core.coreExtraBlackRatio,missingPixels:r.metrics.core.coreMissingBlackPixels,extraPixels:r.metrics.core.coreExtraBlackPixels,mae:r.metrics.color.maeRGB});
 const a=metrics(old),b=metrics(next);assert.ok(b.coreMissing<=.005);assert.ok(b.coreExtra<=.005);assert.ok(b.mae-a.mae<=.05);
 for(const p of next.plan.parts.flatMap(p=>p.paths).filter(p=>p.role.startsWith('joint-')))assert.ok(p.sidedDeviation[p.role==='joint-face'?'outward':'inward']<=.300001);
 const row={name,corrections,before:a,after:b,maeDelta:b.mae-a.mae,parts:partRows};rows.push(row);console.log(JSON.stringify(row));
}
await fs.mkdir(out,{recursive:true});await fs.writeFile(path.join(out,'i3b-joints.json'),JSON.stringify(rows,null,2));
console.log('PASS：四组联结拟合前后点数与核心漏黑/多黑/MAE；非联结几何逐字段不变');
