import {shotBibleDependency,prepareShotBiblePins,shotBibleCanonical,markShotBibleSave,shotBibleSaveUnconfirmed,type ShotBibleSources} from './shotBiblePins';
import { directorProjectSignature } from "../directorDeliveryInputs";
import { assertAgentInputRebindReady } from "./inputRebind";
/** Agent只生产原节点；本适配器把原图库视频关联到原导演项目，不另建生成队列。 */
import type { AgentRuntimeRun, AgentRuntimeTask, DirectorProject, DirectorSegment, DirectorTake, DirectorBibleChoice } from "../types";
import { useBoard, defaultData, flushBoards } from "../stores/boardStore";
import { useAssets } from "../stores/assetStore";
import { useComfy } from "../stores/comfyStore";
import { useDirector, flushDirectorProjects } from "../stores/directorStore";
import { approveTake, deriveTimeline } from "../directorEngine";
import { probeAsset } from "../directorQuality";
import { collectUpstream, collectUpstreamParts } from "../runner";
import { assetUrl,assetToDataUrl } from "../services/assetFiles";
import { changeAgentRun, getAgentRun, loadAgentRuns, useAgentRuns } from "./store";
import { agentFingerprint, safeAgentText } from "./models";
import { agentTaskSignature, agentTaskOutputFingerprint, collectAgentInputAssetIds } from "./bridge";
import {validateAgentManualVideoDirectorProof} from './manualVideoCompletion';
import {agentDirectorMediaSource} from './directorMediaSource';
import {agentDirectorSyncIndices} from './executionScope';
import { compileAgentBibleSources, mergeAgentBibleSources, prepareAgentBibleAdoption, verifyAgentBibleVersion, type AgentBibleSelection } from "./bibleVersions";
import { useRunTasks } from "../runControl";
import { hasCanvasNodeFlight } from "../canvasTask/runnerPolicy";
import { useJobCenter } from "../studio/jobCenter";
import { agentRequiredTextReferences, agentEnvironmentSoundChecks } from "./content";
import { hasPendingAgentSeedUpdate } from "./seedUpdate";
import { hasPendingAgentImageSizeUpdate } from "./imageSizeUpdate";
import { hasPendingAgentGroupInput } from "./groupInputs";
import { hasPendingAgentOutputConsumer } from "./outputConsumerReceipts";
import { agentComfyPromptState } from "./rework";
import {analyzeCaps,extractAndPruneVariant,resolveComfyVariantId} from '../services/comfy';
import { prepareAgentStoryboardAdoption, agentStoryboardAdoptionRecord, type AgentStoryboardAdoptionPreview } from "./storyboardAdoption";

const operations = new Set<string>();
export const agentDirectorOperationActive = (id: string) => operations.has(id);
async function publicInputGuard(id: string, signal = new AbortController().signal) {
  signal.throwIfAborted();
  const { assertAgentBoardInputReady, verifyAgentTaskInputBinding } = await import("./runtime");
  signal.throwIfAborted();
  assertAgentBoardInputReady(getAgentRun(id).boardId, id);
  await verifyAgentTaskInputBinding(id, signal);
  signal.throwIfAborted();
  assertAgentBoardInputReady(getAgentRun(id).boardId, id);
}
const segmentOf = (p: DirectorProject, id: string) => p.scenes.flatMap(s => s.segments).find(s => s.id === id);
function currentRun(id: string) {
  const r = getAgentRun(id), b = useBoard.getState();
  if (!r.applied || r.status === "running" || r.status === "planning" || r.status === "canceled") throw Error("请先等待本轮停止，再建立或同步导演台");
  if (b.activeId !== r.boardId || !b.boards[r.boardId]) throw Error("请回到原任务画布操作导演台");
  return r;
}
export function agentVideoTasks(run: AgentRuntimeRun) {
  return run.tasks.filter(t => {
    if (t.kind === "videoGen") return true;
    if (t.kind !== "comfy") return false;
    if (t.outputAssetIds.some(id => useAssets.getState().items.some(a => a.id === id && a.kind === "video" && !a.deletedAt))) return true;
    const tpl = useComfy.getState().templates.find(x => x.id === t.data.templateId);
    const variant = tpl?.variants?.find(v => v.id === (t.data.variantId ?? "default"));
    const ids = variant?.outputNodeIds?.length ? variant.outputNodeIds : [tpl?.outputNodeId];
    return ids.some(id => id && /^(SaveVideo|VHS_VideoCombine|VideoCombine)$/.test(tpl?.workflow[id]?.class_type ?? ""));
  });
}
function promptFor(task: AgentRuntimeTask) {
  const node = useBoard.getState().nodes.find(n => n.id === task.nodeId);
  if (!node || node.type !== task.kind) throw Error("原视频节点已删除或类型改变");
  const upstream = collectUpstream(node.id);
  if (task.kind === "comfy") {
    const tpl = useComfy.getState().templates.find(t => t.id === node.data.templateId);
    if (!tpl) throw Error("原ComfyUI模板不存在");
    // 升频/放大等纯媒体工作流没有语言提示词入口，镜头意图沿用原上游或任务目标；多入口仍须明确。
    const wf=extractAndPruneVariant(tpl,resolveComfyVariantId(tpl,node.data.variantId as string|undefined)).wf;
    if(!analyzeCaps(wf).textEntries.some(p=>!p.negative))return safeAgentText(upstream.texts.join('\n')||task.goal);
    const parts = collectUpstreamParts(node.id).filter(x => x.kind === "text").map(x => ({ nodeId: x.nodeId, from: x.from, text: x.value }));
    return safeAgentText(agentComfyPromptState(node.data as Record<string, unknown>, tpl, { texts: upstream.texts, parts }).prompt);
  }
  return safeAgentText(String(node.data.prompt || upstream.texts.join("\n") || task.goal));
}
function shotSignature(project: DirectorProject, segment: DirectorSegment) {
  const pinned=shotBibleDependency(project,segment); if(pinned)return agentFingerprint(pinned);
  return agentFingerprint({ segment: { ...segment, takes: undefined, approvedTakeId: undefined, agentSource: undefined },
    characters: project.characters.map(({ agentBible: _bible, ...c }) => c), definitions: project.assetDefinitions?.map(({ agentBible: _bible, ...d }) => d), slots: project.globalSlots,
    rules: project.ruleSet, recipes: project.recipes, aspect: project.aspect, defaults: project.videoSpecDefaults });
}
/** 只读影响预览复用原镜头稿签名，不改变项目或采用。 */
export const agentDirectorShotSignature = (project: DirectorProject, segment: DirectorSegment) => shotSignature(project, segment);
function projectFor(run: AgentRuntimeRun) {
  const binding = run.directorBinding, project = binding && useDirector.getState().getById(binding.projectId);
  if (!binding || !project || project.boardId !== run.boardId || project.nodeId !== binding.nodeId) throw Error("原导演项目已删除、归档或归属变化，请保留原视频并人工核对");
  const node = useBoard.getState().nodes.find(n => n.id === binding.nodeId);
  if (!node || node.type !== "director" || node.data.projectId !== project.id) throw Error("原导演台节点归属已变化");
  return project;
}
const manualDirectorFingerprint=(p:DirectorProject)=>agentFingerprint({...p,updatedAt:undefined});
/** 仅原prepareAffected允许的确定pending/交付失效投影；旧片和旧交付均完整保留。 */
function manualDirectorPendingProject(proof:import('../types').AgentManualVideoDirectorProof):DirectorProject{
 const p=structuredClone(proof.project),segment=segmentOf(p,proof.binding.shots.find(s=>s.taskId===proof.taskId)!.segmentId)!;segment.agentSource={...segment.agentSource!,pending:true};
 const current=p.deliveries?.find(d=>d.status==='current'&&d.assetId===p.exportAssetId);if(current&&current.projectSignature!==directorProjectSignature(p)){p.exportAssetId=undefined;p.deliveries=p.deliveries?.map(d=>d.id===current.id?{...d,status:'stale'}:d)}return p;
}
/** 复验原sync追加的唯一人工Take/工程报告；全量旧字段只能按原approveTake/deriveTimeline改变。 */
function manualDirectorSyncedProject(run:AgentRuntimeRun,proof:import('../types').AgentManualVideoDirectorProof,current:DirectorProject,record:NonNullable<AgentRuntimeRun['assetReplacement']>,base?:DirectorProject):DirectorProject{
 const expected=base?structuredClone(base):manualDirectorPendingProject(proof),link=proof.binding.shots.find(s=>s.taskId===proof.taskId)!,segment=segmentOf(expected,link.segmentId)!,live=segmentOf(current,link.segmentId),id=run.id+'_take_'+proof.taskId+'_'+record.newAsset.id+'_manual_'+record.id;
 const take=live?.takes?.find(t=>t.id===id),reports=current.qualityReports?.filter(r=>r.takeId===id),metadata=record.manualCompletion!.video!.directorMedia!;
 const source={runId:run.id,taskId:proof.taskId,assetId:record.newAsset.id,inputSignature:record.producerSignature,kind:'manual-replacement' as const,replacementId:record.id,sha256:record.newAsset.sha256};
 const expectedTake:DirectorTake={id,segmentId:link.segmentId,kind:'video',target:'clip',status:'done',assetId:record.newAsset.id,promptSnapshot:proof.promptSnapshot,paramSnapshot:{manualAssetAdoption:source,measuredMedia:metadata},createdAt:record.finishedAt??record.preparedAt,finishedAt:record.finishedAt,agentSource:source,note:'用户明确采用已有视频；未执行新生成；'+record.reason+'；工程探测通过，视觉质量需单独复核',approved:true};
 const report=reports?.[0];if(!take||agentFingerprint(take)!==agentFingerprint(expectedTake)||reports?.length!==1||!report||!Number.isFinite(report.probedAt)||report.probedAt<record.preparedAt||agentFingerprint(report)!==agentFingerprint({...metadata,takeId:id,segmentId:link.segmentId,assetId:record.newAsset.id,probedAt:report.probedAt,issues:[]}))throw Error('人工导演同步缺本次严格人工来源Take或真实工程探测报告');
 segment.takes=[...(segment.takes??[]).map(t=>({...t,approved:false})),expectedTake];segment.approvedTakeId=id;segment.agentSource={...segment.agentSource!,pending:false};
 expected.qualityReports=[...(expected.qualityReports??[]).filter(r=>r.takeId!==id),report];expected.timeline=deriveTimeline(expected);const flat=expected.scenes.flatMap(s=>s.segments),nextId=flat[flat.findIndex(s=>s.id===link.segmentId)+1]?.id;if(nextId&&expected.continuityCapsules?.some(c=>c.segmentId===nextId&&!c.stale))expected.continuityCapsules=expected.continuityCapsules.map(c=>c.segmentId===nextId?{...c,stale:true}:c);return expected;
}

