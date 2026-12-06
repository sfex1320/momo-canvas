import type {RefObject} from 'react';
import type {QuickElementItem, QuickElementJob, QuickElementConfig} from '../../../core/types';
import {composeItemPrompt,partPromptWithoutCopy,partDescriptionStale} from '../../../core/partsPrompt';
import {quickElementFingerprint, quickElementRequest,quickElementReady,partRedrawBackground} from '../../../core/quickElementRules';
import {useSettings,describeModelSelection,providersOfRole,modelKey,splitModelKey} from '../../../core/stores/settingsStore';
import {useComfy,useComfyTemplates} from '../../../core/stores/comfyStore';
import {partsComfyKey,parsePartsComfyKey,isPartsComfyTemplate,partsComfyUnavailable,partsRedrawCard} from '../../../core/partsComfyEngine';
import {NumberInput} from '../../../ui/NumberInput';
import {PopSelect} from '../../../ui/PopSelect';
import {InfoTip} from '../../../ui/InfoTip';
import {partOptions} from './PartConfigFields';
import {PartsPopover} from './PartsPopover';
import {PartTextControls} from './PartTextControls';
import {PartMaskControls,PartMaskPreview} from './PartMaskControls';
import {partMaskHint} from '../../../core/partsMask';
import {IcLock,IcUnlock,IcImage,IcLayers,IcSparkles} from '../../../ui/icons';
import {ExternalDepBadge} from '../../../ui/ExternalDepBadge';
import {useComfyDepStatus} from '../../../ui/useComfyDepStatus';

/** 仅拆件浮层扩展本地引擎；云端复合键与默认模型语义保持不变。 */
export function PartEngineConfigFields({value,onChange}:{value:QuickElementConfig;onChange:(v:QuickElementConfig)=>void}) {
  useSettings(s=>s.settings.models);
  const grouped=useSettings(s=>s.settings.modelPickerMode==='provider');
  useSettings(s=>s.settings.comfy.host);
  const templates=useComfyTemplates();useComfy(s=>s.online);
  const providers=providersOfRole('image'),def=describeModelSelection('image');
  const entries=providers.flatMap(p=>(p.models.image?.models??[]).map(m=>({value:modelKey(p.id,m),label:p.id==='codex-membership'?'Codex 生图':m,desc:p.name,icon:<IcImage size={16}/>})));
  let current=value.modelId??'';
  if(current&&!parsePartsComfyKey(current)&&!current.includes('::')){const first=providers.find(p=>p.id===splitModelKey(current).pid)?.models.image?.models[0];if(first)current=modelKey(current,first);}
  const local=templates.filter(isPartsComfyTemplate).map(t=>({value:partsComfyKey(t.id),label:t.name,icon:<IcLayers size={16}/>,disabled:!!partsComfyUnavailable(partsComfyKey(t.id)),desc:partsComfyUnavailable(partsComfyKey(t.id))??'本地图生图工作流'}));
  const missing=current&&!entries.some(e=>e.value===current)&&!local.some(e=>e.value===current);
  const comfyStatus=useComfyDepStatus();
  const options=[{value:'',label:`默认 · ${def.modelLabel??'未配置'}`,desc:def.error??def.providerName,icon:<IcSparkles size={16}/>},
    ...(missing?[{value:current,label:`已失效 · ${parsePartsComfyKey(current)??splitModelKey(current).model??current}`,desc:'请重新选择；运行时不会改用其他引擎',icon:<IcImage size={16}/>,disabled:true}]:[]),
    ...(grouped?providers.map(p=>({value:`provider:${p.id}`,label:p.name,icon:<IcImage size={16}/>,children:entries.filter(e=>splitModelKey(e.value).pid===p.id)})):entries),
    {value:'parts-comfy-group',label:'ComfyUI 工作流',icon:<IcLayers size={16}/>,desc:local.length?undefined:'暂无独立图生图模板（需图片与提示词入口）',disabled:!local.length,children:local}];
  return <div className="qe-config">
    <label>绘画模型<PopSelect className="nodrag model-picker model-picker-compact" layerClassName="mp-layer" title="模型选择" triggerIcon value={current} options={options} onChange={modelId=>onChange({...value,modelId:modelId||undefined})}/>{/* 纯展示徽标：所选为本地 ComfyUI 模板时才显示 */}
    {parsePartsComfyKey(current)?<span><ExternalDepBadge kind="comfyui" status={comfyStatus} detail="本地 ComfyUI 图生图模板需要本机 ComfyUI（含 Python）服务在线"/></span>:null}</label>
    <label>输出像素<PopSelect triggerIcon size="sm" value={value.resolution} options={partOptions([['original','跟随局部原尺寸'],['2K','2K 请求'],['4K','4K 请求']])} onChange={resolution=>onChange({...value,resolution:resolution as QuickElementConfig['resolution']})}/></label>
    <label>素材视角<PopSelect triggerIcon size="sm" value={value.view} options={partOptions([['original','保留原朝向'],['front','正面平面稿']])} onChange={view=>onChange({...value,view:view as QuickElementConfig['view']})}/></label>
    <label>生成质量<PopSelect triggerIcon size="sm" value={value.quality} options={partOptions([['auto','自动'],['high','高'],['medium','中'],['low','低']])} onChange={quality=>onChange({...value,quality})}/></label>
  </div>;
}

