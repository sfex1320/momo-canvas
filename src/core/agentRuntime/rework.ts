import type { AgentTaskKind, ComfyTemplate, ComfyTextSource } from "../types";
import { cleanAgentMediaText } from "./mediaText";
import { analyzeCaps, effectiveParams, extractAndPruneVariant, resolveComfyVariantId } from "../services/comfy";
import { analyzeTextInputs, isEditableTextParam, type UpstreamTextPart } from "../comfyInputMap";

export type AgentComfyTextContext = { texts?: string[]; parts?: UpstreamTextPart[] };
export type AgentReworkFixScope = "local" | "recompose";
export type AgentImageEditRework = { outputFingerprint?: string; currentOutputFingerprint: string; onFallback?: (reason: string) => void };

/** 只识别字段完整且有序的官方三段或六段稿，残稿不能冒充整稿。 */
export function isCompleteAgentH3Prompt(value: string): boolean {
  const text = value.trim();
  if (text.includes("本轮局部修改（优先于原要求中的冲突部分）")) return false;
  const six = [...text.matchAll(/^(subject_definitions|summary|retention_analysis|detailed_description|overall_soundscape|non_diegetic_music):[ \t]*/gm)];
  const names6 = ['subject_definitions', 'summary', 'retention_analysis', 'detailed_description', 'overall_soundscape', 'non_diegetic_music'];
  if (/^subject_definitions:/.test(text)) return six.length === 6 && six.every((m, i) => m[1] === names6[i] && !!text.slice(m.index! + m[0].length, six[i + 1]?.index ?? text.length).trim());
  const fields = [...text.matchAll(/^(integrated_multimodal_description|overall_soundscape|non_diegetic_music):[ \t]*/gm)];
  const names = ["integrated_multimodal_description", "overall_soundscape", "non_diegetic_music"];
  if (fields.length !== 3 || fields.some((m, i) => m[1] !== names[i])) return false;
  if (fields.some((m, i) => !text.slice(m.index! + m[0].length, fields[i + 1]?.index ?? text.length).trim())) return false;
  const header = text.slice(0, fields[0].index).trim();
  return !header || header === "For the target video, at 0.00 seconds into the target video, <Picture 1> (from [Shot 1]) is fully referenced."
    || /^How the reference pictures align with the target video — Picture 1 \(from Shot 1\) aligns with the 0\.00-second mark of the target video; Picture 2 \(from Shot \d+\) aligns with the \d+\.\d{2}-second mark of the target video\.$/.test(header)
    || /^How the reference pictures align with the target video — <Picture 1> \(from \[Shot \d+\]\) aligns with the \d+\.\d{2}-second mark of the target video\.$/.test(header);
}
/** 与原执行器同源解析分支、正向入口和上游文本映射，快照和修改共用。 */
export function agentComfyPromptState(data: Record<string, unknown>, template: ComfyTemplate, upstream: AgentComfyTextContext = {}) {
  const variantId = resolveComfyVariantId(template, data.variantId as string | undefined);
  const params = effectiveParams(template, variantId), wf = extractAndPruneVariant(template, variantId).wf;
  const positive = new Set(analyzeCaps(wf).textEntries.filter(p => !p.negative).map(p => `${p.nodeId}.${p.input}`));
  const candidates = params.filter(p => isEditableTextParam(p) && positive.has(p.key));
  if (candidates.length !== 1) throw Error("此模板没有唯一的正向提示词参数，请在原节点明确修改后返工");
  const p = candidates[0], branches = data.paramsByVariant as Record<string, Record<string, string | number | boolean>> | undefined;
  const values = (variantId && branches?.[variantId] || data.params || {}) as Record<string, string | number | boolean>;
  const map = data.textInputMap as Record<string, ComfyTextSource> | undefined;
  const analysis = analyzeTextInputs(params, positive, values, upstream.parts ?? [], map, { hasUpstreamText: !!upstream.texts?.length });
  if (analysis.errors.length) throw Error(analysis.errors.join("；"));
  const prompt = analysis.values[p.key] ?? (analysis.autoKey === p.key ? upstream.texts!.join("\n") : values[p.key] ?? p.value);
  return { variantId, key: p.key, values, branches, prompt: String(prompt ?? ""), mappedValues: analysis.values, map };
}

