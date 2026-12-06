import { agentEnhanceDeliverableRequirements, agentEnhanceTaskSatisfies, agentEnhanceRequirementCorrection } from './enhanceRequirementEvidence';
import { agentDerivedOutputKind, getAgentDerivedCapability, isAgentPaidImageTask } from './derivedCapabilities/index';
import { isAgentDerivedKind } from "./derivedTask";
import { agentDerivedEvidenceCurrent } from "./derivedQuality";
import {assertAgentLocalExecutionTasks,agentLocalExecutionKindAllowed,agentLocalExecutionHasImageProof} from './localExecutionScope';
import {agentGoalContinuationBounds,closeAgentGoalContinuationWindow} from './goalContinuationWindow';
import {validateAgentGoalDeliveryFinalization,preserveUnfinishedAgentGoalDelivery} from './goalDeliveryProtocol';
import {isAgentTaskDisposed,assertAgentTaskDispositionClosed} from './taskDisposition';
import type { AgentGoalCoverage, AgentGoalDeliverable, AgentGoalSupervisorState, AgentRuntimeRun, AgentRuntimeTask, AgentTaskDraft } from "../types";
import { validateAgentPlan } from "./plan";
import type { AgentValidationMode } from './validationMode';
import { expectedReusedAssetKind, isExactReuseRequirement, readReusedAssetReceipt } from './reusedAssetEvidence';
import { assertAgentGoalPreflightTransition, validateAgentGoalPreflightReconciliations, assertAgentGoalToolPreflightTransition, validateAgentGoalToolPreflightReconciliations } from './goalPreflight';
import { AGENT_GOAL_INTERRUPTED_UNKNOWN_STOP_REASON, agentGoalHasPendingReceipt } from './goalResume';

import { isNegativeImageReimportSource, isReconciledNegativeImageReuse, validateNegativeImageReconciliations, assertNegativeImageTransition } from './goalNegativeImage';
import {agentTextContract,agentTextExplanationContract} from './content';
import {agentTextSourceFromLedger,assertAgentTextPatchAccepted} from './textRepairSources';
import {agentFingerprint as fp} from './fingerprint';
import {agentContentReviewHasPendingResult} from './knownInvalidContentReview';
import { assertAgentGoalUserSource } from './goalSource';
import { agentTextDeliverableRequirements, agentTextDeliverableTaskIds } from './textDeliverables';

const text = (value: unknown, max = 1200) => typeof value === "string" && !!value.trim() && value.length <= max && !/data:[^;]+;base64,/i.test(value);
const clone = <T,>(value: T): T => structuredClone(value);
const clauses = (goal: string) => goal.split(/[，,。；;\n]|但是|不过|然而|但/).map(s => s.trim()).filter(Boolean);
const negative = (clause: string) => /不要|不必|无需|不得|禁止|不生成|不制作|不输出|不写|不调整|不排版|先不|暂不|避免|不需要/.test(clause);
/** 明确否定只收紧权限，不由名词命中反推生成授权。 */
export function agentGoalProhibitedKinds(goal: string): Set<string> {
  const result = new Set<string>();
  for (const clause of clauses(goal).filter(negative)) {
    // “不要把图片降到1K”等质量约束不是禁止图片生成，否定必须实际修饰生成/布局动作。
    const prohibition = "(?:不要|不必|无需|不得|禁止|不需要|避免|先不|暂不|不)(?:再|额外|重新|新增|继续|自动|实际|任何|进行|去)*";
    const mediaAction = `${prohibition}(?:生成|制作|绘制|产出|交付|输出|生图)`;
    if (new RegExp(`${mediaAction}[^，,。；;\\n]{0,30}(?:图片|图像|海报|参考图)|${prohibition}生图`).test(clause)) result.add("image");
    if (new RegExp(`${mediaAction}[^，,。；;\\n]{0,30}(?:视频|影片|短片|成片)`).test(clause)) result.add("video");
    if (new RegExp(`${mediaAction}[^，,。；;\\n]{0,30}(?:音频|配音|旁白|音乐|音效)`).test(clause)) result.add("audio");
    if (new RegExp(`${prohibition}(?:调整|改变|重排|整理|移动)[^，,。；;\\n]{0,20}(?:布局|排版|画布|节点)|${prohibition}(?:排版|布局)`).test(clause)) result.add("layout");
  }
  return result;
}
export function assertAgentGoalTaskScope(run: Pick<AgentRuntimeRun, "goal" | "questions" | "localExecutionScope">, tasks: ReadonlyArray<Pick<AgentTaskDraft, "kind"> & Partial<Pick<AgentTaskDraft,"data">>>): void {
  const prohibited = agentGoalProhibitedKinds([run.localExecutionScope?.originalGoal??run.goal, ...run.questions.filter(q => q.answer).map(q => q.answer!)].join("\n"));
  if(tasks.some(t=>!agentLocalExecutionKindAllowed(run,t.kind)))throw Error('本目标不允许该生成种类');
  if(run.localExecutionScope)for(const t of tasks.filter(t=>t.data))assertAgentLocalExecutionTasks(run,[t as Pick<AgentTaskDraft,'kind'|'data'>]);
  if (tasks.some(t => (isAgentPaidImageTask(t.kind, t.data ?? {}) || getAgentDerivedCapability(t.kind)?.multiStage && getAgentDerivedCapability(t.kind)?.costClass === "paid") && prohibited.has("image") || t.kind === "imageGen" && prohibited.has("image") || t.kind === "videoGen" && prohibited.has("video") || t.kind === "comfy" && (prohibited.has("image") || prohibited.has("video")&&!agentLocalExecutionHasImageProof(run)) || isAgentDerivedKind(t.kind) && (agentDerivedOutputKind(t.kind) === "audio" ? prohibited.has("audio") : prohibited.has("image") && prohibited.has("video")))) throw Error("原目标或真实补答明确禁止该媒体生成，未规划、落图或提交");
}

