import { useState } from 'react';
import { useBoard } from '../../core/stores/boardStore';
import { toast } from '../../core/stores/uiStore';
import { isStickerPreset } from '../../core/stickerPresets';
import { createStickerGroup } from '../../core/stickerWorkflow';
import { isAbortError } from '../../core/runControl';
import { errMsg } from '../../core/utils';
import { IcLoading, IcScissors } from '../../ui/icons';

/** 保持宫格编辑模式不变，表情处理单独挂接，方便与其他图片编辑合并。 */
export function StickerSplitButton({ id }: { id: string }) {
  const preset = useBoard(state => state.nodes.find(node => node.id === id)?.data.gridPresetId as string | undefined);
  const [busy, setBusy] = useState(false);
  if (!isStickerPreset(preset)) return null;
  const split = async () => {
    if (busy) return; setBusy(true);
    try { const gid = await createStickerGroup(id); if (gid) toast('已拆出透明底表情，整组可从工具条导出图片包', 'ok'); }
    catch (failure) { if (!isAbortError(failure)) toast(errMsg(failure), 'err'); }
    finally { setBusy(false); }
  };
  return <button className="nt-btn" aria-label="拆出表情" title="按表情对象拆成透明 PNG；空格或严重越格时会按等分切开并说明原因。使用模板格数，调整切割线不影响本操作" disabled={busy} onClick={() => void split()}>{busy ? <IcLoading size={14}/> : <IcScissors size={14}/>} {busy ? '正在拆出…' : '拆出表情'}</button>;
}
