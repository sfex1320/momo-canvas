import type {AgentManualVideoCompletionProof,AgentAssetReplacementMedia,AgentQualityCheck,AgentRuntimeRun,AgentRuntimeTask,AppNode} from '../types';
import {agentFingerprint} from './fingerprint';
import {agentVideoTechnicalChecks} from './mediaQuality';
const stable=(v:unknown):string=>JSON.stringify(v,(_,x)=>x&&typeof x==='object'&&!Array.isArray(x)?Object.fromEntries(Object.entries(x).filter(([,v])=>v!==undefined).sort(([a],[b])=>a.localeCompare(b))):x);
function fail(s:string):never{throw Error(s)}
/** Comfy 首版仅明确的顶层单视频；图片、正文、多视频及分组仍由各自入口核对。 */
export function isAgentManualSingleVideoNode(task:AgentRuntimeTask,node:AppNode):boolean{
 const d=node.data as Record<string,unknown>;
 if(node.type!==task.kind||node.id!==task.nodeId)return false;
 if(task.kind==='videoGen')return typeof d.resultUrl==='string'&&!!d.resultUrl&&(!Array.isArray(d.videoResults)||d.videoResults.length===0);
 if(task.kind!=='comfy'||node.parentId||d.resultUrl||!Array.isArray(d.videoResults)||d.videoResults.length!==1||typeof d.videoResults[0]!=='string'||!d.videoResults[0].trim())return false;
 return ['results','resultUrls'].every(k=>d[k]===undefined||Array.isArray(d[k])&&d[k].length===0)&&['textOut','text','result'].every(k=>d[k]===undefined||d[k]==='');
}
/** 独立单图首次来源；显式编辑/参考图与混合输出不借此入口省略输入证明。 */
export function isAgentManualSingleImageNode(task:AgentRuntimeTask,node:AppNode):boolean{
 const d=node.data as Record<string,unknown>;
 return ['imageGen','comfy'].includes(task.kind)&&node.type===task.kind&&node.id===task.nodeId&&Array.isArray(d.results)&&d.results.length===1&&typeof d.results[0]==='string'&&!!d.results[0].trim()&&Number(d.picked??0)===0&&!d.resultUrl&&d.imageOperation!=='edit'&&(!Array.isArray(d.referenceImages)||d.referenceImages.length===0)&&['videoResults','resultUrls'].every(k=>d[k]===undefined||Array.isArray(d[k])&&d[k].length===0)&&['textOut','text','result'].every(k=>d[k]===undefined||d[k]==='');
}
/** 初次采用的是节点中已有的独立单图/视频，不能伪装旧任务生成或已采用输出。 */
export function isAgentInitialManualMediaCandidate(run:AgentRuntimeRun,task:AgentRuntimeTask,node:AppNode,edges?:readonly {source:string;target:string}[]):boolean{
 const d=node.data as Record<string,unknown>;
 const single=isAgentManualSingleImageNode(task,node)||isAgentManualSingleVideoNode(task,node)&&(!Array.isArray(d.results)||d.results.length===0)&&!d.textOut;
 if(!single||task.status!=='pending'||task.outputAssetIds.length||task.attempts.length||task.inputs.length||task.dependsOn.length||task.groupInputs||node.parentId||d.ignored||d.status!=='done'||task.textContract||task.contentReviewPending||run.designBinding||run.directorBinding||task.quality.some(q=>!q.passed&&q.severity!=='warning')||Number(d.count??1)>1||edges?.some(e=>e.source===node.id||e.target===node.id)||run.tasks.some(t=>t.id!==task.id&&(t.nodeId===node.id||t.dependsOn.includes(task.id)||t.inputs.includes(node.id))))return false;
 const seen=new Set<string>();for(let p=run.assetReplacement;p;p=p.previous){if(seen.has(p.id)||seen.size>=32||p.taskId===task.id&&p.phase==='committed')return false;seen.add(p.id);}return true;
}
export function isAgentInitialManualVideoCandidate(run:AgentRuntimeRun,task:AgentRuntimeTask,node:AppNode,edges?:readonly {source:string;target:string}[]):boolean{return isAgentManualSingleVideoNode(task,node)&&isAgentInitialManualMediaCandidate(run,task,node,edges);}
/** 只保存原节点技术参数；没有指定的项目不补造模型默认要求。 */
export function agentManualVideoRequest(data:Record<string,unknown>):AgentManualVideoCompletionProof['request']{
 const request:AgentManualVideoCompletionProof['request']={};for(const k of ['duration','aspect'] as const){const v=data[k];if(v===undefined)continue;if(k==='aspect'?(typeof v!=='string'||v.length>64):(!['string','number'].includes(typeof v)||String(v).length>64||typeof v==='number'&&!Number.isFinite(v)))fail('原视频技术参数格式无效');request[k]=v;}return request;
}
export function validateAgentManualVideoProof(video:AgentManualVideoCompletionProof,media:AgentAssetReplacementMedia):void{
 const p=video?.fullDecode,m=video?.metadata;const directorMedia=video?.directorMedia;if(!!video?.director!==!!directorMedia||directorMedia&&(directorMedia.corrupt||directorMedia.width!==m?.width||directorMedia.height!==m?.height||!Number.isFinite(directorMedia.durationSec)||Math.abs(directorMedia.durationSec!-m.durationSec)>0.05||!Number.isFinite(directorMedia.fps)||directorMedia.fps!<=0))fail('人工导演视频缺原probeAsset实际工程探测，或与完整解码元数据不符');if(!video||video.schemaVersion!==1||media.kind!=='video'||!video.request||stable(video.request)!==stable(agentManualVideoRequest(video.request))||Object.keys(video.request).some(k=>!['duration','aspect'].includes(k))||!m||!p||p.schemaVersion!==1||typeof p.requestId!=='string'||!p.requestId||p.requestId.length>128||!/^[a-f0-9]{64}$/u.test(p.sha256)||p.sha256!==media.sha256||!Number.isSafeInteger(p.byteLength)||p.byteLength<=0||p.byteLength>128*1024*1024||!Number.isSafeInteger(p.decodedFrames)||p.decodedFrames<=0||p.videoScope!=='all-moving'||p.audioChecked!==true||p.complete!==true||m.durationSec!==media.durationSec||agentVideoTechnicalChecks(m,video.request).some(c=>!c.passed))fail('人工视频缺本次真实SHA/字节/元数据/完整EOF与音轨技术证明，或不满足原工程参数');
}
export function agentManualVideoChecks(run:AgentRuntimeRun,task:AgentRuntimeTask,node:AppNode,media:AgentAssetReplacementMedia,video:AgentManualVideoCompletionProof|undefined):AgentQualityCheck[]{
 const d=node.data as Record<string,unknown>;if(!video||!isAgentManualSingleVideoNode(task,node)||media.kind!=='video'||task.outputAssetIds.length!==1&&!isAgentInitialManualVideoCandidate(run,task,node)||task.textContract||run.designBinding||task.kind==='comfy'&&!!run.directorBinding||!!run.directorBinding!==!!video.director||task.contentReviewPending||task.attempts.some(a=>['submitted','unknown'].includes(a.status)||(a.contentReviews??[]).some(v=>['submitted','unknown'].includes(v.status)))||task.quality.some(q=>!q.passed&&q.severity!=='warning')||d.status!=='done'||Array.isArray(d.results)&&d.results.length>0||d.textOut||Number(d.count??1)>1||stable(agentManualVideoRequest(d))!==stable(video.request))fail('人工视频仅无专属合同/硬失败的唯一videoGen或顶层Comfy单视频槽；混合/多槽不支持');
 validateAgentManualVideoProof(video,media);if(video.director)validateAgentManualVideoDirectorProof(video.director,run,task);return agentManualVideoRecordChecks(video,media);
}
export function agentManualVideoRecordChecks(video:AgentManualVideoCompletionProof,media:AgentAssetReplacementMedia):AgentQualityCheck[]{
 validateAgentManualVideoProof(video,media);const p=video.fullDecode;return[{rule:'manual-media-local',passed:true,evidence:`真实本地视频SHA ${media.sha256}；${p.byteLength} 字节；实际 ${video.metadata.width}×${video.metadata.height}，${video.metadata.durationSec.toFixed(2)} 秒`},...agentVideoTechnicalChecks(video.metadata,video.request),{rule:'video-full-decode',passed:true,evidence:`全部实际视频轨（不含封面）完整解码 ${p.decodedFrames} 帧并核音轨；SHA-256 ${p.sha256}；仅工程解码，不证明内容质量`},{rule:'manual-visual-unverified',passed:false,severity:'warning',evidence:'用户明确采用当前输入版本的人工视频；未调用模型；视觉、人物身份、动作及音轨内容语义未验收，不代表T20或内容质量通过'}];
}
/** requestId属于本次fresh检查，不与持久旧requestId比较；文件/元数据/技术参数身份仍精确相等。 */
export function assertAgentManualVideoCurrent(expected:AgentManualVideoCompletionProof,actual:AgentManualVideoCompletionProof,media:AgentAssetReplacementMedia):void{
 validateAgentManualVideoProof(expected,media);validateAgentManualVideoProof(actual,media);const identity=(v:AgentManualVideoCompletionProof)=>({...v,fullDecode:{...v.fullDecode,requestId:undefined}});if(stable(identity(expected))!==stable(identity(actual)))fail('人工视频真实文件/完整解码/元数据或原技术参数已变化');
}

