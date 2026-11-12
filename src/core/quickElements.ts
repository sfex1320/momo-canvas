import type {AppNode, ModelCard, ModelRole, QuickElementItem, QuickElementJob, QuickElementResult} from './types';
import type {ImageGenReq} from './services/imageGen';
import {useBoard} from './stores/boardStore';
import {useAssets} from './stores/assetStore';
import { providersOfRole, resolveModelCard } from './stores/settingsStore';
import { splitModelKey, modelKey } from './modelKeys';
import {useUsage} from './stores/usageStore';
import {nodeMainImage} from './nodeEdit';
import {assetUrl, assetToDataUrl, fetchBytes} from './services/assetFiles';
import {loadImg} from './maskCanvas';
import {chatStream} from './services/llm';
import {chatCaps} from './modelMeta';
import {generateImage} from './imageGeneration';
import {estimateCost} from './pricing';
import {budgetGate} from './capability/budget';
import {beginTask, endTask, abortNode, acquireSlot, useRunTasks, updateTask} from './runControl';
import {errMsg, parseJsonLoose, sanitizeFilename, uid, isTauri} from './utils';
import {quickElementFingerprint, quickElementReady, quickElementTextOnly, quickElementRequest, quickElementTargets, runQuickQueue, withQuickLocalTask, quickElementMeetsSize, quickElementPixelBox, partRedrawBackground, quickElementBoxLocked, preserveQuickElementBoxes} from './quickElementRules';
import {type detectSheetParts, partsDetectionSuspicious} from './partsDetect';
import {type SheetBackground} from './partsAssemble';
import {composeItemPrompt,partPromptWithoutCopy,partDescriptionStale} from './partsPrompt';
import {checkPartResultText,partTextReference,autoCleanPartText,supplementMergedPartText,type PartResultOcr} from './partsText';
import {normalizePartMask} from './partsMask';
import {imageCanvas,imagePng} from './imagePixels';
import {runPartsPixelTask,retainPartsPixelSheet} from './partsPixelClient';
import type {PixelInspection} from './partsPixelWorker';
import {parsePartsComfyKey, partsComfyUnavailable, partsRedrawCard, runPartsComfy} from './partsComfyEngine';

import {loadJSON,saveJSON} from './persist';

const recognitionPreferenceFile='parts-recognition-preference.json';
let recognitionPreferenceWrite=Promise.resolve();
const tasks = new Set<string>();
/** Agent 拆件宿主保留平面总稿来源，预览切换为产物不会使原草稿失效。 */
export function quickElementSourceImage(node:AppNode|undefined) {
  const data=node?.data as Record<string,unknown>|undefined;
  return node?.type==='imageEdit'&&data?.agentCapability==='parts'&&typeof data.multiStepSource==='string'?data.multiStepSource:nodeMainImage(node);
}
export type QuickElementsStrictOptions={signal?:AbortSignal;assertCurrent:()=>void;generate:(card:ModelCard,request:ImageGenReq,itemId:string)=>Promise<string[]>};
const taskId = (job: QuickElementJob) => `quick-elements:${job.id}`;
export const quickElementsBusy = (id: string) => tasks.has(id) || !!useRunTasks.getState().tasks[`quick-elements:${id}`];
export const stopQuickElements = (job: QuickElementJob) => abortNode(taskId(job));

function locate(job: QuickElementJob) {
  const state = useBoard.getState();
  return (state.activeId === job.boardId ? state.nodes : state.boards[job.boardId]?.nodes ?? [])
    .find(node => node.id === job.sourceNodeId);
}
export function latestQuickElements(job: QuickElementJob): QuickElementJob {
  return (locate(job)?.data as {quickElementJob?: QuickElementJob})?.quickElementJob ?? job;
}
function current(job: QuickElementJob, active = false) {
  const latest = (locate(job)?.data as {quickElementJob?: QuickElementJob})?.quickElementJob;
  return (!active || useBoard.getState().activeId === job.boardId) && !!locate(job) &&
    quickElementSourceImage(locate(job)) === job.sourceSrc && latest?.id === job.id && latest.revision === job.revision;
}
function save(job: QuickElementJob) {
  useBoard.getState().updateData(job.sourceNodeId, {quickElementJob: job}, {result: true,boardId:job.boardId});
}
export async function newQuickElements(sourceNodeId: string, src: string, signal: AbortSignal): Promise<QuickElementJob> {
  const state = useBoard.getState(), boardId = state.activeId;
  const guard = () => {
    signal.throwIfAborted();
    const s = useBoard.getState();
    if (s.activeId !== boardId || quickElementSourceImage(s.nodes.find(n => n.id === sourceNodeId)) !== src)
      throw Error('原图或画布已变化，请使用当前原图重新开始');
  };
  guard();
  const image = await loadImg(src); guard();
  await recognitionPreferenceWrite;
  const preference=await loadJSON<{modelId?:string|null}>(recognitionPreferenceFile,'recognition');guard();
  const existing = (useBoard.getState().nodes.find(n => n.id === sourceNodeId)?.data as {quickElementJob?: QuickElementJob})?.quickElementJob;
  if (existing?.sourceSrc === src) {
    if (existing.sourceNodeId !== sourceNodeId || existing.boardId !== boardId) {
      // 复制图片/画布时独立任务归属；可复用素材，但不能编辑原件或认领原件发布节点。
      const independent = (result: QuickElementResult) => ({...result, publishedNodeId: undefined});
      const originId=(useBoard.getState().nodes.find(n=>n.id===sourceNodeId)?.data as {planarSheet?:{sourceNodeId:string}})?.planarSheet?.sourceNodeId;
      const copy: QuickElementJob = {...existing, id: `quick_${uid(12)}`, boardId, sourceNodeId, revision: 0, planError: undefined, assembly: undefined,
        origin:existing.origin&&originId?{...existing.origin,nodeId:originId}:existing.origin,
        items: existing.items.map(item => ({...item, status: item.status === 'running' ? 'stopped' : item.status,
          result: item.result ? independent(item.result) : undefined, previousResults: item.previousResults?.map(independent)}))};
      save(copy); return copy;
    }
    if (!tasks.has(existing.id) && existing.items.some(i => i.status === 'running')) {
      const restored: QuickElementJob = {...existing, revision: existing.revision + 1, items: existing.items.map(i => i.status === 'running' ? {...i, status: 'stopped'} : i)};
      save(restored); return restored;
    }
    return existing;
  }
  const nodes = useBoard.getState().nodes;
  const originId = (nodes.find(n => n.id === sourceNodeId)?.data as {planarSheet?: {sourceNodeId: string}})?.planarSheet?.sourceNodeId;
  const originSrc = originId ? nodeMainImage(nodes.find(n => n.id === originId)) : undefined;
  const origin = originId && originSrc ? {nodeId: originId, src: originSrc} : undefined;
  const job: QuickElementJob = {version: 1, id: `quick_${uid(12)}`, boardId, sourceNodeId, sourceSrc: src,
    sourceSize: {width: image.naturalWidth, height: image.naturalHeight}, revision: 0, requirements: '', recognitionModelId: typeof preference?.modelId==='string'?preference.modelId:undefined,
    ...(origin ? {origin} : {}), config: {resolution: '2K', quality: 'auto', view: origin ? 'front' : 'original'}, items: []};
  save(job); return job;
}
export function editQuickElements(input: QuickElementJob, patch: Partial<QuickElementJob>) {
  if (quickElementsBusy(input.id) || !current(input)) throw Error('请等待当前任务结束，并使用最新原图草稿');
  if(patch.items?.some(item=>{const old=input.items.find(i=>i.id===item.id);return old&&quickElementBoxLocked(input,old)&&item.boxUnlocked!==true&&JSON.stringify(old.box)!==JSON.stringify(item.box);}))
    throw Error('请先解锁已完成部件的识别框，再调整范围');
  const job = {...input, ...patch, revision: input.revision + 1}; save(job);
  if(Object.prototype.hasOwnProperty.call(patch,'recognitionModelId'))recognitionPreferenceWrite=recognitionPreferenceWrite.then(()=>saveJSON(recognitionPreferenceFile,'recognition',{modelId:patch.recognitionModelId??null}));
  const merged=job.items.filter(i=>i.textConversion?.mergeOcrPending&&input.items.find(old=>old.id===i.id)?.textConversion!==i.textConversion);
  if(merged.length)queueMicrotask(async()=>{let next=job;for(const item of merged){if(!current(next,true)||quickElementsBusy(next.id))break;next=await supplementMergedPartText(next,item.id);}});
  return job;
}
function strictCard(role: ModelRole, key?: string): ModelCard {
  if (key) {
    const {pid, model} = splitModelKey(key), provider = providersOfRole(role).find(p => p.id === pid);
    if (!provider || (model && !provider.models[role]?.models.includes(model)))
      throw Error('所选模型已不可用，请重新选择；未改用默认模型');
  }
  return {...resolveModelCard(role, key)};
}
async function storeImage(job: QuickElementJob, src: string, name: string, slot: string, prompt?: string, model?: string) {
  const item = await useAssets.getState().collect({src, kind: 'image', name, boardId: job.boardId, nodeId: job.sourceNodeId,
    prompt, model, group: {groupId: job.id, groupLabel: '元素快速拆件', groupKind: 'generation', groupSlot: slot}});
  if (!item) throw Error('素材保存失败，未标记为已完成');
  return assetUrl(item.path);
}

