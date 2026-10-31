import type {PosterJob,PosterIssue,PosterOcrCandidate} from '../types';
type Point=[number,number];
const cross=(a:Point,b:Point,c:Point)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);
const area=(p:Point[])=>Math.abs(p.reduce((s,v,i)=>s+v[0]*p[(i+1)%p.length][1]-v[1]*p[(i+1)%p.length][0],0))/2;
/** 凸四边形相交面积，避免倾斜标题的外框误报成重叠。 */
export function polygonOverlap(a:Point[],b:Point[]){
 if(a.length<3||b.length<3)return 0;
 const winding=b.reduce((s,v,i)=>s+v[0]*b[(i+1)%b.length][1]-v[1]*b[(i+1)%b.length][0],0)>=0?1:-1;
 let out=a;
 for(let i=0;i<b.length&&out.length;i++){
  const p=b[i],q=b[(i+1)%b.length],input=out;out=[];
  for(let j=0;j<input.length;j++){
   const start=input[j],end=input[(j+1)%input.length],cs=cross(p,q,start)*winding,ce=cross(p,q,end)*winding;
   if(cs>=0)out.push(start);
   if((cs>=0)!==(ce>=0)){const t=cs/(cs-ce);out.push([start[0]+t*(end[0]-start[0]),start[1]+t*(end[1]-start[1])]);}
  }
 }
 return out.length>=3?area(out):0;
}
export function posterTextPolygon(t:PosterJob['texts'][number]):Point[]{const [x,y,w,h]=t.sourceBox;return t.sourcePolygon.length===4?t.sourcePolygon:[[x,y],[x+w,y],[x+w,y+h],[x,y+h]];}
export function posterGeometryIssues(job:PosterJob):PosterIssue[]{
 const issues:PosterIssue[]=[];
 for(let i=0;i<job.texts.length;i++)for(let j=i+1;j<job.texts.length;j++){
  const a=posterTextPolygon(job.texts[i]),b=posterTextPolygon(job.texts[j]);
  if(polygonOverlap(a,b)/Math.max(1,Math.min(area(a),area(b)))>.12)issues.push({code:`geometry:${i}:${j}`,severity:'error',resolved:false,message:`文字框重叠：「${job.texts[i].confirmedText}」与「${job.texts[j].confirmedText}」，请校准框选或合并为一条文字`});
 }
 return issues;
}
export function residualTextIssues(job:PosterJob,items:PosterOcrCandidate[]):PosterIssue[]{
 const issues:PosterIssue[]=[];
 for(const text of job.texts.filter(t=>t.mode==='editable')){
  const box=posterTextPolygon(text).map(([x,y]):Point=>[x*job.outputSize.width/job.sourceSize.width,y*job.outputSize.height/job.sourceSize.height]);
  const hits=items.filter(i=>(i.confidence??0)>=.65&&polygonOverlap(box,i.polygon)/Math.max(1,area(i.polygon))>.5);
  if(hits.length)issues.push({code:`residual:${text.id}`,severity:'error',resolved:false,message:`「${text.confirmedText}」底图仍识别到：${hits.map(i=>i.text).join(' / ')}，请先修补再排字`});
 }
 return issues;
}