/** 本地提取原文中可核对的下限；语义拆解另由首轮总控冻结，二者取并集。 */
export function inferAgentGoalDeliverables(goal: string): AgentGoalDeliverable[] {
  const rows: AgentGoalDeliverable[] = [];
  const positive = clauses(goal).filter(c => !negative(c) && !isNegativeImageReimportSource(c));
  const add = (id: string, title: string, kind: AgentGoalDeliverable["kind"], sourceText: string, minCount = 1, scope?: "board" | "task") => rows.push({ id, title, kind, sourceText, minCount, ...(scope ? { scope } : {}), source: "original-goal", required: true });
  add("full-goal", "逐项复核完整原始目标", "goal", goal);
  const script = positive.find(c => /(?:写|创作|编写|制作|提供|交付|输出|生成)[^，,。；;\n]{0,12}(?:剧本|脚本|故事|分镜)/.test(c));
  if (script) add("script", "完整剧本/分镜正文", "text", script);
  for (const requirement of agentTextDeliverableRequirements(goal)) {
    if (!script || !script.includes(requirement.sourceText)) add(requirement.id, `${requirement.label}成品`, "text", requirement.sourceText);
  }
  const assets = positive.find(c => /资产|(?:角色|人物|场景|道具)(?:定义|设定|参考图|资产)/.test(c));
  if (assets) add("assets", "角色、场景、道具等资产定义或产物", "assets", assets);
  const cn: Record<string, number> = { 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10 };
  const count = (fragment: string, unit: RegExp) => { const m = fragment.match(unit); if (!m) return 1; return Number(m[1]) || cn[m[1]] || 1; };
  for (const [index, clause] of positive.entries()) {
    if (/图片|图像|海报|关键帧|参考图|生图|张.*图/.test(clause) && /生成|制作|绘制|画|设计|产出|提供|交付|生图/.test(clause)) add(rows.some(r => r.kind === "image") ? `images-${index}` : "images", clause, "image", clause, count(clause, /([0-9]+|[一二两三四五六七八九十])\s*(?:张|幅|个|套)/));
    if (/放大|矢量化|转(?:为|成)?矢量|裁剪|切图|抠图|改尺寸|调整尺寸/.test(clause)) add(`derived-${index}`, clause, /视频|影片|短片|成片/.test(clause) || /视频|影片|短片/.test(goal) && !/图片|图像|海报/.test(goal) ? "video" : "image", clause);
    if (/视频|影片|短片|成片/.test(clause) && /生成|制作|合成|导出|提供|交付|剪辑/.test(clause)) add(rows.some(r => r.kind === "video") ? `videos-${index}` : "videos", clause, "video", clause, count(clause, /([0-9]+|[一二两三四五六七八九十])\s*(?:段|个|条|部)/));
    if (/音频|朗读|配音|旁白|音乐|音效/.test(clause) && /生成|制作|合成|朗读|交付|输出/.test(clause) && !/视频|影片|短片|成片/.test(clause)) add(`audio-${index}`, clause, "audio", clause);
    if (/排版|整理.*画布|布局|画布.*整理/.test(clause)) add(`layout-${index}`, clause, "layout", clause, 1, /整个画布|全画布|全部画布/.test(clause) ? "board" : "task");
  }
  add("delivery", "真实产物和原图库交付记录", "delivery", goal);
  return rows;
}

export function createAgentGoalState(goal: string, modelKey: string, modelsSignature: string, now = Date.now(), originalUserGoal?: string): AgentGoalSupervisorState {
  if (!text(goal, 12000) || !text(modelKey, 256) || !text(modelsSignature, 256)) throw Error("持久目标的原文、模型或版本无效");
  if (originalUserGoal !== undefined) assertAgentGoalUserSource(goal, originalUserGoal);
  return { schemaVersion: 1, enabled: true, originalGoal: goal, ...(originalUserGoal !== undefined ? { originalUserGoal } : {}), phase: "ready", round: 0, maxRounds: 16,
    modelKey, modelsSignature, autoResume: true, deliverables: inferAgentGoalDeliverables(goal), receipts: [], toolReceipts: [], coverage: [], reworkCount: 0, reworkedTaskIds: [], createdAt: now, updatedAt: now };
}

