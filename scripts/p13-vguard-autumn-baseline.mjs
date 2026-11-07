/** 秋日前像沿用固定树；当前结果复用同一源码指纹下规定真实回归的实际产物。 */
import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import {loadApi,backend,cache,out,comparison} from './vector-continuous-gradient-utils.mjs';
const api=await loadApi(true,false,'b5afa6673cbef38b7835831c3c8cd50e74a5c02e'),input=await backend.decode(await fs.readFile('work/build-cache/parts-fixtures/autumn-poster-crop.png'));
const baseline=await api.structuredRedraw({...input,options:{gradient:'auto',layering:'stacked',tolerance:1}},backend),current=JSON.parse(await fs.readFile(path.join(cache,'regressions/test-vector-structure-optimize-real/autumn-after.json'),'utf8'));
const measure=r=>({objects:api.svgStructure(r.svg).paths,anchors:r.metrics.anchors.total,mae:r.metrics.color.maeRGB}),row={baseline:measure(baseline),after:measure(current)};row.gates={objects:row.after.objects<=row.baseline.objects,anchors:row.after.anchors<=row.baseline.anchors,mae:row.after.mae<=row.baseline.mae+1e-9};
await fs.writeFile(path.join(out,'autumn-baseline.json'),JSON.stringify(row,null,2));console.log(JSON.stringify(row));
const a=(await backend.renderToPixels(baseline.svg,input.width,input.height)).rgba,b=(await backend.renderToPixels(current.svg,input.width,input.height)).rgba;await comparison(path.join(out,'autumn-comparison.png'),input,[input.rgba,a,b],['source','b5afa667','final']);assert.ok(Object.values(row.gates).every(Boolean),'秋日不能退步');
