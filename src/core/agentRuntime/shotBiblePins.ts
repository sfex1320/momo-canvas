/** 逐镜资料唯一纯解析。历史凭证是变更检测，不是文件SHA；每次采用/提交须传实际来源重验。 */
import type { AgentBibleSelection, AgentRuntimeRun, AppNode, AssetItem, DirectorBibleChoice, DirectorProject, DirectorSegment, DirectorShotBiblePins, DirectorSlotValue } from '../types';
import { verifyAgentBibleVersion } from './bibleVersions';
import { assertAgentTextPatchAccepted,agentTextSourceFromLedger } from './textRepairSources';
import { parseJsonLoose } from '../utils';
export const shotBibleKinds = ['character', 'scene', 'prop', 'style'] as const;
const saveIssues=new Set<string>();
export const shotBibleSaveUnconfirmed=(projectId:string)=>saveIssues.has(projectId);
export function markShotBibleSave(projectId:string,unconfirmed:boolean){if(unconfirmed)saveIssues.add(projectId);else saveIssues.delete(projectId);}
export type ShotBibleSources = { runs: AgentRuntimeRun[]; nodes: AppNode[]; assets: AssetItem[]; fingerprint: (value: unknown) => string };
function need(ok: unknown, message: string): asserts ok { if (!ok) throw Error('本镜资料 UNVERIFIED：' + message); }
export function shotBibleCanonical(value: unknown): string { return JSON.stringify(value, (_k, v) => v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).filter(([, x]) => x !== undefined).sort(([a], [b]) => a.localeCompare(b))) : v); }
const same = (a: unknown, b: unknown) => shotBibleCanonical(a) === shotBibleCanonical(b);
function entityLink(p: DirectorProject, s: AgentBibleSelection) {
  if (s.kind === 'style') { const link = p.agentStyleBible; return link && `${link.runId}_style_${link.taskId}` === s.entityId ? link : undefined; }
  const entities = s.kind === 'character' ? p.characters.filter(c => c.id === s.entityId) : (p.assetDefinitions ?? []).filter(d => d.id === s.entityId && d.kind === s.kind);
  need(entities.length === 1, '明确实体缺失、重复或种类不符'); return entities[0].agentBible;
}
export function assertShotBibleSupported(p: DirectorProject, s: DirectorSegment) {
  need(!p.packageArchive, '外来归档包来源只读待核对，不借本机同ID授权');
  need(s.shots.length === 1 && !!s.shots[0].id && p.scenes.flatMap(sc => sc.segments).filter(g => g.id === s.id).length === 1 && p.scenes.flatMap(sc => sc.segments).flatMap(g => g.shots).filter(sh => sh.id === s.shots[0].id).length === 1, '首批仅支持唯一稳定shotId的单镜片段');
  need(!s.promptOverride?.trim() && !s.promptFinalOverride?.trim() && !s.h3Prompt && !s.h3Authoring?.enDraft, '人工覆盖稿/官方H3/待审英文保留原字节；首批不能证明此组合已消费pin');
  need(s.relayMode === 'cut', '首批请明确硬切；自动接力来源尚未逐镜钉住');
}
function selections(choices: DirectorBibleChoice[]): AgentBibleSelection[] {
  need(Array.isArray(choices) && choices.length === 4 && shotBibleKinds.every(kind => choices.filter(c => c.kind === kind).length === 1), '四类资料须分别明确选择版本或明确不使用，未指定不能回退');
  const out: AgentBibleSelection[] = [];
  for (const c of choices) {
    need(same(Object.keys(c).sort(),['kind','mode','versions']), '选择存在未知字段');
    need(['none', 'versions'].includes(c.mode) && Array.isArray(c.versions) && c.versions.length <= 16 && (c.mode === 'none' ? !c.versions.length : !!c.versions.length), '明确选择列表无效');
    for (const v of c.versions) { need(same(Object.keys(v).sort(),['entityId','versionId']) && typeof v.entityId === 'string' && !!v.entityId && typeof v.versionId === 'string' && !!v.versionId, '实体与版本必须显式ID且无额外字段'); out.push({kind:c.kind,entityId:v.entityId,versionId:v.versionId}); }
  }
  need(new Set(out.map(s => s.kind + ':' + s.entityId)).size === out.length && out.length <= 32, '实体选择重复或过多'); return out;
}
/** 所有kind都要求同候选末审核；旧legacy通过不提升为新pin授权。 */
function verifiedReceipt(p: DirectorProject, selection: AgentBibleSelection, sources: ShotBibleSources) {
  const link = entityLink(p, selection), runs = sources.runs.filter(r => r.id === link?.runId); need(runs.length === 1, '原run缺失或重复');
  const run = runs[0];need(!['running','planning','canceled'].includes(run.status)&&!run.tasks.some(t=>t.status==='running'||t.attempts.some(a=>['submitted','unknown'].includes(a.status)||a.contentReviews?.some(r=>r.status==='submitted'))||t.attempts[t.attempts.length-1]?.contentReviews?.slice(-1)[0]?.status==='unknown'),'原来源run有在途/取消/未知结果待核对');
  const version = verifyAgentBibleVersion(run, sources.nodes, sources.assets, p, selection, sources.fingerprint), task = run.tasks.find(t => t.id === version.source.taskId)!, attempt = task.attempts.find(a => a.id === version.source.attemptId)!;
  assertAgentTextPatchAccepted(attempt, run);
  const review = attempt.contentReviews![attempt.contentReviews!.length-1];
  const scope = parseJsonLoose<{scope?:Record<string,unknown>}>(review.request!.user)?.scope;
  need(scope && scope.runId === run.id && scope.boardId === run.boardId && scope.taskId === task.id && scope.nodeId === task.nodeId && Number.isInteger(scope.revision) && Number(scope.revision) >= version.source.requestRevision && Number(scope.revision) <= run.revision, '缺同候选明确审核scope');
  need(!!review.id && typeof review.responseText === 'string' && Number.isFinite(review.finishedAt) && review.startedAt >= attempt.startedAt && Number(review.finishedAt) >= review.startedAt && Number(attempt.finishedAt) >= Number(review.finishedAt), '缺同候选审核时间/原回包');
  const input = parseJsonLoose<Record<string,unknown>>(review.request!.user), generation = parseJsonLoose<Record<string,unknown>>(attempt.request!.user);
  need(input?.originalRequirements === generation?.originalRequirements && generation?.originalRequirements === run.contentPolicy?.source, '审核原始目标不属于同候选');
  const artifact=agentTextSourceFromLedger(run,task,attempt),contract=input?.currentContract as Record<string,unknown>|undefined;
  need(contract?.kind===selection.kind&&contract.instruction===artifact.artifactInstruction,'审核整稿合同与历史生成/字段父链不符');
  if(attempt.request!.contractSnapshot||review.request!.contractSnapshot)need(same(attempt.request!.contractSnapshot,review.request!.contractSnapshot),'生成与审核冻结合同不一致');
  return {selection:structuredClone(selection),version,reviewId:review.id,reviewFingerprint:shotBibleCanonical(review)};
}
/** 纯编译只解析所选历史值；sources传入时同时核真实原账本/节点/资产与审核。 */
export function resolveShotBiblePins(p: DirectorProject, s: DirectorSegment, sources?: ShotBibleSources) {
  const pins = s.shots.find(sh => sh.biblePins)?.biblePins; if (!pins) return undefined;
  assertShotBibleSupported(p,s); need(pins.schemaVersion === 1 && pins.projectId === p.id && pins.boardId === p.boardId && pins.shotId === s.shots[0].id, 'pin目标归属变化');
  const selected = selections(pins.choices); need(pins.receipts.length === selected.length && shotBibleCanonical(pins).length <= 1000000, '来源凭证缺失或过大');
  const receipts = selected.map((selection,index) => {
    const receipt=pins.receipts[index],link=entityLink(p,selection),versions=link?.versions.filter(v=>v.id===selection.versionId)??[];
    need(link?.boardId===p.boardId && same(receipt?.selection,selection) && versions.length===1 && same(receipt.version,versions[0]) && !!receipt.reviewId && !!receipt.reviewFingerprint,'历史版本/明确引用或来源凭证变化');
    if(sources)need(same(receipt,verifiedReceipt(p,selection,sources)),'同候选审核/原包/资产来源已变化'); return receipt;
  });
  const characters=receipts.filter(r=>r.selection.kind==='character').map(r=>({id:r.selection.entityId,name:r.version.name,continuity:r.version.body,assetIds:[...r.version.assetIds]}));
  const definitions=receipts.filter(r=>r.selection.kind==='scene'||r.selection.kind==='prop').map(r=>({id:r.selection.entityId,kind:r.selection.kind as 'scene'|'prop',name:r.version.name,description:r.version.body,assetIds:[...r.version.assetIds]}));
  const style=receipts.filter(r=>r.selection.kind==='style').map(r=>r.version.body).join('\n');
  const seen=new Set<string>(),slots:DirectorSlotValue[]=receipts.map(r=>({semantic:r.selection.kind==='character'?'characterRef' as const:'referenceImage' as const,label:r.version.name,auto:false,assetIds:r.version.assetIds.filter(id=>{if(seen.has(id))return false;seen.add(id);return true;})})).filter(slot=>slot.assetIds.length);
  const recipe=p.recipes.find(r=>r.id===(s.recipeId??p.defaultRecipeId));
  // 明确i2v配方只接受唯一版本图作为首帧；预览显示首帧语义，不猜多图首尾关系。
  if(recipe?.mode==='i2v'&&slots.reduce((n,slot)=>n+slot.assetIds.length,0)===1)slots[0]={...slots[0],semantic:'firstFrame'};
  return {pins,characters,definitions,style,slots,text:receipts.map(r=>`${r.version.name}：${r.version.body}`).join('\n'),fingerprint:shotBibleCanonical(pins)};
}
export function shotBibleDependency(p: DirectorProject, s: DirectorSegment): string | undefined {
  const effective=resolveShotBiblePins(p,s); if(!effective)return;
  return shotBibleCanonical({projectId:p.id,boardId:p.boardId,nodeId:p.nodeId,segment:{id:s.id,sceneId:s.sceneId,summary:s.summary,durationSec:s.durationSec,dialogue:s.dialogue,shots:s.shots,continuityIn:s.continuityIn,continuityOut:s.continuityOut,musicIntent:s.musicIntent,videoSpec:s.videoSpec},pins:effective.pins,negative:p.ruleSet?.negative,generation:p.ruleSet?.generation,recipe:p.recipes.find(r=>r.id===(s.recipeId??p.defaultRecipeId)),aspect:p.aspect,resolutionMP:p.resolutionMP,videoSpecDefaults:p.videoSpecDefaults,skills:p.skillBindings});
}
export function prepareShotBiblePins(p: DirectorProject, s: DirectorSegment, shotId: string, choices: DirectorBibleChoice[], sources: ShotBibleSources) {
  assertShotBibleSupported(p,s); need(s.shots[0].id===shotId,'原shotId已变化'); need(!(s.takes??[]).some(t=>['queued','running','unknown'].includes(t.status)),'目标有排队/运行/未知Take，保留原队列');
  const selected=selections(choices),pins:DirectorShotBiblePins={schemaVersion:1,projectId:p.id,boardId:p.boardId,shotId,choices:structuredClone(choices),receipts:selected.map(selection=>verifiedReceipt(p,selection,sources)),referencePayloads:[]};
  const segment={...s,shots:s.shots.map(sh=>({...sh,biblePins:pins}))},effective=resolveShotBiblePins(p,segment,sources)!;
  return {pins,effective,dependencyFingerprint:shotBibleDependency(p,segment)!};
}