export function freezeAgentGoalManifest(run: AgentRuntimeRun, requirements: AgentGoalDeliverable[]): AgentGoalDeliverable[] {
  const goal = run.goalSupervisor!;
  if (goal.manifestFrozen || !Array.isArray(requirements) || !requirements.length || requirements.length > 16) throw Error("需求清单须在首轮一次冻结");
  const rows = requirements.map(row => {
    if (!row || !/^[A-Za-z][A-Za-z0-9_-]{0,63}$/.test(row.id) || !text(row.title, 600) || !text(row.sourceText, 12000) || !goal.originalGoal.includes(row.sourceText) || !["text", "image", "video", "audio", "assets", "layout", "delivery", "goal"].includes(row.kind) || row.minCount !== undefined && (!Number.isInteger(row.minCount) || row.minCount < 1 || row.minCount > 120) || row.scope !== undefined && !["board", "task"].includes(row.scope)) throw Error("需求条目必须绑定原文来源、真实种类和有界数量");
    return { ...row, source: "original-goal" as const, required: true as const };
  });
  if (rows.some(row => agentGoalProhibitedKinds(run.localExecutionScope?.originalGoal??goal.originalGoal).has(row.kind) && !(row.kind === 'image' && isExactReuseRequirement(row.sourceText ?? '')))) throw Error("不能把原目标明确禁止的生成或布局冻结为必交付项");
  if (new Set(rows.map(r => r.id)).size !== rows.length) throw Error("需求条目ID重复");
  const existing = goal.deliverables;
  if (rows.some(row => existing.some(e => e.id === row.id && JSON.stringify(e) !== JSON.stringify(row)))) throw Error("原文提取的必需条目不可删改或降低数量");
  const result = [...existing, ...rows.filter(r => !existing.some(e => e.id === r.id))];
  if (result.length > 24) throw Error("需求清单超过24项，须合并同类原文要求");
  return result;
}

