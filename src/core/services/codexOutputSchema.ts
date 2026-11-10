type Schema = Record<string, unknown>;
const object = (v: unknown): v is Schema => !!v && typeof v === "object" && !Array.isArray(v) && [Object.prototype, null].includes(Object.getPrototypeOf(v));
const own = (v: object, key: string) => Object.prototype.hasOwnProperty.call(v, key);
// 保守拒绝引用和不支持的组合/动态对象关键字；不解析引用、不改写原Schema。
const unsupported = ["patternProperties", "$ref", "$dynamicRef", "$recursiveRef", "allOf", "oneOf", "not", "if", "then", "else", "dependencies", "dependentRequired", "dependentSchemas", "unevaluatedProperties", "unevaluatedItems", "prefixItems", "additionalItems", "contains", "minContains", "maxContains", "propertyNames"];

// 2026-11-03 codex exec --output-schema（gpt-6.1-terra）实测：strict=true拒绝uniqueItems；唯一性交原本地校验。
const transportRemovedKeywords = ["uniqueItems"];
/** Codex提交前统一清洗；仅遍历支持的Schema位置，保留const/enum/default业务数据和原快照。 */
export function sanitizeCodexOutputSchema<T>(schema: T): T {
  const result = structuredClone(schema);
  function visit(value: unknown) {
    if (!object(value)) return;
    for (const key of transportRemovedKeywords) delete value[key];
    for (const key of ["properties", "$defs", "definitions"]) if (object(value[key])) Object.values(value[key]).forEach(visit);
    if (own(value, "items")) visit(value.items);
    if (Array.isArray(value.anyOf)) value.anyOf.forEach(visit);
  }
  visit(result);
  return result;
}

/** 只返回固定原因，不携带属性名、正文、枚举值或密钥；undefined表示通过结构兼容检查。 */
export function codexOutputSchemaIncompatibility(schema: unknown): string | undefined {
  const active = new Set<object>();
  function visit(value: unknown, depth: number): string | undefined {
    if (!object(value)) return "Schema须为对象";
    if (depth > 128 || active.has(value)) return "Schema循环或嵌套过深";
    for (const key of unsupported) if (own(value, key)) return `不支持关键字 ${key}`;
    const types = Array.isArray(value.type) ? value.type : value.type === undefined ? [] : [value.type];
    if (types.some(t => typeof t !== "string" || !["object", "array", "string", "number", "integer", "boolean", "null"].includes(t))) return "Schema type无效";
    if (!types.length && !["const", "enum", "anyOf"].some(key => own(value, key))) return "Schema缺少明确类型或取值约束";
    if (types.includes("object") || own(value, "properties")) {
      if (value.additionalProperties !== false) return "对象缺少 additionalProperties:false";
      if (!object(value.properties)) return "对象缺少 properties";
      const keys = Object.keys(value.properties), required = value.required;
      if (!Array.isArray(required) || required.length !== keys.length || new Set(required).size !== keys.length || required.some(k => typeof k !== "string" || !own(value.properties as Schema, k))) return "required须恰好覆盖全部 properties";
    }
    if (types.includes("array") && !own(value, "items")) return "数组缺少 items";
    active.add(value);
    try {
      // 仅遍历Schema位置，const/enum/default等字段里的业务数据不当作Schema。
      for (const key of ["properties", "$defs", "definitions"]) if (own(value, key)) {
        if (!object(value[key])) return "Schema映射无效";
        for (const child of Object.values(value[key] as Schema)) { const reason = visit(child, depth + 1); if (reason) return reason; }
      }
      if (own(value, "items")) { const reason = visit(value.items, depth + 1); if (reason) return reason; }
      if (own(value, "anyOf")) {
        if (!Array.isArray(value.anyOf) || !value.anyOf.length) return "anyOf分支无效";
        for (const child of value.anyOf) { const reason = visit(child, depth + 1); if (reason) return reason; }
      }
    } finally { active.delete(value); }
  }
  return visit(schema, 0);
}

export function isCodexOutputSchemaCompatible(schema: unknown): boolean { return codexOutputSchemaIncompatibility(schema) === undefined; }