export const RECOGNITION_SLOW_MS=60_000;
export const RECOGNITION_MAX_MS=300_000;
function recognitionProgress(started: number, signal: AbortSignal, onProgress: (message: string) => void, model?:string) {
  let stage = '本地检测';
  const emit = () => {if (!signal.aborted) onProgress((model?model+' · ':'')+stage+' · 已用 '+Math.floor((Date.now() - started) / 1000)+' 秒');};
  const timer = setInterval(emit, 1000);
  return {stage(value: string) {stage = value; emit();}, stop() {clearInterval(timer);}};
}
/** 等待也响应取消；即使服务忽略 signal，迟到的响应也只会被丢弃。 */
function recognitionDeadline(job:QuickElementJob,signal:AbortSignal) {
  let timedOut=false;
  const timeoutError=()=>Error('识图已超时（300 秒），已停止；可换模型重试，已有框和描述已保留');
  let onAbort:()=>void;
  const cancelled=new Promise<never>((_,reject)=>{onAbort=()=>reject(timedOut?timeoutError():signal.reason??new DOMException('已停止识图','AbortError'));signal.addEventListener('abort',onAbort,{once:true});});
  const timer=setTimeout(()=>{timedOut=true;stopQuickElements(job);},RECOGNITION_MAX_MS);
  return {wait:<T>(promise:Promise<T>)=>Promise.race([promise,cancelled]),get timedOut(){return timedOut;},stop(){clearTimeout(timer);signal.removeEventListener('abort',onAbort);}};
}
async function sheetCanvas(src: string, signal: AbortSignal) {
  return imageCanvas(src,{signal,contextError:'无法读取总稿像素'});
}
function localParts(src: string, signal: AbortSignal) {
  return runPartsPixelTask({type:'detect',sheet:{src,contextError:'无法读取总稿像素'}},{signal});
}
function localItems(result: ReturnType<typeof detectSheetParts>): QuickElementItem[] {
  return result.parts.map((part, index) => ({id: uid(10), name: `部件 ${index + 1}`, role: 'decoration', description: '',
    box: part.box, fgBox: part.fgBox, selected: true, status: 'idle'}));
}
/** 只缩识图副本；编号用归一化框落到缩图，不改变源总稿、裁片或重绘参考。 */
function recognitionImage(source: HTMLCanvasElement, items?: QuickElementItem[]) {
  const scale = Math.min(1, 1024 / Math.max(source.width, source.height)), canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(source.width * scale)); canvas.height = Math.max(1, Math.round(source.height * scale));
  const ctx = canvas.getContext('2d'); if (!ctx) throw Error('无法绘制识图副本');
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height); ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
  const font = Math.max(14, Math.round(Math.max(canvas.width, canvas.height) * .018));
  ctx.font = `bold ${font}px sans-serif`; ctx.lineWidth = Math.max(2, font / 8); ctx.textBaseline = 'top';
  items?.forEach((item, index) => {
    const b = quickElementPixelBox(item.box, canvas), label = String(index + 1), labelWidth = ctx.measureText(label).width + 8;
    ctx.strokeStyle = '#e22a44'; ctx.strokeRect(b.x, b.y, b.w, b.h);
    const x = Math.min(b.x, Math.max(0, canvas.width - labelWidth)), y = Math.min(b.y, Math.max(0, canvas.height - font - 6));
    ctx.fillStyle = '#e22a44'; ctx.fillRect(x, y, labelWidth, font + 6); ctx.fillStyle = '#fff'; ctx.fillText(label, x + 4, y + 3);
  });
  return canvas.toDataURL('image/jpeg', .85);
}
const semanticFields = '"name":"名称","role":"subject|text|logo|decoration","text":"可读文字原文","appearance":"本件外观","colors":"色彩","shape":"形状","material":"平涂、渐变、网点、描边等","completion":"本件补齐要求","extra":"用户补充，无则留空"';
const semanticRules = '各描述字段简洁，不超过约60字；只描述本件，不写其他件。基于这张未高清化的总稿反推外观与设计，不引入效果图的立体透视。读不清的文字text留空，不猜字。';
function readItemSpec(value: Record<string, unknown>): NonNullable<QuickElementItem['spec']> {
  const raw = value.spec && typeof value.spec === 'object' && !Array.isArray(value.spec) ? value.spec as Record<string, unknown> : value;
  const field = (key: string) => typeof raw[key] === 'string' ? raw[key].trim() : '';
  return {appearance: field('appearance'), colors: field('colors'), shape: field('shape'), material: field('material'),
    text: field('text'), completion: field('completion'), extra: field('extra'), source: 'ai'};
}
function canDescribe(item: QuickElementItem, refreshAI=false) {
  if(item.spec?.source==='user')return false;
  return partDescriptionStale(item)||(refreshAI&&item.spec?.source==='ai')||
    /^部件 \d+(?:＋部件 \d+)*$/.test(item.name)&&(!item.description||item.description.startsWith('作为一件组合素材'));
}
function itemSemantics(item: QuickElementItem, value: Record<string, unknown>): QuickElementItem {
  const spec = {...readItemSpec(value),extra:item.spec?.extra||readItemSpec(value).extra};
  const describedName=typeof value.name==='string'&&value.name.trim()?value.name.trim():item.describedName;
  const renamed=!!item.describedName&&item.name!==item.describedName;
  const next = {...item, spec, describedBox:[...item.box] as QuickElementItem['box'],describedName,
    ...(!renamed&&describedName?{name:describedName}:{}),
    ...(typeof value.role === 'string' && ['subject', 'text', 'logo', 'decoration'].includes(value.role) ? {role: value.role as QuickElementItem['role']} : {}),
    text: spec.text};
  next.description = typeof value.description === 'string' ? value.description.trim() : composeItemPrompt(next);
  return next;
}
function describeItems(items: QuickElementItem[], values: unknown[], targets?:ReadonlySet<string>) {
  const editable=(item:QuickElementItem)=>targets?targets.has(item.id):canDescribe(item);
  // 识别框选的缺席项沿用空 spec；主动命名只写回模型实际返回的件。
  const result = targets?items.slice():items.map(item=>editable(item)&&!item.spec?{...item,spec:readItemSpec({})}:item), seen = new Set<number>();
  for (const value of values) {
    if (!value || typeof value !== 'object' || !('index' in value)) continue;
    const v = value as Record<string, unknown>, index = v.index;
    if (typeof index !== 'number' || !Number.isInteger(index) || index < 1 || index > items.length || seen.has(index)) continue;
    seen.add(index);
    if (editable(items[index - 1])) result[index - 1] = itemSemantics(items[index - 1], v);
  }
  return result;
}
function descriptionSummary(job:QuickElementJob,updated:number) {
  const manual=job.items.filter(i=>i.spec?.source==='user'||!quickElementBoxLocked(job,i)&&!canDescribe(i)&&!i.describedBox&&i.spec?.source!=='ai').length;
  const locked=job.items.filter(i=>i.spec?.source!=='user'&&quickElementBoxLocked(job,i)).length;
  const skipped=job.items.length-updated,fresh=skipped-manual-locked;
  return '已更新 '+updated+' 件，跳过 '+skipped+' 件（手改 '+manual+' / 已锁定 '+locked+(fresh?' / 未过期 '+fresh:'')+'）';
}

