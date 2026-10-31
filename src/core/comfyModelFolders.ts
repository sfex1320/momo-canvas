/** 外挂目录按同类模型的最大子树登记，保留 ComfyUI 下拉中的相对文件夹层级。 */
type ModelEntry = { relativePath: string; category: string };
type ModelSource = { path: string; files: ModelEntry[] };
type Registration = { path: string; category: string };

const CATEGORY_ALIASES: Record<string, string[]> = {
  diffusion_models: ['diffusion_models', 'unet'],
  text_encoders: ['text_encoders', 'clip'],
  controlnet: ['controlnet', 't2i_adapter'],
};

function isComfyDefault(path: string, category: string, comfyRoot?: string): boolean {
  if (!comfyRoot) return false;
  const root = comfyRoot.replace(/\\/g, '/').replace(/\/$/, '').toLocaleLowerCase();
  const directory = path.replace(/\\/g, '/').replace(/\/$/, '').toLocaleLowerCase();
  return (CATEGORY_ALIASES[category] ?? [category]).some(name =>
    directory === `${root}/models/${name}` || directory.startsWith(`${root}/models/${name}/`));
}

function childPath(parent: string, child: string): string {
  const separator = parent.includes('\\') ? '\\' : '/';
  return `${parent.replace(/[\\/]+$/, '')}${separator}${child}`;
}

/** 混合目录只选可安全归类的子目录；同目录直放多类权重则跳过。 */
export function buildSafeModelRegistrations(folders: ModelSource[], comfyRoot?: string): { safe: Registration[]; skipped: number } {
  const safe: Registration[] = [];
  const seen = new Set<string>();
  let skipped = 0;

  const visit = (path: string, files: { parts: string[]; category: string }[]) => {
    if (!files.length) return;
    const types = new Set(files.map(file => file.category));
    if (types.size === 1) {
      const category = files[0].category;
      if (category === 'unknown') { skipped += files.length; return; }
      if (!isComfyDefault(path, category, comfyRoot)) {
        const key = `${path.toLocaleLowerCase()}|${category}`;
        if (!seen.has(key)) { seen.add(key); safe.push({ path, category }); }
      }
      return;
    }

    const children = new Map<string, { parts: string[]; category: string }[]>();
    for (const file of files) {
      if (file.parts.length < 2) { skipped++; continue; }
      const [name, ...parts] = file.parts;
      const group = children.get(name) ?? [];
      group.push({ parts, category: file.category });
      children.set(name, group);
    }
    for (const [name, group] of children) visit(childPath(path, name), group);
  };

  for (const folder of folders) {
    const files = folder.files.map(file => ({
      parts: file.relativePath.split(/[\\/]/).filter(Boolean),
      category: file.category,
    })).filter(file => {
      if (!file.parts.length) return false;
      const physicalDirectory = file.parts.slice(0, -1).reduce(childPath, folder.path);
      return !isComfyDefault(physicalDirectory, file.category, comfyRoot);
    });
    visit(folder.path, files);
  }
  return { safe, skipped };
}