/** 原导演授权精确选择唯一task/segment；完整项目与全部绑定快照保留。 */
export function validateAgentManualVideoDirectorProof(proof:import('../types').AgentManualVideoDirectorProof,run:AgentRuntimeRun,task:AgentRuntimeTask):void{
 const p=proof?.project,b=proof?.binding,segments=p?.scenes?.flatMap(s=>s.segments),links=b?.shots?.filter(s=>s.taskId===task.id),link=links?.[0],matches=segments?.filter(s=>s.id===link?.segmentId),segment=matches?.[0];
 if(!proof||proof.schemaVersion!==1||proof.runId!==run.id||proof.taskId!==task.id||proof.nodeId!==task.nodeId||!run.directorBinding||!b||!b.shots.length||links?.length!==1||!link||matches?.length!==1||!segment||new Set(b.shots.map(s=>s.taskId)).size!==b.shots.length||new Set(b.shots.map(s=>s.segmentId)).size!==b.shots.length||new Set(segments.map(s=>s.id)).size!==segments.length||b.shots.some(s=>!run.tasks.some(t=>t.id===s.taskId)||!segments.some(g=>g.id===s.segmentId&&g.agentSource?.runId===run.id&&g.agentSource.taskId===s.taskId))||p.id!==b.projectId||p.boardId!==run.boardId||p.nodeId!==b.nodeId||segment.agentSource?.runId!==run.id||segment.agentSource.taskId!==task.id||!link.approvedTakeId||segment.approvedTakeId!==link.approvedTakeId||link.lastTakeId!==link.approvedTakeId||!segment.takes?.some(t=>t.id===link.approvedTakeId&&t.kind==='video'&&t.target==='clip'&&t.status==='done'&&t.assetId&&t.agentSource?.runId===run.id&&t.agentSource.taskId===task.id&&t.agentSource.assetId===t.assetId)||proof.projectSignature!==agentFingerprint({...p,updatedAt:undefined})||proof.shotSignature!==link.inputSignature||JSON.stringify(proof).length>1024*1024)fail('人工导演视频须唯一原任务镜头且完整原稿、全部绑定与旧采用证明有效');
 const live=run.directorBinding;if(task.status==='pending'&&stable(live)!==stable(b))fail('人工导演视频原绑定或旧采用已变化');const identity=(v:typeof b)=>({projectId:v.projectId,nodeId:v.nodeId,shots:v.shots.map(s=>({taskId:s.taskId,segmentId:s.segmentId}))});if(stable(identity(live))!==stable(identity(b)))fail('人工导演视频绑定身份已变化');
}
