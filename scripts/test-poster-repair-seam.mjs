import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {createServer} from 'node:http';
const require=createRequire(import.meta.url),{build}=createRequire(require.resolve('vite/package.json'))('esbuild');
const {createCanvas,loadImage}=require(join(process.env.MOMO_QA_NODE_MODULES,'@napi-rs/canvas'));
const {chromium}=require(join(process.env.MOMO_QA_NODE_MODULES,'playwright'));
const dir=resolve(process.env.MOMO_QA_EVIDENCE??'work/build-cache/qa/p9g/seam'),cache=resolve(process.env.MOMO_QA_CACHE??'work/build-cache/qa/p9g/seam-modules');
await mkdir(dir,{recursive:true});await mkdir(cache,{recursive:true});
const built=await build({entryPoints:['src/core/poster/modelRepair.ts'],bundle:true,platform:'node',format:'cjs',write:false});
await writeFile(join(cache,'model.cjs'),built.outputFiles[0].contents);const q=require(join(cache,'model.cjs'));
const checks=[],metrics={};let failed=0;
async function check(name,fn){try{await fn();checks.push({name,passed:true});console.log('通过：'+name);}catch(e){failed++;checks.push({name,passed:false,error:e.stack});console.error('失败：'+name+' '+e.message);}}
const canvasPixels=(data,w,h)=>{const c=createCanvas(w,h),x=c.getContext('2d'),p=x.createImageData(w,h);p.data.set(data);x.putImageData(p,0,0);return c;};
async function pixels(path,w,h){const im=await loadImage(path),c=createCanvas(w??im.width,h??im.height),x=c.getContext('2d');x.drawImage(im,0,0,c.width,c.height);return {data:x.getImageData(0,0,c.width,c.height).data,w:c.width,h:c.height};}
function mask(w,h,x,y,mw,mh){const p=new Uint8ClampedArray(w*h*4);for(let yy=0;yy<h;yy++)for(let xx=0;xx<w;xx++){const i=(yy*w+xx)*4;p[i+3]=255;if(xx>=x&&xx<x+mw&&yy>=y&&yy<y+mh)p[i]=p[i+1]=p[i+2]=255;}return p;}
// 指标独立于生产距离场：枚举欧氏半径3内的偏移，分别取内/外环带均值的绝对差。
function rings(m,w,h){const inside=[],outside=[],offsets=[];for(let y=-3;y<=3;y++)for(let x=-3;x<=3;x++)if(x*x+y*y<=9&&(x||y))offsets.push([x,y]);
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){const i=(y*w+x)*4,a=!!(m[i]&&m[i+3]);for(const [dx,dy]of offsets){const xx=x+dx,yy=y+dy;if(xx<0||xx>=w||yy<0||yy>=h)continue;const j=(yy*w+xx)*4;if(a!==!!(m[j]&&m[j+3])){(a?inside:outside).push(i);break;}}}return {inside,outside};}
function jump(data,r){const mean=ids=>[0,1,2].map(c=>ids.reduce((s,i)=>s+data[i+c],0)/ids.length),a=mean(r.inside),b=mean(r.outside);return {mean:a.reduce((s,v,c)=>s+Math.abs(v-b[c]),0)/3,inside:a,outside:b};}
// 错位深色带的正负跳变会相互抵消；逐对累计边界相邻像素的绝对差。
function edgeJump(data,m,w,h){let total=0,count=0;for(let y=0;y<h;y++)for(let x=0;x<w;x++){const i=(y*w+x)*4;for(const [xx,yy]of [[x+1,y],[x,y+1]]){if(xx>=w||yy>=h)continue;const j=(yy*w+xx)*4;if(!!m[i]===!!m[j])continue;for(let c=0;c<3;c++)total+=Math.abs(data[i+c]-data[j+c]);count+=3;}}return total/count;}
function outsideSame(out,source,m){let changed=0;for(let i=0;i<m.length;i+=4)if(!m[i]||!m[i+3])for(let c=0;c<4;c++)if(out[i+c]!==source[i+c])changed++;assert.equal(changed,0,'蒙版外必须逐字节不变');}
function synthetic(w=512,h=320,structure=false){const original=new Uint8ClampedArray(w*h*4),generated=new Uint8ClampedArray(w*h*4),m=mask(w,h,w/4,h/4,w/2,h/2);let seed=371;
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){const i=(y*w+x)*4,bias=20-15*x/(w-1);seed=(Math.imul(seed,1664525)+1013904223)>>>0;const noise=(seed/2**32-.5)*4;
  original[i]=85+70*x/w+5*Math.sin(y/13);original[i+1]=100+40*y/h+5*Math.cos(x/19);original[i+2]=130+25*x/w+3*Math.sin((x+y)/17);original[i+3]=generated[i+3]=255;
  for(let c=0;c<3;c++)generated[i+c]=original[i+c]+bias+noise;
  if(structure&&x>=w/4-5&&x<w/4+7&&y>h*.32&&y<h*.68)for(let c=0;c<3;c++)generated[i+c]-=90;
 }return {original,generated,mask:m,w,h};}