/** 只追加新ID；旧任务、attempt、资产、输入与用户编辑逐字段保留。 */
export function agentGoalCurrentPassedTexts(run:AgentRuntimeRun):AgentRuntimeTask[]{return run.tasks.filter(t=>{try{
  const a=t.attempts[t.attempts.length-1];if(t.kind!=='llmText'||!t.textContract||t.status!=='succeeded'||t.contentReviewPending||a?.status!=='done'||!a.outputFingerprint||a.outputFingerprint!==t.outputFingerprint||!a.signature||a.signature!==t.inputSignature
    ||fp(a.request?.contractSnapshot)!==fp(t.textContract)||t.attempts.some(a=>['submitted','unknown'].includes(a.status)||a.contentReviews?.some(r=>agentContentReviewHasPendingResult(run,t.id,a.id,r))))return false;
  if(JSON.parse(a.request!.user).originalRequirements!==run.contentPolicy?.source||agentTextSourceFromLedger(run,t,a).body!==a.textOutput)return false;assertAgentTextPatchAccepted(a,run);return true;
}catch{return false;}});}
const explanationRole=(goal:string,instruction:string)=>!!agentTextExplanationContract(goal.replace(/^\s*追加/,'写'),instruction.replace(/^\s*追加/,'写'));
function assertGoalAppendPolicy(run:AgentRuntimeRun,drafts:readonly AgentTaskDraft[]):void{
  const passed=agentGoalCurrentPassedTexts(run),source=run.goal.replace(/```[\s\S]*?(?:```|$)|“[^”]*”|‘[^’]*’|「[^」]*」|『[^』]*』/g,' '),singleScript=/(?:仅|只)(?:写|编写|生成|创作|输出|交付)\s*一(?:份|篇|段|部)[^。；;，,\n]{0,25}(?:剧本|脚本)/.test(source);
  const noteRequirements=run.goalSupervisor!.deliverables.filter(d=>d.required&&d.kind==='text'&&d.sourceText&&explanationRole(d.sourceText,d.sourceText)),singleNote=noteRequirements.length===1&&(noteRequirements[0].minCount??1)===1&&/(?:一[份段篇][^。；;\n]{0,25}|追加(?:约|大概)?\s*\d{1,4}\s*(?:字|汉字|字符)[^。；;\n]{0,20})(?:交付说明|创作说明)/.test(noteRequirements[0].sourceText!)&&!/(?:两|二|三|四|[2-9]\d*)\s*(?:份|段|篇)[^。；;\n]{0,12}(?:交付|创作)说明/.test(source);
  const sameInputs=(a:AgentTaskDraft,b:AgentRuntimeTask)=>fp([...a.dependsOn].sort())===fp([...b.dependsOn].sort())&&fp([...a.inputs].sort())===fp([...b.inputs].sort());
  for(const t of drafts){
    if(t.kind==='prompt'||t.kind==='note'){
      const own=t.goal.trim(),body=String(t.data.text??''),roleGoal=own.replace(/```[\s\S]*?(?:```|$)|“[^”]*”|‘[^’]*’/g,' ');
      // 资料正文可以讲解工具协议；本项若同时要求真正执行，不能借“记录”前缀放行。
      const toolAction='(?:调用|执行|使用)[^。；;\\n]{0,60}(?:assets\\.(?:search|reuse)|canvas\\.arrange)',assetAction='(?:(?:调用|执行)[^。；;\\n]{0,30}(?:资产|图片)[^。；;\\n]{0,20}(?:复用|搜索)|(?:复用|搜索)[^。；;\\n]{0,30}(?:资产|图片))',layoutAction='(?:规范|调整|应用|整理|移动|排版|执行)[^。；;\\n]{0,20}(?:画布|排版|布局)',action=`(?:${toolAction}|${assetAction}|${layoutAction})`,adverbs='(?:(?:请|务必|实际|真正|直接|自动|继续|立即|先)\\s*)*';
      const listedProcedure=/^列出[^。；;\n]+的(?:要求|步骤)[。]?$/u.test(roleGoal);
      // 英文只识别明确的工具ID动作及并列职责，不把how to说明当作实际调用。
      const englishAction='(?:call|execute|use|apply)\\s+(?:assets\\.(?:search|reuse)|canvas\\.arrange)\\b',englishDeclared=new RegExp(`^(?:please\\s+)?${englishAction}`,'i').test(roleGoal)||new RegExp(`\\b(?:and(?:\\s+then)?|then)\\s+${englishAction}`,'i').test(roleGoal);
      const declaredAction=!listedProcedure&&(englishDeclared||clauses(roleGoal).filter(c=>!negative(c)).some(c=>new RegExp(`^${adverbs}${action}`).test(c)||new RegExp(`(?:并(?:且)?|同时|然后|之后|后|再|且)\\s*${adverbs}${action}`).test(c)));
      const record=(/^(?:记录|摘录|保存|引用|说明|解释|明确.*约束|列出.*(?:要求|步骤))/.test(roleGoal)||/^(?:record|document|explain)\b/i.test(roleGoal))&&!declaredAction;
      const explicitTool=clauses((own+'\n'+body).replace(/```[\s\S]*?(?:```|$)|“[^”]*”|‘[^’]*’/g,' ')).filter(c=>!negative(c)).some(c=>/(?:调用|执行|使用)[^。；;\n]{0,60}(?:assets\.(?:search|reuse)|canvas\.arrange)/.test(c));
      if(declaredAction||!record&&(explicitTool||/(?:复用|搜索)[^。；;\n]{0,30}(?:资产|图片)|(?:规范|调整|应用|整理|执行)[^。；;\n]{0,20}(?:画布|排版)|排版整个画布/.test(own)))throw Error('工具动作必须使用真实tool回执，不能用静态prompt/note说明冒充执行');
    }
    if(t.kind!=='llmText'||t.data.op!=='custom')continue;const contract=agentTextContract(t.goal,String(t.data.custom??''));
    if(singleScript&&contract?.kind==='script'&&passed.some(p=>p.textContract?.kind==='script'))throw Error('原文明示单份剧本已完成并通过实际审核，不能换别名重复生成');
    if(singleNote&&contract?.kind==='text'&&explanationRole(t.goal,contract.instruction)&&passed.some(p=>p.textContract?.kind==='text'&&explanationRole(p.goal,p.textContract.instruction)&&sameInputs(t,p)))throw Error('同一原文说明职责与已通过上游已满足，不能换别名重复追加');
  }
}
export function appendAgentGoalPlan(run: AgentRuntimeRun, drafts: AgentTaskDraft[], contextIds = Object.keys(run.contextSignatures ?? {})): AgentRuntimeTask[] {
  if (!run.goalSupervisor?.enabled || !run.applied) throw Error("仅已落图的新持久目标允许增量续批");
  assertAgentGoalTaskScope(run, drafts);
  if (!Array.isArray(drafts) || !drafts.length || drafts.length > 8 || run.tasks.length + drafts.length > 32) throw Error("每次续批追加1–8项，原目标总计最多32项");
  const existing = run.tasks.map(t => { const { id, goal, kind, data, dependsOn, inputs, agent, skills, priority } = t; return { id, goal, kind, data, dependsOn, inputs, agent, skills, priority }; });
  validateAgentPlan({ summary: "持久目标安全增量", assumptions: [], questions: [], tasks: [...existing, ...drafts] }, contextIds, { historicalTaskIds: existing.map(t => t.id) });
  assertGoalAppendPolicy(run,drafts);
  const oldIds = new Set(run.tasks.map(t => t.id));
  const tasks=[...run.tasks, ...drafts.filter(t => !oldIds.has(t.id)).map(t => ({ ...clone(t), nodeId: `${run.id}_${t.id}`, status: "pending" as const, attempts: [], outputAssetIds: [], quality: [] }))];
  for(const p of run.taskDispositions??[])assertAgentTaskDispositionClosed({...run,tasks},p.grant.taskIds);
  return tasks;
}

