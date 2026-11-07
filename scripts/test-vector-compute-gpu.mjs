/** 只在测试服务器注入软件渲染许可；产品文件没有开关，另一个模块实例验证原始拒绝策略。 */
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {benchmarkBundle,browserHarness,evidence} from './vector-vspeed-utils.mjs';
const baselineUrl=await benchmarkBundle('2f6083e');
const source=`
import {checkCore} from '/src/core/vectorRebuild/structured/compute.ts';
import {checkCore as productCheck} from '/src/core/vectorRebuild/structured/compute.ts?production-policy';
import {coreBlackMetrics} from '/src/core/vectorRebuild/structured/core.ts';
import {gradientRgb} from '/src/core/vectorRebuild/structured/gradientPaint.ts';
import {coreBlackMetrics as baselineCore} from ${JSON.stringify(baselineUrl)};
window.test=async()=>{
 const rows=[],w=513,h=317;let seed=1234567;
 const random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed;};
 const linear={type:'linear',x1:7.5,y1:-8.7,x2:487.3,y2:132.6,stops:[{offset:0,color:'#ffffff'},{offset:.31,color:'#936832'},{offset:.73,color:'#b5cde2'},{offset:1,color:'#17292e'}]};
 const radial={type:'radial',cx:247.3,cy:68.8,r:171.9,stops:[{offset:0,color:'#e0daba'},{offset:.41,color:'#50a2c4'},{offset:1,color:'#b72b38'}]};
 for(const kind of ['2色','32色','线性渐变','径向渐变','32色混合渐变','32色31层渐变','黑色条目渐变','小数等距','小数纯色']){
  const palette=Array.from({length:kind.includes('32')?32:2},(_,i)=>({rgb:i===0?[0,0,0]:i===1?[255,255,255]:[random()%256,random()%256,random()%256]})),labels=new Int16Array(w*h),rgba=new Uint8ClampedArray(w*h*4);
  if(kind.includes('线性')||kind==='32色混合渐变')palette[1].gradient=linear;
  if(kind.includes('径向')||kind==='32色混合渐变')palette[palette.length-1].gradient=radial;
  if(kind==='32色31层渐变')palette.forEach((c,i)=>{if(i)c.gradient=i%2?linear:radial;});
  if(kind==='黑色条目渐变')palette[0].gradient=radial;
  if(kind==='小数等距'){palette[0].rgb=[100,100,100];palette[1].gradient={type:'linear',x1:0,y1:0,x2:w,y2:0,stops:[{offset:0,color:'#000000'},{offset:1,color:'#c8c8c8'}]};}
  if(kind==='小数纯色'){palette[0].rgb=[99.999999,100.000001,100];palette[1].rgb=[100.000001,99.999999,100];}
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){const i=y*w+x;labels[i]=i%41===0?-1:((x>>>4)+(y>>>4))%palette.length;for(let c=0;c<3;c++)rgba[i*4+c]=kind==='小数等距'?Math.round((100+gradientRgb(palette[1].gradient,x+.5,y+.5)[c])/2):kind==='小数纯色'?100:(random()>>>16)%256;rgba[i*4+3]=[0,127,128,255][(random()>>>16)%4];}
  const cpu=await checkCore(labels,rgba,palette,0,w,h,'cpu'),gpu=await checkCore(labels,rgba,palette,0,w,h,'gpu'),{diff:oldDiff,...legacy}=baselineCore(labels,rgba,palette,0,w,h),current=coreBlackMetrics(labels,rgba,palette,0,w,h),region=Uint8Array.from(labels,(_,i)=>i%5?1:0);
  const restricted=coreBlackMetrics(labels,rgba,palette,0,w,h,region),legacyRestricted=baselineCore(labels,rgba,palette,0,w,h,region);
  rows.push({kind,cpu:cpu.metrics,gpu:gpu.metrics,legacy,diffEqual:oldDiff.every((v,i)=>v===current.diff[i]),regionEqual:restricted.diff.every((v,i)=>v===legacyRestricted.diff[i])&&Object.keys(restricted).every(k=>k==='diff'||restricted[k]===legacyRestricted[k]),report:gpu.report});
 }
 const tiny={labels:new Int16Array([0,1,1,0]),rgba:new Uint8ClampedArray([0,0,0,255,255,255,255,255,255,255,255,127,0,0,0,128]),palette:[{rgb:[0,0,0]},{rgb:[255,255,255]}]},args=[tiny.labels,tiny.rgba,tiny.palette,0,2,2,'gpu'];
 const product=await productCheck(...args),tinyGpu=await checkCore(...args),original=globalThis.OffscreenCanvas;
 const absent=async()=>{globalThis.OffscreenCanvas=undefined;try{return await checkCore(...args);}finally{globalThis.OffscreenCanvas=original;}};
 const capability=async(parameter,value)=>{globalThis.OffscreenCanvas=class extends original{getContext(...a){const gl=super.getContext(...a);return gl&&new Proxy(gl,{get(target,key){if(key==='getParameter')return p=>p===target[parameter]?value:target.getParameter(p);const v=Reflect.get(target,key);return typeof v==='function'?v.bind(target):v;}});}};try{return await checkCore(...args);}finally{globalThis.OffscreenCanvas=original;}};
 const missing=await absent(),uniforms=await capability('MAX_FRAGMENT_UNIFORM_VECTORS',8),texture=await capability('MAX_TEXTURE_SIZE',1),expected=coreBlackMetrics(...args.slice(0,6));delete expected.diff;
 const oversized=await checkCore(tiny.labels,tiny.rgba,Array.from({length:33},(_,i)=>({rgb:[i,i,i]})),0,2,2,'gpu');
 return {rows,product,tinyGpu,missing,uniforms,texture,oversized,expected};
};window.ready=true;`;
const harness=await browserHarness(source,{name:'compute-gpu',args:['--use-angle=swiftshader','--enable-unsafe-swiftshader'],plugins:[{name:'仅测试允许软件渲染',enforce:'pre',transform(code,id){if(id.replaceAll('\\','/').endsWith('/structured/compute.ts'))return code.replace('if(/swiftshader|llvmpipe|software|softpipe|basic render/i.test(renderer))','if(false&&/swiftshader|llvmpipe|software|softpipe|basic render/i.test(renderer))');}}]});
try{
 const result=await harness.page.evaluate(()=>window.test());await fs.writeFile(path.join(evidence,'compute-gpu.json'),JSON.stringify(result,null,2));
 for(const row of result.rows){assert.equal(row.report.device,'GPU',row.kind+': '+JSON.stringify(row.report));assert.deepEqual(row.gpu,row.cpu,row.kind+' GPU 与 CPU 的全部 metrics 必须相等');assert.deepEqual(row.cpu,row.legacy,row.kind+' CPU 优化与2f6083e的全部 metrics 必须相等');assert.equal(row.diffEqual,true,row.kind+' diff 必须逐字节一致');assert.equal(row.regionEqual,true,row.kind+'局部质量回评也须逐字节一致');}
 assert.equal(result.tinyGpu.report.device,'GPU');assert.deepEqual(result.tinyGpu.metrics,result.expected,'2×2边界、Alpha 127/128');
 assert.equal(result.oversized.report.device,'CPU');assert.match(result.oversized.report.reason,/33.*32/);
 assert.equal(result.product.report.device,'CPU');assert.match(result.product.report.reason,/软件渲染/);
 for(const [key,reason] of [['missing',/离屏 WebGL2/],['uniforms',/uniform|常量|上限/],['texture',/纹理.*上限/]]){assert.equal(result[key].report.device,'CPU');assert.match(result[key].report.reason,reason);assert.deepEqual(result[key].metrics,result.expected);}
 assert.deepEqual(harness.errors,[]);console.log('PASS：2/32 色、线性/径向/多段渐变、小数临界、全 metrics 相等及软件渲染/能力回退原因');
}finally{await harness.close();}
