export type DroppedEntry = { file: File; rel: string };

/** 拖拽条目枚举：优先 webkitGetAsEntry（支持整个文件夹），逐层递归展开相对路径。
 *  注意必须先同步取完 entry/file——拖拽事件结束后 DataTransferItem 会失效。 */
export async function droppedFileEntries(dt: DataTransfer): Promise<DroppedEntry[] | null> {
  if ([...dt.types].some((t) => t.startsWith("momo/"))) return null; // 应用内部拖拽（节点/资产 chip）
  const items = [...(dt.items ?? [])];
  if (!items.some((i) => i.kind === "file") && !dt.files?.length) return null;
  const grabbed = items
    .filter((i) => i.kind === "file")
    .map((i) => ({ entry: i.webkitGetAsEntry?.() ?? null, file: i.getAsFile() }));
  if (!grabbed.length) return Array.from(dt.files, file=>({file,rel:file.webkitRelativePath||file.name}));
  const out: DroppedEntry[] = [];
  const fileOf = (e: FileSystemFileEntry) => new Promise<File | null>((res) => e.file((f) => res(f), () => res(null)));
  const readDir = async (dir: FileSystemDirectoryEntry, base: string): Promise<void> => {
    const reader = dir.createReader();
    for (;;) {
      // readEntries 每批最多返回约 100 条，读到空数组才是目录末尾
      const batch = await new Promise<FileSystemEntry[]>((res) => reader.readEntries((es) => res(es), () => res([])));
      if (!batch.length) break;
      for (const e of batch) {
        if (e.isFile) {
          const f = await fileOf(e as FileSystemFileEntry);
          if (f) out.push({ file: f, rel: base + e.name });
        } else if (e.isDirectory) {
          await readDir(e as FileSystemDirectoryEntry, `${base}${e.name}/`);
        }
      }
    }
  };
  for (const { entry, file } of grabbed) {
    if (entry?.isDirectory) await readDir(entry as FileSystemDirectoryEntry, `${entry.name}/`);
    else if (entry?.isFile) {
      const f = await fileOf(entry as FileSystemFileEntry);
      if (f) out.push({ file: f, rel: entry.name });
    } else if (file) {
      out.push({ file, rel: (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name });
    }
  }
  return out.length ? out : null;
}

