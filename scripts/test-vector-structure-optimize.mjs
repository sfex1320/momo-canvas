/** 优化行为合同：实际管线与候选验证；全部本地像素。 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {loadOptimizeApi,backend} from './vector-continuous-optimize-utils.mjs';
import {fixture} from './vector-structured-gradient-utils.mjs';
const api=await loadOptimizeApi();
function part(geometries){return api.fitDrawing([{id:'part-test',index:0,part:'测试部件',label:'测试',detection:null,semanticNotes:[],bbox:[0,0,96,64],z:0,hasFaces:true,geometries,laceEntries:[],laceColor:'#222222',crossings:[],strokeCalibrations:[]}],1)[0];}
const rectangle=(x,y,w,h,color,role='face')=>({role,color,closed:true,points:[[x,y],[x+w,y],[x+w,y+h],[x,y+h]]});
function image(){const w=96,h=64,rgba=new Uint8ClampedArray(w*h*4);for(let y=0;y<h;y++)for(let x=0;x<w;x++)rgba.set(x>=20&&x<76&&y>=12&&y<52?[35,30,25,255]:[240,225,200,255],(y*w+x)*4);return {rgba,width:w,height:h};}
test('缺省启用末尾优化，关闭不保存优化快照',async()=>{
 const input={...image(),options:{tolerance:.5}},before=await api.structuredRedraw({...input,options:{...input.options,structureOptimize:'off'}},backend),after=await api.structuredRedraw(input,backend);
 assert.ok(after.optimization,'管线必须提供实际优化报告');assert.equal(after.optimization.attempts,1,'Worker/Node 没有 DOMParser 不能因此退回所有对象');assert.equal(before.optimization,undefined);
 const compact=api.compactStructuredResult(after,1);assert.equal(compact.optimization.active,'after');assert.ok(compact.optimization.alternate.bytes<compact.optimization.alternate.rawBytes);
 const restored=await api.switchStructureOptimization(compact,'before');assert.equal(restored.optimization.active,'before');
 assert.equal(api.structuredSvg(restored,input.width,input.height),api.structuredSvg(api.compactStructuredResult(before,1),input.width,input.height));
 const again=await api.switchStructureOptimization(restored,'after');assert.equal(api.structuredSvg(again,input.width,input.height),api.structuredSvg(compact,input.width,input.height));
 assert.deepEqual(api.validateStructured(JSON.parse(JSON.stringify(compact))),compact);
});
test('渐变按预测色吸收覆盖碎块，深色文字和独立细节保留',()=>{
 const gradient={type:'linear',x1:0,y1:0,x2:96,y2:0,stops:[{offset:0,color:'#fafafa'},{offset:1,color:'#eeeeee'}]},p=part([{...rectangle(0,0,96,64,'#f4f4f4','base-face'),gradient},rectangle(10,10,2,2,'#f9f9f9'),rectangle(20,20,2,2,'#222222'),rectangle(100,20,2,2,'#f9f9f9')]);
 const result=api.absorbFragments(p,96,64);assert.equal(result.removed.length,1);assert.equal(result.part.paths.length,3);assert.ok(result.part.paths.some(p=>p.color==='#222222'));
});
test('共线点和 G1 曲线减少；超过轮廓预算的对象退回',()=>{
 const path=api.fitPath([[0,0],[10,0],[20,0],[30,0],[40,0]],false),simple=api.simplifyAnchors(path,1);assert.equal(simple.anchors.length,2);
 const p=part([rectangle(10,10,30,20,'#222222')]).paths[0],bad={...p,segments:p.segments.map(s=>({...s,p0:s.p0.map(n=>n+8),p1:s.p1.map(n=>n+8),...(s.c1?{c1:s.c1.map(n=>n+8)}:{}),...(s.c2?{c2:s.c2.map(n=>n+8)}:{})}))};
 assert.equal(api.guardPath(p,bad,1),false);assert.equal(api.structureTolerance(1,1024,640),1);assert.equal(api.structureTolerance(1,3840,1584),3);
});
test('相邻近色对象合成外轮廓，孔洞保留，异色文字不合并',async()=>{
 const p=part([rectangle(5,5,20,20,'#eeeeee'),rectangle(25,5,20,20,'#efefef'),rectangle(60,5,20,20,'#222222')]);
 const merged=await api.mergeAdjacentObjects(p,96,64,backend);assert.equal(api.svgStructure(merged.svg).paths,2);assert.ok(merged.part.paths.some(p=>p.color==='#222222'));
});
test('并集只提取前景，不把矩形裁片的空白或透明孔洞填实',async()=>{
 const p=part([rectangle(5,5,20,20,'#eeeeee'),rectangle(25,5,20,20,'#efefef')]);
 const merged=await api.mergeAdjacentObjects(p,96,64,backend),pixels=await backend.renderToPixels(merged.svg,96,64);
 assert.equal(pixels.rgba[(4*96+4)*4+3],0,'并集裁片外角必须透明');
 assert.equal(pixels.rgba[(15*96+15)*4+3],255);
 assert.ok(merged.part.paths.every(p=>p.id.startsWith('part-test-')),'重用原路径标识');
});
test('逐对象守门核对子路径，孔洞移动不能被主外环掩盖',()=>{
 const p=part([rectangle(5,5,40,40,'#222222'),rectangle(15,15,10,10,'#222222')]).paths;
 const before={...p[0],subpaths:[p[0],p[1]]},hole=p[1];
 const shifted={...hole,segments:hole.segments.map(s=>({...s,p0:s.p0.map(n=>n+8),p1:s.p1.map(n=>n+8)}))};
 assert.equal(api.guardPath(before,{...before,subpaths:[p[0],shifted]},1),false);
});
test('仅剩两段的开放 G1 曲线仍可合成一段',()=>{
 const base=api.fitPath([[0,0],[10,0],[20,0]],false),segments=[{type:'curve',p0:[0,0],c1:[3,0],c2:[7,0],p1:[10,0]},{type:'curve',p0:[10,0],c1:[13,0],c2:[17,0],p1:[20,0]}];
 const path={...base,segments,anchors:[{position:[0,0],type:'endpoint',angle:null,handleIn:null,handleOut:[3,0]},{position:[10,0],type:'smooth',angle:null,handleIn:[7,0],handleOut:[13,0]},{position:[20,0],type:'endpoint',angle:null,handleIn:[17,0],handleOut:null}]};
 assert.equal(api.simplifyAnchors(path,.05).segments.length,1);
});
test('全局超差逐步收紧三次后保留原图，旧候选无优化字段仍可读取',async()=>{
 const input=image(),before=await api.structuredRedraw({...input,options:{structureOptimize:'off'}},backend);
 const wrong={...backend,async renderToPixels(svg,w,h){return {width:w,height:h,rgba:new Uint8ClampedArray(w*h*4).fill(255)};}};
 const after=await api.optimizeStructure(before,[],input,wrong);assert.equal(after.svg,before.svg);assert.equal(after.optimization.attempts,3);assert.equal(after.optimization.after.mae,before.metrics.color.maeRGB);
 const old=api.compactStructuredResult(before,1);delete old.options.structureOptimize;assert.equal(api.validateStructured(old).optimization,undefined);
});
test('全局平均会掩盖小对象变色，逐对象内部色差仍须拒绝',()=>{
 const p=part([rectangle(20,20,8,8,'#222222')]),w=96,h=64,before=new Uint8ClampedArray(w*h*4).fill(255),after=before.slice();
 for(let y=20;y<28;y++)for(let x=20;x<28;x++){before.set([34,34,34,255],(y*w+x)*4);after.set([40,0,140,255],(y*w+x)*4);}
 assert.deepEqual([...api.guardRenderedObjects([p],before,after,w,h,1)],[p.paths[0].id]);
});
test('可见内部色差不把邻物容差带的边缘变化当作整块变色',()=>{
 const p=part([rectangle(10,10,20,20,'#fdd34b'),rectangle(20,20,10,10,'#222222')]),w=96,h=64,before=new Uint8ClampedArray(w*h*4).fill(255),after=before.slice();
 for(let y=10;y<30;y++)for(let x=10;x<30;x++){before.set(x>=20&&y>=20?[34,34,34,255]:[253,211,75,255],(y*w+x)*4);after.set(x>=19&&x<29&&y>=20?[34,34,34,255]:[253,211,75,255],(y*w+x)*4);}
 assert.deepEqual([...api.guardRenderedObjects([p],before,after,w,h,1)],[]);
});
test('不透明稿的叠放外缘不新增全透明像素',async()=>{
 const input=fixture('linear',0,true),result=await api.structuredRedraw({...input,options:{gradient:'off',layering:'stacked',colorCount:8}},backend),pixels=await backend.renderToPixels(result.svg,96,96);
 assert.ok(pixels.rgba.every((n,i)=>i%4!==3||n>0),'不透明外缘不能出现新的透明针孔');
});
const partSvg=(p,w=1000,h=600)=>api.layeredSvg({parts:[p],width:w,height:h,name:'距离分组',palette:[],white:0,transparent:true,options:{layering:'stacked'}});
function unchangedPixels(before,after){
 let maxDelta=0,lost=0;for(let i=0;i<before.length;i+=4){if(before[i+3]>0&&after[i+3]===0)lost++;if(before[i]===after[i]&&before[i+1]===after[i+1]&&before[i+2]===after[i+2]&&before[i+3]===after[i+3])continue;
  const lab=p=>api.rgbToLab([0,1,2].map(c=>p[i+c]*p[i+3]/255+255-p[i+3])),a=lab(before),b=lab(after);maxDelta=Math.max(maxDelta,Math.hypot(...a.map((v,j)=>v-b[j])));
 }assert.equal(lost,0,'不新增透明缺口');assert.ok(maxDelta<=6,`像素最大 Lab 色差 ${maxDelta} 须在原守门阈值 6 内`);
}
test('近距离独立填色成为复合对象，远处同色和大主体保持独立',async()=>{
 assert.equal(typeof api.mergeNearbyObjects,'function','新增距离分组入口');
 const p=part([rectangle(10,10,40,40,'#55331c'),rectangle(65,10,40,40,'#55331c'),rectangle(300,10,40,40,'#55331c'),rectangle(5,200,850,300,'#55331c')]);
 const before=await backend.renderToPixels(partSvg(p),1000,600),result=await api.mergeNearbyObjects(p,1000,600,backend),after=await backend.renderToPixels(partSvg(result.part),1000,600);
 assert.equal(api.svgStructure(partSvg(result.part)).paths,3);assert.equal(result.merged.length,1);unchangedPixels(before.rgba,after.rgba);
 assert.equal(api.drawingPaints(result.part,'stacked').filter(p=>p.compound).length,1,'渲染层保留一组一个复合对象');
});
test('同一行的字与内腔一起分组，两行文字和远处花草不合并',async()=>{
 assert.equal(typeof api.mergeNearbyObjects,'function','新增距离分组入口');
 const hole=rectangle(20,20,20,20,'#55331c');
 const p=part([rectangle(10,10,40,40,'#55331c'),hole,rectangle(65,10,40,40,'#55331c'),rectangle(10,90,40,40,'#55331c'),rectangle(65,90,40,40,'#55331c'),rectangle(10,250,40,40,'#55331c')]);
 const result=await api.mergeNearbyObjects(p,1000,600,backend),svg=partSvg(result.part),before=await backend.renderToPixels(partSvg(p),1000,600),after=await backend.renderToPixels(svg,1000,600);
 assert.equal(api.svgStructure(svg).paths,3);assert.equal(result.merged.length,2);unchangedPixels(before.rgba,after.rgba);assert.equal(after.rgba[(30*1000+30)*4+3],0,'日字型内腔保持透明');
});
test('预测色比较不合并不同渐变，近似色不能沿单链累计漂移',async()=>{
 assert.equal(typeof api.mergeNearbyObjects,'function','新增距离分组入口');
 const a={type:'linear',x1:0,y1:0,x2:120,y2:0,stops:[{offset:0,color:'#f8d080'},{offset:1,color:'#a05030'}]},b={...a,x2:200};
 const p=part([{...rectangle(10,10,40,40,'#bb8855'),gradient:a},{...rectangle(65,10,40,40,'#bb8855'),gradient:b},rectangle(10,100,40,40,'#777777'),rectangle(65,100,40,40,'#808080'),rectangle(120,100,40,40,'#898989')]);
 const result=await api.mergeNearbyObjects(p,1000,600,backend),paints=api.drawingPaints(result.part,'stacked');
 assert.equal(paints.filter(p=>p.gradient).length,2);assert.ok(paints.filter(p=>!p.gradient).length>=2,'每个成员须与组代表色比较，不能累计色差');
});
test('重叠同色外环按非零规则并集，不反转为透明孔洞',async()=>{
 assert.equal(typeof api.mergeNearbyObjects,'function','新增距离分组入口');
 const p=part([rectangle(10,10,40,40,'#55331c'),rectangle(45,10,40,40,'#55331c'),rectangle(10,200,40,40,'#55331c'),rectangle(65,200,40,40,'#55331c')]);
 const result=await api.mergeNearbyObjects(p,1000,600,backend),before=await backend.renderToPixels(partSvg(p),1000,600),after=await backend.renderToPixels(partSvg(result.part),1000,600);
 assert.equal(result.merged.length,2);assert.ok(api.drawingPaints(result.part,'stacked').filter(p=>p.compound).every(p=>p.fillRule==='nonzero'));unchangedPixels(before.rgba,after.rgba);
});
test('像素守门逐组退回坏组，不阻止别处安全分组',async()=>{
 const p=part([rectangle(10,10,40,40,'#55331c'),rectangle(65,10,40,40,'#55331c'),rectangle(10,200,40,40,'#55331c'),rectangle(65,200,40,40,'#55331c')]);
 const broken={...backend,async renderToPixels(svg,w,h){const result=await backend.renderToPixels(svg,w,h),box=svg.match(/viewBox="(-?[\d.]+) (-?[\d.]+)/);if((svg.match(/<path /g)??[]).length===1&&Number(box?.[2])<100)result.rgba.fill(0);return result;}};
 const result=await api.mergeNearbyObjects(p,1000,600,broken);assert.equal(result.rejected,1);assert.equal(result.merged.length,1);
});
test('近邻复合对象在部件清单独立归属，分解前后绘制序与几何一致',async()=>{
 assert.equal(typeof api.exposeNearbyParts,'function','近邻对象须进入部件选择合同');
 const p=part([rectangle(10,10,40,40,'#55331c'),rectangle(65,10,40,40,'#55331c'),rectangle(10,200,40,40,'#55331c'),rectangle(65,200,40,40,'#55331c')]);p.semantic=false;p.pixels=6400;
 const grouped=(await api.mergeNearbyObjects(p,1000,600,backend)).part,parts=api.exposeNearbyParts([grouped]);
 assert.equal(parts.length,2);assert.equal(new Set(parts.map(p=>p.id)).size,2);assert.ok(parts.every(p=>p.sourcePartId===p.id||p.sourcePartId===p.id.split('-object-')[0]));
 const signature=parts=>parts.flatMap(p=>api.drawingPaints(p,'stacked')).map(({d,fill,stroke,width,gradient,compound,fillRule})=>({d,fill,stroke,width,gradient,compound,fillRule}));
 assert.deepEqual(signature(parts),signature([grouped]));assert.ok(parts.every(p=>api.drawingPaints(p,'stacked').length===1));
 assert.equal(parts.reduce((n,p)=>n+p.pixels,0),p.pixels,'独立绘制对象不能重复继承同一个源部件的像素统计');
});
