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
  function literalType(value: unknown): string | undefined {
    if (value === null) return "null";
    if (Array.isArray(value)) return "array";
    if (object(value)) return "object";
    if (typeof value === "number") return Number.isFinite(value) ? Number.isInteger(value) ? "integer" : "number" : undefined;
    if (typeof value === "string" || typeof value === "boolean") return typeof value;
  }
  function literalShape(literals: unknown[], depth = 0): Schema | undefined {
    if (!literals.length || depth > 128) return undefined;
    const types = [...new Set(literals.map(literalType))];
    if (types.some(type => type === undefined)) return undefined;
    const objects = literals.filter(object), keys = objects.length ? Object.keys(objects[0]) : [];
    // 异键对象不能把缺席的键设为必填；逐成员闭合分支，原 enum 继续约束精确取值。
    if (objects.length && (objects.length !== literals.length || objects.some(value => Object.keys(value).length !== keys.length || keys.some(key => !own(value, key))))) {
      const branches = literals.map(value => literalShape([value], depth + 1));
      return branches.every(object) ? { anyOf: branches } : undefined;
    }
    const result: Schema = { type: types.length === 1 ? types[0] : types };
    if (objects.length) {
      const properties = keys.map(key => [key, literalShape(objects.map(value => value[key]), depth + 1)] as const);
      if (properties.some(([, shape]) => !shape)) return undefined;
      result.properties = Object.fromEntries(properties);
      result.required = keys;
      result.additionalProperties = false;
    }
    const arrays = literals.filter(Array.isArray);
    if (arrays.length) {
      const elements: unknown[] = arrays.flat();
      const items = elements.length ? literalShape(elements, depth + 1) : { type: "string" };
      if (!items) return undefined;
      result.items = items;
      // 空数组仍需合法 items；限制长度避免这个占位类型收进真实元素。
      if (!elements.length) result.maxItems = 0;
    }
    return result;
  }
  function visit(value: unknown) {
    if (!object(value)) return;
    for (const key of transportRemovedKeywords) delete value[key];
    // strict 和判别改名之后补类型及复合字面量形状；联合/引用及显式类型保持原约束。
    if (!own(value, "type") && !own(value, "anyOf") && !own(value, "$ref")) {
      const literals = own(value, "const") ? [value.const] : Array.isArray(value.enum) ? value.enum : [];
      const shape = literalShape(literals);
      if (shape) for (const [key, child] of Object.entries(shape)) if (!own(value, key)) value[key] = child;
    }
    for (const key of ["properties", "$defs", "definitions"]) if (object(value[key])) Object.values(value[key]).forEach(visit);
    if (own(value, "items")) visit(value.items);
    if (Array.isArray(value.anyOf)) value.anyOf.forEach(visit);
  }
  visit(result);
  return result;
}

