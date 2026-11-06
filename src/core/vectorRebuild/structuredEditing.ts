/** 面板校对几何：沿用源像素、I1b类型/检测框中心引用，不把改名当作检测类别。 */
import type { CompactPart, StructuredCandidate } from './structuredCandidate';
import { copyStructureCorrections } from './structuredCandidate';
import type { StructureCorrection } from './structured/types';
export type CorrectionGesture = {kind:'ownershipLine'|'laceRegion'|'regionMerge';start:[number,number];end:[number,number]};
export function correctionParts(s:StructuredCandidate,g:CorrectionGesture):CompactPart[] {
  if(g.kind==='regionMerge')return [];
  const [x,y]=g.start,[u,v]=g.end;
  return s.parts.filter(p=>{
    if(!p.reference)return false;const [a,b,c,d]=p.reference.bbox;
    if(g.kind==='laceRegion')return p.reference.part==='鞋'&&Math.max(a,Math.min(x,u))<Math.min(c,Math.max(x,u))&&Math.max(b,Math.min(y,v))<Math.min(d,Math.max(y,v));
    // I1b按整条有向直线归属；拖出的短线也应能与远处检测框相交。
    const cross=(px:number,py:number)=>(u-x)*(py-y)-(v-y)*(px-x),sides=[cross(a,b),cross(c,b),cross(c,d),cross(a,d)];
    return Math.min(...sides)<=0&&Math.max(...sides)>=0;
  });
}
export function makeCorrection(s:StructuredCandidate,g:CorrectionGesture,a:string,b:string,sideA:'left'|'right',w:number,h:number):StructureCorrection {
  if([...g.start,...g.end].some((n,i)=>!Number.isFinite(n)||n<0||n>(i%2?h:w)))throw Error('校对坐标越界，请在原图范围内绘制');
  const candidates=correctionParts(s,g),ref=(id:string)=>{const p=candidates.find(p=>p.id===id);if(!p?.reference)throw Error('找不到与校对线或区域相交的部件，请重新绘制');return {part:p.reference.part,near:p.reference.near};};
  if(Math.hypot(g.end[0]-g.start[0],g.end[1]-g.start[1])<1)throw Error('校对线或区域太小，请重新绘制');
  if(g.kind==='ownershipLine'&&a===b)throw Error('分界线两侧须选择不同的部件');
  if(g.kind==='regionMerge')return copyStructureCorrections([{kind:g.kind,source:'面板框选合并',box:[Math.min(g.start[0],g.end[0]),Math.min(g.start[1],g.end[1]),Math.max(g.start[0],g.end[0]),Math.max(g.start[1],g.end[1])]}],w,h)[0];
  const correction:StructureCorrection=g.kind==='ownershipLine'?{kind:g.kind,source:'面板人工结构校对',partA:ref(a),partB:ref(b),line:[g.start,g.end],sideA}:{kind:g.kind,source:'面板人工结构校对',shoe:ref(a),box:[Math.min(g.start[0],g.end[0]),Math.min(g.start[1],g.end[1]),Math.max(g.start[0],g.end[0]),Math.max(g.start[1],g.end[1])]};
  return copyStructureCorrections([correction],w,h)[0];
}
