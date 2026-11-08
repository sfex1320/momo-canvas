/** 「服务商 + 模型」复合键（节点选择 / 角色默认 都用它） */
export function modelKey(providerId: string, model: string) {
  return `${providerId}::${model}`;
}

export function splitModelKey(key?: string): { pid?: string; model?: string } {
  if (!key) return {};
  const i = key.indexOf("::");
  if (i < 0) return { pid: key }; // 旧数据：只有服务商 id
  return { pid: key.slice(0, i), model: key.slice(i + 2) };
}

