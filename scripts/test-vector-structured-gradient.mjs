/** P12-T4：真实核心与原生 SVG 栅格后端，不调用模型。 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {ensureBaseline,fixture} from './vector-structured-gradient-utils.mjs';
import {pathToFileURL} from 'node:url';
import {loadCore,backend,build} from './vector-structured-test-utils.mjs';
const api=await loadCore();
// P13 默认增加独立优化；旧渐变合同显式关闭该后处理，原断言和阈值保持。
const run=(input,options)=>api.structuredRedraw({...input,options:{...options,structureOptimize:'off'}},backend);
test('非线性底色与低色差花草连通时剥离背景，硬边日字保持独立',async()=>{
 const w=160,h=200,rgba=new Uint8ClampedArray(w*h*4),ink=[],background=[];
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  const t=y/(h-1),a=t<.5?[248,183,196]:[250,226,184],b=t<.5?[250,226,184]:[255,252,240],f=t<.5?t*2:t*2-1;
  const plant=y>125+12*Math.sin(x*.15)&&Math.sin(x*.34+y*.18)>-.3,depth=plant?Math.min(1,(y-125-12*Math.sin(x*.15))/18):0;
  const text=x>=35&&x<125&&y>=28&&y<103&&(x<42||x>=118||y<35||y>=96||y>=62&&y<69),i=y*w+x;
  rgba.set(text?[35,26,25,255]:[...a.map((v,c)=>Math.round(v+(b[c]-v)*f-depth*[25,20,4][c])),255],i*4);
  if(text)ink.push(i);else if(y<115)background.push(i);
 }
 const input={rgba,width:w,height:h},p=api.purify(rgba,w,h);api.detectGradientRegions(p,rgba,w,h);
 const gradients=new Set(p.palette.flatMap((c,i)=>c.gradient?[i]:[]));
 assert.ok(background.filter(i=>gradients.has(p.labels[i])).length/background.length>.9,'渐变覆盖大面积未污染背景 '+JSON.stringify({coverage:background.filter(i=>gradients.has(p.labels[i])).length/background.length,palette:p.palette.map(c=>({pixels:c.pixels,gradient:c.gradient}))}));
 assert.ok(ink.every(i=>!gradients.has(p.labels[i])),'文字硬边不进入渐变');
 const r=await run(input,{gradient:'auto',layering:'stacked'});assert.ok(r.metrics.color.maeRGB<4,JSON.stringify(r.metrics.color));
 assert.ok(r.plan.palette.some(c=>c.gradient?.stops.length===9));assert.ok(r.svg.includes('fill="#231a19"'));
 const rendered=await backend.renderToPixels(r.svg,w,h),DARK_INK_RETENTION_MIN=.9;
 assert.ok(ink.filter(i=>Math.max(...rendered.rgba.slice(i*4,i*4+3))<100).length/ink.length>=DARK_INK_RETENTION_MIN,'渐变底上的文字在实际 PNG 中保持可见');
});
test('指定颜色数固定 k，边界和非法选项严格拒绝',async()=>{
 const f=fixture();for(const k of [2,8,32]){const p=api.purify(f.rgba,f.width,f.height,{colorCount:k});assert.equal(p.diagnostics.selected,k);assert.equal(p.palette.length,k);}
 for(const colorCount of [1,33,2.5,NaN])await assert.rejects(run(f,{colorCount}),/颜色数/);
 await assert.rejects(run(f,{gradient:'bad'}),/渐变/);await assert.rejects(run(f,{layering:'bad'}),/叠放|孔洞/);
});
for(const kind of ['linear','radial'])for(const noise of [0,2])test(`${kind} 渐变与噪点只产生一个对象`,async()=>{
 const r=await run(fixture(kind,noise),{gradient:'auto',layering:'stacked'});
 assert.equal(r.plan.palette.filter(c=>c.gradient).length,1);assert.equal(r.plan.palette.find(c=>c.gradient).gradient.type,kind);
 assert.equal((r.svg.match(/data-element=/g)||[]).length,1);assert.match(r.svg,/gradientUnits="userSpaceOnUse"/);assert.ok(r.metrics.color.maeRGB<4,JSON.stringify(r.metrics.color));
});
test('硬边不吞，日字压渐变仍独立；叠放删除孔中孤岛且回评近似一致',async()=>{
 const f=fixture('linear',0,true),cut=await run(f,{gradient:'auto',layering:'cutout'}),stack=await run(f,{gradient:'auto',layering:'stacked'});
 const objects=r=>(r.svg.match(/data-element=/g)||[]).length;
 assert.ok(objects(stack)<objects(cut));assert.equal(objects(stack),2);assert.ok(stack.svg.includes('fill="#231a19"'));
 const a=await backend.renderToPixels(cut.svg,f.width,f.height),b=await backend.renderToPixels(stack.svg,f.width,f.height);
 const mae=a.rgba.reduce((n,v,i)=>n+Math.abs(v-b.rgba[i]),0)/a.rgba.length;assert.ok(mae<1.5,`叠放差异 ${mae}`);
 const hard=fixture();for(let y=0;y<96;y++)for(let x=48;x<96;x++)hard.rgba.set([30,90,160,255],(y*96+x)*4);
 const r=await run(hard,{gradient:'auto',layering:'stacked'});assert.ok((r.svg.match(/data-element=/g)||[]).length>=2);assert.ok(r.metrics.color.maeRGB<6);
});
test('结构优化关闭时缺省颜色输出与改前逐字节一致（排除时间）',async()=>{
 const baseFile=await ensureBaseline();
 const base=await import(pathToFileURL(baseFile).href);
 for(const f of [fixture(),fixture('radial',2,true)]){
  const before=await base.structuredRedraw(f,backend),after=await run(f),off=await run(f,{gradient:'off',layering:'cutout'});
  assert.equal(after.svg,before.svg);assert.deepEqual(after.plan,before.plan);assert.deepEqual(after.parts,before.parts);assert.deepEqual(after.metrics,before.metrics);assert.equal(off.svg,before.svg);
 }
});

test('渐变关闭的挖空与旧校对记录相对 a6164d37 逐字节一致',async()=>{
 const base=await import(pathToFileURL(await ensureBaseline()).href);
 for(const f of [fixture('linear',0,true),fixture('radial',2,true)])for(const structureCorrections of [[],[{kind:'regionMerge',source:'旧记录',box:[0,0,48,48],partial:true}]]){
  const input={...f,options:{gradient:'off',layering:'cutout',colorCount:8,structureOptimize:'off'},structureCorrections},before=await base.structuredRedraw(input,backend),after=await api.structuredRedraw(input,backend);
  assert.equal(after.svg,before.svg);assert.deepEqual(after.plan,before.plan);assert.deepEqual(after.parts,before.parts);assert.deepEqual(after.metrics,before.metrics);
 }
});
test('渐变关闭的叠放保留旧校对与全部像素，背景独立且 MAE 不退化',async()=>{
 const base=await import(pathToFileURL(await ensureBaseline()).href),STACKED_MAE_TOLERANCE=.5,rows=[];
 for(const kind of ['linear','radial']){
  const f=fixture(kind,kind==='linear'?0:2,true);let uncorrected;
  for(const structureCorrections of [[],[{kind:'regionMerge',source:'旧记录',box:[0,0,48,48],partial:true}]]){
   const input={...f,options:{gradient:'off',layering:'stacked',colorCount:8},structureCorrections};let oldState,newState;
   const before=await base.structuredRedraw(input,backend,undefined,s=>oldState=s),after=await api.structuredRedraw(input,backend,undefined,s=>newState=s);
   assert.deepEqual(after.plan.palette,before.plan.palette);assert.deepEqual(newState.purified,oldState.purified,'同样的主色、覆盖率及校对效果');
   assert.deepEqual(after.plan.structureCorrections,before.plan.structureCorrections);assert.equal(after.plan.sourceSha256,before.plan.sourceSha256);
   if(!structureCorrections.length)uncorrected=newState.purified.labels;else assert.notDeepEqual(newState.purified.labels,uncorrected,'旧校对确实改变像素归属');
   assert.equal(after.parts.filter(p=>p.name==='背景').length,1);assert.ok(after.parts.length>1);
   assert.equal(after.plan.parts.reduce((n,p)=>n+p.pixels,0),f.width*f.height,'背景拆分不丢源像素');
   const pixels=await backend.renderToPixels(after.svg,f.width,f.height);assert.ok(pixels.rgba.every((v,i)=>i%4!==3||v>0),'背景和所有前景无缺失透明像素');
   assert.ok(after.metrics.color.maeRGB<=before.metrics.color.maeRGB+STACKED_MAE_TOLERANCE);
   rows.push({kind,corrected:!!structureCorrections.length,beforeMae:before.metrics.color.maeRGB,afterMae:after.metrics.color.maeRGB,beforeParts:before.parts.length,afterParts:after.parts.length});
  }
 }
 const out=process.env.MOMO_QA_EVIDENCE??process.env.MOMO_QA_OUT??'work/build-cache/vector-structured-p12/vjoint';await fs.mkdir(out,{recursive:true});await fs.writeFile(out+'/compatibility.json',JSON.stringify({STACKED_MAE_TOLERANCE,rows},null,2));
});

test('透明孔洞及不匹配的内色不能被底色吞并',async()=>{
 const f=fixture('linear',0,true);
 for(let y=25;y<44;y++)for(let x=31;x<65;x++)f.rgba[(y*96+x)*4+3]=0;
 for(let y=52;y<71;y++)for(let x=31;x<65;x++)f.rgba.set([30,100,180,255],(y*96+x)*4);
 const a=await run(f,{gradient:'auto',layering:'cutout'}),b=await run(f,{gradient:'auto',layering:'stacked'}),px=await backend.renderToPixels(b.svg,96,96);
 assert.ok(px.rgba[(34*96+48)*4+3]<5,'真正透明孔洞保留');assert.ok(px.rgba[(61*96+48)*4+2]>150,'独立蓝色内区保留');
 const old=await backend.renderToPixels(a.svg,96,96),mae=old.rgba.reduce((n,v,i)=>n+Math.abs(v-px.rgba[i]),0)/px.rgba.length;assert.ok(mae<1.5,`孔洞叠放色差 ${mae}`);
});
test('16MP 边缘分区有界完成，不随主色带增加拟合次数',()=>{
 const w=4096,h=4096,N=w*h,rgba=new Uint8ClampedArray(N*4),row=new Uint8ClampedArray(w*4),labels=new Int16Array(N),labelRow=new Int16Array(w);
 for(let x=0;x<w;x++){const t=x/(w-1);row.set([248-80*t,209-110*t,138-60*t,255],x*4);labelRow[x]=x<w/2?0:1;}
 for(let y=0;y<h;y++){rgba.set(row,y*w*4);labels.set(labelRow,y*w);}
 const colors=[[248,209,138],[168,99,78]],p={labels,coverages:colors.map(()=>new Float32Array(N)),palette:colors.map((rgb,i)=>({id:String(i),rgb,hex:'#ffffff',lab:api.rgbToLab(rgb),pixels:N/2,share:.5}))};
 const start=performance.now();api.detectGradientRegions(p,rgba,w,h);const ms=performance.now()-start;
 assert.equal(p.palette.length,1);assert.equal(p.palette[0].gradient.type,'linear');assert.ok(ms<60000,`16MP 扫描 ${ms}ms`);
 const result={pixels:N,width:w,height:h,gradientMs:ms,regions:p.palette.length,thresholds:api.GRADIENT_THRESHOLDS};
 const out=process.env.MOMO_QA_EVIDENCE??process.env.MOMO_QA_OUT??'work/build-cache/vector-structured-p12/vjoint';return fs.mkdir(out,{recursive:true}).then(()=>fs.writeFile(out+'/large.json',JSON.stringify(result,null,2)));
});

test('导出保留渐变 SVG/PDF 协议，EPS 在保存前明确拒绝降色',async()=>{
 const calls=[],messages={
  '@tauri-apps/api/core':'export const invoke=async(command,args)=>globalThis.__gradientExport.push({command,args});',
  '@tauri-apps/plugin-dialog':'export const save=async()=>{globalThis.__gradientExport.push({save:true});return "G:/isolated-gradient.svg";};',
  '@tauri-apps/plugin-fs':'export const writeTextFile=async(path,svg)=>globalThis.__gradientExport.push({path,svg});',
 };
 const result=await build({entryPoints:['src/core/vectorRebuild/smartExport.ts'],bundle:true,write:false,format:'esm',platform:'node',plugins:[{name:'仅隔离桌面导出边界',setup(b){
  b.onResolve({filter:/.*/},a=>a.path in messages?{path:a.path,namespace:'boundary'}:a.path==='../utils'?{path:'utils',namespace:'boundary'}:undefined);
  b.onLoad({filter:/.*/,namespace:'boundary'},a=>({contents:a.path==='utils'?'export const isTauri=true;':messages[a.path],loader:'js'}));
 }}]});
 const {exportSmartVector}=await import('data:text/javascript;base64,'+Buffer.from(result.outputFiles[0].text).toString('base64'));
 globalThis.__gradientExport=calls;
 try{
  for(const type of ['linearGradient','radialGradient']){
   const svg='<svg><defs><'+type+' id="g"/></defs><path fill="url(#g)"/></svg>';
   const before=calls.length;await assert.rejects(exportSmartVector(svg,96,48,{},'eps'),/EPS.*SVG.*PDF/);assert.equal(calls.length,before,'拒绝时不打开保存窗口或调用宿主');
   await exportSmartVector(svg,96,48,{},'svg');assert.equal(calls.at(-1).svg,svg);
   await exportSmartVector(svg,96,48,{},'pdf');assert.equal(calls.at(-1).command,'vector_export');assert.equal(calls.at(-1).args.svg,svg);assert.equal(calls.at(-1).args.format,'pdf');
  }
  await exportSmartVector('<svg><path fill="#ff0000"/></svg>',96,48,{},'eps');assert.equal(calls.at(-1).args.format,'eps','纯色 EPS 原路线保留');
 }finally{delete globalThis.__gradientExport;}
});

