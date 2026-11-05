import {useState, type ReactNode} from 'react';

/** 合成图与参考层共享显示尺寸，透明棋盘只作检查衬底。 */
export function AssemblyPreview({src, reference, children, loading}: {src?: string; reference: string; children?: ReactNode; loading?: boolean}) {
  const [compare, setCompare] = useState(false), [opacity, setOpacity] = useState(.5);
  return <section className="qe-preview"><div className="qe-toolbar">
    <label className="qe-check"><input type="checkbox" checked={compare} onChange={e => setCompare(e.target.checked)}/>叠加原总稿</label>
    {compare && <label className="qe-opacity">不透明度 {Math.round(opacity * 100)}%<input aria-label="原总稿不透明度" type="range" min="0" max="1" step=".05" value={opacity} onChange={e => setOpacity(Number(e.target.value))}/></label>}
  </div><div className="qe-image checker"><div className="qe-image-stage qe-assembly-stage">
    {src && <img src={src} alt="原位组装预览"/>}
    {src && compare && <img className="qe-reference" src={reference} style={{opacity}} alt="原总稿对照"/>}
    {src && children}
    {!src && <p className="qe-hint">{loading ? '正在准备对位预览…' : '预览暂不可用'}</p>}
  </div></div><p className="qe-hint">{children ? '拖动可见框定位，四角等比缩放。' : 'PSD 保留隐藏的原总稿参考层。'}</p></section>;
}