/** 仅改变传输形状；原Schema快照用于还原，业务合法性仍交原校验入口。 */
export function codexStrictSchemaAdapter(schema: unknown): { schema: Schema; restore(value: unknown): unknown } | undefined {
  const active = new Set<object>();
  const hasProperties = (s: Schema) => object(s.properties);
  const objectBranch = (s: unknown): s is Schema => object(s) && (s.type === "object" || hasProperties(s));
  const objectUnion = (s: Schema) => Array.isArray(s.anyOf) && s.anyOf.length > 0 && s.anyOf.every(objectBranch);
  const freeObject = (s: Schema) => objectBranch(s) && (!hasProperties(s) || s.additionalProperties !== false);
  function convert(s: unknown, depth: number): Schema {
    if (!object(s) || depth > 128 || active.has(s) || unsupported.some(k => own(s, k))) throw Error("Schema无法适配");
    active.add(s);
    try {
      const result = { ...s };
      for (const key of ["properties", "$defs", "definitions"]) if (own(s, key)) {
        if (!object(s[key])) throw Error("Schema映射无效");
        result[key] = Object.fromEntries(Object.entries(s[key] as Schema).map(([k, v]) => [k, convert(v, depth + 1)]));
      }
      if (own(s, "items")) result.items = convert(s.items, depth + 1);
      if (own(s, "anyOf")) {
        if (!Array.isArray(s.anyOf) || !s.anyOf.length) throw Error("anyOf分支无效");
        result.anyOf = s.anyOf.map(v => convert(v, depth + 1));
      }
      // 对象分支联合优先于自由对象：根决定协议不能被当成JSON字符串。
      if (objectUnion(s)) delete result.type;
      else if (freeObject(s)) {
        delete result.properties; delete result.required; delete result.additionalProperties;
        result.type = "string";
        result.description = `${typeof s.description === "string" ? s.description : ""}；填写JSON对象字符串`;
      } else if (hasProperties(s)) {
        const required = Array.isArray(s.required) ? s.required : [], properties = result.properties as Schema;
        result.required = Object.keys(properties);
        for (const key of Object.keys(properties)) if (!required.includes(key)) properties[key] = { anyOf: [properties[key], { type: "null" }] };
      }
      return result;
    } finally { active.delete(s); }
  }
  const equal = (a: unknown, b: unknown): boolean => {
    if (a === b) return true;
    if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((v, i) => equal(v, b[i]));
    return object(a) && object(b) && Object.keys(a).length === Object.keys(b).length && Object.keys(a).every(k => own(b, k) && equal(a[k], b[k]));
  };
  // 只判断 null 是否符合子 Schema，不用作业务值或完整 Schema 校验。
  function allowsNull(s: Schema): boolean {
    if (own(s, "const") && s.const !== null) return false;
    if (own(s, "enum") && (!Array.isArray(s.enum) || !s.enum.includes(null))) return false;
    if (own(s, "type") && s.type !== "null" && !(Array.isArray(s.type) && s.type.includes("null"))) return false;
    if (own(s, "anyOf") && (!Array.isArray(s.anyOf) || !s.anyOf.some(child => object(child) && allowsNull(child)))) return false;
    return true;
  }
  function matches(s: Schema, value: unknown, peers: Schema[] = []): boolean {
    if (own(s, "const") && !equal(s.const, value)) return false;
    // 同一判别位置的enum可排除与const互斥的分支（llmText custom/普通操作）。
    if (peers.some(p => own(p, "const")) && Array.isArray(s.enum) && !s.enum.some(v => equal(v, value))) return false;
    if (object(value) && Array.isArray(s.required) && s.required.some(key => typeof key === "string" &&
      (!own(value, key) || value[key] === null && object(s.properties) && object(s.properties[key]) && !allowsNull(s.properties[key])))) return false;
    if (hasProperties(s)) return Object.entries(s.properties as Schema).every(([k, child]) => !object(child) ||
      object(value) && value[k] === null && Array.isArray(s.required) && s.required.includes(k) && allowsNull(child) ||
      matches(child, object(value) ? value[k] : undefined, peers.map(p => object(p.properties) ? p.properties[k] : undefined).filter(object)));
    return true;
  }
  function restore(s: Schema, value: unknown): unknown {
    if (Array.isArray(s.anyOf)) {
      const branches = s.anyOf.filter(object);
      let candidates = branches.filter(b => matches(b, value));
      if (candidates.length > 1) candidates = candidates.filter(b => matches(b, value, branches));
      const branch = branches.length === 1 ? branches[0] : candidates.length === 1 ? candidates[0] : undefined;
      return branch ? restore(branch, value) : value;
    }
    if (freeObject(s) && typeof value === "string") {
      try { const parsed: unknown = JSON.parse(value); if (object(parsed)) return parsed; } catch { /* 保留坏值，由原本地校验拒绝。 */ }
      return value;
    }
    if (hasProperties(s) && object(value)) {
      const properties = s.properties as Schema, required = Array.isArray(s.required) ? s.required : [];
      return Object.fromEntries(Object.entries(value).filter(([k, v]) => !(own(properties, k) && v === null && !required.includes(k)))
        .map(([k, v]) => [k, own(properties, k) && object(properties[k]) ? restore(properties[k], v) : v]));
    }
    if (Array.isArray(value) && object(s.items)) return value.map(v => restore(s.items as Schema, v));
    return value;
  }
  try {
    const original: unknown = structuredClone(schema);
    if (!object(original)) return undefined;
    const converted = convert(structuredClone(original), 0), wrapped = converted.type !== "object" || !hasProperties(converted);
    const result = wrapped ? { type: "object", additionalProperties: false, required: ["value"], properties: { value: converted } } : converted;
    if (codexOutputSchemaIncompatibility(result)) return undefined;
    return { schema: result, restore: value => restore(original, wrapped && object(value) ? value.value : value) };
  } catch { return undefined; }
}
