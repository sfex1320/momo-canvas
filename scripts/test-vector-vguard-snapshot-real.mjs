/** 大气球真实快照：守住原文字/5MB限制，往返仍使用原 SVG 绘制字节。 */
import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import {loadApi,cache,out} from './vector-continuous-gradient-utils.mjs';
const api=await loadApi(),rows=[];
for(const name of ['balloons-gold','balloons']){
 const before=JSON.parse(await fs.readFile(path.join(cache,name+'-before-result.json'),'utf8')),after=JSON.parse(await fs.readFile(path.join(cache,name+'-current-result.json'),'utf8'));
 after.optimization.alternate=await api.buildOptimizationSnapshot(before,undefined,1);
 const compact=api.compactStructuredResult(after,1),restored=await api.switchStructureOptimization(compact,'before'),original=api.compactStructuredResult(before,1);
 assert.equal(api.structuredSvg(restored,before.plan.width,before.plan.height),api.structuredSvg(original,before.plan.width,before.plan.height),'精简元数据不得改变原稿绘制字节');
 const row={name,candidateBytes:Buffer.byteLength(JSON.stringify(compact)),snapshotChars:after.optimization.alternate.data.length,snapshotRawBytes:after.optimization.alternate.rawBytes,paintByteEqual:true};assert.ok(row.snapshotChars<2_000_000);assert.ok(row.candidateBytes<=api.STRUCTURED_CANDIDATE_LIMIT);rows.push(row);
 await fs.writeFile(path.join(cache,name+'-current-result.json'),JSON.stringify(after));const evidence=path.join(out,name+'-current-guard.json'),r=JSON.parse(await fs.readFile(evidence,'utf8'));Object.assign(r,row,{candidateValidated:true});await fs.writeFile(evidence,JSON.stringify(r,null,2));console.log(JSON.stringify(row));
}
await fs.writeFile(path.join(out,'snapshot-real-results.json'),JSON.stringify({rows},null,2));
