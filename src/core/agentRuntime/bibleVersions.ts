import type { AgentBibleSelection, AgentBibleArtifactKind, AgentBibleCompilation, AgentBibleEntry, AgentBibleIdentity, AgentBibleLink, AgentBibleSource, AgentBibleVersion, AgentRuntimeRun, AgentRuntimeTask, AgentTaskAttempt, AppNode, AssetItem, DirectorCharacter, DirectorProject, ScriptDocument } from '../types';
import { agentTextRepairSourceFields, renderAgentTextCandidate } from '../canvasTask/textContract';
import { parseJsonLoose } from '../utils';
import { agentTextSourceFromLedger, assertAgentTextCurrentSourceProtection } from './textRepairSources';
import { assertAgentBibleTextAccepted } from './content';

type Fingerprint = (value: unknown) => string;
export type AgentBiblePorts = {
  /** 根传现有agentFingerprint；不是可信授权或文件SHA。 */
  fingerprint: Fingerprint;
  /** 根用真实bridge签名/输入资产收集器及agentRequiredTextReferences生成，禁止直接抄attempt旧值。 */
  describeTask: (run: AgentRuntimeRun, task: AgentRuntimeTask) => { signature: string; inputAssetIds: string[]; requiredAssetIds: string[] };
};
const kinds = new Set(['script', 'character', 'scene', 'storyboard', 'style', 'prop']);
function requireValue(value: unknown, message: string): asserts value { if (!value) throw Error(`导演正文来源需核对：${message}`); }
function stable(v: unknown): string { const order = (x: unknown): unknown => Array.isArray(x) ? x.map(order) : x && typeof x === 'object' ? Object.fromEntries(Object.entries(x).filter(([, y]) => y !== undefined).sort(([a], [b]) => a.localeCompare(b)).map(([k, y]) => [k, order(y)])) : x; return JSON.stringify(order(v)); }
const same = (a: unknown, b: unknown) => stable(a) === stable(b);
function unique(values: string[], label: string) { requireValue(Array.isArray(values) && values.every(v => typeof v === 'string' && !!v && v.length <= 256) && new Set(values).size === values.length, `${label}重复或无效`); }
function assetState(a: AssetItem) { return { id: a.id, kind: a.kind, path: a.path, contentHash: a.contentHash, createdAt: a.createdAt, width: a.width, height: a.height, boardId: a.boardId, nodeId: a.nodeId, agentRun: a.agentRun, director: a.director, lineage: a.lineage }; }
function requestScope(run: AgentRuntimeRun, task: AgentRuntimeTask, attempt: AgentTaskAttempt) {
  requireValue(attempt.request && typeof attempt.request.user === 'string' && attempt.request.user.length <= 48000, '缺少实际请求');
  const input = parseJsonLoose<Record<string, unknown>>(attempt.request.user), s = input?.scope as Record<string, unknown> | undefined;
  requireValue(s && s.runId === run.id && s.boardId === run.boardId && s.taskId === task.id && s.nodeId === task.nodeId && Number.isInteger(s.revision) && Number(s.revision) >= 1 && Number(s.revision) <= run.revision, '请求作用域或版本不属于原run/task/node');
  return { input: input!, revision: Number(s.revision) };
}
function effectiveValue(task: AgentRuntimeTask, attempt: AgentTaskAttempt, run: AgentRuntimeRun) {
  const request = attempt.request!, raw = parseJsonLoose<Record<string, unknown>>(attempt.modelResponseText!);
  requireValue(raw, '实际原包不是可重建JSON');
  const body = renderAgentTextCandidate(request, raw);
  requireValue(body === attempt.textOutput, '实际原包无法逐字重建保存正文');
  if (!request.repairBase) return { body, value: raw };
  if (request.repairBase.sourceRequest) return agentTextSourceFromLedger(run, task, attempt);
  const base = request.repairBase, source = task.attempts.find(a => a.id === base.sourceAttemptId);
  requireValue(source && source !== attempt && source.status === 'done' && source.request && !source.request.repairBase && source.modelResponseText === base.modelResponseText && source.request.outputKind === request.outputKind, '字段修正源不属于同任务已完成整稿或原raw已变');
  requestScope(run, task, source);
  const value = parseJsonLoose<Record<string, unknown>>(source.modelResponseText!);
  requireValue(value && renderAgentTextCandidate(source.request, value) === source.textOutput, '字段修正源原包/正文不可重建');
  const input = requestScope(run, task, attempt).input;
  if (base.structureVersion === 2) {
    requireValue(same(input.repairSourceFields, { sourceAttemptId: source.id, sourceSignature: source.signature, fields: agentTextRepairSourceFields(request) }), '字段修正实际源叶或签名不一致');
  } else {
    const previous = input.previousCandidate as { attemptId?: string; sourceSignature?: string; text?: string } | undefined;
    requireValue(previous?.attemptId === source.id && previous.sourceSignature === source.signature && previous.text === source.textOutput, '旧字段修正previousCandidate来源不一致');
  }
  // 实际renderer已验证白名单和每个叶值；这里只取同一个已验证JSON供角色条目映射。
  const replacements = raw.replacements as Record<string, string>;
  for (const [path, text] of Object.entries(replacements)) { const parts = path.split('.'); let target = value; for (const key of parts.slice(0, -1)) target = target[key] as Record<string, unknown>; target[parts[parts.length - 1]] = text; }
  return { body, value };
}
function artifactEntries(kind: AgentBibleArtifactKind, value: Record<string, unknown>, taskId: string, body: string, ownAssets: (text: string) => string[]): AgentBibleEntry[] {
  if (kind === 'character') return (value.content as Array<Record<string, string>>).map((item, index) => ({ contentPath: `content.${index}`, name: item.角色.trim(), body: `角色：${item.角色.trim()}\n设定：${item.设定.trim()}`, assetIds: ownAssets(`${item.角色}\n${item.设定}`) }));
  if (kind === 'scene') return [{ contentPath: 'content', name: `场景·${taskId}`, body: Object.entries(value.content as Record<string, string>).map(([k, v]) => `${k}：${v.trim()}`).join('\n'), assetIds: ownAssets(Object.values(value.content as Record<string, string>).join('\n')) }];
  if (kind === 'style') return [{ contentPath: 'content', name: `风格·${taskId}`, body, assetIds: ownAssets(Object.values(value.content as Record<string, string>).join('\n')) }];
  if (kind === 'prop') return (value.content as Array<Record<string, unknown>>).map((item, index) => ({ contentPath: `content.${index}`, name: (item.道具 as string).trim(), body: ['道具', '外观与材质', '数量与持有关系', '连续性约束'].map(key => `${key}：${(item[key] as string).trim()}`).join('\n') + `\n引用资产：${(item.引用资产 as string[]).length ? (item.引用资产 as string[]).join('、') : '无指定引用'}`, assetIds: [...item.引用资产 as string[]] }));
  return [];
}
function bibleEntity(project: DirectorProject, selection: AgentBibleSelection): { id: string; name: string; continuity?: string; description?: string; assetIds?: string[]; agentBible?: AgentBibleLink } | undefined {
  if (selection.kind === 'style') { const link = project.agentStyleBible; return link ? { id: `${link.runId}_style_${link.taskId}`, name: link.versions[0]?.name ?? '', description: project.ruleSet?.positive.style ?? '', assetIds: [], agentBible: link } : undefined; }
  return selection.kind === 'character' ? project.characters.find(c => c.id === selection.entityId) : project.assetDefinitions?.find(d => d.id === selection.entityId && d.kind === selection.kind);
}
/** 纯校验/映射：不读store、不改项目、不请求模型。只使用明确合同及当前实际末候选。 */
export function compileAgentBibleSources(run: AgentRuntimeRun, nodes: AppNode[], assets: AssetItem[], ports: AgentBiblePorts): AgentBibleCompilation {
  requireValue(run.applied && !!run.id && !!run.boardId && Number.isInteger(run.revision) && run.revision >= 1, 'run未落图或版本无效');
  unique(run.tasks.map(t => t.id), '任务ID'); unique(nodes.map(n => n.id), '节点ID');
  unique(run.tasks.flatMap(t => t.attempts.map(a => a.id)), 'attempt ID');
  const result: AgentBibleCompilation = { sources: [], unverified: [] };
  for (const task of run.tasks.filter(t => t.kind === 'llmText')) {
    const contract = task.textContract;
    if (!contract || !kinds.has(contract.kind)) { result.unverified.push({ taskId: task.id, reason: !contract ? '旧记录无明确合同，不猜goal或回填Bible来源' : '通用text无Style/Prop专用合同，仍UNVERIFIED' }); continue; }
    if (task.status !== 'succeeded') { result.unverified.push({ taskId: task.id, reason: '当前任务尚未确认通过，保留历史不新增Bible版本' }); continue; }
    const attempt = task.attempts[task.attempts.length - 1], node = nodes.find(n => n.id === task.nodeId);
    requireValue(task.nodeId === `${run.id}_${task.id}` && node?.type === 'llmText', '固定节点归属不一致');
    requireValue(!task.contentReviewPending && attempt?.status === 'done' && typeof attempt.textOutput === 'string' && typeof attempt.modelResponseText === 'string' && attempt.modelResponseText.length <= 60000 && attempt.request && Number.isFinite(attempt.finishedAt) && Number(attempt.finishedAt) >= attempt.startedAt, '当前末候选未完成或缺原包/正文');
    assertAgentBibleTextAccepted(run, task, attempt);
    requireValue(![...task.quality, ...(attempt.contentChecks ?? [])].some(c => !c.passed && c.severity !== 'warning'), '当前正文仍有未通过检查');
    requireValue(node.data.result === attempt.textOutput, '当前节点正文已改变');
    const described = ports.describeTask(run, task); unique(described.inputAssetIds, '实际输入资产ID'); unique(described.requiredAssetIds, '当前合同引用');
    requireValue(described.signature === attempt.signature, '当前实际输入签名与完成attempt不一致');
    const request = attempt.request, { input, revision } = requestScope(run, task, attempt);
    requireValue(request.outputKind === contract.kind && input.outputType === contract.kind, '请求outputKind与明确合同不一致');
    requireValue(!request.contractSnapshot || same(request.contractSnapshot, contract), '冻结合同与当前合同不一致');
    requireValue(input.currentContract === (request.repairBase?.instruction ?? contract.instruction), '实际请求指令与当前合同不一致');
    if (request.repairBase) {
      requireValue(same(input.originalArtifactContract, contract) && same(contract.repair, { sourceAttemptId: request.repairBase.sourceAttemptId, editableFields: request.repairBase.editableFields, instruction: request.repairBase.instruction, structureVersion: request.repairBase.structureVersion, currentSource: request.repairBase.currentSource }), '字段请求完整合同或修正范围不一致');
      // 字段范围保留当前源凭证，并对真实历史/当前候选重验，不能仅因字段存在就接受。
      assertAgentTextCurrentSourceProtection(run, task, contract.repair, { current: node.data.result });
    }
    const policy = run.contentPolicy; requireValue(policy && input.originalRequirements === policy.source, '请求原始目标/补答约束已变化');
    const hard = input.hardConstraints as Record<string, unknown> | undefined, { source: _source, ...expectedHard } = policy;
    requireValue(hard && (hard.source === undefined || hard.source === policy.source), '请求硬约束source不一致');
    const { source: _redundant, ...leanHard } = hard; requireValue(same(leanHard, expectedHard), '请求实际硬约束不一致');
    requireValue(same(request.requiredAssetIds ?? [], described.requiredAssetIds), '请求引用扩大或偏离当前合同');
    const resolveAsset = (id: string) => { const found = assets.filter(a => a.id === id); requireValue(found.length === 1 && !found[0].deletedAt, '引用/输入资产缺失、删除或ID不唯一'); return found[0]; };
    const inputAssets = described.inputAssetIds.map(id => ({ id, fingerprint: ports.fingerprint(assetState(resolveAsset(id))) }));
    const referenceAssets = described.requiredAssetIds.map(id => ({ id, fingerprint: ports.fingerprint(assetState(resolveAsset(id))) }));
    const { body, value } = effectiveValue(task, attempt, run), kind = contract.kind as AgentBibleArtifactKind;
    const source: AgentBibleSource = { schemaVersion: 1, runId: run.id, boardId: run.boardId, taskId: task.id, nodeId: task.nodeId, attemptId: attempt.id, kind, attemptSignature: attempt.signature, requestRevision: revision, finishedAt: attempt.finishedAt!, contractFingerprint: ports.fingerprint(contract), requestFingerprint: ports.fingerprint(request), responseFingerprint: ports.fingerprint(attempt.modelResponseText), textFingerprint: ports.fingerprint(body), inputAssetIds: [...described.inputAssetIds], inputAssets, referenceAssets, ...(request.repairBase ? { repairSourceAttemptId: request.repairBase.sourceAttemptId } : {}) };
    const ownAssets = (text: string) => described.requiredAssetIds.filter(id => { const escaped = id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); return new RegExp(`(^|[^A-Za-z0-9_-])${escaped}(?=$|[^A-Za-z0-9_-])`).test(text); });
    const entries = artifactEntries(kind, value, task.id, body, ownAssets);
    result.sources.push({ kind, title: task.goal, body, source, entries });
  }
  return result;
}
function identity(s: AgentBibleSource, contentPath: string): AgentBibleIdentity { return { schemaVersion: 1, runId: s.runId, boardId: s.boardId, taskId: s.taskId, contentPath }; }
function owns(link: AgentBibleIdentity | undefined, s: AgentBibleSource, path: string) { return !!link && same({ schemaVersion: link.schemaVersion, runId: link.runId, boardId: link.boardId, taskId: link.taskId, contentPath: link.contentPath }, identity(s, path)); }
function version(s: AgentBibleSource, e: AgentBibleEntry): AgentBibleVersion { return { id: `${s.attemptId}:${e.contentPath}`, name: e.name, body: e.body, assetIds: [...e.assetIds], contentPath: e.contentPath, source: structuredClone(s) }; }
function append(link: AgentBibleLink, next: AgentBibleVersion): AgentBibleLink {
  const existing = link.versions.find(v => v.id === next.id);
  if (existing) { requireValue(same(existing, next), '同一attempt已保存历史不可变'); return link; }
  requireValue(link.versions.length < 100 && (!link.versions.length || link.versions[0].name === next.name), '角色身份/顺序变化或版本上限，需明确人工映射');
  return { ...link, versions: [...link.versions, next] };
}
/** 仅追加原实体版本。新尝试不自动替换当前可编辑正文/引用，不改变主剧本、Take、slot或采用。 */
export function mergeAgentBibleSources(project: DirectorProject, compiled: AgentBibleCompilation, _fingerprint: Fingerprint): { patch: Partial<DirectorProject>; changed: boolean } {
  const scripts = [...(project.scripts ?? [])], characters = [...project.characters], definitions = [...(project.assetDefinitions ?? [])];
  unique(scripts.map(d => d.id), '原剧本ID'); unique(characters.map(c => c.id), '原角色ID'); unique(definitions.map(d => d.id), '原场景/道具ID');
  let scriptsChanged = false, charactersChanged = false, definitionsChanged = false, styleChanged = false;
  let styleBible = project.agentStyleBible;
  for (const a of compiled.sources) {
    const s = a.source; requireValue(s.boardId === project.boardId, '项目与源画布归属不同');
    if (a.kind === 'character') { const previous = characters.filter(c => c.agentBible?.runId === s.runId && c.agentBible.taskId === s.taskId); requireValue(!previous.length || previous.length === a.entries.length, '同任务角色数量变化，必须明确人工身份映射'); }
    const documentId = `${s.runId}_doc_${s.taskId}`, current = scripts.find(d => d.id === documentId);
    const nextVersion = { id: s.attemptId, label: 'Agent已确认正文候选', body: a.body, note: `来源 ${s.runId}/${s.taskId}/${s.nodeId}；执行 ${s.attemptId}`, createdAt: s.finishedAt, agentSource: structuredClone(s) };
    if (!current) { scripts.push({ id: documentId, title: a.title, origin: 'ai-director', status: 'draft', activeVersionId: s.attemptId, createdAt: s.finishedAt, updatedAt: s.finishedAt, versions: [nextVersion], agentBible: identity(s, 'content') }); scriptsChanged = true; }
    else {
      requireValue(owns(current.agentBible, s, 'content'), '原文档ID被占用或缺已确认所有权；不认领旧未验证聚合');
      const old = current.versions.find(v => v.id === s.attemptId);
      if (old) requireValue(same(old, nextVersion), '同一attempt文档历史不可变');
      else { requireValue(current.versions.length < 100, '原文档版本达到上限'); const next: ScriptDocument = { ...current, activeVersionId: current.activeVersionId ?? current.versions[current.versions.length - 1]?.id, versions: [...current.versions, nextVersion], updatedAt: s.finishedAt }; scripts[scripts.indexOf(current)] = next; scriptsChanged = true; }
    }
    if (a.kind === 'character') for (const [index, entry] of a.entries.entries()) {
      const id = `${s.runId}_char_${s.taskId}_${index}`, found = characters.find(c => c.id === id), next = version(s, entry);
      requireValue(!characters.some(c => c.id === `${s.runId}_char_${s.taskId}` && !c.agentBible), '旧角色聚合未验证，不能重复建立同任务角色');
      if (!found) { const character: DirectorCharacter = { id, name: entry.name, continuity: entry.body, assetIds: [...entry.assetIds], rev: 1, agentBible: { ...identity(s, entry.contentPath), versions: [next] } }; characters.push(character); charactersChanged = true; }
      else { requireValue(owns(found.agentBible, s, entry.contentPath), '角色固定ID已占用或归属不一致'); const link = append(found.agentBible!, next); if (link !== found.agentBible) { characters[characters.indexOf(found)] = { ...found, agentBible: link }; charactersChanged = true; } }
    }
    if (a.kind === 'style') {
      requireValue(a.entries.length === 1 && a.entries[0].contentPath === 'content', '风格必须是独立单份正文');
      const next = version(s, a.entries[0]);
      if (!styleBible) { styleBible = { ...identity(s, 'content'), versions: [next] }; styleChanged = true; }
      else { requireValue(owns(styleBible, s, 'content'), '项目已有其他任务的风格所有权，不能认领/覆盖'); const link = append(styleBible, next); if (link !== styleBible) { styleBible = link; styleChanged = true; } }
    }
    if (a.kind === 'prop') {
      const previous = definitions.filter(d => d.kind === 'prop' && d.agentBible?.runId === s.runId && d.agentBible.taskId === s.taskId);
      requireValue(!previous.length || previous.length === a.entries.length, '同任务道具数量变化，必须明确人工身份映射');
      for (const [index, entry] of a.entries.entries()) {
        const id = `${s.runId}_prop_${s.taskId}_${index}`, found = definitions.find(d => d.id === id), next = version(s, entry);
        requireValue(!definitions.some(d => d.kind === 'prop' && d.id !== id && d.name === entry.name), '同名道具已有人工/其他条目，须明确身份映射，不认领');
        if (!found) { definitions.push({ id, kind: 'prop', name: entry.name, description: entry.body, assetIds: [...entry.assetIds], agentBible: { ...identity(s, entry.contentPath), versions: [next] } }); definitionsChanged = true; }
        else { requireValue(found.kind === 'prop' && owns(found.agentBible, s, entry.contentPath), '道具固定ID被占用或归属不一致'); const link = append(found.agentBible!, next); if (link !== found.agentBible) { definitions[definitions.indexOf(found)] = { ...found, agentBible: link }; definitionsChanged = true; } }
      }
    }
    if (a.kind === 'scene') for (const entry of a.entries) {
      const id = `${s.runId}_def_${s.taskId}`, found = definitions.find(d => d.id === id), next = version(s, entry);
      if (!found) { definitions.push({ id, kind: 'scene', name: entry.name, description: entry.body, assetIds: [...entry.assetIds], agentBible: { ...identity(s, entry.contentPath), versions: [next] } }); definitionsChanged = true; }
      else { requireValue(found.kind === 'scene' && owns(found.agentBible, s, entry.contentPath), '场景固定ID被占用或归属不一致'); const link = append(found.agentBible!, next); if (link !== found.agentBible) { definitions[definitions.indexOf(found)] = { ...found, agentBible: link }; definitionsChanged = true; } }
    }
  }
  const patch: Partial<DirectorProject> = { ...(scriptsChanged ? { scripts } : {}), ...(charactersChanged ? { characters } : {}), ...(definitionsChanged ? { assetDefinitions: definitions } : {}), ...(styleChanged ? { agentStyleBible: styleBible } : {}) };
  return { patch, changed: scriptsChanged || charactersChanged || definitionsChanged || styleChanged };
}