/** 视觉模型只给可修改的拆件清单，确认执行前不调用绘画模型。 */
export async function planQuickElements(input: QuickElementJob, onProgress: (message: string) => void) {
  if (!current(input) || tasks.has(input.id)) throw Error('原图已变化或有任务正在运行');
  const card = strictCard('chat', input.recognitionModelId);
  if (!chatCaps(card).vision) throw Error('请选择支持识图的对话模型');
  const gate = budgetGate(estimateCost(card.model, {inTok: 5000, outTok: 2500}), '识别元素拆件清单', {billing: card.protocol === 'codex' ? 'subscription' : undefined});
  if (gate.block) throw Error(gate.block);
  const signal = beginTask(taskId(input), '识别元素拆件清单',{nodeId:input.sourceNodeId,boardId:input.boardId,editor:'quick'}); tasks.add(input.id);
  const unsubscribe = useBoard.subscribe(() => {if (!current(input)) stopQuickElements(input);});
  const started = Date.now();
  const progress = recognitionProgress(started, signal, onProgress,card.model),deadline=recognitionDeadline(input,signal);
  let failure:string|undefined;
  try {
    progress.stage('本地检测');
    const detected = await deadline.wait(localParts(input.sourceSrc, signal)), canvas = await deadline.wait(sheetCanvas(input.sourceSrc, signal));
    signal.throwIfAborted();
    const local = detected.uniform && detected.parts.length > 0 && !partsDetectionSuspicious(detected.parts) ? localItems(detected) : undefined;
    const reference = recognitionImage(canvas, local);
    progress.stage('上传识别'); signal.throwIfAborted();
    if (!current(input)) throw Error('原图已变化，未提交识图请求');
    const response = await deadline.wait(chatStream(card, [{role: 'user', images: [reference], text: local ?
      `总稿已本地框选，仅为1至${local.length}号构件命名和反推描述词，保持编号与范围。用户要求：${input.requirements}` :
      `规划此图的独立素材并逐件反推描述词。用户拆件要求：${input.requirements || '标题、主体、边框与主要装饰分别列出，完整对象优先。'}`}],
    {signal, system: local ? `只返回JSON：{"elements":[{"index":1,${semanticFields}}]}。index必须为图内现有整数编号，每号一次，最多48项。不返回或调整坐标框。${semanticRules}` :
      `只返回JSON：{"elements":[{${semanticFields},"box":[x,y,w,h]}]}。坐标全部归一化0..1，最多48项。按用户要求组合装饰，不把每片叶子强制拆开。背景不要列；框完整包住元素。不拆主体表面的标签、纹理和高光。${semanticRules}`}));
    progress.stage('解析');
    signal.throwIfAborted(); if (!current(input)) throw Error('原图已变化，识别结果未写回');
    const raw = parseJsonLoose(response.text) as {elements?: unknown[]} | null;
    if (!Array.isArray(raw?.elements)) throw Error('识图结果格式无效，请重试');
    const items: QuickElementItem[] = local ? describeItems(local, raw.elements) : raw.elements.flatMap(value => {
      if (!value || typeof value !== 'object' || !('box' in value) || !Array.isArray(value.box) || value.box.length !== 4) return [];
      const v = value as Record<string, unknown>;
      const [x, y, w, h] = value.box.map(Number);
      if (![x, y, w, h].every(Number.isFinite) || x < 0 || y < 0 || x >= 1 || y >= 1 || w <= 0 || h <= 0) return [];
      return [itemSemantics({id: uid(10), name: '待确认元素', role: 'decoration', description: '',
        box: [x, y, Math.min(w, 1 - x), Math.min(h, 1 - y)], selected: true, status: 'idle'}, v)];
    }).slice(0, 48);
    if (!items.length) throw Error('没有有效拆件清单，可换识图模型或手动添加');
    // 最终写回会推进草稿版本；停止监听，避免将本任务的写回误判为外部修改。
    unsubscribe();
    useUsage.getState().record(card, {ok: true, durMs: Date.now() - started});
    const job: QuickElementJob = {...input, items:preserveQuickElementBoxes(input,items), detection: 'ai', planError: undefined, revision: input.revision + 1}; save(job); return job;
  } catch (error) {
    failure=errMsg(error);
    unsubscribe();
    if (current(input, false)) save({...input, revision: input.revision + 1, planError: signal.aborted&&!deadline.timedOut ? undefined : errMsg(error).slice(0, 500)});
    if (!signal.aborted) useUsage.getState().record(card, {ok: false, durMs: Date.now() - started});
    throw error;
  } finally {deadline.stop();progress.stop(); unsubscribe(); tasks.delete(input.id); endTask(taskId(input),signal,{error:failure});}
}

