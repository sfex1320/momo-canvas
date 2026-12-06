import { projectAgentCapabilityContext, selectAgentCapabilityKinds, agentTaskSchemaVariants } from './capabilityDemand';

type ObjectValue = Record<string, unknown>;
const object = (value: unknown): value is ObjectValue => !!value && typeof value === "object" && !Array.isArray(value);
const schemaKeys = ["additionalProperties", "unevaluatedProperties", "additionalItems", "unevaluatedItems", "contains", "propertyNames", "if", "then", "else", "not", "items", "contentSchema"];
const schemaMaps = ["properties", "patternProperties", "$defs", "definitions", "dependentSchemas", "dependencies"];
const schemaArrays = ["allOf", "anyOf", "oneOf", "prefixItems"];

/** 只遍历JSON Schema位置，properties映射本身和enum/default/examples等一般数据不作schema。 */
function walkSchema(value: unknown, visit: (schema: ObjectValue) => unknown): unknown {
  if (!object(value)) return value;
  const replacement = visit(value); if (replacement !== value) return replacement;
  const next = { ...value };
  for (const key of schemaKeys) if (object(next[key])) next[key] = walkSchema(next[key], visit);
  for (const key of schemaMaps) if (object(next[key])) next[key] = Object.fromEntries(Object.entries(next[key]).map(([name, child]) => [name, walkSchema(child, visit)]));
  for (const key of schemaArrays) if (Array.isArray(next[key])) next[key] = next[key].map(child => walkSchema(child, visit));
  if (Array.isArray(next.items)) next.items = next.items.map(child => walkSchema(child, visit));
  return next;
}

/** 放大分支仅在结构完全吻合时合并；执行和结构化输出仍读取原始完整 schema。 */
function mergeEnhanceBranches(schema: unknown): unknown {
  if (!object(schema) || !object(schema.properties) || !object(schema.properties.tasks) || !object(schema.properties.tasks.items)) return schema;
  let reserved = false;
  walkSchema(schema, value => { if (["$defs", "definitions", "$ref", "$dynamicRef", "$recursiveRef", "$id", "$anchor", "$dynamicAnchor", "$recursiveAnchor"].some(key => Object.prototype.hasOwnProperty.call(value, key))) reserved = true; return value; });
  if (reserved) return schema;
  const items = schema.properties.tasks.items, variants = items.anyOf;
  if (!Array.isArray(variants)) return schema;
  const matches = variants.map((value, index) => ({ value, index })).filter(({ value }) => object(value) && object(value.properties) && object(value.properties.kind) && value.properties.kind.const === 'enhanceLocal');
  if (matches.length !== 2) return schema;
  const a = matches[0].value as ObjectValue, b = matches[1].value as ObjectValue;
  if (!object(a.properties) || !object(b.properties) || !object(a.properties.data) || !object(b.properties.data)) return schema;
  const ad = a.properties.data, bd = b.properties.data;
  if (!object(ad.properties) || !object(bd.properties) || ad.additionalProperties !== false || bd.additionalProperties !== false || 'oneOf' in ad || 'oneOf' in bd) return schema;
  const normalize = (variant: ObjectValue, data: ObjectValue) => ({ ...variant, properties: { ...(variant.properties as ObjectValue), data: { ...data, required: [], properties: Object.fromEntries(Object.entries(data.properties as ObjectValue).filter(([key]) => key !== 'target' && key !== 'factor')) } } });
  if (JSON.stringify(normalize(a, ad)) !== JSON.stringify(normalize(b, bd))) return schema;
  const target = Array.isArray(ad.required) && ad.required.length === 1 && ad.required[0] === 'target' ? ad : Array.isArray(bd.required) && bd.required.length === 1 && bd.required[0] === 'target' ? bd : undefined;
  const factor = Array.isArray(ad.required) && ad.required.length === 1 && ad.required[0] === 'factor' ? ad : Array.isArray(bd.required) && bd.required.length === 1 && bd.required[0] === 'factor' ? bd : undefined;
  if (!target || !factor || !object(target.properties) || !object(factor.properties) || !target.properties.target || target.properties.factor || !factor.properties.factor || factor.properties.target) return schema;
  const data = { ...target, required: [], properties: { ...target.properties, factor: factor.properties.factor }, oneOf: [{ required: ['target'] }, { required: ['factor'] }], description: [target.description, 'target 与 factor 必须且只能提供其中一个。'].filter(Boolean).join(' ') };
  const merged = { ...a, properties: { ...a.properties, data } };
  const next = variants.flatMap((value, index) => index === matches[0].index ? [merged] : index === matches[1].index ? [] : [value]);
  return { ...schema, properties: { ...schema.properties, tasks: { ...schema.properties.tasks, items: { ...items, anyOf: next } } } };
}