/** 只承认其他已committed且已原sync发布的人工镜头确定投影；不修改任何旧proof或当前项目。 */
function manualDirectorProjectBase(run:AgentRuntimeRun,proof:import('../types').AgentManualVideoDirectorProof,current:DirectorProject){
 let project=manualDirectorPendingProject(proof),binding=structuredClone(proof.binding);const records:NonNullable<AgentRuntimeRun['assetReplacement']>[]=[],seen=new Set<string>();for(let r=run.assetReplacement;r;r=r.previous){if(seen.has(r.id)||seen.size>=32)throw Error('人工导演历史超过原上限或重复');seen.add(r.id);records.push(r);}
 for(const record of records.reverse()){
  const other=record.manualCompletion?.video?.director,t=run.tasks.find(t=>t.id===record.taskId),link=run.directorBinding?.shots.find(s=>s.taskId===record.taskId);
  if(record.taskId===proof.taskId||record.phase!=='committed'||record.operation!=='complete-manual'||!other||!t||t.status!=='succeeded'||t.outputAssetIds.length!==1||t.outputAssetIds[0]!==record.newAsset.id||!link)continue;
  validateAgentManualVideoDirectorProof(other,run,t);const id=run.id+'_take_'+t.id+'_'+record.newAsset.id+'_manual_'+record.id;
  if(link.approvedTakeId!==id||link.lastTakeId!==id||link.inputSignature!==other.shotSignature||segmentOf(current,link.segmentId)?.approvedTakeId!==id)continue;
  if(manualDirectorFingerprint(project)!==manualDirectorFingerprint(manualDirectorPendingProject(other)))continue;
  const asset=useAssets.getState().items.find(a=>a.id===record.newAsset.id),source=asset&&agentDirectorMediaSource(run,t,asset,current.id,agentTaskSignature(run,t),agentTaskOutputFingerprint(run,t));if(!source||source.kind!=='manual-replacement'||source.identity.replacementId!==record.id)throw Error('其他人工镜头的当前真实来源已变化');
  project=manualDirectorSyncedProject(run,other,current,record);const segment=segmentOf(project,link.segmentId)!;const expectedLink={...other.binding.shots.find(s=>s.taskId===t.id)!,approvedTakeId:id,lastTakeId:id,inputSignature:shotSignature(project,segment)};if(agentFingerprint(link)!==agentFingerprint(expectedLink))throw Error('其他人工镜头并非原同步完整绑定终态');binding={...binding,shots:binding.shots.map(s=>s.taskId===t.id?expectedLink:s)};
 }
 return{project,binding};
}

/** 授权只读：按唯一原task/segment选择，保留完整项目、全部绑定、旧采用与交付快照。 */
export function agentManualDirectorVideoProof(id:string,taskId:string):import('../types').AgentManualVideoDirectorProof{
 const run=currentRun(id),task=run.tasks.find(t=>t.id===taskId),project=projectFor(run),binding=run.directorBinding!,node=task&&useBoard.getState().nodes.find(n=>n.id===task.nodeId),data=node?.data as Record<string,unknown>|undefined;
 if(!node||node.type!=='videoGen'||!data||data.status!=='done'||!data.resultUrl||Array.isArray(data.results)&&data.results.length>0||Array.isArray(data.videoResults)&&data.videoResults.length>0||data.textOut||Number(data.count??1)>1)throw Error('人工导演视频仅原done唯一videoGen视频槽，不支持混合输出');
 if(!task||task.kind!=='videoGen'||task.textContract||run.designBinding||task.contentReviewPending||task.quality.some(q=>!q.passed&&q.severity!=='warning')||task.outputAssetIds.length!==1||task.attempts.some(a=>['submitted','unknown'].includes(a.status)||(a.contentReviews??[]).some(v=>['submitted','unknown'].includes(v.status))))throw Error('人工导演视频仍有硬合同/审核或未知任务，不能授权');
 let record=run.assetReplacement,depth=0;while(record&&record.taskId!==taskId){if(++depth>=32)throw Error('人工导演历史超过原上限');record=record.previous;}
 const saved=record?.operation==='complete-manual'&&record.manualCompletion?.video?.director&&(['prepared','output_applied','board_saved','conflict'].includes(record.phase)||record.phase==='committed'&&task.status==='succeeded'&&task.outputAssetIds[0]===record.newAsset.id)?record.manualCompletion.video.director:undefined;
 if(saved&&record){
  validateAgentManualVideoDirectorProof(saved,run,task);if(shotSignature(saved.project,segmentOf(saved.project,saved.binding.shots.find(s=>s.taskId===taskId)!.segmentId)!)!==saved.shotSignature)throw Error('人工导演冻结镜头签名无效');
  const takeId=id+'_take_'+taskId+'_'+record.newAsset.id+'_manual_'+record.id,liveLink=binding.shots.find(s=>s.taskId===taskId)!,liveSegment=segmentOf(project,liveLink.segmentId),liveTake=liveSegment?.takes?.find(t=>t.id===takeId);
  // 原同步已完整写回绑定后，原稿/后续交付归原导演版本门管理；旧人工回执不能永久冻结项目。
  if(record.phase==='committed'&&task.status==='succeeded'&&liveLink.approvedTakeId===takeId&&liveLink.lastTakeId===takeId&&liveLink.inputSignature===saved.shotSignature&&liveSegment?.approvedTakeId===takeId&&liveTake){
   const asset=useAssets.getState().items.find(a=>a.id===record.newAsset.id);if(!asset||agentFingerprint(liveTake.agentSource)!==agentFingerprint(agentDirectorMediaSource(run,task,asset,project.id,agentTaskSignature(run,task),agentTaskOutputFingerprint(run,task)).identity))throw Error('人工导演当前Take来源已变化');return structuredClone(saved);
  }
  const sameBinding=agentFingerprint(binding)===agentFingerprint(saved.binding),before=manualDirectorFingerprint(project)===saved.projectSignature,pending=manualDirectorFingerprint(project)===manualDirectorFingerprint(manualDirectorPendingProject(saved));
  if(sameBinding&&(before||pending&&['board_saved','committed','conflict'].includes(record.phase)))return structuredClone(saved);
  if(record.phase!=='committed'||task.status!=='succeeded')throw Error('人工导演原稿、旧采用或交付在发布前变化');
  const base=manualDirectorProjectBase(run,saved,project),sameProjectedBinding=agentFingerprint(binding)===agentFingerprint(base.binding);if(sameProjectedBinding&&manualDirectorFingerprint(project)===manualDirectorFingerprint(base.project))return structuredClone(saved);
  const expected=manualDirectorSyncedProject(run,saved,project,record,base.project),segment=segmentOf(expected,saved.binding.shots.find(s=>s.taskId===taskId)!.segmentId)!,shots=base.binding.shots.map(link=>link.taskId===taskId?{...link,approvedTakeId:segment.approvedTakeId,lastTakeId:segment.approvedTakeId!,inputSignature:shotSignature(expected,segment)}:link),afterBinding={...base.binding,shots};
  if(manualDirectorFingerprint(project)!==manualDirectorFingerprint(expected)||agentFingerprint(binding)!==agentFingerprint(afterBinding)&&!(operations.has(id)&&sameProjectedBinding))throw Error('人工导演同步期间原稿、其他镜头、旧片或交付变化');return structuredClone(saved);
 }
 if(task.status!=='pending'||binding.shots.filter(s=>s.taskId===taskId).length!==1)throw Error('人工导演须明确选择唯一待更新任务镜头');
 const link=binding.shots.find(s=>s.taskId===taskId)!,segment=segmentOf(project,link.segmentId),take=segment?.takes?.find(t=>t.id===segment.approvedTakeId);
 if(!segment||!take||take.assetId!==task.outputAssetIds[0]||!take.approved||shotSignature(project,segment)!==link.inputSignature)throw Error('人工导演原稿或原采用已变化，须先在原导演入口核对');
 const proof={schemaVersion:1 as const,runId:id,taskId,nodeId:task.nodeId,binding:structuredClone(binding),project:structuredClone(project),projectSignature:manualDirectorFingerprint(project),shotSignature:shotSignature(project,segment),promptSnapshot:promptFor(task)};validateAgentManualVideoDirectorProof(proof,run,task);return proof;
}
/** 每个异步读取窗口冻结当前完整项目/绑定；终态合法后续交付不与历史项目快照永久比较。 */
export function agentManualDirectorVideoGuard(id:string,taskId:string):()=>void{
 agentManualDirectorVideoProof(id,taskId);const read=()=>{const r=currentRun(id);return agentFingerprint({project:manualDirectorFingerprint(projectFor(r)),binding:r.directorBinding})},frozen=read();return()=>{agentManualDirectorVideoProof(id,taskId);if(read()!==frozen)throw Error('人工导演视频异步窗口内原稿/采用/交付已变化')};
}
function referenceAssets(run: AgentRuntimeRun) {
  const nodes = useBoard.getState().nodes.filter(n => Object.prototype.hasOwnProperty.call(run.contextSignatures ?? {}, n.id));
  return useAssets.getState().items.filter(a => !a.deletedAt && nodes.some(n => n.id === a.nodeId || n.data.src === a.path || n.data.src === assetUrl(a.path))).map(a => a.id);
}


