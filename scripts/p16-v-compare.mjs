/** 指定真实夹具的原尺寸回源测量；不改变产品门槛。 */
import fs from 'node:fs/promises';
import path from 'node:path';
import {backend,cache,evidence,loadApi,fixtures,measure,png} from './p16-v-utils.mjs';
const before=process.argv.includes('--before'),tag=before?'before':'after',api=await loadApi(before?'7d4734e':undefined),rows=[];
const selected=process.env.MOMO_QA_FIXTURE;
const report=path.join(evidence,tag+(selected?'-'+selected:'')+'.json');
for(const [name,file] of fixtures){
  if(selected&&!selected.split(',').includes(name))continue;
  const input=await backend.decode(await fs.readFile(file));
  for(const layering of (process.argv.includes('--cutout-only')?['cutout']:['stacked','cutout'])){
    const options={tolerance:1,gradient:'auto',layering,structureOptimize:'auto',partEngine:'geometry',computeDevice:'cpu'},started=performance.now();
    try{
      const prefix=path.join(cache,name+'-'+tag+'-'+layering);
      const saved=before?await fs.readFile(prefix+'.json','utf8').then(JSON.parse,()=>undefined):undefined;
      const result=saved??await api.structuredRedraw({...input,options},backend),elapsedMs=saved?result.timings.total:performance.now()-started;
      const pixels=await backend.renderToPixels(result.svg,input.width,input.height);
      await fs.writeFile(prefix+'.svg',result.svg);await fs.writeFile(prefix+'.json',JSON.stringify(result));await png(pixels,prefix+'.png');
      const row={name,file,width:input.width,height:input.height,options,...measure(api,input,pixels),objects:api.svgStructure(result.svg).paths,elapsedMs,timings:result.timings,optimization:result.optimization?{...result.optimization,alternate:undefined}:undefined,sourceComparison:result.metrics.sourceComparison};
      rows.push(row);console.log(JSON.stringify(row));
    }catch(error){const row={name,file,options,error:String(error.stack??error),elapsedMs:performance.now()-started};rows.push(row);console.log(JSON.stringify(row));process.exitCode=1;}
    await fs.writeFile(report,JSON.stringify({tag,baseline:'7d4734e',backend:'@napi-rs/canvas',rows},null,2));
  }
}