/** 纯本地框选不调用模型，也不收录裁片节点。 */
export async function detectQuickElementsLocal(input: QuickElementJob, onProgress: (message: string) => void) {
  if (!current(input) || tasks.has(input.id)) throw Error('原图已变化或有任务正在运行');
  const signal = beginTask(taskId(input), '本地检测部件范围', {nodeId: input.sourceNodeId, boardId: input.boardId, editor: 'quick'}); tasks.add(input.id);
  const unsubscribe = useBoard.subscribe(() => {if (!current(input)) stopQuickElements(input);});
  let failure: string | undefined;
  const progress = recognitionProgress(Date.now(), signal, onProgress);
  try {
    progress.stage('本地检测');
    const result = await localParts(input.sourceSrc, signal);
    if (!result.uniform) throw Error(`${result.reason}，请改用 AI 识别或手动添加`);
    if (!result.parts.length) throw Error('没有检测到有效部件，请改用 AI 识别或手动添加');
    if (result.diagnostics.warnings.length) progress.stage(`本地检测：${result.diagnostics.warnings.join('；')}`);
    signal.throwIfAborted(); if (!current(input)) throw Error('原图已变化，检测结果未写回');
    const items = preserveQuickElementBoxes(input,localItems(result));
    unsubscribe();
    const job: QuickElementJob = {...input, items, detection: 'local', planError: undefined, revision: input.revision + 1}; save(job); return job;
  } catch (error) {
    failure = errMsg(error); unsubscribe();
    if (current(input)) save({...input, revision: input.revision + 1, planError: signal.aborted ? undefined : failure.slice(0, 500)});
    throw error;
  } finally {progress.stop(); unsubscribe(); tasks.delete(input.id); endTask(taskId(input), signal, {error: failure});}
}

/** AI只补充语义，编号和用户已调整的框始终由本地清单决定。 */
export async function describeQuickElements(input: QuickElementJob, onProgress: (message: string) => void) {
  if (!current(input) || tasks.has(input.id)) throw Error('原图已变化或有任务正在运行');
  if (!input.items.length) throw Error('请先框选或添加部件');
  // 默认名或过期件优先；没有待补件时，主动点击刷新全部可修改的 AI 描述。
  const editable=input.items.filter(i=>i.spec?.source!=='user'&&!quickElementBoxLocked(input,i));
  const refreshAI=!editable.some(i=>canDescribe(i)),targets=new Set(editable.filter(i=>canDescribe(i,refreshAI)).map(i=>i.id));
  if(!targets.size){onProgress(descriptionSummary(input,0));return input;}
  const card = strictCard('chat', input.recognitionModelId);
  if (!chatCaps(card).vision) throw Error('请选择支持识图的对话模型');
  const gate = budgetGate(estimateCost(card.model, {inTok: 5000, outTok: 2500}), '为部件命名与描述', {billing: card.protocol === 'codex' ? 'subscription' : undefined});
  if (gate.block) throw Error(gate.block);
  const signal = beginTask(taskId(input), '为部件命名与描述', {nodeId: input.sourceNodeId, boardId: input.boardId, editor: 'quick'}); tasks.add(input.id);
  const unsubscribe = useBoard.subscribe(() => {if (!current(input)) stopQuickElements(input);});
  const started = Date.now(); let failure: string | undefined;
  const progress = recognitionProgress(started, signal, onProgress,card.model),deadline=recognitionDeadline(input,signal);
  try {
    progress.stage('本地检测：绘制编号');
    const canvas = await deadline.wait(sheetCanvas(input.sourceSrc, signal)), reference = recognitionImage(canvas), numbered = recognitionImage(canvas, input.items);
    signal.throwIfAborted(); if (!current(input)) throw Error('原图已变化，未提交命名请求');
    progress.stage('上传识别'); signal.throwIfAborted();
    const response = await deadline.wait(chatStream(card, [{role: 'user', images: [reference, numbered],
      text: `图1是总稿，图2是同一总稿的编号框。仅描述1至${input.items.length}号框的本件。用户要求：${input.requirements}`}],
    {signal, system: `只返回JSON：{"elements":[{"index":1,${semanticFields}}]}。index必须为图2内现有整数编号，每号一次，最多48项。不返回或调整坐标框。${semanticRules}`}));
    progress.stage('解析');
    signal.throwIfAborted(); if (!current(input)) throw Error('原图已变化，命名结果未写回');
    const raw = parseJsonLoose(response.text) as {elements?: Array<Record<string, unknown>>} | null;
    if (!Array.isArray(raw?.elements)) throw Error('命名结果格式无效，请重试');
    const items = describeItems(input.items, raw.elements,targets),updated=items.filter((item,n)=>item!==input.items[n]).length;
    if(updated!==targets.size)throw Error('命名结果缺少 '+(targets.size-updated)+' 件，已有描述已保留，请重试');
    unsubscribe();
    useUsage.getState().record(card, {ok: true, durMs: Date.now() - started});
    const job = {...input, items, planError: undefined, revision: input.revision + 1}; save(job); onProgress(descriptionSummary(input,updated)); return job;
  } catch (error) {
    failure = errMsg(error); unsubscribe();
    if (current(input)) save({...input, revision: input.revision + 1, planError: signal.aborted&&!deadline.timedOut ? undefined : failure.slice(0, 500)});
    if (!signal.aborted) useUsage.getState().record(card, {ok: false, durMs: Date.now() - started});
    throw error;
  } finally {deadline.stop();progress.stop(); unsubscribe(); tasks.delete(input.id); endTask(taskId(input), signal, {error: failure});}
}

