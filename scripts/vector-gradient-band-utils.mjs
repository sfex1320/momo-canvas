/** W18：真实矩阵直接使用生产度量，输入为实际渲染像素。 */
import fs from 'node:fs/promises';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {build,out} from './vector-structured-test-utils.mjs';
const bundle=await build({entryPoints:['src/core/vectorRebuild/structured/gradientPaint.ts'],bundle:true,write:false,format:'esm',platform:'node'}),file=path.join(out,'gradient-band-metric-'+process.pid+'.mjs');
await fs.writeFile(file,bundle.outputFiles[0].text);
const api=await import(pathToFileURL(file).href+'?'+Date.now());
export const NARROW_BAND_LIMITS=api.NARROW_BAND_LIMITS,narrowBands=api.gradientNarrowBands;