await check('导出离线接缝校正函数',()=>assert.equal(typeof q.harmonizeRepairPatch,'function'));
for(const structure of [false,true])await check(structure?'错位深色带被中值与有界校正抑制，接缝不恶化':'平滑偏移场加噪声：校正后接缝跳变≤3',async()=>{
 const s=synthetic(512,320,structure),r=rings(s.mask,s.w,s.h),before=q.mergeRepairPixels(s.original,s.generated,s.mask),result=q.harmonizeRepairPatch(s.original,s.generated,s.mask,s.w,s.h),after=q.mergeRepairPixels(s.original,result.pixels,s.mask);
 const a=jump(before,r),b=jump(after,r),localBefore=edgeJump(before,s.mask,s.w,s.h),localAfter=edgeJump(after,s.mask,s.w,s.h);metrics[structure?'structure':'synthetic']={before:a,after:b,edgeBefore:localBefore,edgeAfter:localAfter,meanDeltaRgb:result.meanDeltaRgb,maxCorrection:result.maxCorrection};
 if(structure)assert.ok(localAfter<=localBefore,JSON.stringify(metrics.structure));else{assert.ok(a.mean>8,JSON.stringify(a));assert.ok(b.mean<=3,JSON.stringify(metrics.synthetic));}assert.ok(result.maxCorrection<=64);outsideSame(after,s.original,s.mask);
 for(const [label,data]of [['before',before],['after',after]])await writeFile(join(dir,`${structure?'structure':'synthetic'}-${label}.png`),canvasPixels(data,s.w,s.h).toBuffer('image/png'));
});
await check('透明像素跳过RGB校正，Alpha不动，输入源图与蒙版不变',()=>{
 const s=synthetic(128,96),original=new Uint8ClampedArray(s.original),m=new Uint8ClampedArray(s.mask);for(let i=0;i<s.original.length;i+=4){if(i%28===0)s.original[i+3]=0;if(i%44===0)s.generated[i+3]=0;}
 const result=q.harmonizeRepairPatch(s.original,s.generated,s.mask,s.w,s.h);
 for(let i=0;i<s.original.length;i+=4){assert.equal(result.pixels[i+3],s.generated[i+3]);if(!s.original[i+3]||!s.generated[i+3])assert.deepEqual(result.pixels.slice(i,i+3),s.generated.slice(i,i+3));}
 assert.deepEqual(s.mask,m);for(let i=0;i<s.original.length;i++)if(i%4!==3)assert.equal(s.original[i],original[i]);
 outsideSame(q.mergeRepairPixels(s.original,result.pixels,s.mask),s.original,s.mask);
 assert.throws(()=>q.harmonizeRepairPatch(s.original,s.generated,s.mask,0,s.h),/尺寸/);
 assert.throws(()=>q.harmonizeRepairPatch(s.original,s.generated.subarray(4),s.mask,s.w,s.h),/尺寸/);
 const empty=new Uint8ClampedArray(s.mask.length);assert.deepEqual(q.harmonizeRepairPatch(s.original,s.generated,empty,s.w,s.h).pixels,s.generated);
});
await check('真实T6夹具接缝跳变降低≥60%，蒙版外逐字节不变',async()=>{
 const fixture=resolve('work/build-cache/parts-fixtures/poster-repair'),source=await pixels(join(fixture,'source.png')),raw=await pixels(join(fixture,'model-raw-sunburst.png'),source.w,source.h),m=await pixels(join(fixture,'mask.png')),current=await pixels(join(fixture,'merged-current.png'));
 assert.equal(m.w,source.w);assert.equal(m.h,source.h);const r=rings(m.data,source.w,source.h),result=q.harmonizeRepairPatch(source.data,raw.data,m.data,source.w,source.h),out=q.mergeRepairPixels(source.data,result.pixels,m.data);
 const before=jump(current.data,r),after=jump(out,r),reduction=1-after.mean/before.mean;metrics.real={before,after,reduction,meanDeltaRgb:result.meanDeltaRgb,maxCorrection:result.maxCorrection,size:[source.w,source.h],ringCounts:[r.inside.length,r.outside.length]};
 outsideSame(out,source.data,m.data);assert.ok(reduction>=.6,JSON.stringify(metrics.real));
 const xs=r.inside.map(i=>(i/4)%source.w),ys=r.inside.map(i=>Math.floor(i/4/source.w)),x=Math.max(0,Math.min(...xs)-32),y=Math.max(0,Math.min(...ys)-32),w=Math.min(source.w-x,Math.max(...xs)-x+33),h=Math.min(source.h-y,Math.max(...ys)-y+33);
 const contact=createCanvas(w*3,h),cc=contact.getContext('2d');
 for(const [index,label,data]of [[0,'source',source.data],[1,'before',current.data],[2,'after',out]]){const c=createCanvas(w,h);c.getContext('2d').drawImage(canvasPixels(data,source.w,source.h),x,y,w,h,0,0,w,h);await writeFile(join(dir,`real-${label}-crop.png`),c.toBuffer('image/png'));cc.drawImage(c,index*w,0);}
 await writeFile(join(dir,'real-comparison.jpg'),contact.toBuffer('image/jpeg',90));await writeFile(join(dir,'real-after.png'),canvasPixels(out,source.w,source.h).toBuffer('image/png'));
});
await check('repair接入生产调用，色调与已有尺寸提示并存，replace/regenerate不变',async()=>{
 const s=synthetic(128,96),src=canvasPixels(s.original,s.w,s.h).toDataURL(),raw=canvasPixels(s.generated,s.w,s.h).toDataURL(),ms=canvasPixels(s.mask,s.w,s.h).toDataURL(),card={protocol:'openai',model:'gpt-image-2.5-sunburst'},renderer={createCanvas,loadImage};let calls=0;
 const generate=async(_,req)=>{calls++;req.onRequestSpec?.({requestedSize:'2048x1536'});return [raw];};
 const result=await q.modelRepair(src,ms,card,{operation:'repair',resolution:'original',quality:'auto',prompt:'去字'},new AbortController().signal,()=>{},renderer,generate);
 assert.match(result.diagnostic.notice,/2048x1536/);assert.match(result.diagnostic.notice,/已按边界色调校正（平均 ΔRGB/);assert.equal(calls,1);
 const repaired=await pixels(result.src),r=rings(s.mask,s.w,s.h);assert.ok(jump(repaired.data,r).mean<=3);outsideSame(repaired.data,s.original,s.mask);
 for(const operation of ['replace','regenerate']){const replacement=await q.modelRepair(src,ms,card,{operation,resolution:'original',quality:'auto',prompt:'换背景'},new AbortController().signal,()=>{},renderer,generate);assert.doesNotMatch(replacement.diagnostic.notice,/边界色调/);assert.deepEqual((await pixels(replacement.src)).data,s.generated);}
});
await check('缺省operation也做边界色调校正，蒙版外逐字节不变',async()=>{
 const s=synthetic(128,96),src=canvasPixels(s.original,s.w,s.h).toDataURL(),raw=canvasPixels(s.generated,s.w,s.h).toDataURL(),ms=canvasPixels(s.mask,s.w,s.h).toDataURL();
 const result=await q.modelRepair(src,ms,{protocol:'openai',model:'gpt-image-2.5-sunburst'},{resolution:'original',quality:'auto',prompt:'去字'},new AbortController().signal,()=>{},{createCanvas,loadImage},async()=>[raw]);
 assert.match(result.diagnostic.notice??'',/已按边界色调校正/);const repaired=await pixels(result.src);outsideSame(repaired.data,s.original,s.mask);assert.ok(jump(repaired.data,rings(s.mask,s.w,s.h)).mean<=3);
});
await check('operation=replace不做边界色调校正，整层候选像素保留',async()=>{
 const s=synthetic(128,96),src=canvasPixels(s.original,s.w,s.h).toDataURL(),raw=canvasPixels(s.generated,s.w,s.h).toDataURL(),ms=canvasPixels(s.mask,s.w,s.h).toDataURL();
 const result=await q.modelRepair(src,ms,{protocol:'openai',model:'gpt-image-2.5-sunburst'},{operation:'replace',resolution:'original',quality:'auto',prompt:'换背景'},new AbortController().signal,()=>{},{createCanvas,loadImage},async()=>[raw]);
 assert.doesNotMatch(result.diagnostic.notice??'',/已按边界色调校正/);assert.deepEqual((await pixels(result.src)).data,s.generated);
});
await check('Chromium 4096²、50%面积蒙版校正耗时<1.5秒',async()=>{
 const b=await build({entryPoints:['src/core/poster/modelRepair.ts'],bundle:true,platform:'browser',format:'esm',write:false});
 const server=createServer((req,res)=>{res.setHeader('Content-Type',req.url==='/model.js'?'text/javascript':'text/html');res.end(req.url==='/model.js'?b.outputFiles[0].contents:'<html><meta charset="utf-8"><script type="module">import {harmonizeRepairPatch} from "/model.js";window.harmonize=harmonizeRepairPatch;</script></html>');});await new Promise(r=>server.listen(Number(process.env.MOMO_QA_PORT??1960),'127.0.0.1',r));
 const browser=await chromium.launch({headless:true}),page=await browser.newPage();try{
  await page.goto(`http://127.0.0.1:${server.address().port}`, { timeout: 120000 });await page.waitForFunction(()=>typeof window.harmonize==='function',{},{timeout:3000});
  metrics.performance=await page.evaluate(()=>{const w=4096,h=4096,n=w*h,o=new Uint8ClampedArray(n*4),g=new Uint8ClampedArray(n*4),m=new Uint8ClampedArray(n*4);for(let y=0;y<h;y++)for(let x=0;x<w;x++){const i=(y*w+x)*4,v=80+Math.round(50*x/w),bias=20-15*x/w;o[i]=o[i+1]=o[i+2]=v;g[i]=g[i+1]=g[i+2]=v+bias;o[i+3]=g[i+3]=m[i+3]=255;if(x>=1024&&x<3072)m[i]=m[i+1]=m[i+2]=255;}
   window.harmonize(o.subarray(0,256*4),g.subarray(0,256*4),m.subarray(0,256*4),16,16);
   const start=performance.now(),result=window.harmonize(o,g,m,w,h),ms=performance.now()-start;let outsideChanges=0,alphaChanges=0;for(let i=0;i<o.length;i+=4){if(!m[i])for(let c=0;c<4;c++)if(result.pixels[i+c]!==g[i+c])outsideChanges++;if(result.pixels[i+3]!==g[i+3])alphaChanges++;}return {ms,outsideChanges,alphaChanges,meanDeltaRgb:result.meanDeltaRgb,maxCorrection:result.maxCorrection,userAgent:navigator.userAgent};});
  assert.ok(metrics.performance.ms<1500,JSON.stringify(metrics.performance));assert.equal(metrics.performance.outsideChanges,0);assert.equal(metrics.performance.alphaChanges,0);assert.ok(metrics.performance.maxCorrection<=64);
 }finally{await browser.close();await new Promise(r=>server.close(r));}
});
await writeFile(join(dir,'results.json'),JSON.stringify({passed:checks.length-failed,failed,checks,metrics},null,2));console.log(JSON.stringify({passed:checks.length-failed,failed,metrics}));process.exitCode=failed?1:0;
