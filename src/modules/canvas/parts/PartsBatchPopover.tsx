import {useState,type RefObject} from 'react';
import type {QuickElementItem,QuickElementJob} from '../../../core/types';
import {PartEngineConfigFields} from './PartItemPopover';
import {useSettings} from '../../../core/stores/settingsStore';
import {useComfy} from '../../../core/stores/comfyStore';
import {parsePartsComfyKey,partsComfyUnavailable,partsRedrawCard} from '../../../core/partsComfyEngine';
import {PartsPopover} from './PartsPopover';
import {ModelPicker} from '../../../ui/ModelPicker';
import {setPartTextMode,refreshPartText} from '../../../core/partsText';
import {pushError} from '../../../core/stores/uiStore';
import {errMsg} from '../../../core/utils';
import {PartMaskControls} from './PartMaskControls';
import {quickElementReady,partRedrawBackground} from '../../../core/quickElementRules';
import {IcLock} from '../../../ui/icons';

export function PartsBatchPopover({job, locked, anchorRef, onClose, onPatch, onRedraw, onClean}: {
  job: QuickElementJob; locked: boolean; anchorRef: RefObject<HTMLElement | null>; onClose: () => void;
  onPatch: (v: Partial<QuickElementJob>) => void; onRedraw: (anchor: HTMLElement) => void; onClean: () => void;
}) {
  useSettings(s=>s.settings.comfy.host);useComfy(s=>s.online);useComfy(s=>s.templates);
  const count = job.items.filter(i => i.selected).length;
  const [processing,setProcessing]=useState(false);
  const [mask,setMask]=useState<QuickElementItem['mask']>(()=>job.items.find(i=>i.selected)?.mask);
  const selected=job.items.filter(i=>i.selected),boxLocked=selected.filter(i=>quickElementReady(job,i)&&!i.boxUnlocked);
  const unavailable=[...new Set(selected.map(i=>partsComfyUnavailable({...job.config,...i.config}.modelId)).filter(Boolean))].join('；');
  const comfy=selected.some(i=>!!parsePartsComfyKey({...job.config,...i.config}.modelId));
  const opaque=selected.filter(i=>partRedrawBackground(partsRedrawCard({...job.config,...i.config}.modelId),i.mask).background==='opaque');
  const textMode=async(mode:'raster'|'editable')=>{if(processing||locked)return;setProcessing(true);try{await setPartTextMode(job,job.items.filter(i=>i.selected).map(i=>i.id),mode);}catch(e){pushError('拆件文字',errMsg(e));}finally{setProcessing(false);}};
  const refreshText=async()=>{if(processing||locked)return;setProcessing(true);try{await refreshPartText(job,selected.map(i=>i.id));}catch(e){pushError('拆件文字',errMsg(e));}finally{setProcessing(false);}};
  return <PartsPopover anchorRef={anchorRef} title="总体批量设置" label="总体批量设置" className="qe-batch-popover" onClose={onClose}
    footer={<><span className="qe-hint">已勾选 {count} 件</span><button className="btn primary" disabled={locked || processing || !count || !!unavailable} title={unavailable||undefined} onClick={e => onRedraw(e.currentTarget)}>批量重绘已选</button></>}>
    <fieldset disabled={locked||processing}>
      <label>识图模型<ModelPicker role="chat" value={job.recognitionModelId} compact disabled={locked} onChange={recognitionModelId=>onPatch({recognitionModelId})}/></label>
      <PartEngineConfigFields value={job.config} onChange={config => onPatch({config})}/>
      {!!opaque.length&&<p className="qe-hint qe-background-hint">{opaque.every(i=>i.mask?.mode==='none')?'保留原背景':(comfy?'本地 ComfyUI 生成纯色底后在本地抠底':'该模型不支持透明背景，将生成纯色底后在本地抠底')}{opaque.some(i=>i.mask?.mode==='none')&&!opaque.every(i=>i.mask?.mode==='none')?'；不抠底件保留原背景':''}</p>}
      {unavailable&&<p className="qe-hint" role="status">{unavailable}</p>}
      {!!boxLocked.length&&<p className="qe-hint qe-box-lock" title={boxLocked.map(i=>i.name).join('、')}><IcLock size={14}/>{boxLocked.length} 件识别框已锁定</p>}
      <label className="qe-check"><input type="checkbox" checked={job.useOriginRef !== false} disabled={!job.origin} onChange={e => onPatch({useOriginRef: e.target.checked})}/>附原效果图参考</label>
      <label>整体拆件要求<textarea className="input" aria-label="整体拆件要求" value={job.requirements} placeholder="例如：保留统一描边和配色" onChange={e => onPatch({requirements: e.target.value})}/></label>
      <section className="qe-popover-section"><PartMaskControls label="蒙版方式（应用到已勾选）" value={mask} onChange={value=>{setMask(value);onPatch({items:job.items.map(i=>i.selected?{...i,mask:value}:i)});}}/><button className="btn sm" disabled={!job.items.some(i=>i.selected&&i.result)} onClick={onClean}>对已勾选应用</button></section>
      <section className="qe-popover-section qe-batch-text"><h4>文字</h4><div className="qe-toolbar"><button className="btn sm" disabled={!count} onClick={()=>void textMode('editable')}>对已勾选开启转可编辑</button><button className="btn sm" disabled={!count} onClick={()=>void textMode('raster')}>对已勾选恢复位图</button></div><p className="qe-hint">{processing?'正在依次识别总稿裁片…':'仅本地 OCR；重绘仍需单独确认。'}</p></section>
      <button className="btn sm" disabled={!count} onClick={()=>void refreshText()}>重新匹配字体和颜色</button><p className="qe-hint">只更新已勾选件中标记为自动的字段；手改值和旧稿未标记值均保留，空字体会补齐。</p>
      <button className="btn sm" disabled={!count} onClick={() => onPatch({items: job.items.map(i => i.selected ? {...i, config: undefined} : i)})}>应用到已选构件</button>
    </fieldset>
  </PartsPopover>;
}
