/** 种子按节点声明的整数范围采样；未知节点保守使用无符号 32 位范围。 */
export function randomComfySeed(info: Record<string, any> | null, classType: string, input: string, random = Math.random): number {
  const schema = info?.[classType]?.input;
  const config = (schema?.required?.[input] ?? schema?.optional?.[input])?.[1];
  const min = Number.isFinite(config?.min) ? Math.max(0, Math.ceil(config.min)) : 0;
  const max = Number.isFinite(config?.max) ? Math.min(Number.MAX_SAFE_INTEGER - 1, Math.floor(config.max)) : 4294967295;
  const step = Number.isFinite(config?.step) ? Math.max(1, Math.ceil(config.step)) : 1;
  if (min > max) throw new Error(`${classType} 的 ${input} 参数范围无效`);
  const count = Math.floor((max - min) / step) + 1;
  return min + Math.min(count - 1, Math.floor(random() * count)) * step;
}

/** 将 ComfyUI 校验错误收敛到节点与字段，完整服务响应仍保存在运行日志。 */
export function comfySubmitError(status: number, body: string): string {
  try {
    const data = JSON.parse(body);
    const details: string[] = [];
    for (const [id, node] of Object.entries(data.node_errors ?? {}) as [string, any][]) {
      for (const error of node.errors ?? []) {
        const extra = error.extra_info ?? {};
        const name = extra.input_name ?? error.details ?? "参数";
        const config = extra.input_config?.[1];
        const reason = error.type === "value_bigger_than_max" ? `值 ${extra.received_value} 超过上限 ${config?.max}`
          : error.type === "value_smaller_than_min" ? `值 ${extra.received_value} 低于下限 ${config?.min}`
          : error.type === "required_input_missing" ? "缺少必填输入"
          : error.type === "value_not_in_list" ? "当前选项不可用，请检查模型或下拉选项"
          : error.message ?? "参数校验失败";
        details.push(`#${id} ${node.class_type ?? ""} · ${name}：${reason}`);
      }
    }
    if (details.length) return `ComfyUI 参数校验失败（${status}）\n${details.slice(0, 4).join("\n")}${details.length > 4 ? `\n另有 ${details.length - 4} 项，详见运行日志` : ""}`;
  } catch { /* 非 JSON 响应保留文本摘要 */ }
  return `ComfyUI 任务提交失败 ${status}：${body.slice(0, 500)}`;
}