function taskEvidence(task: AgentRuntimeTask): boolean {
  if (task.status !== "succeeded" || !task.outputFingerprint) return false;
  if (isAgentDerivedKind(task.kind)) return task.outputAssetIds.length > 0 && !!task.attempts[task.attempts.length - 1]?.derived;
  if (["imageGen", "videoGen", "comfy"].includes(task.kind)) return task.outputAssetIds.length > 0;
  if (task.kind === "llmText") return !!task.attempts.some(a => a.status === "done" && !!a.textOutput?.trim()) || !!task.acceptedStaticText?.text.trim();
  return true;
}
/** 覆盖引用只核真实apply基本归属；完整坐标、语义分区和来源仍由S3共享门复核。 */
function layoutApplyEvidence(run:AgentRuntimeRun,r:NonNullable<AgentGoalSupervisorState['toolReceipts']>[number],scope?:'board'|'task'):boolean{
  const data=r.result?.data as{applied?:boolean;receipt?:{schemaVersion?:number;boardId?:string;scope?:string;runId?:string;nodePositions?:unknown[]}}|undefined,receipt=data?.receipt;
  if(r.tool!=='canvas.arrange'||r.status!=='done'||r.result?.kind!=='done'||r.args?.operation!=='apply'||data?.applied!==true||receipt?.schemaVersion!==1||receipt.boardId!==run.boardId||receipt.runId!==undefined&&receipt.runId!==run.id)return false;
  if(scope==='board'?receipt.scope!=='board':!(receipt.scope==='board'||receipt.scope==='task'&&receipt.runId===run.id))return false;
  if(!Array.isArray(receipt.nodePositions)||!receipt.nodePositions.length)return false;
  const rows=receipt.nodePositions as Array<{id?:unknown;x?:unknown;y?:unknown;parentId?:unknown}>;
  return rows.every(p=>p&&typeof p==='object'&&typeof p.id==='string'&&!!p.id.trim()&&typeof p.x==='number'&&Number.isFinite(p.x)&&typeof p.y==='number'&&Number.isFinite(p.y)&&(p.parentId===undefined||typeof p.parentId==='string'))&&new Set(rows.map(p=>p.id)).size===rows.length;
}

