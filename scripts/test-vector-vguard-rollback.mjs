/** W18：同一轮复查暴露更多失败时只退回相关闭包，保留其余简化。 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {loadOptimizeApi,backend} from './vector-continuous-optimize-utils.mjs';
const api=await loadOptimizeApi();
test('连续三批局部失败在首轮收敛；近邻组任何成员失败须整组恢复',async()=>{
 const width=1000,height=600,seed={width:32,height:32,rgba:new Uint8ClampedArray(32*32*4).fill(255)};
 for(let y=8;y<24;y++)for(let x=8;x<24;x++)seed.rgba.set([80,50,30,255],(y*32+x)*4);
 const before=await api.structuredRedraw({...seed,options:{structureOptimize:'off',gradient:'off',layering:'stacked'}},backend);
 const colors=['#883322','#227744','#334488','#334488','#553322','#553322','#995522','#995522'];
 const boxes=[[20,20],[220,20],[420,20],[470,20],[20,220],[70,220],[420,220],[470,220]];
 const paths=boxes.map(([x,y],i)=>{
  const points=Array.from({length:16},(_,j)=>{const a=Math.floor(j/4),t=j%4/4;return [[x+40*t,y],[x+40,y+40*t],[x+40*(1-t),y+40],[x,y+40*(1-t)]][a];});
  const fit=api.fitPath(points,true);
  return {...fit,id:'rollback-'+i,role:'face',color:colors[i],closed:true,segments:points.map((p,j)=>({type:'line',p0:p,p1:points[(j+1)%points.length]})),anchors:points.map(p=>({position:p,type:'corner',angle:null,handleIn:null,handleOut:null}))};
 });
 const part={...before.plan.parts[0],id:'rollback',part:'测试部件',label:'测试部件',semantic:false,paths,proximityGroups:undefined,bbox:[0,0,width,height]};
 before.plan={...before.plan,width,height,transparent:true,parts:[part],layers:{accepted:[],rejected:[],evidence:[]}};before.svg=api.layeredSvg(before.plan);
 before.parts=[{...before.parts[0],id:part.id,paths:paths.map(p=>({id:p.id,d:api.drawingPathD(p),role:'面',sourceRole:p.role,color:p.color,anchors:p.anchors.length}))}];
 before.metrics={...before.metrics,anchors:{...before.metrics.anchors,total:api.svgStructure(before.svg).anchors},color:{...before.metrics.color,maeRGB:0}};
 const source=await backend.renderToPixels(before.svg,width,height),input={...source,options:{tolerance:1,gradient:'off',layering:'stacked',structureOptimize:'auto'}};
 const originals=paths.map(api.drawingPathD),checks=[];
 const staged={...backend,async renderToPixels(svg,w,h){
  const result=await backend.renderToPixels(svg,w,h);
  if(w!==width||h!==height||!svg.includes('data-part-id='))return result;
  const failed=[0,1,2].find(i=>!svg.includes(originals[i]));checks.push(failed??null);
  if(failed!==undefined){const [x,y]=boxes[failed];for(let py=y+4;py<y+36;py++)for(let px=x+4;px<x+36;px++)result.rgba.set([210,0,230,255],(py*w+px)*4);}
  return result;
 }};
 const after=await api.optimizeStructure(before,[],input,staged),all=after.plan.parts.flatMap(p=>p.paths);
 assert.equal(after.optimization.attempts,1,'不能因第二次复查再出现一个坏对象而废弃本轮');
 for(const i of [0,1,2,3])assert.equal(api.drawingPathD(all.find(p=>p.id===paths[i].id)),originals[i],'失败对象与其整组都恢复原路径');
 assert.ok(after.metrics.anchors.total<before.metrics.anchors.total,'未失败对象仍减少锚点');
 assert.ok(api.svgStructure(after.svg).paths<api.svgStructure(before.svg).paths,'其他安全分组继续保留');
 assert.ok(checks.includes(0)&&checks.includes(1)&&checks.includes(2),'确实复现连续三批失败');
 assert.equal(after.optimization.revertedObjects,4);
});
test('复合对象改变遮挡顺序时，守门连带退回实际覆盖者',()=>{
 const width=96,height=64,geometries=[{role:'face',color:'#989cee',closed:true,points:[[20,12],[76,12],[76,52],[20,52]]},{role:'face',color:'#b88bd5',closed:true,points:[[30,20],[60,20],[60,44],[30,44]]}];
 const source={id:'occlusion',index:0,part:'测试部件',label:'测试',detection:null,semanticNotes:[],bbox:[0,0,width,height],z:0,hasFaces:true,geometries,laceEntries:[],laceColor:'#222222',crossings:[],strokeCalibrations:[]},part=api.fitDrawing([source],1)[0];
 const before=new Uint8ClampedArray(width*height*4).fill(255),after=before.slice();
 for(let y=12;y<52;y++)for(let x=20;x<76;x++){const i=(y*width+x)*4;before.set(x>=30&&x<60&&y>=20&&y<44?[184,139,213,255]:[152,156,238,255],i);after.set([152,156,238,255],i);}
 const rejected=api.guardRenderedObjects([part],before,after,width,height,1,false,[part]);
 assert.ok(rejected.has(part.paths[1].id),'原本可见的紫色对象仍须拒绝');assert.ok(rejected.has(part.paths[0].id),'几何未改也可能因复合排序越层，实际蓝色覆盖者必须一起退回');
});
