import type {RefObject} from 'react';
import type {QuickElementItem, QuickElementJob} from '../../../core/types';
import {composeItemPrompt,partPromptWithoutCopy} from '../../../core/partsPrompt';
import {quickElementFingerprint, quickElementRequest} from '../../../core/quickElementRules';
import {resolveModelCard} from '../../../core/stores/settingsStore';
import {NumberInput} from '../../../ui/NumberInput';
import {PopSelect} from '../../../ui/PopSelect';
import {InfoTip} from '../../../ui/InfoTip';
import {PartConfigFields, partOptions} from './PartConfigFields';
import {PartsPopover} from './PartsPopover';
import {PartTextControls} from './PartTextControls';
import {PartMaskControls,PartMaskPreview} from './PartMaskControls';
import {partMaskHint} from '../../../core/partsMask';

type Spec = NonNullable<QuickElementItem['spec']>;
// AI 原值随 spec 保存；旧稿没有原值时不显示恢复按钮，不推断已丢失的描述。
type EditableSpec = Spec & {ai?: {spec: Spec; description: string; text?: string}};
const fields = {appearance: '外观', colors: '色彩', shape: '形状', material: '材质', text: '文字原文', completion: '补齐要求', extra: '补充'} as const;

export function PartItemPopover({job, item, step, busy, locked, anchorRef, onClose, onPatch, onPatchItem, onBox, onRedraw, onClean, onPrecision, onEnhance, onRemove, onAction}: {
  job: QuickElementJob; item: QuickElementItem; step: 2 | 3; busy: boolean; locked: boolean; anchorRef: RefObject<HTMLElement | null>;
  onClose: () => void; onPatch: (v: Partial<QuickElementJob>) => void; onPatchItem: (v: Partial<QuickElementItem>) => void;
  onBox: (box: QuickElementItem['box']) => void; onRedraw: (anchor: HTMLElement) => void; onClean: () => void;
  onPrecision: () => void; onEnhance: () => void; onRemove: () => void; onAction: (fn: () => Promise<QuickElementJob | void>) => void;
}) {
  const spec = item.spec as EditableSpec | undefined;
  const value: Spec = spec ?? {appearance: item.description, colors: '', shape: '', material: '', text: item.text ?? '', completion: '', extra: '', source: 'user'};
  const ai = spec?.source === 'ai' ? {spec: {...spec, ai: undefined} as Spec, description: item.description, text: item.text} : spec?.ai;
  const result = item.result, stale = !!result && result.inputFingerprint !== quickElementFingerprint(job, item);
  let prompt = '';
  try {prompt = `${quickElementRequest(resolveModelCard('image', {...job.config, ...item.config}.modelId), {...job.config, ...item.config}, item, job.sourceSize, {withOrigin: !!job.origin && job.useOriginRef !== false}).prompt}\n整体拆件要求：${partPromptWithoutCopy(item,job.requirements)}`;} catch {prompt = `${composeItemPrompt(item)}\n整体拆件要求：${partPromptWithoutCopy(item,job.requirements)}`;}
  const updateSpec = (key: keyof typeof fields, text: string) => {
    const next: EditableSpec = {...value, [key]: text, source: 'user', ...(ai ? {ai} : {})};
    onPatchItem({spec: next, description: composeItemPrompt({description: item.description, spec: next}), text: next.text});
  };
  return <PartsPopover anchorRef={anchorRef} label={`构件设置 · ${item.name}`} title={`${job.items.indexOf(item) + 1} · ${item.name}`} className="qe-item-popover" onClose={onClose}
    footer={<button className="btn primary" disabled={locked} onClick={e => onRedraw(e.currentTarget)}>重绘本件</button>}>
    <fieldset disabled={locked}>
      <section className="qe-popover-section"><h4>提示词{ai && <button className="btn sm" disabled={spec?.source === 'ai'} onClick={() => onPatchItem({spec: ai.spec, description: ai.description, text: ai.text})}>恢复 AI 描述</button>}</h4>
        <div className="qe-spec-fields">{(Object.keys(fields) as Array<keyof typeof fields>).map(key => <label key={key} className={key === 'appearance' ? 'wide' : ''}>{fields[key]}<textarea className="input" aria-label={fields[key]} rows={2} value={value[key]} onChange={e => updateSpec(key, e.target.value)}/></label>)}</div>
        <details><summary>最终重绘提示词</summary><textarea className="input qe-prompt" aria-label="最终重绘提示词" readOnly value={prompt}/></details>
      </section>
      <section className="qe-popover-section"><h4>构件信息</h4><div className="qe-config">
        <label>名称<input className="input sm" aria-label="名称" value={item.name} onChange={e => onPatchItem({name: e.target.value})}/></label>
        <label>类别<PopSelect triggerIcon size="sm" value={item.role} options={partOptions([['subject', '主体'], ['decoration', '装饰'], ['text', '文字'], ['logo', 'Logo']])} onChange={role => onPatchItem({role: role as QuickElementItem['role']})}/></label>
      </div><div className="qe-box-fields">{['X', 'Y', '宽', '高'].map((name, index) => <label key={name}>{name}（像素）<NumberInput className="input sm" aria-label={`${name}（像素）`} min={index < 2 ? 0 : 1} step={1} value={Math.round(item.box[index] * (index % 2 ? job.sourceSize.height : job.sourceSize.width))} onChange={e => {const box = [...item.box] as QuickElementItem['box']; box[index] = Number(e.target.value) / (index % 2 ? job.sourceSize.height : job.sourceSize.width); onBox(box);}}/></label>)}</div></section>
      <section className="qe-popover-section"><h4>生成设置<span className="qe-setting-source">{item.config ? '单独设置' : '跟随批量设置'}</span></h4>
        <PartConfigFields value={{...job.config, ...item.config}} onChange={config => onPatchItem({config})}/>
        {item.config && <button className="btn sm" onClick={() => onPatchItem({config: undefined})}>恢复跟随批量</button>}
      </section>
      {item.error && <p className="qe-task-error" role="status">{item.error}</p>}
      {step === 3 && result && <section className="qe-audit qe-popover-section"><h4>结果检查</h4>
        <b>{stale ? '要求已修改，请重新处理此件' : result.mask?.mode==='none' ? '保留整图，可直接组装' : result.alpha.message}</b><p>实际 {result.width}×{result.height} · 透明像素 {(result.alpha.transparentFraction * 100).toFixed(1)}%{result.requestedSize ? ` · 目标 ${result.requestedSize}` : ''}</p>
        {result.notice && <p>{result.notice}</p>}
        {result.maskHint==='full-bleed'&&<div className="qe-mask-hint" role="status"><span>满屏近底色 · {partMaskHint}</span><div className="qe-toolbar">{([['none','不抠底'],['rect','矩形'],['roundRect','圆角矩形'],['ellipse','椭圆']] as const).map(([mode,name])=><button key={mode} className="btn sm" onClick={()=>onPatchItem({mask:{...item.mask,mode}})}>{name}</button>)}</div><small>选择后请点「应用蒙版」。</small></div>}
        <PartMaskControls value={item.mask} onChange={mask=>onPatchItem({mask})}/>
        <PartMaskPreview result={result} value={item.mask}/>
        <div className="qe-toolbar"><button className="btn sm" disabled={stale || (item.mask?.mode ?? 'auto')==='auto' && result.alpha.kind === 'transparent'} title={(item.mask?.mode ?? 'auto')==='auto' && result.alpha.kind === 'transparent' ? '已是透明底，无需抠除' : undefined} onClick={onClean}>应用蒙版</button><button className="btn sm" disabled={stale} onClick={onPrecision}>精细蒙版</button><button className="btn sm" disabled={stale || result.alpha.kind === 'empty'} onClick={onEnhance}>连接超清放大</button>
          <InfoTip label="透明检查说明">外缘抠除适合近似纯色底，浅色主体和棋盘格请用精细蒙版。真实 Alpha 不能代替边缘与内容的人工检查。</InfoTip></div>
        {!result.meetsTarget && <label className="qe-check"><input type="checkbox" checked={!!result.allowLowerResolution} disabled={stale} onChange={e => onPatchItem({result: {...result, allowLowerResolution: e.target.checked, reviewed: false}})}/>接受当前像素，不标记为目标高清</label>}
        <label className="qe-check"><input type="checkbox" disabled={stale} checked={!stale && !!result.reviewed} onChange={e => onPatchItem({result: {...result, reviewed: e.target.checked}})}/>已检查边缘、完整性与实际清晰度</label>
        {!!item.previousResults?.length && <details><summary>历史素材</summary><div className="qe-toolbar">{item.previousResults.map((r, index) => <button key={index} className="btn sm" onClick={() => onPatchItem({result: {...r, reviewed: false, publishedNodeId: undefined}, previousResults: [...item.previousResults!.filter((_, i) => i !== index), result]})}>{index + 1} · {r.width}×{r.height}</button>)}</div></details>}
      </section>}
      <PartTextControls sheetMode job={job} item={item} busy={busy || locked} onPatch={onPatch} onAction={onAction} onRedraw={onRedraw}/>
      <button className="btn sm qe-remove-item" onClick={onRemove}>移除本件</button>
    </fieldset>
  </PartsPopover>;
}
