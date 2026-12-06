type Value = Record<string, unknown>;
const object = (v: unknown): v is Value => !!v && typeof v === 'object' && !Array.isArray(v);

/** 只决定说明展开，不授予模型、费用、工具或执行权限。新增同义词在此表测试。 */
export const AGENT_CAPABILITY_KEYWORDS: ReadonlyArray<{ kinds: readonly string[]; tools?: readonly string[]; pattern: RegExp }> = [
  { kinds: ['enhanceLocal'], pattern: /放大|超分|高清增强|upscal|super.?resolution|(?:4|8|16)\s*k/iu },
  { kinds: ['vectorize'], pattern: /矢量|向量图|vectoriz|vectoris|svg/iu },
  { kinds: ['svgDraw'], tools: ['canvas.draw_svg'], pattern: /矢量|向量图|svg|vector|logo|图标|徽章|信息图|简单图表|扁平插画|badge|infographic/iu },
  { kinds: ['imageEdit'], pattern: /裁剪|裁切|切图|切片|切分|九宫格|抠图|去背景|移除背景|改尺寸|缩放|扩图|局部重绘|蒙版|分区放大|crop|resize|cutout|outpaint|inpaint|grid.?split/iu },
  { kinds: ['videoGen', 'videoEnhance'], pattern: /视频|短片|电影|video|footage/iu },
  { kinds: ['audioGen'], pattern: /音频|朗读|配乐|音乐|语音|旁白|音效|audio|tts|music/iu },
  { kinds: ['videoDub'], pattern: /配音|口型|音轨|dubb|soundtrack/iu },
  { kinds: ['sceneComposite'], pattern: /智能合成|场景合成|融合素材|scene.?composit/iu },
  { kinds: ['relight'], pattern: /打光|布光|光照|relight/iu },
  { kinds: ['multiAngle'], pattern: /多角度|多视角|multi.?angle/iu },
  { kinds: ['parts'], pattern: /拆件|拆分元素|parts|decompos/iu },
  { kinds: ['psdExport'], tools: ['canvas.export_psd'], pattern: /psd|分层文件|(?:PS|Photoshop)\s*(?:里|中)?\s*改字/iu },
  { kinds: ['storyboard'], tools: ['director.'], pattern: /分镜|导演台|storyboard/iu },
  { kinds: ['ecomImage'], pattern: /商品主图|电商|商品图|e.?commerce/iu },
  { kinds: ['charCard'], pattern: /角色卡|人物卡|角色设定|character.?card/iu },
  { kinds: ['creativePreset'], pattern: /创意预设|创意模板|表情包|贴纸|一套表情|stickers?|creative.?preset/iu },
  { kinds: ['imageGen'], pattern: /生图|图片|绘制|插画|插图|海报|透明素材|贴纸|表情|图标|动图|gif|svg|image.?generat|illustrations?|posters?/iu },
  { kinds: ['comfy'], tools: ['comfy.'], pattern: /comfy|工作流模板/iu },
  { kinds: [], tools: ['canvas.arrange'], pattern: /排版|布局|分区|整理.*画布|arrange|layout/iu },
  { kinds: [], tools: ['assets.'], pattern: /图库|资产|素材库|复用|asset|reuse/iu },
  { kinds: [], tools: ['canvas.'], pattern: /画布节点|节点连线|canvas.?node/iu },
];
const commonKinds = ['prompt', 'note', 'llmText'];
const commonTools = ['goal.read_output', 'goal.read_capability', 'canvas.node_list', 'canvas.selection_context'];
/** 能力要求与用户上限共用分句否定判断；否定费用、提醒执行不等于否定动作。 */
export function agentRequirementPrefixNegated(text: string): boolean {
  const prefix = text.replace(/(?:不要|不用|无需|不需要|禁止|不得|避免|别|不)\s*(?:额外)?付费|(?:不要|别|不能|不得|不)\s*忘(?:记)?(?:了)?/gu, '');
  return /(?:不要|不用|无需|不需要|禁止|不得|避免|不必|别|不再|不是要)[^，,；;。.!?！？\n]{0,16}$|不(?:\s|自动|进行|使用|采用|生成|转|做|用)*$/u.test(prefix);
}
function affirmativeKeyword(text: string, pattern: RegExp): boolean {
  // 逐个词看当前分句，否定一个动作不能抹掉后面单独提出的肯定要求。
  const matches = text.matchAll(new RegExp(pattern.source, `${pattern.flags.replace(/g/g, '')}g`));
  for (const match of matches) {
    const clauses = text.slice(0, match.index).split(/[，,；;。.!?！？\n]|但是|但|而是|然后|不过|却/u);
    if (!agentRequirementPrefixNegated(clauses[clauses.length - 1])) return true;
  }
  return false;
}
function sourceText(input: Value): string {
  const texts = [input.originalGoal, input.goal, input.userText];
  for (const key of ['deliverables', 'requirements']) if (Array.isArray(input[key])) for (const r of input[key]) if (object(r)) texts.push(r.sourceText, r.title);
  for (const key of ['answeredQuestions', 'answerHistory']) if (Array.isArray(input[key])) for (const q of input[key]) if (object(q) && q.requirementChange !== false) texts.push(q.answer);
  return texts.filter((t): t is string => typeof t === 'string').join('\n');
}
function reads(input: Value): string[] {
  return (Array.isArray(input.tools) ? input.tools : []).flatMap(t => object(t) && t.tool === 'goal.read_capability' && t.status === 'done' && object(t.args) && typeof t.args.kind === 'string' && object(t.result) && t.result.kind === 'done' && object(t.result.data) && t.result.data.kind === t.args.kind ? [t.args.kind] : []);
}
export function selectAgentCapabilityKinds(input: Value): string[] {
  const text = sourceText(input), selected = new Set(commonKinds);
  for (const rule of AGENT_CAPABILITY_KEYWORDS) if (affirmativeKeyword(text, rule.pattern)) rule.kinds.forEach(kind => selected.add(kind));
  for (const task of Array.isArray(input.tasks) ? input.tasks : []) if (object(task) && typeof task.kind === 'string') selected.add(task.kind);
  for (const key of ['deliverables', 'requirements']) for (const requirement of Array.isArray(input[key]) ? input[key] : []) if (object(requirement)) {
    for (const field of ['kind', 'taskKind']) if (typeof requirement[field] === 'string') selected.add(requirement[field]);
  }
  reads(input).forEach(kind => selected.add(kind));
  return [...selected];
}
function selectTools(input: Value): Set<string> {
  const text = sourceText(input), result = new Set(commonTools);
  for (const rule of AGENT_CAPABILITY_KEYWORDS) if (affirmativeKeyword(text, rule.pattern)) rule.tools?.forEach(id => result.add(id));
  for (const t of Array.isArray(input.tools) ? input.tools : []) if (object(t) && typeof t.tool === 'string') result.add(t.tool);
  reads(input).forEach(kind => result.add(kind));
  return result;
}
const sentence = (v: unknown) => typeof v === 'string' ? (v.match(/^[^。！？!?；;\n]+[。！？!?；;]?/u)?.[0] ?? v).slice(0, 80) : '';
function kindIndex(kind: string, fields: unknown, description?: unknown): Value {
  // 说明由本轮完整目录提供；视图模块不加载执行登记表，避免纯压缩工具牵入整条运行链。
  const d = object(description) ? description : {}, fallback = ['prompt', 'note'].includes(kind) ? 'none' : kind === 'llmText' ? 'chat' : ['imageGen', 'videoGen', 'comfy'].includes(kind) ? 'paid' : 'unknown';
  const variants = ['operations', 'engines'].flatMap(key => object(d[key]) ? Object.values(d[key]).filter(object) : []);
  const costs = [...new Set([d.costClass ?? fallback, ...variants.map(v => v.costClass)].filter(v => typeof v === 'string'))];
  return { kind, detail: 'index', purpose: sentence(d.purpose ?? ({ prompt: '保留原目标或提示词。', note: '保存便签。', llmText: '创作或处理文字。', imageGen: '按imageFeatures选模生成图片、透明素材、GIF动图或纯文字单张SVG；详见goal.read_capability。', videoGen: '生成视频。', comfy: '运行已有工作流模板。' } as Record<string, string>)[kind] ?? '已登记任务能力。'), fields: Array.isArray(fields) ? fields : d.fields ?? [], costClass: costs.length > 1 ? costs : costs[0] };
}
/** 原始任务schema仅用于投影视图；本地校验和结构化输出从未使用这个子集。 */
export function agentTaskSchemaVariants(schema: unknown): Value[] {
  if (!object(schema) || !object(schema.properties) || !object(schema.properties.tasks) || !object(schema.properties.tasks.items)) return [];
  const variants = schema.properties.tasks.items.anyOf;
  return Array.isArray(variants) ? variants.filter(object) : [];
}
function variantKind(v: Value): string | undefined { return object(v.properties) && object(v.properties.kind) && typeof v.properties.kind.const === 'string' ? v.properties.kind.const : undefined; }

