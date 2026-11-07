/** 关闭优化与指定基线树逐字节对比；基线只在 esbuild 读取时替换，不写回源码。 */
import fs from 'node:fs/promises';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {build} from './vector-structured-test-utils.mjs';
import {loadOptimizeApi,backend,cache,out} from './vector-structure-optimize-utils.mjs';
const tree='052ad4225634a7d30be839252ad0d71c5e6af423',api=await loadOptimizeApi();
const bundled=await build({stdin:{contents:`export {structuredRedraw} from './src/core/vectorRebuild/structured/pipeline';`,resolveDir:process.cwd()},bundle:true,write:false,format:'esm',platform:'node',plugins:[{name:'baseline-tree',setup(b){b.onLoad({filter:/[\\/]src[\\/].*\.(?:ts|tsx)$/},({path:file})=>({loader:file.endsWith('.tsx')?'tsx':'ts',contents:execFileSync('git',['show',tree+':'+path.relative(process.cwd(),file).replaceAll('\\','/')],{cwd:process.cwd(),encoding:'utf8',maxBuffer:8*1024*1024})}));}}]});
const file=path.join(cache,'optfix-off-baseline.mjs');await fs.writeFile(file,bundled.outputFiles[0].text);const baseline=await import(pathToFileURL(file).href),rows=[];
for(const transparent of [false,true])for(const layering of ['cutout','stacked']){
 const width=128,height=96,rgba=new Uint8ClampedArray(width*height*4),mask=new Uint8Array(width*height);if(!transparent)rgba.fill(255);
 for(let n=0;n<12;n++){const left=10+n%6*18,top=10+Math.floor(n/6)*30;for(let y=top;y<top+15;y++)for(let x=left;x<left+12;x++){const i=y*width+x;mask[i]=1;rgba.set(x>left+3&&x<left+8&&y>top+3&&y<top+11?[10,120,220,255]:[0,0,0,255],i*4);}}
 const input={width,height,rgba,masks:[{label:'text',score:.99,bbox:[0,0,width,height],mask}],options:{tolerance:1,structureOptimize:'off',gradient:'off',layering,computeDevice:'cpu'}};
 const expected=await baseline.structuredRedraw(input,backend),actual=await api.structuredRedraw(input,backend);
 assert.equal(actual.svg,expected.svg);assert.deepEqual(actual.plan,expected.plan);assert.deepEqual(actual.parts,expected.parts);assert.deepEqual(actual.metrics,expected.metrics);assert.equal(actual.optimization,undefined);
 rows.push({transparent,layering,svgBytes:Buffer.byteLength(actual.svg),svgSha256:createHash('sha256').update(actual.svg).digest('hex'),svgByteEqual:true,planEqual:true,partsEqual:true,metricsEqual:true});
}
await fs.writeFile(path.join(out,'off-baseline-results.json'),JSON.stringify({tree,rows},null,2));console.log('PASS：关闭优化的透明/不透明、挖空/叠放与基线逐字节一致',JSON.stringify(rows));