export function quoteQuickElements(job: QuickElementJob, ids?: string[], failuresOnly = false) {
  const items = quickElementTargets(job, ids, failuresOnly);
  if (!items.length) throw Error(failuresOnly ? '没有需要重试的件' : '请勾选需要处理的元素');
  const textOnly=items.filter(item=>quickElementTextOnly(item,job));
  const cards = new Map(items.filter(item=>!quickElementTextOnly(item,job)).map(item => {
    const key = {...job.config, ...item.config}.modelId;
    const unavailable = partsComfyUnavailable(key); if (unavailable) throw Error(unavailable);
    if (parsePartsComfyKey(key)) {
      return [item.id, partsRedrawCard(key)] as const;
    }
    return [item.id, strictCard('image', key)] as const;
  }));
  const cost = [...cards.values()].reduce((total, card) => total + (parsePartsComfyKey(card.id) ? 0 : estimateCost(card.model, {images: 1})), 0);
  return {ids: items.map(i => i.id), cards, cost, revision: job.revision,
    models: [...new Set([...cards.values()].map(c => parsePartsComfyKey(c.id) ? c.model : `${c.name} · ${c.model}`)),...(textOnly.length?[`${textOnly.length} 件纯文字，不调用模型（¥0）`]:[])]};
}

async function inspectResult(job: QuickElementJob, item: QuickElementItem, src: string, rawSrc: string,
  method: QuickElementResult['method'], requestedSize?: string, requestedResolution?: string, model?: string, background?: SheetBackground, signal?:AbortSignal, inspected?:PixelInspection): Promise<QuickElementResult> {
  let width: number, height: number, alpha: QuickElementResult['alpha'], maskHint: QuickElementResult['maskHint'];
  try {
    ({width,height,alpha,maskHint}=inspected??await runPartsPixelTask({type:'inspect',image:{src,sizeError:'原始素材已保留，但超过8192像素或2400万像素的检查范围'},background},{signal}));
    if(width*height>24_000_000||Math.max(width,height)>8192)throw Error('原始素材已保留，但超过8192像素或2400万像素的检查范围');
  } catch (error) { throw Error(`读取结果像素失败：${errMsg(error).slice(0, 450)}`); }
  const config = {...job.config, ...item.config};
  // 核验协议实际发送的像素；绝不插值填大画板冒充达标。
  const meetsTarget = quickElementMeetsSize({w: width, h: height}, requestedSize, config.resolution,
    {w: item.box[2] * job.sourceSize.width, h: item.box[3] * job.sourceSize.height});
  const notice = meetsTarget ? undefined : `目标 ${requestedSize ?? config.resolution}，实际 ${width}×${height}。可更换模型、连接超清放大，或明确接受当前像素。`;
  return {src, rawSrc, width, height, alpha, maskHint, method, model, requestedSize, requestedResolution, meetsTarget, notice,
    inputFingerprint: quickElementFingerprint(job, item)};
}

