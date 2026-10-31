import {useEffect, useRef, useState} from 'react';
import type {QuickElementConfig, QuickElementItem, QuickElementJob} from '../../core/types';
import {useBoard} from '../../core/stores/boardStore';
import {nodeMainImage} from '../../core/nodeEdit';
import {uid, errMsg} from '../../core/utils';
import {newQuickElements, editQuickElements, latestQuickElements, planQuickElements, runQuickElements,
  quoteQuickElements, stopQuickElements, applyQuickElementMask, publishQuickElements,
  downloadQuickElements, connectQuickElementEnhance} from '../../core/quickElements';
import {quickElementFingerprint, quickElementReady, mergeQuickItems} from '../../core/quickElementRules';
import {useRunTasks} from '../../core/runControl';
import {clampPosterPlanBox} from '../../core/poster/manualPlan';
import {PosterPlanOverlay} from './PosterPlanOverlay';
import {PrecisionCutout} from './PrecisionCutout';
import {ModelPicker} from '../../ui/ModelPicker';
import {PopSelect} from '../../ui/PopSelect';
import {ErrorNotice} from '../../ui/ErrorNotice';
import {IcClose, IcLayers} from '../../ui/icons';
import './posterRebuild.css';
import './quickElements.css';

const labels = {idle: '待处理', running: '处理中', done: '已产出', failed: '失败', stopped: '已停止'};
const options = (values: [string, string][]) => values.map(([value, label]) => ({value, label, icon: <IcLayers size={14}/>}));
function ConfigFields({value, onChange}: {value: QuickElementConfig; onChange: (v: QuickElementConfig) => void}) {
  return <div className="qe-config">
    <label>绘画模型<ModelPicker role="image" value={value.modelId} onChange={modelId => onChange({...value, modelId})}/></label>
    <label>输出像素<PopSelect value={value.resolution} options={options([['original', '跟随局部原尺寸'], ['2K', '2K 请求'], ['4K', '4K 请求']])}
      onChange={resolution => onChange({...value, resolution: resolution as QuickElementConfig['resolution']})}/></label>
    <label>素材视角<PopSelect value={value.view} options={options([['original', '保留原朝向'], ['front', '正面平面稿']])}
      onChange={view => onChange({...value, view: view as QuickElementConfig['view']})}/></label>
    <label>生成质量<PopSelect value={value.quality} options={options([['auto', '自动'], ['high', '高'], ['medium', '中'], ['low', '低']])}
      onChange={quality => onChange({...value, quality})}/></label>
  </div>;
}

