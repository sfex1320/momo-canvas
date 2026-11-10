/** 捕获：孔洞不填、背景连通区误填、纹理漏区不提示、开关失效或改动输入。 */
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),{build}=createRequire(require.resolve('vite/package.json'))('esbuild');
const bundle=await build({entryPoints:['src/core/semanticCutoutRepair.ts'],bundle:true,platform:'node',format:'cjs',write:false});
const mod={exports:{}};new Function('module','exports','require',bundle.outputFiles[0].text)(mod,mod.exports,require);
const {repairSemanticMask,mergeSemanticRetry}=mod.exports;
const w=96,h=80,at=(x,y)=>y*w+x;
function fixture(){
  const data=new Uint8ClampedArray(w*h*4),mask=new Uint8Array(w*h);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const i=at(x,y),inside=x>=12&&x<84&&y>=12&&y<68;
    data.set(inside?[70+(x+y)%9,84+(x*3+y)%7,46,255]:[208,190,161,255],i*4);
    if(inside)mask[i]=255;
  }
  return {image:{width:w,height:h,data},mask,region:{polygon:[[.1,.1],[.9,.1],[.9,.9],[.1,.9]],holes:[],positivePoints:[[.25,.25],[.7,.7]],negativePoints:[]}};
}
const a=fixture();for(let y=28;y<36;y++)for(let x=30;x<40;x++)a.mask[at(x,y)]=0;
const original=a.mask.slice(),pixels=a.image.data.slice();
const filled=repairSemanticMask(a.image,a.mask,a.region,{retryMissing:false});
assert.equal(filled.alpha[at(34,31)],255,'同色的封闭纹理缺口应填补');
assert.equal(filled.holesFilled,1);assert.equal(filled.filledPixels,80);
assert.deepEqual(a.mask,original,'不得改动 SAM 输入');assert.deepEqual(a.image.data,pixels,'不得重绘 RGB');
assert.equal(repairSemanticMask(a.image,a.mask,a.region,{fillHoles:false,retryMissing:false}).alpha[at(34,31)],0,'孔洞开关独立生效');
const negative={...a.region,negativePoints:[[34/w,31/h]]};
assert.equal(repairSemanticMask(a.image,a.mask,negative).alpha[at(34,31)],0,'负点所在的整个孔洞不能填');
const hole={...a.region,holes:[[[29/w,27/h],[41/w,27/h],[41/w,37/h],[29/w,37/h]]]};
assert.equal(repairSemanticMask(a.image,a.mask,hole).alpha[at(34,31)],0,'显式镂空受保护');
const different=fixture();different.mask.set(a.mask);for(let y=28;y<36;y++)for(let x=30;x<40;x++)different.image.data.set([208,190,161,255],at(x,y)*4);
assert.equal(repairSemanticMask(different.image,different.mask,different.region).alpha[at(34,31)],0,'颜色不同的真实孔洞不能填');
const open=fixture();for(let y=0;y<36;y++)for(let x=30;x<40;x++)open.mask[at(x,y)]=0;
assert.equal(repairSemanticMask(open.image,open.mask,open.region,{retryMissing:false}).alpha[at(34,31)],0,'与框外背景连通的缺口不能直接填');
const diagonal=fixture();diagonal.mask.set(a.mask);for(let n=0;n<30;n++)diagonal.mask[at(30-n,28-n)]=0;
assert.equal(repairSemanticMask(diagonal.image,diagonal.mask,diagonal.region,{retryMissing:false}).alpha[at(34,31)],0,'对角连通也属于外部背景');
const split=fixture();for(let y=12;y<68;y++)for(let x=38;x<56;x++)split.mask[at(x,y)]=0;
assert.equal(repairSemanticMask(split.image,split.mask,split.region,{fillHoles:false}).retryPoints.length,0,'仅颜色相近而没有语义正点的漏区不能猜前景');
split.region={...split.region,positivePoints:[...split.region.positivePoints,[.48,.48]]};
const planned=repairSemanticMask(split.image,split.mask,split.region,{fillHoles:false});
assert.ok(planned.retryPoints.length>0&&planned.retryPoints.length<=3,'大块纹理漏区只规划有限补点');
for(const [x,y] of planned.retryPoints){assert.ok(x>=38/w&&x<56/w&&y>=12/h&&y<68/h);assert.equal(planned.alpha[at(Math.floor(x*w),Math.floor(y*h))],0,'补点规划不等于直接填背景');}
assert.equal(repairSemanticMask(split.image,split.mask,split.region,{retryMissing:false}).retryPoints.length,0,'补点开关独立生效');
const leak=fixture();leak.mask[at(1,1)]=255;
for(const fillHoles of [false,true])for(const retryMissing of [false,true]){
  const r=repairSemanticMask(leak.image,leak.mask,leak.region,{fillHoles,retryMissing});assert.equal(r.alpha[at(1,1)],0,'任何组合均裁掉框外泄漏');
}
const empty=fixture();empty.mask.fill(0);assert.equal(repairSemanticMask(empty.image,empty.mask,empty.region).alpha.some(Boolean),false,'空蒙版不能按框造出对象');
const concave=fixture();for(let y=24;y<68;y++)for(let x=24;x<84;x++)concave.mask[at(x,y)]=0;
concave.region={...concave.region,positivePoints:[[.2,.2],[.2,.7]]};
assert.equal(repairSemanticMask(concave.image,concave.mask,concave.region,{fillHoles:false}).retryPoints.length,0,'凹形对象包围盒内的同色背景不能仅凭凸包补正点');
const uShape=fixture();for(let y=24;y<68;y++)for(let x=24;x<72;x++)uShape.mask[at(x,y)]=0;
uShape.region={...uShape.region,positivePoints:[[.2,.2],[.2,.7]]};
assert.equal(repairSemanticMask(uShape.image,uShape.mask,uShape.region,{fillHoles:false}).retryPoints.length,0,'两条远隔的物体边不能把 U 形凹口里的同色背景当成纹理裂缝');
const one=fixture();one.mask.fill(0);one.mask[at(40,40)]=255;assert.equal(repairSemanticMask(one.image,one.mask,one.region).retryPoints.length,0,'无可靠前景时不补点');
const retryRegion={...split.region,positivePoints:[...split.region.positivePoints,...planned.retryPoints]},complete=fixture().mask;
assert.equal(mergeSemanticRetry(planned.alpha,complete,split.image,retryRegion).accepted,true,'通过补点与边界检查的结果应合入');
const lost=complete.slice();for(let y=12;y<68;y++)for(let x=12;x<35;x++)lost[at(x,y)]=0;
assert.equal(mergeSemanticRetry(planned.alpha,lost,split.image,retryRegion).accepted,false,'不能采用丢失大量原前景的重算');
const escaped=new Uint8Array(w*h).fill(255);
assert.equal(mergeSemanticRetry(planned.alpha,escaped,split.image,retryRegion).accepted,false,'大面积框外泄漏的重算拒绝合入');
assert.equal(mergeSemanticRetry(planned.alpha,planned.alpha,split.image,retryRegion).accepted,false,'没覆盖新增正点不可虚报补点成功');
const noNegative={...retryRegion,negativePoints:[[.6,.6]]};
assert.equal(mergeSemanticRetry(planned.alpha,complete,split.image,noNegative).accepted,false,'不能把明确负点并入前景');
console.log('通过：封闭孔洞、纹理漏区补点、框外裁切、负点/镂空/对角背景保护与独立开关');
