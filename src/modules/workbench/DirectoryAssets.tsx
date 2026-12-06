import { useEffect, useRef, useState } from "react";
import { flushAssets, useAssets } from "../../core/stores/assetStore";
import { useBoard } from "../../core/stores/boardStore";
import { toast, pushError } from "../../core/stores/uiStore";
import { errMsg, uid } from "../../core/utils";
import { changeDirectory, directoryAccessKey, directoryPicker, fingerprintDirectorySource, loadDirectories, MAX_DIRECTORY_SOURCE_BYTES, scanDirectory, type DirectoryBinding, type DirectoryEntry } from "../../platform/directorySources";
import { IcFolderPlus } from "../../ui/icons";
import type { AssetItem } from "../../core/types";

export function DirectoryAssets({ active }: { active: boolean }) {
  const picker = useRef<HTMLInputElement>(null);
  const originalPicker = useRef<HTMLInputElement>(null);
  const selectedOriginal = useRef<string>(null);
  const boardId = useBoard(s => s.activeId);
  const items = useAssets(s => s.items);
  const [entries, setEntries] = useState<DirectoryEntry[]>([]);
  const [bindings, setBindings] = useState<DirectoryBinding[]>([]);
  const [bindingId, setBindingId] = useState<string>();
  const handle = bindings.find(item => item.id === bindingId)?.handle;
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState("");
  const copied = useRef(new Set<string>());
  const nativePicker = directoryPicker();
  const directory = handle?.name ?? entries[0]?.relativePath.split("/")[0];
  const matches = entries.filter(entry => entry.relativePath.toLowerCase().includes(query.trim().toLowerCase()));
  const linked = items.filter(item => item.boardId === boardId && !item.deletedAt && item.directorySource);
  const entryByPath = new Map(entries.map(entry => [entry.relativePath, entry]));

  useEffect(() => {
    if (!active || !nativePicker) return;
    let current = true;
    const key = directoryAccessKey(boardId);
    void (async () => {
      try {
        const saved = await loadDirectories(key);
        if (!current || directoryAccessKey(boardId) !== key) return;
        setBindings(saved);
        const initial = saved[0];
        if (!initial) return;
        setBindingId(initial.id);
        if (await initial.handle.queryPermission({ mode: "read" }) !== "granted") return;
        const found = await scanDirectory(initial.handle);
        if (current && directoryAccessKey(boardId) === key) setEntries(found);
      } catch (error) {
        if (current) setFeedback(`无法读取已记住的目录：${errMsg(error)}`);
      }
    })();
    return () => { current = false; };
  }, [active, boardId, !!nativePicker]);

  async function useDirectory(existing?: DirectoryBinding) {
    setBusy(true);
    setFeedback("");
    const key = directoryAccessKey(boardId);
    try {
      const selected = existing?.handle ?? await nativePicker?.({ mode: "read" });
      if (!selected) return;
      if (existing && await selected.requestPermission({ mode: "read" }) !== "granted") {
        setFeedback(`「${selected.name}」尚未获得读取权限`);
        return;
      }
      const found = await scanDirectory(selected);
      if (directoryAccessKey(boardId) !== key || useBoard.getState().activeId !== boardId) return;
      let binding = existing;
      if (!binding) {
        for (const item of bindings) {
          if (await selected.isSameEntry(item.handle)) { binding = item; break; }
        }
      }
      if (directoryAccessKey(boardId) !== key || useBoard.getState().activeId !== boardId) return;
      binding ??= { id: uid(14), handle: selected };
      const updated = await changeDirectory(key, binding);
      if (directoryAccessKey(boardId) !== key || useBoard.getState().activeId !== boardId) return;
      setBindings(updated);
      setBindingId(binding.id);
      copied.current.clear();
      setEntries(found);
      setQuery("");
      if (!found.length) setFeedback("目录内没有文件");
    } catch (error) {
      if (!(error instanceof DOMException && error.name === "AbortError")) setFeedback(`无法连接目录：${errMsg(error)}`);
    } finally { setBusy(false); }
  }

  async function copy(entry: DirectoryEntry) {
    setBusy(true);
    try {
      const item = await useAssets.getState().importFileGetItem(entry.file, undefined, undefined, entry.relativePath, bindingId);
      if (item) {
        copied.current.add(entry.relativePath);
        toast(`已复制「${item.name}」到资产库`, "ok");
      }
    } finally { setBusy(false); }
  }

  async function verify(id: string, entry: DirectoryEntry, sourceBindingId?: string) {
    setBusy(true);
    setFeedback("");
    const item = useAssets.getState().items.find(candidate => candidate.id === id);
    const source = item?.directorySource;
    const key = directoryAccessKey(boardId);
    try {
      if (!source || item?.boardId !== boardId) throw Error("原素材已移出工程");
      if (entry.file.size > MAX_DIRECTORY_SOURCE_BYTES) throw Error("文件超过 128 MiB");
      const candidate = await fingerprintDirectorySource(entry.relativePath, new Uint8Array(await entry.file.arrayBuffer()));
      if (source.sha256 !== candidate.sha256) {
        setFeedback("文件内容与原件不同。可用素材卡的「新版」保存这次变化。");
        return;
      }
      const latest = useAssets.getState().items.find(candidate => candidate.id === id);
      if (useBoard.getState().activeId !== boardId || directoryAccessKey(boardId) !== key || latest?.directorySource !== source) return;
      if (source.relativePath !== candidate.relativePath || source.bindingId !== sourceBindingId) {
        useAssets.getState().patchItem(id, { directorySource: { ...candidate, ...(sourceBindingId ? { bindingId: sourceBindingId } : {}) } });
        await flushAssets();
      }
      setFeedback("已核对原件，内容与项目副本一致");
    } catch (error) {
      pushError("定位素材原件", errMsg(error));
      setFeedback(errMsg(error));
    } finally { setBusy(false); }
  }

  function selectOriginal(item: AssetItem) {
    selectedOriginal.current = item.id;
    originalPicker.current?.click();
  }

  return <section className="wb-directory" aria-label="素材目录">
    <button className="btn sm" onClick={() => picker.current?.click()} disabled={busy}><IcFolderPlus size={16} />选择素材目录</button>
    {nativePicker && <button className="btn sm" disabled={busy} onClick={() => void useDirectory()}>绑定目录</button>}
    {bindings.map(binding => <div className="wb-dir-file" key={binding.id}>
      <button className="btn sm" disabled={busy} aria-pressed={binding.id === bindingId}
        onClick={() => void useDirectory(binding)} title={binding.handle.name}>{binding.handle.name}</button>
      <button className="btn sm" disabled={busy} aria-label={`断开目录 ${binding.handle.name}`} onClick={() => {
      const key = directoryAccessKey(boardId);
      setBusy(true);
      void changeDirectory(key, binding.id).then(next => {
        if (directoryAccessKey(boardId) !== key || useBoard.getState().activeId !== boardId) return;
        setBindings(next);
        if (binding.id === bindingId) { setBindingId(undefined); setEntries([]); copied.current.clear(); }
      }).catch(error => setFeedback(errMsg(error))).finally(() => setBusy(false));
    }}>断开</button></div>)}
    <input type="file" ref={element => { picker.current = element; if (element) element.webkitdirectory = true; }} aria-label="选择目录文件" hidden
      onChange={event => {
        if (!event.target.files?.length) return;
        setBindingId(undefined);
        setEntries(Array.from(event.target.files, file => ({ relativePath: file.webkitRelativePath, file })));
        copied.current.clear();
        setQuery("");
        setFeedback("");
        event.target.value = "";
      }} />
    <input ref={originalPicker} type="file" aria-label="选择原件" hidden onChange={event => {
      const file = event.target.files?.[0], id = selectedOriginal.current;
      selectedOriginal.current = null;
      event.target.value = "";
      if (file && id) void verify(id, { file, relativePath: file.name });
    }} />
    {feedback && <p role="status" className="wb-empty">{feedback}</p>}
    {directory ? <>
      <p className="wb-dir-name" title={directory}>{directory} · {entries.length} 个文件</p>
      <input className="input sm" aria-label="搜索目录文件" placeholder="搜索文件名" value={query} onChange={event => setQuery(event.target.value)} />
      {matches.slice(0, 100).map(entry => <div key={entry.relativePath} className="wb-dir-file">
        <span title={entry.relativePath}>{entry.file.name}</span>
        <button className="btn sm" disabled={busy || copied.current.has(entry.relativePath)} aria-label={`复制入库 ${entry.file.name}`} onClick={() => void copy(entry)}>{copied.current.has(entry.relativePath) ? "已入库" : "复制入库"}</button>
      </div>)}
      {matches.length > 100 && <p className="wb-empty">显示前 100 项，可搜索定位其余文件。</p>}
      {entries.length === 2000 && <p className="wb-empty">此处列出目录中的前 2,000 项，可选择更具体的文件夹。</p>}
      {!matches.length && <p className="wb-empty">没有匹配的文件。</p>}
    </> : <p className="wb-empty">浏览授权文件夹，按需复制到当前画布资产库。</p>}
    {linked.length > 0 && <section className="wb-origin-list" aria-label="项目副本的原件">
      <h3>项目副本的原件</h3>
      {linked.map(item => {
        const path = item.directorySource!.relativePath;
        const sameBinding = !item.directorySource!.bindingId || item.directorySource!.bindingId === bindingId;
        const entry = sameBinding ? entryByPath.get(path) : undefined;
        const status = entry ? "待核对" : sameBinding && directory && path.startsWith(directory + "/") && entries.length < 2000 ? "此目录缺少原件" : "原件待定位";
        return <div key={item.id}>
          <strong title={path}>{path.slice(path.lastIndexOf("/") + 1)}</strong><small>{status}</small>
          {entry && <button className="btn sm" disabled={busy} onClick={() => void verify(item.id, entry, bindingId)}>核对原件</button>}
          <button className="btn sm" disabled={busy} aria-label={`重新定位 ${item.name}`} onClick={() => selectOriginal(item)}>重新定位</button>
        </div>;
      })}
    </section>}
  </section>;
}
