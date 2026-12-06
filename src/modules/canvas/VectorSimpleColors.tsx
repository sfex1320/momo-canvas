import { useMemo } from 'react';
import './vectorSimpleColors.css';
import { smartSwatches } from '../../core/vectorRebuild/smartColors';
import type { VectorRebuildCandidate } from '../../core/types';

export function VectorSimpleColors({candidate, disabled, onRemove, onRestore}:{
  candidate:VectorRebuildCandidate; disabled:boolean; onRemove:(color:string)=>void; onRestore?:()=>void;
}) {
  const colors = useMemo(() => {
    try { return smartSwatches(candidate.svg); }
    catch { return []; }
  }, [candidate.svg]);
  if (!colors.length) return <p className="gp-hint">此稿的分色路径无法读取，请重新生成。</p>;
  return <fieldset disabled={disabled} className="vr-smart-result">
    <legend>点色块去色</legend>
    <div className="vr-tool-row">{colors.map(color =>
      <button type="button" className="btn sm" key={color} disabled={colors.length < 2}
        aria-label={'移除颜色 '+color} title={colors.length < 2 ? '至少保留一种颜色' : '移除 '+color}
        onClick={() => onRemove(color)}>
        <span className="vr-swatch" style={{background:color}}/>{color.toUpperCase()}
      </button>
    )}</div>
    {onRestore && <button type="button" className="btn sm" onClick={onRestore}>撤销去色</button>}
  </fieldset>;
}
