/** ComfyUI 模型名保持原始值；仅拆分显示层级，不重写提交给节点的路径。 */
export type ModelFileItem = { name: string; value?: string; children: ModelFileItem[] };

const partsOf = (value: string) => value.split(/[\\/]+/).filter(Boolean);
const order = (a: ModelFileItem, b: ModelFileItem) =>
  Number(!!b.children.length) - Number(!!a.children.length) || a.name.localeCompare(b.name, 'zh-CN', { numeric: true });

export function buildModelFileTree(values: readonly string[]): ModelFileItem[] {
  const root: ModelFileItem[] = [];
  for (const value of values) {
    const parts = partsOf(value);
    if (!parts.length) continue;
    let children = root;
    for (let i = 0; i < parts.length; i++) {
      const name = parts[i];
      const leaf = i === parts.length - 1;
      let item = children.find(entry => entry.name === name && (!!entry.value === leaf));
      if (!item) {
        item = { name, ...(leaf ? { value } : {}), children: [] };
        children.push(item);
      }
      children = item.children;
    }
  }
  const sort = (items: ModelFileItem[]) => {
    items.sort(order);
    for (const item of items) sort(item.children);
  };
  sort(root);
  return root;
}

export function searchModelFiles(values: readonly string[], keyword: string): { value: string; name: string; folder: string }[] {
  const terms = keyword.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
  if (!terms.length) return [];
  return values.filter(value => terms.every(term => value.toLocaleLowerCase().includes(term)))
    .map(value => {
      const parts = partsOf(value);
      return { value, name: parts[parts.length - 1] ?? value, folder: parts.slice(0, -1).join(' / ') };
    });
}

/** 仅把有实际模型文件扩展名的 ComfyUI combo 当成文件浏览器。 */
export function isModelFileOptions(options: readonly unknown[]): options is string[] {
  return options.some(option => typeof option === 'string' && /\.(?:safetensors|ckpt|pt|pth|bin|gguf|sft|onnx)$/i.test(option));
}