/** 只读实际末候选、原引用与输入ID；无合同旧记录仅保留UNVERIFIED。 */
function agentBibleCompilation(run: AgentRuntimeRun) {
  return compileAgentBibleSources(run, useBoard.getState().nodes, useAssets.getState().items, {
    fingerprint: agentFingerprint,
    describeTask: (r, t) => ({ signature: agentTaskSignature(r, t), inputAssetIds: collectAgentInputAssetIds(r, t), requiredAssetIds: agentRequiredTextReferences(r.contentPolicy!, t.textContract!) }),
  });
}
function bibleSourceGuard(run: AgentRuntimeRun) {
  const revision = run.revision, frozen = agentFingerprint(agentBibleCompilation(run));
  return () => { const live = currentRun(run.id); if (live.revision !== revision || agentFingerprint(agentBibleCompilation(live)) !== frozen) throw Error("保存期间版本、正文、原包、引用或输入来源已变化，旧Bible版本不得标完成"); };
}
/** 外层已持有operations；保存失败/取消只保留候选，复入仍严格flush不冒充已落盘。 */
async function syncBibleVersions(id: string) {
  const run = currentRun(id), project = projectFor(run), compilation = agentBibleCompilation(run), verifySource = bibleSourceGuard(run);
  const merged = mergeAgentBibleSources(project, compilation, agentFingerprint);
  const expected: DirectorProject = { ...project, ...merged.patch };
  const current = project.deliveries?.find(d => d.status === "current" && d.assetId === project.exportAssetId);
  if (current && current.projectSignature !== directorProjectSignature(expected)) {
    expected.exportAssetId = undefined; expected.deliveries = project.deliveries?.map(d => d.id === current.id ? { ...d, status: "stale" } : d);
  }
  const fingerprint = (p: DirectorProject) => agentFingerprint({ ...p, updatedAt: undefined });
  const expectedFingerprint = fingerprint(expected);
  const verify = () => { verifySource(); if (fingerprint(projectFor(currentRun(id))) !== expectedFingerprint) throw Error("Bible版本保存期间原导演项目变化，保留原稿并重新核对"); };
  verifySource(); if (merged.changed) useDirector.getState().updateProject(project.id, merged.patch);
  verify(); await flushDirectorProjects(); verify();
  return { changed: merged.changed, unverified: compilation.unverified, verifySource };
}
/** 明确同步正文版本，不运行模型、不改变现有角色正文/场景正文/镜头采用。 */
export async function syncAgentDirectorBibleVersions(id: string) {
  if (operations.has(id)) throw Error("导演绑定正在更新"); operations.add(id);
  try { await publicInputGuard(id); const result = await syncBibleVersions(id); return { changed: result.changed, unverified: result.unverified }; }
  finally { operations.delete(id); }
}

