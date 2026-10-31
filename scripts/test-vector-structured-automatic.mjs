/** 不提供任何人工校对的真实三图基线；报告差异，不把自动质量伪装成原型对齐。 */
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {loadInput,names,requireEvidence} from './test-vector-structured-parity.mjs';
import {backend,loadCore,out} from './vector-structured-test-utils.mjs';
await requireEvidence();
const api=await loadCore(),rows=[],evidence=path.resolve(process.env.VECTOR_STRUCTURED_EVIDENCE_DIR??'work/vector-quality');
const automatic=path.join(out,'automatic');await fs.mkdir(automatic,{recursive:true});
for(const name of names){
  const input=await loadInput(name,{corrections:false});assert.equal(input.structureCorrections,undefined);
  const reference=JSON.parse(await fs.readFile(path.join(evidence,'p2/out',name,'plan.json'),'utf8'));
  const referenceMetrics=JSON.parse(await fs.readFile(path.join(evidence,'p2/out',name,'metrics.json'),'utf8'));
  const result=await api.structuredRedraw(input,backend);
  assert.equal(result.plan.structureCorrections,undefined);
  assert.ok(result.plan.parts.every(p=>p.semanticNotes.every(n=>!n.includes('人工校对'))));
  const partAnchors=result.parts.map(p=>{const r=reference.parts.find(q=>q.id===p.id),referenceAnchors=r?.paths.reduce((n,q)=>n+q.anchors.length,0)??0;return {id:p.id,part:p.name,anchors:p.anchors,referenceAnchors,delta:p.anchors-referenceAnchors};});
  const referenceLaces=reference.parts.flatMap(p=>p.paths).filter(p=>p.role==='lace').length;
  const row={name,corrections:0,parts:result.parts.length,anchors:result.metrics.anchors.total,referenceAnchors:referenceMetrics.anchors.total,anchorDelta:result.metrics.anchors.total-referenceMetrics.anchors.total,partAnchors,shoelaceStrokes:result.metrics.shoelaceStrokes,referenceLaces,laceDelta:result.metrics.shoelaceStrokes-referenceLaces,core:result.metrics.core,referenceCore:referenceMetrics.core,missingCompletion:result.plan.parts.flatMap(p=>p.semanticNotes.filter(n=>n.startsWith('未补全')).map(note=>({id:p.id,note}))),mae:result.metrics.color.maeRGB,referenceMae:referenceMetrics.color.maeRGB,maeDelta:result.metrics.color.maeRGB-referenceMetrics.color.maeRGB,timings:result.timings};
  for(const number of [row.anchors,row.mae,row.core.coreMissingBlackRatio,row.core.coreExtraBlackRatio])assert.ok(Number.isFinite(number));
  rows.push(row);console.log(JSON.stringify(row));await fs.writeFile(path.join(automatic,`${name}-result.json`),JSON.stringify(result));
}
await fs.writeFile(path.join(out,'automatic.json'),JSON.stringify(rows,null,2));
console.table(rows.map(r=>({图:r.name,人工校对:r.corrections,锚点:r.anchors,锚点差:r.anchorDelta,鞋带:r.shoelaceStrokes,鞋带差:r.laceDelta,漏黑:r.core.coreMissingBlackRatio,多黑:r.core.coreExtraBlackRatio,MAE:r.mae,MAE差:r.maeDelta,秒:r.timings.total/1000})));
console.log('PASS：三图纯自动基线已运行并输出数字（质量差异如实保留，不要求与原型一致）');
