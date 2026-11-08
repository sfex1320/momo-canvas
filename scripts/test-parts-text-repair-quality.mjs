import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
process.env.MOMO_QA_CACHE??=resolve('work/build-cache/p16-t');
process.env.MOMO_QA_EVIDENCE??=resolve('docs/qa/p16/t');
const {runtimeQA}=await import('./qa/p13-parts-runtime.mjs');
const {report}=await import('./qa/p13-text-harness.mjs');
const sofa='data:image/png;base64,'+(await readFile('work/build-cache/p16-fixtures/sofa-src.png')).toString('base64');
const result=await runtimeQA(page=>page.evaluate(async sofa=>{
 const q=window.qa,image=new Image();image.src=sofa;await image.decode();
 const mask=(w,h,box)=>{const c=document.createElement('canvas');c.width=w;c.height=h;const x=c.getContext('2d');x.fillStyle='#000';x.fillRect(0,0,w,h);x.fillStyle='#fff';x.fillRect(...box);return c;};
 const probes=[];
 for(const box of [[600,900,300,200],[1000,1350,550,400],[1000,1450,400,250],[1100,1450,300,250],[1050,1400,300,160],[1120,1480,220,80],[1700,1500,300,200]]){
  const c=document.createElement('canvas');c.width=image.width;c.height=image.height;const cx=c.getContext('2d');cx.drawImage(image,0,0);const p=cx.getImageData(...box).data;let alpha=0,min=255,r=0,g=0,b=0;for(let i=0;i<p.length;i+=4){alpha+=p[i+3];min=Math.min(min,p[i+3]);r+=p[i];g+=p[i+1];b+=p[i+2];}
  probes.push({box,mean:[r,g,b,alpha].map(v=>v/(p.length/4)),minAlpha:min,...await q.repair.inspectPartTextRepair(sofa,mask(image.width,image.height,box))});
 }
 const samples=[];
 for(const kind of ['flat','texture','texture-loss','transition','gradient']){
  const c=document.createElement('canvas');c.width=400;c.height=240;const x=c.getContext('2d');x.fillStyle='#40a060';x.fillRect(0,0,400,240);
  if(kind.startsWith('texture'))for(let y=0;y<240;y+=4)for(let xx=0;xx<400;xx+=4){x.fillStyle=(xx+y)%8?'#308050':'#60b080';x.fillRect(xx,y,4,4);}
  if(kind==='texture-loss'){x.fillStyle='#308050';x.fillRect(100,80,160,60);}
  if(kind==='transition'){x.fillStyle='#777755';x.fillRect(100,80,160,60);}
  if(kind==='gradient'){const g=x.createLinearGradient(0,0,400,0);g.addColorStop(0,'#208050');g.addColorStop(1,'#80d090');x.fillStyle=g;x.fillRect(0,0,400,240);}
  samples.push({kind,...await q.repair.inspectPartTextRepair(c.toDataURL(),mask(400,240,[100,80,160,60]))});
 }
 return {size:[image.width,image.height],probes,samples};
},sofa),{extraSource:`import * as repair from './src/core/partsTextRepair';window.qa.repair=repair;`});
await report('repair-quality',result);
console.log(JSON.stringify(result,null,2));
for(const kind of ['flat','texture','gradient'])assert.equal(result.samples.find(s=>s.kind===kind).suspected,false,kind);
for(const kind of ['texture-loss','transition'])assert.equal(result.samples.find(s=>s.kind===kind).suspected,true,kind);
assert.ok(result.probes.slice(1,-1).every(p=>p.suspected),'真实沙发糊块的五种包围框都应被拦下');
assert.equal(result.probes[0].suspected,false,'任务中的近似坐标实际为鹿头，应保持正常');
assert.equal(result.probes.at(-1).suspected,false,'沙发正常区域不得误拦');
assert.equal(result.samples.find(s=>s.kind==='texture-loss').novelFraction,0,'纹理损失样本使用周边已有主色，独立验证纹理守门');
