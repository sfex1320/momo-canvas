import { useState } from 'react';
import { useBoard } from '../../core/stores/boardStore';
import { groupImageMembers, exportGroupImagePackage } from '../../core/stickerWorkflow';
import { isAbortError } from '../../core/runControl';
import { toast } from '../../core/stores/uiStore';
import { errMsg } from '../../core/utils';
import { IcDownload, IcLoading } from '../../ui/icons';

export function GroupImageExportButton({ id }: { id: string }) {
  const available = useBoard(state => groupImageMembers(state.nodes, state.edges, id).length > 0);
  const [busy, setBusy] = useState(false);
  if (!available) return null;
  const save = async () => {
    if (busy) return; setBusy(true);
    try { const path = await exportGroupImagePackage(id); if (path) toast('图片包已导出，每张图片均为独立 PNG', 'ok'); }
    catch (failure) { if (!isAbortError(failure)) toast(errMsg(failure), 'err'); }
    finally { setBusy(false); }
  };
  return <button className="gn-action nt-btn nodrag" aria-label="导出图片包" title="按组内顺序打包独立 PNG；不会合并图片" disabled={busy} onClick={() => void save()}>{busy ? <IcLoading size={14}/> : <IcDownload size={14}/>}<span>{busy ? '正在导出…' : '导出图片包'}</span></button>;
}
