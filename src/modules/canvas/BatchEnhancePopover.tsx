/** 画布与资产库共用的小浮层；不改全局设置。 */
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ENH_ENGINE_OPTS, ENH_TARGET_OPTS } from './EditPanels';
import { enhanceTargetLong } from '../../core/enhanceEstimate';
import { imageDims } from '../../core/imageInfo';
import type { EnhanceBatchPlan, EnhanceBatchSettings, EnhanceBatchSource } from '../../core/enhanceBatch';
import { createEnhanceBatch } from '../../core/enhanceBatchRuntime';
import { useBoard } from '../../core/stores/boardStore';
import { pushError } from '../../core/stores/uiStore';
import { errMsg, isTauri } from '../../core/utils';
import { NumberInput } from '../../ui/NumberInput';
import { PopLayer, PopSelect } from '../../ui/PopSelect';
import { IcClose, IcUpscale } from '../../ui/icons';
import { ExternalDepBadge } from '../../ui/ExternalDepBadge';
import { useComfyDepStatus } from '../../ui/useComfyDepStatus';
import './batchEnhance.css';

export type BatchEnhanceRequest = {
  boardId: string; sources: EnhanceBatchSource[]; x: number; y: number; origin?: { x: number; y: number };
  /** 多选工具条只提供本地方式，不在批量编辑中引入付费重绘。 */
  localOnly?: boolean;
};

export function BatchEnhancePopover({ request, onClose, onCreated }: {
  request: BatchEnhanceRequest; onClose: () => void; onCreated?: (plan: EnhanceBatchPlan) => void;
}) {
  const anchor = useRef<HTMLSpanElement>(null), close = useRef(onClose), alive = useRef(true);
  close.current = onClose;
  const [settings, setSettings] = useState<EnhanceBatchSettings>({ engine: 'local', target: '4k' });
  const [runImmediately, setRunImmediately] = useState(true), [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const boardId = useBoard(state => state.activeId);
  const comfyStatus = useComfyDepStatus();
  useEffect(() => { if (boardId !== request.boardId) close.current(); }, [boardId, request.boardId]);
  const target = settings.target, key = typeof target === 'string' ? target : 'mode' in target ? 'print' : 'custom';
  const count = request.sources.length;
  const valid = Number.isFinite(enhanceTargetLong(target)) && enhanceTargetLong(target) >= 64 &&
    (typeof target === 'string' || !('mode' in target) || target.wMm > 0 && target.hMm > 0 && target.dpi > 0);
  const setTarget = (target: EnhanceBatchSettings['target']) => setSettings(current => ({ ...current, target }));
  const create = async () => {
    if (busy) return;
    if (request.localOnly && settings.engine === 'model') return;
    setBusy(true); setError('');
    try {
      const sources = await Promise.all(request.sources.map(async source => ({ ...source, dims: source.dims ?? await imageDims(source.src) ?? undefined })));
      if (!alive.current) return;
      const { plan, done } = createEnhanceBatch({ ...request, sources, settings, runImmediately });
      void done?.catch(error => pushError('批量放大', errMsg(error)));
      onCreated?.(plan);
      onClose();
    } catch (error) { if (alive.current) setError(errMsg(error)); }
    finally { if (alive.current) setBusy(false); }
  };
  return createPortal(<>
    <span ref={anchor} className="batch-enhance-anchor" style={{ left: request.x, top: request.y }} />
    <PopLayer anchorRef={anchor} onClose={onClose} className="gd-param-pop gp-scope batch-enhance-pop">
      <section role="dialog" aria-label="批量放大设置" aria-busy={busy}>
        <header className="batch-enhance-head"><b><IcUpscale size={16} />批量放大</b><span className="gp-hint">{count} 张图片</span><button className="icon-btn" aria-label="关闭批量放大" onClick={onClose}><IcClose size={15} /></button></header>
        <div className="gp-sec-title">方式</div>
        <PopSelect triggerIcon disabled={busy} title="批量放大方式" aria-label="批量放大方式" value={settings.engine} options={request.localOnly ? ENH_ENGINE_OPTS.filter(option => option.value !== 'model') : ENH_ENGINE_OPTS}
          onChange={engine => { setSettings(current => ({ ...current, engine: engine as EnhanceBatchSettings['engine'] })); setRunImmediately(engine !== 'model'); }} />
        <p className="gp-foot">{ENH_ENGINE_OPTS.find(option => option.value === settings.engine)?.desc}{settings.engine === 'vosr' ? <>
          {' '}<ExternalDepBadge kind="comfyui" status={comfyStatus} detail="VOSR 2.0 超分需要本机 ComfyUI（含 Python）与 VOSR 插件" /></> : null}</p>
        <div className="gp-sec-title">目标尺寸<span className="gp-hint">各张保留原图比例</span></div>
        <PopSelect triggerIcon disabled={busy} title="批量目标尺寸" aria-label="批量目标尺寸" value={key} options={ENH_TARGET_OPTS}
          onChange={value => setTarget(value === 'print' ? { mode: 'print', wMm: 1000, hMm: 700, dpi: 300 } : value === 'custom' ? { longEdge: enhanceTargetLong(target) } : value as '4k' | '8k' | '16k')} />
        {typeof target !== 'string' && 'longEdge' in target && <label className="batch-enhance-number">长边（px）<NumberInput disabled={busy} className="input sm" aria-label="批量目标长边" min={64} step={1} value={target.longEdge} onChange={event => setTarget({ longEdge: Number(event.target.value) })} /></label>}
        {typeof target !== 'string' && 'mode' in target && <div className="batch-enhance-print">{(['wMm', 'hMm', 'dpi'] as const).map((field, index) => <label key={field}>{['宽（mm）', '高（mm）', 'DPI'][index]}<NumberInput disabled={busy} className="input sm" aria-label={`批量${['印刷宽', '印刷高', '印刷 DPI'][index]}`} min={1} value={target[field]} onChange={event => setTarget({ ...target, [field]: Number(event.target.value) })} /></label>)}</div>}
        <label className="gp-check batch-enhance-check"><input disabled={busy} type="checkbox" checked={runImmediately} onChange={event => setRunImmediately(event.target.checked)} />创建后立即运行</label>
        {settings.engine === 'model' ? <p className="gp-foot">共 {count} 张，每张按次计费。默认只创建；勾选运行后逐张检查预算，失败不自动重试。</p>
          : <p className="gp-foot">{settings.engine === 'vector' ? '最多同时处理 2 张。' : '逐张处理，同时最多 1 张。'}可在运行中节点列表取消整批。{!isTauri ? '当前方式仅桌面版可用，浏览器中会保留节点并说明原因。' : ''}</p>}
        {error && <p className="gp-foot" role="alert">{error}</p>}
        {busy && <p className="gp-foot" role="status">正在读取图片尺寸，按宽图和长图预留位置…</p>}
        <footer className="batch-enhance-actions"><button className="btn sm" onClick={onClose}>取消</button><button className="btn sm primary" disabled={!valid || busy} onClick={() => void create()}>{busy ? '正在准备…' : runImmediately ? `创建并运行 ${count} 张` : `创建 ${count} 个放大节点`}</button></footer>
      </section>
    </PopLayer>
  </>, document.body);
}