/** 本地只核对结构覆盖和真实执行证据；语义/视觉质量仍由后续质量模块审查。 */
export function verifyAgentGoalCompletion(run: AgentRuntimeRun, coverage: AgentGoalCoverage[], mode: AgentValidationMode = 'current'): { ok: boolean; reason?: string } {
  const goal = run.goalSupervisor;
  if (!goal?.enabled) return { ok: false, reason: "旧run没有持久目标总控，不改写原完成语义" };
  if (!goal.manifestFrozen) return { ok: false, reason: "原始目标需求清单尚未完成语义拆解与冻结" };
  if (run.tasks.some(t => !isAgentTaskDisposed(run,t.id) && (t.kind === 'videoDub' || t.kind === 'sceneComposite' || t.kind === 'imageEdit' && t.data.operation === 'mark') && (t.manualMedia?.status !== 'completed' || t.status !== 'succeeded'))) return { ok: false, reason: '仍有人工操作未完成或未核对实际结果，不能完成目标' };
  if (!Array.isArray(coverage) || !coverage.length) return { ok: false, reason: "交付清单没有覆盖证据，不能完成" };
  const textRequirements = mode === 'historical' ? [] : agentTextDeliverableRequirements(goal.originalUserGoal ?? goal.originalGoal, run.questions.filter(q => q.answer).map(q => q.answer!));
  for (const requirement of textRequirements) {
    const matches = agentTextDeliverableTaskIds(requirement, run.tasks, run.goal);
    if (!run.tasks.some(t => !isAgentTaskDisposed(run, t.id) && matches.includes(t.id) && taskEvidence(t))) return { ok: false, reason: `文字交付不完整：用户要求的${requirement.label}文字成品尚未产出，画面描述与原话不能代替正文。` };
  }
  const required = goal.deliverables.filter(d => d.required);
  const ids = new Set(coverage.map(c => c.deliverableId));
  if (ids.size !== coverage.length || required.some(d => !ids.has(d.id)) || coverage.some(c => !required.some(d => d.id === c.deliverableId))) return { ok: false, reason: "交付覆盖必须逐项对应原目标清单，不能遗漏或冒认" };
  for (const row of coverage) {
    if (!text(row.evidence, 1200) || !Array.isArray(row.taskIds) || new Set(row.taskIds).size !== row.taskIds.length || row.toolReceiptIds !== undefined && (!Array.isArray(row.toolReceiptIds) || row.toolReceiptIds.length > 16 || new Set(row.toolReceiptIds).size !== row.toolReceiptIds.length)) return { ok: false, reason: "交付证据或关联任务无效" };
    const requirement = required.find(d => d.id === row.deliverableId)!;
    const exactReuse = isExactReuseRequirement(requirement.sourceText ?? '') || isReconciledNegativeImageReuse(run, requirement.id, requirement.sourceText ?? '', row.toolReceiptIds ?? [], coverage);
    const reused: ReturnType<typeof readReusedAssetReceipt>[] = [];let referencedLayout=false;
    try {for(const id of row.toolReceiptIds??[]){const rows=goal.toolReceipts?.filter(r=>r.id===id)??[],tool=rows[0];if(rows.length!==1)throw Error('交付工具回执身份缺失或重复');if(tool.tool==='assets.reuse')reused.push(readReusedAssetReceipt(run,id));else if(layoutApplyEvidence(run,tool,requirement.kind==='layout'?requirement.scope:undefined))referencedLayout=true;else throw Error('交付只能引用真实原样复用或当前范围已采用的排版回执，搜索/预览/未知不算成果');}} catch (e) { return { ok: false, reason: String(e) }; }
    const overall = requirement.kind === 'goal' || requirement.kind === 'delivery';
    if (!row.taskIds.length && !(overall && reused.length || ['assets', 'image'].includes(requirement.kind ?? '') && exactReuse && reused.length || requirement.kind === 'layout' && (reused.length||referencedLayout))) return { ok: false, reason: '交付条目缺少真实任务、明确原样复用或真实排版采用回执' };
    if(row.taskIds.some(id=>isAgentTaskDisposed(run,id)))return{ok:false,reason:"永久封存任务不能采用为交付证据"};
    const tasks = row.taskIds.map(id => run.tasks.find(t => t.id === id));
    if (tasks.some(t => t && isAgentDerivedKind(t.kind) && !agentDerivedEvidenceCurrent(run, t, mode))) return { ok: false, reason: "派生交付缺少当前同源确定性校验回执" };
    if (tasks.some(t => !t || !taskEvidence(t!))) return { ok: false, reason: `交付项 ${row.deliverableId} 缺少真实成功节点产物` };
    if ((row.deliverableId === "full-goal" || requirement.kind === 'delivery') && !reused.length && tasks.every(t => t!.kind === "prompt" || t!.kind === "note")) return { ok: false, reason: "原始目标不能由静态任务清单自证完成" };
    if (mode !== 'historical') for (const enhancement of agentEnhanceDeliverableRequirements(run, requirement)) {
      if (!tasks.some(t => t && agentEnhanceTaskSatisfies(run, t, enhancement))) return { ok: false, reason: `交付项 ${requirement.id} 缺少同源且尺寸达标的真实放大产物；${agentEnhanceRequirementCorrection(enhancement)}` };
    }
    const reuseKind = requirement.kind === 'image' ? 'image' : expectedReusedAssetKind(requirement.sourceText ?? '');
    if (['assets', 'image'].includes(requirement.kind ?? '') && exactReuse && new Set(reused.filter(r => r.kind === reuseKind).map(r => r.assetId)).size < (requirement.minCount ?? 1)) return { ok: false, reason: '原样复用资产要求缺少原文指定类型的足量真实回执，不能由提示词或正文替代媒体' };
    if (requirement.kind === 'assets' && !exactReuse && !/定义|设定|清单|方案/.test(requirement.sourceText ?? '')) {
      const assets = new Set(tasks.flatMap(t => t!.outputAssetIds.filter(id => t!.attempts.some(a => a.status === 'done' && a.assetIds?.includes(id)))));
      if (assets.size < (requirement.minCount ?? 1)) return { ok: false, reason: '资产产物要求缺少真实登记产物，不能由任意正文假覆盖' };
    }
    if (requirement.kind === "image" || requirement.kind === "video" || requirement.kind === "audio") {
      const assets = new Set(tasks.filter(t => requirement.kind === "image" ? t!.kind === "imageGen" || t!.kind === "comfy" || ["image", "vector"].includes(agentDerivedOutputKind(t!.kind) ?? "") : requirement.kind === "audio" ? agentDerivedOutputKind(t!.kind) === "audio" : t!.kind === "videoGen" || t!.kind === "comfy" || agentDerivedOutputKind(t!.kind) === "video").flatMap(t => t!.outputAssetIds.filter(id => t!.attempts.some(a => a.status === "done" && a.assetIds?.includes(id)))));
      if (requirement.kind === 'image' && exactReuse) reused.filter(r => r.kind === 'image').forEach(r => assets.add(r.assetId));
      if (assets.size < (requirement.minCount ?? 1)) return { ok: false, reason: `交付项 ${requirement.id} 缺少至少${requirement.minCount ?? 1}份真实${requirement.kind}产物` };
    }
    if (requirement.kind === 'text' && mode !== 'historical') {
      for (const writing of agentTextDeliverableRequirements(requirement.sourceText)) {
        const matches = agentTextDeliverableTaskIds(writing, run.tasks, run.goal);
        if (!tasks.some(t => t && matches.includes(t.id))) return { ok: false, reason: `交付项 ${requirement.id} 缺少${writing.label}成品，不能引用画面描述充当正文。` };
      }
    }
    if (requirement.kind === "text" && !tasks.some(t => t!.kind === "llmText" && taskEvidence(t!))) return { ok: false, reason: `交付项 ${requirement.id} 缺少实际正文` };
    if (requirement.kind === "layout" && !goal.toolReceipts?.some(r=>layoutApplyEvidence(run,r,requirement.scope))) return { ok: false, reason: "原目标要求的画布排版没有真实apply回执" };
  }
  if (run.tasks.some(t => !isAgentTaskDisposed(run,t.id)&&(["running", "ready", "pending"].includes(t.status)||t.contentReviewPending||t.attempts.some(a => ["intent","submitted", "unknown"].includes(a.status)||a.contentReviews?.some(v=>agentContentReviewHasPendingResult(run,t.id,a.id,v)))))) return { ok: false, reason: "仍有执行中、待执行或未知结果，不能完成目标" };
  return { ok: true };
}