export type { AgentBibleSelection } from '../types';
/** 仅比较实际可编辑三字段；人工编辑不会被历史activeVersionId假报为逐字一致。 */
export function agentBibleVersionMatches(kind: AgentBibleSelection["kind"], entity: { name: string; continuity?: string; description?: string; assetIds?: string[] }, version: AgentBibleVersion): boolean {
  if (kind === "style") return entity.description === version.body; // 风格只采用原正文；参考来源保留历史，不自动投喂全局图槽。
  return entity.name === version.name && (kind === "character" ? entity.continuity : entity.description) === version.body && same(entity.assetIds ?? [], version.assetIds);
}
/** 历史采用读原attempt，不把当前节点的新结果/新签名冒充原版本，也不改写旧凭证。 */
export function verifyAgentBibleVersion(run: AgentRuntimeRun, nodes: AppNode[], assets: AssetItem[], project: DirectorProject, selection: AgentBibleSelection, fingerprint: Fingerprint): AgentBibleVersion {
  requireValue(run.applied && project.boardId === run.boardId && run.directorBinding?.projectId === project.id && run.directorBinding.nodeId === project.nodeId, '历史项目/原画布归属不一致');
  unique(run.tasks.map(t => t.id), '任务ID'); unique(run.tasks.flatMap(t => t.attempts.map(a => a.id)), 'attempt ID'); unique(nodes.map(n => n.id), '节点ID');
  unique([...project.characters.map(c => c.id), ...(project.assetDefinitions ?? []).map(d => d.id)], '素材实体ID');
  const director = nodes.find(n => n.id === project.nodeId);
  requireValue(director?.type === 'director' && director.data.projectId === project.id, '原导演节点归属变化');
  const entity = bibleEntity(project, selection);
  const link = entity?.agentBible;
  requireValue(['character', 'scene', 'prop', 'style'].includes(selection.kind) && entity?.id === selection.entityId && link?.schemaVersion === 1 && link.runId === run.id && link.boardId === run.boardId && link.versions.length >= 1 && link.versions.length <= 100, '素材历史来源缺失或场景种类/归属不符');
  unique(link.versions.map(v => v.id), '历史版本ID');
  const version = link.versions.find(v => v.id === selection.versionId), task = run.tasks.find(t => t.id === link.taskId);
  requireValue(version && task?.kind === 'llmText' && task.nodeId === `${run.id}_${task.id}` && nodes.find(n => n.id === task.nodeId)?.type === 'llmText', '历史版本或固定原节点归属不符');
  const source = version.source, attempt = task.attempts.find(a => a.id === source?.attemptId);
  requireValue(source?.schemaVersion === 1 && source.runId === run.id && source.boardId === run.boardId && source.taskId === task.id && source.nodeId === task.nodeId && source.kind === selection.kind && version.contentPath === link.contentPath && version.id === `${source.attemptId}:${link.contentPath}`, '历史来源作用域/版本ID不符');
  const expectedId = selection.kind === 'character' && /^content\.\d+$/.test(link.contentPath) ? `${run.id}_char_${task.id}_${Number(link.contentPath.slice(8))}` : selection.kind === 'prop' && /^content\.\d+$/.test(link.contentPath) ? `${run.id}_prop_${task.id}_${Number(link.contentPath.slice(8))}` : selection.kind === 'style' && link.contentPath === 'content' ? `${run.id}_style_${task.id}` : selection.kind === 'scene' && link.contentPath === 'content' ? `${run.id}_def_${task.id}` : undefined;
  requireValue(expectedId === entity?.id, '历史条目与固定素材归属不符');
  requireValue(attempt?.status === 'done' && attempt.request && typeof attempt.textOutput === 'string' && typeof attempt.modelResponseText === 'string' && attempt.modelResponseText.length <= 60000 && typeof attempt.signature === 'string' && !!attempt.signature && attempt.signature.length <= 512 && Number.isFinite(attempt.finishedAt) && Number(attempt.finishedAt) >= attempt.startedAt, '历史原attempt未完成或缺实际原包/请求/正文');
  assertAgentBibleTextAccepted(run, task, attempt);
  requireValue(!(attempt.contentChecks ?? []).some(c => !c.passed && c.severity !== 'warning'), '历史正文存在明确未通过检查');
  const { input, revision } = requestScope(run, task, attempt), request = attempt.request;
  // 首轮T16没有contractSnapshot；只接受从同一原请求完整重建且匹配旧凭证的简单合同。
  const contract = request.contractSnapshot ?? input.originalArtifactContract ?? { kind: request.outputKind, instruction: input.currentContract };
  requireValue(request.outputKind === selection.kind && input.outputType === selection.kind && fingerprint(contract) === source.contractFingerprint, '历史原请求合同指纹不符，不能借用当前新合同');
  requireValue(input.originalRequirements === run.contentPolicy?.source, '历史请求原目标来源变化');
  const { body, value } = effectiveValue(task, attempt, run), references = request.requiredAssetIds ?? [];
  unique(references, '历史请求引用'); unique(source.inputAssetIds, '历史输入资产');
  requireValue(same(source.inputAssets.map(a => a.id), source.inputAssetIds) && same(source.referenceAssets.map(a => a.id), references), '历史输入/引用来源凭证不符');
  const verifyAssets = (ids: string[]) => ids.map(id => { const matches = assets.filter(a => a.id === id); requireValue(matches.length === 1 && !matches[0].deletedAt, '历史输入/引用资产缺失、删除或不唯一'); return { id, fingerprint: fingerprint(assetState(matches[0])) }; });
  const expected: AgentBibleSource = { schemaVersion: 1, runId: run.id, boardId: run.boardId, taskId: task.id, nodeId: task.nodeId, attemptId: attempt.id, kind: selection.kind, attemptSignature: attempt.signature, requestRevision: revision, finishedAt: attempt.finishedAt!, contractFingerprint: fingerprint(contract), requestFingerprint: fingerprint(request), responseFingerprint: fingerprint(attempt.modelResponseText), textFingerprint: fingerprint(body), inputAssetIds: [...source.inputAssetIds], inputAssets: verifyAssets(source.inputAssetIds), referenceAssets: verifyAssets(references), ...(request.repairBase ? { repairSourceAttemptId: request.repairBase.sourceAttemptId } : {}) };
  requireValue(same(source, expected), '历史来源指纹或资产元数据不一致');
  const ownAssets = (text: string) => references.filter(id => new RegExp(`(^|[^A-Za-z0-9_-])${id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?=$|[^A-Za-z0-9_-])`).test(text));
  const entry = artifactEntries(selection.kind, value, task.id, body, ownAssets).find(e => e.contentPath === link.contentPath);
  requireValue(entry, '历史条目路径无法由原包重建');
  requireValue(same(version, { id: `${attempt.id}:${entry.contentPath}`, ...entry, source }), '历史版本正文/名称/引用不能由原包逐字重建');
  const docs = (project.scripts ?? []).filter(d => d.id === `${run.id}_doc_${task.id}`), document = docs[0], versions = document?.versions.filter(v => v.id === attempt.id) ?? [];
  requireValue(docs.length === 1 && owns(document.agentBible, source, 'content') && versions.length === 1 && versions[0].body === body && same(versions[0].agentSource, source), '原正文文档历史来源不符');
  return structuredClone(version);
}
/** 明确采用只改素材实际三字段；依赖镜头只标待复核，旧Take/采用/请求/版本不动。 */
export function prepareAgentBibleAdoption(run: AgentRuntimeRun, nodes: AppNode[], assets: AssetItem[], project: DirectorProject, selection: AgentBibleSelection, fingerprint: Fingerprint, now: number): { patch: Partial<DirectorProject>; changed: boolean; affectedSegmentIds: string[] } {
  const version = verifyAgentBibleVersion(run, nodes, assets, project, selection, fingerprint);
  const entity = bibleEntity(project, selection)!;
  const actualChange = !agentBibleVersionMatches(selection.kind, entity, version);
  if (!actualChange && entity.agentBible!.activeVersionId === version.id) return { patch: {}, changed: false, affectedSegmentIds: [] };
  const patch: Partial<DirectorProject> = selection.kind === 'style' ? {
    ruleSet: { ...(project.ruleSet ?? { name: '全局规则', positive: {}, negative: {}, generation: {} }), positive: { ...(project.ruleSet?.positive ?? {}), style: version.body } },
    agentStyleBible: { ...project.agentStyleBible!, activeVersionId: version.id },
  } : selection.kind === 'character' ? { characters: project.characters.map(c => c.id === entity.id ? { ...c, name: version.name, continuity: version.body, assetIds: [...version.assetIds], agentBible: { ...c.agentBible!, activeVersionId: version.id }, ...(actualChange ? { rev: (c.rev ?? 0) + 1, updatedAt: now } : {}) } : c) } : { assetDefinitions: project.assetDefinitions!.map(d => d.id === entity.id ? { ...d, name: version.name, description: version.body, assetIds: [...version.assetIds], agentBible: { ...d.agentBible!, activeVersionId: version.id } } : d) };
  const segments = project.scenes.flatMap(s => s.segments), links = run.directorBinding!.shots;
  if (actualChange) for (const link of links) requireValue(segments.filter(s => s.id === link.segmentId).length === 1, '原绑定片段缺失或ID不唯一，先核对导演项目');
  // 原shotSignature冻结全部characters/definitions；实际三字段变化影响全部原绑定，而非只看勾选ID。
  const affected = actualChange ? segments.filter(s => !s.shots?.some(sh=>sh.biblePins) && (selection.kind === 'style' || links.some(l => l.segmentId === s.id) || (selection.kind === 'scene' || selection.kind === 'prop' ? s.definitionIds?.includes(entity.id) : s.characterIds ? s.characterIds.includes(entity.id) : [entity.name, version.name].some(name => name.trim().length >= 2 && [s.summary, ...(s.dialogue ?? []), s.continuityIn ?? '', s.continuityOut ?? '', s.promptOverride ?? '', s.promptFinalOverride ?? ''].join('\n').includes(name))))) : [];
  for (const s of affected) requireValue(s.agentSource?.runId === run.id && run.directorBinding?.shots.filter(l => l.segmentId === s.id && l.taskId === s.agentSource?.taskId).length === 1, '关联片段缺少唯一原Agent绑定，保留旧稿并人工核对');
  const affectedSegmentIds = affected.map(s => s.id);
  if (affected.length) {
    patch.scenes = project.scenes.map(sc => ({ ...sc, segments: sc.segments.map(s => affectedSegmentIds.includes(s.id) ? { ...s, agentSource: { ...s.agentSource!, pending: true } } : s) }));
    if (project.continuityCapsules) patch.continuityCapsules = project.continuityCapsules.map(c => affectedSegmentIds.includes(c.segmentId) || affectedSegmentIds.includes(c.sourceSegmentId) ? { ...c, stale: true } : c);
    const current = project.deliveries?.find(d => d.status === 'current' && d.assetId === project.exportAssetId);
    if (current) { patch.exportAssetId = undefined; patch.deliveries = project.deliveries!.map(d => d.id === current.id ? { ...d, status: 'stale' } : d); }
  }
  return { patch, changed: true, affectedSegmentIds };
}
