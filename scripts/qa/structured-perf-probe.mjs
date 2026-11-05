/** T7：只提取真实 duck 的轮廓/候选规模，不并发运行第二组几何拟合基准。 */
import fs from 'node:fs/promises';
import path from 'node:path';
import v8 from 'node:v8';
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {build,backend} from '../vector-structured-test-utils.mjs';
const cache=path.resolve('work/build-cache/structured-perf'),file=path.join(cache,'duck-sources.bin');
if(process.argv.includes('--verify-sources')||!await fs.stat(file).catch(()=>null)){
 const previous=await fs.readFile(file).then(b=>v8.deserialize(b)).catch(()=>null),start=performance.now(),stages=[];
 const bundle=await build({stdin:{contents:"export {structuredRedraw} from './src/core/vectorRebuild/structured/pipeline';",resolveDir:process.cwd()},bundle:true,write:false,format:'esm',platform:'node'});
 const bundleFile=path.join(cache,'probe-pipeline.mjs');await fs.writeFile(bundleFile,bundle.outputFiles[0].text);const api=await import(pathToFileURL(bundleFile).href);
 const input={...await backend.decode(await fs.readFile('work/build-cache/vector-samples/duck-2880.png')),masks:[],options:{tolerance:1}};
 try{await api.structuredRedraw(input,backend,p=>stages.push({...p,ms:performance.now()-start}),undefined,async sources=>{
  if(previous){assert.deepEqual(sources,previous,'真实 duck 全部原始轮廓、笔触与线宽校准必须不变');await fs.writeFile('docs/qa/structured-perf-20261102/duck-source-reuse.json',JSON.stringify({elapsedMs:performance.now()-start,stages,sourceEqual:true},null,2));console.log('PASS：真实 duck 前置绘制源逐字段一致，毫秒',performance.now()-start);}
  else await fs.writeFile(file,v8.serialize(sources));throw Error('probe-stop');
 });}catch(e){if(e.message!=='probe-stop')throw e;}
}
const sources=v8.deserialize(await fs.readFile(file));
const bundle=await build({stdin:{contents:"export {fitPath} from './src/core/vectorRebuild/structured/geometry';",resolveDir:process.cwd()},bundle:true,write:false,format:'esm',platform:'node',plugins:[{name:'只收集候选规模',setup(b){b.onLoad({filter:/[/\\]geometry\.ts$/},async a=>({contents:(await fs.readFile(a.path,'utf8')).replace('    const dp=minimumSegments<Segment>(candidates.length,(u,v)=>{',`    let rejected=0,total=0;for(let v=1;v<candidates.length;v++)for(let u=0;u<v;u++){total++;if(!mayFit(u,v))rejected++;}
    globalThis.__t7Cuts.push({source:globalThis.__t7Source,points:points.length,candidates:candidates.length,total,rejected});
    continue;
    const dp=minimumSegments<Segment>(candidates.length,(u,v)=>{`),loader:'ts'}));}}]});
const moduleFile=path.join(cache,'probe-geometry.mjs');await fs.writeFile(moduleFile,bundle.outputFiles[0].text);const api=await import(pathToFileURL(moduleFile).href);globalThis.__t7Cuts=[];
for(const [partIndex,part] of sources.entries())for(const [geometryIndex,g] of part.geometries.entries()){
 globalThis.__t7Source={part:partIndex,geometry:geometryIndex,role:g.role,points:g.points.length};
 try{api.fitPath(g.points,g.closed,{tolerance:1,bias:.08,sidePolicy:g.role==='face'?'face':'silhouette',materialSide:g.materialSide});}catch(e){if(!/undefined|reading/.test(e.message))throw e;}
}
const rows=globalThis.__t7Cuts;await fs.writeFile('docs/qa/structured-perf-20261102/duck-candidate-scale.json',JSON.stringify({geometries:sources.map(s=>s.geometries.map(g=>g.points.length)),cuts:rows},null,2));
console.log(rows.sort((a,b)=>b.total-a.total).slice(0,8));
