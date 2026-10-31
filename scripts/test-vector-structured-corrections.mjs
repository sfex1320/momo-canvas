/** 通用人工校对：真实状态、可变 id、输入校验与调用管线。 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {loadCore,backend} from './vector-structured-test-utils.mjs';
const api=await loadCore();
const source='测试：人工查看相邻部件接口';
const ownership={kind:'ownershipLine',source,partA:{part:'腿',near:[2,2]},partB:{part:'袜子',near:[6,2]},line:[[4,0],[4,8]],sideA:'left'};
const lace={kind:'laceRegion',source,shoe:{part:'鞋',near:[4,6]},box:[1,4,7,8]};
function state(){
  const parts=[['腿',[0,0,4,4]],['袜子',[4,0,8,4]],['鞋',[0,4,8,8]],['鞋',[0,0,1,1]]].map(([part,box],index)=>({id:`unstable-${20-index}`,index,part,semanticNotes:[],detection:{source:'detector',score:.9,box,area:16}}));
  const owners=Int16Array.from({length:64},(_,i)=>i<32?(i%8<2?0:1):2);
  return {parts,allParts:parts.slice(),owners,faces:[{owner:1,color:0,pixels:Array.from({length:32},(_,i)=>i)}]};
}
test('ownershipLine 按检测框中心选部件，改身份不改颜色，拆分真实面并记录来源',()=>{
  const s=state(),colors=new Int16Array(64).fill(7),before=colors.slice(),original=s.owners.slice();
  const resolved=api.resolveStructureCorrections(s,[ownership],8,8);
  api.applyOwnershipLines(s,resolved,8,8);
  for(let i=0;i<32;i++)assert.equal(s.owners[i],i%8<4?0:1);
  assert.deepEqual(s.owners.slice(32),original.slice(32));assert.deepEqual(colors,before);
  assert.equal(s.faces.length,2);for(const f of s.faces)assert.ok(f.pixels.every(i=>s.owners[i]===f.owner));
  for(const p of s.parts.slice(0,2))assert.ok(p.semanticNotes.some(n=>n.includes('人工校对')&&n.includes(source)));
  assert.deepEqual(resolved[0].partA,s.parts[0]);
});
test('laceRegion 按类型与最近中心定位鞋，保留可序列化框与人工来源',()=>{
  const s=state(),resolved=api.resolveStructureCorrections(s,JSON.parse(JSON.stringify([lace])),8,8);
  assert.equal(resolved[0].shoe,s.parts[2]);assert.deepEqual(resolved[0].box,[1,4,7,8]);
  assert.ok(s.parts[2].semanticNotes.some(n=>n.includes('人工校对')&&n.includes(source)));
});
for(const [kind,correction] of [['ownershipLine',ownership],['laceRegion',lace]]){
  test(`${kind} 越界、非有限坐标及无来源以中文拒绝`,()=>{
    const badCoordinates=kind==='ownershipLine'?[{line:[[-1,0],[4,8]]},{line:[[0,0],[9,8]]},{line:[[0,0],[NaN,8]]},{line:[[2,2],[2,2]]},{sideA:'up'}]:[{box:[-1,4,7,8]},{box:[1,4,9,8]},{box:[1,4,7,Infinity]},{box:[7,4,1,8]}];
    for(const bad of [...badCoordinates,{source:''},{[kind==='ownershipLine'?'partA':'shoe']:{part:'鞋',near:[9,0]}}])assert.throws(()=>api.resolveStructureCorrections(state(),[{...correction,...bad}],8,8),/人工校对/);
  });
  test(`${kind} 类型引用不存在或无检测框时明确拒绝且不部分修改`,()=>{
    const s=state(),key=kind==='ownershipLine'?'partB':'shoe';
    if(kind==='laceRegion')s.parts=s.parts.filter(p=>p.part!=='鞋');
    const snapshot=structuredClone(s);
    assert.throws(()=>api.resolveStructureCorrections(s,[ownership,{...correction,[key]:{part:kind==='laceRegion'?'鞋':'不存在',near:[4,4]}}],8,8),/人工校对.*找不到/);
    assert.deepEqual(s,snapshot);
    s.parts.forEach(p=>p.detection=null);assert.throws(()=>api.resolveStructureCorrections(s,[correction],8,8),/人工校对.*找不到/);
  });
}
test('ownershipLine 反向直线和另一侧语义一致，线上像素归 A；不得引用同一部件',()=>{
  const a=state(),b=state();
  api.applyOwnershipLines(a,api.resolveStructureCorrections(a,[ownership],8,8),8,8);
  api.applyOwnershipLines(b,api.resolveStructureCorrections(b,[{...ownership,line:[...ownership.line].reverse(),sideA:'right'}],8,8),8,8);
  assert.deepEqual(a.owners,b.owners);
  assert.throws(()=>api.resolveStructureCorrections(state(),[{...ownership,partB:ownership.partA}],8,8),/人工校对.*同一/);
  const s=state();api.applyOwnershipLines(s,api.resolveStructureCorrections(s,[{...ownership,line:[[4.5,0],[4.5,8]]}],8,8),8,8);assert.equal(s.owners[4],0);
});
test('顶层输入在管线校验，纯几何回退找不到语义引用时不静默跳过',async()=>{
  const image={rgba:new Uint8ClampedArray(8*8*4).fill(255),width:8,height:8};
  for(const structureCorrections of [[{...lace,box:[-1,4,7,8]}],[lace],[{...ownership,partA:{part:'腿',near:[2,2]}}]])await assert.rejects(api.structuredRedraw({...image,structureCorrections},backend),/人工校对/);
});
test('laceRegion 实际推断只转移框内墨迹，鞋与新增鞋带都标注来源，颜色不变',()=>{
  const w=64,h=48,labels=new Int16Array(w*h),owners=new Int16Array(w*h).fill(-1);
  for(let y=4;y<44;y++)for(let x=4;x<60;x++){owners[y*w+x]=0;if(x>=10&&x<52&&(y>=12&&y<15||y>=24&&y<27))labels[y*w+x]=1;}
  const shoe={id:'arbitrary-shoe',index:0,part:'鞋',semanticNotes:[],detection:{box:[4,4,60,44]}};
  const s={parts:[shoe],allParts:[shoe],owners,black:1},snapshot=labels.slice();
  const correction={...lace,shoe:{part:'鞋',near:[32,24]},box:[8,8,54,19]};
  api.inferMissingLaces(s,labels,w,h,api.resolveStructureCorrections(s,[correction],w,h));
  const inferred=s.parts.find(p=>p.part==='鞋带');assert.ok(inferred);
  for(let i=0;i<owners.length;i++)if(owners[i]===inferred.index)assert.ok(i%w>=8&&i%w<54&&Math.floor(i/w)>=8&&Math.floor(i/w)<19&&labels[i]===1);
  assert.equal(owners[25*w+30],0,'框外第二条线仍属于鞋');
  for(const p of [shoe,inferred])assert.ok(p.semanticNotes.some(n=>n.includes('人工校对')&&n.includes(source)));
  assert.deepEqual(labels,snapshot);
});