export const agentGoalSupervisorCost = (run: Pick<AgentRuntimeRun, "goalSupervisor">) => (run.goalSupervisor?.receipts ?? []).reduce((sum, r) => sum + (r.estimatedCost ?? 0), 0);

export function validateAgentGoalRun(run: AgentRuntimeRun, mode: AgentValidationMode = 'current'): void {
  const g = run.goalSupervisor;
  if (g === undefined) return;
  if (g.originalUserGoal !== undefined) assertAgentGoalUserSource(g.originalGoal, g.originalUserGoal);
  validateNegativeImageReconciliations(run);
  validateAgentGoalPreflightReconciliations(run);
  validateAgentGoalToolPreflightReconciliations(run);
  if (run.mode !== "autonomous" || g.schemaVersion !== 1 || g.enabled !== true || g.originalGoal !== run.goal || !["ready", "supervising", "executing", "waiting_user", "completed", "stopped"].includes(g.phase)
    || !Number.isInteger(g.round) || g.round < 0 || g.round > g.maxRounds || g.maxRounds < 1 || g.maxRounds > 16 || g.modelKey.length > 256 || g.modelsSignature.length > 256
    || !Array.isArray(g.deliverables) || !g.deliverables.length || g.deliverables.length > 24 || !Array.isArray(g.receipts) || g.receipts.length > agentGoalContinuationBounds(run).maxRawReceipts
    || !Number.isInteger(g.reworkCount) || g.reworkCount < 0 || g.reworkCount > 4 || g.reworkedTaskIds.length > 4 || new Set(g.reworkedTaskIds).size !== g.reworkedTaskIds.length) throw Error("持久目标状态或有限上限无效");
  const deliverableIds = new Set(g.deliverables.map(d => d.id));
  if (deliverableIds.size !== g.deliverables.length || !deliverableIds.has("full-goal") || g.deliverables.some(d => !text(d.id, 64) || !text(d.title, 600) || d.required !== true || !text(d.sourceText, 12000) || !g.originalGoal.includes(d.sourceText))) throw Error("原目标交付清单无效");
  const receiptIds = new Set(g.receipts.map(r => r.id));
  const abandoned = g.decisionAbandonments;
  if (abandoned !== undefined && (!Array.isArray(abandoned) || abandoned.length > g.receipts.length || new Set(abandoned.map(p => p.receiptId)).size !== abandoned.length
    || abandoned.some(p => !g.receipts.some(r => r.id === p.receiptId && r.status === 'unknown' && !r.responseText && fp(r) === p.receiptFingerprint)))) throw Error('旧取消决定确认与原回执不符');
  if (receiptIds.size !== g.receipts.length || g.receipts.some(r => !text(r.id, 128) || !Number.isInteger(r.round) || r.round < 1 || r.round > g.maxRounds || !text(r.model, 256) || !text(r.request?.system, 30000) || !text(r.request?.user, 60000)
    || !["intent", "received", "accepted", "invalid", "unknown", "unsubmitted"].includes(r.status) || r.estimatedCost !== null && (!Number.isFinite(r.estimatedCost) || r.estimatedCost < 0))) throw Error("总控模型调用回执无效");
  validateAgentGoalDeliveryFinalization(run, mode);
  if (g.phase === "completed" && !verifyAgentGoalCompletion(run, g.coverage, mode).ok) throw Error("目标完成状态缺少完整交付覆盖");
  if (g.phase === "waiting_user" && (!g.question || !text(g.question.id, 64) || !text(g.question.text, 600))) throw Error("等待用户状态缺少关键问题");
  if (g.question?.requirementChange !== undefined && typeof g.question.requirementChange !== "boolean") throw Error("关键问题的requirementChange必须是布尔值");
  if (g.answerHistory && (!Array.isArray(g.answerHistory) || g.answerHistory.length > 16 || new Set(g.answerHistory.map(q => q.id)).size !== g.answerHistory.length || g.answerHistory.some(q => !text(q.id, 64) || !text(q.text, 600) || !text(q.answer, 2400) || q.requirementChange !== undefined && typeof q.requirementChange !== "boolean" || q.requirementChange !== false && !run.questions.some(saved => JSON.stringify(saved) === JSON.stringify(q))))) throw Error("累计真实问答中的需求回答必须完整同步原任务约束，不能覆盖、遗漏或重问已答项");
}

