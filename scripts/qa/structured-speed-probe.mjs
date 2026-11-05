/** V3 原尺寸自适应拟合试验；不写产品源码/既有基线。 */
import fs from 'node:fs/promises';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {build,backend} from '../vector-structured-test-utils.mjs';
const dir='work/build-cache/structured-speed';await fs.mkdir(dir,{recursive:true});
const bundle=await build({stdin:{contents:"export * from './src/core/vectorRebuild/structured/pipeline';",resolveDir:process.cwd()},bundle:true,write:false,format:'esm',platform:'node',plugins:[{name:'试验固定层级拟合',setup(b){b.onLoad({filter:/[/\\]drawing\.ts$/},async a=>({loader:'ts',contents:(await fs.readFile(a.path,'utf8')).replace("...(smoothing!==undefined?{strategy:'adaptive' as const}:{})","strategy:'adaptive' as const").replace('fitPath(points,source.closed,{tolerance,bias,','fitPath(points,source.closed,{tolerance:Math.min(tolerance,.4),bias,')}));}}]});
const file=path.resolve(dir,'adaptive-probe.mjs');await fs.writeFile(file,bundle.outputFiles[0].text);const api=await import(pathToFileURL(file).href),rows=[];
for(const name of ['duck-192','画板 1','画板 2','画板 3','duck-2880']){
 const image=await backend.decode(await fs.readFile(name.startsWith('duck')?'work/build-cache/vector-samples/'+name+'.png':'转矢量测试/'+name+'.png')),t=performance.now(),result=await api.structuredRedraw({...image,options:{tolerance:1,computeDevice:'cpu'}},backend);
 const row={name,ms:performance.now()-t,mae:result.metrics.color.maeRGB,anchors:result.metrics.anchors.total,core:result.metrics.core,timings:result.timings};rows.push(row);await fs.writeFile(dir+'/adaptive-probe.json',JSON.stringify(rows,null,2));await fs.writeFile(dir+'/'+name+'-probe.svg',result.svg);console.log(JSON.stringify(row));
}