/** 传输Schema的显式类型守门；anyOf/$ref本身豁免，但仍检查其内的Schema位置。 */
export function codexOutputSchemaTypeIncompatibility(schema: unknown): string | undefined {
  const active = new Set<object>();
  function visit(value: unknown, depth: number): string | undefined {
    if (!object(value)) return "Schema须为对象";
    if (depth > 128 || active.has(value)) return "Schema循环或嵌套过深";
    if (!own(value, "type") && !own(value, "anyOf") && !own(value, "$ref")) return "Schema缺少 type";
    active.add(value);
    try {
      for (const key of ["properties", "$defs", "definitions"]) if (object(value[key])) {
        for (const child of Object.values(value[key])) { const reason = visit(child, depth + 1); if (reason) return reason; }
      }
      if (own(value, "items")) { const reason = visit(value.items, depth + 1); if (reason) return reason; }
      if (Array.isArray(value.anyOf)) for (const child of value.anyOf) { const reason = visit(child, depth + 1); if (reason) return reason; }
    } finally { active.delete(value); }
  }
  return visit(schema, 0);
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

/** 严格形状适配后只提前联合判别键；普通属性原名传输，解名后再走原 restore。 */
export function codexKeyOrderSchemaAdapter(schema: Schema): { schema: Schema; restore(value: unknown): unknown } {
  type Field = { name: string; child: Order };
  type Order = { properties?: Map<string, Field>; items?: Order; anyOf?: Order[] };
  type Converted = { schema: Schema; order: Order };
  type Branch = Converted & { source: Schema; tags: Set<string>; anyOf?: Branch[]; children: Map<string, Converted> };
  const snapshot = structuredClone(schema);
  const compound = (v: unknown) => object(v) || Array.isArray(v);
  const fixed = (s: Schema) => compound(s.const) || Array.isArray(s.enum) && s.enum.some(compound);
  const equal = (a: unknown, b: unknown): boolean => {
    if (a === b) return true;
    if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((v, i) => equal(v, b[i]));
    return object(a) && object(b) && Object.keys(a).length === Object.keys(b).length && Object.keys(a).every(k => own(b, k) && equal(a[k], b[k]));
  };
  function alternatives(nodes: Branch[]): Branch[] | undefined {
    const result: Branch[] = [];
    for (const node of nodes) {
      if (fixed(node.source)) return undefined;
      if (object(node.source.properties)) result.push(node);
      else if (node.anyOf) {
        const nested = alternatives(node.anyOf); if (!nested) return undefined;
        result.push(...nested);
      } else return undefined;
    }
    return result;
  }
  // 同一值位置一起编译：anyOf 的兄弟分支会在 restore 中合看，别名和字面量避让也必须一致。
  // 按原属性名/items 进入下一位置，完全无关的嵌套对象不会影响当前判别键。
  function convert(schemas: Schema[], inheritedLiterals: unknown[] = []): Converted[] {
    const nodes: Branch[] = [];
    function branch(source: Schema): Branch {
      const node: Branch = { source, schema: { ...source }, order: {}, tags: new Set(), children: new Map() };
      nodes.push(node);
      if (!fixed(source) && Array.isArray(source.anyOf)) node.anyOf = source.anyOf.map(child => branch(child as Schema));
      return node;
    }
    const roots = schemas.map(branch), names = new Set<string>();
    const literals = [...inheritedLiterals, ...nodes.flatMap(({ source }) => fixed(source) ? [source.const, ...(Array.isArray(source.enum) ? source.enum : [])].filter(compound) : [])];
    for (const { source } of nodes) if (object(source.properties)) Object.keys(source.properties).forEach(name => names.add(name));
    for (const value of literals) if (object(value)) Object.keys(value).forEach(name => names.add(name));
    for (const node of nodes) if (node.anyOf) {
      const variants = alternatives(node.anyOf); if (!variants || variants.length < 2) continue;
      for (const name of Object.keys(variants[0].source.properties as Schema)) {
        const values: unknown[] = [];
        const shared = variants.every(({ source }) => {
          const child = (source.properties as Schema)[name];
          if (!Array.isArray(source.required) || !source.required.includes(name) || !object(child) || !own(child, "const")) return false;
          values.push(child.const); return true;
        });
        // 同 kind 的不同 data 分支可以重复 const，只需至少两种判别值。
        if (shared && values.some(value => !equal(value, values[0]))) variants.forEach(variant => variant.tags.add(name));
      }
    }
    const aliases = new Map<string, string>();
    for (const name of new Set(nodes.flatMap(node => [...node.tags]))) {
      let alias = name.charAt(0).toUpperCase() + name.slice(1);
      // 同位置冲突时前置 A，得到字母排序更早的 AKind/AAction 等可读判别名。
      if (alias !== name) while (names.has(alias)) alias = "A" + alias;
      names.add(alias); aliases.set(name, alias);
    }
    const properties = new Map<string, { node: Branch; source: Schema }[]>();
    for (const node of nodes) if (!fixed(node.source) && object(node.source.properties)) {
      for (const [name, child] of Object.entries(node.source.properties)) {
        const group = properties.get(name) ?? []; group.push({ node, source: child as Schema }); properties.set(name, group);
      }
    }
    for (const [name, group] of properties) {
      // 固定复合值只提供同位置真实键作避让，绝不将其中的业务数据当 Schema 转换。
      const values = literals.flatMap(value => object(value) && own(value, name) ? [value[name]] : []);
      const children = convert(group.map(child => child.source), values);
      group.forEach(({ node }, index) => node.children.set(name, children[index]));
    }
    const arrays = nodes.filter(node => !fixed(node.source) && object(node.source.items));
    if (arrays.length) {
      const children = convert(arrays.map(node => node.source.items as Schema), literals.flatMap(value => Array.isArray(value) ? value : []));
      arrays.forEach((node, index) => { node.schema.items = children[index].schema; node.order.items = children[index].order; });
    }
    for (const node of nodes) {
      const { source, schema: result, order } = node;
      // 复合字面量连同内部约束原样保留，避免 const/enum 与 properties 矛盾。
      if (fixed(source)) continue;
      if (object(source.properties)) {
        const rename = (name: string) => node.tags.has(name) ? aliases.get(name)! : name;
        order.properties = new Map();
        result.properties = Object.fromEntries(Object.keys(source.properties).map(name => {
          const key = rename(name), child = node.children.get(name)!;
          order.properties!.set(key, { name, child: child.order }); return [key, child.schema];
        }));
        if (Array.isArray(source.required)) result.required = source.required.map(name => typeof name === "string" ? rename(name) : name);
      }
      for (const key of ["$defs", "definitions"]) if (object(source[key])) result[key] = Object.fromEntries(Object.entries(source[key]).map(([name, child]) => [name, convert([child as Schema])[0].schema]));
      if (node.anyOf) { result.anyOf = node.anyOf.map(child => child.schema); order.anyOf = node.anyOf.map(child => child.order); }
    }
    return roots.map(({ schema, order }) => ({ schema, order }));
  }
  function expand(nodes: Order[]): Order[] { return nodes.flatMap(node => [node, ...expand(node.anyOf ?? [])]); }
  function restore(nodes: Order[], value: unknown): unknown {
    const branches = expand(nodes);
    if (Array.isArray(value)) {
      const items = branches.map(node => node.items).filter((node): node is Order => !!node);
      return items.length ? value.map(item => restore(items, item)) : value;
    }
    if (!object(value)) return value; // 自由对象的 JSON 字符串在下一层原 restore 中解析。
    const entries = Object.entries(value).map(([key, v]) => {
      const fields = branches.map(node => node.properties?.get(key)).filter((field): field is Field => !!field);
      return { key, name: fields[0]?.name ?? key, fields, value: v };
    });
    const counts = new Map<string, number>();
    for (const entry of entries) counts.set(entry.name, (counts.get(entry.name) ?? 0) + 1);
    return Object.fromEntries(entries.map(entry => [
      // 同名原键/其它分支的键不能覆盖，留下非法传输键交业务校验拒绝。
      (counts.get(entry.name) ?? 0) > 1 ? entry.key : entry.name,
      entry.fields.length ? restore(entry.fields.map(field => field.child), entry.value) : entry.value,
    ]));
  }
  const converted = convert([snapshot])[0];
  return { schema: converted.schema, restore: value => restore([converted.order], value) };
}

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