/** 移除旧的修改尾巴，只保留原稿；历史请求和旧版本仍由任务记录保存。 */
function originalReworkText(value: unknown): string {
  const text = String(value ?? ''), legacy = text.indexOf('\n本轮局部修改（优先于原要求中的冲突部分）：');
  const source = legacy < 0 ? text : text.slice(0, legacy), index = source.indexOf('\n修改：');
  if (index < 0) return source;
  // H3的修改位于描述段内；替换时保留后面的声音字段。
  const tail = /\n(?:overall_soundscape|non_diegetic_music):/.exec(source.slice(index + 1));
  return source.slice(0, index) + (tail && /^(?:subject_definitions|integrated_multimodal_description):/m.test(source) ? source.slice(index + 1 + tail.index) : '');
}
/** 最新修改仅保留一条；H3修改放在描述段内，不能追加到官方字段之后。 */
function withLatestRework(value: unknown, instruction: string): string {
  const base = originalReworkText(value), edit = '修改：' + instruction.trim();
  if (isCompleteAgentH3Prompt(base)) {
    const at = base.search(/^overall_soundscape:/m);
    if (at >= 0) return base.slice(0, at).trimEnd() + '\n' + edit + '\n' + base.slice(at);
  }
  return [base, edit].filter(Boolean).join('\n');
}
/** 完整稿与最新修改分开，编辑仅发送修改原文；不改模型、种子或其他分支。 */
export function agentReworkPatch(kind: AgentTaskKind, data: Record<string, unknown>, instruction: string, template?: ComfyTemplate, upstream?: AgentComfyTextContext, imageEdit?: AgentImageEditRework): Record<string, unknown> {
  if (!instruction.trim()) return {};
  const append = (base: unknown) => withLatestRework(base, instruction);
  const generationPrompt = typeof data.generationPrompt === "string" ? data.generationPrompt : originalReworkText(data.prompt);
  if (kind === "imageGen" && imageEdit) {
    const results = data.results, picked = data.picked ?? 0;
    const image = Array.isArray(results) && typeof picked === "number" && Number.isInteger(picked) && picked >= 0 ? results[picked] : undefined;
    // 必须是原账本认领的当前选图；不猜历史候选、不引用另一张上游图。
    const reason = !imageEdit.outputFingerprint || imageEdit.outputFingerprint !== imageEdit.currentOutputFingerprint ? "当前图片输出指纹与任务记录不一致，回退原重画"
      : typeof image !== "string" || !image.trim() ? "当前节点没有有效的已采用图片/选图，回退原重画" : undefined;
    if (reason) imageEdit.onFallback?.(reason);
    else return { imageOperation: "edit", referenceImages: [image], prompt: instruction.trim(), promptModification: undefined, generationPrompt };
  }
  if (kind === "imageGen" || kind === "videoGen") return { prompt: generationPrompt, promptModification: instruction.trim(), ...(data.generationPrompt === undefined ? {} : { generationPrompt: undefined }) };
  if (kind !== "comfy") {
    const key = kind === "llmText" ? "custom" : kind === "prompt" || kind === "note" ? "text" : "prompt";
    return { [key]: append(data[key]) };
  }
  if (!template) throw Error("原ComfyUI模板不存在，请先在原节点核对");
  const fullH3 = isCompleteAgentH3Prompt(instruction);
  if (fullH3 && instruction.trim().length > 2400) throw Error("完整 H3 执行稿超过2400字，请缩短后重新提交，不能截断");
  const state = agentComfyPromptState(data, template, upstream);
  const target = fullH3 ? extractAndPruneVariant(template, state.variantId).wf[state.key.split(".")[0]] : undefined;
  const replaceH3 = fullH3 && /^MiniMaxH3/.test(target?.class_type ?? "");
  const next = { ...state.values, [state.key]: replaceH3 ? instruction.trim() : append(cleanAgentMediaText(state.prompt).body) };
  // 显式映射会覆盖手填值；仅把本次修改的正向入口固定为人工稿，其余映射保留。
  return { params: next, ...(state.variantId ? { paramsByVariant: { ...state.branches, [state.variantId]: next } } : {}),
    textInputMap: { ...state.map, [state.key]: { from: "none" } } };
}