const bibleAdoptionIssues = new Map<string, string>();
function shotPinRead(projectId:string,segmentId:string) {
  const b=useBoard.getState(),d=useDirector.getState(),project=d.getById(projectId),segment=project&&segmentOf(project,segmentId);
  if(!project||!segment||!d.loaded||!b.loaded||!useAssets.getState().loaded||!useAgentRuns.getState().loaded||b.activeId!==project.boardId||!b.boards[project.boardId]||!b.nodes.some(n=>n.id===project.nodeId&&n.type==='director'&&n.data.projectId===project.id))throw Error('本镜原项目/画布/节点尚未加载、已归档或切换');
  if((segment.takes??[]).some(t=>['queued','running','unknown'].includes(t.status))||b.nodes.some(n=>n.data.status==='running'||hasCanvasNodeFlight(project.boardId,n.id)||useRunTasks.getState().tasks[n.id]))throw Error('目标Take或原画布有在途/未知任务，先核对');
  const sources:ShotBibleSources={runs:useAgentRuns.getState().runs,nodes:b.nodes,assets:useAssets.getState().items,fingerprint:agentFingerprint};
  return {project,segment,sources};
}
const shotPinFull=(p:DirectorProject)=>shotBibleCanonical({...p,updatedAt:undefined});
async function shotPinReferencePayloads(slots:ReturnType<typeof prepareShotBiblePins>['effective']['slots'],verify:()=>void){
  const result:Array<{assetId:string;sha256:string;encoding:'data-url-utf8'}>=[];let total=0;
  for(const id of slots.flatMap(s=>s.assetIds)){
    verify();const assets=useAssets.getState().items.filter(a=>a.id===id&&!a.deletedAt&&a.kind==='image');if(assets.length!==1)throw Error('本镜参考 UNVERIFIED：图片资产缺失或不唯一');
    const bytes=await assetToDataUrl(assets[0].path,assets[0].mime);verify();
    if(!/^data:image\/[a-z0-9.+-]+;base64,[a-z0-9+/=\r\n]+$/i.test(bytes)||bytes.length>67108864||(total+=bytes.length)>134217728)throw Error('本镜参考 UNVERIFIED：未取得有界实际图片副本，不以远端URL或元数据冒充字节');
    const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(bytes));verify();result.push({assetId:id,sha256:Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,'0')).join(''),encoding:'data-url-utf8'});
  }return result;
}
export function shotBiblePinAdoptionIssue(projectId:string){return bibleAdoptionIssues.get('shot:'+projectId);}
/** 只读影响预览。完整原project/run与所有其它项目在异步guard前后做CAS。 */
export async function previewDirectorShotBiblePins(projectId:string,segmentId:string,shotId:string,choices:DirectorBibleChoice[],signal?:AbortSignal){
  choices=structuredClone(choices);signal?.throwIfAborted();
  const read=()=>{signal?.throwIfAborted();const state=shotPinRead(projectId,segmentId);return {...state,plan:prepareShotBiblePins(state.project,state.segment,shotId,choices,state.sources)};};
  const initial=read(),baseline=shotPinFull(initial.project),runs=shotBibleCanonical(initial.sources.runs),others=shotBibleCanonical({projects:useDirector.getState().projects.filter(p=>p.id!==projectId),archived:useDirector.getState().archived});
  const verify=()=>{const now=read();if(shotPinFull(now.project)!==baseline||shotBibleCanonical(now.sources.runs)!==runs||shotBibleCanonical({projects:useDirector.getState().projects.filter(p=>p.id!==projectId),archived:useDirector.getState().archived})!==others||shotBibleCanonical(now.plan)!==shotBibleCanonical(initial.plan))throw Error('预览期间原项目、来源、审核或账本变化，重新查看影响');};
  for(const id of new Set(initial.plan.pins.receipts.map(r=>r.version.source.runId))){await publicInputGuard(id,signal);verify();}
  const referencePayloads=await shotPinReferencePayloads(initial.plan.effective.slots,verify);verify();
  const pins={...initial.plan.pins,referencePayloads},planned={...initial.segment,shots:initial.segment.shots.map(sh=>({...sh,biblePins:pins}))};
  return structuredClone({projectId,segmentId,shotId,choices,baseline,runs,others,pins,dependencyFingerprint:shotBibleDependency(initial.project,planned)!,text:initial.plan.effective.text,slots:initial.plan.effective.slots,oldTakeIds:initial.segment.takes?.map(t=>t.id)??[],modelCalls:0});
}
/** 一次明确采用，仅改目标pin/约束待审；flush失败保留待核对，不回滚或自动重试。 */
export async function adoptDirectorShotBiblePins(preview:Awaited<ReturnType<typeof previewDirectorShotBiblePins>>,signal?:AbortSignal){
  preview=structuredClone(preview);const key='shot:'+preview.projectId;
  if(operations.has(key))throw Error('本镜资料绑定正在保存');operations.add(key);let published=false;const ownedRuns:string[]=[];
  try{
    const check=(expected=preview.baseline)=>{signal?.throwIfAborted();const now=shotPinRead(preview.projectId,preview.segmentId),plan=prepareShotBiblePins(now.project,now.segment,preview.shotId,preview.choices,now.sources),pins={...plan.pins,referencePayloads:preview.pins.referencePayloads},planned={...now.segment,shots:now.segment.shots.map(sh=>({...sh,biblePins:pins}))};if(shotPinFull(now.project)!==expected||shotBibleCanonical(now.sources.runs)!==preview.runs||shotBibleCanonical({projects:useDirector.getState().projects.filter(p=>p.id!==preview.projectId),archived:useDirector.getState().archived})!==preview.others||shotBibleCanonical(pins)!==shotBibleCanonical(preview.pins)||shotBibleDependency(now.project,planned)!==preview.dependencyFingerprint)throw Error('本镜采用来源/原目标/账本CAS变化，未覆盖新稿');return now;};
    let now=check();
    for(const id of new Set(preview.pins.receipts.map(r=>r.version.source.runId))){if(operations.has(id))throw Error('原run有其它导演操作');operations.add(id);ownedRuns.push(id);}
    for(const id of ownedRuns){await publicInputGuard(id,signal);now=check();}
    const payloads=await shotPinReferencePayloads(prepareShotBiblePins(now.project,now.segment,preview.shotId,preview.choices,now.sources).effective.slots,()=>{now=check();});now=check();
    if(shotBibleCanonical(payloads)!==shotBibleCanonical(preview.pins.referencePayloads))throw Error('预览→采用参考副本字节已变化，必须重新明确查看');
    const changed=shotBibleCanonical(now.segment.shots[0].biblePins)!==shotBibleCanonical(preview.pins);
    const patch:Partial<DirectorProject>=changed?{scenes:now.project.scenes.map(sc=>({...sc,segments:sc.segments.map(s=>s.id===preview.segmentId?{...s,shots:s.shots.map(sh=>sh.id===preview.shotId?{...sh,biblePins:structuredClone(preview.pins)}:sh),bibleConstraint:{state:'pending',inputFingerprint:preview.dependencyFingerprint,at:Date.now()}}:s)}))}:{};
    const current=now.project.deliveries?.find(d=>d.status==='current'&&d.assetId===now.project.exportAssetId);
    if(changed&&current){patch.exportAssetId=undefined;patch.deliveries=now.project.deliveries!.map(d=>d.id===current.id?{...d,status:'stale'}:d);}
    const expected=shotPinFull({...now.project,...patch});
    markShotBibleSave(preview.projectId,true);if(changed)useDirector.getState().updateProject(preview.projectId,patch);published=true;
    check(expected);await flushDirectorProjects();check(expected);
    for(const id of new Set(preview.pins.receipts.map(r=>r.version.source.runId))){await publicInputGuard(id,signal);check(expected);}
    const savedPayloads=await shotPinReferencePayloads(preview.slots,()=>{check(expected);});check(expected);if(shotBibleCanonical(savedPayloads)!==shotBibleCanonical(preview.pins.referencePayloads))throw Error('保存期间参考实际字节变化，pin保存待核对');
    markShotBibleSave(preview.projectId,false);bibleAdoptionIssues.delete(key);return {projectId:preview.projectId,segmentId:preview.segmentId,shotId:preview.shotId,changed,models:0};
  }catch(error){if(published)bibleAdoptionIssues.set(key,'本镜保存未确认；pin、原稿和旧媒体保留，请核对后重新明确采用并保存');throw error;}finally{operations.delete(key);for(const id of ownedRuns)operations.delete(id);}
}
const storyboardAdoptionIssues = new Map<string, string>();
export const agentStoryboardAdoptionIssue = (projectId: string) => storyboardAdoptionIssues.get(projectId);
function storyboardPreviewNow(id: string, taskId: string, signal?: AbortSignal): AgentStoryboardAdoptionPreview {
  signal?.throwIfAborted();
  const run = currentRun(id), project = projectFor(run);
  assertBibleAdoptionIdle(run, project); assertAgentInputRebindReady(run);
  return prepareAgentStoryboardAdoption(run, taskId, useBoard.getState().nodes, useAssets.getState().items, project, {
    fingerprint: agentFingerprint,
    describeTask: (r, t) => ({ signature: agentTaskSignature(r, t), inputAssetIds: collectAgentInputAssetIds(r, t), requiredAssetIds: agentRequiredTextReferences(r.contentPolicy!, t.textContract!) }),
  });
}
/** 只读预览，固定末审核真实receipt与当前输入/账本/项目，不增加任何生成调用。 */
export async function previewAgentStoryboardAdoption(id: string, taskId: string, signal?: AbortSignal) {
  const preview = storyboardPreviewNow(id, taskId, signal);
  const verify = () => { if (storyboardPreviewNow(id, taskId, signal).fingerprint !== preview.fingerprint) throw Error("预览期间来源、审核、账本或导演项目已变化，请重新查看"); };
  const { assertAgentBoardInputReady } = await import("./runtime"); signal?.throwIfAborted();
  verify();
  assertAgentBoardInputReady(currentRun(id).boardId);
  await publicInputGuard(id, signal); verify();
  return structuredClone(preview);
}
/** UI变化订阅只撤回旧预览；apply仍在每个异步边界独立复验。 */
export function agentStoryboardAdoptionCurrent(preview: AgentStoryboardAdoptionPreview) {
  try { return storyboardPreviewNow(preview.source.runId, preview.taskId).fingerprint === preview.fingerprint; } catch { return false; }
}
/** 明确采用原空项目：一次整树写入，严格flush；失败保留待核对，不回滚覆盖迟到人工稿。 */
export async function adoptAgentStoryboardAdoption(id: string, preview: AgentStoryboardAdoptionPreview, signal?: AbortSignal) {
  preview = structuredClone(preview); signal?.throwIfAborted();
  const check = () => {
    signal?.throwIfAborted();
    const live = storyboardPreviewNow(id, preview.taskId, signal);
    if (preview.source.runId !== id || live.fingerprint !== preview.fingerprint || JSON.stringify(live) !== JSON.stringify(preview)) throw Error("分镜来源、末审核、预算账本或导演稿已变化，请重新预览后采用");
    return projectFor(currentRun(id));
  };
  check();
  const { assertAgentBoardInputReady } = await import("./runtime"); signal?.throwIfAborted();
  check();
  if (operations.has(id)) throw Error("导演绑定正在更新，请等待结束");
  assertAgentBoardInputReady(currentRun(id).boardId);
  operations.add(id);
  let published = false;
  const projectId = preview.projectId;
  try {
    let project = check();
    await publicInputGuard(id, signal); project = check();
    const changed = !project.agentStoryboard;
    const full = (p: DirectorProject) => agentFingerprint({ ...p, updatedAt: undefined, uiState: undefined, studioUi: undefined });
    const verify = (expected: string) => { const live = check(); if (full(live) !== expected) throw Error("采用保存期间导演项目或来源变化，当前状态待核对"); };
    if (changed) {
      const patch = { scenes: preview.scenes, targetDurationSec: preview.compilation.totalDurationSec, agentStoryboard: agentStoryboardAdoptionRecord(preview, "pending") };
      const expected = full({ ...project, ...patch });
      useDirector.getState().updateProject(projectId, patch); published = true;
      verify(expected); await flushDirectorProjects(); verify(expected);
      await publicInputGuard(id, signal); verify(expected);
      project = projectFor(currentRun(id));
    }
    // pending重启恢复与相同已采用稿复入均严格保存；不加镜头/版本，不改run预算或伪视频绑定。
    const record = agentStoryboardAdoptionRecord(preview, "adopted"), expected = full({ ...project, agentStoryboard: record });
    if (project.agentStoryboard?.phase !== "adopted") useDirector.getState().updateProject(projectId, { agentStoryboard: record });
    published = true;
    verify(expected); await flushDirectorProjects(); verify(expected);
    await publicInputGuard(id, signal); verify(expected);
    storyboardAdoptionIssues.delete(projectId);
    return { changed, projectId, segmentIds: preview.scenes.flatMap(s => s.segments.map(g => g.id)) };
  } catch (error) {
    if (published) storyboardAdoptionIssues.set(projectId, "分镜采用保存未确认；当前片段和历史均已保留，请核对后重新明确采用并保存");
    throw error;
  } finally { operations.delete(id); }
}
/** 失败只标待核对，不声称未落盘，也不以回滚覆盖迟到人工改动。再次明确采用并严格保存后解除。 */
export const agentBibleAdoptionIssue = (projectId: string) => bibleAdoptionIssues.get(projectId);
function assertBibleAdoptionIdle(run: Pick<AgentRuntimeRun, "boardId">, project: DirectorProject) {
  const b = useBoard.getState();
  if (!b.loaded || !useAssets.getState().loaded || !useAgentRuns.getState().loaded) throw Error("请等待原画布、图库和任务载入");
  for (const r of useAgentRuns.getState().runs.filter(r => r.boardId === run.boardId)) {
    if (["running", "planning"].includes(r.status) || r.tasks.some(t => { const last = t.attempts[t.attempts.length - 1], reviews = last?.contentReviews; return t.status === "running" || t.contentReviewPending || t.attempts.some(a => ["submitted", "unknown"].includes(a.status) || a.contentReviews?.some(v => v.status === "submitted")) || reviews?.[reviews.length - 1]?.status === "unknown"; })) throw Error("本画布有在途或未知结果待核对，请先停止并核对");
  }
  if (b.nodes.some(n => n.data.status === "running" || useRunTasks.getState().tasks[n.id] || hasCanvasNodeFlight(run.boardId, n.id)) || project.scenes.some(s => s.segments.some(g => g.takes?.some(t => t.status === "running" || t.status === "queued"))) || useJobCenter.getState().jobs.some(j => j.projectId === project.id && ["planned", "prechecking", "queued", "running", "reviewing"].includes(j.status))) throw Error("原画布或导演项目仍有在途/排队任务，请等待停止");
}
/** 原素材页明确采用：固定原run/project/entity/version，零生成，只保存实际描述/引用和待复核标记。 */
export async function adoptAgentDirectorBibleVersion(id: string, projectId: string, selection: AgentBibleSelection) {
  selection = Object.freeze({ kind: selection.kind, entityId: selection.entityId, versionId: selection.versionId });
  const { assertAgentBoardInputReady } = await import("./runtime");
  if (operations.has(id)) throw Error("导演绑定正在更新，请等待结束");
  // 取得自己的operation之前不传ownerId：不得借用同run早已在途的私有执行锁。
  assertAgentBoardInputReady(currentRun(id).boardId);
  operations.add(id);
  let published = false;
  try {
    const run = currentRun(id), project = projectFor(run);
    if (project.id !== projectId) throw Error("明确采用的原导演项目已变化");
    assertBibleAdoptionIdle(run, project);
    verifyAgentBibleVersion(run, useBoard.getState().nodes, useAssets.getState().items, project, selection, agentFingerprint);
    const fingerprint = (p: DirectorProject) => agentFingerprint({ ...p, updatedAt: undefined });
    const frozenRun = agentFingerprint(run), originalProject = fingerprint(project);
    const sourceCurrent = () => {
      const liveRun = currentRun(id), liveProject = projectFor(liveRun);
      assertBibleAdoptionIdle(liveRun, liveProject);
      if (liveProject.id !== projectId || agentFingerprint(liveRun) !== frozenRun) throw Error("采用期间原任务、版本或来源已变化");
      verifyAgentBibleVersion(liveRun, useBoard.getState().nodes, useAssets.getState().items, liveProject, selection, agentFingerprint);
      return liveProject;
    };
    await publicInputGuard(id);
    if (fingerprint(sourceCurrent()) !== originalProject) throw Error("采用期间原导演项目发生变化，未覆盖人工稿");
    const result = prepareAgentBibleAdoption(run, useBoard.getState().nodes, useAssets.getState().items, project, selection, agentFingerprint, Date.now());
    const expected = fingerprint({ ...project, ...result.patch });
    if (result.changed) useDirector.getState().updateProject(projectId, result.patch);
    published = true;
    const verify = () => { if (fingerprint(sourceCurrent()) !== expected) throw Error("采用保存期间原导演项目发生变化，当前状态待核对"); };
    verify(); await flushDirectorProjects(); verify();
    await publicInputGuard(id); verify();
    bibleAdoptionIssues.delete(projectId);
    return { changed: result.changed, affectedSegmentIds: result.affectedSegmentIds, versionId: selection.versionId };
  } catch (error) {
    if (published) bibleAdoptionIssues.set(projectId, "采用保存未确认；当前更改与历史均已保留，请核对后重新明确采用并保存");
    throw error;
  } finally { operations.delete(id); }
}

