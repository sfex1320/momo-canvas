import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {join,resolve} from 'node:path';
import {mkdir,writeFile} from 'node:fs/promises';
const require=createRequire(import.meta.url),{createCanvas,loadImage}=require(join(process.env.MOMO_QA_NODE_MODULES,'@napi-rs/canvas'));
const {build}=createRequire(require.resolve('vite/package.json'))('esbuild');
const built=await build({entryPoints:['src/core/poster/originalSplit.ts'],bundle:true,platform:'node',format:'cjs',write:false});
await mkdir((process.env.MOMO_QA_CACHE??'work/build-cache/qa/test-poster-original-split')+"/",{recursive:true});const path=resolve((process.env.MOMO_QA_CACHE??'work/build-cache/qa/test-poster-original-split')+"/original.cjs");await writeFile(path,built.outputFiles[0].contents);
const {splitOriginalText,posterTextMask,textRepairPadding}=require(path),r={createCanvas,loadImage};
const source=createCanvas(100,100),sc=source.getContext('2d');sc.fillStyle='white';sc.fillRect(0,0,100,100);sc.fillStyle='red';sc.fillRect(20,20,30,10);
const job={sourceSrc:source.toDataURL('image/png'),sourceSize:{width:100,height:100},sourceHash:'original',texts:[{id:'t',confirmed:true,confirmedText:'测试',sourceBox:[18,18,34,14],sourcePolygon:[[18,18],[52,18],[52,32],[18,32]]}]};
let called=0;
const layers=await splitOriginalText(job,r,async(src,mask)=>{called++;assert.equal(src,job.sourceSrc);const image=await loadImage(mask);assert.equal(image.width,100);const background=createCanvas(100,100);background.getContext('2d').fillStyle='white';background.getContext('2d').fillRect(0,0,100,100);return background.toDataURL('image/png');},new AbortController().signal,()=>{});
assert.equal(called,1);assert.equal(layers[1].sourceTextId,'t');assert.equal(layers[0].role,'background');
const merged=createCanvas(100,100),mc=merged.getContext('2d');for(const l of layers)mc.drawImage(await loadImage(l.src),0,0);
assert.deepEqual(mc.getImageData(0,0,100,100).data,sc.getImageData(0,0,100,100).data,'保留原文字时合成逐像素一致');
await assert.rejects(()=>splitOriginalText({...job,texts:[{...job.texts[0],confirmed:false}]},r,async()=>'',new AbortController().signal,()=>{}),/校对/);
console.log('通过：原图区域分层、独立旧字关联、像素保真及未确认拦截');
const dir=resolve(process.env.MOMO_QA_EVIDENCE??'work/build-cache/qa/p9f/original-split');await mkdir(dir,{recursive:true});
const checks=[{name:'原图区域分层、独立旧字关联、像素保真及未确认拦截',passed:true}];
async function check(name,fn){try{await fn();checks.push({name,passed:true});console.log('通过：'+name);}catch(e){checks.push({name,passed:false,error:e.stack});console.error('失败：'+name+' '+e.message);}}
const text=(id,x,y,w,h)=>({id,confirmed:true,confirmedText:id,sourceBox:[x,y,w,h],sourcePolygon:[[x,y],[x+w,y],[x+w,y+h],[x,y+h]]});
await check('字高12%外扩有2px下限，并使用当前蒙版空间',()=>{assert.equal(textRepairPadding(text('小字',0,0,20,8)),2);assert.equal(textRepairPadding(text('横排',0,0,300,100)),12);assert.equal(textRepairPadding(text('竖排',0,0,50,300)),6);assert.equal(textRepairPadding(text('半尺寸',0,0,150,50)),6);});
await check('4px外发光：旧2px留残影，新外扩完整覆盖且逐像素还原',async()=>{
 const w=360,h=220,t=text('发光标题',70,70,120,90),c=createCanvas(w,h),x=c.getContext('2d');x.fillStyle='#f5f5f5';x.fillRect(0,0,w,h);x.fillStyle='#b8afdd';x.fillRect(66,66,128,98);x.fillStyle='#251957';x.fillRect(70,70,120,90);
 const j={...job,sourceSrc:c.toDataURL(),sourceSize:{width:w,height:h},texts:[t]},old=posterTextMask(j,t,r,w,h,2).getContext('2d').getImageData(0,0,w,h).data,expanded=posterTextMask(j,t,r,w,h,textRepairPadding(t)).getContext('2d').getImageData(0,0,w,h).data;
 assert.equal(old[(100*w+66)*4],0);assert.equal(expanded[(100*w+66)*4],255);
 let received;const layers=await splitOriginalText(j,r,async(src,mask)=>{const m=createCanvas(w,h),mx=m.getContext('2d');mx.drawImage(await loadImage(mask),0,0);received=mx.getImageData(0,0,w,h).data;assert.deepEqual(received,expanded,'修补和原文字裁切必须共用扩张蒙版');const b=createCanvas(w,h),bx=b.getContext('2d');bx.drawImage(await loadImage(src),0,0);const p=bx.getImageData(0,0,w,h);for(let i=0;i<p.data.length;i+=4)if(received[i])p.data.set([245,245,245,255],i);bx.putImageData(p,0,0);return b.toDataURL();},new AbortController().signal,()=>{});
 const merged=createCanvas(w,h),cx=merged.getContext('2d');for(const l of layers)cx.drawImage(await loadImage(l.src),0,0);assert.deepEqual(cx.getImageData(0,0,w,h).data,x.getImageData(0,0,w,h).data);
 const cleared=createCanvas(w,h);cleared.getContext('2d').drawImage(await loadImage(layers[0].src),0,0);assert.deepEqual([...cleared.getContext('2d').getImageData(66,100,1,1).data],[245,245,245,255]);
 await writeFile(resolve(dir,'glow-original.png'),c.toBuffer('image/png'));await writeFile(resolve(dir,'glow-cleared.png'),cleared.toBuffer('image/png'));await writeFile(resolve(dir,'glow-reconstructed.png'),merged.toBuffer('image/png'));
});
await check('两行相距10px：前条裁切层与修补蒙版均不夹带后条字形',async()=>{
 const w=320,h=230,a=text('上方标题',40,30,170,100),b=text('Together',40,140,170,40),c=createCanvas(w,h),x=c.getContext('2d');x.fillStyle='#f5f5f5';x.fillRect(0,0,w,h);x.fillStyle='#322244';x.fillRect(60,40,130,80);x.fillStyle='#147357';x.fillRect(60,140,130,34);
 const j={...job,sourceSrc:c.toDataURL(),sourceSize:{width:w,height:h},texts:[a,b]},masks=[];
 const layers=await splitOriginalText(j,r,async(src,mask)=>{const m=createCanvas(w,h),mx=m.getContext('2d');mx.drawImage(await loadImage(mask),0,0);const md=mx.getImageData(0,0,w,h);masks.push(md.data);const out=createCanvas(w,h),ctx=out.getContext('2d');ctx.drawImage(await loadImage(src),0,0);const p=ctx.getImageData(0,0,w,h);for(let i=0;i<p.data.length;i+=4)if(md.data[i])p.data.set([245,245,245,255],i);ctx.putImageData(p,0,0);return out.toDataURL();},new AbortController().signal,()=>{});
 const upper=createCanvas(w,h),ux=upper.getContext('2d');ux.drawImage(await loadImage(layers[1].src),0,0);const up=ux.getImageData(0,0,w,h).data;
 for(let yy=140;yy<174;yy++)for(let xx=60;xx<190;xx++){const i=(yy*w+xx)*4;assert.equal(masks[0][i],0);assert.equal(up[i+3],0);}
 const merged=createCanvas(w,h),cx=merged.getContext('2d');for(const l of layers)cx.drawImage(await loadImage(l.src),0,0);assert.deepEqual(cx.getImageData(0,0,w,h).data,x.getImageData(0,0,w,h).data,'邻行保护后恒等式仍成立');
 await writeFile(resolve(dir,'neighbor-original.png'),c.toBuffer('image/png'));await writeFile(resolve(dir,'neighbor-upper-layer.png'),upper.toBuffer('image/png'));await writeFile(resolve(dir,'neighbor-reconstructed.png'),merged.toBuffer('image/png'));
});
await check('外扩后蒙版仍拒绝空区域、过大区域及被邻字完全保护的区域',()=>{
 const t=text('覆盖整图',0,0,100,100);assert.throws(()=>posterTextMask({...job,texts:[t]},t,r,100,100,textRepairPadding(t)),/为空或过大/);
 const a=text('前字',20,20,30,20),b=text('保护字',10,10,60,60);assert.throws(()=>posterTextMask({...job,texts:[a,b]},a,r,100,100,2),/为空或过大/);
});
await check('邻字2px保护包含小数坐标的抗锯齿边缘',()=>{
 const a=text('标题',40,30,170,100),b=text('小字',40.25,140.25,170.5,40.5),j={...job,sourceSize:{width:320,height:230},texts:[a,b]};
 const am=posterTextMask(j,a,r,320,230,textRepairPadding(a)).getContext('2d').getImageData(0,0,320,230).data,bm=posterTextMask({...j,texts:[b]},b,r,320,230,2).getContext('2d').getImageData(0,0,320,230).data;
 for(let i=0;i<bm.length;i+=4)if(bm[i])assert.equal(am[i],0,'邻字外扩2px内的任一覆盖像素都应剔除');
});
await writeFile(resolve(dir,'results.json'),JSON.stringify({passed:checks.filter(c=>c.passed).length,failed:checks.filter(c=>!c.passed).length,checks},null,2));process.exitCode=checks.some(c=>!c.passed)?1:0;
