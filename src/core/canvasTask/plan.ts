import type { AppNode, CanvasBranchPlan, CanvasPlanSnapshot } from "../types";

const transient = new Set(["status", "error", "progress", "rev", "inputSig", "history", "name"]);
/** 首批沿用可见默认值；用户明确写出的画幅和清晰度优先。 */
export function planImageSpec(goal: string) {
  const ratio = goal.match(/\b(1:1|16:9|9:16|4:3|3:4|3:2|2:3|21:9)\b/)?.[1];
  const aspect = ratio ?? (/竖屏|竖版/.test(goal) ? "9:16" : /横屏|横版/.test(goal) ? "16:9" : "1:1");
  const resolution = goal.match(/\b([124])\s*K\b/i)?.[1];
  const tier = resolution ? Number(resolution) : /高清|印刷/.test(goal) ? 2 : 1;
  const [w, h] = aspect.split(":").map(Number), long = 1024 * tier;
  return { aspect, resolution: `${tier}K`, width: Math.round(long * w / Math.max(w, h) / 8) * 8, height: Math.round(long * h / Math.max(w, h) / 8) * 8 };
}
/** 对媒体只留指纹；布局/进度不属于语义，引用顺序与选中结果属于语义。 */
export function semanticSignature(node: AppNode, edges: { source: string; target: string }[]): string {
  const ordered = (v: unknown): unknown => Array.isArray(v) ? v.map(ordered) : v && typeof v === "object"
    ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a.localeCompare(b)).map(([k, x]) => [k, ordered(x)])) : v;
  const data = Object.fromEntries(Object.entries(node.data).filter(([k]) => !transient.has(k)));
  const text = JSON.stringify(ordered({ type: node.type, parentId: node.parentId, data,
    upstream: edges.filter(e => e.target === node.id).map(e => e.source) }));
  // 双 32 位指纹，不把 Base64 或凭据复制到计划记录。
  let a = 2166136261, b = 5381;
  for (let i = 0; i < text.length; i++) { a = Math.imul(a ^ text.charCodeAt(i), 16777619); b = Math.imul(b, 33) ^ text.charCodeAt(i); }
  return `${(a >>> 0).toString(16)}${(b >>> 0).toString(16)}:${text.length}`;
}

export function assertPlanContext(snapshot: CanvasPlanSnapshot, activeId: string, nodes: AppNode[], edges: { source: string; target: string }[]) {
  if (snapshot.boardId !== activeId) throw new Error("已切换画布，请返回计划所属画布再应用");
  for (const [id, signature] of Object.entries(snapshot.signatures)) {
    const node = nodes.find(n => n.id === id);
    if (!node) throw new Error(`引用节点 ${id} 已不存在，请重新规划`);
    if (semanticSignature(node, edges) !== signature) throw new Error(`引用节点 ${id} 的素材、参数或依赖已变化，请修改方案后重新预览`);
    if (node.data.status === "running") throw new Error("参考节点正在运行，请等待结果稳定后重新规划");
  }
}

