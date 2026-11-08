/** 接受的叠放修复逐项输出同位置前后证据，cutout仍严格断言。 */
import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import {backend,loadApi,cache,evidence,measure,png} from './p16-v-utils.mjs';
import {strip} from './p16-v-evidence.mjs';
const tree='052ad4225634a7d30be839252ad0d71c5e6af423',baseline=await loadApi(tree),api=await loadApi(),rows=[];
for(const transparent of [false,true]){
  const width=128,height=96,rgba=new Uint8ClampedArray(width*height*4),mask=new Uint8Array(width*height);if(!transparent)rgba.fill(255);
  for(let n=0;n<12;n++){const left=10+n%6*18,top=10+Math.floor(n/6)*30;for(let y=top;y<top+15;y++)for(let x=left;x<left+12;x++){const i=y*width+x;mask[i]=1;rgba.set(x>left+3&&x<left+8&&y>top+3&&y<top+11?[10,120,220,255]:[0,0,0,255],i*4);}}
  const input={width,height,rgba,masks:[{label:'text',score:.99,bbox:[0,0,width,height],mask}],options:{tolerance:1,structureOptimize:'off',gradient:'off',computeDevice:'cpu'}},prefix=path.join(cache,'legacy-'+(transparent?'transparent':'opaque')),images=[prefix+'-source.png'];await png(input,images[0]);
  for(const layering of ['stacked','cutout']){
    const options={...input.options,layering},before=await baseline.structuredRedraw({...input,options},backend),after=await api.structuredRedraw({...input,options},backend),a=await backend.renderToPixels(before.svg,width,height),b=await backend.renderToPixels(after.svg,width,height);
    const equal=Object.fromEntries(['svg','plan','parts','metrics'].map(key=>[key,JSON.stringify(before[key])===JSON.stringify(after[key])]));if(layering==='cutout')assert.ok(Object.values(equal).every(Boolean),'旧版挖空输出不得改变 '+JSON.stringify(equal));
    await png(a,prefix+'-before-'+layering+'.png');await png(b,prefix+'-after-'+layering+'.png');
    rows.push({test:'test-vector-structure-optimize-off-baseline.mjs',fixture:transparent?'透明12块黑框蓝芯':'白底12块黑框蓝芯',transparent,layering,equal,before:measure(api,input,a),after:measure(api,input,b)});
    if(layering==='stacked')images.push(prefix+'-before-stacked.png',prefix+'-after-stacked.png');else images.push(prefix+'-after-cutout.png');
  }
  const file='legacy-'+(transparent?'transparent':'opaque')+'.png';await strip(path.join(evidence,file),images,[8,8,40,50]);rows.filter(r=>r.transparent===transparent).forEach(r=>r.crop=file);
}
await fs.writeFile(path.join(evidence,'legacy-baselines.json'),JSON.stringify({tree,rows},null,2));console.log(JSON.stringify(rows));
