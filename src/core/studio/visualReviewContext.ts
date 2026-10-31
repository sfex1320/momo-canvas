import type {DirectorProject,DirectorVisualReview} from '../types';
const short=(s:string,n=180)=>s.length>n?s.slice(0,n)+'…':s;
/** 只提供已核对当前来源的意见；不带执行计划，不把静帧审核变成成片通过。 */
export function directorVisualReviewContext(project:DirectorProject,isCurrent?:(r:DirectorVisualReview)=>boolean):string[]{
 if(!isCurrent)return [];
 const segments=project.scenes.flatMap(s=>s.segments),rows=[...(project.visualReviews??[])].filter(r=>r.projectId===project.id&&r.status==='reviewed'&&r.scope==='sampled-still-frames'&&r.rawResponseText&&r.response).sort((a,b)=>(b.finishedAt??b.startedAt)-(a.finishedAt??a.startedAt)),seen=new Set<string>(),lines:string[]=[];let stale=0,count=0;
 for(const r of rows){
  if(!isCurrent(r)){stale++;continue;}const segment=segments.find(s=>s.id===r.segmentId),take=segment?.takes?.find(t=>t.id===(r.candidateTakeId??segment.approvedTakeId)),frames=r.frames.filter(f=>f.segmentId===r.segmentId);
  if(!take||take.status!=='done'||!take.assetId||!frames.length||frames.some(f=>f.takeId!==take.id||f.assetId!==take.assetId))continue;
  const cross=r.frames.some(f=>f.segmentId!==r.segmentId),key=`${r.segmentId}:${take.id}:${cross}`;if(seen.has(key))continue;seen.add(key);
  const findings=r.response!.findings??[],label=findings.some(f=>f.severity==='blocker')?'存在阻断问题':findings.length?'有待修正意见':'未检出问题（限采样）';
  lines.push(`视觉审片 ${r.id} · ${cross?'跨镜':'单镜'} · 片段 ${r.segmentId} · Take ${take.id}（${segment!.approvedTakeId===take.id?'已采用':'未采用'}）· ${label}`,`  原模型采样意见：${short(r.response!.reply)}`);
  for(const f of [...findings].sort((a,b)=>Number(b.severity==='blocker')-Number(a.severity==='blocker')).slice(0,2))lines.push(`  ${f.severity} [${(f.frameIds??[]).join('/')}]: ${short(f.evidence,160)}`);
  if(++count===3)break;
 }
 if(lines.length)lines.push('审片边界：离散帧；未验音轨与完整动态。旧FAIL/UNVERIFIED及未采用状态保持。');else lines.push(stale?'视觉审片：已有意见的来源已变化，旧正文不进入当前上下文。':'视觉审片：尚无已核对当前来源的有效报告。');return lines;
}
