/** P13-W8：自动色相保留、渐变色带抑制及固定颜色合同；全部本地字节。 */
import fs from 'node:fs/promises';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {execFileSync} from 'node:child_process';
import test from 'node:test';
import assert from 'node:assert/strict';
import {backend,build} from './vector-structured-test-utils.mjs';
const cache=path.resolve(process.env.MOMO_QA_CACHE??'work/build-cache/p13-vcolor'),out=path.resolve(process.env.MOMO_QA_EVIDENCE??process.env.MOMO_QA_OUT??"work/build-cache/qa/test-vector-auto-hue");
await fs.mkdir(cache,{recursive:true});await fs.mkdir(out,{recursive:true});
for(const key of ['TEMP','TMP','TMPDIR'])process.env[key]=cache;
const entry="export {structuredRedraw} from './src/core/vectorRebuild/structured/pipeline';export {fitGradientRegion} from './src/core/vectorRebuild/structured/gradientRegions';export {gradientRgb} from './src/core/vectorRebuild/structured/gradientPaint';export * from './src/core/vectorRebuild/structured/colorMerge';";
async function load(baseline=false){
 const r=await build({stdin:{contents:entry,resolveDir:process.cwd()},bundle:true,write:false,format:'esm',platform:'node',plugins:baseline?[{name:'第12轮只读对照',setup(b){b.onLoad({filter:/\.ts$/},a=>{const file=path.relative(process.cwd(),a.path).replaceAll('\\','/');if(file.startsWith('src/'))return {loader:'ts',contents:execFileSync('git',['show','2f6083e:'+file],{encoding:'utf8',maxBuffer:10*1024*1024})};});}}]:[]});
 const file=path.join(cache,baseline?'auto-hue-before.mjs':'auto-hue-after.mjs');await fs.writeFile(file,r.outputFiles[0].text);return import(pathToFileURL(file).href+'?'+Date.now());
}
const api=await load(),before=await load(true),rows=[],options={gradient:'auto',layering:'stacked'};
const palette=p=>p.palette.map(c=>({hex:c.hex,pixels:c.pixels,gradient:c.gradient}));
const sample=(p,w,box,predicate=()=>true,rgba)=>{
 const counts=new Map();for(let y=box[1];y<box[3];y++)for(let x=box[0];x<box[2];x++){const i=y*w+x;if(!predicate(Array.from(rgba.slice(i*4,i*4+3))))continue;const id=p.labels[i];if(id>=0)counts.set(id,(counts.get(id)??0)+1);}
 assert.ok(counts.size,'取样区域须含足够源像素');const [id,count]=[...counts].sort((a,b)=>b[1]-a[1])[0];return {id,count,total:[...counts.values()].reduce((a,b)=>a+b,0),color:p.palette[id]};
};
function flatFixture(){
 const w=200,h=160,rgba=new Uint8ClampedArray(w*h*4);for(let y=0;y<h;y++)for(let x=0;x<w;x++)rgba.set(y>100?[244,194,49,255]:[248,242,218,255],(y*w+x)*4);
 for(const [box,color] of [[[20,20,70,35],[85,41,21]],[[25,110,75,125],[51,83,35]]])for(let y=box[1];y<box[3];y++)for(let x=box[0];x<box[2];x++)rgba.set([...color,255],(y*w+x)*4);
 return {rgba,width:w,height:h};
}
test('窄转折渐变按误差放置色标，保持线性方向与真实 RGB 色场',()=>{
 const w=200,h=120,rgba=new Uint8ClampedArray(w*h*4),stops=[[0,[245,180,110]],[.08,[245,215,160]],[.22,[190,110,70]],[.63,[180,80,60]],[1,[150,60,30]]];
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){const t=x/(w-1),j=Math.max(1,stops.findIndex(s=>s[0]>=t)),a=stops[j-1],b=stops[j],f=(t-a[0])/(b[0]-a[0]);rgba.set([...a[1].map((v,c)=>v*(1-f)+b[1][c]*f),255],(y*w+x)*4);}
 const pixels=Array.from({length:w*h},(_,i)=>i),g=api.fitGradientRegion(pixels,rgba,w,h);assert.ok(g);let error=0;
 for(const i of pixels){const rgb=api.gradientRgb(g,i%w+.5,Math.floor(i/w)+.5);for(let c=0;c<3;c++)error+=Math.abs(rgb[c]-rgba[i*4+c]);}
 rows.push({name:'窄转折渐变',type:g.type,stops:g.stops,mae:error/(w*h*3)});
 assert.equal(g.type,'linear');assert.ok(error/(w*h*3)<=1,'自适应色标 MAE ≤ 1');assert.ok(g.stops.length<=13,'色标预算固定有界');
});
test('自动模式保留小面积棕字与绿叶；固定颜色数及旧关闭路径不变',()=>{
 const f=flatFixture(),p=api.prepareColorPalette(f.rgba,f.width,f.height,options),a=p.labels[25*f.width+40],b=p.labels[115*f.width+40];
 assert.notEqual(a,b,'小面积异色不得合并');assert.ok(p.palette.length<=12,'自动颜色上限');
 for(const colorCount of [2,3,8,32]){const o={...options,colorCount,gradient:'off'};assert.deepEqual(api.prepareColorPalette(f.rgba,f.width,f.height,o),before.prepareColorPalette(f.rgba,f.width,f.height,o));}
 for(const o of [undefined,{gradient:'off',layering:'cutout'}])assert.deepEqual(api.prepareColorPalette(f.rgba,f.width,f.height,o),before.prepareColorPalette(f.rgba,f.width,f.height,o));
 rows.push({name:'合成小面积异色',palette:palette(p)});
});
test('近灰色、孤立彩色噪点不增色，多色连通块受自动上限约束',()=>{
 const w=240,h=160,base=new Uint8ClampedArray(w*h*4),o={gradient:'off',layering:'stacked'};
 for(let y=0;y<h;y++)for(let x=0;x<w;x++)base.set(x<80?[250,248,247,255]:x<160?[160,161,158,255]:[40,42,41,255],(y*w+x)*4);
 const grey=api.prepareColorPalette(base,w,h,o),old=before.prepareColorPalette(base,w,h,o);assert.deepEqual(grey,old,'低彩度区域不产生新色相');
 const noisy=base.slice();for(let y=5;y<h-4;y+=9)for(let x=5;x<w-4;x+=9)for(let dy=0;dy<3;dy++)for(let dx=0;dx<3;dx++)noisy.set([40,180,70,255],((y+dy)*w+x+dx)*4);
 const noise=api.prepareColorPalette(noisy,w,h,o),noiseBase=before.prepareColorPalette(noisy,w,h,o);assert.equal(noise.palette.length,noiseBase.palette.length,'面积累积不能把孤立噪点提升为主色');
 const many=base.slice();for(let n=0;n<24;n++){const hue=n*Math.PI/12,rgb=[0,2,4].map(phase=>Math.round(125+105*Math.cos(hue+phase*Math.PI/3)));for(let y=0;y<24;y++)for(let x=0;x<24;x++)many.set([...rgb,255],((Math.floor(n/8)*45+y+10)*w+(n%8)*30+x+3)*4);}
 const p=api.prepareColorPalette(many,w,h,o);assert.ok(p.palette.length<=12,'自动颜色数有硬上限');assert.ok(p.labels.every(id=>id>=0&&id<p.palette.length),'全部标签引用有效颜色');
 for(let i=0;i<w*h;i++)assert.ok(Math.abs(p.coverages.reduce((n,c)=>n+c[i],0)-1)<1e-6,'迁移颜色保留源 Alpha');
 rows.push({name:'噪点与颜色预算',grey:grey.palette.length,noise:noise.palette.length,noiseBaseline:noiseBase.palette.length,many:p.palette.length});
});
test('秋日海报原图区域取样：棕字与绿叶独立，预览与真实管线一致',async()=>{
 const f=await backend.decode(await fs.readFile('work/build-cache/parts-fixtures/autumn-poster-crop.png')),w=f.width,h=f.height;
 const p=api.prepareColorPalette(f.rgba,w,h,options),old=before.prepareColorPalette(f.rgba,w,h,options);
 const pick=p=>({brown:sample(p,w,[49,215,340,375],c=>c[0]<130&&c[0]>c[1]*1.2&&c[1]>c[2],f.rgba),green:sample(p,w,[24,525,170,672],c=>c[1]>c[0]*1.12&&c[1]>c[2]*1.15&&c[1]<145,f.rgba)});
 const got=pick(p);rows.push({name:'秋日海报',before:pick(old),after:got,beforeDiagnostics:old.diagnostics,afterDiagnostics:p.diagnostics,beforePalette:palette(old),afterPalette:palette(p)});
 await fs.writeFile(path.join(out,'auto-hue.json'),JSON.stringify({rows},null,2));
 assert.notEqual(got.brown.id,got.green.id,'棕字与绿叶不能同色');assert.ok(got.brown.count/got.brown.total>.8);assert.ok(got.green.count/got.green.total>.7);
 assert.ok(got.brown.color.rgb[0]>got.brown.color.rgb[1]*1.2,'棕字须保持棕色');assert.ok(got.green.color.lab[1]<-5&&got.green.color.lab[2]>14,'绿叶须保留黄绿色相和彩度');
 const result=await api.structuredRedraw({...f,options},backend);assert.deepEqual(result.plan.palette,p.palette,'下拉预览和生产使用同一色板');
});
test('真实红蓝渐变件不会因为连续色相拆出额外色带',async()=>{
 const f=await backend.decode(await fs.readFile('work/build-cache/parts-fixtures/real-20261106/assets/1793975966184_gPwZZ1.png'));
 const p=api.prepareColorPalette(f.rgba,f.width,f.height,options),old=before.prepareColorPalette(f.rgba,f.width,f.height,options);
 rows.push({name:'启航新征程渐变件',beforePalette:palette(old),afterPalette:palette(p)});
 await fs.writeFile(path.join(out,'auto-hue.json'),JSON.stringify({rows,thresholds:api.AUTO_HUE_THRESHOLDS},null,2));
 const solids=p.palette.filter(c=>!c.gradient),gradients=p.palette.filter(c=>c.gradient);
 assert.ok(solids.length<=old.palette.filter(c=>!c.gradient).length,'连续渐变不得新增量化色带');
 assert.ok(solids.reduce((n,c)=>n+c.share,0)<=.001,'连续主体剩余纯色只能是极少量抗锯齿边缘');
 assert.ok(gradients.length>=1&&gradients.length<=3,'共享边界的连续渐变限定1–3段');assert.ok(gradients.reduce((n,c)=>n+c.share,0)>.7,'渐变必须覆盖整个主体，不能只拟合下半部');
});
