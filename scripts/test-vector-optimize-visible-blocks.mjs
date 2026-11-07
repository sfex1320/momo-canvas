/** W21：面积平均和稀疏取样都漏掉的可见块遮挡，必须在真实守门层被拒绝。 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {loadOptimizeApi,backend} from './vector-structure-optimize-utils.mjs';
const api=await loadOptimizeApi();
const rectangle=(x,y,w,h,color)=>({role:'face',color,closed:true,points:[[x,y],[x+w,y],[x+w,y+h],[x,y+h]]});
function dotted(color='#222222'){
 const geometries=Array.from({length:25},(_,i)=>rectangle(10+i%5*90,10+Math.floor(i/5)*90,9,9,color));
 const source={id:'dots',index:0,part:'点阵',label:'点阵',detection:null,semanticNotes:[],bbox:[0,0,400,400],z:1,hasFaces:true,geometries,laceEntries:[],laceColor:'#222222',crossings:[],strokeCalibrations:[]};
 const part=api.fitDrawing([source],1)[0],paths=part.paths;
 return {...part,paths:[{...paths[0],id:'dots-compound',subpaths:paths}]};
}
test('不透明和透明稿：复合点阵整块被盖住，不能被全局面积或8×8采样稀释',()=>{
 const w=400,h=400,part=dotted(),before=new Uint8ClampedArray(w*h*4),after=new Uint8ClampedArray(w*h*4);
 for(let i=0;i<w*h;i++){before.set([250,210,40,255],i*4);after.set([250,210,40,255],i*4);}
 for(let j=0;j<25;j++)for(let y=10+Math.floor(j/5)*90;y<19+Math.floor(j/5)*90;y++)for(let x=10+j%5*90;x<19+j%5*90;x++)before.set([34,34,34,255],(y*w+x)*4);
 for(const opaque of [false,true])assert.ok(api.guardRenderedObjects([part],before,after,w,h,1,opaque,[part]).has('dots-compound'),'复合点阵被覆盖必须退回');
});
test('透明白色对象消失也须拦截，不能只比较白底合成后的RGB',()=>{
 const w=400,h=400,part=dotted('#ffffff'),before=new Uint8ClampedArray(w*h*4),after=new Uint8ClampedArray(w*h*4);
 for(let j=0;j<25;j++)for(let y=10+Math.floor(j/5)*90;y<19+Math.floor(j/5)*90;y++)for(let x=10+j%5*90;x<19+j%5*90;x++)before.set([255,255,255,255],(y*w+x)*4);
 assert.ok(api.guardRenderedObjects([part],before,after,w,h,1,false,[part]).has('dots-compound'));
});
test('差异块腐蚀按容差扩大，边缘平移不冒充实体消失；门限遵守图像面积',()=>{
 assert.equal(typeof api.visibleBlockDifference,'function');
 const w=400,h=400,before=new Uint8ClampedArray(w*h*4),after=before.slice();
 for(let y=20;y<29;y++)for(let x=20;x<29;x++)after[(y*w+x)*4]=49;
 const block=api.visibleBlockDifference(before,after,w,h,1);assert.equal(block.corePixels,25);assert.equal(block.limit,16);assert.equal(block.radius,2);
 assert.equal(api.visibleBlockDifference(before,after,w,h,3).corePixels,1);
 assert.equal(api.visibleBlockDifference(before,after,w,h,4).corePixels,0);
 after.fill(0);for(let y=20;y<80;y++)for(let x=20;x<24;x++)after[(y*w+x)*4+3]=255;
 assert.equal(api.visibleBlockDifference(before,after,w,h,1).corePixels,0,'4px边界带腐蚀2px后不剩核心');
 assert.equal(api.visibleBlockDifference(new Uint8ClampedArray(1000*1000*4),new Uint8ClampedArray(1000*1000*4),1000,1000,1).limit,20);
});
test('挖空对象不能借叠放解释删除底色孔洞；后续分组须保留其拓扑',()=>{
 const part=dotted(),base=api.fitDrawing([{...part,id:'hole',index:0,hasFaces:true,geometries:[{...rectangle(0,0,96,64,'#fdd622'),role:'base-face'},{...rectangle(20,20,16,16,'#fdd622'),role:'base-face'},rectangle(20,20,16,16,'#222222')],laceEntries:[],laceColor:'#222222',crossings:[],strokeCalibrations:[]}],1)[0];
 assert.equal(api.absorbFragments(base,96,64,1,'cutout').part.paths.length,3,'挖空黄底的孔洞须保留，不能借黑色未来在上方的假设吸收');
});
test('挖空轮廓孔洞中的独立墨迹不串成一组，轮廓外的普通近邻仍可优化',async()=>{
 const seed=dotted(),geometries=[[0,0,150,100],[5,5,140,90],[20,20,10,10],[45,20,10,10],[28,33,20,10],[60,130,10,10],[74,130,10,10]].map(box=>({...rectangle(...box,'#222222'),role:'silhouette'}));
 const part=api.fitDrawing([{...seed,id:'nested',index:0,hasFaces:true,geometries,laceEntries:[],laceColor:'#222222',crossings:[],strokeCalibrations:[]}],1)[0],result=await api.mergeNearbyObjects(part,200,200,backend,1,1,'cutout');
 assert.equal(api.drawingPaints(result.part,'cutout').length,5,'外轮廓、两眼和嘴各自独立，只有外侧一对可合并');
 assert.equal(result.merged.length,1,'仍应优化普通近邻，而非关闭挖空优化');
});
test('轻透明连续场在优化前就没有均值承托，开关优化比较同一正确基线',async()=>{
 const width=240,height=180,rgba=new Uint8ClampedArray(width*height*4),stops=[[0,[247,47,31]],[.25,[249,117,88]],[.48,[211,151,199]],[.7,[144,174,232]],[1,[32,161,221]]];
 for(let y=0;y<height;y++)for(let x=0;x<width;x++){const t=Math.max(0,Math.min(1,y/(height-1)+.15*((x/width-.5)**2-.08))),j=Math.max(1,stops.findIndex(s=>s[0]>=t)),a=stops[j-1],b=stops[j],f=(t-a[0])/(b[0]-a[0]),i=y*width+x;rgba.set([...a[1].map((v,c)=>v*(1-f)+b[1][c]*f+3*Math.sin(x*71+y*131+c*13)),242+Math.round(2*Math.sin(i*13))],i*4);}
 const input={width,height,rgba},options={colorCount:2,gradient:'auto',layering:'stacked'},before=await api.structuredRedraw({...input,options:{...options,structureOptimize:'off'}},backend),after=await api.structuredRedraw({...input,options:{...options,structureOptimize:'auto'}},backend);
 assert.ok(before.metrics.color.maeRGB<8,'关优化时也必须是正确连续场，不能指望优化删除错误承托');assert.ok(after.metrics.color.maeRGB<8);
 const a=(await backend.renderToPixels(before.svg,width,height)).rgba,b=(await backend.renderToPixels(after.svg,width,height)).rgba;assert.equal(api.visibleBlockDifference(a,b,width,height,1).corePixels,0);
});
test('挖空吸收不能删掉复合外环却留下失去归属的孔洞',()=>{
 const seed=dotted(),geometries=[{...rectangle(0,0,96,64,'#fdd622'),role:'base-face'},rectangle(10,10,40,40,'#fdd622'),rectangle(20,20,10,10,'#fdd622'),rectangle(20,20,10,10,'#222222')];
 const part=api.fitDrawing([{...seed,id:'orphan',index:0,hasFaces:true,geometries,laceEntries:[],laceColor:'#222222',crossings:[],strokeCalibrations:[]}],1)[0],next=api.absorbFragments(part,96,64,1,'cutout').part;
 assert.ok(next.paths.some(p=>p.id===part.paths[1].id)||!next.paths.some(p=>p.id===part.paths[2].id),'复合填色外环被吸收时，孔洞不能变成新的独立填色');
});
test('先退回已定位对象再复查核心，临时坏像素不能连带退回安全对象',()=>{
 const w=800,h=800,dots=dotted(),known=api.fitDrawing([{...dots,id:'known',index:0,hasFaces:true,geometries:[rectangle(600,600,30,30,'#222222')],laceEntries:[],laceColor:'#222222',crossings:[],strokeCalibrations:[]}],1)[0],parts=[dots,known],before=new Uint8ClampedArray(w*h*4),after=before.slice();
 for(let i=0;i<w*h;i++){before.set([250,210,40,255],i*4);after.set([250,210,40,255],i*4);}
 for(let j=0;j<25;j++)for(let y=10+Math.floor(j/5)*90;y<19+Math.floor(j/5)*90;y++)for(let x=10+j%5*90;x<19+j%5*90;x++)before.set([34,34,34,255],(y*w+x)*4);
 for(let y=600;y<630;y++)for(let x=600;x<630;x++){before.set([34,34,34,255],(y*w+x)*4);after.set([230,0,230,255],(y*w+x)*4);}
 const first=api.guardRenderedObjects(parts,before,after,w,h,1,true,parts);assert.ok(first.has(known.paths[0].id));assert.ok(!first.has('dots-compound'),'先修已明确失败对象，随后再定位剩余核心');
 for(let y=600;y<630;y++)for(let x=600;x<630;x++)after.set([34,34,34,255],(y*w+x)*4);
 const second=api.guardRenderedObjects(parts,before,after,w,h,1,true,parts);assert.ok(second.has('dots-compound'),'复查仍有核心时必须拒绝，不能因前一轮退回而跳过新门');
});