/** 稳定节点ID + createProject原幂等出口，写盘成功之后才在任务账本确认绑定。 */
export async function createAgentDirector(id: string): Promise<string> {
  if (operations.has(id)) throw Error("导演绑定正在更新");
  operations.add(id);
  try {
    await Promise.all([loadAgentRuns(), useDirector.getState().init()]);
    await publicInputGuard(id);
    const run = currentRun(id);
    const verifyBibleSource = bibleSourceGuard(run), bible = agentBibleCompilation(run);
    if (run.directorBinding) return projectFor(run).id;
    const videoTasks = agentVideoTasks(run);
    if (!videoTasks.length && !bible.sources.length) throw Error("没有已确认的明确正文或视频任务，暂不能建立导演资料");
    const nodeId = `${run.id}_director`, existing = useBoard.getState().nodes.find(n => n.id === nodeId);
    if (existing && existing.type !== "director") throw Error("固定导演节点ID被其他节点占用");
    const project = useDirector.getState().createProject(nodeId, run.boardId, safeAgentText(run.goal.slice(0, 30)));
    if (existing && existing.data.projectId !== project.id) throw Error("固定导演节点已有其他项目，请人工核对");
    if (!existing) {
      const b = useBoard.getState(), x = Math.max(0, ...b.nodes.filter(n => !n.parentId).map(n => n.position.x + 340)) + 140;
      b.insertFragment([{ id: nodeId, type: "director", position: { x, y: 100 }, data: { ...defaultData("director"), projectId: project.id } }], []);
    }
    if (!project.scenes.length) {
      const refs = referenceAssets(run), sceneId = `${run.id}_scene`;
      const library = mergeAgentBibleSources(project, bible, agentFingerprint);
      const scripts = library.patch.scripts ?? project.scripts ?? [], characters = library.patch.characters ?? project.characters, definitions = library.patch.assetDefinitions ?? project.assetDefinitions ?? [];
      useDirector.getState().updateProject(project.id, { aspect: "16:9", targetDurationSec: videoTasks.length ? videoTasks.reduce((n, t) => n + (Number(t.data.duration) || 5), 0) : project.targetDurationSec,
        script: project.script || bible.sources.filter(s => s.kind === "script").map(s => s.body).join("\n\n") || run.goal, scripts, characters, assetDefinitions: definitions, ...(library.patch.agentStyleBible ? { agentStyleBible: library.patch.agentStyleBible } : {}),
        scenes: videoTasks.length ? [{ id: sceneId, location: definitions[0]?.name ?? "Agent镜头计划", continuityRule: definitions.map(d => d.description).join("\n"), segments: videoTasks.map(t => ({
          id: `${run.id}_segment_${t.id}`, sceneId, durationSec: Number(t.data.duration) || 5, summary: t.goal, dialogue: [], shots: [],
          characterIds: characters.map(c => c.id), definitionIds: definitions.map(d => d.id),
          promptOverride: promptFor(t), scriptText: t.goal, takes: [], approvedTakeId: null,
          slots: refs.length ? [{ semantic: "referenceImage" as const, assetIds: refs, auto: false }] : [],
          agentSource: { runId: run.id, taskId: t.id, pending: true },
        })) }] : [] });
      const initial = useDirector.getState().getById(project.id)!;
      useDirector.getState().updateProject(project.id, { scenes: initial.scenes.map(s => ({ ...s, segments: s.segments.map(seg => ({ ...seg, agentSource: { ...seg.agentSource!, initialSignature: shotSignature(initial, seg) } })) })) });
    }
    const latest = useDirector.getState().getById(project.id)!;
    const shots = videoTasks.map(t => { const s = segmentOf(latest, `${run.id}_segment_${t.id}`); if (!s || s.agentSource?.runId !== id || s.agentSource.taskId !== t.id || !s.agentSource.initialSignature) throw Error("固定镜头ID、来源或初始基线已变化，请人工核对"); return { taskId: t.id, segmentId: s.id, inputSignature: s.agentSource.initialSignature, approvedTakeId: null }; });
    const expectedProject = agentFingerprint({ ...latest, updatedAt: undefined });
    const verifyCreation = () => {
      verifyBibleSource();
      const live = useDirector.getState().getById(project.id), node = useBoard.getState().nodes.find(n => n.id === nodeId);
      if (!live || live.boardId !== run.boardId || live.nodeId !== nodeId || !node || node.type !== "director" || node.data.projectId !== project.id || agentFingerprint({ ...live, updatedAt: undefined }) !== expectedProject) throw Error("建立资料期间原导演节点归属或项目变化，保留原稿并重新核对");
    };
    verifyCreation(); await flushBoards(); verifyCreation(); await flushDirectorProjects(); verifyCreation();
    if (currentRun(id) !== run) throw Error("写盘期间任务发生变化，项目已保留，稍后重新核对绑定");
    await changeAgentRun(id, r => ({ ...r, tasks: r.tasks.map(t => videoTasks.some(v => v.id === t.id) ? { ...t, reviewBeforeAdoption: t.reviewBeforeAdoption ?? true } : t), directorBinding: { projectId: project.id, nodeId, shots } }));
    verifyCreation(); return project.id;
  } finally { operations.delete(id); }
}

