/** 相同解码像素和单进程负载；W14 前、固定基线、当前版本依次比较主色阶段。 */
import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {loadApi,backend,cache,out} from './vector-continuous-gradient-utils.mjs';
const versions=process.env.P13_BENCH_VERSIONS?.split(',')??['w9','w14','current'],rows=[];
for(const version of versions){
 process.env.P13_CONTINUOUS_REF=version==='w9'?'61b8c5e3facc76ce11201beb2f62394f6a57d105':'b5afa6673cbef38b7835831c3c8cd50e74a5c02e';
 // 每个包显式固定树引用，在同一进程串行比较，避免版本混用。
 const api=await loadApi(version!=='current',false,process.env.P13_CONTINUOUS_REF);
 for(const [name,file] of [['qihang','1793975966184_gPwZZ1.png'],['arch','1793975561865_P3IlTR.png']]){
  if(process.env.P13_BENCH_FIXTURE&&process.env.P13_BENCH_FIXTURE!==name)continue;
  const input=await backend.decode(await fs.readFile(path.join('work/build-cache/parts-fixtures/real-20261106/assets',file)));
  for(const gradient of process.env.P13_BENCH_GRADIENTS?.split(',')??['off','auto']){const started=performance.now(),palette=api.prepareColorPalette(input.rgba,input.width,input.height,{gradient,layering:'stacked'}),elapsedMs=performance.now()-started;
   const hash=createHash('sha256');hash.update(JSON.stringify(palette.palette));hash.update(palette.labels);for(const coverage of palette.coverages)hash.update(coverage);
   const coverHash=createHash('sha256');for(const coverage of palette.coverages)coverHash.update(coverage);
   const row={version,name,gradient,elapsedMs,hash:hash.digest('hex'),paletteHash:createHash('sha256').update(JSON.stringify(palette.palette)).digest('hex'),labelsHash:createHash('sha256').update(palette.labels).digest('hex'),coverageHash:coverHash.digest('hex'),colors:palette.palette.length,gradients:palette.palette.filter(c=>c.gradient).length};rows.push(row);console.log(JSON.stringify(row));await fs.writeFile(path.join(out,'palette-bench-'+version+'.json'),JSON.stringify({rows},null,2));
   if(process.env.P13_BENCH_PIPELINE==='1'&&version==='current'&&name==='arch'&&gradient==='auto'){
    const start=performance.now(),r=await api.structuredRedraw({...input,options:{gradient:'auto',layering:'stacked',structureOptimize:'auto',tolerance:1}},backend),candidate=api.compactStructuredResult(r,1),svgSha256=createHash('sha256').update(r.svg).digest('hex');
    const pipeline={name,elapsedMs:performance.now()-start,timings:r.timings,optimizationMs:r.optimization?.elapsedMs,objects:api.svgStructure(r.svg).paths,anchors:r.metrics.anchors.total,mae:r.metrics.color.maeRGB,candidateBytes:Buffer.byteLength(JSON.stringify(candidate)),snapshotChars:candidate.optimization?.alternate?.data.length,svgSha256};
    await fs.writeFile(path.join(cache,'quiet-arch.svg'),r.svg);await fs.writeFile(path.join(out,'quiet-pipeline.json'),JSON.stringify(pipeline,null,2));console.log(JSON.stringify({pipeline}));
   }
  }
 }
}
