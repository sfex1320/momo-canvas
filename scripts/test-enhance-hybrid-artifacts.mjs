/** P18-W11 修正：浅渐变、内容边界和低幅度色带；全用确定性像素，不请求模型。 */
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
const root=process.cwd(),cache=path.resolve(process.env.MOMO_QA_CACHE??'work/build-cache/p18-w11fix/artifacts');
const evidence=path.resolve(process.env.MOMO_QA_EVIDENCE??"work/build-cache/qa/test-enhance-hybrid-artifacts");
for(const key of ['TEMP','TMP','TMPDIR'])process.env[key]=cache;
await fs.mkdir(cache,{recursive:true});await fs.mkdir(evidence,{recursive:true});
const {build,backend}=await import('./vector-structured-test-utils.mjs');
const bundle=await build({stdin:{contents:"export * from './src/core/enhanceHybrid';",resolveDir:root},bundle:true,write:false,format:'esm',platform:'node'});
const file=path.join(cache,'hybrid-artifacts.mjs');await fs.writeFile(file,bundle.outputFiles[0].text);
const api=await import(pathToFileURL(file).href+'?'+Date.now()),checks=[],measurements={};
const image=(width,height,fn)=>{const rgba=new Uint8ClampedArray(width*height*4);for(let y=0;y<height;y++)for(let x=0;x<width;x++)rgba.set(fn(x,y),(y*width+x)*4);return {width,height,rgba};};
const region=(p)=>({width:p.width,height:p.height,mask:new Float32Array(p.width*p.height).fill(1),flatRatio:1,continuousRatio:0,elapsedMs:0});
async function test(name,fn){try{await fn();checks.push({name,exitCode:0});console.log('通过：'+name);}catch(e){checks.push({name,exitCode:1,error:e.stack});console.error('失败：'+name+' / '+e.message);}}
await test('低于一阶整数精度的浅渐变与量化抖动全部留给连续区',()=>{
  for(const slope of [.04,.12,.4])for(const axis of ['x','y']){
    const p=image(256,192,(x,y)=>{const v=axis==='x'?x:y,n=((x*17+y*7)%5===0?1:0);return [100+v*slope+n,170-v*slope+n,200+v*slope/2,255];});
    const s=api.segmentHybrid(p);measurements['gradient-'+axis+'-'+slope]=s.flatRatio;
    assert.ok(s.flatRatio<.01,axis+' '+slope+' 被当成平面 '+s.flatRatio);
  }
});
await test('平滑径向渐变不因中心梯度小而形成平面岛',()=>{
  const p=image(192,192,(x,y)=>{const d=Math.hypot(x-96,y-96);return [100+d*.25,170-d*.15,210-d*.1,255];});
  assert.ok(api.segmentHybrid(p).flatRatio<.01);
});
await test('非格点对齐的色块与文字保留平面内部，边界跟随内容而非 16px 网格',()=>{
  const flat=(x,y)=>x<83+Math.floor(y*.31),glyph=(x,y)=>x>=24&&x<=31&&y>=20&&y<=98;
  const p=image(240,128,(x,y)=>glyph(x,y)?[20,30,40,255]:flat(x,y)?[230,220,200,255]:[70+(x-83)*.4,130+y*.2,170,255]);
  const s=api.segmentHybrid(p);let good=0,total=0,leak=0,outside=0;
  for(let y=12;y<116;y++)for(let x=8;x<224;x++){
    if(x<83+Math.floor(y*.31)-12){good+=s.mask[y*p.width+x];total++;}
    if(x>83+Math.floor(y*.31)+12){leak+=s.mask[y*p.width+x];outside++;}
  }
  measurements.contentBoundary={flat:good/total,continuous:leak/outside};
  assert.ok(good/total>.9,'色块/文字平面内部丢失');assert.ok(leak/outside<.02,'蒙版越过真实斜边');
  assert.ok(s.mask[55*p.width+27]>.9,'文字内部被当成连续区');
});
await test('斜边平移 3px 后蒙版跟随平移，不残留原始方格台阶',()=>{
  const make=(shift)=>image(512,192,(x,y)=>x<210+shift+Math.floor(y*.27)?[230,220,200,255]:[70+(x-shift)*.12,130+y*.2,170,255]);
  const a=api.segmentHybrid(make(0)),b=api.segmentHybrid(make(3));let peak=0;
  for(let y=40;y<152;y++)for(let x=170;x<300;x++)peak=Math.max(peak,Math.abs(a.mask[y*512+x]-b.mask[y*512+x+3]));
  assert.ok(peak<.0001,'蒙版受固定格点影响：'+peak);measurements.translationPeak=peak;
});
await test('原尺寸平均误差很小的色带被低频色差守门拦下',()=>{
  const local=image(192,128,(x,y)=>[100+x*.08,160+y*.06,190,255]);
  const banded=image(192,128,(x,y)=>[100+x*.08+(Math.floor(y/24)%2?5:-5),160+y*.06,190,255]);
  assert.ok(api.measureHybridFidelity(local,banded).maeRGB<12,'此例应通过旧回评');
  assert.equal(typeof api.measureHybridArtifacts,'function','缺少低频/块边守门');
  const f=api.measureHybridArtifacts(banded,local,region(local));measurements.banded=f;
  assert.equal(f.passed,false);assert.ok(f.reasons.some(s=>/低频|色带/.test(s)),JSON.stringify(f));
});
await test('低幅矩形台阶在任意坐标被块边守门拦下',()=>{
  const local=image(192,128,()=>[120,150,180,255]);
  const blocks=image(192,128,(x,y)=>[120+(x>=37&&x<151&&y>=19&&y<109?3:0),150,180,255]);
  assert.ok(api.measureHybridFidelity(local,blocks).maeRGB<1);
  assert.equal(typeof api.measureHybridArtifacts,'function','缺少块边守门');
  const f=api.measureHybridArtifacts(blocks,local,region(local));measurements.blocks=f;
  assert.equal(f.passed,false);assert.ok(f.reasons.some(s=>/块边|台阶/.test(s)),JSON.stringify(f));
});
await test('已有锐边、等像素和透明隐藏色不误报，蒙版外改动不计入',()=>{
  const local=image(128,96,(x)=>x<61?[25,80,150,255]:[230,220,200,255]);
  assert.equal(typeof api.measureHybridArtifacts,'function');
  assert.equal(api.measureHybridArtifacts(local,local,region(local)).passed,true);
  const aa=image(128,96,(x)=>x===60?[128,150,175,255]:x<61?[25,80,150,255]:[230,220,200,255]);
  assert.equal(api.measureHybridArtifacts(aa,local,region(local)).passed,true,'已有锐边的亚像素抗锯齿不应作新块边');
  const hidden=image(128,96,()=>[0,0,0,0]),otherHidden=image(128,96,()=>[255,100,20,0]);
  assert.equal(api.measureHybridArtifacts(hidden,otherHidden,region(hidden)).passed,true);
  const mask=region(local);mask.mask.fill(0);assert.equal(api.measureHybridArtifacts(hidden,local,mask).passed,true);
  assert.throws(()=>api.measureHybridArtifacts(local,image(2,2,()=>[0,0,0,255]),region(local)),/尺寸/);
});
await test('真实管线在旧回评通过后仍因新增守门退回，复用同一张本地图',async()=>{
  const source=image(96,80,()=>[120,150,180,255]),local=image(192,160,()=>[120,150,180,255]);
  const renderToPixels=async(_,w,h)=>image(w,h,(x,y)=>[120+(w===192&&x>=37&&x<151&&y>=19&&y<139?3:0),150,180,255]);
  const result=await api.hybridUpscale(source,local,{rasterBackend:{...backend,renderToPixels}});
  assert.equal(result.usedLocal,true,result.reportDetail);assert.equal(result.pixels,local);assert.match(result.report,/块边|台阶/);
  assert.equal(result.metrics.artifacts.passed,false);measurements.integration=result.metrics;
});
await fs.writeFile(path.join(evidence,'summary.json'),JSON.stringify({checks,measurements,paidRequests:0,rustRuns:0},null,2));
process.exitCode=checks.some(c=>c.exitCode)?1:0;