export async function runQuickElements(input: QuickElementJob, ids: string[], action: 'crop' | 'redraw' | 'clean',
  onProgress: (message: string) => void, quote?: ReturnType<typeof quoteQuickElements>, strict?:QuickElementsStrictOptions) {
  strict?.signal?.throwIfAborted();strict?.assertCurrent();
  if (!current(input) || quickElementsBusy(input.id)) throw Error('请等待当前任务结束');
  const selected = quickElementTargets(input, ids);
  if (!selected.length) throw Error('请选择至少一个元素');
  const skip = (i: QuickElementItem) => i.result?.method==='text-only'&&quickElementTextOnly(i,input)||(i.mask?.mode ?? 'auto') === 'auto' && i.result?.alpha.kind === 'transparent';
  const skipped = action === 'clean' ? selected.filter(skip).length : 0;
  const targets = action === 'clean' ? selected.filter(i => i.result && !skip(i)) : selected;
  const counts = {auto:0,none:0,shape:0}, summary = () => `自动 ${counts.auto} 件 · 不抠底 ${counts.none} 件 · 形状 ${counts.shape} 件 · 跳过已透明 ${skipped} 件`;
  if (!targets.length) {onProgress(summary()); return input;}
  if (action === 'redraw' && (!quote || quote.revision !== input.revision || targets.some(i => !quote.ids.includes(i.id)||!quickElementTextOnly(i,input)&&!quote.cards.has(i.id))))
    throw Error('请按当前清单重新确认批量重绘');
  if (action === 'redraw' && [...quote!.cards.values()].some(c => !parsePartsComfyKey(c.id))) {
    const cloudCards = [...quote!.cards.values()].filter(c => !parsePartsComfyKey(c.id));
    const gate = budgetGate(quote!.cost, '元素批量重绘', {skipPerRunCap: true, billing: cloudCards.every(c => c.protocol === 'codex') ? 'subscription' : undefined});
    if (gate.block) throw Error(gate.block);
  }
  if(strict&&action==='redraw'&&[...quote!.cards.values()].some(c=>parsePartsComfyKey(c.id)))throw Error('助手拆件重绘只通过已确认的绘画模型提交，未运行其他模板');
  let job = input, strictFailure:unknown;
  const signal = beginTask(taskId(input), '元素快速拆件',{nodeId:input.sourceNodeId,boardId:input.boardId,editor:'quick',percent:0}); tasks.add(input.id);
  const unsubscribe = useBoard.subscribe(() => {if (!current(job)) stopQuickElements(job);});
  const stopFromParent=()=>stopQuickElements(input);strict?.signal?.addEventListener('abort',stopFromParent,{once:true});
  if(strict?.signal?.aborted)stopFromParent();
  const attempt = uid(10);
  const releasePixels=retainPartsPixelSheet(input.sourceSrc);
  let failure:string|undefined;
  const textUpdates=new Map<string,QuickElementItem['textConversion']>();
  const completed=new Set<string>(),phases=new Map<string,string>();
  const showProgress=()=>{
    if(signal.aborted)return;
    const counts=new Map<string,number>();for(const phase of phases.values())counts.set(phase,(counts.get(phase)??0)+1);
    const progress=`${action==='redraw'?'重绘':action==='crop'?'提取':'应用蒙版'} ${completed.size}/${targets.length}`+[...counts].map(([stage,n])=>` · ${stage} ${n} 件`).join('');
    updateTask(taskId(input),{progress,percent:Math.round(completed.size/targets.length*100)},signal);onProgress(progress);
  };
  const commit = (id: string, status: QuickElementItem['status'], result?: QuickElementResult, error?: unknown) => {
    if(strict&&status==='failed')strictFailure??=error??Error('拆件处理未完成');
    if (!current(job, false)) return;
    job = {...job, revision: job.revision + 1, items: job.items.map(item => item.id !== id ? item : {...item, status,
      ...(textUpdates.has(id)?{textConversion:textUpdates.get(id)}:{}),
      ...(action==='redraw'&&status==='done'&&result?{boxUnlocked:undefined}:{}),
      error: error ? errMsg(error).slice(0, 500) : undefined, ...(result ? {result, previousResults: item.result ? [...(item.previousResults ?? []), item.result].slice(-8) : item.previousResults} : {})})};
    save(job);
    if(status==='done'||status==='failed'){
      completed.add(id);
      phases.delete(id);showProgress();
    }
  };
  try {
    const modelRedraw=action==='redraw'&&targets.some(i=>!quickElementTextOnly(i,input));
    const reference = modelRedraw ? await assetToDataUrl(input.sourceSrc) : '';
    const withOrigin = modelRedraw && !!input.origin && input.useOriginRef !== false;
    let originReference = '', originError = '';
    if (withOrigin) {
      try {
        originReference = await assetToDataUrl(input.origin!.src);
        // data URL同样核验可解码，避免将损坏参考交给模型或静默省略。
        await loadImg(originReference);
      } catch {originError = '原效果图无法读取，可关闭『附原效果图参考』后重试';}
    }
    signal.throwIfAborted();
    const sheet = {src:input.sourceSrc,contextError:'无法读取总稿像素'},detected = await localParts(input.sourceSrc, signal);
    const background = detected?.uniform ? detected.background : null;
    signal.throwIfAborted();
    await runQuickQueue(targets.map(i => i.id), signal, async id => {
      if(strict)signal.throwIfAborted();if(strictFailure)throw strictFailure;strict?.signal?.throwIfAborted();strict?.assertCurrent();
      const item = targets.find(i => i.id === id)!, config = {...input.config, ...item.config};
      const startedItem=Date.now(),timings={preprocessMs:0,modelMs:0,checkMs:0,removeTextMs:0};
      const phase=(stage:string)=>{if(signal.aborted)return;phases.set(id,stage);showProgress();};
      const local=async<T>(key:'preprocessMs'|'checkMs'|'removeTextMs',stage:string,work:()=>Promise<T>)=>{
        phase('等待'+stage);return withQuickLocalTask(signal,async()=>{phase(stage);const start=Date.now();try{return await work();}finally{timings[key]+=Date.now()-start;}});
      };
      phase('预处理');
      signal.throwIfAborted();
      if(action==='redraw'&&quickElementTextOnly(item,input)){
        const crop=quickElementPixelBox(item.box,input.sourceSize),empty=await local('preprocessMs','原生文字',()=>runPartsPixelTask({type:'textEmpty',width:crop.w,height:crop.h},{signal}));
        const src=await storeImage(input,empty.png,`${item.name} 原生文字`,`${attempt}:${id}:text-only`);signal.throwIfAborted();
        onProgress('纯文字，无需重绘：'+item.name);
        return {src,rawSrc:src,width:crop.w,height:crop.h,alpha:{kind:'empty',transparentFraction:1,visibleFraction:0,message:'纯文字，无需重绘'},method:'text-only',meetsTarget:true,inputFingerprint:quickElementFingerprint(input,item),notice:'纯文字，无需重绘；仅输出原生文字层',timings:{...timings,totalMs:Date.now()-startedItem}} as QuickElementResult;
      }
      if (originError) throw Error(originError);
      if (action === 'clean') {
        if (!item.result || item.result.inputFingerprint !== quickElementFingerprint(input, item)) throw Error('请先生成或提取当前元素');
        if(item.result.method==='text-only'&&quickElementTextOnly(item,input))return item.result;
        const mask = normalizePartMask(item.mask), previous = item.result;
        // 不抠底同样走像素处理：透明原始图需按总稿或组装底色铺成不透明。
        const cleaned=await runPartsPixelTask({type:'mask',image:{src:previous.rawSrc},sheet,item:{box:item.box},mask,background,assemblyBackgroundColor:input.assembly?.backgroundColor},{signal});
        const notice=cleaned.notice,inspected=cleaned;
        signal.throwIfAborted();
        const src = await storeImage(input, cleaned.png, `${item.name} 蒙版候选`, `${attempt}:${id}:${mask.mode === 'auto' ? 'clean' : 'mask'}`);
        const result = await inspectResult(input, item, src, previous.rawSrc, previous.method, previous.requestedSize, previous.requestedResolution, previous.model, background,signal,inspected);
        counts[mask.mode === 'auto' ? 'auto' : mask.mode === 'none' ? 'none' : 'shape']++;
        return {...result, timings:previous.timings, mask, inputFingerprint:previous.inputFingerprint, notice: [result.notice, notice].filter(Boolean).join('；') || undefined};
      }
      const crop = quickElementPixelBox(item.box, input.sourceSize);
      const prepared=await local('preprocessMs','预处理',()=>runPartsPixelTask({type:'crop',sheet,box:item.box},{signal})),cropSrc=prepared.png;
      signal.throwIfAborted();
      if (action === 'crop') {
        const src = await storeImage(input, cropSrc, `${item.name} 原像素提取`, `${attempt}:${id}:crop`);
        return inspectResult(input, item, src, src, 'crop', config.resolution === 'original' ? `${crop.w}x${crop.h}` : undefined, undefined, undefined, background,signal);
      }
      const card = quote!.cards.get(id)!;
      const comfy = !!parsePartsComfyKey(card.id);
      if (!comfy) {
        const gate = budgetGate(estimateCost(card.model, {images: 1}), '重绘一件元素', {billing: card.protocol === 'codex' ? 'subscription' : undefined});
        if (gate.block) throw Error(gate.block);
      }
      // 裁片是总稿原像素；在实际裁片的半开范围扫描，避免浮点ceil多读邻列而改变比例。
      const referenceBounds = prepared.reference ?? undefined;
      const mask=normalizePartMask(item.mask),redrawBackground=partRedrawBackground(card,mask,prepared.colors);
      const referenceText=await local('preprocessMs','预处理',()=>partTextReference(input,item,cropSrc,signal));signal.throwIfAborted();
      if(item.textMode==='editable'&&item.textConversion?.texts.length&&!referenceText.preprocessed)throw Error('文字区域标注未完成：'+(referenceText.reason||'请校准文字框'));
      const req = quickElementRequest(card, config, item, input.sourceSize, {withOrigin, referenceBounds,background:redrawBackground,textPreprocessed:referenceText.preprocessed});
      if(item.textMode==='editable')req.prompt=req.prompt.replace(/^[^\n]+/,'只重绘本件。图1是原图裁片（含文字），图2是同一裁片的半透明文字区域标注，用于定位需要删除的文字。');
      phase('等待模型');
      const release = await acquireSlot(signal), started = Date.now(); let received = false;
      phase('模型请求');
      let results:string[];
      let sent: {requestedSize?: string; requestedResolution?: string} = {};
      try {
        const prompt = `${req.prompt}\n整体拆件要求：${partPromptWithoutCopy(item,input.requirements)}`;
        const references = item.textMode==='editable'?[cropSrc,referenceText.src,...(withOrigin?[originReference]:[])]:withOrigin?[reference,cropSrc,originReference]:[reference,cropSrc];
        const request={...req,prompt,refImages:references,signal,...(strict?{singleSubmit:true}:{}),onRequestSpec:(value:{requestedSize?:string;requestedResolution?:string})=>{sent=value;}};
        results = strict ? await strict.generate(card,request,id) : comfy ? await runPartsComfy(card.id, prompt, references, req.size, signal, onProgress) :
          await generateImage(card,request);
        if (!results[0]) throw Error('模型未返回元素素材');
        received = true; if (!comfy&&!strict) useUsage.getState().record(card, {ok: true, images: results.length, durMs: Date.now() - started});
      } catch (error) {
        if (!received && !comfy&&!strict) useUsage.getState().record(card, {ok: false, durMs: Date.now() - started});
        throw error;
      } finally {timings.modelMs=Date.now()-started;release();}
      // 模型槽到此释放；下载、像素处理与 OCR/LaMa 只占本地限流。
      // 即使切画布/换图，在途付费结果仍入原画布资产；停止后不会写成成功项。
      const rawSrc = await storeImage(input, results[0], `${item.name} 模型原始素材`, `${attempt}:${id}:raw`, req.prompt, card.model);
      signal.throwIfAborted();
      return local('checkMs','复检',async()=>{
        let result = await inspectResult(input, item, rawSrc, rawSrc, 'redraw', sent.requestedSize ?? req.size, sent.requestedResolution, card.model, background,signal);
        if(mask.mode==='none'||result.alpha.kind==='opaque'||result.alpha.kind==='soft-only'){
          try {
            const cleaned=await runPartsPixelTask({type:'mask',image:{src:rawSrc},sheet,item:{box:item.box},mask,background,keyColor:redrawBackground.keyColor,assemblyBackgroundColor:input.assembly?.backgroundColor},{signal});
            signal.throwIfAborted();
            const src=await storeImage(input,cleaned.png,`${item.name} 本地蒙版`,`${attempt}:${id}:redraw-mask`);
            const masked=await inspectResult(input,item,src,rawSrc,'redraw',sent.requestedSize??req.size,sent.requestedResolution,card.model,background,signal,cleaned);
            result={...masked,mask,notice:[masked.notice,cleaned.notice].filter(Boolean).join('；')||undefined};
          } catch(error) {
            signal.throwIfAborted();
            result.notice=[result.notice,`本地蒙版未完成，模型原始结果已保留：${errMsg(error).slice(0,300)}`].filter(Boolean).join('；');
          }
        }
        if (sent.requestedSize && sent.requestedSize !== req.size) result.notice = `通道实际采用 ${sent.requestedSize}；${result.notice ?? `返回 ${result.width}×${result.height}，请核对内容。`}`;
        if(item.textMode==='editable')result.textRemoval={method:'model-regions',extraCalls:0,modelId:comfy?card.id:modelKey(splitModelKey(card.id).pid!,card.model),coverage:referenceText.maskCoverage,message:'图1原始裁片 · 图2标出文字区域，保留受保护文字'};
        const conversion=item.textConversion;
        const textItem={...item,result,...(conversion&&conversion.source!=='sheet'?{textConversion:{...conversion,baseSrc:result.src,candidate:undefined,rendered:undefined}}:{textConversion:conversion?{...conversion,candidate:undefined,rendered:undefined}:undefined})};
        let scan:PartResultOcr|undefined;
        const checked=await checkPartResultText(textItem,result,signal,value=>{scan=value;});
        let cleaned:QuickElementItem={...textItem,result:checked};
        if(checked.textResiduals?.length){
          phase('去字');const start=Date.now();
          try{cleaned=await autoCleanPartText(cleaned,signal,()=>signal.throwIfAborted(),scan,{card,onProgress:phase,...(strict?{policy:'local' as const}:{})});}
          finally{const elapsed=Date.now()-start;timings.removeTextMs+=elapsed;timings.checkMs-=elapsed;}
        }
        if(cleaned.textConversion)textUpdates.set(id,cleaned.textConversion);
        // local 的 finally 尚未累加当前复检区间，故在返回对象上保留同一计时引用。
        return {...cleaned.result!,timings:Object.assign(timings,{totalMs:Date.now()-startedItem})};
      });
    }, commit,strict?1:undefined);
    if(strict)signal.throwIfAborted();if(strictFailure)throw strictFailure;strict?.signal?.throwIfAborted();strict?.assertCurrent();
    if (action === 'clean') onProgress(summary());
    return job;
  } catch(error){failure=errMsg(error);throw error;}
  finally {strict?.signal?.removeEventListener('abort',stopFromParent);releasePixels();unsubscribe(); tasks.delete(input.id); endTask(taskId(input),signal,{error:failure||job.items.filter(i=>targets.some(t=>t.id===i.id)&&i.status==='failed').map(i=>`${i.name}：${i.error||'处理失败'}`).join('；')||undefined});}
}

