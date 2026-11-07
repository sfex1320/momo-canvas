/** 沙箱外真实显卡复核；默认 ANGLE D3D11，可加 --headed；从不放行软件渲染。 */
import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import {browserHarness,evidence,fixtures,url} from './vector-vspeed-utils.mjs';
const probeOnly=process.argv.includes('--probe-only');
const harness=await browserHarness(`
import {startStructuredRedraw,releaseStructuredSession} from '/src/core/vectorRebuild/structured/client.ts';
import {createOffscreenRasterBackend} from '/src/core/vectorRebuild/structured/backend.ts';
import {checkCore} from '/src/core/vectorRebuild/structured/compute.ts';
window.environment=()=>{const gl=new OffscreenCanvas(2,2).getContext('webgl2');if(!gl)return {renderer:'WebGL2 不可用'};try{const ext=gl.getExtension('WEBGL_debug_renderer_info');return {renderer:String(gl.getParameter(ext?.UNMASKED_RENDERER_WEBGL??gl.RENDERER)),uniformVectors:gl.getParameter(gl.MAX_FRAGMENT_UNIFORM_VECTORS),textureSize:gl.getParameter(gl.MAX_TEXTURE_SIZE),hardwareConcurrency:navigator.hardwareConcurrency,userAgent:navigator.userAgent};}finally{gl.getExtension('WEBGL_lose_context')?.loseContext();}};
window.probe=async count=>{const w=73,h=51,labels=Int16Array.from({length:w*h},(_,i)=>Math.floor(i/w)%count),rgba=new Uint8ClampedArray(w*h*4),palette=Array.from({length:count},(_,i)=>({rgb:i?[i*47%256,i*73%256,i*113%256]:[0,0,0]}));palette[1].gradient={type:'linear',x1:0,y1:0,x2:w,y2:0,stops:[{offset:0,color:'#f8d18a'},{offset:.4,color:'#e9b577'},{offset:1,color:'#a8634e'}]};for(let i=0;i<w*h;i++){rgba[i*4]=i%256;rgba[i*4+1]=i*7%256;rgba[i*4+2]=i*13%256;rgba[i*4+3]=i%2?128:127;}const rows=[];for(const device of ['cpu','gpu']){const start=performance.now(),r=await checkCore(labels,rgba,palette,0,w,h,device);rows.push({device,metrics:r.metrics,compute:r.report,timings:{coreMs:performance.now()-start}});}return {name:count+'色渐变 GPU 探针',rows};};
window.measure=async fixture=>{const backend=createOffscreenRasterBackend(),pixels=await backend.decode(new Uint8Array(await fetch(fixture.url).then(r=>r.arrayBuffer()))),rows=[];for(const device of ['cpu','gpu']){const id='gpu-real-'+device,start=performance.now();try{const result=await startStructuredRedraw({...pixels,options:{...fixture.options,computeDevice:device}},{candidateId:id}).promise;rows.push({device,elapsedMs:performance.now()-start,timings:result.timings,compute:result.timings.compute,metrics:result.metrics});}finally{releaseStructuredSession(id);}}return {name:fixture.name,width:pixels.width,height:pixels.height,options:fixture.options,rows};};window.ready=true;`,{name:'gpu-real',headless:!process.argv.includes('--headed'),args:['--use-angle=d3d11']});
const result={mode:probeOnly?'仅着色器探针':'真实图、真实产品 Worker',measuredAt:new Date().toISOString(),environment:null,fixtures:[],hardwareGpuVerified:false};
try{
 result.environment=await harness.page.evaluate(()=>window.environment());
 for(const fixture of probeOnly?[{probe:2},{probe:32}]:fixtures){const row=await harness.page.evaluate(f=>f.probe?window.probe(f.probe):window.measure(f),fixture.probe?fixture:{...fixture,url:url(path.resolve(fixture.file))});assert.deepEqual(row.rows[1].metrics,row.rows[0].metrics,row.name+' GPU/CPU 全部质量指标');row.fallback=row.rows[1].compute.device!=='GPU';row.equal=true;result.fixtures.push(row);console.log(JSON.stringify(row));}
 result.hardwareGpuVerified=result.fixtures.every(f=>!f.fallback);assert.deepEqual(harness.errors,[]);
 await fs.writeFile(path.join(evidence,probeOnly?'gpu-real-probe.json':'gpu-real.json'),JSON.stringify(result,null,2));console.log(JSON.stringify(result,null,2));
 if(process.argv.includes('--require-gpu'))assert.equal(result.hardwareGpuVerified,true,'真实 GPU 不可用；结果仅证明 CPU 回退与一致性，请检查设备名及回退原因');
}finally{await harness.close();}
