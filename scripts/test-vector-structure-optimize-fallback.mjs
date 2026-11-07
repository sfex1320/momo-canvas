/** W17：透明同形异色环归属、优化异常降级与取消合同。 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {build} from './vector-structured-test-utils.mjs';
import {loadOptimizeApi,backend,cache,out} from './vector-structure-optimize-utils.mjs';
const api=await loadOptimizeApi(),results={};
const rectangle=(x,y,w,h,color,role)=>({role,color,closed:true,points:[[x,y],[x+w,y],[x+w,y+h],[x,y+h]]});
function coincidentRings(two=false){
 const source={id:'part-alpha',index:0,part:'透明图',label:'透明图',detection:null,semanticNotes:[],bbox:[0,0,1000,600],z:0,hasFaces:true,geometries:[rectangle(10,10,40,40,'#000000','silhouette'),rectangle(20,20,20,20,'#000000','silhouette'),...(two?[rectangle(65,10,40,40,'#000000','silhouette'),rectangle(75,20,20,20,'#000000','silhouette')]:[])],laceEntries:[],laceColor:'#000000',crossings:[],strokeCalibrations:[]};
 const fitted=api.fitDrawing([source],1)[0],part={...fitted,paths:source.geometries.map((g,i)=>({...fitted.paths[i],anchors:g.points.map(position=>({position,type:'corner',angle:90,handleIn:null,handleOut:null})),segments:g.points.map((p0,j)=>({type:'line',p0,p1:g.points[(j+1)%g.points.length]}))}))},faces=part.paths.filter((_,i)=>i%2).map(p=>({...p,id:p.id+'-blue',color:'#0a78dc',role:'face'}));
 // 蓝色外环与黑色内腔逐字节同形，但不是同一条路径，也不是同一种填色。
 return {...part,paths:[...faces,...part.paths]};
}
const svg=part=>api.layeredSvg({parts:[part],width:1000,height:600,name:'透明同形环',palette:[],white:0,transparent:true,options:{layering:'stacked'}});
test('同形异色环不能把彩色填面认作黑色内腔并组成伪合并组',async()=>{
 const part=coincidentRings(),before=svg(part),after=await api.mergeNearbyObjects(part,1000,600,backend);
 assert.equal(after.merged.length,0,'只有一个外框和一个异色填面，不能减少对象');
 assert.equal(svg(after.part),before,'拒绝候选必须保留原路径与绘制顺序');
});
test('邻接并集也不能把彩色内区当成黑外框的代表色',async()=>{
 const part=coincidentRings(),result=await api.mergeAdjacentObjects(part,1000,600,backend);
 assert.equal(result.merged.length,0,'嵌套的异色填面不能成为同色并集');
 assert.deepEqual(result.part.paths,part.paths);
});
test('透明外框仍能真正合并，重合的蓝色填面与内腔保留',async()=>{
 const part=coincidentRings(true),before=svg(part),result=await api.mergeNearbyObjects(part,1000,600,backend),after=svg(result.part);
 assert.equal(api.svgStructure(before).paths,4);assert.equal(api.svgStructure(after).paths,3);
 const a=(await backend.renderToPixels(before,1000,600)).rgba,b=(await backend.renderToPixels(after,1000,600)).rgba;
 assert.deepEqual(b,a,'同色外框组合不能更改蓝色填面或透明像素');
 results.coincident={beforeObjects:4,afterObjects:3,pixelEqual:true};
});
test('不能形成复合路径时保留该组原路径，其他安全组仍可合并',async()=>{
 const part=coincidentRings(true);part.paths=part.paths.filter(p=>p.role==='face');
 // 保留同形、同色但不同角色的环，模拟渲染器无法唯一映射组 ID 的候选。
 part.paths.push(...part.paths.map(p=>({...p,id:p.id+'-underlay',role:'base-face'})));
 const before=svg(part),result=await api.mergeNearbyObjects(part,2000,600,backend);
 assert.equal(result.rejected,1);assert.equal(result.merged.length,1);assert.deepEqual(result.part.paths.filter(p=>p.role==='face'),part.paths.filter(p=>p.role==='face'));
 assert.deepEqual((await backend.renderToPixels(svg(result.part),1000,600)).rgba,(await backend.renderToPixels(before,1000,600)).rgba);
});
function pixels(){const width=256,height=192,rgba=new Uint8ClampedArray(width*height*4),mask=new Uint8Array(width*height);
 for(let n=0;n<60;n++){const left=6+n%15*8,top=6+Math.floor(n/15)*8;for(let y=top;y<top+5;y++)for(let x=left;x<left+5;x++){const i=y*width+x;mask[i]=1;rgba.set([0,0,0,255],i*4);if(x>left+1&&x<left+4&&y>top+1&&y<top+4)rgba.set([10,120,220,255],i*4);}}
 return {width,height,rgba,masks:[{label:'text',score:.99,bbox:[0,0,width,height],mask}],options:{tolerance:1,gradient:'off',layering:'stacked'}};
}
test('透明小轮廓合成图经真实管线优化后对象数减少，色差守门不变',async()=>{
 const input=pixels(),before=await api.structuredRedraw({...input,options:{...input.options,structureOptimize:'off'}},backend),after=await api.structuredRedraw(input,backend);
 const a=api.svgStructure(before.svg).paths,b=api.svgStructure(after.svg).paths;
 assert.ok(!after.optimization.failure,'合成图不能靠异常降级通过');assert.ok(b<a,`${a}→${b} 必须真正合并`);
 assert.ok(after.metrics.color.maeRGB<=before.metrics.color.maeRGB+1);
 results.synthetic={beforeObjects:a,afterObjects:b,beforeAnchors:before.metrics.anchors.total,afterAnchors:after.metrics.anchors.total,beforeMae:before.metrics.color.maeRGB,afterMae:after.metrics.color.maeRGB};
});
const faultBundle=await build({stdin:{contents:`export {structuredRedraw} from './src/core/vectorRebuild/structured/pipeline';export {setFault} from 'optfix-fault';`,resolveDir:process.cwd()},bundle:true,write:false,format:'esm',platform:'node',plugins:[{name:'optfix-fault',setup(b){
 b.onResolve({filter:/^(?:\.\/optimize|optfix-fault)$/},args=>args.path==='optfix-fault'||args.importer.endsWith('pipeline.ts')?{path:'optfix-fault',namespace:'optfix-fault'}:undefined);
 b.onLoad({filter:/.*/,namespace:'optfix-fault'},()=>({contents:`let fault='error';export const setFault=value=>fault=value;export async function optimizeStructure(before,sources){before.timings.compute={device:'GPU',reason:'未完成的优化'};sources[0].geometries=[];if(fault==='abort')throw new DOMException('取消结构优化','AbortError');if(fault==='string')throw '普通字符串错误';throw Error('注入优化异常');}` }));
}}]});
const faultFile=path.join(cache,'optfix-fault-api.mjs');await fs.writeFile(faultFile,faultBundle.outputFiles[0].text);const fault=await import(pathToFileURL(faultFile).href);
test('优化抛错仍成功输出原 SVG、几何和指标，失败原因可保存回开',async()=>{
 const input=pixels();fault.setFault('error');let retained;
 const before=await api.structuredRedraw({...input,options:{...input.options,structureOptimize:'off'}},backend),after=await fault.structuredRedraw(input,backend,undefined,state=>retained=state);
 assert.equal(after.svg,before.svg);assert.deepEqual(after.plan,before.plan);assert.deepEqual(after.parts,before.parts);assert.deepEqual(after.metrics,before.metrics);
 assert.equal(after.timings.compute.device,before.timings.compute.device,'异常不能污染原结果的设备记录');assert.ok(retained.sources[0].geometries.length,'异常不能污染局部再拟合缓存');
 assert.match(after.optimization.failure,/注入优化异常/);assert.equal(after.optimization.active,'before');assert.equal(after.optimization.alternate,undefined,'降级不能依赖再次打包失败的快照');
 const candidate=api.compactStructuredResult(after,1),saved=api.validateStructured(JSON.parse(JSON.stringify(candidate)));
 assert.equal(saved.optimization.failure,after.optimization.failure);assert.equal(api.structuredSvg(saved,input.width,input.height),api.structuredSvg(api.compactStructuredResult(before,1),input.width,input.height));
 assert.deepEqual(await api.switchStructureOptimization(saved,'after'),saved,'失败记录不能切换到不存在的优化版');
 results.fallback={svgEqual:true,geometryEqual:true,metricsEqual:true,cachePreserved:true,persisted:true,failure:after.optimization.failure};
});
test('非 Error 异常也降级，AbortError 保持向上传播',async()=>{
 fault.setFault('string');const after=await fault.structuredRedraw(pixels(),backend);assert.match(after.optimization.failure,/普通字符串错误/);
 fault.setFault('abort');await assert.rejects(()=>fault.structuredRedraw(pixels(),backend),{name:'AbortError'});results.abortPropagated=true;
});
test('真实优化快照压缩失败也保留结果，不再次依赖压缩快照',async()=>{
 const input=pixels(),before=await api.structuredRedraw({...input,options:{...input.options,structureOptimize:'off'}},backend),native=globalThis.CompressionStream;
 try{globalThis.CompressionStream=class{constructor(){throw Error('测试快照压缩失败');}};
  const after=await api.structuredRedraw(input,backend);assert.equal(after.svg,before.svg);assert.deepEqual(after.metrics,before.metrics);assert.match(after.optimization.failure,/快照压缩失败/);assert.equal(after.optimization.alternate,undefined);api.compactStructuredResult(after,1);results.snapshotFailurePreserved=true;
 }finally{globalThis.CompressionStream=native;}
});
test('关闭优化完全绕过抛错桩，几何与 SVG 保持未优化输出',async()=>{
 fault.setFault('error');const input=pixels(),options={...input.options,structureOptimize:'off'},a=await api.structuredRedraw({...input,options},backend),b=await fault.structuredRedraw({...input,options},backend);
 assert.equal(b.svg,a.svg);assert.deepEqual(b.plan,a.plan);assert.deepEqual(b.parts,a.parts);assert.deepEqual(b.metrics,a.metrics);assert.equal(b.optimization,undefined);results.offEqual=true;
});
test.after(async()=>{await fs.writeFile(path.join(out,'fallback-results.json'),JSON.stringify(results,null,2));});
