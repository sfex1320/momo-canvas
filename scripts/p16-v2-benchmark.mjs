/** V2 七图独占性能/字节验收；只读构建关闭回源的版本只用于隔离修复成本。 */
import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {build} from './vector-structured-test-utils.mjs';
import {backend,cache,evidence,loadApi,fixtures,measure} from './p16-v-utils.mjs';
const sha=value=>createHash('sha256').update(value).digest('hex');
const baseline=await loadApi('7d4734e');
const previous=JSON.parse(await fs.readFile('docs/qa/p16/v/summary.json','utf8'));
const source=await fs.readFile('src/core/vectorRebuild/structured/pipeline.ts','utf8');
const sourceSha256=sha(source),reportFile=path.join(evidence,'benchmark.json');
async function current(withoutSourceCheck){
  const bundled=await build({stdin:{contents:"export {structuredRedraw} from './src/core/vectorRebuild/structured/pipeline';export {svgStructure} from './src/core/vectorRebuild/structured/metrics';",resolveDir:process.cwd()},bundle:true,write:false,format:'esm',platform:'node',plugins:[{name:'source-check-benchmark',setup(b){b.onLoad({filter:/[\\/]structured[\\/]pipeline\.ts$/},()=>{
    let branches=0;
    const contents=source.replace(/  if\(input\.options\?\.layering==='stacked'\)\{([\s\S]*?)\r?\n  \}/g,(_all,body)=>{branches++;return withoutSourceCheck?'':`  if(input.options?.layering==='stacked'){const sourceCheckStarted=performance.now();${body}\n globalThis.__p16SourceMs+=performance.now()-sourceCheckStarted;\n  }`;});
    assert.equal(branches,2,'必须精确覆盖优化前/最终回源两处；不改变其他算法');
    return {loader:'ts',contents};
  });}}]});
  const file=path.join(cache,withoutSourceCheck?'repair-only.mjs':'default-instrumented.mjs');await fs.writeFile(file,bundled.outputFiles[0].text);return import(pathToFileURL(file).href+'?'+Date.now());
}
const repaired=await current(true),normal=await current(false);
const report={baseline:'7d4734e',sourceSha256,backend:'@napi-rs/canvas',method:'同一进程独占串行；baseline 与 repair-only 均不做任何回源/挖空对照；default 额外验证真实默认路径，sourceCheckMs包含优化前已用回渲的测量和最终一次回渲+比较',rows:[]};
await fs.mkdir(evidence,{recursive:true});
const selected=process.env.MOMO_QA_FIXTURE?.split(',');
for(const [name,file] of fixtures){
  if(selected&&!selected.includes(name))continue;
  const input=await backend.decode(await fs.readFile(file)),options={tolerance:1,gradient:'auto',layering:'stacked',structureOptimize:'auto',partEngine:'geometry',computeDevice:'cpu'};
  const row={name,file,width:input.width,height:input.height,options};
  for(const [tag,api] of [['before',baseline],['repair',repaired],['after',normal]]){
    globalThis.__p16SourceMs=0;const renders=[],raster={...backend,async renderToPixels(svg,w,h){const started=performance.now(),pixels=await backend.renderToPixels(svg,w,h);renders.push({sha256:sha(svg),elapsedMs:performance.now()-started});return pixels;}},started=performance.now();
    const result=await api.structuredRedraw({...input,options},raster),elapsedMs=performance.now()-started;
    row[tag]={elapsedMs,sourceCheckMs:globalThis.__p16SourceMs,svgSha256:sha(result.svg),objects:api.svgStructure(result.svg).paths,timings:result.timings,optimization:result.optimization?{...result.optimization,alternate:undefined}:undefined,renders:renders.length};
    const prefix=path.join(cache,name+'-'+tag+'-stacked');await fs.writeFile(prefix+'.json',JSON.stringify(result));await fs.writeFile(prefix+'.svg',result.svg);
    if(tag==='after'){
      const expected=previous.rows.find(r=>r.name===name&&r.mode==='stacked');assert.equal(row.after.svgSha256,expected.after.svgSha256,name+' 必须保持V1 SVG字节');assert.equal(result.svg,await fs.readFile(path.join(cache,name+'-repair-stacked.svg'),'utf8'),'去掉回源不能影响SVG');
      const pixels=await backend.renderToPixels(result.svg,input.width,input.height),measured=measure(baseline,input,pixels);assert.deepEqual(result.metrics.sourceComparison.stacked,measured,'产品指标必须来自最终SVG原尺寸与原图');
      row.after.fidelity=measured;row.after.noticeableDifference=result.metrics.sourceComparison.noticeableDifference;row.after.svgMatchesV1=true;
      row.after.finalSourceRasterMs=renders[0].sha256===row.after.svgSha256?0:renders.at(-1).elapsedMs;
      assert.equal(row.after.noticeableDifference,name==='sofa','正常平面稿不提示，sofa如实提示原图差异');
    }
    console.log(JSON.stringify({name,tag,seconds:elapsedMs/1000,sourceSeconds:row[tag].sourceCheckMs/1000,sha256:row[tag].svgSha256}));
  }
  row.repairDeltaRatio=row.repair.elapsedMs/row.before.elapsedMs-1;
  report.rows.push(row);await fs.writeFile(reportFile,JSON.stringify(report,null,2));
}
assert.equal(sourceSha256,sha(await fs.readFile('src/core/vectorRebuild/structured/pipeline.ts','utf8')),'性能期间源码不能变化');
console.log('PASS：七图修复独立计时与V1 SVG SHA核验',report.rows.length);