function record(v: unknown): Record<string, unknown> {
  if (!v || typeof v !== "object" || Array.isArray(v)) throw new Error("方案必须是结构化对象");
  return v as Record<string, unknown>;
}
function str(v: unknown, label: string, max = 6000): string {
  if (typeof v !== "string" || !v.trim() || v.length > max || /data:[^;]+;base64,/i.test(v)) throw new Error(`${label}为空、过长或包含媒体编码`);
  return v.trim();
}
function keys(v: Record<string, unknown>, allow: string[]) {
  if (Object.keys(v).some(k => !allow.includes(k))) throw new Error("方案包含未授权字段，请仅使用规定字段");
}
/** 首批只接受三个普通提示词→生图分支；坏方案整体拒绝，绝不静默删边。 */
export function validateBranchPlan(value: unknown): CanvasBranchPlan {
  return validateBranches(value, 3);
}
/** 仅专用桥登记可以使用单项计划；不是助手工具的通用绕过入口。 */
export function validatePhotoshopImagePlan(value: unknown, reference = false): CanvasBranchPlan {
  return validateBranches(value, 1, reference);
}
export function validatePhotoshopPlanOrigin(value: unknown): NonNullable<import('../types').CanvasPlanRecord['origin']> {
  const v = record(value); keys(v, ['kind', 'jobId', 'inputAssetId', 'inputSha256', 'inputRevision','taskType','referenceAssetId','referenceSha256']);
  if (v.kind !== 'photoshop-image-edit' || !/^[A-Za-z0-9_-]{1,128}$/.test(String(v.jobId)) || !/^[A-Za-z0-9_-]{1,128}$/.test(String(v.inputAssetId)) || !/^[a-f0-9]{64}$/.test(String(v.inputSha256)) || !Number.isSafeInteger(v.inputRevision) || Number(v.inputRevision) <= 0) throw new Error('Photoshop 冻结来源登记无效');
  if(v.taskType!==undefined&&!['image-edit','subject-mask','reference-style','texture'].includes(String(v.taskType)))throw new Error('Photoshop 模型任务类型无效');
  if(v.taskType==='reference-style'){if(!/^[A-Za-z0-9_-]{1,128}$/.test(String(v.referenceAssetId))||!/^[a-f0-9]{64}$/.test(String(v.referenceSha256)))throw new Error('Photoshop 风格参考未绑定真实素材SHA');}
  else if(v.referenceAssetId!==undefined||v.referenceSha256!==undefined)throw new Error('此Photoshop任务不允许隐藏参考素材');
  return v as NonNullable<import('../types').CanvasPlanRecord['origin']>;
}
function validateBranches(value: unknown, count: 1 | 3, reference = false): CanvasBranchPlan {
  const raw = record(value);
  keys(raw, ["summary", "nodes", "edges", "branches"]);
  if (!Array.isArray(raw.nodes) || raw.nodes.length !== count * 2 || !Array.isArray(raw.edges) || raw.edges.length !== count * 2 + (reference ? 1 : 0) || !Array.isArray(raw.branches) || raw.branches.length !== count) {
    throw new Error(count === 3 ? "计划须包含三个分支、六个节点和六条引用连线" : 'Photoshop 计划须包含一个分支、两个节点和两条引用连线');
  }
  const refs = new Set(reference ? ["source","reference"] : ["source"]);
  const nodes: CanvasBranchPlan["nodes"] = raw.nodes.map(value => {
    const n = record(value); keys(n, ["ref", "kind", "note", "data"]);
    const ref = str(n.ref, "临时 ID", 40);
    if (!/^[a-zA-Z][a-zA-Z0-9_-]*$/.test(ref) || refs.has(ref)) throw new Error("临时 ID 非法或重复");
    refs.add(ref);
    if (n.kind !== "prompt" && n.kind !== "imageGen") throw new Error("首批计划只允许新增提示词与生图节点");
    const d = record(n.data);
    keys(d, n.kind === "prompt" ? ["text"] : ["prompt", "count"]);
    if (n.kind === "imageGen" && (d.prompt !== "" || d.count !== 1)) throw new Error("生成节点必须读取上游提示词，每分支仅一张图片");
    return { ref, kind: n.kind, note: str(n.note, "节点用途", 80), data: n.kind === "prompt" ? { text: str(d.text, "提示词",count===1?6500:6000) } : { prompt: "", count: 1 } };
  });
  const ids = new Set<string>(), used = new Set<string>();
  const branches = raw.branches.map(value => {
    const b = record(value); keys(b, ["id", "title", "promptRef", "outputRef"]);
    const id = str(b.id, "分支 ID", 40), promptRef = str(b.promptRef, "提示词引用", 40), outputRef = str(b.outputRef, "输出引用", 40);
    if (ids.has(id) || used.has(promptRef) || used.has(outputRef) || promptRef === outputRef) throw new Error("分支引用重复");
    ids.add(id); used.add(promptRef); used.add(outputRef);
    if (nodes.find(n => n.ref === promptRef)?.kind !== "prompt" || nodes.find(n => n.ref === outputRef)?.kind !== "imageGen") throw new Error("分支引用不存在或类型不符");
    return { id, title: str(b.title, "分支标题", 60), promptRef, outputRef };
  });
  const expected = new Set(branches.flatMap(b => [`source>${b.outputRef}`, `${b.promptRef}>${b.outputRef}`]));
  if(reference){if(count!==1)throw new Error('额外风格参考仅属于Photoshop专用单项计划');expected.add(`reference>${branches[0].outputRef}`);}
  const edges: CanvasBranchPlan["edges"] = raw.edges.map(value => {
    const e = record(value); keys(e, ["from", "to", "port"]);
    const from = str(e.from, "连线起点", 40), to = str(e.to, "连线终点", 40), key = `${from}>${to}`;
    if (!expected.delete(key)) throw new Error("连线重复、缺失引用、成环或超出本次分支范围");
    // 与统一端口规则一致：实际数据类型由源节点决定，不信任模型填写的 port。
    return { from, to, port: from === "source" || from === "reference" ? "image" : "text" };
  });
  return { summary: str(raw.summary, "方案摘要", 300), nodes, edges, branches };
}
