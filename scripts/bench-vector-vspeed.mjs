/** 同一 Chromium / 同一栅格后端测量；先运行 --baseline，再改产品代码。 */
import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import {benchmarkBundle,browserHarness,evidence,fixtures,url} from './vector-vspeed-utils.mjs';
import {summarizeProfile} from './vector-vspeed-profile.mjs';
const baseline=process.argv.includes('--baseline'),moduleUrl=await benchmarkBundle(baseline?'2f6083e':undefined);
const tag=process.argv.find(v=>v.startsWith('--tag='))?.slice(6)??(baseline?'baseline':'after'),profile=process.argv.includes('--profile');
assert.match(tag,/^[a-z0-9-]+$/);
const compare=process.argv.find(v=>v.startsWith('--compare='))?.slice(10)??'baseline';assert.match(compare,/^[a-z0-9-]+$/);
const before=baseline?null:JSON.parse(await fs.readFile(path.join(evidence,compare+'.json'),'utf8'));
const harness=await browserHarness(`
import {StructuredRefitSessions,createParallelPartFitter,createOffscreenRasterBackend} from ${JSON.stringify(moduleUrl)};
window.measure=async fixture=>{
 const backend=createOffscreenRasterBackend(),pixels=await backend.decode(new Uint8Array(await fetch(fixture.url).then(r=>r.arrayBuffer()))),fitter=createParallelPartFitter(),session=new StructuredRefitSessions(fitter),start=performance.now();
 const result=await session.run('measure', {...pixels,options:fixture.options},backend);
 const signature=async value=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value)))).map(v=>v.toString(16).padStart(2,'0')).join('');
 const row={name:fixture.name,width:pixels.width,height:pixels.height,options:fixture.options,elapsedMs:performance.now()-start,timings:result.timings,palettePhases:globalThis.__vspeedPalette,geometries:globalThis.__vspeedGeometry,colors:result.plan.palette.length,gradients:result.plan.palette.filter(c=>c.gradient).length,svgSha256:await signature(result.svg),metrics:result.metrics,device:fitter.diagnostics,hardwareConcurrency:navigator.hardwareConcurrency,userAgent:navigator.userAgent};fitter.dispose?.();return row;
};window.ready=true;`,{name:baseline?'baseline':'after'});
const rows=[],cdp=profile?await harness.page.context().newCDPSession(harness.page):null;
if(cdp){await cdp.send('Profiler.enable');await cdp.send('Profiler.setSamplingInterval',{interval:1000});}
try{
 for(const [index,fixture] of fixtures.entries()){
  if(cdp)await cdp.send('Profiler.start');
  const row=await harness.page.evaluate(f=>window.measure(f),{...fixture,url:url(path.resolve(fixture.file))});
  if(cdp){const {profile:cpu}=await cdp.send('Profiler.stop');const profileFile=path.resolve('work/build-cache/p13-vspeed',`${tag}-${index+1}.cpuprofile`);await fs.writeFile(profileFile,JSON.stringify(cpu));row.cpuProfile={file:path.relative(process.cwd(),profileFile).replaceAll('\\','/'),...summarizeProfile(cpu)};}
  if(before){const original=before.rows.find(r=>r.name===row.name);assert.ok(original,'先测同一夹具基线');assert.equal(row.svgSha256,original.svgSha256,'真实图 SVG 必须逐字节一致');assert.deepEqual(row.metrics,original.metrics,'真实图全部质量指标不得变化');row.comparison={svgEqual:true,metricsEqual:true,totalRatio:row.timings.total/original.timings.total};}
  rows.push(row);console.log(JSON.stringify(row));await fs.writeFile(path.join(evidence,tag+'.json'),JSON.stringify({baselineCommit:'2f6083e',comparisonFile:baseline?undefined:compare+'.json',profiled:profile,environment:'隔离 Chromium，主管线同一线程，几何使用产品子 Worker；无原生宿主',measuredAt:new Date().toISOString(),rows},null,2));await harness.page.reload();await harness.page.waitForFunction(()=>window.ready===true);
 }
 assert.deepEqual(harness.errors,[]);
 if(process.argv.includes('--check-target')){assert.ok(rows[0].comparison.totalRatio<=.52,'启航总耗时须不超过基线的52%');assert.ok(rows[0].timings['层序']<=3000,'启航层序须不超过3秒');}
}finally{await harness.close();}
