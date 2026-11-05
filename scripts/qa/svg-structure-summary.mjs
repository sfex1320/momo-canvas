/** 汇总最终原图/独立渲染/标准库XML证据，不重新拟合、不改质量分母。 */
import fs from 'node:fs/promises';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {backend,loadCore,build} from '../vector-structured-test-utils.mjs';
const v3=process.argv.includes('--v3'),v2dir='docs/qa/svg-structure-20261103',dir=v3?'docs/qa/structured-speed-20261103':v2dir,api=await loadCore(),rows=[];
let finalExport;
if(process.argv.includes('--refresh-svg')){
 const result=await build({entryPoints:['src/core/vectorRebuild/structuredCandidate.ts'],bundle:true,write:false,format:'esm',platform:'node'}),file=path.resolve('work/build-cache/svg-structure/final-export.mjs');
 await fs.writeFile(file,result.outputFiles[0].text);finalExport=await import(pathToFileURL(file).href+'?'+Date.now());
}
const before=JSON.parse(await fs.readFile(`${v2dir}/before-metrics.json`,'utf8'));
for(const item of before){
 const {id,width:w,height:h}=item,name=id.replace(/-(cpu|mask)$/,''),file=name.startsWith('duck')?`work/build-cache/vector-samples/${name}.png`:`转矢量测试/画板 ${name.slice(-1)}.png`;
 const source=await backend.decode(await fs.readFile(file)),pur=api.purify(source.rgba,w,h),black=pur.palette.length-1;
 const mask=Uint8Array.from({length:w*h},(_,i)=>source.rgba[i*4+3]>=128?1:0),edge=api.distanceTransform(mask,w,h),ink=api.distanceTransform(Uint8Array.from(pur.labels,c=>c===black?0:1),w,h,false);
 const result={id,width:w,height:h};
 for(const phase of ['before','after']){
  const base=v3&&phase==='before'?`${v2dir}/${id}-after`:`${dir}/${id}-${phase}`,svgFile=base+'.svg';let svg=await fs.readFile(svgFile,'utf8');
  if(finalExport&&phase==='after'){
   const candidate=finalExport.validateStructured(JSON.parse(await fs.readFile(`work/build-cache/svg-structure/${id}-after-candidate.json`,'utf8'))),current=finalExport.structuredSvg(candidate,w,h);
   assert.deepEqual((await backend.renderToPixels(current,w,h)).rgba,(await backend.renderToPixels(svg,w,h)).rgba,'最终命名序列化只能改结构，不能改已验证像素');
   svg=current;await fs.writeFile(svgFile,svg);
  }
  const pixels=await backend.renderToPixels(svg,w,h),png=await backend.decode(await fs.readFile(base+'.png'));
  assert.deepEqual(pixels.rgba,png.rgba,'证据 PNG 必须与对应 SVG 独立重渲染逐像素相同');
  const metrics=phase==='before'&&!v3?item:JSON.parse(await fs.readFile(base+'-metrics.json','utf8'));
  let band=0,dark=0,maeBlack=0,maeAlpha=0;
  for(let i=0;i<w*h;i++){
   const k=i*4,a=source.rgba[k+3]/255,b=pixels.rgba[k+3]/255;
   if(pur.labels[i]===0&&edge[i]<=Math.max(3,w/192)&&source.rgba[k+3]>=200&&Math.min(...source.rgba.subarray(k,k+3))>235&&ink[i]>1){band++;if(pixels.rgba[k+3]>=128&&Math.max(...pixels.rgba.subarray(k,k+3))<100)dark++;}
   maeAlpha+=Math.abs(source.rgba[k+3]-pixels.rgba[k+3]);for(let c=0;c<3;c++)maeBlack+=Math.abs(source.rgba[k+c]*a-pixels.rgba[k+c]*b);
  }
  const xml=spawnSync('C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/python/python.exe',['scripts/qa/svg-structure-xml.py',path.resolve(svgFile),...(phase==='before'?['--baseline']:[])],{encoding:'utf8',env:process.env});assert.equal(xml.status,0,xml.stdout+xml.stderr);
  result[phase]={coreMissing:metrics.core.coreMissingBlackPixels,coreExtra:metrics.core.coreExtraBlackPixels,maeWhite:metrics.mae,maeBlack:maeBlack/(w*h*3),maeAlpha:maeAlpha/(w*h),ringPixels:band,ringBlack:dark,ringBlackRatio:dark/(band||1),...JSON.parse(xml.stdout)};
 }
 for(const key of ['coreMissing','coreExtra','maeWhite','maeBlack','maeAlpha'])assert.ok(result.after[key]<=result.before[key]+1e-9,`${id} ${key} 不得回退`);
 assert.equal(result.after.topology.crossElementCompoundPaths,0);
 if(name.startsWith('duck'))assert.equal(result.after.ringBlack,0);
 rows.push(result);console.log(id,JSON.stringify(result));
}
await fs.writeFile(`${dir}/summary.json`,JSON.stringify(rows,null,2));
console.log(`PASS：${rows.length} 个原尺寸双路线样本，独立XML与黑白衬底RGB质量门；Alpha差异单列报告`);
