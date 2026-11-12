import { IcLayers, IcDownload } from '../../../ui/icons';
import { useUi, toast } from '../../../core/stores/uiStore';
import { fetchBytes } from '../../../core/services/assetFiles';
import { errMsg, isTauri } from '../../../core/utils';

/** 复用原任务问题卡；节点只显示实际进展、确认位置及已导出的文件。 */
export function AgentMultiNotice({ id, data }: { id: string; data: Record<string, unknown> }) {
  const kind = String(data.agentCapability ?? '');
  if (!kind) return null;
  const pending = !!(data.multiStepState as { pending?: unknown } | undefined)?.pending;
  const files = (Array.isArray(data.multiStepFiles) ? data.multiStepFiles : []) as Array<{ path: string; name: string; format: string }>;
  const save = async (file: typeof files[number]) => {
    try {
      const { bytes } = await fetchBytes(file.path);
      if (isTauri) { const { save } = await import('@tauri-apps/plugin-dialog'); const path = await save({ defaultPath: file.name, filters: [{ name: file.format === 'psd' ? '分层 PSD' : 'PNG 素材包', extensions: [file.format] }] }); if (path) { await (await import('@tauri-apps/plugin-fs')).writeFile(path, bytes); toast('文件已保存', 'ok'); } }
      else { const href = URL.createObjectURL(new Blob([new Uint8Array(bytes).buffer])); const link = document.createElement('a'); link.href = href; link.download = file.name; link.click(); setTimeout(() => URL.revokeObjectURL(href), 1000); }
    } catch (error) { toast(errMsg(error), 'err'); }
  };
  return <div className="gp-hint nodrag" aria-label="创作助手处理说明" role="status">
    {data.agentSummary ? <p>{String(data.agentSummary)}</p> : null}
    {kind === 'parts' ? <>
      <button className="btn sm" onClick={() => useUi.setState({ layerEditorNodeId: id, layerEditorMode: 'quick', quickElementStep: pending ? 2 : 3, agentOpen: false })}><IcLayers size={14}/>打开拆件面板</button>
      <p>{pending ? '确认或调整框选后，回到创作助手选择「已确认」或「跳过重绘只要框选」。' : '原图保留；逐件结果可在拆件面板查看。'}</p>
    </> : pending && kind === 'charCard' ? <p>在下方角色卡参数栏勾选素材，再回到创作助手选择「已确认素材」。</p> : null}
    {kind !== 'parts' && data.status !== 'done' ? <p>继续生成和费用授权请使用原创作助手任务卡。</p> : null}
    {files.map(file => <button key={file.path} className="btn sm" onClick={() => void save(file)}><IcDownload size={14}/>{file.format === 'psd' ? '保存分层 PSD' : '保存 PNG 素材包'}</button>)}
  </div>;
}
