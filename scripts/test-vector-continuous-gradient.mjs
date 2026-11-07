/** 全幅连续色场与硬边负例；运行生产管线并回读 SVG，不能只检查拟合对象。 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {loadApi,backend,cache,out,metrics,FALSE_EDGE_LIMITS,comparison} from './vector-continuous-gradient-utils.mjs';
const api=await loadApi(),rows=[];
const w=240,h=180,stops=[[0,[247,47,31]],[.25,[249,117,88]],[.48,[211,151,199]],[.7,[144,174,232]],[1,[32,161,221]]];
export function fixture(noise=0,curve=0,letter=false){
 const rgba=new Uint8ClampedArray(w*h*4),ink=[];
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  const t=Math.max(0,Math.min(1,y/(h-1)+curve*((x/w-.5)**2-.08))),j=Math.max(1,stops.findIndex(s=>s[0]>=t)),a=stops[j-1],b=stops[j],f=(t-a[0])/(b[0]-a[0]),i=y*w+x;
  const text=letter&&x>=50&&x<190&&y>=40&&y<140&&(x<58||x>=182||y<48||y>=132||y>=86&&y<94);
  const rgb=text?[35,26,25]:a[1].map((v,c)=>v*(1-f)+b[1][c]*f+noise*Math.sin(x*71+y*131+c*13));rgba.set([...rgb,255],i*4);if(text)ink.push(i);
 }
 return {rgba,width:w,height:h,ink};
}
for(const [name,noise,curve] of [['全幅多色',0,0],['颗粒噪点',5,0],['弯曲等色线',3,.22]])test(name+'：自动、2、4、8 色不能变成色带',async()=>{
 const f=fixture(noise,curve),images=[f.rgba],labels=['source'];
 for(const colorCount of [undefined,2,4,8]){
  const r=await api.structuredRedraw({...f,options:{colorCount,gradient:'auto',layering:'stacked',structureOptimize:'auto',tolerance:1}},backend),px=(await backend.renderToPixels(r.svg,w,h)).rgba,m=metrics(r,f,px);rows.push({name,colorCount:colorCount??'auto',...m});images.push(px);labels.push(String(colorCount??'auto'));
 }
 await fs.writeFile(path.join(out,'synthetic-results.json'),JSON.stringify({rows,FALSE_EDGE_LIMITS},null,2));await comparison(path.join(cache,name+'.png'),f,images,labels);
 for(const row of rows.filter(r=>r.name===name)){assert.ok(row.gradients.length>=1&&row.gradientObjects<=3,JSON.stringify(row));assert.ok(row.objects<=8&&row.anchors<=800,JSON.stringify(row));assert.ok(row.mae<=5,JSON.stringify(row));assert.ok(row.falseEdges.count<=FALSE_EDGE_LIMITS.maxFalseEdges,JSON.stringify(row));}
});
for(const kind of ['两色分界','硬边色块','花纹'])test(kind+'：硬边纯色区域保持独立，无渐变',async()=>{
 const f=fixture();for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  const id=kind==='两色分界'?(y<h/2?0:1):kind==='花纹'?(Math.floor(x/16)+Math.floor(y/16))%2:Math.floor(x/(w/3));
  f.rgba.set([[240,74,32,255],[33,160,219,255],[61,125,53,255]][id],(y*w+x)*4);
 }
 const p=api.prepareColorPalette(f.rgba,w,h,{gradient:'auto',layering:'stacked'});assert.equal(p.palette.filter(c=>c.gradient).length,0,'纯色边界不能成为渐变');
 const r=await api.structuredRedraw({...f,options:{gradient:'auto',layering:'stacked',tolerance:.5,structureOptimize:'off'}},backend);assert.equal(r.plan.palette.filter(c=>c.gradient).length,0);assert.ok(r.metrics.color.maeRGB<2,JSON.stringify(r.metrics.color));
});
test('带噪多色渐变上的文字硬边、内腔和墨迹保留',async()=>{
 const f=fixture(3,.15,true),r=await api.structuredRedraw({...f,options:{gradient:'auto',layering:'stacked'}},backend),px=(await backend.renderToPixels(r.svg,w,h)).rgba;
 assert.ok(r.plan.palette.some(c=>c.gradient));assert.ok(r.svg.includes('fill="#231a19"'));
 assert.ok(f.ink.filter(i=>Math.max(...px.slice(i*4,i*4+3))<100).length/f.ink.length>=.95,'墨迹至少保留95%');
 for(const y of [65,110])assert.ok(Math.max(...px.slice((y*w+120)*4,(y*w+120)*4+3))>150,'文字内腔保留背景');
});
test('连续渐变不占2个纯色预算，剩余建筑和色块按源色保留',async()=>{
 const f=fixture(),colors=[[18,78,132],[35,90,38]];
 for(const [n,box] of [[0,[20,90,55,155]],[1,[170,100,210,155]]])for(let y=box[1];y<box[3];y++)for(let x=box[0];x<box[2];x++)f.rgba.set([...colors[n],255],(y*w+x)*4);
 const r=await api.structuredRedraw({...f,options:{colorCount:2,gradient:'auto',layering:'stacked'}},backend),solids=r.plan.palette.filter(c=>!c.gradient);
 assert.equal(solids.length,2);assert.deepEqual(solids.map(c=>c.rgb.join(',')).sort(),colors.map(c=>c.join(',')).sort());assert.ok(r.metrics.color.maeRGB<3);
});
test('轻透明色场仍参与整片拟合与有效假边扫描',async()=>{
 const f=fixture(3,.15);for(let i=0;i<w*h;i++)f.rgba[i*4+3]=242+Math.round(2*Math.sin(i*13));
 const r=await api.structuredRedraw({...f,options:{colorCount:2,gradient:'auto',layering:'stacked',structureOptimize:'auto'}},backend),px=(await backend.renderToPixels(r.svg,w,h)).rgba,m=metrics(r,f,px);
 rows.push({name:'轻透明色场',colorCount:2,...m});await fs.writeFile(path.join(out,'synthetic-results.json'),JSON.stringify({rows,FALSE_EDGE_LIMITS},null,2));
 assert.ok(r.plan.palette.filter(c=>c.gradient).reduce((n,c)=>n+c.share,0)>.9,'不能因Alpha低于250保留纯色色带');assert.ok(m.mae<8,'不能用均值色底形遮住已拟合的渐变：'+m.mae);assert.ok(m.falseEdges.scanned>=FALSE_EDGE_LIMITS.minScanned);assert.ok(m.falseEdges.count<=FALSE_EDGE_LIMITS.maxFalseEdges);
});
test('多像素硬边可检出，高斜率连续色场不产生假屏障',()=>{
 const w=32,h=16,step=new Float32Array(w*h*3),ramp=step.slice();
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){step[(y*w+x)*3]=20+15*Math.max(0,Math.min(1,(x-13)/6));ramp[(y*w+x)*3]=5+x*2.7;}
 const visible=new Int16Array(w*h);assert.ok(api.gradientEdgeBarriers(step,visible,w,h).some(v=>v&1));assert.ok(api.gradientEdgeBarriers(ramp,visible,w,h).every(v=>!v));
});
test('关闭渐变并挖空相对任务基线逐字节一致',async()=>{
 const old=await loadApi(true),f=fixture(3,.15,true),input={...f,options:{colorCount:4,gradient:'off',layering:'cutout',structureOptimize:'off'}};
 const a=await old.structuredRedraw(input,backend),b=await api.structuredRedraw(input,backend);assert.equal(a.svg,b.svg);assert.deepEqual(a.plan,b.plan);assert.deepEqual(a.metrics,b.metrics);assert.deepEqual(a.parts,b.parts);
});