/** 各种任务的相同外壳只表达一次；不同字段仍由各分支逐项约束。 */
function factorTaskVariants(schema: unknown): unknown {
  if (!object(schema) || !object(schema.properties) || !object(schema.properties.tasks) || !object(schema.properties.tasks.items)) return schema;
  let reserved = false;
  walkSchema(schema, value => { if (["$defs", "definitions", "$ref", "$dynamicRef", "$recursiveRef", "$id", "$anchor", "$dynamicAnchor", "$recursiveAnchor"].some(key => Object.prototype.hasOwnProperty.call(value, key))) reserved = true; return value; });
  if (reserved) return schema;
  const items = schema.properties.tasks.items, variants = items.anyOf;
  if (Object.keys(items).length !== 1 || !Array.isArray(variants) || variants.length < 2 || !variants.every(v => object(v) && v.type === 'object' && v.additionalProperties === false && Array.isArray(v.required) && object(v.properties) && Object.keys(v).every(k => ['type','additionalProperties','required','properties'].includes(k)))) return schema;
  const first = variants[0], names = Object.keys(first.properties), signature = JSON.stringify(first.required);
  if (!variants.every(v => JSON.stringify(v.required) === signature && names.length === Object.keys(v.properties).length && names.every(k => Object.prototype.hasOwnProperty.call(v.properties,k)))) return schema;
  const common = Object.fromEntries(names.map(key => [key, variants.every(v => JSON.stringify(v.properties[key]) === JSON.stringify(first.properties[key])) ? first.properties[key] : {}]));
  const branches = variants.map(v => ({ properties: Object.fromEntries(names.filter(key => JSON.stringify(v.properties[key]) !== JSON.stringify(common[key])).map(key => [key,v.properties[key]])) }));
  const factored = { type:'object', additionalProperties:false, required:first.required, properties:common, anyOf:branches };
  if (JSON.stringify(factored).length >= JSON.stringify(items).length) return schema;
  return { ...schema, properties: { ...schema.properties, tasks: { ...schema.properties.tasks, items: factored } } };
}

/** 仅观测副本去重；已有引用/URI作用域完整保留，避免改变其解析基准或覆盖旧defs。 */
export function compactAgentGoalSchema(schema: unknown): unknown {
  if (!object(schema)) return schema;
  let reserved = false;
  walkSchema(schema, value => {
    if (["$defs", "definitions", "$ref", "$dynamicRef", "$recursiveRef", "$id", "$anchor", "$dynamicAnchor", "$recursiveAnchor"].some(key => Object.prototype.hasOwnProperty.call(value, key))) reserved = true;
    return value;
  });
  if (reserved) return schema;
  let root: unknown = schema, definitions: ObjectValue = {};
  const combined = () => ({ ...(root as ObjectValue), ...(Object.keys(definitions).length ? { $defs: definitions } : {}) });
  for (let round = 0; round < 32; round++) {
    const counts = new Map<string, { value: ObjectValue; count: number }>();
    walkSchema(combined(), value => {
      if (!Object.prototype.hasOwnProperty.call(value, "$ref")) { const key = JSON.stringify(value), old = counts.get(key); counts.set(key, { value, count: (old?.count ?? 0) + 1 }); }
      return value;
    });
    const name = `m${round}`, reference = { $ref: `#/$defs/${name}` }, refLength = JSON.stringify(reference).length;
    const candidate = [...counts].map(([key, value]) => ({ key, ...value, gain: (value.count - 1) * key.length - value.count * refLength - name.length - 4 }))
      .filter(value => value.count > 1 && value.gain > 0).sort((a, b) => b.gain - a.gain)[0];
    if (!candidate) break;
    const replace = (value: ObjectValue) => JSON.stringify(value) === candidate.key ? reference : value;
    const nextRoot = walkSchema(root, replace), nextDefinitions = { ...Object.fromEntries(Object.entries(definitions).map(([key, value]) => [key, walkSchema(value, replace)])), [name]: candidate.value };
    if (JSON.stringify({ ...(nextRoot as ObjectValue), $defs: nextDefinitions }).length >= JSON.stringify(combined()).length) break;
    root = nextRoot; definitions = nextDefinitions;
  }
  return Object.keys(definitions).length ? combined() : schema;
}

/** 工具目录完整保留；每个inputSchema有独立defs作用域，只有实际缩短才采用。 */
export function compactAgentGoalCatalog<T extends { inputSchema?: unknown }>(catalog: T[]): T[] {
  return catalog.map(entry => {
    const inputSchema = compactAgentGoalSchema(entry.inputSchema);
    return inputSchema === entry.inputSchema ? entry : { ...entry, inputSchema };
  });
}

/** 总控请求可共享重复的行字段和初始判断；事实表展开后必须与原包逐项相同。 */
export function compactAgentGoalEvidenceView(packet: unknown): unknown {
  if (!object(packet) || '_momoEvidenceView' in packet || !Array.isArray(packet.rows) || !packet.rows.length || !packet.rows.every(object) || !object(packet.assessments) || !Array.isArray(packet.requiredIds)) return packet;
  const rows = packet.rows as ObjectValue[], defaults: ObjectValue = {};
  for (const key of Object.keys(rows[0])) {
    if (key === 'id' || !rows.every(row => Object.prototype.hasOwnProperty.call(row,key))) continue;
    const counts = new Map<string,{ value:unknown; count:number }>();
    for (const row of rows) { const encoded=JSON.stringify(row[key]); if (encoded===undefined) continue; const old=counts.get(encoded); counts.set(encoded,{value:row[key],count:(old?.count??0)+1}); }
    const best=[...counts.entries()].sort((a,b)=>b[1].count-a[1].count)[0];
    if (!best || best[1].count<2 || (key.length+best[0].length+3)*(best[1].count-1)<=16) continue;
    defaults[key]=best[1].value;
  }
  const compactRows=rows.map(row=>Object.fromEntries(Object.entries(row).filter(([key,value])=>!Object.prototype.hasOwnProperty.call(defaults,key)||JSON.stringify(value)!==JSON.stringify(defaults[key]))));
  const ids=packet.requiredIds, assessments=packet.assessments, keys=Object.keys(assessments);
  const allIds=ids.length>1&&ids.every(id=>typeof id==='string')&&new Set(ids).size===ids.length&&keys.length===ids.length&&keys.every(id=>ids.includes(id));
  const first=allIds?assessments[ids[0] as string]:undefined;
  const shared=allIds&&first!==undefined&&ids.every(id=>JSON.stringify(assessments[id as string])===JSON.stringify(first));
  const view={...packet,rows:compactRows,assessments:shared?{$all:first}:assessments,_momoEvidenceView:{version:1,rowDefaults:defaults,...(shared?{sharedAssessments:true}:{})}};
  // 少量重复不足以抵消阅读展开规则的成本，保持原始表可直接阅读。
  return JSON.stringify(packet).length-JSON.stringify(view).length>=500?view:packet;
}

