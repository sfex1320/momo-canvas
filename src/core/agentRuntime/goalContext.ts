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

/** 只处理总控观测元数据，真实正文/失败/ID/data和持久回执均不改。 */
export function compactAgentGoalContext(input: Record<string, unknown>): Record<string, unknown> {
  return { ...input, taskSchema: compactAgentGoalSchema(input.taskSchema),
    ...(Array.isArray(input.tools) ? { tools: input.tools.map(tool => {
      if (!object(tool) || !object(tool.result)) return tool;
      const result = tool.result;
      if (typeof result.text !== "string" || result.text !== JSON.stringify(result.data)) return tool;
      const text = { $momoContextRef: "data", encoding: "JSON.stringify" }, nextResult = { ...result, text };
      return JSON.stringify(nextResult).length < JSON.stringify(result).length ? { ...tool, result: nextResult } : tool;
    }) } : {}) };
}
