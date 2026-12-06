/** 只在打开设置时加载，不阻塞多选工具条首次显示。 */
import { type Dispatch, type SetStateAction, type RefObject } from 'react';
import { PopLayer, PopSelect } from '../../ui/PopSelect';
import { NumberInput } from '../../ui/NumberInput';
import { IcText, IcClose } from '../../ui/icons';
type Settings = { mode: 'replace' | 'append'; language: 'zh' | 'en'; strength: number; longSide: number };
type Props = {
  settings: Settings; setSettings: Dispatch<SetStateAction<Settings>>;
  card: 'reverse' | 'denoise' | 'resize';
  cardAnchor: RefObject<HTMLSpanElement | null>;
  ids: string[]; imageCount: number; busy: boolean;
  onClose: () => void;
  perform: (label: string, fn: () => Promise<unknown>) => void;
  startReverse: (mode: 'replace' | 'append', language: 'zh' | 'en') => void;
};
export default function MultiSelectionActionCard({ card, cardAnchor, ids, imageCount, busy, onClose, perform, startReverse, settings, setSettings }: Props) {
  const { mode, language, strength, longSide } = settings;
  const setMode = (mode: Settings['mode']) => setSettings(s => ({ ...s, mode }));
  const setLanguage = (language: Settings['language']) => setSettings(s => ({ ...s, language }));
  const setStrength = (strength: number) => setSettings(s => ({ ...s, strength }));
  const setLongSide = (longSide: number) => setSettings(s => ({ ...s, longSide }));
  return (<PopLayer anchorRef={cardAnchor} onClose={onClose} className="gd-param-pop gp-scope multi-action-card">
      <section role="dialog" aria-label={card === 'reverse' ? '反推提示词设置' : card === 'denoise' ? '批量本地去噪' : '批量调整尺寸'}>
        <header><b>{card === 'reverse' ? '反推提示词' : card === 'denoise' ? '批量本地去噪' : '批量调整尺寸'}</b><button className="icon-btn" aria-label="关闭多选设置" onClick={onClose}><IcClose size={15} /></button></header>
        {card === 'reverse' ? <>
          <div className="gp-sec-title">写入方式</div>
          <div className="multi-write-modes"><button className={`btn sm ${mode === 'replace' ? 'primary' : ''}`} onClick={() => setMode('replace')}>替换</button><button className={`btn sm ${mode === 'append' ? 'primary' : ''}`} onClick={() => setMode('append')}>追加到末尾</button></div>
          <div className="gp-sec-title">输出语言</div>
          <PopSelect value={language} aria-label="反推输出语言" triggerIcon options={[{ value: 'zh', label: '中文', icon: <IcText size={14} /> }, { value: 'en', label: '英文', icon: <IcText size={14} /> }]} onChange={v => { const next = v === 'en' ? 'en' : 'zh'; setLanguage(next); try { localStorage.setItem('momo:reverse-prompt-language', next); } catch { /* 浏览器禁用存储时保持本次选择。 */ } }} />
          <p className="gp-foot">对其中 {imageCount} 个带图节点逐张反推，按图序写入所选提示词。使用默认对话模型。</p>
          <button className="btn primary" onClick={() => startReverse(mode, language)}>开始反推</button>
        </> : <>
          <label className="gp-sec-title">{card === 'denoise' ? '去噪强度（%）' : '目标长边（像素）'}</label>
          <NumberInput className="input sm" value={card === 'denoise' ? strength : longSide} min={card === 'denoise' ? 0 : 64} max={card === 'denoise' ? 100 : 16384} step={card === 'denoise' ? 5 : 64} onChange={e => card === 'denoise' ? setStrength(Math.max(0, Math.min(100, e.currentTarget.valueAsNumber))) : setLongSide(Math.max(64, Math.min(16384, e.currentTarget.valueAsNumber)))} />
          <p className="gp-foot">对其中 {imageCount} 张图生效；逐张建立新节点，保留原图。</p>
          <button className="btn primary" disabled={busy} onClick={() => {
            const operation = card === 'denoise' ? { kind: 'denoise' as const, strength } : { kind: 'resize' as const, params: { mode: 'side' as const, sideRef: 'long' as const, sideLen: longSide, mp: 1, scalePct: 100 } };
            onClose(); perform('批量编辑', async () => (await import('../../core/multiSelectRuntime')).runSelectedLocalEdit(ids, operation));
          }}>开始处理</button>
        </>}
      </section>
    </PopLayer>);
}
