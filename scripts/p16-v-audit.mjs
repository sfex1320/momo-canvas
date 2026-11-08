/** V2：最终真实SVG按原尺寸回源，叠放沿用V1 SVG SHA，cutout四项仍逐字节。 */
import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {backend,cache,evidence,fixtures,loadApi,measure} from './p16-v-utils.mjs';
const api=await loadApi(),previous=JSON.parse(await fs.readFile('docs/qa/p16/v/summary.json','utf8')),rows=[],contracts=[];
const sha=s=>createHash('sha256').update(s).digest('hex');
for(const [name,file] of fixtures){
  const input=await backend.decode(await fs.readFile(file));
  for(const mode of ['stacked','cutout']){
    const prefix=path.join(cache,name+'-after-'+mode),result=JSON.parse(await fs.readFile(prefix+'.json','utf8')),svg=await fs.readFile(prefix+'.svg','utf8');assert.equal(result.svg,svg);
    const rendered=await backend.renderToPixels(svg,input.width,input.height),fidelity=measure(api,input,rendered),old=previous.rows.find(r=>r.name===name&&r.mode===mode);
    assert.equal(sha(svg),old.after.svgSha256,name+' '+mode+' SVG必须保持V1字节');
    for(const key of ['maeRGB','corePixels','coreRatio','radius','limit'])assert.equal(fidelity[key],old.after[key],name+' '+mode+' '+key);
    if(mode==='cutout'){
      // V1保存的是7d4734e的完整实际结果；路径始终在本工作区，不写其原文件。
      const before=JSON.parse(await fs.readFile(path.resolve('work/build-cache/p16-v',name+'-before-cutout.json'),'utf8')),equal={};
      for(const key of ['svg','plan','parts','metrics']){equal[key]=JSON.stringify(before[key])===JSON.stringify(result[key]);assert.ok(equal[key],name+' cutout '+key+' 不可改变');}
      assert.ok(!('sourceComparison' in result.metrics)&&!('sourceComparison' in result.plan),'挖空不加回源字段');
      contracts.push({name,equal,sha256:Object.fromEntries(['svg','plan','parts','metrics'].map(key=>[key,sha(key==='svg'?result[key]:JSON.stringify(result[key]))]))});
    }else{
      assert.deepEqual(result.metrics.sourceComparison.stacked,fidelity,'报告来自最终SVG与原图');
      assert.deepEqual(result.plan.sourceComparison,result.metrics.sourceComparison);
      assert.deepEqual(Object.keys(result.metrics.sourceComparison),['stacked','noticeableDifference']);
      assert.equal(result.metrics.sourceComparison.noticeableDifference,name==='sofa','六张平面稿不提示，sofa如实提示与原图差异');
      assert.equal(result.plan.options.layering,'stacked');
    }
    rows.push({name,file,mode,width:input.width,height:input.height,fidelity,svgSha256:sha(svg),svgMatchesV1:true,...(mode==='stacked'?{comparison:result.metrics.sourceComparison}:{}),elapsedMs:result.timings.total});
  }
}
const summary={baseline:'7d4734e',previous:'../summary.json',backend:'@napi-rs/canvas',sourceComparison:{channelDelta:48,radius:'max(2,ceil(tolerance)+1)',limits:api.SOURCE_COMPARISON_LIMITS,compositing:'RGB白衬、Alpha独立比较'},rows,cutoutByteEquality:contracts};
await fs.writeFile(path.join(evidence,'summary.json'),JSON.stringify(summary,null,2));
console.log(JSON.stringify({measured:rows.length,stackedSvgMatchesV1:rows.filter(r=>r.mode==='stacked').length,cutoutByteEqual:contracts.length,warning:rows.filter(r=>r.comparison?.noticeableDifference).map(r=>r.name)}));