/** 恢复完整事实表后仍使用原指纹、当前来源和逐成员交付校验。 */
export function expandAgentGoalEvidenceView(value: unknown, sources?: readonly GoalContextTextSource[]): unknown {
  value = expandCandidateDefaults(value);
  if (!object(value) || !Object.prototype.hasOwnProperty.call(value,'_momoEvidenceView')) return expandEvidenceTexts(value, sources);
  const meta=value._momoEvidenceView;
  if (!object(meta) || meta.version!==1 || !object(meta.rowDefaults) || 'id' in meta.rowDefaults || Object.keys(meta).some(k=>!['version','rowDefaults','sharedAssessments'].includes(k)) || meta.sharedAssessments!==undefined&&meta.sharedAssessments!==true || !Array.isArray(value.rows) || !value.rows.every(object)) throw Error('完整证据视图格式无效');
  let assessments=value.assessments;
  if(meta.sharedAssessments){
    if(!object(assessments)||Object.keys(assessments).length!==1||!object(assessments.$all)||!Array.isArray(value.requiredIds)||!value.requiredIds.every(id=>typeof id==='string')||new Set(value.requiredIds).size!==value.requiredIds.length)throw Error('完整证据视图判断字段无效');
    assessments=Object.fromEntries(value.requiredIds.map(id=>[id,structuredClone((value.assessments as ObjectValue).$all)]));
  }
  const { _momoEvidenceView:_view, ...rest }=value;
  const defaults=meta.rowDefaults;
  return expandEvidenceTexts({...rest,rows:value.rows.map(row=>({...structuredClone(defaults),...row})),assessments}, sources);
}

/** 对完整展开结果逐字段比较；对象字段顺序不影响 JSON 事实，数组顺序仍严格核对。 */
export function sameAgentGoalEvidence(a:unknown,b:unknown):boolean {
  const canonical=(value:unknown)=>JSON.stringify(value,(_key,v)=>object(v)?Object.fromEntries(Object.entries(v).sort(([x],[y])=>x.localeCompare(y))):v);
  return canonical(a)===canonical(b);
}

/** 排版成功只投影事实摘要；原回执仍用于交付核验，预览句柄和失败信息不能省略。 */
function compactArrangeReceipt(tool: ObjectValue): ObjectValue | undefined {
  if (tool.tool !== "canvas.arrange" || tool.status !== "done" || !object(tool.result) || tool.result.kind !== "done" || !object(tool.result.data)) return;
  const data = tool.result.data;
  if (data.applied !== true || !object(data.receipt)) return;
  const receipt = data.receipt, preview = object(data.preview) ? data.preview : {};
  const source = object(receipt.sectionSource) ? receipt.sectionSource : object(preview.sectionSource) ? preview.sectionSource : {};
  const sections = receipt.sections ?? preview.sections ?? data.sections;
  if (sections !== undefined && (!Array.isArray(sections) || !sections.every(section => object(section) && Array.isArray(section.nodeIds)))) return;
  const scope = data.scope ?? receipt.scope, satisfied = data.satisfied ?? preview.satisfied, unmet = data.unmet ?? preview.unmet;
  const groupsCreated = data.groupsCreated ?? preview.groupsCreated;
  const unmappedNodeIds = data.unmappedNodeIds ?? source.unmappedNodeIds ?? preview.unmappedNodeIds;
  const processNodeIds = data.processNodeIds ?? source.processNodeIds ?? preview.processNodeIds;
  const summary = { applied: true, ...(scope !== undefined ? { scope } : {}), ...(satisfied !== undefined ? { satisfied } : {}),
    ...(unmet !== undefined ? { unmet } : {}), ...(groupsCreated !== undefined ? { groupsCreated } : {}),
    ...(Array.isArray(sections) ? { sections: sections.map(section => ({ category: section.category, title: section.title, nodeCount: section.nodeIds.length })) } : {}),
    ...(typeof source.text === "string" ? { sectionSource: { text: source.text } } : {}),
    ...(unmappedNodeIds !== undefined ? { unmappedNodeIds } : {}), ...(processNodeIds !== undefined ? { processNodeIds } : {}) };
  return { id: tool.id, tool: tool.tool, status: tool.status, result: { kind: "done", data: summary } };
}

/** 只处理总控观测副本；正文、失败、原始交付证据和持久回执均不改。 */
export function compactAgentGoalContext(input: Record<string, unknown>): Record<string, unknown> {
  const rows = object(input.deliveryEvidence) && Array.isArray(input.deliveryEvidence.rows) ? input.deliveryEvidence.rows : undefined;
  return { ...input, taskSchema: compactAgentGoalSchema(factorTaskVariants(mergeEnhanceBranches(input.taskSchema))),
    ...(rows && Array.isArray(input.deliverables) ? { deliverables: input.deliverables.map(deliverable => {
      if (!object(deliverable) || typeof deliverable.sourceText !== "string" || !rows.some(row => object(row) && row.id === deliverable.id && row.sourceText === deliverable.sourceText)) return deliverable;
      return Object.fromEntries(Object.entries(deliverable).filter(([key]) => ["id", "title", "kind", "scope", "minCount"].includes(key)));
    }) } : {}),
    ...(Array.isArray(input.tools) ? { tools: input.tools.map(tool => {
      if (!object(tool) || !object(tool.result)) return tool;
      const arrange = compactArrangeReceipt(tool); if (arrange) return arrange;
      const result = tool.result;
      if (typeof result.text !== "string" || result.text !== JSON.stringify(result.data)) return tool;
      const text = { $momoContextRef: "data", encoding: "JSON.stringify" }, nextResult = { ...result, text };
      return JSON.stringify(nextResult).length < JSON.stringify(result).length ? { ...tool, result: nextResult } : tool;
    }) } : {}) };
}


