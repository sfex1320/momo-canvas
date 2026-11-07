/** 原结构优化验收入口；仅把缓存与产物落点限制到本任务 G 盘目录。 */
import fs from 'node:fs/promises';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {backend,build} from './vector-structured-test-utils.mjs';
export {backend};
export const cache=path.resolve(process.env.MOMO_QA_CACHE??'work/build-cache/p13-vgrad2/optimize'),out=path.resolve(process.env.MOMO_QA_OUT??'work/build-cache/p13-vgrad2/optimize-results'),fixtureRoot='work/build-cache/parts-fixtures/';
await fs.mkdir(cache,{recursive:true});await fs.mkdir(out,{recursive:true});
for(const key of ['TEMP','TMP','TMPDIR'])process.env[key]=cache;
export async function loadOptimizeApi(){
 const bundled=await build({stdin:{contents:`export * from './src/core/vectorRebuild/structured/pipeline';export * from './src/core/vectorRebuild/structuredCandidate';export * from './src/core/vectorRebuild/structured/baseGeometry';export * from './src/core/vectorRebuild/structured/drawing';export * from './src/core/vectorRebuild/structured/metrics';export * from './src/core/vectorRebuild/smartConfig';export * from './src/core/vectorRebuild/structured/optimize';export * from './src/core/vectorRebuild/structured/geometry';export * from './src/core/vectorRebuild/structured/gradientPaint';export * from './src/core/vectorRebuild/structured/render';export * from './src/core/vectorRebuild/structured/refit';export {rgbToLab} from './src/core/vectorRebuild/structured/raster';`,resolveDir:process.cwd(),loader:'ts'},bundle:true,write:false,format:'esm',platform:'node'});
 const file=path.join(cache,'optimize-api.mjs');await fs.writeFile(file,bundled.outputFiles[0].text);return import(pathToFileURL(file).href+'?'+Date.now());
}