/** 幂等追加真实候选；输入/原采用变化只保留候选，不越过人工编辑。 */
export async function syncAgentDirector(id: string, selections: Record<string, string> = {},onlyTaskId?:string) {
  if (operations.has(id)) throw Error("导演绑定正在更新");
  operations.add(id);
  try {
    await publicInputGuard(id);
    const bible = await syncBibleVersions(id);
    const run = currentRun(id), project = projectFor(run), binding = run.directorBinding!;
    const shots = [...binding.shots], results: Array<{ taskId: string; takeId: string; adopted: boolean }> = [], verifySources: Array<() => void> = [bible.verifySource];
    let manualTarget:string|undefined,manualDepth=0;for(let record=run.assetReplacement;record;record=record.previous){if(++manualDepth>32)throw Error('人工导演历史超过原上限');if(record.phase!=='committed'||record.operation!=='complete-manual'||!record.manualCompletion?.video?.director)continue;const t=run.tasks.find(t=>t.id===record.taskId),a=useAssets.getState().items.find(a=>a.id===record.newAsset.id);if(t?.status==='succeeded'&&a&&t.outputAssetIds.includes(a.id)){const source=agentDirectorMediaSource(run,t,a,project.id,agentTaskSignature(run,t),agentTaskOutputFingerprint(run,t));if(source.kind==='manual-replacement'&&source.identity.replacementId===record.id){manualTarget=t.id;break;}}}
    if(manualTarget)agentManualDirectorVideoProof(id,manualTarget);
    let manualProject=manualTarget?manualDirectorFingerprint(project):undefined,manualBinding=manualTarget?agentFingerprint(binding):undefined;
    const verifyManualWindow=()=>{if(manualTarget&&(manualDirectorFingerprint(projectFor(currentRun(id)))!==manualProject||agentFingerprint(currentRun(id).directorBinding)!==manualBinding))throw Error('人工导演多镜头同步异步期间完整项目/绑定已变化')};
    const order=agentDirectorSyncIndices(shots,onlyTaskId,run.tasks).sort((a,b)=>Number(shots[b].taskId===manualTarget)-Number(shots[a].taskId===manualTarget));
    for (const index of order) {
      verifyManualWindow();const link = shots[index], task = run.tasks.find(t => t.id === link.taskId);
      if (!task || task.status !== "succeeded") continue;
      if (task.quality.some(q => !q.passed && q.severity !== "warning")) throw Error("视频工程检查尚未通过");
      const assets = task.outputAssetIds.map(assetId => useAssets.getState().items.find(a => a.id === assetId && !a.deletedAt && a.kind === "video")).filter(a => !!a);
      const asset = selections[task.id] ? assets.find(a => a.id === selections[task.id]) : assets.length === 1 ? assets[0] : undefined;
      if (!asset) throw Error("视频有多个输出或尚未落库，请明确选择本轮视频资产");
      const source=agentDirectorMediaSource(run,task,asset,project.id,agentTaskSignature(run,task),agentTaskOutputFingerprint(run,task)),sourceFingerprint=agentFingerprint(source);
      let sourceRecord=source.kind==='manual-replacement'?run.assetReplacement:undefined,sourceDepth=0;while(sourceRecord&&sourceRecord.id!==(source.kind==='manual-replacement'?source.identity.replacementId:undefined)){if(++sourceDepth>=32)throw Error('人工导演历史超过原上限');sourceRecord=sourceRecord.previous;}
      const manualDirector=source.kind==='manual-replacement'&&sourceRecord?.operation==='complete-manual'&&sourceRecord.manualCompletion?.video?.director&&sourceRecord.taskId===task.id?agentManualDirectorVideoProof(id,task.id):undefined;
      const manualDirectorBaseline=manualDirector?manualDirectorFingerprint(projectFor(currentRun(id))):undefined;
      const assertSource = () => {
        const r = currentRun(id); assertAgentInputRebindReady(r);
        const t = r.tasks.find(t => t.id === task.id), live = useAssets.getState().items.find(a => a.id === asset.id);
        if (!t||!live||live.path!==asset.path||agentFingerprint(agentDirectorMediaSource(r,t,live,project.id,agentTaskSignature(r,t),agentTaskOutputFingerprint(r,t)))!==sourceFingerprint)throw Error('同步期间原节点输入、视频或采用来源变化');
      };
      assertSource();
      verifySources.push(assertSource);
      const takeId = `${run.id}_take_${task.id}_${asset.id}${source.kind==='manual-replacement'?`_manual_${source.identity.replacementId}`:''}`;
      let current = projectFor(currentRun(id)), segment = segmentOf(current, link.segmentId);
      if (!segment || segment.agentSource?.runId !== id || segment.agentSource.taskId !== task.id) throw Error("原绑定镜头已删除或改属");
      let take = segment.takes?.find(t => t.id === takeId);
      if(take&&agentFingerprint(take.agentSource)!==agentFingerprint(source.identity))throw Error('已有Take与本次真实来源身份不符，不覆盖旧候选');
      if (!take) {
        const probe = await probeAsset(asset.id);
        verifyManualWindow();assertSource();
        const latestRun = currentRun(id), latestTask = latestRun.tasks.find(t => t.id === task.id);
        if (latestTask?.status !== "succeeded" || !latestTask.outputAssetIds.includes(asset.id)) throw Error("探测期间任务版本已变化，停止旧候选写回");
        if (!probe || probe.corrupt || !probe.durationSec || !Number.isFinite(probe.durationSec) || probe.durationSec <= 0 || !probe.width || !probe.height || !probe.fps) throw Error("视频无法解码或缺少实际时长/尺寸/帧率，不能进入导演台");
        if(manualDirector){agentManualDirectorVideoProof(id,task.id);if(manualDirectorFingerprint(projectFor(currentRun(id)))!==manualDirectorBaseline)throw Error('人工导演探测期间原稿/采用/交付变化');}
        current = projectFor(latestRun); segment = segmentOf(current, link.segmentId);
        if (!segment || segment.agentSource?.runId !== id || segment.agentSource.taskId !== task.id) throw Error("探测期间镜头被删除或改属，原资产已保留");
        const liveNode = useBoard.getState().nodes.find(n => n.id === task.nodeId)!;
        const rawParams = liveNode.data.params as Record<string, unknown> | undefined;
        const actualData = task.kind === "comfy" ? { templateId: liveNode.data.templateId, variantId: liveNode.data.variantId,
          params: Object.fromEntries(Object.entries(rawParams ?? {}).map(([k, v]) => [k, typeof v === "string" ? safeAgentText(v) : v])), paramsByVariant: liveNode.data.paramsByVariant }
          : { prompt: liveNode.data.prompt, modelId: liveNode.data.modelId, duration: liveNode.data.duration, aspect: liveNode.data.aspect, resolution: liveNode.data.resolution };
        take = { id: takeId, segmentId: segment.id, kind: "video", target: "clip", status: "done", assetId: asset.id,
          promptSnapshot: promptFor(task), paramSnapshot: source.kind==='manual-replacement'?{manualAssetAdoption:source.identity,measuredMedia:probe}:{ ...actualData, measuredMedia: probe, inputAssetIds: asset.agentRun?.inputAssetIds },
          createdAt: source.createdAt, ...(source.kind==='generated'?{startedAt:source.createdAt}:{}), finishedAt: source.finishedAt,
          agentSource: source.identity,
          note: source.kind==='manual-replacement'?`用户明确采用已有视频；未执行新生成；${source.reason}；工程探测通过，视觉质量需单独复核`:"原画布任务产物；工程探测通过，视觉质量需单独复核" } satisfies DirectorTake;
        useDirector.getState().patchSegment(project.id, segment.id, { takes: [...(segment.takes ?? []), take] });
        const p = useDirector.getState().getById(project.id)!;
        useDirector.getState().updateProject(project.id, { qualityReports: [...(p.qualityReports ?? []).filter(r => r.takeId !== takeId), { ...probe, takeId, segmentId: segment.id, assetId: asset.id, probedAt: Date.now(), issues: [] }] });
      }
      current = projectFor(currentRun(id)); segment = segmentOf(current, link.segmentId)!;
      assertSource();
      const adopted = !(source.kind === "generated" && task.reviewBeforeAdoption === true) && (shotSignature(current, segment) === link.inputSignature && (segment.approvedTakeId ?? null) === (link.approvedTakeId ?? null) || !!manualDirector && segment.approvedTakeId===takeId && shotSignature(current,segment)===manualDirector.shotSignature);
      if (adopted) {
        useDirector.getState().patchSegment(project.id, segment.id, { promptOverride: manualDirector?segment.promptOverride:take.promptSnapshot, agentSource: { ...segment.agentSource!, runId: id, taskId: task.id, pending: false } });
        if (segment.approvedTakeId !== takeId) approveTake(project.id, segment.id, takeId);
        const p = useDirector.getState().getById(project.id)!;
        shots[index] = { ...link, approvedTakeId: takeId, lastTakeId: takeId, inputSignature: shotSignature(p, segmentOf(p, link.segmentId)!) };
      } else shots[index] = { ...link, lastTakeId: takeId };
      if(source.kind==='generated')useAssets.getState().patchItem(asset.id, { director: { projectId: project.id, segmentId: link.segmentId, takeId, role: "generated" } });
      if(manualTarget){
        // 原同步的这些写入均为同一同步栈；仅在已核对的异步窗口之后记录完整新阶段。
        manualProject=manualDirectorFingerprint(projectFor(currentRun(id)));
        if(manualDirector){
          if(!adopted)throw Error('人工完成须保留原稿并精确接原采用');agentManualDirectorVideoProof(id,task.id);
          await flushDirectorProjects();verifyManualWindow();for(const verify of verifySources)verify();
          await changeAgentRun(id,r=>{verifyManualWindow();return{...r,directorBinding:{...binding,shots:[...shots]}}});
          manualBinding=agentFingerprint({...binding,shots});verifyManualWindow();agentManualDirectorVideoProof(id,task.id);
        }
      }
      results.push({ taskId: task.id, takeId, adopted });
    }
    const verifySaved = () => {
      verifyManualWindow();for (const verify of verifySources) verify();
      const live = projectFor(currentRun(id));
      for (const result of results.filter(r => r.adopted)) {
        const shot = shots.find(s => s.taskId === result.taskId)!, segment = segmentOf(live, shot.segmentId);
        if (!segment || segment.approvedTakeId !== result.takeId || shotSignature(live, segment) !== shot.inputSignature) throw Error("保存期间导演稿或采用版本发生变化，请重新审阅");
      }
    };
    await (await import('./runtime')).verifyAgentTaskInputBinding(id,new AbortController().signal);
    verifyManualWindow();await flushDirectorProjects();
    verifySaved();
    await changeAgentRun(id, r => {verifyManualWindow();return{ ...r, directorBinding: { ...binding, shots } }});
    if(manualTarget)manualBinding=agentFingerprint({...binding,shots});verifySaved();
    return results;
  } finally { operations.delete(id); }
}