export function projectAgentCapabilityContext(input: Value): Value {
  // 已投影视图不被当作新的完整来源；调用方须从本轮完整目录重新构造视图。
  if (object(input._momoCapabilityView) && input._momoCapabilityView.version === 1) return input;
  const selected = new Set(selectAgentCapabilityKinds(input)), selectedTools = selectTools(input), next = { ...input };
  const descriptions = object(input.derivedTaskKinds) ? input.derivedTaskKinds : object(input.derivedTasks) ? input.derivedTasks : {};
  const variants = agentTaskSchemaVariants(input.taskSchema), fullKinds: string[] = [], indexes = new Map<string, Value>();
  if (variants.length && object(input.taskSchema) && object(input.taskSchema.properties) && object(input.taskSchema.properties.tasks)) {
    const schema = input.taskSchema, properties = schema.properties as Value, tasks = properties.tasks as Value;
    const full = variants.filter(v => { const kind = variantKind(v); if (!kind) return true; if (selected.has(kind)) { if (!fullKinds.includes(kind)) fullKinds.push(kind); return true; } const data = object(v.properties) && object(v.properties.data) ? v.properties.data : {};
      indexes.set(kind, kindIndex(kind, object(data.properties) ? Object.keys(data.properties) : [], descriptions[kind])); return false; });
    // 同一能力的互斥分支字段取并集，不能只留下target或factor的一半。
    for (const v of variants) { const kind = variantKind(v), data = object(v.properties) && object(v.properties.data) ? v.properties.data : {}; if (kind && indexes.has(kind) && object(data.properties)) indexes.get(kind)!.fields = [...new Set([...(indexes.get(kind)!.fields as string[]), ...Object.keys(data.properties)])]; }
    // 派生目录已给出同一种类的完整字段索引，不在schema旁再传一份；不完整的说明仍保留schema并集。
    const schemaIndexes = [...indexes.values()].filter(index => {
      const description = descriptions[index.kind as string];
      return !object(description) || !Array.isArray(description.fields) || (index.fields as string[]).some(field => !(description.fields as unknown[]).includes(field));
    });
    next.taskSchema = { ...schema, properties: { ...properties, tasks: { ...tasks, items: { ...(tasks.items as Value), anyOf: full } } }, ...(schemaIndexes.length ? { _momoCapabilityIndex: schemaIndexes } : {}) };
  }
  for (const key of ['derivedTaskKinds', 'derivedTasks']) if (object(input[key])) next[key] = Object.fromEntries(Object.entries(input[key]).map(([kind, d]) => {
    if (kind === 'dependency' || selected.has(kind)) { if (kind !== 'dependency' && !fullKinds.includes(kind)) fullKinds.push(kind); return [kind, d]; }
    return [kind, kindIndex(kind, object(d) ? d.fields : undefined, d)];
  }));
  const fullTools: string[] = [];
  if (Array.isArray(input.capabilityCatalog)) next.capabilityCatalog = input.capabilityCatalog.map(c => {
    if (!object(c) || typeof c.id !== 'string') return c;
    if ([...selectedTools].some(id => c.id === id || id.endsWith('.') && (c.id as string).startsWith(id))) { fullTools.push(c.id); return c; }
    const schema = object(c.inputSchema) ? c.inputSchema : {};
    return { id: c.id, detail: 'index', risk: c.risk, description: sentence(c.description), fields: object(schema.properties) ? Object.keys(schema.properties) : [], costClass: c.costClass ?? 'unknown' };
  });
  if (variants.length || object(input.derivedTaskKinds) || object(input.derivedTasks) || Array.isArray(input.capabilityCatalog) && input.capabilityCatalog.some(c => object(c) && typeof c.id === 'string')) next._momoCapabilityView = { version: 1, fullKinds, fullTools, read: { tool: 'goal.read_capability', args: { kind: '任务种类或工具ID' } }, protocol: 'detail=index只是一句话用途、字段名及费用索引；派生索引统一见derivedTasks/derivedTaskKinds；需要完整参数说明时先调用只读goal.read_capability。返回的完整说明在本轮回执和下一轮视图中可见；索引不放宽原完整schema、费用与权限校验。' };
  return next;
}

/** 校验仍由完整规则执行；这里只给未展开种类附上可直接照做的读取提示。 */
export function agentCapabilityValidationHint(error: string, output: unknown, view: Value): string {
  if (typeof output === 'string') { try { output = JSON.parse(output); } catch { return error; } }
  if (!object(output) || !Array.isArray(output.tasks) || !object(view._momoCapabilityView) || !Array.isArray(view._momoCapabilityView.fullKinds)) return error;
  const full = view._momoCapabilityView.fullKinds;
  const kinds = [...new Set(output.tasks.flatMap(t => object(t) && typeof t.kind === 'string' && !full.includes(t.kind) ? [t.kind] : []))];
  return kinds.length ? `${error}；该种类仅展示了索引，请先读取完整说明：${kinds.map(kind => `goal.read_capability({"kind":${JSON.stringify(kind)}})`).join('、')}` : error;
}
