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
export function expandAgentGoalEvidenceView(value: unknown): unknown {
  if (!object(value) || !Object.prototype.hasOwnProperty.call(value,'_momoEvidenceView')) return value;
  const meta=value._momoEvidenceView;
  if (!object(meta) || meta.version!==1 || !object(meta.rowDefaults) || 'id' in meta.rowDefaults || Object.keys(meta).some(k=>!['version','rowDefaults','sharedAssessments'].includes(k)) || meta.sharedAssessments!==undefined&&meta.sharedAssessments!==true || !Array.isArray(value.rows) || !value.rows.every(object)) throw Error('完整证据视图格式无效');
  let assessments=value.assessments;
  if(meta.sharedAssessments){
    if(!object(assessments)||Object.keys(assessments).length!==1||!object(assessments.$all)||!Array.isArray(value.requiredIds)||!value.requiredIds.every(id=>typeof id==='string')||new Set(value.requiredIds).size!==value.requiredIds.length)throw Error('完整证据视图判断字段无效');
    assessments=Object.fromEntries(value.requiredIds.map(id=>[id,structuredClone((value.assessments as ObjectValue).$all)]));
  }
  const { _momoEvidenceView:_view, ...rest }=value;
  const defaults=meta.rowDefaults;
  return {...rest,rows:value.rows.map(row=>({...structuredClone(defaults),...row})),assessments};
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
