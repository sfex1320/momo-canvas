import { agentDesignObjectDisplayContent } from "../agentRuntime/designObjectProtocol";
import {agentFieldLengthRequirements,agentFieldLengthPattern} from '../fieldLength';
import type { AgentTextContract, AgentTextRequest, AgentTaskAttempt } from "../types";
import { parseJsonLoose } from "../utils";

/** 单步文本执行协议；纯数据转换，不依赖自主运行器或store。 */
export const AGENT_TEXT_LABELS: Record<AgentTextContract["kind"], string> = { script: "剧本", character: "角色定义", scene: "场景定义", storyboard: "分镜", style: "风格Bible", prop: "道具Bible", text: "文字作品" };
const artifactFields = { script: ["起因", "发展", "结果"], scene: ["空间布局", "材质与光线", "遮挡与纵深"], character: ["角色", "设定"], storyboard: ["时段", "机位", "空间", "动作", "连续性"], style: ["视觉基调", "色彩与光线", "材质与质感", "连续性约束"], prop: ["道具", "外观与材质", "数量与持有关系", "连续性约束"] };
export function agentTextGenerationSchema(kind: AgentTextContract["kind"], references: string[], sounds?: string[], expectedItems?: number, targetLength?: number) {
  // 生成预算不改变验收口径；用原长度区间内的目标分配字段，避免每个字段各扩成整篇。
  const itemCount = kind === "character" || kind === "storyboard" || kind === "prop" ? expectedItems : 1;
  const keys = kind === "text" ? [] : artifactFields[kind];
  const header = `# ${AGENT_TEXT_LABELS[kind]}${references.length ? `引用资产：${references.join("、")}` : ""}${sounds?.length ? `环境音：${sounds.join("、")}` : ""}`;
  const overhead = [...header.replace(/\s/g, "")].length + (itemCount ?? 0) * (keys.reduce((n, k) => n + k.length + 1, 0) + (itemCount && itemCount > 1 ? 2 : 0));
  const budget = targetLength && targetLength >= 120 && itemCount ? Math.max(24, Math.floor((targetLength - overhead) / itemCount)) : undefined;
  const limit = (key: string) => {
    if (!budget) return 3000;
    if (kind === "character") return key === "角色" ? Math.max(12, Math.floor(budget * .15)) : Math.max(12, budget - Math.max(12, Math.floor(budget * .15)));
    if (kind === "storyboard") return Math.max(key === "时段" ? 12 : 6, Math.floor(budget * ({ 时段: .15, 机位: .12, 空间: .22, 动作: .35, 连续性: .16 }[key] ?? .2)));
    return Math.max(8, Math.floor(budget / keys.length));
  };
  const fields = (names: string[]) => ({ type: "object", additionalProperties: false, required: names, properties: Object.fromEntries(names.map(key => [key, { type: "string", minLength: 1, maxLength: 3000, ...(budget ? { description: `建议不超过${limit(key)}字，提前组织一条完整短句并留余量；必要事实不能截断，全部字段合计一份正文。` } : {}) }])) });
  const propItem = { ...fields(artifactFields.prop), required: [...artifactFields.prop, "引用资产"], properties: { ...fields(artifactFields.prop).properties, 引用资产: { type: "array", maxItems: references.length, uniqueItems: true, items: references.length ? { type: "string", enum: references } : { type: "string" } } } };
  const content = kind === "prop" ? { type: "array", minItems: 1, maxItems: 24, items: propItem } : kind === "text" ? { type: "string", minLength: 1, maxLength: 12000 } : kind === "character" || kind === "storyboard" ? { type: "array", minItems: expectedItems ?? 1, maxItems: expectedItems ?? 24, items: fields(artifactFields[kind]) } : fields(artifactFields[kind]);
  return { type: "object", additionalProperties: false, required: ["artifact", "content", "references", "environmentSoundSources"], properties: { artifact: { const: kind }, content, references: { const: references }, environmentSoundSources: { type: "array", maxItems: sounds?.length ?? 24, items: sounds?.length ? { type: "string", enum: sounds } : { type: "string", minLength: 1, maxLength: 200 } } } };
}