export const AGENT_GOAL_CONTEXT_LIMIT = 60000;
export type GoalContextTextSource = { taskId: string; attemptId: string; outputFingerprint?: string; content: string };
/** 只读已完成正文；旧归档仍绑定当时attempt，不能拿最新另一稿补齐。 */
export function agentGoalContextTextSources(run: { tasks: ReadonlyArray<{ id: string; attempts: ReadonlyArray<{ id: string; status: string; outputFingerprint?: string; textOutput?: string }> }> }): GoalContextTextSource[] {
  return run.tasks.flatMap(task => task.attempts.flatMap(a => a.status === 'done' && typeof a.textOutput === 'string' ? [{ taskId: task.id, attemptId: a.id, outputFingerprint: a.outputFingerprint, content: a.textOutput }] : []));
}
const characters = (value: unknown) => (JSON.stringify(value) ?? '').length;
const prefix = (text: string, length: number) => { const end = text.charCodeAt(length - 1); return text.slice(0, end >= 0xd800 && end <= 0xdbff ? length - 1 : length); };
const suffix = (text: string, length: number) => { const start = text.length - length, code = text.charCodeAt(start); return text.slice(code >= 0xdc00 && code <= 0xdfff ? start + 1 : start); };

/** 正文只折叠观测副本；完整交付校验仍从同一attempt严格还原，不接受模型提供的新正文。 */
function expandEvidenceTexts(value: unknown, sources?: readonly GoalContextTextSource[]): unknown {
  if (!object(value) || !Array.isArray(value.candidates)) return value;
  return { ...value, candidates: value.candidates.map(candidate => {
    if (!object(candidate) || !object(candidate.facts) || !object(candidate.facts.text)) return candidate;
    const text = candidate.facts.text, ref = text.content;
    if (!object(ref) || !('$momoTextRef' in ref)) return candidate;
    const args = ref.args, sourceRef = text.sourceRef;
    if (ref.$momoTextRef !== 'goal.read_output' || Object.keys(ref).some(k => !['$momoTextRef','args','outputFingerprint','length','prefix','suffix'].includes(k)) || !object(args) || Object.keys(args).some(k => !['taskId','attemptId','offset','length'].includes(k)) || args.offset !== 0 || args.length !== 8000 || !object(sourceRef) || sourceRef.taskId !== args.taskId || sourceRef.attemptId !== args.attemptId || sourceRef.outputFingerprint !== ref.outputFingerprint || text.complete !== false || text.length !== ref.length || typeof ref.prefix !== 'string' || typeof ref.suffix !== 'string') throw Error('完整证据正文视图定位无效');
    const matches = sources?.filter(s => s.taskId === args.taskId && s.attemptId === args.attemptId && s.outputFingerprint === ref.outputFingerprint);
    if (matches?.length !== 1 || matches[0].content.length !== ref.length || !matches[0].content.startsWith(ref.prefix) || !matches[0].content.endsWith(ref.suffix)) throw Error('完整证据正文必须从原任务同一已完成attempt读取，不能使用过期或改写正文');
    return { ...candidate, facts: { ...candidate.facts, text: { ...text, content: matches[0].content, complete: true } } };
  }) };
}

function foldEvidenceTexts(packet: unknown, edge: number): unknown {
  if (!object(packet) || !Array.isArray(packet.candidates)) return packet;
  return { ...packet, candidates: packet.candidates.map(c => {
    if (!object(c) || !object(c.facts) || !object(c.facts.text)) return c;
    const text = c.facts.text, ref = text.sourceRef;
    // 已折叠的正文可进一步缩短首尾，定位与原始长度保持。
    if (object(text.content) && text.content.$momoTextRef === 'goal.read_output') {
      const r = text.content;
      return { ...c, facts: { ...c.facts, text: { ...text, content: { ...r, prefix: prefix(String(r.prefix), edge), suffix: suffix(String(r.suffix), edge) } } } };
    }
    if (typeof text.content !== 'string' || text.content.length <= edge * 2 + 320 || text.complete !== true || text.length !== text.content.length || !object(ref) || typeof ref.taskId !== 'string' || typeof ref.attemptId !== 'string' || typeof ref.outputFingerprint !== 'string') return c;
    return { ...c, facts: { ...c.facts, text: { ...text, complete: false, content: { $momoTextRef: 'goal.read_output', args: { taskId: ref.taskId, attemptId: ref.attemptId, offset: 0, length: 8000 }, outputFingerprint: ref.outputFingerprint, length: text.content.length, prefix: prefix(text.content, edge), suffix: suffix(text.content, edge) } } } };
  }) };
}


