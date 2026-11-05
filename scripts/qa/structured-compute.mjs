/** V3 真实浏览器 GPU/CPU 同源整数质量测试（没有原生GUI/收费请求）。 */
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {createRequire} from 'node:module';
import {build} from '../vector-structured-test-utils.mjs';
for(const key of ['TEMP','TMP','TMPDIR'])process.env[key]=path.resolve('work/build-cache/tmp');
const {chromium}=createRequire(import.meta.url)('C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const out='docs/qa/structured-speed-20261103';await fs.mkdir(out,{recursive:true});
// SwiftShader 仅能验证着色器数学。隔离bundle只绕过软件检测；生产仍必须回退CPU。
const probe=await build({entryPoints:['src/core/vectorRebuild/structured/compute.ts'],bundle:true,write:false,format:'esm',platform:'browser',plugins:[{name:'软件着色器数学验证',setup(b){b.onLoad({filter:/[/\\]compute\.ts$/},async a=>{const source=await fs.readFile(a.path,'utf8');assert.ok(source.includes('if(/swiftshader|'));return {loader:'ts',contents:source.replace('if(/swiftshader|','if(false&&/swiftshader|')};});}}]});
await fs.writeFile('work/build-cache/structured-speed/compute-shader-probe.js',probe.outputFiles[0].text);
const hardware=process.env.STRUCTURED_HARDWARE_GPU==='1';
const browser=await chromium.launch({headless:true,env:process.env,args:[...(hardware?['--use-angle=d3d11','--ignore-gpu-blocklist']:[]),'--disk-cache-dir='+path.resolve('work/build-cache/structured-speed/chrome-cache')]}),page=await browser.newPage();page.setDefaultTimeout(180000);
try{
 await page.goto('http://[::1]:1430/scripts/qa/structured-adjust.html');
 const result=await page.evaluate(async()=>{
  const {checkCore}=await import('/src/core/vectorRebuild/structured/compute.ts'),{purify}=await import('/src/core/vectorRebuild/structured/raster.ts'),{createOffscreenRasterBackend}=await import('/src/core/vectorRebuild/structured/backend.ts');
  const shader=await import('/work/build-cache/structured-speed/compute-shader-probe.js');
  const rows=[],palette=[{rgb:[255,255,255]},{rgb:[255,100,20]},{rgb:[10,20,200]},{rgb:[0,0,0]}];
  for(let n=0;n<24;n++){
   const w=3+n*3,h=2+n*2,labels=Int16Array.from({length:w*h},(_,i)=>(i*17+n*13)%5-1),rgba=Uint8ClampedArray.from({length:w*h*4},(_,i)=>i%4===3?[0,127,128,255][(i+n)%4]:(i*31+n*17)%256);
   const cpu=await checkCore(labels,rgba,palette,3,w,h,'cpu'),gpu=await checkCore(labels,rgba,palette,3,w,h,'gpu');
   if(JSON.stringify(cpu.metrics)!==JSON.stringify(gpu.metrics))throw Error('GPU/CPU计数不一致 '+n);
   const isolated=await shader.checkCore(labels,rgba,palette,3,w,h,'gpu');if(isolated.report.device!=='GPU')throw Error('着色器没有执行 '+JSON.stringify(isolated.report));if(JSON.stringify(cpu.metrics)!==JSON.stringify(isolated.metrics))throw Error('整数着色器不一致 '+n);
   rows.push({name:'mixed-'+n,width:w,height:h,report:gpu.report,shader:{execution:gpu.report.device==='GPU'?'硬件 WebGL2':'软件 WebGL2（仅验证着色器）',renderer:isolated.report.renderer},metrics:gpu.metrics});
  }
  const backend=createOffscreenRasterBackend();
  for(const name of ['duck-192','duck-2880']){
   const image=await backend.decode(new Uint8Array(await fetch('/work/build-cache/vector-samples/'+name+'.png').then(r=>r.arrayBuffer()))),{width:w,height:h}=image,pur=purify(image.rgba,w,h);
   const svg=await fetch('/docs/qa/svg-structure-20261103/'+name+'-cpu-after.svg').then(r=>r.text()),rendered=await backend.renderToPixels(svg,w,h),cpu=await checkCore(pur.labels,rendered.rgba,pur.palette,pur.palette.length-1,w,h,'cpu'),gpu=await checkCore(pur.labels,rendered.rgba,pur.palette,pur.palette.length-1,w,h,'gpu');
   if(JSON.stringify(cpu.metrics)!==JSON.stringify(gpu.metrics))throw Error(name+' GPU/CPU计数不一致');const isolated=await shader.checkCore(pur.labels,rendered.rgba,pur.palette,pur.palette.length-1,w,h,'gpu');if(isolated.report.device!=='GPU'||JSON.stringify(cpu.metrics)!==JSON.stringify(isolated.metrics))throw Error(name+'整数着色器不一致 '+JSON.stringify(isolated.report));rows.push({name,width:w,height:h,report:gpu.report,shader:{execution:gpu.report.device==='GPU'?'硬件 WebGL2':'软件 WebGL2（仅验证着色器）',renderer:isolated.report.renderer},metrics:gpu.metrics});
  }
  const Native=globalThis.OffscreenCanvas;globalThis.OffscreenCanvas=class{getContext(){return null;}};
  let fallback;try{fallback=await checkCore(Int16Array.from([3,3,3,3]),new Uint8ClampedArray(16),palette,3,2,2,'gpu');}finally{globalThis.OffscreenCanvas=Native;}
  return {scope:'真实 Chromium WebGL2；不含原生GUI',rows,fallback:fallback.report};
 });
 assert.equal(result.fallback.device,'CPU');assert.match(result.fallback.reason,/WebGL2/);
 await page.waitForFunction(()=>window.structuredAdjustReady);result.endToEndCompute=await page.evaluate(()=>window.structuredAdjustQA.get().candidates[0].structured.compute);
 if(hardware){assert.ok(result.rows.every(r=>r.report.device==='GPU'),'D3D11硬件路径必须26组实际执行GPU');assert.equal(result.endToEndCompute.device,'GPU','真实组件与Worker也须实际执行GPU');}
 await fs.writeFile(out+'/compute.json',JSON.stringify(result,null,2));
 console.log('GPU/CPU 26组全指标完全一致；强制不可用回退及原因通过；实际设备',result.rows[0].report);
 console.log('着色器26组与CPU全部指标逐项相同；硬件GPU',result.rows.some(r=>r.report.device==='GPU')?'已验证':'未验证（当前为SwiftShader，生产回退CPU）');
}finally{await browser.close();}