/** 快速素材与海报精修共用一个元素入口，任务、结果和检查状态写入原图片草稿。 */
export function QuickElementsPanel({nodeId, onClose, onPoster}: {nodeId: string; onClose: () => void; onPoster: () => void}) {
  const nodes = useBoard(state => state.nodes), node = nodes.find(n => n.id === nodeId), src = nodeMainImage(node);
  const [job, setJob] = useState<QuickElementJob>(), [localBusy, setBusy] = useState(false), [error, setError] = useState(''), [progress, setProgress] = useState('');
  const registered = useRunTasks(state => job ? !!state.tasks[`quick-elements:${job.id}`] : false);
  const busy = localBusy || registered;
  const [selectedId, setSelectedId] = useState(''), [preview, setPreview] = useState<'source' | 'result'>('source');
  const [background, setBackground] = useState<'checker' | 'white' | 'black'>('checker');
  const [actualPixels, setActualPixels] = useState(false);
  const [precision, setPrecision] = useState<QuickElementItem>(), [quote, setQuote] = useState<ReturnType<typeof quoteQuickElements>>();
  const dialog = useRef<HTMLElement>(null), mounted = useRef(true), working = useRef(false);
  useEffect(() => {mounted.current = true; const controller = new AbortController();
    if (src) void newQuickElements(nodeId, src, controller.signal).then(value => {if (mounted.current) setJob(value);}).catch(e => {
      if (!controller.signal.aborted && mounted.current) setError(errMsg(e));
    }); else setError('此节点没有可拆件的图片');
    return () => {mounted.current = false; controller.abort();};
  }, [nodeId, src]);
  useEffect(() => {if (!job) return; const latest = latestQuickElements(job); if (latest.revision !== job.revision) setJob(latest);
  }, [nodes, job]);
  useEffect(() => {if (job?.planError) setError(job.planError);}, [job?.planError]);
  useEffect(() => {
    const el = dialog.current; if (!el) return;
    el.querySelector<HTMLElement>('button')?.focus();
    const key = (e: KeyboardEvent) => {
      if (e.defaultPrevented || precision || document.querySelector('.pop-layer')) return;
      if (e.key === 'Escape') {e.preventDefault(); onClose();}
      if (e.key === 'Tab') {
        const list = Array.from(el.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), textarea:not(:disabled), summary')).filter(n => n.getClientRects().length);
        const first = list[0], last = list[list.length - 1];
        if (e.shiftKey && document.activeElement === first) {e.preventDefault(); last?.focus();}
        else if (!e.shiftKey && document.activeElement === last) {e.preventDefault(); first?.focus();}
      }
    }; el.addEventListener('keydown', key); return () => el.removeEventListener('keydown', key);
  }, [onClose, precision, !!job]);
  const patch = (value: Partial<QuickElementJob>) => {if (!job) return; try {setJob(editQuickElements(job, value)); setQuote(undefined);} catch (e) {setError(errMsg(e));}};
  const patchItem = (id: string, value: Partial<QuickElementItem>) => patch({items: job!.items.map(i => i.id === id ? {...i, ...value} : i)});
  const action = async (fn: () => Promise<QuickElementJob | void>) => {
    if (working.current || busy) return; working.current = true; setBusy(true); setError('');
    try {const value = await fn(); if (value && mounted.current) setJob(value);} catch (e) {if (mounted.current) setError(errMsg(e));}
    finally {working.current = false; if (mounted.current) {setBusy(false); if (job) setJob(latestQuickElements(job));}}
  };
  const report = (message: string) => {if (mounted.current) setProgress(message);};
  const selected = job?.items.find(i => i.id === selectedId), result = selected?.result;
  const stale = !!selected && !!result && result.inputFingerprint !== quickElementFingerprint(job!, selected);
  const chosen = job?.items.filter(i => i.selected) ?? [];
  const allReady = !!chosen.length && chosen.every(item => quickElementReady(job!, item));
  const begin = (ids?: string[], failuresOnly = false) => {if (!job) return; try {setQuote(quoteQuickElements(job, ids, failuresOnly)); setError('');} catch (e) {setError(errMsg(e));}};
  const local = (kind: 'crop' | 'clean', ids?: string[]) => {if (job) void action(() => runQuickElements(job, ids ?? chosen.map(i => i.id), kind, report));};
  const add = () => {const id = uid(10); patch({items: [...job!.items, {id, name: '新元素', role: 'decoration', description: '', box: [.1, .1, .3, .3], selected: true, status: 'idle'}]}); setSelectedId(id); setPreview('source');};
  const changeBox = (id: string, box: QuickElementItem['box']) => patchItem(id, {box: clampPosterPlanBox(box, [1 / job!.sourceSize.width, 1 / job!.sourceSize.height]), status: 'idle'});
  const previewSrc = preview === 'result' && result ? result.src : src;
  return <div className="le-overlay"><section ref={dialog} className="poster-dialog qe-dialog nodrag nopan" role="dialog" aria-modal="true" aria-label="元素快速拆件">
    <header className="poster-head"><h2><IcLayers size={18}/> 元素拆解</h2><nav aria-label="元素编辑模式"><button className="btn primary" aria-pressed="true">快速拆件</button><button className="btn" disabled={busy} onClick={onPoster}>海报精修</button></nav><button className="icon-btn" aria-label="关闭元素拆解" title="关闭，任务与草稿保留" onClick={onClose}><IcClose/></button></header>
    {!job ? <div className="qe-loading">{error || '正在读取原图…'}</div> : <>
      <div className="qe-body">
        <section className="qe-preview"><div className="qe-toolbar"><button className="btn sm" aria-pressed={preview === 'source'} onClick={() => setPreview('source')}>原图与范围</button><button className="btn sm" disabled={!result} aria-pressed={preview === 'result'} onClick={() => setPreview('result')}>当前素材</button>
          {preview === 'result' && <>{(['checker', 'white', 'black'] as const).map((v, i) => <button className="btn sm" key={v} aria-pressed={background === v} onClick={() => setBackground(v)}>{['棋盘底', '白底', '黑底'][i]}</button>)}<button className="btn sm" aria-pressed={actualPixels} onClick={() => setActualPixels(!actualPixels)}>{actualPixels ? '适合窗口' : '实际像素'}</button></>}
        </div><div className={`qe-image ${preview === 'result' ? `${background}${actualPixels ? ' actual' : ''}` : ''}`}><div className="qe-image-stage">{previewSrc && <img src={previewSrc} alt={preview === 'source' ? '原图拆件范围' : '当前独立素材'}/>}
          {preview === 'source' && <PosterPlanOverlay plan={job.items.map(i => ({...i, role: 'subject'}))} selectedId={selectedId} size={job.sourceSize} disabled={busy || !!quote} onSelect={id => {setSelectedId(id); setPreview('source');}} onChange={changeBox}/>}
        </div></div><p className="qe-hint">{preview === 'source' ? '选中一件素材，在原图拖动框和四角调整范围。组合装饰可合并成一件。' : result ? `${result.width}×${result.height} 像素 · ${result.alpha.message}` : ''}</p></section>
        <section className="qe-controls">
          <fieldset disabled={busy || !!quote}><label>拆件要求<textarea className="input" value={job.requirements} placeholder="例如：标题、边框各一件；底部南瓜和树叶合为一组" onChange={e => patch({requirements: e.target.value})}/></label>
            <details><summary>识图模型</summary><ModelPicker role="chat" value={job.recognitionModelId} onChange={recognitionModelId => patch({recognitionModelId})}/></details>
            <div className="qe-toolbar"><button className="btn" disabled={!!job.items.length} onClick={() => void action(() => planQuickElements(job, report))}>识别拆件清单</button><button className="btn" onClick={add}>手动添加</button>{!!job.items.length && <button className="btn sm" onClick={() => patch({items: []})}>清空计划</button>}</div>
            <ConfigFields value={job.config} onChange={config => patch({config})}/>
            <p className="qe-hint">像素档用于重绘请求；快速提取保留框内原像素。返回降档会明确提示，输出不插值放大。</p>
            {!!chosen.length && <div className="qe-toolbar"><button className="btn sm" onClick={() => patch({items: job.items.map(i => i.selected ? {...i, config: undefined} : i)})}>将统一参数用于已选</button><button className="btn sm" disabled={chosen.length < 2} onClick={() => {try {patch({items: mergeQuickItems(job.items, chosen.map(i => i.id))}); setSelectedId(chosen[0].id);} catch (e) {setError(errMsg(e));}}}>合并已选为一件</button></div>}
          </fieldset>
          <div className="qe-list" aria-label="拆件任务清单">{job.items.map(item => <div key={item.id} className={`qe-task ${item.id === selectedId ? 'on' : ''}`}>
            <label><input type="checkbox" checked={item.selected} disabled={busy || !!quote} onChange={e => patchItem(item.id, {selected: e.target.checked})}/><button className="qe-task-name" onClick={() => {setSelectedId(item.id); setPreview(item.result ? 'result' : 'source');}}>{item.name}</button></label>
            <small>{labels[item.status]}{item.result ? ` · ${item.result.width}×${item.result.height}` : ''}</small>
            {item.error && <p className="qe-task-error">{item.error}</p>}
            <div className="qe-toolbar"><button className="btn sm" disabled={busy || !!quote} onClick={() => local('crop', [item.id])}>快速提取</button><button className="btn sm" disabled={busy || !!quote} onClick={() => begin([item.id])}>重绘本件</button></div>
          </div>)}</div>
          {selected && <fieldset disabled={busy || !!quote} className="qe-item-edit"><legend>当前件 · 要求与检查</legend>
            <label>名称<input className="input" value={selected.name} onChange={e => patchItem(selected.id, {name: e.target.value})}/></label>
            <label>类别<PopSelect value={selected.role} options={options([['subject', '主体'], ['decoration', '装饰'], ['text', '文字'], ['logo', 'Logo']])} onChange={role => patchItem(selected.id, {role: role as QuickElementItem['role']})}/></label>
            <label>本件要求<textarea className="input" value={selected.description} onChange={e => patchItem(selected.id, {description: e.target.value})} placeholder="明确保留内容、需要补齐的部分及排除的其他物件"/></label>
            {selected.role === 'text' && <label>确认文字<input className="input" value={selected.text ?? ''} onChange={e => patchItem(selected.id, {text: e.target.value})} placeholder="读不清的文字请手动填写"/></label>}
            <div className="qe-box-fields">{['X', 'Y', '宽', '高'].map((name, index) => <label key={name}>{name}（像素）<input className="input" type="number" min={0} step={1} value={Math.round(selected.box[index] * (index % 2 ? job.sourceSize.height : job.sourceSize.width))} onChange={e => {const box = [...selected.box] as QuickElementItem['box']; box[index] = Number(e.target.value) / (index % 2 ? job.sourceSize.height : job.sourceSize.width); changeBox(selected.id, box);}}/></label>)}</div>
            <details><summary>本件单独参数</summary><ConfigFields value={{...job.config, ...selected.config}} onChange={config => patchItem(selected.id, {config})}/></details>
            {result && <div className="qe-audit">
              <b>{stale ? '要求已修改，请重新处理此件' : result.alpha.message}</b><p>实际 {result.width}×{result.height} · 透明像素 {(result.alpha.transparentFraction * 100).toFixed(1)}%{result.requestedSize ? ` · 目标 ${result.requestedSize}` : ''}</p>
              {result.notice && <p>{result.notice}</p>}
              <div className="qe-toolbar"><button className="btn sm" disabled={stale} onClick={() => local('clean', [selected.id])}>抠除外缘底色</button><button className="btn sm" disabled={stale} onClick={() => setPrecision(selected)}>精细蒙版</button><button className="btn sm" disabled={stale || result.alpha.kind !== 'transparent'} onClick={() => {try {connectQuickElementEnhance(job, selected.id); report('已连接现有超清放大节点；在画布运行后核对结果。');} catch (e) {setError(errMsg(e));}}}>连接超清放大</button></div>
              <p className="qe-hint">外缘抠底只适合近似纯色背景，浅色主体和棋盘格请用精细蒙版。透明检查不代表元素内容已经合格。</p>
              {!result.meetsTarget && <label className="qe-check"><input type="checkbox" checked={!!result.allowLowerResolution} disabled={stale} onChange={e => patchItem(selected.id, {result: {...result, allowLowerResolution: e.target.checked, reviewed: false}})}/>接受当前像素，不标记为目标高清</label>}
              <label className="qe-check"><input type="checkbox" disabled={stale || result.alpha.kind !== 'transparent' || (!result.meetsTarget && !result.allowLowerResolution)} checked={!stale && !!result.reviewed} onChange={e => patchItem(selected.id, {result: {...result, reviewed: e.target.checked}})}/>已检查边缘、完整性与实际清晰度</label>
              {!!selected.previousResults?.length && <details><summary>历史素材</summary>{selected.previousResults.map((r, index) => <button key={index} className="btn sm" onClick={() => patchItem(selected.id, {result: {...r, reviewed: false, publishedNodeId: undefined}, previousResults: [...selected.previousResults!.filter((_, i) => i !== index), result]})}>{index + 1} · {r.width}×{r.height}</button>)}</details>}
            </div>}
            <button className="btn sm" onClick={() => {patch({items: job.items.filter(i => i.id !== selected.id)}); setSelectedId('');}}>移除本件</button>
          </fieldset>}
        </section>
      </div>
      {quote && <div className="qe-confirm" role="region" aria-label="确认批量重绘"><span>将重绘 {quote.ids.length} 件 · {quote.models.join('；')} · {quote.cost > 0 ? `预估 ¥${quote.cost.toFixed(2)}` : '计费以模型服务为准'}</span><button className="btn primary" disabled={busy} onClick={() => {const approved = quote; setQuote(undefined); void action(() => runQuickElements(job, approved.ids, 'redraw', report, approved));}}>确认重绘</button><button className="btn" disabled={busy} onClick={() => setQuote(undefined)}>取消</button></div>}
      {error && <ErrorNotice className="dialog-error" message={error} onClose={() => setError('')}/>}
      <footer className="qe-footer"><span role="status">{progress || `已选 ${chosen.length} 件 · 已检查 ${chosen.filter(i => quickElementReady(job, i)).length} 件`}</span><div className="qe-toolbar">
        {busy ? <button className="btn" onClick={() => stopQuickElements(job)}>停止任务</button> : <>
          <button className="btn" disabled={!chosen.length || !!quote} onClick={() => local('crop')}>提取已选</button><button className="btn primary" disabled={!chosen.length || !!quote} onClick={() => begin()}>批量重绘</button><button className="btn" disabled={!chosen.length || !!quote} onClick={() => begin(undefined, true)}>重试未完成</button>
          <button className="btn" disabled={!chosen.some(i => i.result) || !!quote} onClick={() => local('clean')}>批量抠除外缘底色</button>
          <button className="btn" disabled={!allReady || !!quote} onClick={() => {try {setJob(publishQuickElements(job)); report('已将确认素材送到画布');} catch (e) {setError(errMsg(e));}}}>送到画布</button><button className="btn" disabled={!allReady || !!quote} onClick={() => void action(() => downloadQuickElements(job))}>下载 PNG 素材包</button>
        </>}
      </div></footer>
    </>}
    {precision?.result && <PrecisionCutout src={precision.result.src} item={{...precision, box: [0, 0, 1, 1], cutout: precision.result.src}}
      onSave={png => {if (job) void action(() => applyQuickElementMask(job, precision.id, png));}} onClose={() => setPrecision(undefined)}/>}
  </section></div>;
}
