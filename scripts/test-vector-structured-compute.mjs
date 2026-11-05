/** V3 设备选择、无GPU时的实际回退；像素质量分母不变。 */
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {build,out} from './vector-structured-test-utils.mjs';
const bundle=await build({stdin:{contents:"export * from './src/core/vectorRebuild/structured/compute';export {coreBlackMetrics} from './src/core/vectorRebuild/structured/core';",resolveDir:process.cwd()},bundle:true,write:false,format:'esm',platform:'node'});
const file=path.join(out,'v3-compute.mjs');await fs.writeFile(file,bundle.outputFiles[0].text);const api=await import(pathToFileURL(file).href+'?'+Date.now());
const w=13,h=9,labels=Int16Array.from({length:w*h},(_,i)=>i%7===0?-1:i%3),rgba=Uint8ClampedArray.from({length:w*h*4},(_,i)=>i%4===3?i%256:(i*37)%256),palette=[{rgb:[255,255,255]},{rgb:[255,120,20]},{rgb:[0,0,0]}];
const {diff,...expected}=api.coreBlackMetrics(labels,rgba,palette,2,w,h);
for(const mode of ['cpu','auto','gpu']){const result=await api.checkCore(labels,rgba,palette,2,w,h,mode);assert.deepEqual(result.metrics,expected);assert.equal(result.report.device,'CPU');if(mode!=='cpu')assert.match(result.report.reason,/离屏|WebGL/);else assert.equal(result.report.reason,undefined);}
console.log('PASS：CPU显式选择、auto/GPU不可用回退与原因；原核心指标全部一致');
