/** P18-W11：合成拼贴离线验收；像素分支用最近邻替代，不请求模型。 */
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
const root=process.cwd(),cache=path.resolve(process.env.MOMO_QA_CACHE??'work/build-cache/p18-w11/unit');
const evidence=path.resolve(process.env.MOMO_QA_EVIDENCE??"work/build-cache/qa/test-enhance-hybrid");
for(const key of ['TEMP','TMP','TMPDIR'])process.env[key]=cache;
await fs.mkdir(cache,{recursive:true});await fs.mkdir(evidence,{recursive:true});
const checks=[];
async function test(name,fn){try{await fn();checks.push({name,exitCode:0});console.log('通过：'+name);}catch(e){checks.push({name,exitCode:1,error:e.stack});console.error('失败：'+name+' / '+e.message);}}
try {
  assert.ok(await fs.stat('src/core/enhanceHybrid.ts').catch(()=>null),'尚未实现分区放大');
  const {build,backend}=await import('./vector-structured-test-utils.mjs');
  const bundled=await build({stdin:{contents:"export * from './src/core/enhanceHybrid';",resolveDir:root},bundle:true,write:false,format:'esm',platform:'node'});
  const file=path.join(cache,'hybrid.mjs');await fs.writeFile(file,bundled.outputFiles[0].text);
  const api=await import(pathToFileURL(file).href);
  const image=(width,height,fn)=>{const rgba=new Uint8ClampedArray(width*height*4);for(let y=0;y<height;y++)for(let x=0;x<width;x++)rgba.set(fn(x,y),(y*width+x)*4);return {width,height,rgba};};
  let seed=71;const noise=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed>>>24;};
  const collage=image(240,96,(x,y)=>x<80?(x>18&&x<62&&y>18&&y<78?[20,80,150,255]:[245,235,215,255]):x<160?[40+(x-80)*2,70+(x-80),120,255]:[noise(),noise(),noise(),255]);
  const nearest=(p,factor)=>image(p.width*factor,p.height*factor,(x,y)=>Array.from(p.rgba.slice((Math.floor(y/factor)*p.width+Math.floor(x/factor))*4,(Math.floor(y/factor)*p.width+Math.floor(x/factor))*4+4)));
  await test('少色色块与线条进入平面区，渐变和照片噪声进入连续区',()=>{
    const original=collage.rgba.slice(),s=api.segmentHybrid(collage);assert.deepEqual(collage.rgba,original);
    const ratio=(a,b)=>{let n=0;for(let y=12;y<84;y++)for(let x=a;x<b;x++)n+=s.mask[y*s.width+x];return n/((b-a)*72);};
    assert.ok(ratio(12,68)>.85,'平面识别不足');assert.ok(ratio(96,144)<.1,'渐变被当成平面');assert.ok(ratio(176,228)<.1,'照片噪声被当成平面');
    assert.ok(s.flatRatio>.2&&s.flatRatio<.4);assert.ok(Math.abs(s.flatRatio+s.continuousRatio-1)<1e-10);
    assert.ok(s.mask.some(v=>v>0&&v<1),'缺少羽化边界');
  });
  await test('色相变化但亮度不变的渐变仍属连续区',()=>{
    const gradient=image(160,80,(x)=>[40+x,220-x,120,255]);
    assert.ok(api.segmentHybrid(gradient).flatRatio<.05,'反向色彩梯度被误判为平面');
  });
  await test('按目标中心坐标采样软蒙版，两个端点保留对应像素',()=>{
    const src=image(12,8,()=>[40,60,80,255]),pixel=image(24,16,()=>[10,20,30,255]),vector=image(24,16,()=>[210,220,230,255]);
    const mask=new Float32Array(96);for(let y=0;y<8;y++)for(let x=0;x<12;x++)mask[y*12+x]=x<4?0:x<8?.5:1;
    const out=api.composeHybrid(src,pixel,vector,mask);assert.deepEqual(Array.from(out.rgba.slice(0,4)),[10,20,30,255]);
    assert.deepEqual(Array.from(out.rgba.slice((7*24+12)*4,(7*24+12)*4+4)),[110,120,130,255]);
    assert.deepEqual(Array.from(out.rgba.slice(-4)),[210,220,230,255]);
    assert.throws(()=>api.composeHybrid(src,pixel,image(2,2,()=>[0,0,0,255]),mask),/尺寸/);
    assert.throws(()=>api.composeHybrid(src,pixel,vector,new Float32Array([NaN])),/蒙版/);
  });
  await test('透明混合按预乘 Alpha，透明像素隐藏色不产生黑白边',()=>{
    const src=image(4,4,()=>[255,0,0,128]),pixel=image(4,4,()=>[255,0,0,128]),vector=image(4,4,()=>[0,255,0,0]);
    const result=api.composeHybrid(src,pixel,vector,new Float32Array(16).fill(.5));assert.deepEqual(Array.from(result.rgba.slice(0,4)),[255,0,0,64]);
  });
  await test('平面回评按授权蒙版取样，大色差核心不被全图面积摊薄',()=>{
    const src=image(80,60,()=>[120,120,120,255]),bad=image(80,60,(x,y)=>x<24&&y<24?[220,220,220,255]:[120,120,120,255]);
    const mask=new Float32Array(4800);for(let y=0;y<24;y++)mask.fill(1,y*80,y*80+24);
    const selected=api.measureHybridFidelity(src,bad,mask);assert.equal(selected.maeRGB,100);assert.ok(selected.coreRatio>.1);
    const ignored=mask.map(v=>1-v);assert.equal(api.measureHybridFidelity(src,bad,ignored).maeRGB,0);
    assert.equal(api.measureHybridFidelity(src,bad,ignored).corePixels,0);
    assert.equal(api.measureHybridFidelity(src,src).rmseRGB,0);
  });
  await test('真实矢量路线放大少色图，回评通过，报告包含占比、接缝与耗时',async()=>{
    const src=image(80,60,(x,y)=>x>15&&x<65&&y>12&&y<48?[24,110,190,255]:[245,235,215,255]);
    const result=await api.hybridUpscale(src,nearest(src,2),{rasterBackend:backend});
    assert.equal(result.usedLocal,false,result.reportDetail);assert.equal(result.pixels.width,160);assert.match(result.report,/分区：平面 .*% 矢量 · 连续 .*% 像素/);
    for(const text of ['MAE','RMSE','大色差核心','接缝','分区耗时','合成耗时'])assert.ok(result.reportDetail.includes(text),text);
    assert.ok(result.metrics.fidelity.maeRGB<=12);assert.ok(result.metrics.fidelity.coreRatio<=.005);
  });
  await test('连续区占比过高直接采用已有本地结果，不调用矢量',async()=>{
    const src=image(96,80,()=>[noise(),noise(),noise(),255]),local=nearest(src,2);let calls=0;
    const result=await api.hybridUpscale(src,local,{rasterBackend:{...backend,renderToPixels:async()=>{calls++;throw Error('不应调用');}}});
    assert.equal(calls,0);assert.equal(result.usedLocal,true);assert.equal(result.pixels,local);assert.match(result.report,/平面区.*5%.*本地放大/);
  });
  await test('少色色块＋渐变＋照片噪声实际两路合成，保留连续区像素',async()=>{
    const local=nearest(collage,2),result=await api.hybridUpscale(collage,local,{rasterBackend:backend});
    assert.equal(result.usedLocal,false,result.reportDetail);assert.ok(result.metrics.flatRatio>.2&&result.metrics.flatRatio<.4);
    assert.ok(result.metrics.seam.samples>0);assert.ok(result.metrics.seam.meanExcess<=8);assert.ok(result.metrics.seam.maxExcess<=48);
    for(let y=0;y<local.height;y++)for(let x=350;x<local.width;x++){const i=(y*local.width+x)*4;assert.deepEqual(result.pixels.rgba.subarray(i,i+4),local.rgba.subarray(i,i+4));}
    const {createRequire}=await import('node:module'),require=createRequire(path.resolve('package.json'));
    const pkg=(await fs.readdir('node_modules/.pnpm')).find(n=>/^@napi-rs\+canvas@1\./.test(n));
    const {createCanvas,ImageData}=require(path.resolve('node_modules/.pnpm',pkg,'node_modules/@napi-rs/canvas'));
    async function png(name,p){const c=createCanvas(p.width,p.height);c.getContext('2d').putImageData(new ImageData(p.rgba,p.width,p.height),0,0);await fs.writeFile(path.join(evidence,name),await c.encode('png'));}
    await png('synthetic-source.png',collage);await png('synthetic-local-nearest.png',local);await png('synthetic-hybrid.png',result.pixels);await png('synthetic-mask.png',result.maskPreview);
    await fs.writeFile(path.join(evidence,'synthetic-report.json'),JSON.stringify({report:result.report,reportDetail:result.reportDetail,metrics:result.metrics,localPipeline:'最近邻代替，仅离线单测'},null,2));
  });
  await test('平面矢量回评失败保留同一张本地结果，不放宽门槛',async()=>{
    const src=image(80,60,()=>[200,210,220,255]),local=nearest(src,2);
    const result=await api.hybridUpscale(src,local,{rasterBackend:{...backend,renderToPixels:async(_,w,h)=>image(w,h,()=>[0,0,0,255])}});
    assert.equal(result.usedLocal,true);assert.equal(result.pixels,local);assert.match(result.report,/分区放大未通过回评，已改用本地放大/);
  });
  await test('全图回评包含连续区；本地结果偏色也不能冒充合成通过',async()=>{
    const local=image(480,192,()=>[0,0,0,255]);
    const result=await api.hybridUpscale(collage,local,{rasterBackend:backend});assert.equal(result.usedLocal,true);assert.match(result.report,/已改用本地放大/);
    assert.ok(result.metrics.fidelity.maeRGB>12||result.metrics.fidelity.rmseRGB>26||result.metrics.fidelity.coreRatio>.005);
  });
  await test('取消不吞成回退；输入无效或比例变化明确拒绝',async()=>{
    const local=nearest(collage,2),ctrl=new AbortController();ctrl.abort();
    await assert.rejects(api.hybridUpscale(collage,local,{rasterBackend:backend},{signal:ctrl.signal}),e=>e.name==='AbortError');
    await assert.rejects(api.hybridUpscale(collage,image(90,90,()=>[0,0,0,255]),{rasterBackend:backend}),/比例/);
    assert.throws(()=>api.segmentHybrid({width:2,height:2,rgba:new Uint8ClampedArray(3)}),/像素/);
  });
  await test('竖长图按长边取整的合法目标尺寸不被误判为变形',async()=>{
    const source=image(17,101,()=>[120,140,160,255]),local=image(22,128,()=>[120,140,160,255]);
    const result=await api.hybridUpscale(source,local,{rasterBackend:backend});assert.equal(result.pixels.width,22);assert.equal(result.pixels.height,128);
  });
} catch(e) {checks.push({name:'初始化',exitCode:1,error:e.stack});console.error(e.message);}
await fs.writeFile(path.join(evidence,'summary.json'),JSON.stringify({checks,paidRequests:0,rustRuns:0},null,2));
process.exitCode=checks.some(c=>c.exitCode)?1:0;
