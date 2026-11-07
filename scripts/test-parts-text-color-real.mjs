import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFile,readdir,mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
process.env.MOMO_QA_CACHE??=resolve('work/build-cache/p13-textq');
process.env.MOMO_QA_EVIDENCE??=resolve('docs/qa/p13/p13-textq');
const {browserQA,report,evidence}=await import('./qa/p13-text-harness.mjs');
const root='work/build-cache/parts-fixtures/p13-multisample-rows';
const samples=[];for(const file of (await readdir(root)).filter(f=>f.endsWith('.json')).sort()){
 const sample=JSON.parse(await readFile(root+'/'+file,'utf8'));sample.src='data:image/png;base64,'+(await readFile(sample.path)).toString('base64');samples.push(sample);
}
const p12=execFileSync('git',['show','2f6083e:src/core/partsTextColor.ts'],{encoding:'utf8'});
const w2=execFileSync('git',['show','9f04125278a900a6c6c70ac350c3ee646734bc65:src/core/partsTextColor.ts'],{encoding:'utf8'});
const plugin={name:'真实取色只读基线',setup(b){b.onResolve({filter:/^p13-color-(p12|w2)$/},args=>({path:args.path,namespace:'p13-color'}));b.onLoad({filter:/.*/,namespace:'p13-color'},args=>({contents:args.path.endsWith('p12')?p12:w2,loader:'ts'}));}};
const result=await browserQA(`import * as q from './src/core/partsTextColor';import * as p12 from 'p13-color-p12';import * as w2 from 'p13-color-w2';window.qa={...q,p12:p12.sampleTextColor,w2:w2.sampleTextColor};`,page=>page.evaluate(async samples=>{
 const q=window.qa,rows=[],timings=[],benchmarks=[],crops=[];
 const rgb=s=>s.slice(1).match(/../g).map(v=>parseInt(v,16)),delta=(a,b)=>Math.max(...a.map((v,k)=>Math.abs(v-b[k])));
 const median=a=>{a.sort((a,b)=>a-b);return a[a.length>>1]??0;},color=a=>[0,1,2].map(k=>median(a.map(p=>p[k])));
 const inside=(x,y,r)=>{let hit=false;const p=r.polygon;for(let i=0,j=p.length-1;i<p.length;j=i++)if((p[i][1]>y)!==(p[j][1]>y)&&x<(p[j][0]-p[i][0])*(y-p[i][1])/(p[j][1]-p[i][1])+p[i][0])hit=!hit;return hit;};
 // 独立核验：稳定像素与附近方环中位数的差，取有至少 8 像素支持的最大对比度。
 function contrast(d,w,h,r,selected){
  const [bx,by,bw,bh]=r.box,radius=Math.max(3,Math.round(Math.min(bw,bh)*.18)),points=[];
  const pixel=(x,y)=>{const k=(Math.max(0,Math.min(h-1,y))*w+Math.max(0,Math.min(w-1,x)))*4;return [d[k],d[k+1],d[k+2]];};
  const step=Math.max(1,Math.floor(Math.sqrt(bw*bh/12000)));
  for(let y=Math.max(1,Math.floor(by));y<Math.min(h-1,by+bh);y+=step)for(let x=Math.max(1,Math.floor(bx));x<Math.min(w-1,bx+bw);x+=step){
   if(!inside(x+.5,y+.5,r)||d[(y*w+x)*4+3]<200)continue;const p=pixel(x,y);
   if([[1,0],[-1,0],[0,1],[0,-1]].filter(([a,b])=>delta(p,pixel(x+a,y+b))<=18).length<3)continue;
   const ring=[];for(let k=-radius;k<=radius;k+=Math.max(1,Math.round(radius/4)))ring.push(pixel(x+k,y-radius),pixel(x+k,y+radius),pixel(x-radius,y+k),pixel(x+radius,y+k));
   const bg=color(ring);points.push({contrast:delta(p,bg),bg});
  }
  points.sort((a,b)=>b.contrast-a.contrast);const support=8,maximum=points[Math.min(points.length-1,support-1)]?.contrast??0;
  const bg=color(points.slice(0,Math.max(support,Math.ceil(points.length*.02))).map(p=>p.bg));
  const selectedContrast=delta(rgb(selected),bg);return {maximum,selectedContrast,ratio:maximum?selectedContrast/maximum:1,background:bg,support,stablePixels:points.length};
 }
 for(const sample of samples){
  const im=new Image();im.src=sample.src;await im.decode();const c=document.createElement('canvas');
  const b=sample.crop??[0,0,1,1],sx=Math.max(0,Math.round(b[0]*im.width)),sy=Math.max(0,Math.round(b[1]*im.height));
  c.width=Math.min(im.width,Math.round((b[0]+b[2])*im.width))-sx;c.height=Math.min(im.height,Math.round((b[1]+b[3])*im.height))-sy;
  const ctx=c.getContext('2d',{willReadFrequently:true});ctx.drawImage(im,sx,sy,c.width,c.height,0,0,c.width,c.height);const d=ctx.getImageData(0,0,c.width,c.height).data;
  if(sample.input.workingSize){if(c.width!==sample.input.workingSize.width||c.height!==sample.input.workingSize.height)throw Error(sample.id+' 夹具工作尺寸不符');}
  for(const r of sample.rows){
   const start=performance.now(),before=q.p12(d,c.width,c.height,r),t1=performance.now(),w2=q.w2(d,c.width,c.height,r),t2=performance.now(),after=q.sampleTextColor(d,c.width,c.height,r),t3=performance.now();
   const value=rgb(after.color),truth=r.truth,truthPass=truth?(truth.max===undefined||value.every(v=>v<=truth.max))&&(truth.min===undefined||value.every(v=>v>=truth.min))&&(!truth.near||value.every((v,k)=>Math.abs(v-rgb(truth.near)[k])<=truth.tol)):undefined;
   rows.push({sample:sample.id,index:r.index,text:r.text,box:r.box,p12:before.color,w2:r.w2Color,w2Recomputed:w2.color,color:after.color,candidates:after.candidates,confidence:after.confidence,background:after.background,truth,truthPass,...(!truth?{contrast:contrast(d,c.width,c.height,r,after.color)}:{})});
   timings.push({sample:sample.id,index:r.index,pixels:r.box[2]*r.box[3],p12:t1-start,w2:t2-t1,current:t3-t2});
   if(truth&&!truthPass){const crop=document.createElement('canvas'),pad=8;crop.width=Math.ceil(r.box[2])+2*pad;crop.height=Math.ceil(r.box[3])+2*pad;crop.getContext('2d').drawImage(c,r.box[0]-pad,r.box[1]-pad,crop.width,crop.height,0,0,crop.width,crop.height);crops.push({sample:sample.id,index:r.index,png:crop.toDataURL()});}
  }
  for(const r of sample.rows.filter(r=>r.box[2]*r.box[3]>=300000)){
   const measured={sample:sample.id,index:r.index,pixels:r.box[2]*r.box[3],w2:[],current:[]};
   for(let trial=0;trial<3;trial++)for(const kind of trial%2?['current','w2']:['w2','current']){const start=performance.now();(kind==='w2'?q.w2:q.sampleTextColor)(d,c.width,c.height,r);measured[kind].push(performance.now()-start);}
   measured.w2Median=median(measured.w2);measured.currentMedian=median(measured.current);measured.ratio=measured.currentMedian/measured.w2Median;benchmarks.push(measured);
  }
 }
 return {rows,timings,benchmarks,crops};
},samples),{plugins:[plugin]});
const truth=result.rows.filter(r=>r.truth),unknown=result.rows.filter(r=>!r.truth),failures=truth.filter(r=>!r.truthPass),invariantFailures=unknown.filter(r=>r.contrast.ratio<.6);
result.summary={rows:result.rows.length,truth:truth.length,truthPassed:truth.length-failures.length,invariants:unknown.length,invariantsPassed:unknown.length-invariantFailures.length,failures,invariantFailures};
const md=['| 样本/行 | 文字 | P12 | W2 | 新算法 | truth | 结果 |','|---|---|---|---|---|---|---|',...result.rows.map(r=>`| ${r.sample}/${r.index} | ${r.text.replaceAll('|','\\|')} | ${r.p12} | ${r.w2} | ${r.color} | ${r.truth?JSON.stringify(r.truth):'对比度≥60%'} | ${r.truth?r.truthPass?'通过':'失败':(r.contrast.ratio>=.6?'通过':'失败')+' '+r.contrast.ratio.toFixed(3)} |`)];
await mkdir(evidence,{recursive:true});for(const crop of result.crops)await writeFile(`${evidence}/color-disputed-${crop.sample}-${crop.index}.png`,Buffer.from(crop.png.split(',')[1],'base64'));result.crops=result.crops.map(({png,...crop})=>crop);
await writeFile(evidence+'/color-rows.md',md.join('\n')+'\n');await report('color-real',result);console.log(md.join('\n'));console.log(JSON.stringify(result.summary,null,2));console.log('大行耗时：'+JSON.stringify(result.benchmarks));
assert.equal(result.rows.length,109);assert.equal(truth.length,78);assert.equal(unknown.length,31);assert.ok(result.benchmarks.length>=2&&result.benchmarks.every(b=>b.ratio<=2),'大行耗时不可超过 W2 两倍');assert.equal(failures.length,0,'truth 不可改：失败逐行见 color-real.json');assert.equal(invariantFailures.length,0,'无 truth 行须满足 60% 对比度');