type Spec = NonNullable<QuickElementItem['spec']>;
// AI 原值随 spec 保存；旧稿没有原值时不显示恢复按钮，不推断已丢失的描述。
type EditableSpec = Spec & {ai?: {spec: Spec; description: string; text?: string}};
const fields = {appearance: '外观', colors: '色彩', shape: '形状', material: '材质', text: '文字原文', completion: '补齐要求', extra: '补充'} as const;

export function PartItemPopover({job, item, step, busy, locked, anchorRef, onClose, onPatch, onPatchItem, onBox, onRedraw, onClean, onPrecision, onEnhance, onRemove, onAction}: {
  job: QuickElementJob; item: QuickElementItem; step: 2 | 3; busy: boolean; locked: boolean; anchorRef: RefObject<HTMLElement | null>;
  onClose: () => void; onPatch: (v: Partial<QuickElementJob>,record?:boolean) => void; onPatchItem: (v: Partial<QuickElementItem>) => void;
  onBox: (box: QuickElementItem['box']) => void; onRedraw: (anchor: HTMLElement) => void; onClean: () => void;
  onPrecision: () => void; onEnhance: () => void; onRemove: () => void; onAction: (fn: () => Promise<QuickElementJob | void>,edit?:'restore-text'|'assembly-edit') => void;
}) {
  const spec = item.spec as EditableSpec | undefined;
  const value: Spec = spec ?? {appearance: item.description, colors: '', shape: '', material: '', text: item.text ?? '', completion: '', extra: '', source: 'user'};
  const ai = spec?.source === 'ai' ? {spec: {...spec, ai: undefined} as Spec, description: item.description, text: item.text} : spec?.ai;
  const result = item.result, stale = !!result && result.inputFingerprint !== quickElementFingerprint(job, item);
  const boxLocked=quickElementReady(job,item)&&!item.boxUnlocked;
  useSettings(s=>s.settings.comfy.host);useComfy(s=>s.online);useComfy(s=>s.templates);
  const engineKey={...job.config,...item.config}.modelId,comfy=!!parsePartsComfyKey(engineKey),unavailable=partsComfyUnavailable(engineKey);
  const backgroundPlan=partRedrawBackground(partsRedrawCard(engineKey),item.mask);
  let prompt = '';
  try {prompt = `${quickElementRequest(partsRedrawCard(engineKey), {...job.config, ...item.config}, item, job.sourceSize, {withOrigin: !!job.origin && job.useOriginRef !== false}).prompt}\n整体拆件要求：${partPromptWithoutCopy(item,job.requirements)}`;} catch {prompt = `${composeItemPrompt(item)}\n整体拆件要求：${partPromptWithoutCopy(item,job.requirements)}`;}
  const updateSpec = (key: keyof typeof fields, text: string) => {
    const next: EditableSpec = {...value, [key]: text, source: 'user', ...(ai ? {ai} : {})};
    onPatchItem({spec: next, description: composeItemPrompt({description: item.description, spec: next}), text: next.text});
  };
  return <PartsPopover anchorRef={anchorRef} label={`构件设置 · ${item.name}`} title={`${job.items.indexOf(item) + 1} · ${item.name}`} className="qe-item-popover" onClose={onClose}
    footer={<button className="btn primary" disabled={locked || !!unavailable} title={unavailable} onClick={e => onRedraw(e.currentTarget)}>重绘本件</button>}>
    <fieldset disabled={locked}>
      <section className="qe-popover-section"><h4>提示词{ai && <button className="btn sm" disabled={spec?.source === 'ai'} onClick={() => onPatchItem({spec: ai.spec, description: ai.description, text: ai.text})}>恢复 AI 描述</button>}</h4>
        {partDescriptionStale(item)&&<p className="qe-hint">描述待更新</p>}
        <div className="qe-spec-fields">{(Object.keys(fields) as Array<keyof typeof fields>).map(key => <label key={key} className={key === 'appearance' ? 'wide' : ''}>{fields[key]}<textarea className="input" aria-label={fields[key]} rows={2} value={value[key]} onChange={e => updateSpec(key, e.target.value)}/></label>)}</div>
        <details><summary>最终重绘提示词</summary><textarea className="input qe-prompt" aria-label="最终重绘提示词" readOnly value={prompt}/></details>
      </section>
      <section className="qe-popover-section"><h4>构件信息</h4><div className="qe-config">
        <label>名称<input className="input sm" aria-label="名称" value={item.name} onChange={e => onPatchItem({name: e.target.value})}/></label>
        <label>类别<PopSelect triggerIcon size="sm" value={item.role} options={partOptions([['subject', '主体'], ['decoration', '装饰'], ['text', '文字'], ['logo', 'Logo']])} onChange={role => onPatchItem({role: role as QuickElementItem['role']})}/></label>
      </div>{(boxLocked||item.boxUnlocked)&&<div className="qe-box-lock"><button className="btn sm" aria-label={boxLocked?'解锁识别框':'锁定识别框'} title={boxLocked?'已完成重绘，识别框已锁定':'重新锁定识别框'} onClick={()=>onPatchItem({boxUnlocked:boxLocked})}>{boxLocked?<IcLock size={14}/>:<IcUnlock size={14}/>} {boxLocked?'已锁定':'已解锁'}</button></div>}
      {item.boxUnlocked&&<p className="qe-hint" role="status">已解锁：移动或改尺寸后该件需要重绘</p>}
      <div className="qe-box-fields">{['X', 'Y', '宽', '高'].map((name, index) => <label key={name}>{name}（像素）<NumberInput className="input sm" aria-label={`${name}（像素）`} readOnly={boxLocked} min={index < 2 ? 0 : 1} step={1} value={Math.round(item.box[index] * (index % 2 ? job.sourceSize.height : job.sourceSize.width))} onChange={e => {if(boxLocked)return;const box = [...item.box] as QuickElementItem['box']; box[index] = Number(e.target.value) / (index % 2 ? job.sourceSize.height : job.sourceSize.width); onBox(box);}}/></label>)}</div></section>
      <section className="qe-popover-section"><h4>生成设置<span className="qe-setting-source">{item.config ? '单独设置' : '跟随批量设置'}</span></h4>
        <PartEngineConfigFields value={{...job.config, ...item.config}} onChange={config => onPatchItem({config})}/>
        {backgroundPlan.background==='opaque'&&<p className="qe-hint qe-background-hint">{item.mask?.mode==='none'?(comfy?'本地 ComfyUI 保留原背景':'保留原背景'):(comfy?'本地 ComfyUI 生成纯色底后在本地抠底':'该模型不支持透明背景，将生成纯色底后在本地抠底')}</p>}
        {unavailable&&<p className="qe-hint" role="status">{unavailable}</p>}
        {item.config && <button className="btn sm" onClick={() => onPatchItem({config: undefined})}>恢复跟随批量</button>}
      </section>
      {item.error && <p className="qe-task-error" role="status">{item.error}</p>}
      {step === 3 && result && <section className="qe-audit qe-popover-section"><h4>结果检查</h4>
        <b>{stale ? '要求已修改，请重新处理此件' : result.mask?.mode==='none' ? '不抠底 · 保留整图' : result.alpha.message}</b><p>实际 {result.width}×{result.height} · 透明像素 {(result.alpha.transparentFraction * 100).toFixed(1)}%{result.requestedSize ? ` · 目标 ${result.requestedSize}` : ''}</p>
        {result.notice && <p>{result.notice}</p>}
        {result.mask?.mode!=='none'&&item.mask?.mode!=='none'&&result.maskHint==='full-bleed'&&<div className="qe-mask-hint" role="status"><span>满屏近底色 · {partMaskHint}</span><div className="qe-toolbar">{([['none','不抠底'],['rect','矩形'],['roundRect','圆角矩形'],['ellipse','椭圆']] as const).map(([mode,name])=><button key={mode} className="btn sm" onClick={()=>onPatchItem({mask:{...item.mask,mode}})}>{name}</button>)}</div><small>选择后请点「应用蒙版」。</small></div>}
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