/** 同一事实包中重复的候选外壳与facts字段只写一次；原ID、正文定位和事实逐项保留。 */
function compactCandidateDefaults(packet: unknown): unknown {
  if (!object(packet) || '_momoCandidateView' in packet || !Array.isArray(packet.candidates) || packet.candidates.length < 2 || !packet.candidates.every(c => object(c) && object(c.facts))) return packet;
  const candidates = packet.candidates as ObjectValue[];
  const common = (rows: ObjectValue[], excluded: string[]) => Object.fromEntries(Object.entries(rows[0]).filter(([key,value]) => !excluded.includes(key) && JSON.stringify(value) !== undefined && rows.every(row => Object.prototype.hasOwnProperty.call(row,key) && JSON.stringify(row[key]) === JSON.stringify(value))));
  const candidateDefaults = common(candidates, ['id','facts']), factDefaults = common(candidates.map(c => c.facts as ObjectValue), ['text']);
  if (!Object.keys(candidateDefaults).length && !Object.keys(factDefaults).length) return packet;
  const omit = (row: ObjectValue, defaults: ObjectValue) => Object.fromEntries(Object.entries(row).filter(([key]) => !Object.prototype.hasOwnProperty.call(defaults,key)));
  const view = { ...packet, candidates: candidates.map(c => ({ ...omit(c,candidateDefaults), facts: omit(c.facts as ObjectValue,factDefaults) })), _momoCandidateView: { version: 1, candidateDefaults, factDefaults } };
  return characters(packet)-characters(view)>=256 ? view : packet;
}
/** 自包含的默认值先展开，再核对原包指纹；篡改默认值也不能改变已冻结证据。 */
function expandCandidateDefaults(packet: unknown): unknown {
  if (!object(packet) || !('_momoCandidateView' in packet)) return packet;
  const meta = packet._momoCandidateView;
  if (!object(meta) || meta.version !== 1 || Object.keys(meta).some(k => !['version','candidateDefaults','factDefaults'].includes(k)) || !object(meta.candidateDefaults) || !object(meta.factDefaults) || 'id' in meta.candidateDefaults || 'facts' in meta.candidateDefaults || 'text' in meta.factDefaults || !Array.isArray(packet.candidates) || !packet.candidates.every(c => object(c) && object(c.facts))) throw Error('完整证据候选默认值视图无效');
  const { _momoCandidateView:_view, ...rest } = packet;
  const candidateDefaults = meta.candidateDefaults, factDefaults = meta.factDefaults;
  return { ...rest, candidates: packet.candidates.map(c => ({ ...structuredClone(candidateDefaults), ...c, facts: { ...structuredClone(factDefaults), ...c.facts } })) };
}

type Omission = { category: string; items: number; characters: number };
export type AgentGoalContextFit = { context: Record<string, unknown>; characters: number; level: number; largest: Array<{ name: string; size: number }> };

/** 仅压缩观测目录。已冻结型号保留完整参数，可能用到的其它型号保留能力、数量与原价依据。 */
function compactGoalModelCandidates(view: Record<string, unknown>): Record<string, unknown> {
  if (!Array.isArray(view.models)) return view;
  const scope = object(view.modelSelectionScope) ? view.modelSelectionScope : {}, future = object(scope.futureCandidates) ? scope.futureCandidates : {};
  const pinned = Array.isArray(scope.frozenModels) ? scope.frozenModels.filter(object) : [];
  const pair = (row: ObjectValue) => `${row.role}\0${row.key}`, fixed = new Set(pinned.map(pair));
  const kinds = new Set(selectAgentCapabilityKinds(view)), goal = String(view.originalGoal ?? view.goal ?? '');
  const roles = new Set<string>();
  if (['imageGen','creativePreset','imageEdit','relight','multiAngle','parts','ecomImage','charCard','sceneComposite'].some(kind => kinds.has(kind))) roles.add('image');
  if (['videoGen','videoEnhance','videoDub','storyboard'].some(kind => kinds.has(kind))) roles.add('video');
  if (['audioGen','videoDub'].some(kind => kinds.has(kind))) roles.add('audio');
  if (/剧本|故事|文案|文章|小说|写作|文字|提示词|script|story|text/iu.test(goal) || Array.isArray(view.tasks) && view.tasks.some(t => object(t) && t.kind === 'llmText')) roles.add('chat');
  const models = view.models.filter(row => {
    if (!object(row) || typeof row.role !== 'string' || typeof row.key !== 'string') return true;
    if (fixed.has(pair(row))) return true;
    if (!['chat','image','video','audio'].includes(row.role)) return true;
    // 没有角色范围说明时保守保留候选；有说明才按真实未来交集投影。
    if (!roles.has(row.role) && Object.keys(future).length) return false;
    const candidates = future[row.role];
    return !Array.isArray(candidates) || candidates.includes(row.key);
  }).map(row => {
    if (!object(row) || typeof row.role !== 'string' || typeof row.key !== 'string' || fixed.has(pair(row))) return row;
    const fields = ['key','role','name','protocol','vision','builtinSearch','imageFeatures','imageCount','costEstimate'];
    const summary = { ...Object.fromEntries(fields.filter(field => Object.prototype.hasOwnProperty.call(row, field)).map(field => [field, row[field]])), detail: 'candidate-summary' };
    return characters(summary) < characters(row) ? summary : row;
  });
  const selected = { ...future };
  for (const role of Object.keys(future)) if (Array.isArray(future[role])) selected[role] = (future[role] as unknown[]).filter(key => models.some(row => object(row) && row.role === role && row.key === key));
  const result = { ...view, models, ...(object(view.modelSelectionScope) ? { modelSelectionScope: { ...scope, futureCandidates: selected } } : {}),
    _momoModelView: { version: 1, protocol: '已冻结型号保持完整；其它相关候选保留实际模型键、协议、能力、数量边界和价格依据。candidate-summary省略重复说明与未选型号的请求档位，不代表已验证或新增授权；正式任务仍按完整原配置校验。' } };
  // 小目录可能已无可压缩内容；不能为解释压缩而增加请求体积。
  return characters(result) < characters(view) ? result : view;
}

