/** 关闭优化：cutout对旧树逐字节，stacked对已接受的固定SHA；只读构建，不写回源码。 */
import fs from 'node:fs/promises';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {build} from './vector-structured-test-utils.mjs';
import {loadOptimizeApi,backend,cache,out} from './vector-structure-optimize-utils.mjs';
// P16 叠放修复，Claude 2026-11-08 看图接受，证据 docs/qa/p16/v/legacy-*.png
// 绘制与留存V1四项相同；plan/metrics包含V2原图绝对报告，固定SHA禁止自动重录。
const acceptedStacked={
  "false": {
    "svg": "02cdbdc73a184353b4c48fdd32d26ea6ca8228292c1449ad1f6d4c93d6ebdbec",
    "plan": "6343e511718f051407d0d25339970953bb1f3911ab3a193c98ff552cd38c2d9b",
    "parts": "92b6bd9f7c59f187f6b7bbe8cb373554ecb7e02f0233f4ea0bbf85b114f9ec4c",
    "metrics": "4775de19b31eb2418923b444420b49e651c5e6b869d07d22f418455b95d6cdd3"
  },
  "true": {
    "svg": "587ef84372f865d74705eb4fd126cb3046760ad23fef8447221361eac3e1cebc",
    "plan": "657bf71ef7e5ce82f77347e2ed6fb094e9c5dbb0572fe1d344e5e0050d358f2f",
    "parts": "359ca928588547988b5280632269f69f3d897d5daad27dd82e33f9050086c113",
    "metrics": "9053e05eedc47c5b85cc885ec80b12dd189a92491653ca2c9cad71210d91618a"
  }
};
const tree='052ad4225634a7d30be839252ad0d71c5e6af423',api=await loadOptimizeApi();
const bundled=await build({stdin:{contents:`export {structuredRedraw} from './src/core/vectorRebuild/structured/pipeline';`,resolveDir:process.cwd()},bundle:true,write:false,format:'esm',platform:'node',plugins:[{name:'baseline-tree',setup(b){b.onLoad({filter:/[\\/]src[\\/].*\.(?:ts|tsx)$/},({path:file})=>({loader:file.endsWith('.tsx')?'tsx':'ts',contents:execFileSync('git',['show',tree+':'+path.relative(process.cwd(),file).replaceAll('\\','/')],{cwd:process.cwd(),encoding:'utf8',maxBuffer:8*1024*1024})}));}}]});
const file=path.join(cache,'optfix-off-baseline.mjs');await fs.writeFile(file,bundled.outputFiles[0].text);const baseline=await import(pathToFileURL(file).href),rows=[];
for(const transparent of [false,true])for(const layering of ['cutout','stacked']){
 const width=128,height=96,rgba=new Uint8ClampedArray(width*height*4),mask=new Uint8Array(width*height);if(!transparent)rgba.fill(255);
 for(let n=0;n<12;n++){const left=10+n%6*18,top=10+Math.floor(n/6)*30;for(let y=top;y<top+15;y++)for(let x=left;x<left+12;x++){const i=y*width+x;mask[i]=1;rgba.set(x>left+3&&x<left+8&&y>top+3&&y<top+11?[10,120,220,255]:[0,0,0,255],i*4);}}
 const input={width,height,rgba,masks:[{label:'text',score:.99,bbox:[0,0,width,height],mask}],options:{tolerance:1,structureOptimize:'off',gradient:'off',layering,computeDevice:'cpu'}};
 const expected=await baseline.structuredRedraw(input,backend),actual=await api.structuredRedraw(input,backend);
 if(layering==='cutout'){
 assert.equal(actual.svg,expected.svg);assert.deepEqual(actual.plan,expected.plan);assert.deepEqual(actual.parts,expected.parts);assert.deepEqual(actual.metrics,expected.metrics);
 }else{
   for(const key of ['svg','plan','parts','metrics'])assert.equal(createHash('sha256').update(key==='svg'?actual[key]:JSON.stringify(actual[key])).digest('hex'),acceptedStacked[String(transparent)][key],String(transparent)+' stacked '+key+' 固定基线');
 }
 assert.equal(actual.optimization,undefined);
 rows.push({transparent,layering,reference:layering==='cutout'?tree:'P16 stacked · Claude 2026-11-08',svgBytes:Buffer.byteLength(actual.svg),svgSha256:createHash('sha256').update(actual.svg).digest('hex'),svgByteEqual:true,planEqual:true,partsEqual:true,metricsEqual:true});
}
await fs.writeFile(path.join(out,'off-baseline-results.json'),JSON.stringify({tree,rows},null,2));console.log('PASS：两组cutout与旧树逐字节一致，两组stacked与P16接受的固定SHA一致',JSON.stringify(rows));