type RenderRequest = Pick<AgentTextRequest, "outputKind" | "requiredAssetIds" | "environmentSoundAllowed" | "expectedItems" | "repairBase"> & Partial<Pick<AgentTextRequest, "system" | "user" | "contractSnapshot" | "fieldLengthProtocol" | "genericTextProtocol">> & { designLayoutProtocol?: 2 };
const ordered = (v: unknown): unknown => Array.isArray(v) ? v.map(ordered) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).filter(([, x]) => x !== undefined).sort(([a], [b]) => a.localeCompare(b)).map(([k, x]) => [k, ordered(x)])) : v;
const same = (a: unknown, b: unknown) => JSON.stringify(ordered(a)) === JSON.stringify(ordered(b));
type RepairWalk = { requests: Set<RenderRequest>; ids: Set<string>; characters: number; depth: number };
const repairWalk = (): RepairWalk => ({ requests: new Set(), ids: new Set(), characters: 0, depth: 0 });
/** 字段路径只在模型实际content叶子中枚举；不接受元数据、原型路径或隐式扩展。 */
function textRepairBase(request: RenderRequest, walk = repairWalk()) {
  const repair = request.repairBase;
  if (!repair || typeof repair.sourceAttemptId !== "string" || !repair.sourceAttemptId || repair.sourceAttemptId.length > 100 || typeof repair.modelResponseText !== "string" || repair.modelResponseText.length > 60000 || !Array.isArray(repair.editableFields) || !repair.editableFields.length || repair.editableFields.length > 8 || new Set(repair.editableFields).size !== repair.editableFields.length) throw Error("正文字段返工来源或路径无效/重复");
  if (repair.instruction !== undefined && (typeof repair.instruction !== "string" || !repair.instruction.trim() || repair.instruction.length > 2400)) throw Error("字段返工独立指令无效");
  if (repair.structureVersion !== undefined && repair.structureVersion !== 2) throw Error("字段返工结构版本不支持");
  if (walk.requests.has(request) || walk.ids.has(repair.sourceAttemptId) || ++walk.depth > 8) throw Error("正文字段返工来源链循环或超过8层");
  walk.requests.add(request);walk.ids.add(repair.sourceAttemptId);
  walk.characters += repair.modelResponseText.length + (request.user?.length ?? 0) + (request.system?.length ?? 0);
  if (walk.characters > 240000) throw Error("正文字段返工来源链总字符超过240000，未截断来源");
  const raw = parseJsonLoose<{ content: unknown }>(repair.modelResponseText);
  let base = raw;
  if (repair.sourceRequest !== undefined) {
    const source = repair.sourceRequest;
    if (!source || typeof source.system !== "string" || source.system.length > 16000 || typeof source.user !== "string" || source.user.length > 48000 || !source.repairBase) throw Error("连续字段返工缺少真实来源请求");
    const currentInput = parseJsonLoose<Record<string, unknown>>(request.user ?? ""), sourceInput = parseJsonLoose<Record<string, unknown>>(source.user);
    const currentScope = currentInput?.scope as Record<string, unknown> | undefined, sourceScope = sourceInput?.scope as Record<string, unknown> | undefined;
    if (!currentScope || !sourceScope || ["runId", "boardId", "taskId", "nodeId"].some(k => typeof currentScope[k] !== "string" || !currentScope[k] || currentScope[k] !== sourceScope[k]) || !Number.isInteger(currentScope.revision) || !Number.isInteger(sourceScope.revision) || Number(sourceScope.revision) < 1 || Number(sourceScope.revision) > Number(currentScope.revision)) throw Error("连续字段返工请求作用域或来源版本不一致");
    if (source.outputKind !== request.outputKind || !same(source.requiredAssetIds ?? [], request.requiredAssetIds ?? []) || !same(source.environmentSoundAllowed, request.environmentSoundAllowed) || source.expectedItems !== request.expectedItems || source.designLayoutProtocol !== request.designLayoutProtocol || source.genericTextProtocol !== request.genericTextProtocol || !same(sourceInput?.originalRequirements, currentInput?.originalRequirements) || !same(sourceInput?.hardConstraints, currentInput?.hardConstraints)) throw Error("连续字段返工原始种类/引用/声音或硬约束已变化");
    base = materializeTextCandidate(source, raw, walk) as { content: unknown };
  }
  if (!base) throw Error("字段返工基底必须是已保存完整JSON，不能猜测或截断");
  renderAgentTextCandidate({ ...request, repairBase: undefined }, base);
  const paths = agentTextEditableContentPaths(request, base);
  if (repair.editableFields.some(p => typeof p !== "string" || !paths.includes(p))) throw Error("正文返工字段路径不存在或越界");
  return { repair, base };
}
/** 来源先经原账本准入；当前字段返工只保持与画布逐字一致的正文，不静默采用历史稿。 */
export function agentTextMatchesCurrentRepairSource(source: AgentTaskAttempt, currentOutput: unknown): boolean {
  return source.status === "done" && typeof currentOutput === "string" && currentOutput === source.textOutput;
}
/** 复用原字段协议的真实content路径；不枚举引用/环境音/原型元数据。 */
export function agentTextEditableContentPaths(request: RenderRequest, value: unknown): string[] {
  renderAgentTextCandidate({ ...request, repairBase: undefined }, value);
  const base = value as { content: unknown }, kind = request.outputKind!;
  return kind === "prop" ? (base.content as Record<string, unknown>[]).flatMap((_item, i) => artifactFields.prop.map(k => `content.${i}.${k}`)) : kind === "text" ? ["content"] : kind === "character" || kind === "storyboard" ? (base.content as Record<string, unknown>[]).flatMap((item, i) => Object.keys(item).map(k => `content.${i}.${k}`)) : Object.keys(base.content as Record<string, unknown>).map(k => `content.${k}`);
}
export function agentTextRepairSchema(request: RenderRequest) {
  const { repair } = textRepairBase(request);
  if(request.fieldLengthProtocol!==undefined&&request.fieldLengthProtocol!==1)throw Error('未知字段长度Schema协议');
  const rules=request.fieldLengthProtocol===1?agentFieldLengthRequirements(repair.instruction??'',repair.editableFields):[];
  if(request.fieldLengthProtocol===1&&!rules.length)throw Error('新字段长度Schema缺少唯一明确区间');
  return { type: "object", additionalProperties: false, required: ["artifact", "replacements"], properties: { artifact: { const: request.outputKind }, replacements: { type: "object", additionalProperties: false, required: repair.editableFields, properties: Object.fromEntries(repair.editableFields.map(p => {const rule=rules.find(r=>r.field===p);return [p, { type: "string", minLength: 1, maxLength: 3000,...(rule?{pattern:agentFieldLengthPattern(rule)}:{}), description: "仅返回这个字段的完整修正正文，不重复其他字段或给修改说明" }]})) } } };
}
export function agentTextRepairSourceFields(request: RenderRequest): Record<string, string> {
  const { repair, base } = textRepairBase(request);
  return Object.fromEntries(repair.editableFields.map(path => [path, path.split(".").reduce((value, key) => (value as Record<string, unknown>)[key], base as unknown) as string]));
}