export async function applyQuickElementMask(input: QuickElementJob, id: string, png: string) {
  const item = input.items.find(i => i.id === id);
  if (!item?.result || !current(input) || tasks.has(input.id) || item.result.inputFingerprint !== quickElementFingerprint(input, item)) throw Error('图层或原图已变化，请重新打开蒙版');
  const previous = item.result;
  const image = await loadImg(png);
  if (image.naturalWidth !== previous.width || image.naturalHeight !== previous.height) throw Error('蒙版必须保持素材原始像素尺寸');
  const src = await storeImage(input, png, `${item.name} 精修透明素材`, `${uid(10)}:${id}:mask`);
  const result = await inspectResult(input, item, src, previous.rawSrc, previous.method, previous.requestedSize, previous.requestedResolution, previous.model);
  if (!current(input)) throw Error('草稿已变化，精修素材仅保留在资产库');
  return editQuickElements(input, {items: input.items.map(i => i.id === id ? {...i, result, previousResults: [...(i.previousResults ?? []), previous].slice(-8)} : i)});
}

export function publishQuickElements(input: QuickElementJob, ids?: string[]) {
  if (!current(input,true) || tasks.has(input.id)) throw Error('请返回原画布，等待任务结束，并使用最新草稿');
  const targets = quickElementTargets(input, ids).filter(i => quickElementReady(input, i));
  if (!targets.length) throw Error('没有就绪的素材，请先重绘至少一件');
  const state = useBoard.getState(), source = locate(input)!;
  const parent = source.parentId ? state.nodes.find(n => n.id === source.parentId) : undefined;
  const position = {x: source.position.x + (parent?.position.x ?? 0), y: source.position.y + (parent?.position.y ?? 0)};
  const items = input.items.map(item => {
    if (!targets.includes(item)) return item;
    const result = item.result!, existing = state.nodes.find(n => n.id === result.publishedNodeId);
    if (existing) return item;
    const index = input.items.indexOf(item);
    const publishedNodeId = state.addNode('image', {x: position.x + 420 + index % 3 * 360, y: position.y + Math.floor(index / 3) * 400},
      {src: result.src, name: item.name, status: 'done', elemMeta: {role: item.role, text: item.text},
        quickElementSource: {sourceNodeId: input.sourceNodeId, itemId: item.id, width: result.width, height: result.height, method: result.method}});
    return {...item, result: {...result, publishedNodeId}};
  });
  return editQuickElements(input, {items});
}

