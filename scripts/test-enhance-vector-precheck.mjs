/** U7：八图主色预检候选测量，只用已有 Node 栅格后端。 */
import fs from 'node:fs/promises';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
const cache=path.resolve('work/build-cache/p15-u7');
for(const key of ['TEMP','TMP','TMPDIR'])process.env[key]=cache;
process.env.MOMO_QA_CACHE=cache;
const {build,backend}=await import('./vector-structured-test-utils.mjs');
const bundle=await build({stdin:{contents:"export * from './src/core/enhanceVector';",resolveDir:process.cwd()},bundle:true,write:false,format:'esm',platform:'node'});
const file=path.join(cache,'precheck-measure.mjs');await fs.writeFile(file,bundle.outputFiles[0].text);
const {precheckVectorUpscale}=await import(pathToFileURL(file).href);
const cases=[['画板1','转矢量测试/画板 1.png'],['画板2','转矢量测试/画板 2.png'],['画板3','转矢量测试/画板 3.png'],['秋日海报','work/build-cache/parts-fixtures/autumn-poster-crop.png'],['总稿1024','work/build-cache/p14/upscale-fixtures/10-sheet-1024.jpg'],['火星','work/build-cache/p14/upscale-fixtures/03-mars.png'],['地铁','work/build-cache/p14/upscale-fixtures/02-subway512.png'],['跳伞','work/build-cache/p14/upscale-fixtures/06-skydive.png']];
const rows=[];
for(const [name,file] of cases){
 const src=await backend.decode(await fs.readFile(file));
 const row={name,...await precheckVectorUpscale(src)};rows.push(row);console.log(JSON.stringify(row));
 if(['画板1','画板2','画板3','秋日海报'].includes(name))assert.equal(row.rejected,false, name+'不得被预检误拦');
 if(['火星','地铁','跳伞'].includes(name)){assert.equal(row.rejected,true,name+'应被预检拦下');assert.ok(row.elapsedMs<30_000,name+'预检必须小于30秒');}
 // 回归调度给每项单独的证据目录；不再写进 docs/qa（会让依赖整个 docs/qa 的保守测试缓存失效）。
 const evidence=path.resolve(process.env.MOMO_QA_EVIDENCE??"work/build-cache/qa/test-enhance-vector-precheck");await fs.mkdir(evidence,{recursive:true});
 await fs.writeFile(path.join(evidence,'precheck-calibration.json'),JSON.stringify(rows,null,2));
}
