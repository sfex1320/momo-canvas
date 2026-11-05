/** 本地/共享目录只读索引；ComfyUI 实际运行只认其已登记路径和 object_info 返回的文件名。 */
import { useEffect, useMemo, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { loadJSONChecked, saveJSON } from '../../core/persist';
import { buildSafeModelRegistrations } from '../../core/comfyModelFolders';
import { useComfyRuntime } from '../../core/comfyRuntime';
import { toast } from '../../core/stores/uiStore';
import { errMsg, isTauri } from '../../core/utils';
import { ModelFileSelect } from '../../ui/ModelFileSelect';
import { SecHelp } from "./shared";
import { IcRefresh, IcTrash } from '../../ui/icons';

type ModelFile = { path: string; relativePath: string; folder: string; category: string; baseModel?: string; sizeBytes: number };
type Folder = { path: string; files: ModelFile[] };
type Saved = { schemaVersion: 1; folders: Folder[]; comfyRoot?: string };
const CATEGORY: Record<string, string> = {
  loras: 'LoRA', checkpoints: 'Checkpoint', diffusion_models: '扩散模型', text_encoders: '文本编码器', vae: 'VAE',
  controlnet: 'ControlNet', upscale_models: '放大模型', clip_vision: '视觉编码器', embeddings: '嵌入模型',
  model_patches: '模型补丁', audio_encoders: '音频编码器', unknown: '未能确定',
};
const empty: Saved = { schemaVersion: 1, folders: [] };

export function ComfyModelLibrary() {
  const directRoot = useComfyRuntime(state => state.directRoot);
  const [data, setData] = useState<Saved | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const [selected, setSelected] = useState('');
  const [rootOverride, setRootOverride] = useState('');
  useEffect(() => {
    let active = true;
    void loadJSONChecked<Saved>('comfy-model-folders.json', 'v1').then(result => {
      if (!active) return;
      if (!result.ok) { setError(`读取外挂模型目录记录失败：${result.reason}`); return; }
      setData(result.value ?? empty);
    });
    return () => { active = false; };
  }, []);
  const catalog = useMemo(() => (data?.folders ?? []).flatMap((folder, index) => folder.files.map(file => ({
    key: `${index + 1}/${file.relativePath.replace(/\\/g, '/')}`, file,
  }))), [data]);
  const selectedFile = catalog.find(item => item.key === selected)?.file;
  const counts = useMemo(() => {
    const by = new Map<string, number>();
    for (const item of catalog) by.set(item.file.category, (by.get(item.file.category) ?? 0) + 1);
    return [...by].sort(([a], [b]) => a.localeCompare(b));
  }, [catalog]);
  const selectedRoot = rootOverride || directRoot || data?.comfyRoot;
  const { safe, skipped } = useMemo(() => buildSafeModelRegistrations(data?.folders ?? [], selectedRoot), [data, selectedRoot]);
  const persist = async (next: Saved) => {
    await saveJSON('comfy-model-folders.json', 'v1', next, { throwOnError: true });
    setData(next);
  };
  const scan = async (path: string) => {
    if (!data) return;
    setBusy(path); setError('');
    try {
      const files = await invoke<ModelFile[]>('comfy_model_scan', { directory: path });
      const next = { ...data, folders: [...data.folders.filter(folder => folder.path.toLocaleLowerCase() !== path.toLocaleLowerCase()), { path, files }] };
      await persist(next);
      toast(`已扫描 ${files.length} 个模型文件；未移动或复制原文件`, 'ok');
    } catch (e) { setError(errMsg(e)); }
    finally { setBusy(''); }
  };
  const add = async () => {
    if (!isTauri) return;
    const { open } = await import('@tauri-apps/plugin-dialog');
    const path = await open({ directory: true, title: '选择本地或网络共享模型目录（只读扫描）' });
    if (typeof path === 'string') await scan(path);
  };
  const remove = async (path: string) => {
    if (!data) return;
    try { await persist({ ...data, folders: data.folders.filter(folder => folder.path !== path) }); setSelected(''); }
    catch (e) { setError(errMsg(e)); }
  };
  const register = async () => {
    if (!data) return;
    setBusy('register'); setError('');
    try {
      let root = selectedRoot;
      if (!root) {
        const { open } = await import('@tauri-apps/plugin-dialog');
        const picked = await open({ directory: true, title: '选择 ComfyUI 程序根目录（含 main.py）' });
        if (typeof picked !== 'string') return;
        root = picked;
      }
      const config = await invoke<string>('comfy_model_register', { comfyRoot: root, folders: safe });
      await persist({ ...data, comfyRoot: root });
      toast(`已登记 ${safe.length} 个分类目录到 ${config}；重启 ComfyUI 后模型才会出现在节点下拉中`, 'ok');
    } catch (e) { setError(errMsg(e)); }
    finally { setBusy(''); }
  };
  const chooseRoot = async () => {
    const { open } = await import('@tauri-apps/plugin-dialog');
    const picked = await open({ directory: true, title: '选择 ComfyUI 程序根目录（含 main.py）' });
    if (typeof picked === 'string') setRootOverride(picked);
  };
  return <div className="set-card comfy-model-library">
    <div className="set-card-h"><span className="set-card-title">外挂模型文件夹</span><span className="sec-h-tail"><SecHelp>仅读取文件头与文件名来区分 LoRA、扩散模型等，不复制权重；模型架构和 LoRA 适配仍需按来源确认。<br /><br />“同步到 ComfyUI”只更新 extra_model_paths.yaml 中由 MOMO 管理的那一段，并备份原配置；ComfyUI 重启后才会载入新目录。MOMO 参数下拉只提交 ComfyUI 实际列出的名称。</SecHelp></span></div>
    <p className="set-card-d">把本机或网络共享的模型目录登记给 ComfyUI 使用。{!isTauri ? "目录扫描需要桌面版。" : ""}</p>
    <div className="comfy-model-actions">
      <button className="btn sm" disabled={!data || !!busy || !isTauri} onClick={() => void add()}>添加文件夹…</button>
      <button className="btn sm" disabled={!data || !!busy || !isTauri} onClick={() => void chooseRoot()}>选择 ComfyUI 根目录…</button>
      <button className="btn sm" disabled={!data || !!busy || !isTauri} onClick={() => void register()}>{busy === 'register' ? '正在登记…' : '同步到 ComfyUI'}</button>
      <span className="set-hint">{safe.length} 个可登记目录{skipped ? ` · ${skipped} 个文件在混合/未识别目录中` : ''}</span>
    </div>
    {selectedRoot ? <div className="set-hint" title={selectedRoot}>目标 ComfyUI：{selectedRoot}</div> : null}
    {error ? <p className="set-hint danger" role="alert">{error}</p> : null}
    {data?.folders.map(folder => <div className="comfy-model-source" key={folder.path}>
      <span title={folder.path}>{folder.path} · {folder.files.length} 个文件</span>
      <button className="icon-btn" aria-label="重新扫描模型文件夹" title="重新扫描" disabled={!!busy} onClick={() => void scan(folder.path)}><IcRefresh size={14} /></button>
      <button className="icon-btn" aria-label="移除模型文件夹记录" title="移除记录；再次同步才会从 ComfyUI 路径配置移除" disabled={!!busy} onClick={() => void remove(folder.path)}><IcTrash size={14} /></button>
    </div>)}
    {counts.length ? <div className="set-hint">{counts.map(([category, count]) => `${CATEGORY[category] ?? category} ${count}`).join(' · ')}</div> : null}
    {catalog.length ? <div className="comfy-model-browser"><ModelFileSelect label="浏览已识别的模型" value={selected} options={catalog.map(item => item.key)} onChange={setSelected} />
      {selectedFile ? <div className="set-hint">{CATEGORY[selectedFile.category] ?? selectedFile.category} · {selectedFile.baseModel ? `元数据架构：${selectedFile.baseModel} · ` : ''}{selectedFile.path}</div> : null}</div> : null}
  </div>;
}