export function connectQuickElementEnhance(input: QuickElementJob, id: string) {
  if (!current(input,true) || tasks.has(input.id)) throw Error('请返回原画布，等待当前任务结束');
  const item = input.items.find(i => i.id === id);
  if (!item || !quickElementReady(input, item)) throw Error('请先获得当前元素的有效素材');
  const state = useBoard.getState(), source = locate(input)!;
  const parent = source.parentId ? state.nodes.find(n => n.id === source.parentId) : undefined;
  const x = source.position.x + (parent?.position.x ?? 0), y = source.position.y + (parent?.position.y ?? 0);
  const imageId = state.addNode('image', {x: x + 420, y: y + 440}, {src: item.result!.src, name: `${item.name} 超分输入`, status: 'done'});
  const enhanceId = state.addNode('enhanceLocal', {x: x + 820, y: y + 440}, {target: '4k', name: `${item.name} 超清放大`});
  state.onConnect({source: imageId, target: enhanceId, sourceHandle: 'out', targetHandle: 'in'});
  return enhanceId;
}

export async function downloadQuickElements(input: QuickElementJob, ids?: string[]) {
  const items = quickElementTargets(input, ids).filter(i => quickElementReady(input, i));
  if (!current(input) || tasks.has(input.id) || !items.length) throw Error('没有就绪的素材，或草稿已变化，请按当前结果下载');
  const {default: JSZip} = await import('jszip'); const zip = new JSZip();
  const manifest = [];
  for (const [index, item] of items.entries()) {
    const r = item.result!, filename = `${String(index + 1).padStart(2, '0')}-${sanitizeFilename(item.name)}.png`;
    zip.file(filename, (await fetchBytes(await imagePng(r.src))).bytes);
    manifest.push({name: item.name, filename, width: r.width, height: r.height, alpha: r.alpha, method: r.method, mask: r.mask ?? normalizePartMask(),
      model: r.model, requestedSize: r.requestedSize, meetsTarget: r.meetsTarget, acceptedLowerResolution: !!r.allowLowerResolution});
  }
  zip.file('素材信息.json', JSON.stringify({sourceSize: input.sourceSize, items: manifest}, null, 2));
  const bytes = await zip.generateAsync({type: 'uint8array'});
  if (!current(input)) throw Error('原图或草稿已变化，请按当前结果重新下载');
  if (isTauri) {
    const {save: saveFile} = await import('@tauri-apps/plugin-dialog');
    const path = await saveFile({defaultPath: 'MOMO元素素材.zip', filters: [{name: '素材包', extensions: ['zip']}]});
    if (path) {const {writeFile} = await import('@tauri-apps/plugin-fs'); await writeFile(path, bytes);}
  } else {
    const url = URL.createObjectURL(new Blob([bytes], {type: 'application/zip'}));
    const link = document.createElement('a'); link.href = url; link.download = 'MOMO元素素材.zip'; link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}