/** Agent成片必须仍对应本轮采用凭证；用于异步渲染准备与发布边界的复验。 */
export function assertAgentDirectorReady(id: string, projectId: string): void {
  const run = currentRun(id); assertAgentInputRebindReady(run);
  const project = projectFor(run), shots = run.directorBinding!.shots;
  if (project.id !== projectId || !shots.length) throw Error("原导演绑定已变化，请重新审阅");
  for (const shot of shots) {
    const task = run.tasks.find(t => t.id === shot.taskId), segment = segmentOf(project, shot.segmentId);
    const take = segment?.takes?.find(t => t.id === segment.approvedTakeId), asset = useAssets.getState().items.find(a => a.id === take?.assetId);
    if (!task || task.status !== "succeeded"
      || !segment || segment.agentSource?.pending || shotSignature(project, segment) !== shot.inputSignature
      || !take || take.status!=='done' || take.id !== shot.approvedTakeId || take.id !== shot.lastTakeId
      || !take.assetId || !task.outputAssetIds.includes(take.assetId) || !asset || asset.deletedAt || asset.kind !== "video") {
      throw Error("绑定镜头的来源、输入或采用凭证已变化，请先审阅并同步，不能用旧镜头更新成片");
    }
    const source=agentDirectorMediaSource(run,task,asset,project.id,agentTaskSignature(run,task),agentTaskOutputFingerprint(run,task));
    if(agentFingerprint(take.agentSource)!==agentFingerprint(source.identity))throw Error('绑定镜头已不是当前生成或人工采用的原来源，不使用旧镜头交付');
  }
}

/** 仅标记依赖闭包内镜头待更新；保留已采用旧片，交付入口拒绝把它当本轮新片。 */
export async function prepareAgentDirectorRework(id: string, affected: string[]) {
  const run = currentRun(id);
  if (!run.directorBinding) return;
  const project = projectFor(run), shots = [...run.directorBinding.shots];
  for (let i = 0; i < shots.length; i++) {
    const link = shots[i]; if (!affected.includes(link.taskId)) continue;
    const segment = segmentOf(project, link.segmentId), task = run.tasks.find(t => t.id === link.taskId);
    if (!segment || !task) throw Error("返工的绑定镜头已丢失");
    const safe = shotSignature(project, segment) === link.inputSignature && (segment.approvedTakeId ?? null) === (link.approvedTakeId ?? null);
    useDirector.getState().patchSegment(project.id, segment.id, { agentSource: { ...segment.agentSource!, runId: id, taskId: task.id, pending: true }, ...(safe ? { promptOverride: promptFor(task) } : {}) });
    if (safe) { const p = useDirector.getState().getById(project.id)!; shots[i] = { ...link, inputSignature: shotSignature(p, segmentOf(p, link.segmentId)!) }; }
  }
  await flushDirectorProjects();
  await changeAgentRun(id, r => ({ ...r, directorBinding: { ...run.directorBinding!, shots } }));
}

/** 输入重绑的受控hook：只标目标段pending，不改prompt/slots/采用/旧Take或run绑定基线。 */
export async function prepareAgentDirectorInputRebind(id: string, affected: string[]) {
  const run = currentRun(id), intent = run.inputRebind;
  if(intent?.downstreamScope)return prepareAgentDirectorOutputAdoption(id,affected,'inputRebind');
  if (!intent || intent.phase !== "board_saved" || affected.length !== 1 || affected[0] !== intent.taskId) throw Error("没有可发布的输入更新意图");
  if (!run.directorBinding) return;
  const project = projectFor(run), links = run.directorBinding.shots.filter(s => affected.includes(s.taskId));
  if (links.length !== 1) throw Error("目标镜头绑定不唯一或缺失");
  const link = links[0], segment = segmentOf(project, link.segmentId);
  if (!segment || segment.agentSource?.runId !== id || segment.agentSource.taskId !== link.taskId) throw Error("原绑定镜头归属已变化");
  const expected: DirectorProject = { ...project, scenes: project.scenes.map(scene => ({ ...scene, segments: scene.segments.map(s => s.id === segment.id ? { ...s, agentSource: { ...s.agentSource!, pending: true } } : s) })) };
  // 原Store会令当前交付过期；仅接纳此确定变更，旧媒体与交付记录仍保留。
  const current = project.deliveries?.find(d => d.status === "current" && d.assetId === project.exportAssetId);
  if (current && current.projectSignature !== directorProjectSignature(expected)) {
    expected.exportAssetId = undefined;
    expected.deliveries = project.deliveries?.map(d => d.id === current.id ? { ...d, status: "stale" } : d);
  }
  const fingerprint = (p: DirectorProject) => agentFingerprint({ ...p, updatedAt: undefined });
  const check = () => {
    const r = currentRun(id), p = projectFor(r);
    if (r.inputRebind?.id !== intent.id || r.revision !== run.revision || agentFingerprint(r.directorBinding) !== agentFingerprint(run.directorBinding) || fingerprint(p) !== fingerprint(expected)) throw Error("标记导演待更新期间版本或输入变化");
  };
  useDirector.getState().patchSegment(project.id, segment.id, { agentSource: { ...segment.agentSource, pending: true } });
  check(); await flushDirectorProjects(); check();
}

