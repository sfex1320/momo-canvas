/** 复用固定未优化几何，独立验收最终守门；不重新分色或拟合前像。 */
import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import {loadApi,backend,cache,out,comparison} from './vector-continuous-gradient-utils.mjs';
const name=process.env.P13_GUARD_CASE??'balloons-gold',file=process.env.P13_GUARD_FILE??'1793900229269_iKXdwk.png';
const api=await loadApi(),before=JSON.parse(await fs.readFile(path.join(cache,name+'-before-result.json'),'utf8')),input=await backend.decode(await fs.readFile(path.join('work/build-cache/parts-fixtures/real-20261106/assets',file))),start=performance.now();
const after=await api.optimizeStructure(before,[],{...input,options:{...before.plan.options,structureOptimize:'auto'}},backend),measure=r=>({objects:api.svgStructure(r.svg).paths,anchors:api.svgStructure(r.svg).anchors,mae:r.metrics.color.maeRGB});
const row={file,options:before.plan.options,before:measure(before),after:measure(after),optimization:{...after.optimization,alternate:undefined},elapsedMs:performance.now()-start};
row.gates={objects:row.after.objects<row.before.objects*.8,anchors:row.after.anchors<row.before.anchors*.8,mae:row.after.mae<=row.before.mae+1};
await fs.writeFile(path.join(out,name+'-current-guard.json'),JSON.stringify(row,null,2));await fs.writeFile(path.join(cache,name+'-current-result.json'),JSON.stringify(after));console.log(JSON.stringify(row));
const a=(await backend.renderToPixels(before.svg,input.width,input.height)).rgba,b=(await backend.renderToPixels(after.svg,input.width,input.height)).rgba;await comparison(path.join(out,name+'-current.png'),input,[input.rgba,a,b],['source','off','final guard']);
assert.ok(Object.values(row.gates).every(Boolean),'气球对象与锚点须明显下降，守住原 MAE 预算');
