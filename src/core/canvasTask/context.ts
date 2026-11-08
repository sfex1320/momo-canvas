import type { AppNode, CanvasPlanSnapshot } from "../types";
import { useBoard, outPortType } from "../stores/boardStore";
import { resolveModelCard } from "../stores/settingsStore";
import { modelKey } from "../modelKeys";
import { useAgent } from "../stores/agentStore";
import { nodeMainImage } from "../nodeImages";
import { chatCaps, imageFamily } from "../modelMeta";
import { semanticSignature } from "./plan";

/** 只读选区与必要上游，避免把大画布和媒体编码塞进模型上下文。 */
export function readCanvasContext(boardId: string, selectedIds: string[]) {
  const board = useBoard.getState();
  if (board.activeId !== boardId || !board.boards[boardId]) throw new Error("画布已切换或不存在，请返回原画布重新规划");
  const ids = new Set<string>();
  const visit = (id: string) => {
    if (ids.has(id)) return;
    if (ids.size >= 60) throw new Error("所选子图超过 60 个节点，请缩小选区");
    const n = board.nodes.find(n => n.id === id);
    if (!n) throw new Error(`选区引用 ${id} 已不存在`);
    ids.add(id);
    for (const e of board.edges) if (e.target === id) visit(e.source);
    // 普通成员的父组只是布局归属，不把同组无关节点纳入语义前置条件。
    if (n.type === "group") for (const kid of board.nodes.filter(n => n.parentId === id)) visit(kid.id);
  };
  selectedIds.forEach(visit);
  const nodes = board.nodes.filter(n => ids.has(n.id));
  const signatures = Object.fromEntries(nodes.map(n => [n.id, semanticSignature(n, board.edges)]));
  const prefs = useAgent.getState();
  const models = (["chat", "image", "video"] as const).map(role => {
    try {
      const card = resolveModelCard(role, role === "chat" ? prefs.modelId : role === "image" ? prefs.imageModelId : prefs.videoModelId);
      return { role, key: modelKey(card.id, card.model), name: `${card.name} · ${card.model}`, protocol: card.protocol,
        vision: role === "chat" ? chatCaps(card).vision : undefined, family: role === "image" ? imageFamily(card) : undefined,
        verification: "已配置，未在本任务实跑验证" };
    } catch { return { role, unavailable: true }; }
  });
  const snapshot: CanvasPlanSnapshot = { boardId, signatures };
  let textBytes = 0;
  const selected = new Set(selectedIds);
  const fullText = (node: AppNode) => {
    const seen = new Set<string>();
    for (let current: AppNode | undefined = node; current && !seen.has(current.id); current = current.parentId ? nodes.find(n => n.id === current!.parentId) : undefined) {
      if (selected.has(current.id)) return true;
      seen.add(current.id);
    }
    return false;
  };
  const projectText = (value: unknown, complete: boolean) => {
    if (typeof value !== "string") return undefined;
    if (complete && value.length > 12000) throw new Error("所选节点正文超过12000字，请分段处理；未静默截断原稿");
    const text = complete ? value : value.slice(0, 1000);
    textBytes += new TextEncoder().encode(text).byteLength;
    if (textBytes > 64 * 1024) throw new Error("所选文本上下文超过64 KiB，请缩小选区或分批处理；未截断完整正文");
    return { text, length: value.length, truncated: text.length !== value.length };
  };
  return { snapshot, boardName: board.boards[boardId].meta.name, selectedIds,
    nodes: nodes.map(n => {
      const d = n.data as Record<string, unknown>, outputType = outPortType(n.type, n.data);
      const image = outputType === "image" ? nodeMainImage(n) : undefined;
      const text = projectText(d.text, fullText(n)), prompt = projectText(d.prompt, fullText(n));
      return { id: n.id, kind: n.type, parentId: n.parentId, selected: selectedIds.includes(n.id), status: d.status,
        name: typeof d.name === "string" ? d.name : n.type, outputType,
        editableFields: n.type === "prompt" ? ["text"] : n.type === "imageGen" ? ["prompt", "modelId", "count", "aspect", "resolution"] : [],
        text: text?.text, ...(text ? { textLength: text.length, textTruncated: text.truncated } : {}),
        prompt: prompt?.text, ...(prompt ? { promptLength: prompt.length, promptTruncated: prompt.truncated } : {}),
        ...(n.type === "videoGen" ? { videoOptions: { ...(typeof d.audio === "boolean" ? { audio: d.audio } : {}), ...(typeof d.useTail === "boolean" ? { useTail: d.useTail } : {}), ...(d.refMode === "frame" ? { refMode: "frame" as const } : {}) } } : {}),
        output: image ? { resultId: `${n.id}:${signatures[n.id]}`, selectedIndex: d.picked ?? 0, media: "image", availability: "待读取核验" } : null };
    }), edges: board.edges.filter(e => ids.has(e.source) && ids.has(e.target)).map(e => ({ from: e.source, to: e.target })), models };
}

/** 用绝对位置检查空闲区域，组内参考不把局部坐标误当整张画布坐标。 */
export function planPlacement(nodes: AppNode[], sourceId: string) {
  const absolute = (n: AppNode, seen = new Set<string>()): { x: number; y: number } => {
    if (!n.parentId || seen.has(n.id)) return n.position;
    seen.add(n.id);
    const parent = nodes.find(p => p.id === n.parentId);
    const pos = parent ? absolute(parent, seen) : { x: 0, y: 0 };
    return { x: pos.x + n.position.x, y: pos.y + n.position.y };
  };
  const boxes = nodes.map(n => ({ id: n.id, ...absolute(n), w: n.measured?.width ?? n.width ?? 340, h: n.measured?.height ?? n.height ?? 300 }));
  const source = boxes.find(n => n.id === sourceId)!;
  const at = { x: source.x + source.w + 100, y: source.y };
  // 六节点占两列三行，优先贴近参考，冲突时往下找空位，不移动原节点。
  for (let i = 0; i <= boxes.length; i++) {
    const hit = boxes.find(b => at.x < b.x + b.w + 60 && at.x + 780 > b.x && at.y < b.y + b.h + 60 && at.y + 960 > b.y);
    if (!hit) return at;
    at.y = hit.y + hit.h + 100;
  }
  return { x: Math.max(...boxes.map(b => b.x + b.w)) + 100, y: source.y };
}