/** v2只把原集合中本run的明确镜头标pending；保留人工稿/采用/旧Take及原run绑定基线。 */
export async function prepareAgentDirectorAssetReplacement(id:string,affected:string[]){
 const run=getAgentRun(id),proof=run.assetReplacement?.manualCompletion?.video?.director;if(proof)agentManualDirectorVideoProof(id,proof.taskId);
 await prepareAgentDirectorOutputAdoption(id,affected,'assetReplacement');if(proof)agentManualDirectorVideoProof(id,proof.taskId);
}
export async function prepareAgentDirectorStaticTextAdoption(id:string,affected:string[]){
 return prepareAgentDirectorOutputAdoption(id,affected,'staticTextAdoption');
}
export async function prepareAgentDirectorGroupInputAdoption(id:string,affected:string[]){return prepareAgentDirectorOutputAdoption(id,affected,'groupInputAdoption');}
async function prepareAgentDirectorOutputAdoption(id:string,affected:string[],kind:'assetReplacement'|'staticTextAdoption'|'groupInputAdoption'|'inputRebind'){
 const run=currentRun(id),intent=run[kind];if(!intent||intent.phase!=='board_saved'||agentFingerprint(affected)!==agentFingerprint(intent.affected))throw Error('没有原输出采用发布意图');
 return markAgentDirectorOutputPending(id,affected,'taskId'in intent?intent.taskId:undefined,()=>{const r=currentRun(id);if(r[kind]?.id!==intent.id||r[kind]?.phase!=='board_saved')throw Error('原输出采用意图变化');});
}
/** 消费者只引用原生产者意图；不伪造peer自己的assetReplacement。 */
export async function prepareAgentDirectorSharedOutputConsumer(ownerId:string,id:string){
 const source=currentRun(ownerId).assetReplacement,p=source?.sharedOutput?.scope.participants.find(p=>p.runId===id),run=currentRun(id),receipt=run.outputConsumerReceipts?.find(r=>r.id===source?.id);
 if(!source||source.phase!=='board_saved'||!p||!receipt||receipt.phase!=='board_saved'||receipt.ownerRunId!==ownerId)throw Error('没有原共享输出消费者发布意图');
 return markAgentDirectorOutputPending(id,p.affectedTaskIds,undefined,()=>{const live=currentRun(ownerId).assetReplacement,r=currentRun(id).outputConsumerReceipts?.find(r=>r.id===source.id);if(live?.id!==source.id||live.phase!=='board_saved'||r?.phase!=='board_saved'||agentFingerprint(r.affectedTaskIds)!==agentFingerprint(p.affectedTaskIds))throw Error('共享输出原意图或消费者变化');});
}
async function markAgentDirectorOutputPending(id:string,affected:string[],producerTaskId:string|undefined,checkIntent:()=>void){
 const run=currentRun(id);if(!run.directorBinding)return;
 const project=projectFor(run),links=run.directorBinding.shots.filter(s=>affected.includes(s.taskId)||s.taskId===producerTaskId),ids=new Set(links.map(link=>{const segment=segmentOf(project,link.segmentId);if(!segment||segment.agentSource?.runId!==id||segment.agentSource.taskId!==link.taskId)throw Error('受影响镜头归属变化');return segment.id}));
 if(!ids.size)return;
 const expected:DirectorProject={...project,scenes:project.scenes.map(s=>({...s,segments:s.segments.map(segment=>ids.has(segment.id)?{...segment,agentSource:{...segment.agentSource!,pending:true}}:segment)}))};
 const current=project.deliveries?.find(d=>d.status==='current'&&d.assetId===project.exportAssetId);if(current&&current.projectSignature!==directorProjectSignature(expected)){expected.exportAssetId=undefined;expected.deliveries=project.deliveries?.map(d=>d.id===current.id?{...d,status:'stale'}:d)}
 const fingerprint=(p:DirectorProject)=>agentFingerprint({...p,updatedAt:undefined});
 const check=()=>{checkIntent();const r=currentRun(id);if(r.revision!==run.revision||agentFingerprint(r.directorBinding)!==agentFingerprint(run.directorBinding)||fingerprint(projectFor(r))!==fingerprint(expected))throw Error('输出采用标记期间导演项目或原意图变化')};
 useDirector.getState().updateProject(project.id,{scenes:expected.scenes,exportAssetId:expected.exportAssetId,deliveries:expected.deliveries});check();await flushDirectorProjects();check();
}
export async function prepareAgentDirectorConsumerRebind(id:string,affected:string[]){
  const run=currentRun(id),intent=run.inputRebindBatch,expectedTasks=intent?.members.filter(m=>m.runId===id).flatMap(m=>m.affected);
  if(!intent||intent.phase!=='board_saved'||!expectedTasks||JSON.stringify([...affected].sort())!==JSON.stringify([...expectedTasks].sort())||new Set(affected).size!==affected.length)throw Error('没有可发布的原消费者集合意图');
  if(!run.directorBinding)return;
  const project=projectFor(run),links=run.directorBinding.shots.filter(s=>affected.includes(s.taskId));
  if(links.length!==affected.length||new Set(links.map(l=>l.segmentId)).size!==links.length)throw Error('集合镜头绑定不完整或重复');
  const ids=new Set(links.map(link=>{
    const segment=segmentOf(project,link.segmentId);
    if(!segment||segment.agentSource?.runId!==id||segment.agentSource.taskId!==link.taskId)throw Error('集合镜头不属于原run/task');
    return segment.id;
  }));
  const expected:DirectorProject={...project,scenes:project.scenes.map(scene=>({...scene,segments:scene.segments.map(segment=>ids.has(segment.id)?{...segment,agentSource:{...segment.agentSource!,pending:true}}:segment)}))};
  const current=project.deliveries?.find(d=>d.status==='current'&&d.assetId===project.exportAssetId);
  if(current&&current.projectSignature!==directorProjectSignature(expected)){expected.exportAssetId=undefined;expected.deliveries=project.deliveries?.map(d=>d.id===current.id?{...d,status:'stale'}:d);}
  const fingerprint=(p:DirectorProject)=>agentFingerprint({...p,updatedAt:undefined});
  const check=()=>{const r=currentRun(id);if(r.inputRebindBatch?.id!==intent.id||r.inputRebindBatch.phase!=='board_saved'||r.revision!==run.revision||agentFingerprint(r.directorBinding)!==agentFingerprint(run.directorBinding)||fingerprint(projectFor(r))!==fingerprint(expected))throw Error('集合导演标pending期间原版本/输入/人工稿变化');};
  useDirector.getState().updateProject(project.id,{scenes:expected.scenes});check();await flushDirectorProjects();check();
}


/** 提示词仅修改原导演草稿；复用原输入/在途守卫，不伪同步Agent签名或旧成片。 */
export async function withAgentDirectorPromptDraft<T>(projectId: string, segmentId: string, prompt: string, signal: AbortSignal, expectedRuns: string | undefined, work: (guard: { runsSignature: string; check: () => void; recheck: () => Promise<void> }) => Promise<T>): Promise<T> {
  signal.throwIfAborted(); await loadAgentRuns(); signal.throwIfAborted();
  const { assertAgentBoardInputReady } = await import("./runtime"); signal.throwIfAborted();
  const first = shotPinRead(projectId, segmentId), boardId = first.project.boardId;
  const peers = () => useAgentRuns.getState().runs.filter(r => r.boardId === boardId);
  const owners = peers().filter(r => r.directorBinding?.projectId === projectId);
  if (owners.length > 1 || first.segment.agentSource && owners[0]?.id !== first.segment.agentSource.runId) throw Error("提示词原Agent归属不唯一或绑定变化");
  const owner = owners[0], key = "prompt:" + projectId, signatures = agentFingerprint(peers());
  if (expectedRuns !== undefined && expectedRuns !== signatures) throw Error("审阅期间原任务版本变化，请重新预览");
  if (operations.has(key) || owner && operations.has(owner.id)) throw Error("原导演项目正在更新");
  if (owner) await publicInputGuard(owner.id, signal); else assertAgentBoardInputReady(boardId);
  const check = () => {
    signal.throwIfAborted(); const { project, segment } = shotPinRead(projectId, segmentId);
    if (project.boardId !== boardId || project.packageArchive || shotBibleSaveUnconfirmed(projectId) || bibleAdoptionIssues.has(projectId) || bibleAdoptionIssues.has("shot:" + projectId)) throw Error("原项目或资料采用尚待核对");
    if (storyboardAdoptionIssues.has(projectId) || project.agentStoryboard?.phase === "pending") throw Error("原分镜采用仍待核对，未修改提示词");
    if (agentFingerprint(peers()) !== signatures) throw Error("原任务版本变化，请重新预览");
    assertAgentBoardInputReady(boardId, owner?.id); assertBibleAdoptionIdle({ boardId }, project);
    if (segment.shots.some(s => s.biblePins)) throw Error("本镜已钉住资料版本，原合同不支持提示词覆盖，未清除或绕过资料");
    if ((segment.takes ?? []).some(t => t.bibleSubmission && ["intent", "accepted", "unknown"].includes(t.bibleSubmission.state))) throw Error("原镜头提交回执尚待核对");
    for (const r of peers()) {
      if (hasPendingAgentSeedUpdate(r) || hasPendingAgentImageSizeUpdate(r) || hasPendingAgentGroupInput(r) || hasPendingAgentOutputConsumer(r)) throw Error("原参数、组引用或共享输出事务尚待核对");
    }
    if (owner) {
      const run = currentRun(owner.id); if (projectFor(run).id !== projectId) throw Error("原导演项目归属变化");
      const shots = run.directorBinding!.shots.filter(s => s.segmentId === segmentId);
      if (shots.length > 1 || (segment.agentSource || shots.length) && (shots.length !== 1 || segment.agentSource?.runId !== run.id || segment.agentSource.taskId !== shots[0].taskId)) throw Error("原镜头与任务对应变化");
      if (run.contentPolicy && agentEnvironmentSoundChecks(run.contentPolicy, prompt).some(c => !c.passed)) throw Error("提示词违反原任务的环境音效硬约束，未采用");
    }
  };
  check();
  if (operations.has(key) || owner && operations.has(owner.id)) throw Error("原导演项目正在更新");
  operations.add(key); if (owner) operations.add(owner.id);
  try { check(); return await work({ runsSignature: signatures, check, recheck: async () => { if (owner) await publicInputGuard(owner.id, signal); check(); } }); }
  finally { operations.delete(key); if (owner) operations.delete(owner.id); }
}
