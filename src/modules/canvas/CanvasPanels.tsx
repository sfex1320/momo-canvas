import { lazy, Suspense, useEffect, useState, type ReactNode } from 'react';
import { useBoard } from '../../core/stores/boardStore';

const GenConfigPanel = lazy(() => import('./GenConfigPanel').then(m => ({ default: m.GenConfigPanel })));
const VideoConfigPanel = lazy(() => import('./GenConfigPanel').then(m => ({ default: m.VideoConfigPanel })));
const AudioConfigPanel = lazy(() => import('./GenConfigPanel').then(m => ({ default: m.AudioConfigPanel })));
const CharConfigPanel = lazy(() => import('./GenConfigPanel').then(m => ({ default: m.CharConfigPanel })));
const EcomConfigPanel = lazy(() => import('./GenConfigPanel').then(m => ({ default: m.EcomConfigPanel })));
const ComfyConfigPanel = lazy(() => import('./ComfyConfigPanel').then(m => ({ default: m.ComfyConfigPanel })));
const EnhanceConfigPanel = lazy(() => import('./EditPanels').then(m => ({ default: m.EnhanceConfigPanel })));
const VectorizeConfigPanel = lazy(() => import('./EditPanels').then(m => ({ default: m.VectorizeConfigPanel })));
const VideoEnhanceConfigPanel = lazy(() => import('./VideoEnhanceConfigPanel').then(m => ({ default: m.VideoEnhanceConfigPanel })));

/** 首次选中相关节点才加载；加载后保留挂载，沿用各面板原有的隐藏与草稿生命周期。 */
function DeferredPanels({ active, children }: { active: boolean; children: ReactNode }) {
  const [opened, setOpened] = useState(active);
  useEffect(() => { if (active) setOpened(true); }, [active]);
  return active || opened ? <Suspense fallback={<div role="status" className="gp-hint">加载中…</div>}>{children}</Suspense> : null;
}

export function CanvasPanels() {
  const kind = useBoard(s => {
    const selected = s.nodes.find(node => node.selected);
    return selected && !s.nodes.some(node => node.selected && node !== selected) ? selected.type : null;
  });
  return <>
    <DeferredPanels active={kind === 'imageGen' || kind === 'videoGen' || kind === 'audioGen' || kind === 'charCard' || kind === 'ecomImage'}>
      <GenConfigPanel /><VideoConfigPanel /><AudioConfigPanel /><CharConfigPanel /><EcomConfigPanel />
    </DeferredPanels>
    <DeferredPanels active={kind === 'comfy'}><ComfyConfigPanel /></DeferredPanels>
    <DeferredPanels active={kind === 'enhanceLocal' || kind === 'vectorize'}><EnhanceConfigPanel /><VectorizeConfigPanel /></DeferredPanels>
    <DeferredPanels active={kind === 'videoEnhance'}><VideoEnhanceConfigPanel /></DeferredPanels>
  </>;
}
