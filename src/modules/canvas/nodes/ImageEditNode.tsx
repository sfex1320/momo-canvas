import { AgentMultiNotice } from './AgentMultiNotice';
import { lazy, memo, Suspense } from 'react';
import type { NodeProps } from '@xyflow/react';
import { NodeShell, PortIn, PortOut, mediaNodeWidth } from '../NodeShell';
import { IcBrush, IcCrop, IcGrid, IcResize, IcScissors, IcUpscale, IcPlay, IcDownload, IcExpand, IcEdit, IcText } from '../../../ui/icons';
import { Thumb } from '../../../ui/Thumb';
import { useImageDims } from '../../../core/imageInfo';
import { useBoard } from '../../../core/stores/boardStore';
import { useSettings } from '../../../core/stores/settingsStore';
import { toast, useUi } from '../../../core/stores/uiStore';
import { runFlow } from '../../../core/runner';
import { saveImageAs } from '../../../core/services/imageSaver';
import { errMsg } from '../../../core/utils';
import { ResultThumbStrip } from './ResultThumbStrip';
import type { RunStatus } from '../../../core/types';

const PsdNodeFiles = lazy(() => import('../../agent/AgentPsdResults').then(module => ({ default: module.PsdNodeFiles })));
const labels: Record<string, string> = { psdExport: '分层 PSD', parts: '拆件重绘', creativePreset: '创意模板', crop: '裁剪', resize: '改尺寸', gridSplit: '切图', cutout: '抠图', hybrid: '分区放大（实验）', mark: '标记', outpaint: '扩图', inpaint: '局部重绘', textEdit: '改字' };
const icons = { crop: IcCrop, resize: IcResize, gridSplit: IcGrid, cutout: IcScissors, hybrid: IcUpscale, mark: IcBrush, outpaint: IcExpand, inpaint: IcEdit, textEdit: IcText };
/** 处理结果保留在新节点；切片可逐张查看，来源连线始终可见。 */
export const ImageEditNode = memo(function ImageEditNode({ id, data, selected }: NodeProps) {
  const d = data as Record<string, unknown>, op = String(d.agentCapability === 'psdExport' ? 'psdExport' : d.operation ?? ''), label = labels[op] ?? '图片编辑', Icon = icons[op as keyof typeof icons] ?? IcCrop;
  const results = Array.isArray(d.results) ? d.results as string[] : typeof d.result === 'string' ? [d.result] : [], picked = Number(d.picked ?? 0), main = results[picked] ?? results[0];
  const dims = useImageDims(main), width = mediaNodeWidth(dims, 330), running = d.status === 'running', update = useBoard(s => s.updateData);
  const paid = ['outpaint', 'inpaint', 'textEdit'].includes(op);
  const detail = typeof d.reportDetail === 'string' ? d.reportDetail : undefined;
  const save = async () => { if (!main) return; try { const file = await saveImageAs(main, useSettings.getState().settings.save, { model: 'Agent ' + label }); if (file) toast('已保存 → ' + file, 'ok'); } catch (e) { toast(errMsg(e), 'err'); } };
  return <NodeShell id={id} title={label} icon={<Icon size={17}/>} status={d.status as RunStatus} error={typeof d.error === 'string' ? d.error : undefined} selected={selected} width={width} media hideUpstream headExtra={<>
    <button className="nt-btn primary" disabled={running || !!d.agentCapability || op === 'hybrid' || paid} title={d.agentCapability ? '请在原创作助手任务卡继续，生成前会检查当前选择和费用' : op === 'mark' ? '打开标记编辑器，由你绘制画迹' : paid ? '请在创作助手中继续；本次付费方式和授权会重新核对' : op === 'hybrid' ? '请在创作助手中明确要求分区放大后执行' : '按当前参数处理到本节点，保留源图'} onClick={() => op === 'mark' ? useUi.getState().openMediaEdit(id, 'mark') : void runFlow(id)}><IcPlay size={14}/>{op === 'mark' ? '继续标记' : '重新处理'}</button>
    {main ? <button className="nt-btn" title="保存当前结果到本地" onClick={() => void save()}><IcDownload size={14}/>保存</button> : null}
  </>}>
    <div className="mnode-body">
      {running ? <div className="enh-running" role="status"><div className="enh-stage">{String(d.progress ?? '正在处理…')}</div></div> : main ? <div className="media-main" title={detail}>
        <Thumb className="img-main" src={main} alt={label + '结果'}/>
        <span className="res-badge">{'Agent ' + label + (d.productionReady === false ? ' · 需要检查' : '')}</span>
        <ResultThumbStrip results={results} picked={picked} nodeWidth={width} onPick={index => update(id, { picked: index })} onCompare={() => { useUi.getState().setLightbox(main); useUi.getState().setLightboxList(results); }}/>
      </div> : op === 'psdExport' ? null : <div className="gen-empty"><Icon size={24}/><span>在创作助手中说明如何处理图片<br/>结果会保存在这个新节点</span></div>}
      {op === 'psdExport' ? <Suspense fallback={null}><PsdNodeFiles data={d}/></Suspense> : <AgentMultiNotice id={id} data={d}/>}
      {!d.agentCapability && !running && d.agentSummary ? <div className="enh-report" title={detail} aria-label="图片处理说明">{String(d.agentSummary)}</div> : null}
      {!running && op === 'mark' && (d.agentManualMedia as {status?:string} | undefined)?.status === 'waiting' ? <p className="gp-hint">合并标记后，在创作助手中点「已画好」。</p> : null}
      {paid ? <p className="gp-hint">使用已选绘画模型，按次计费；费用未知时请在任务卡允许后继续。原图保留。</p> : null}
      {paid && detail ? <details className="nodrag nowheel"><summary className="gp-hint">详细记录</summary><p className="gp-hint">{detail}</p></details> : null}
      {!running && op === 'cutout' && !main ? <p className="gp-hint">需本机抠图环境；目标定位按对话模型计费。</p> : null}
    </div>
    <PortIn/><PortOut kind="image"/>
  </NodeShell>;
});
