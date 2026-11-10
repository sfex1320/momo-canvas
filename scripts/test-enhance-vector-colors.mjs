/** U7：八图颜色提醒标定。完整矢量诊断可很慢，绝不用于用户运行预检。 */
import fs from 'node:fs/promises';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
const cache=path.resolve(process.env.MOMO_QA_CACHE??'work/build-cache/qa/enhance-vector-colors');
await fs.mkdir(cache,{recursive:true});if(process.env.MOMO_QA_EVIDENCE)await fs.mkdir(process.env.MOMO_QA_EVIDENCE,{recursive:true});
for(const key of ['TEMP','TMP','TMPDIR'])process.env[key]=cache;
process.env.MOMO_QA_CACHE=cache;
const {build,backend}=await import('./vector-structured-test-utils.mjs');
const bundled=await build({stdin:{contents:"export {structuredRedraw} from './src/core/vectorRebuild/structured/pipeline';export {vectorColorShift,VECTOR_UPSCALE_COLOR_SHIFT_LIMITS} from './src/core/enhanceVector';",resolveDir:process.cwd()},bundle:true,write:false,format:'esm',platform:'node'});
const file=path.join(cache,'colors.mjs');await fs.writeFile(file,bundled.outputFiles[0].text);
const {structuredRedraw,vectorColorShift,VECTOR_UPSCALE_COLOR_SHIFT_LIMITS:limits}=await import(pathToFileURL(file).href);
const cases=[['画板1','转矢量测试/画板 1.png'],['画板2','转矢量测试/画板 2.png'],['画板3','转矢量测试/画板 3.png'],['秋日海报','work/build-cache/parts-fixtures/autumn-poster-crop.png'],['总稿1024','work/build-cache/p14/upscale-fixtures/10-sheet-1024.jpg'],['火星','work/build-cache/p14/upscale-fixtures/03-mars.png'],['地铁','work/build-cache/p14/upscale-fixtures/02-subway512.png'],['跳伞','work/build-cache/p14/upscale-fixtures/06-skydive.png']];
const rows=[];
for(const [name,file] of cases){
 const source=await backend.decode(await fs.readFile(file)),saved=path.resolve(cache,'fixtures',name+'.svg');
 let svg=await fs.readFile(saved,'utf8').catch(()=>null),origin='本轮原图完整矢量结果复用',failure;
 const started=performance.now();
 if(!svg){
  console.log('完整诊断开始：'+name);let firstSvg;
  try {svg=(await structuredRedraw({...source,options:{tolerance:1,gradient:'auto',layering:'stacked',structureOptimize:'auto',partEngine:'geometry',computeDevice:'cpu'}},{...backend,async renderToPixels(svg,w,h){firstSvg??=svg;return backend.renderToPixels(svg,w,h);}})).svg;origin='本轮完整原图结构化诊断';}
  catch(e){if(!/20MB/.test(e.message))throw e;svg=firstSvg;failure=e.message;origin='超结构预算的未优化诊断，非可交付结果';}
 }
 assert.ok(svg,'诊断须真实生成 SVG，不能伪造缺失指标');
 const rendered=await backend.renderToPixels(svg,source.width,source.height),metrics=vectorColorShift(source,rendered);
 const row={name,width:source.width,height:source.height,origin,failure,svgSha256:createHash('sha256').update(svg).digest('hex'),...metrics,elapsedMs:performance.now()-started};rows.push(row);console.log(JSON.stringify(row));
 if(name==='秋日海报')assert.equal(metrics.warning,true,'必须发现复核指出的秋日大面积色偏');
 if(['画板1','画板2','画板3'].includes(name))assert.equal(metrics.warning,false,'干净线稿不应提示大面积色偏');
 await fs.writeFile(path.join(process.env.MOMO_QA_EVIDENCE??cache,'color-calibration.json'),JSON.stringify({limits,rows},null,2));
}
