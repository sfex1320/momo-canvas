/** 读取本机只读 P2c 证据；每次实际重跑产品核心与浏览器 Worker，不复用运行结果。 */
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {backend,loadCore,out,root} from './vector-structured-test-utils.mjs';
export const names=['画板 1','画板 2','画板 3'];
const evidence=path.resolve(process.env.VECTOR_STRUCTURED_EVIDENCE_DIR??'work/vector-quality');
export async function requireEvidence(){
  for(const name of names)for(const file of [`转矢量测试/${name}.png`,...['plan.json','metrics.json','layered.svg'].map(f=>path.join(evidence,'p2/out',name,f)),...[1,2,3].map(g=>path.join(evidence,'eval/out',name,`gsam-${g}.json`))]){
    try{await fs.access(file);}catch{throw Error(`SKIP（缺少本机证据目录）：${file}`);}
  }
}
// 人工校对属于测试数据；产品不认识图片名称、固定部件 id 或这些坐标。
export const correctionFixtures={
  '画板 1':[
    {kind:'ownershipLine',source:'P2c 原型人工核对：左踝口',partA:{part:'腿',near:[250,631]},partB:{part:'袜子',near:[262,614]},line:[[0,687],[3,686]],sideA:'right'},
    {kind:'ownershipLine',source:'P2c 原型人工核对：右踝口',partA:{part:'腿',near:[435,630]},partB:{part:'袜子',near:[391,613]},line:[[0,790],[2,789]],sideA:'right'},
    {kind:'laceRegion',source:'P2c 原型人工核对：右鞋鞋带区域',shoe:{part:'鞋',near:[456,665]},box:[414,628,490,653]},
  ],
};
export async function loadInput(name,{corrections=true}={}){
  const image=await backend.decode(await fs.readFile(path.resolve('转矢量测试',name+'.png'))),masks=[];
  for(const group of [1,2,3]){
    const dir=path.join(evidence,'eval/out',name),j=JSON.parse(await fs.readFile(path.join(dir,`gsam-${group}.json`),'utf8'));
    assert.deepEqual(j.size_wh,[image.width,image.height]);
    for(const d of j.detections){
      const file=path.resolve(dir,d.mask_png);assert.ok(file.startsWith(dir+path.sep),'只读掩码路径不能越界');
      let bytes;try{bytes=await fs.readFile(file);}catch{throw Error(`SKIP（缺少本机证据目录）：${file}`);}
      const r=await backend.decode(bytes);assert.equal(r.width,image.width);assert.equal(r.height,image.height);
      const mask=Uint8Array.from({length:image.width*image.height},(_,i)=>r.rgba[i*4]>127?1:0);
      assert.equal(mask.reduce((n,v)=>n+v,0),d.mask_pixels,'掩码计数与原型投票依据一致');
      masks.push({label:d.label,score:d.score,bbox:d.box_xyxy,source:`gsam-${j.group}/${d.index}`,mask});
    }
  }
  return {...image,masks,options:{tolerance:1},...(corrections&&correctionFixtures[name]?{structureCorrections:structuredClone(correctionFixtures[name])}:{})};
}
export function partSignature(result){return result.parts.map(p=>({id:p.id,z:p.z,anchors:p.anchors}));}
async function assertDrawingContract(api,result,input){
  const parts=result.plan.parts,rules=[['主体','腿'],['主体','手臂'],['腿','袜子'],['袜子','鞋'],['鞋','鞋带'],['手臂','手']];
  for(const [lower,upper] of rules)for(const a of parts.filter(p=>p.part===lower))for(const b of parts.filter(p=>p.part===upper)){
    assert.ok(a.z<b.z,`${a.id} < ${b.id}`);assert.ok(result.svg.indexOf(`data-part-id="${a.id}"`)<result.svg.indexOf(`data-part-id="${b.id}"`));
  }
  for(const shoe of parts.filter(p=>p.part==='鞋')){
    const group=parts.find(p=>p.parentShoe===shoe.id),laces=group?.paths.filter(p=>p.role==='lace')??[];assert.ok(laces.length>=3);assert.ok(shoe.z<group.z);
    for(const lace of laces){assert.equal(lace.paintMode,'filled');assert.equal(lace.sourceStrokeIndices.length,1);
      for(const id of lace.over)assert.ok(laces.findIndex(p=>p.id===id)<laces.indexOf(lace));
      for(const id of lace.under)assert.ok(laces.findIndex(p=>p.id===id)>laces.indexOf(lace));
    }
  }
  assert.ok(result.plan.occlusion.length>=6);for(const o of result.plan.occlusion){assert.ok(o.hiddenPixels>0);for(const id of o.paths)assert.ok(parts.find(p=>p.id===o.lower).paths.some(p=>p.id===id));}
  for(const p of parts.flatMap(p=>p.paths))assert.ok(p.sidedDeviation[(p.role==='face'||p.role==='base-face'||p.role==='joint-face')?'outward':'inward']<=.3+1e-6,p.id+' 单侧限制');
  assert.equal(result.plan.segmentation.diagnostics.unassignedBlack,0);
  const without=api.layeredSvg({...result.plan,parts:parts.map(p=>({...p,paths:p.paths.filter(p=>!p.role.startsWith('occlusion-'))}))});
  const a=await backend.renderToPixels(result.svg,input.width,input.height),b=await backend.renderToPixels(without,input.width,input.height);
  assert.deepEqual(a.rgba,b.rgba,'隐藏补全不改变已完成可见合成');
}
export async function runParity(){
  await requireEvidence();const api=await loadCore(),rows=[],signatures=[];
  const v2file='docs/qa/svg-structure-20261103/semantic-baseline.json',record=process.argv.includes('--record-v2');
  const v2=record?null:JSON.parse(await fs.readFile(v2file,'utf8'));
  const v3file='docs/qa/structured-speed-20261103/semantic-baseline.json',recordV3=process.argv.includes('--record-v3'),v3=recordV3||record?null:JSON.parse(await fs.readFile(v3file,'utf8'));
  const changes=[];
  for(const name of names){
    // P2c/V2/V3 锁定原拟合几何；优化允许简化鞋带，所以基线对照显式关闭（同 W15）。
    const input=await loadInput(name);input.options={...input.options,structureOptimize:'off'};const dir=path.join(evidence,'p2/out',name),reference=JSON.parse(await fs.readFile(path.join(dir,'plan.json'),'utf8')),metrics=JSON.parse(await fs.readFile(path.join(dir,'metrics.json'),'utf8'));
    const start=performance.now(),result=await api.structuredRedraw(input,backend),elapsed=performance.now()-start;
    await fs.writeFile(path.join(out,`${name}-v2-diagnostic.json`),JSON.stringify(result));
    const baselines=JSON.parse(await fs.readFile('docs/qa/vector-structured-i3b/baseline.json','utf8')),baseline=baselines.find(r=>r.name===name&&r.corrections===!!input.structureCorrections);
    assert.deepEqual(result.parts.map(p=>[p.id,p.z]),reference.parts.map(p=>[p.id,p.z]),name+' 部件集合及 z 序');
    let maxAnchorDelta=0;
    for(const p of result.parts){const other=reference.parts.find(q=>q.id===p.id),anchors=other.paths.reduce((n,q)=>n+q.anchors.length,0),delta=Math.abs(p.anchors-anchors)/(anchors||1);maxAnchorDelta=Math.max(delta,maxAnchorDelta);
      const current=result.plan.parts.find(q=>q.id===p.id);assert.deepEqual(current.paths.filter(q=>q.role==='lace').map(q=>[q.id,q.anchors,q.segments]),other.paths.filter(q=>q.role==='lace').map(q=>[q.id,q.anchors,q.segments]),'逐根鞋带的拟合保持P2c完全一致');}
    const referenceLaces=reference.parts.flatMap(p=>p.paths).filter(p=>p.role==='lace').length;
    assert.equal(result.metrics.shoelaceStrokes,referenceLaces,name+' 鞋带根数');
    for(const p of result.plan.parts){const other=reference.parts.find(q=>q.id===p.id);assert.equal(p.paths.filter(p=>p.role==='lace').length,other.paths.filter(p=>p.role==='lace').length,p.id+' 逐组根数');}
    const optimized=await api.structuredRedraw({...input,options:{...input.options,structureOptimize:'auto'}},backend);
    const optimizedLaces=optimized.plan.parts.flatMap(p=>p.paths).filter(p=>p.role==='lace');
    assert.ok(optimizedLaces.length>=referenceLaces,name+' 开优化时鞋带根数不减少');
    for(const p of result.plan.parts.filter(p=>p.paths.some(q=>q.role==='lace'))){const next=optimized.plan.parts.find(q=>q.id===p.id);assert.ok(next&&next.paths.filter(q=>q.role==='lace').length>=p.paths.filter(q=>q.role==='lace').length,p.id+' 开优化时逐组鞋带根数不减少');}
    assert.ok(result.metrics.core.coreMissingBlackRatio<=.005,name+' 核心漏黑');assert.ok(result.metrics.core.coreExtraBlackRatio<=.005,name+' 核心多黑');
    const maeDelta=result.metrics.color.maeRGB-metrics.color.maeRGB;assert.ok(maeDelta<=.05,name+' 联结重拟合MAE增量须≤0.05');
    assert.ok(result.metrics.color.maeRGB<=baseline.after.mae,name+' V2 MAE不得回退');
    assert.ok(result.metrics.core.coreMissingBlackPixels<=baseline.after.missingPixels,name+' V2核心漏黑不得回退 '+JSON.stringify(result.metrics.core));
    assert.ok(result.metrics.core.coreExtraBlackPixels<=baseline.after.extraPixels,name+' V2核心多黑不得回退');
    const signature={name,mae:result.metrics.color.maeRGB,core:result.metrics.core,parts:result.plan.parts.map(p=>({id:p.id,anchors:p.paths.reduce((n,p)=>n+p.anchors.length,0),sha256:createHash('sha256').update(JSON.stringify(p.paths)).digest('hex')}))};
    if(v2){
      const previous=v2.find(r=>r.name===name);
      assert.ok(signature.mae<=previous.mae,name+' V2 MAE不得上升');
      for(const key of ['coreMissingBlackPixels','coreExtraBlackPixels'])assert.ok(signature.core[key]<=previous.core[key],name+' V2 '+key+'不得上升');
      assert.deepEqual(signature.parts.map(p=>p.id),previous.parts.map(p=>p.id),'V2独立部件集合保持');
      for(const p of signature.parts){const old=previous.parts.find(q=>q.id===p.id);if(p.sha256!==old.sha256)changes.push({name,id:p.id,before:old,after:p,reason:'非鞋带可见轮廓由全候选DP改为固定层级原尺寸拟合（标准0.4px，单侧0.27px）；透明内区底形参与同一参数简化。逐根鞋带仍逐字段锁定P2c。'});}
    }
    if(v3)assert.deepEqual(signature,v3.find(r=>r.name===name),'V3路径/锚点/MAE固定指纹');signatures.push(signature);
    assert.deepEqual(result.plan.structureCorrections??[],input.structureCorrections??[],'原始人工校对数据随计划可序列化');
    if(input.structureCorrections)for(const part of result.plan.parts.filter(p=>['腿','袜子'].includes(p.part)||p.semanticNotes.some(n=>n.includes('鞋带推断限定'))))assert.ok(part.semanticNotes.some(n=>n.includes('人工校对')),part.id+' 人工校对注记');
    await assertDrawingContract(api,result,input);
    assert.ok(!/<(?:image|use|rect|polygon|text)\b/i.test(result.svg));assert.equal((result.svg.match(/data-part-id=/g)||[]).length,result.parts.length,'内部填色/线条子组不计为新部件');
    const row={name,parts:result.parts.length,z:'一致',anchors:result.metrics.anchors.total,referenceAnchors:metrics.anchors.total,maxAnchorDelta,shoelaceStrokes:referenceLaces,optimizedShoelaceStrokes:optimizedLaces.length,coreMissing:result.metrics.core.coreMissingBlackRatio,coreExtra:result.metrics.core.coreExtraBlackRatio,mae:result.metrics.color.maeRGB,referenceMae:metrics.color.maeRGB,maeDelta,elapsedMs:elapsed,timings:result.timings,within30s:elapsed<=30000};
    rows.push(row);console.log(JSON.stringify(row));
    await fs.writeFile(path.join(out,`${name}-result.json`),JSON.stringify(result));await fs.writeFile(path.join(out,`${name}.svg`),result.svg);
    if(!row.within30s)console.warn(`${name}：未达到 30 秒性能目标（${(elapsed/1000).toFixed(3)} 秒），质量门与性能目标分别记录`);
  }
  await fs.writeFile(path.join(out,'parity.json'),JSON.stringify(rows,null,2));console.table(rows.map(r=>({图:r.name,部件:r.parts,锚点:r.anchors,锚点差:r.maxAnchorDelta,鞋带:r.shoelaceStrokes,漏黑:r.coreMissing,多黑:r.coreExtra,MAE:r.mae,MAE差:r.maeDelta,秒:r.elapsedMs/1000})));
  if(record)await fs.writeFile(v2file,JSON.stringify(signatures,null,2));
  if(recordV3){await fs.writeFile(v3file,JSON.stringify(signatures,null,2));await fs.writeFile('docs/qa/structured-speed-20261103/fingerprint-changes.json',JSON.stringify(changes,null,2));}
  return rows;
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  try{await runParity();console.log('PASS：三图部件/z序/逐根鞋带不变；V2真实墨迹固定指纹及不回退质量门通过');}catch(error){console.error(error);process.exitCode=1;}
}
