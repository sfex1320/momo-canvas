import type {PosterText,PartOcrReading} from '../../../core/types';

const origin=(r:PartOcrReading)=>r.partsOcrOrigin==='sheet'?'整图识别':r.partsOcrOrigin==='merged'?'合并件识别':r.partsOcrOrigin==='part'?'裁片识别':'合并前识别';
const confidence=(r:PartOcrReading)=>r.confidence===null?'置信度未知':`置信度 ${(r.confidence*100).toFixed(1)}%`;
/** 冲突留在文字行旁，不改变字体与定位控件；两份文案均可明确选用。 */
export function PartOcrConflictNotice({text,busy,onUseAlternate}:{text:PosterText;busy:boolean;onUseAlternate:()=>void}) {
  const c=text.partsOcrConflict;if(!c)return null;
  const kept=c[c.selected],other=c[c.selected==='previous'?'incoming':'previous'];
  const reason={manual:'已保护人工校对', 'crop-edge':'优先保留未贴裁片边缘的识别',confidence:'采用置信度明显更高的一份',context:kept.partsOcrOrigin==='sheet'&&other.partsOcrOrigin!=='sheet'?'整图上下文更完整':'两次证据接近，保留合并前识别','manual-choice':'已按人工选择切换'}[c.reason];
  return <div role="status" aria-label="OCR 文案冲突">
    <p className="qe-hint">OCR 两次结果不同，已保留{origin(kept)}的「{text.confirmedText}」。{reason}。</p>
    <p className="qe-hint">另一份：{origin(other)}「{other.confirmedText}」（{confidence(other)}{other.partsOcrClipped?'，贴近裁片边缘':''}）；当前{confidence(kept)}。</p>
    <div className="qe-toolbar"><button className="btn sm" disabled={busy} onClick={onUseAlternate}>改用另一份 OCR</button></div>
  </div>;
}