/** 账本只允许追加调用意图和有限状态迁移，旧回执/原目标不可改写。 */
export function assertAgentGoalTransition(before: AgentGoalSupervisorState | undefined, after: AgentGoalSupervisorState | undefined): void {
  assertNegativeImageTransition(before, after);
  assertAgentGoalPreflightTransition(before, after);
  assertAgentGoalToolPreflightTransition(before, after);
  if (!before) { if (after && after.receipts.some(r => r.status !== "intent")) throw Error("新总控须先保存提交意图"); return; }
  if (!after || before.originalGoal !== after.originalGoal || before.originalUserGoal !== after.originalUserGoal || before.modelKey !== after.modelKey || before.modelsSignature !== after.modelsSignature || before.createdAt !== after.createdAt
    || before.manifestFrozen && !after.manifestFrozen || before.deliverables.some(old => !after.deliverables.some(n => JSON.stringify(n) === JSON.stringify(old)))) throw Error("原目标、模型或既有交付项不可删除改写");
  const oldTools = before.toolReceipts ?? [], newTools = after.toolReceipts ?? [];
  const oldAnswers = before.answerHistory ?? [], newAnswers = after.answerHistory ?? [];
  const oldAbandoned = before.decisionAbandonments ?? [], newAbandoned = after.decisionAbandonments ?? [];
  if (newAbandoned.length < oldAbandoned.length || oldAbandoned.some((p, i) => JSON.stringify(p) !== JSON.stringify(newAbandoned[i]))
    || newAbandoned.length > after.receipts.length || newAbandoned.length > oldAbandoned.length && (before.phase !== 'stopped' || before.pauseReason !== 'user' || after.phase !== 'ready'
      || newAbandoned.slice(oldAbandoned.length).some(p => !before.receipts.some(r => r.id === p.receiptId && r.status === 'unknown' && !r.responseText && fp(r) === p.receiptFingerprint)))) throw Error('旧取消决定只能在真人继续时追加确认，既有确认不可改写');
  if (newAnswers.length < oldAnswers.length || newAnswers.length > oldAnswers.length + 1 || oldAnswers.some((q, i) => JSON.stringify(q) !== JSON.stringify(newAnswers[i]))) throw Error("已确认问答历史只允许逐条追加，不能删除改写");
  if (newTools.length < oldTools.length || newTools.length > oldTools.length + 1 || newTools.length > 16 || oldTools.some((old, i) => { const next = newTools[i]; return !next || old.id !== next.id || old.tool !== next.tool || JSON.stringify(old.args) !== JSON.stringify(next.args) || old.status !== "intent" && JSON.stringify(old) !== JSON.stringify(next); })) throw Error("工具提交账本不得改写或重发终态");
  const terminal = new Set(["accepted", "invalid", "unknown", "unsubmitted"]);
  if (after.receipts.length < before.receipts.length || after.receipts.length > before.receipts.length + 1) throw Error("总控回执只能逐笔追加");
  before.receipts.forEach((old, index) => {
    const next = after.receipts[index];
    if (!next || old.id !== next.id) throw Error("总控回执顺序或身份被改写");
    if (terminal.has(old.status)) { if (JSON.stringify(old) !== JSON.stringify(next)) throw Error("既有总控终态回执不可改写"); return; }
    if (old.status === "received" ? !["received", "accepted", "invalid"].includes(next.status) : !["intent", "received", "unknown", "unsubmitted"].includes(next.status)) throw Error("总控回执状态不得跳过响应保存或退为未知");
    if (old.status === "received" && old.responseText !== next.responseText) throw Error("已收到总控原文不可改写");
  });
}

/** 恢复依据原待决账本分辨未知与已采用决定，不重放决定或复制任务、节点、资产。 */
export function recoverAgentGoalRuns<T extends AgentRuntimeRun>(runs: T[]): T[] {
  return runs.map(original => {
    const run=(original.goalContinuationWindow?.startedAt&&!original.goalContinuationWindow.closed&&original.goalSupervisor?.phase!=='completed')?({...closeAgentGoalContinuationWindow(original,'应用重载，已启动续做窗口永久封口'),status:'needs_review' as const,goalSupervisor:{...original.goalSupervisor!,phase:'stopped' as const,autoResume:false,pauseReason:'unknown' as const,stopReason:'应用重载，已启动续做窗口永久封口'}} as T):original;
    const g = run.goalSupervisor;
    if (!g) return run;
    // 旧新协议若曾在两次落盘之间中断，只保留已接受原文；无新模型、重投或补写完成。
    const held=preserveUnfinishedAgentGoalDelivery(run);if(held!==run)return held;
    const preserveStop = run.status === "canceled" || g.pauseReason === "user" || ["stopped", "waiting_user", "completed"].includes(g.phase);
    const interrupted = !preserveStop && ["executing", "supervising"].includes(g.phase);
    const freshIntent = g.receipts.some(r => r.status === "intent") || g.toolReceipts?.some(r => r.status === "intent");
    if (!interrupted && !freshIntent) return run;
    const uncertain = !preserveStop && (freshIntent || interrupted && agentGoalHasPendingReceipt(run));
    return { ...run, goalSupervisor: { ...g,
      ...(uncertain ? { phase: "stopped" as const, autoResume: false, pauseReason: "unknown" as const, stopReason: AGENT_GOAL_INTERRUPTED_UNKNOWN_STOP_REASON } : interrupted ? { phase: "ready" as const } : {}),
      toolReceipts: g.toolReceipts?.map(r => r.status === "intent" ? { ...r, status: "unknown" as const } : r),
      receipts: g.receipts.map(r => r.status === "intent" ? { ...r, status: "unknown" as const, finishedAt: Date.now(), error: AGENT_GOAL_INTERRUPTED_UNKNOWN_STOP_REASON } : r) } };
  });
}