for(const size of [24,32,40])for(const glyph of ['日','回'])test(size+'px '+glyph+' 逐孔按渐变场叠放',async()=>{
 const w=96,h=96,f=fixture(),x0=32,y0=28,stroke=Math.max(2,Math.round(size/10));
 for(let y=0;y<size;y++)for(let x=0;x<size;x++){
  const outer=x<stroke||x>=size-stroke||y<stroke||y>=size-stroke;
  const inner=glyph==='日'?Math.abs(y-size/2)<stroke/2:(x>=size*.3&&x<size*.7&&y>=size*.3&&y<size*.7&&(x<size*.3+stroke||x>=size*.7-stroke||y<size*.3+stroke||y>=size*.7-stroke));
  if(outer||inner)f.rgba.set([35,26,25,255],((y+y0)*w+x+x0)*4);
 }
 // 同一总稿分别走 W6 几何背景与 W5 单部件叠放，不能靠字形或部件名称特判。
 for(const masks of [undefined,[{label:'整稿',source:'vision-1',score:1,bbox:[0,0,w,h],mask:new Uint8Array(w*h).fill(1)}]]){
  const r=await run({...f,masks},{gradient:'auto',layering:'stacked'});assert.equal((r.svg.match(/data-element=/g)||[]).length,glyph==='日'?2:3);assert.ok(r.svg.includes('fill="#231a19"'));assert.ok(r.metrics.color.maeRGB<4);
 }
});

test('不透明源标记只接受真实渐变合同，透明图不标为不透明',()=>{
 assert.throws(()=>api.validateGradient({opaqueSource:true}));assert.throws(()=>api.validateGradient({type:'bad',opaqueSource:true}));
 const f=fixture('linear',0,true);f.rgba[3]=0;const p=api.purify(f.rgba,96,96);api.detectGradientRegions(p,f.rgba,96,96);assert.ok(p.palette.some(c=>c.gradient));assert.ok(p.palette.every(c=>!c.gradient?.opaqueSource));
});
