/** P16-V：粗墨迹必须先画整块底形；上层不得覆盖下层原本可见的区域。 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {backend,loadApi,measure} from './p16-v-utils.mjs';
const api=await loadApi();
function fixture(alpha){
  const width=160,height=128,rgba=new Uint8ClampedArray(width*height*4);
  const opacity=alpha==='opaque'?255:alpha;
  if(alpha==='opaque')for(let i=0;i<width*height;i++)rgba.set([170,210,230,255],i*4);
  for(let y=16;y<112;y++)for(let x=16;x<144;x++){
    const border=x<28||x>=132||y<28||y>=100;
    const ink=border||x>=72&&x<80&&y>=44&&y<80;
    rgba.set(ink?[12,12,12,opacity===255?255:251]:[248,248,248,opacity],(y*width+x)*4);
  }
  for(let y=45;y<65;y++)for(let x=40;x<62;x++)rgba.set([238,185,35,opacity],(y*width+x)*4);
  return {width,height,rgba};
}
for(const alpha of [254,255,'opaque'])for(const structureOptimize of ['off','auto'])test(`叠放保留12px粗描边、内区笔触与无缝填色 alpha=${alpha} optimize=${structureOptimize}`,async()=>{
  const input=fixture(alpha),options={tolerance:1,gradient:'auto',layering:'stacked',structureOptimize,partEngine:'geometry',computeDevice:'cpu'};
  const result=await api.structuredRedraw({...input,options},backend),pixels=await backend.renderToPixels(result.svg,input.width,input.height);
  const at=(x,y)=>Array.from(pixels.rgba.slice((y*input.width+x)*4,(y*input.width+x)*4+4));
  for(let y=18;y<27;y++)for(let x=32;x<128;x++)assert.ok(Math.max(...at(x,y).slice(0,3))<60,`描边丢失 ${x},${y}: ${at(x,y)}`);
  assert.ok(Math.max(...at(75,60).slice(0,3))<60,'内部黑线保留');
  assert.ok(Math.min(...at(100,60).slice(0,3))>230,'白面可见');
  for(let x=30;x<130;x++)assert.ok(at(x,30)[3]>=250,'两层交界不透缝');
  const a=measure(api,input,pixels);assert.ok(a.maeRGB<3,JSON.stringify(a));assert.equal(a.corePixels,0,'粗边和内区不得出现大块回源差异');
  assert.deepEqual(result.metrics.sourceComparison.stacked,a,'回源指标必须来自最终SVG与原图');
  assert.deepEqual(result.plan.sourceComparison,result.metrics.sourceComparison);
  assert.equal(result.metrics.sourceComparison.noticeableDifference,false,'正常平面稿不警示');
  assert.deepEqual(Object.keys(result.metrics.sourceComparison),['stacked','noticeableDifference'],'只记录当前叠放与原图的绝对比较');
  const compact=api.compactStructuredResult(result,1);assert.ok(compact.parts.some(p=>p.notes.some(n=>n.startsWith('回源检查：'))),'回源提示必须保存到候选并可回开');
});
test('渐变内面与墨迹共享同一金字塔，透明孔不填实',()=>{
  const rect=(a,b)=>`M${a},${a}L${b},${a}L${b},${b}L${a},${b}Z`,outer=rect(0,100),face=rect(12,88),mark=rect(40,60);
  const gradient={type:'linear',x1:12,y1:12,x2:88,y2:88,stops:[{offset:0,color:'#ffffff'},{offset:1,color:'#fff0d0'}]};
  const paint=(d,fill,role,grad)=>({d,fill,role,stroke:'none',width:0,...(grad?{gradient:grad}:{})});
  const paints=api.stackPaints([paint(face+' '+mark,'#fff8e0','face',gradient),paint(outer+' '+face,'#101010','silhouette'),paint(mark,'#101010','silhouette')]);
  assert.equal(paints.length,2,'墨迹岛由底层整块剪影承托，不保留碎片');
  assert.equal(paints[0].role,'silhouette');assert.equal(paints[0].d,outer,'黑描边底层是一整块');
  assert.equal(paints[1].d.replace(/\s+/g,' '),face+' '+mark,'上层只到描边内沿，内黑线露出底形');
  const hole=api.stackPaints([paint(outer+' '+face,'#101010','silhouette')]);assert.equal(hole[0].d.replace(/\s+/g,' '),outer+' '+face,'没有上层覆盖的透明孔必须保留');
});
test('回源检查忽略全透明RGB，保留Alpha差异，警示阈值不代替模式选择',()=>{
  const w=40,h=40,source=new Uint8ClampedArray(w*h*4),same=source.slice();
  for(let i=0;i<w*h;i++)same.set([220,15,90,0],i*4);
  assert.equal(api.measureSourceFidelity(source,same,w,h,1).corePixels,0,'全透明隐藏RGB不可误报');
  for(let y=8;y<32;y++)for(let x=8;x<32;x++)same.set([255,255,255,255],(y*w+x)*4);
  const missing=api.measureSourceFidelity(source,same,w,h,1),clean=api.measureSourceFidelity(source,source,w,h,1);
  assert.equal(missing.corePixels,400,'24px差异按2px腐蚀后为20×20核心');
  assert.equal(api.compareSourceFidelity(missing).noticeableDifference,true,'即使RGB相同，大块Alpha差异仍需提示');
  assert.equal(api.compareSourceFidelity({...clean,coreRatio:.005}).noticeableDifference,false);
  assert.equal(api.compareSourceFidelity({...clean,coreRatio:.005001}).noticeableDifference,true);
  assert.equal(api.compareSourceFidelity({...clean,maeRGB:12}).noticeableDifference,false);
  assert.equal(api.compareSourceFidelity({...clean,maeRGB:12.001}).noticeableDifference,true,'细边没有腐蚀核心时仍检查绝对MAE');
  assert.equal(api.compareSourceFidelity({...clean,maeRGB:8.456957,coreRatio:.02410758}).noticeableDifference,true,'修复前2.41%的描边损失必须提示');
  for(const [maeRGB,coreRatio] of [[1.232386,.00170698],[2.0171,0],[2.5797,0],[2.2588,0],[10.1446,.001677],[.6349,0]])assert.equal(api.compareSourceFidelity({...clean,maeRGB,coreRatio}).noticeableDifference,false,'六张正常平面稿不提示');
  const comparison=api.compareSourceFidelity({...clean,maeRGB:5.7412,coreRatio:.104478}),report=api.recordSourceComparison({plan:{parts:[{semanticNotes:[]}]},metrics:{}},comparison);
  assert.match(report.plan.parts[0].semanticNotes[0],/与原图差异较大的区域约占 10.448%/);
  assert.doesNotMatch(report.plan.parts[0].semanticNotes[0],/挖空/);
});
test('叠放缓存的输出命中、改容差与改优化均与清空缓存整跑逐字节一致',async()=>{
  const input={...fixture(254),options:{tolerance:1,gradient:'auto',layering:'stacked',structureOptimize:'off',partEngine:'geometry',computeDevice:'cpu'}},cache=new api.StructuredStageCache();
  const compare=(a,b)=>{for(const key of ['svg','plan','parts','metrics'])assert.equal(JSON.stringify(a[key]),JSON.stringify(b[key]),key+' 必须逐字节一致');};
  const first=await api.structuredRedraw(input,backend,undefined,undefined,undefined,cache),events=[];
  compare(first,await api.structuredRedraw(input,backend,p=>events.push(p),undefined,undefined,cache));assert.ok(events.some(p=>p.detail?.includes('结果已就绪')));
  for(const patch of [{tolerance:.75},{structureOptimize:'auto'},{layering:'cutout'}]){
    const next={...input,options:{...input.options,...patch}},fingerprints=await cache.fingerprints();
    const warm=await api.structuredRedraw(next,backend,undefined,undefined,undefined,cache),cold=await api.structuredRedraw(next,backend);compare(warm,cold);
    const after=await cache.fingerprints();for(const [key,hash] of Object.entries(fingerprints))if(key in after)assert.equal(after[key],hash,'阶段缓存不可被下游改写');
    compare(first,await api.structuredRedraw(input,backend,undefined,undefined,undefined,cache));
  }
});
test('SVG文档按z从下往上，部件数组重排不能倒置绘制顺序',async()=>{
  const result=await api.structuredRedraw({...fixture(255),options:{layering:'stacked',gradient:'auto',structureOptimize:'off',computeDevice:'cpu'}},backend);
  const part=result.plan.parts[0],low={...part,id:'lower',z:1},high={...part,id:'upper',z:2};
  const svg=api.layeredSvg({...result.plan,parts:[high,low]});assert.ok(svg.indexOf('data-part-id="lower"')<svg.indexOf('data-part-id="upper"'));
});

for(const structureOptimize of ['off','auto'])test(`一次叠放只拟合自己的几何，不额外生成挖空，也不缓存对照测量值 optimize=${structureOptimize}`,async()=>{
  let fits=0,renders=0;const cache=new api.StructuredStageCache(),input={...fixture(254),options:{layering:'stacked',gradient:'auto',structureOptimize,computeDevice:'cpu'}};
  const raster={...backend,async renderToPixels(...args){renders++;return backend.renderToPixels(...args);}},fit=async(s,t)=>{fits++;return api.fitDrawing(s,t);};
  const result=await api.structuredRedraw(input,raster,undefined,undefined,fit,cache);
  assert.equal(fits,1,'只应拟合一次叠放几何');if(structureOptimize==='off')assert.equal(renders,1,'优化关闭时复用已有最终回渲');const previousRenders=renders;
  assert.equal(Object.keys(await cache.fingerprints()).length,5,'只保留五个正常阶段条目');
  const hit=await api.structuredRedraw(input,raster,undefined,undefined,fit,cache);assert.equal(fits,1);assert.equal(renders,previousRenders,'输出命中不再回渲');assert.equal(hit.svg,result.svg);
});