/** 完整参数仍由当前Host的goal.read_capability读取；此索引不参与任何执行校验。 */
function goalTaskSchemaIndex(view: Record<string, unknown>): unknown {
  if (!object(view.taskSchema)) return view.taskSchema;
  const schema = view.taskSchema, kinds = new Map<string, Set<string>>();
  const add = (kind: string, fields: string[] = []) => kinds.set(kind, new Set([...(kinds.get(kind) ?? []), ...fields]));
  for (const variant of agentTaskSchemaVariants(schema)) {
    const properties = object(variant.properties) ? variant.properties : {}, kind = object(properties.kind) ? properties.kind.const : undefined, data = object(properties.data) ? properties.data : {};
    if (typeof kind === 'string') add(kind, object(data.properties) ? Object.keys(data.properties) : []);
  }
  if (Array.isArray(schema._momoCapabilityIndex)) for (const row of schema._momoCapabilityIndex) if (object(row) && typeof row.kind === 'string') add(row.kind, Array.isArray(row.fields) ? row.fields.filter((v): v is string => typeof v === 'string') : []);
  if (object(view._momoCapabilityView) && Array.isArray(view._momoCapabilityView.fullKinds)) for (const kind of view._momoCapabilityView.fullKinds) if (typeof kind === 'string') add(kind);
  if (!kinds.size) return schema;
  const taskLimit = object(schema.properties) && object(schema.properties.tasks) ? schema.properties.tasks.maxItems : undefined;
  return { detail: 'index', properties: { tasks: { type: 'array', maxItems: typeof taskLimit === 'number' ? taskLimit : 32 } },
    kinds: [...kinds].map(([kind, fields]) => ({ kind, fields: [...fields], read: { tool: 'goal.read_capability', args: { kind } } })),
    description: '这里只列任务种类与字段索引，追加前按需读取完整参数说明；原完整规则、任务数上限和费用授权不变。' };
}
/** 固定四级、仅在超限时进入下一级。同样输入/字段顺序得到同样视图，不读时钟或外部状态。 */
export function fitAgentGoalContext(input: Record<string, unknown>): AgentGoalContextFit {
  const initial = compactAgentGoalContext(projectAgentCapabilityContext(input));
  let view: Record<string, unknown> = { ...initial, ...(input.deliveryEvidence ? { deliveryEvidence: compactAgentGoalEvidenceView(input.deliveryEvidence) } : {}), ...(Array.isArray(initial.capabilityCatalog) ? { capabilityCatalog: compactAgentGoalCatalog(initial.capabilityCatalog) } : {}) };
  const originalCharacters = characters(view), omissions: Omission[] = [];
  let level = 0;
  const record = (category: string, before: unknown, after: unknown, items: number) => {
    const saved = characters(before) - characters(after);
    if (saved > 0 && items > 0) { const old = omissions.find(o => o.category === category); if (old) { old.items = Math.max(old.items, items); old.characters += saved; } else omissions.push({ category, items, characters: saved }); }
    return after;
  };
  const annotate = () => {
    if (omissions.length) view = { ...view, _momoContextView: { version: 1, level, originalCharacters, omissions, read: '正文对象complete=false表示未展开；content.$momoTextRef给出goal.read_output的真实taskId/attemptId/offset/length，结果complete=false须从nextOffset接着读。最新读取回执保留本次实际整段，只有旧读取回执折成预览。旧轮次只留摘要，原记录未改。所有交付要求和完整证据仍由程序按原记录核验，摘要不能当作通过。' } };
  };
  const history = (edge: number, keep: number) => {
    const feedback = view.decisionFeedback;
    if (object(feedback)) {
      const next = { ...feedback };
      for (const key of ['previousRejected','earlierRejected']) if (Array.isArray(feedback[key])) next[key] = feedback[key].map(row => object(row) ? { round: row.round, ...(row.receiptId ? { receiptId: row.receiptId } : {}), summary: prefix(String(row.error ?? row.summary ?? ''), edge) } : row);
      // 最新错误完整保留；最新被拒JSON只缩为首尾，错误原因不参与摘要。
      if (object(feedback.lastRejected)) {
        const last = feedback.lastRejected, response = String(last.responsePrefix ?? '') + String(last.responseSuffix ?? '');
        if (response.length > edge * 2 + 200) next.lastRejected = { ...last, responsePrefix: prefix(response, edge), responseSuffix: suffix(response, edge), responseTruncated: true, responseCharacters: last.responseCharacters ?? response.length };
      }
      view = { ...view, decisionFeedback: record('旧决定与反馈', feedback, next, (Array.isArray(feedback.previousRejected) ? feedback.previousRejected.length : 0) + (Array.isArray(feedback.earlierRejected) ? feedback.earlierRejected.length : 0) + 1) };
    }
    const note = view.progressSummary;
    if (typeof note === 'string' && note.length > edge * 2 + 200) {
      const next = { source: 'last-accepted-decision-summary', prefix: prefix(note,edge), suffix: suffix(note,edge), length: note.length, complete: false };
      view = { ...view, progressSummary: record('上一轮操作说明', note, next, 1) };
    } else if (object(note) && note.source === 'last-accepted-decision-summary' && typeof note.prefix === 'string' && typeof note.suffix === 'string' && (note.prefix.length > edge || note.suffix.length > edge)) {
      view = { ...view, progressSummary: record('上一轮操作说明', note, { ...note, prefix: prefix(note.prefix,edge), suffix: suffix(note.suffix,edge) }, 1) };
    }
    if (Array.isArray(view.events) && view.events.length > keep) {
      const events = view.events, old = events.slice(0, -keep), next = [...old.map(e => object(e) ? { id: e.id, at: e.at, type: e.type, summary: prefix(String(e.message ?? e.summary ?? ''), edge) } : e), ...events.slice(-keep)];
      view = { ...view, events: record('旧过程记录', events, next, old.length) };
    }
  };
  const texts = (edge: number) => {
    const evidence = foldEvidenceTexts(view.deliveryEvidence, edge);
    if (object(evidence) && Array.isArray(evidence.candidates)) view = { ...view, deliveryEvidence: record('证据正文', view.deliveryEvidence, evidence, evidence.candidates.filter(c => object(c) && object(c.facts) && object(c.facts.text) && object(c.facts.text.content)).length) };
    if (Array.isArray(view.tasks)) {
      let count = 0;
      const tasks = view.tasks.map(t => {
        if (!object(t) || !Array.isArray(t.attempts)) return t;
        return { ...t, attempts: t.attempts.map(a => {
          if (!object(a) || !object(a.text) || typeof a.text.content !== 'string') return a;
          const text = a.text, folded = object(text.read) && text.read.tool === 'goal.read_output';
          if (folded ? (text.content as string).length <= edge && (typeof text.suffix !== 'string' || text.suffix.length <= edge) : (text.content as string).length <= edge * 2 + 240) return a;
          count++;
          return { ...a, text: { ...text, content: prefix(text.content as string, edge), suffix: suffix(typeof text.suffix === 'string' ? text.suffix : text.content as string, edge), complete: false, nextOffset: prefix(text.content as string, edge).length, read: { tool: 'goal.read_output', args: { taskId: t.id, attemptId: a.id, offset: 0, length: 8000 } } } };
        }) };
      });
      view = { ...view, tasks: record('任务正文预览', view.tasks, tasks, count) };
    }
    if (Array.isArray(view.tools)) {
      let count = 0, latestRead = -1;
      for (let i=0;i<view.tools.length;i++) { const t=view.tools[i]; if(object(t)&&t.tool==='goal.read_output'&&t.status==='done'&&object(t.result)&&t.result.kind==='done'&&object(t.result.data)&&typeof t.result.data.content==='string')latestRead=i; }
      const tools = view.tools.map((t,index) => {
        if (index === latestRead) return t; // 刚按需取回的整段必须先给模型读到，不能再次折成摘要。
        if (!object(t) || t.tool !== 'goal.read_output' || t.status !== 'done' || !object(t.result) || t.result.kind !== 'done' || !object(t.result.data)) return t;
        const data = t.result.data;
        if (typeof data.content !== 'string' || typeof data.taskId !== 'string' || typeof data.attemptId !== 'string' || !Number.isSafeInteger(data.offset) || !Number.isSafeInteger(data.length)) return t;
        const folded = object(data.read) && data.read.tool === 'goal.read_output';
        if (folded ? data.content.length <= edge && (typeof data.suffix !== 'string' || data.suffix.length <= edge) : data.content.length <= edge * 2 + 240) return t;
        count++; const head = prefix(data.content, edge), tail = suffix(typeof data.suffix === 'string' ? data.suffix : data.content, edge), offset = data.offset as number;
        return { ...t, result: { ...t.result, data: { ...data, content: head, suffix: tail, suffixOffset: typeof data.suffixOffset === 'number' ? data.suffixOffset + (typeof data.suffix === 'string' ? data.suffix.length : 0) - tail.length : offset + data.content.length - tail.length, complete: false, nextOffset: offset + head.length, excerpted: true, read: { tool: 'goal.read_output', args: { taskId: data.taskId, attemptId: data.attemptId, offset, length: 8000 } } } } };
      });
      view = { ...view, tools: record('正文读取回执', view.tools, tools, count) };
    }
  };
  if (characters(view) > AGENT_GOAL_CONTEXT_LIMIT) { level = 1; history(160, 12); annotate(); }
  if (characters(view) > AGENT_GOAL_CONTEXT_LIMIT) { level = 2; texts(160); annotate(); }
  if (characters(view) > AGENT_GOAL_CONTEXT_LIMIT) {
    level = 3;
    const before = { models: view.models, modelSelectionScope: view.modelSelectionScope }, next = compactGoalModelCandidates(view);
    record('相关模型候选说明', before, { models: next.models, modelSelectionScope: next.modelSelectionScope }, Array.isArray(view.models) ? view.models.length : 0);
    view = next;
    if (Array.isArray(view.capabilityCatalog)) {
    const goal = String(view.originalGoal ?? '') + JSON.stringify(view.deliverables ?? []), catalog = view.capabilityCatalog;
    const keep = (entry: unknown) => {
      if (!object(entry) || typeof entry.id !== 'string') return true;
      if (entry.risk === 'read' || entry.id === 'goal.read_output') return true;
      if (entry.id.startsWith('canvas.')) return /排版|布局|整理|分区|画布|位置|摆放|放置|放到|摆到|"kind":"layout"/.test(goal);
      if (entry.id.startsWith('assets.')) return /素材|资产|复用|图库|引用|已有|现有|原样|图片|图像|照片|视频|音频|作品|成果|"kind":"(?:assets|image|video)"/.test(goal);
      if (entry.id.startsWith('comfy.')) return /comfy/i.test(goal) || Array.isArray(view.tasks) && view.tasks.some(t => object(t) && t.kind === 'comfy');
      return true;
    };
    const selected = catalog.filter(keep);
    view = { ...view, capabilityCatalog: record('无关能力目录', catalog, selected, catalog.length - selected.length) }; annotate();
    }
    annotate();
  }
  if (characters(view) > AGENT_GOAL_CONTEXT_LIMIT) {
    const activeRead = Array.isArray(view.tools) && view.tools.some(t => object(t) && t.tool === 'goal.read_output' && t.status === 'done' && object(t.result) && t.result.kind === 'done');
    level = 4; history(48, 2); texts(activeRead ? 16 : 48);
    const shared = compactCandidateDefaults(view.deliveryEvidence);
    if (object(shared) && Array.isArray(shared.candidates)) view = { ...view, deliveryEvidence: record('重复的候选证据字段', view.deliveryEvidence, shared, shared.candidates.length) };
    const tasks = Array.isArray(view.tasks) ? view.tasks.filter(object) : [], nodes = Array.isArray(view.nodes) ? view.nodes.filter(object) : [];
    const goal = String(view.originalGoal ?? '') + JSON.stringify(view.deliverables ?? []);
    const hasKind = (...kinds: string[]) => tasks.some(t => kinds.includes(String(t.kind)));
    const media = hasKind('imageGen','videoGen','comfy','enhanceLocal','vectorize') || /图片|图像|照片|视频|音频|插画|海报|矢量|放大|渲染|镜头|分镜|"kind":"(?:image|video|assets)"/.test(goal);
    const comfy = hasKind('comfy') || /comfy/i.test(goal);
    const assets = media || /素材|资产|复用|图库|引用|已有|现有|原样/.test(goal) || Array.isArray(view.reusedAssets) && view.reusedAssets.length > 0;
    const groups = nodes.some(n => n.type === 'group') || /图层|分组|组内|组合|成组|成员组/.test(goal);
    const editing = /修改|替换|调整|编辑|采用|接回|参数|模型|模板|种子|时长|分辨率|比例/.test(goal);
    const layout = /排版|布局|整理|分区|画布|位置|摆放|放置|放到|摆到|"kind":"layout"/.test(goal);
    const director = hasKind('videoGen') || /导演|剧集|视频|镜头|分镜|影片|短片/.test(goal);
    if (tasks.length < 32 && characters(view) > AGENT_GOAL_CONTEXT_LIMIT) {
      view = { ...view, taskSchema: record('追加任务参数索引', view.taskSchema, goalTaskSchemaIndex(view), 1) };
    }
    if (Array.isArray(view.capabilityCatalog)) {
      const catalog = view.capabilityCatalog;
      const selected = catalog.filter(c => {
        if (!object(c) || typeof c.id !== 'string') return true;
        if (['goal.read_output','canvas.node_list','canvas.selection_context'].includes(c.id)) return true;
        if (c.id.startsWith('assets.')) return assets;
        if (c.id.startsWith('comfy.')) return comfy || tasks.length < 32;
        if (c.id.startsWith('director.')) return director;
        if (c.id === 'canvas.arrange') return layout;
        if (/^canvas\.(?:media_|preview_media_|preview_comfy_)/.test(c.id)) return media;
        if (/^canvas\.(?:group_context|preview_group_)/.test(c.id)) return groups;
        if (/^canvas\.preview_(?:output_replacement|input_replacement|static_text_adoption|task_parameters)$/.test(c.id)) return editing;
        if (c.id === 'canvas.read_design_context') return layout || media;
        return true; // 未认识的新能力保守保留，不能靠命名猜其权限或用途。
      });
      view = { ...view, capabilityCatalog: record('目标无关的专用读取目录', catalog, selected, catalog.length-selected.length) };
    }
    // 原追加守卫一直是最多32项；满额后不再广告实际不可能采用的未来append目录。
    if (tasks.length >= 32 && object(view.taskSchema)) {
      const schema = { type: 'object', properties: { tasks: { type: 'array', maxItems: 0 } }, description: '当前任务已达原32项上限，不能追加；仍可读取原稿、调用现有工具、返工或核对交付。' };
      view = { ...view, taskSchema: record('满额后的追加任务目录', view.taskSchema, schema, 1) };
      // 满额后仅保留已有派生步骤的解释，未使用的未来操作仍在登记表中。
      if (object(view.derivedTaskKinds)) {
        const kinds = view.derivedTaskKinds, active = Object.fromEntries(Object.entries(kinds).filter(([kind]) => tasks.some(t => t.kind === kind)));
        if (Object.keys(active).length && 'dependency' in kinds) active.dependency = kinds.dependency;
        view = { ...view, derivedTaskKinds: record('满额后未使用的派生任务说明', kinds, active, Object.keys(kinds).length - Object.keys(active).length) };
      }
      if (!comfy && Array.isArray(view.comfyTemplates) && view.comfyTemplates.length) {
        const before = { templates: view.comfyTemplates, context: view.comfyTemplateContext }, after = { templates: [], context: { parameterSets: [], references: '已达原32项任务上限且没有Comfy任务，不展开未使用的未来模板目录；需要核对时可读取已导入模板。' } };
        record('未使用的未来模板目录', before, after, view.comfyTemplates.length);
        view = { ...view, comfyTemplates: after.templates, comfyTemplateContext: after.context };
      }
    }
    if (Array.isArray(view.events) && view.events.length > 2) {
      const events = view.events, old = events.slice(0,-2), summary = { events: old.length, first: object(old[0]) ? old[0].id : undefined, last: object(old[old.length - 1]) ? (old[old.length - 1] as ObjectValue).id : undefined, summary: '更早过程记录保留在原任务，只展示最近两条。' };
      view = { ...view, events: record('更早过程记录明细', events, [summary,...events.slice(-2)], old.length) };
    }
    annotate();
  }
  return { context: view, characters: characters(view), level, largest: Object.entries(view).filter(([,value]) => value !== undefined).map(([name,value]) => ({ name, size: characters(value) })).sort((a,b) => b.size-a.size || a.name.localeCompare(b.name)).slice(0,3) };
}