/** 重建结构值而不伪造新的模型raw；每层原请求/原回包仍由账本独立保留。 */
export function materializeAgentTextCandidate(request: RenderRequest, value: unknown): Record<string, unknown> {
  return materializeTextCandidate(request, value, repairWalk());
}
function materializeTextCandidate(request: RenderRequest, value: unknown, walk: RepairWalk): Record<string, unknown> {
  if (request.repairBase) {
    const { repair, base } = textRepairBase(request, walk), patch = value as { artifact?: unknown; replacements?: unknown };
    if (!patch || patch.artifact !== request.outputKind || Object.keys(patch).length !== 2 || !patch.replacements || typeof patch.replacements !== "object" || Array.isArray(patch.replacements)) throw Error("正文字段返工种类或结构不符");
    const replacements = patch.replacements as Record<string, unknown>;
    if (Object.keys(replacements).length !== repair.editableFields.length || Object.keys(replacements).some(p => !repair.editableFields.includes(p))) throw Error("正文返工字段与白名单不符");
    for (const path of repair.editableFields) {
      const text = replacements[path];
      if (typeof text !== "string" || !text.trim() || text.length > 3000) throw Error("正文返工字段缺失或过长");
      if (repair.structureVersion === 2 && request.outputKind !== "text" && /(?:^|\n)\s*(?:#{1,6}\s|(?:\d+\.\s*)?(?:时段|机位|空间|动作|连续性|角色|设定|起因|发展|交接|结果|空间布局|材质与光线|遮挡与纵深)[：:])/.test(text)) throw Error("字段返工返回了整稿/多字段结构，不能嵌入单个正文叶子");
      if (repair.structureVersion === 2 && (request.outputKind === "style" || request.outputKind === "prop") && /(?:^|\n)\s*(?:視覚|视觉基调|色彩与光线|材质与质感|连续性约束|道具|外观与材质|数量与持有关系|引用资产)[：:]/.test(text)) throw Error("新Bible字段返工含其他栏目，不能嵌入单叶");
      const parts = path.split(".");let target = base as unknown as Record<string, unknown>;
      for (const p of parts.slice(0, -1)) target = target[p] as Record<string, unknown>;
      target[parts[parts.length - 1]] = text;
    }
    renderAgentTextCandidate({ ...request, repairBase: undefined }, base);
    return base as unknown as Record<string, unknown>;
  }
  renderAgentTextCandidate(request, value);
  return value as Record<string, unknown>;
}

/** 只排版模型返回字段和引用；定点修正仅合入本次模型返回的白名单字段，原JSON独立保留。 */
export function renderAgentTextCandidate(request: RenderRequest, value: unknown): string {
  if(request.genericTextProtocol!==undefined&&(request.genericTextProtocol!==1||request.outputKind!=="text"||request.designLayoutProtocol!==undefined))throw Error("通用正文呈现协议种类或版本不支持");
  if (request.repairBase) return renderAgentTextCandidate({ ...request, repairBase: undefined }, materializeAgentTextCandidate(request, value));
  const v = value as { artifact?: unknown; content?: unknown; references?: unknown; environmentSoundSources?: unknown };
  const kind = request.outputKind;
  if (!kind || !v || v.artifact !== kind || Object.keys(v).some(k => !["artifact", "content", "references", "environmentSoundSources"].includes(k))) throw Error("正文单项交付结构或种类不符，未采用");
  if (JSON.stringify(v.references) !== JSON.stringify(request.requiredAssetIds ?? [])) throw Error("模型返回引用与本任务真实资产不一致，未采用");
  if (!Array.isArray(v.environmentSoundSources) || v.environmentSoundSources.length > 24 || v.environmentSoundSources.some(s => typeof s !== "string" || !s.trim() || s.length > 200 || request.environmentSoundAllowed !== undefined && !request.environmentSoundAllowed.includes(s)) || new Set(v.environmentSoundSources).size !== v.environmentSoundSources.length) throw Error("模型声音声明无效或超出原环境音白名单，未采用");
  const read = (x: unknown): string => { if (typeof x !== "string" || !x.trim() || x.length > 12000) throw Error("正文交付字段缺失或过长");return x.trim(); };
  const record = (x: unknown, keys: string[]) => { if (!x || typeof x !== "object" || Array.isArray(x) || Object.keys(x).length !== keys.length || keys.some(k => !(k in x))) throw Error("正文交付字段结构不符");return keys.map(k => `${k}：${read((x as Record<string, unknown>)[k])}`).join("\n"); };
  let body: string;
  if (kind === "text") body = read(agentDesignObjectDisplayContent(request, v.content));
  else if (kind === "prop") {
    if (!Array.isArray(v.content) || !v.content.length || v.content.length > 24) throw Error("道具正文条目数量无效");
    const propNames = (v.content as Array<Record<string, unknown>>).map(item => typeof item?.道具 === "string" ? item.道具.trim() : "");
    if (new Set(propNames).size !== propNames.length) throw Error("道具同名条目身份不明确，不能按索引合并，请明确命名/数量");
    body = v.content.map((item, i) => {
      if (!item || typeof item !== "object" || Array.isArray(item)) throw Error("道具条目结构无效");
      const { 引用资产: refs, ...own } = item as Record<string, unknown>;
      if (!Array.isArray(refs) || refs.some(id => typeof id !== "string" || !(request.requiredAssetIds ?? []).includes(id)) || new Set(refs).size !== refs.length) throw Error("道具本条引用资产无效、重复或未冻结");
      return `${i + 1}. ${record(own, artifactFields.prop)}\n引用资产：${refs.length ? refs.join("、") : "无指定引用"}`;
    }).join("\n\n");
  }
  else if (kind === "character" || kind === "storyboard") {
    if (!Array.isArray(v.content) || !v.content.length || v.content.length > 24 || request.expectedItems !== undefined && v.content.length !== request.expectedItems) throw Error("正文角色/分镜数量与原目标不符");
    body = v.content.map((x, i) => `${i + 1}. ${record(x, artifactFields[kind])}`).join("\n\n");
  } else {
    // 已保存早期T16模型回包使用“交接”；保留可重建性，新通用剧本协议采用“发展”。
    const legacyHandoff = kind === "script" && v.content && typeof v.content === "object" && "交接" in v.content && !("发展" in v.content);
    body = record(v.content, legacyHandoff ? ["起因", "交接", "结果"] : artifactFields[kind]);
  }
  return [...(request.genericTextProtocol===1?[]:[`# ${AGENT_TEXT_LABELS[kind]}`]), body, ...(v.environmentSoundSources.length ? [`环境音：${v.environmentSoundSources.join("、")}`] : []), ...((request.requiredAssetIds?.length ?? 0) ? [`引用资产：${request.requiredAssetIds!.join("、")}`] : [])].join("\n\n");
}
