import type {AppNode, GroupData, ImageData, QuickElementJob} from './types';
import {useBoard} from './stores/boardStore';
import {nodeMainImage} from './nodeEdit';
import {quickElementsBusy} from './quickElements';
import {quickElementReady} from './quickElementRules';
import {imageFingerprint,keyedForFingerprint} from './imageKey';
import {imagePng} from './imagePixels';
import {runPartsPixelTask,retainPartsPixelSheet} from './partsPixelClient';
import {placementFor, type referenceBoundsFor} from './partsAssemble';
import {layerOutputSize, layerRect} from './layerGeometry';
import {layerGroupForExport} from './elementSplit';
import {composePositionedLayers, layeredPsdBytes, exportPhotoshopTiff, type ExportLayer} from './layering';
import {dataUrlToBytes, isTauri, sanitizeFilename, uid} from './utils';
import {productionPrefs, productionRun} from './productionTools';
import {partBitmapSrc, partTextState, partTextActive, preparePartText} from './partsText';
import {posterFonts} from './services/posterLocal';
import {partMember, readPartVector, buildPartsSvg, type PartVectorRow} from './partsVector';

export type AssemblyOptions = Partial<Pick<NonNullable<QuickElementJob['assembly']>, 'outputScale' | 'background' | 'backgroundColor'>>;
const chosen = (job: QuickElementJob) => job.items.filter(i => i.selected && quickElementReady(job, i));
function guard(job: QuickElementJob) {
  const s = useBoard.getState(), node = s.nodes.find(n => n.id === job.sourceNodeId);
  const latest = (node?.data as ImageData | undefined)?.quickElementJob;
  if (s.activeId !== job.boardId) throw Error('请回到总稿所在画布再组装或导出，不能跨画布操作');
  if (!node || nodeMainImage(node) !== job.sourceSrc || latest?.id !== job.id || latest.revision !== job.revision)
    throw Error('总稿或草稿已变化，请使用当前草稿重试');
  if (quickElementsBusy(job.id)) throw Error('请等待当前拆件任务结束');
}
const configFor = (job: QuickElementJob, opts: AssemblyOptions = {}) => {
  const config = {outputScale: 2 as 1 | 2 | 4, background: 'sampled' as 'sampled' | 'transparent', fingerprint: '', ...job.assembly, ...opts};
  if (![1, 2, 4].includes(config.outputScale)) throw Error('输出倍率只支持1、2或4倍');
  if (!['sampled', 'transparent'].includes(config.background)) throw Error('组装背景无效');
  return config;
};
/** 指纹含顺序、源结果、位置和输出设置；不含组ID或人工名称。 */
export function partsAssemblyFingerprint(job: QuickElementJob) {
  const c = configFor(job);
  return JSON.stringify(keyedForFingerprint([job.sourceSrc, job.sourceSize, chosen(job).map(i => {const placement=i.placement?Object.fromEntries(Object.entries(i.placement).filter(([key])=>key!=='alpha')):undefined;const base=[i.id,i.result?.src,placement],t=partTextState(i);return t?[...base,{baseSrc:t.baseSrc,mode:t.mode,texts:t.texts,candidate:t.candidate}]:base;}), c.outputScale, c.background, c.backgroundColor]));
}
const memberKeys=new WeakMap<object,{id:string;boardId:string;key:unknown}>();
/** 组装订阅不含画布 position；仍感知顺序、内容、文字、矢量有效性及组设置。 */
export function partsAssemblyKey(job:QuickElementJob|undefined) {
  if(!job?.assembly?.groupId)return '';
  const s=useBoard.getState(),id=job.assembly.groupId,group=s.nodes.find(n=>n.id===id),d=group?.data as GroupData|undefined;
  const members=s.nodes.filter(n=>n.parentId===id).map(n=>{
    const hit=memberKeys.get(n.data);if(hit?.id===n.id&&hit.boardId===s.activeId)return hit.key;
    const data=n.data as ImageData,vector=readPartVector(n);
    const key=keyedForFingerprint([n.id,data.partsSource?.sourceNodeId,data.partsSource?.itemId,data.elemMeta?.box,data.posterText,imageFingerprint(data.src),imageFingerprint(vector?.draft.source.src)]);
    memberKeys.set(n.data,{id:n.id,boardId:s.activeId,key});return key;
  });
  return JSON.stringify([s.activeId,group?.type,d?.layerGroup,d?.layerOutputScale,d?.layerCanvasSize,members]);
}
export function partsAssemblyCurrent(job: QuickElementJob) {
  const s = useBoard.getState(), c = job.assembly, items = chosen(job);
  if (s.activeId !== job.boardId || !c?.groupId || !items.length || c.fingerprint !== partsAssemblyFingerprint(job)) return false;
  const group = s.nodes.find(n => n.id === c.groupId && n.type === 'group'), data = group?.data as GroupData | undefined;
  if (!data?.layerGroup || data.layerOutputScale !== c.outputScale || data.layerCanvasSize?.width !== job.sourceSize.width || data.layerCanvasSize.height !== job.sourceSize.height) return false;
  const members = s.nodes.filter(n => n.parentId === c.groupId);
  const expected = [...(c.background === 'sampled' ? [{id:'__background__',src:undefined,box:undefined,text:undefined}] : []),
    ...items.flatMap(item => [{id:item.id,src:partBitmapSrc(item),box:item.placement?.box,text:undefined as import('./types').PosterText|undefined},
      ...(partTextActive(item) ? (partTextState(item)?.rendered??[]).map(r=>({id:item.id+'::text::'+r.text.id,src:r.src,box:r.box,text:r.text})) : [])])];
  return members.length === expected.length && members.every((n, index) => {
    const d = n.data as ImageData, e = expected[index];
    const vector = d.src!==e.src && e.id!=='__background__' && !e.text ? readPartVector(n) : undefined;
    return d.partsSource?.sourceNodeId === job.sourceNodeId && d.partsSource.itemId === e.id &&
      (e.id === '__background__' || ((d.src === e.src || vector?.draft.source.src===e.src) && JSON.stringify(d.elemMeta?.box) === JSON.stringify(e.box) && JSON.stringify(d.posterText)===JSON.stringify(e.text)));
  });
}
function solid(color: string) {
  const c = document.createElement('canvas'); c.width = c.height = 1;
  const ctx = c.getContext('2d')!; ctx.fillStyle = color; ctx.fillRect(0, 0, 1, 1); return c.toDataURL('image/png');
}
/** 只准备像素和放置框，不改变画布；预览与最终组装共用。 */
export async function preparePartsAssembly(job: QuickElementJob, opts: AssemblyOptions = {}) {
  guard(job);
  const targets = chosen(job).filter(i => quickElementReady(job, i));
  if (!targets.length) throw Error('没有可组装的部件，请先勾选并重绘至少一件');
  const releasePixels=retainPartsPixelSheet(job.sourceSrc),controller=new AbortController(),unsubscribe=useBoard.subscribe(()=>{try{guard(job);}catch{controller.abort();}}),signal=controller.signal;
  try {
  const limits={sizeError:'图片超过8192边或2400万像素的组装范围',contextError:'无法读取组装像素'};
  const {detection:sampled,refs}=await runPartsPixelTask({type:'references',sheet:{src:job.sourceSrc,...limits},items:targets.map(i=>({box:i.box,fgBox:i.fgBox}))},{signal});
  const color = Array.isArray(sampled.background) ? `#${sampled.background.map(v => v.toString(16).padStart(2, '0')).join('')}` : '#ffffff';
  const assembly = configFor(job, opts); assembly.backgroundColor = opts.backgroundColor ?? job.assembly?.backgroundColor ?? color;
  if (!/^#[0-9a-f]{6}$/i.test(assembly.backgroundColor)) throw Error('底色必须是有效的六位颜色');
  const items = [],references=new Map<string,ReturnType<typeof referenceBoundsFor>>();
  for (const item of job.items) {
    if (!targets.includes(item)) {items.push(item); continue;}
    const hd = await runPartsPixelTask({type:'bounds',image:{src:item.result!.src,...limits}},{signal}), hdAlpha = hd.alpha;
    const ref = refs[targets.indexOf(item)];
    references.set(item.id,ref);
    const placement = {...placementFor({hdSize: hd, hdAlpha, ref, sheetSize: job.sourceSize, fit: item.placement?.fit ?? 'contain'}),
      alpha: [hdAlpha!.x/hd.width,hdAlpha!.y/hd.height,hdAlpha!.w/hd.width,hdAlpha!.h/hd.height] as [number,number,number,number]};
    items.push({...item, placement: item.placement?.manual ? {...placement, box: item.placement.box, manual: true} : placement});
  }
  const output = layerOutputSize(job.sourceSize.width,job.sourceSize.height,assembly.outputScale);
  const needsText = items.some(i=>i.selected && quickElementReady(job,i) && partTextActive(i));
  const fonts = needsText ? await posterFonts(true) : [];
  for (let n=0;n<items.length;n++) if(items[n].selected && quickElementReady(job,items[n])) items[n]=await preparePartText(items[n],output,fonts,references.get(items[n].id));
  guard(job);
  return {...job, items, assembly};
  }finally{unsubscribe();releasePixels();}
}
export function partsPreviewLayers(job: QuickElementJob): ExportLayer[] {
  const c = configFor(job);
  return [...(c.background === 'sampled' ? [{name: '底色', src: solid(c.backgroundColor ?? '#ffffff'), box: [0, 0, 1, 1] as [number, number, number, number]}] : []),
    ...chosen(job).filter(i => quickElementReady(job, i) && i.placement).flatMap(i => [{name: i.name, src: partBitmapSrc(i), box: i.placement!.box},
      ...(partTextActive(i) ? (partTextState(i)?.rendered??[]).map(r=>({name:'文字 · '+r.text.confirmedText,src:r.src,box:r.box,posterText:r.text})) : [])])];
}
/** 完整结果先在内存准备，再一次快照、同步提交；单件透明组同样支持。 */
export async function assembleParts(input: QuickElementJob, opts: AssemblyOptions = {}): Promise<QuickElementJob> {
  const ready = await preparePartsAssembly(input, opts); guard(input);
  const state = useBoard.getState(), source = state.nodes.find(n => n.id === input.sourceNodeId)!;
  const old = state.nodes.find(n => n.id === input.assembly?.groupId && n.type === 'group');
  if ((old?.data as GroupData | undefined)?.posterJob) throw Error('此组属于海报精修，请重新建立拆件图层组');
  if (old && state.nodes.some(n => n.parentId === old.id && (n.data as ImageData).partsSource?.sourceNodeId !== input.sourceNodeId))
    throw Error('图层组含有手动加入的其他成员，请先移出这些成员再更新，避免覆盖人工内容');
  const groupId = old?.id ?? `n_${uid(8)}`, targets = chosen(ready).filter(i => quickElementReady(ready, i));
  const layers = partsPreviewLayers(ready), ids = [...(ready.assembly.background === 'sampled' ? ['__background__'] : []), ...targets.flatMap(i => [i.id,...(partTextActive(i)?(partTextState(i)?.rendered??[]).map(r=>i.id+'::text::'+r.text.id):[])])];
  const CW = 720, CH = Math.round(CW * input.sourceSize.height / input.sourceSize.width);
  const members: AppNode[] = layers.map((l, index) => {
    const itemId = ids[index], existing = state.nodes.find(n => n.parentId === groupId && (n.data as ImageData).partsSource?.sourceNodeId === input.sourceNodeId && (n.data as ImageData).partsSource?.itemId === itemId);
    const b = l.box!, ratio = b[2] * input.sourceSize.width / (b[3] * input.sourceSize.height), height = Math.max(48, Math.min(420, Math.round(240 / ratio)));
    const item = targets.find(i => i.id === itemId);
    return {...existing, id: existing?.id ?? `n_${uid(8)}`, type: 'image', parentId: groupId, selected: false,
      position: itemId === '__background__' ? {x: 20, y: 56} : {x: Math.round(20 + (b[0] + b[2] / 2) * CW - 120), y: Math.round(56 + (b[1] + b[3] / 2) * CH - height / 2)},
      data: {...existing?.data, src: l.src, status: 'done', name: (existing?.data as ImageData | undefined)?.name ?? l.name,
        posterText: l.posterText, elemMeta: {role: l.posterText ? 'text' : item?.role ?? 'decoration', text: item?.text, box: b}, partsSource: {sourceNodeId: input.sourceNodeId, itemId}}};
  });
  const parent = state.nodes.find(n => n.id === source.parentId);
  const group: AppNode = {...old, id: groupId, type: 'group', selected: true,
    position: old?.position ?? {x: source.position.x + (parent?.position.x ?? 0) + 420, y: source.position.y + (parent?.position.y ?? 0)},
    style: {...old?.style, width: CW + 40, height: CH + 110},
    data: {...old?.data, status: 'idle', layoutMode: 'auto', layerGroup: true, layerOutputScale: ready.assembly.outputScale,
      layerCanvasSize: input.sourceSize, title: (old?.data as GroupData | undefined)?.title ?? `图层组 · ${(source.data as ImageData).name || '拆件总稿'}`}};
  const job: QuickElementJob = {...ready, revision: input.revision + 1, assembly: {...ready.assembly, groupId, fingerprint: partsAssemblyFingerprint(ready)}};
  const removed = new Set(state.nodes.filter(n => n.parentId === groupId && !members.some(m => m.id === n.id)).map(n => n.id));
  const remaining = state.nodes.filter(n => n.id !== groupId && n.parentId !== groupId).map(n => n.id === input.sourceNodeId ? {...n, selected: false, data: {...n.data, quickElementJob: job}} : {...n, selected: false});
  // 新组与更新组都只产生这一个强制快照；不调用逐节点历史接口。
  state.snapshot(true);
  useBoard.setState({nodes: [...remaining, group, ...members], edges: state.edges.filter(e => !removed.has(e.source) && !removed.has(e.target))});
  useBoard.getState().updateData(input.sourceNodeId, {}, {result: true});
  return job;
}
export function focusPartsAssembly(job: QuickElementJob) {
  guard(job); const s = useBoard.getState(), g = s.nodes.find(n => n.id === job.assembly?.groupId);
  if (!g) throw Error('图层组已删除，请重新组装');
  s.onNodesChange(s.nodes.map(n => ({id: n.id, type: 'select' as const, selected: n.id === g.id})));
  const width = Number(g.style?.width ?? 760), height = Number(g.style?.height ?? 600), zoom = Math.min(1, 640 / Math.max(width, height));
  s.setViewport({x: 480 - (g.position.x + width / 2) * zoom, y: 360 - (g.position.y + height / 2) * zoom, zoom});
}
export async function partsExportData(job: QuickElementJob) {
  guard(job); if (!partsAssemblyCurrent(job)) throw Error('组装已过期或被删除，请先重新组装到画布');
  const data = await layerGroupForExport(job.assembly!.groupId!); guard(job);
  if (!data || !partsAssemblyCurrent(job)) throw Error('图层组已变化，请重新组装');
  const members=useBoard.getState().nodes.filter(n=>n.parentId===job.assembly!.groupId);
  const texts=members.flatMap(n=>{const t=(n.data as ImageData).posterText;return t?.mode==='editable'?[t]:[];});
  if(texts.length){
    const fonts=await posterFonts(true);guard(job);
    for(const text of texts)if(!fonts.some(f=>f.postScriptName.toLowerCase()===text.fontPostScriptName.toLowerCase()&&(!text.fontFamily||f.family.toLowerCase()===text.fontFamily.toLowerCase())))throw Error(`文字「${text.confirmedText}」缺少本机字体：${text.fontFamily||text.fontPostScriptName}（${text.fontPostScriptName}）`);
  }
  const layers=data.layers.map((l,index)=>({...l,posterText:(members[index]?.data as ImageData)?.posterText}));
  const factor = Math.min(data.width / job.sourceSize.width, data.height / job.sourceSize.height);
  const w = job.sourceSize.width * factor / data.width, h = job.sourceSize.height * factor / data.height;
  const reference: ExportLayer = {name: '原总稿（参考）', src: job.sourceSrc, hidden: true, box: [(1 - w) / 2, (1 - h) / 2, w, h]};
  return {...data, layers: [reference, ...layers]};
}
function sourceName(job: QuickElementJob) {
  return sanitizeFilename((useBoard.getState().nodes.find(n => n.id === job.sourceNodeId)?.data as ImageData | undefined)?.name || '拆件总稿');
}
export function partsFilename(job: QuickElementJob) {
  const size = layerOutputSize(job.sourceSize.width, job.sourceSize.height, job.assembly?.outputScale ?? 2);
  return `${sourceName(job)}_${size.width}×${size.height}`;
}
async function saveBytes(bytes: Uint8Array, filename: string, extension: string, mime: string) {
  if (isTauri) {
    const {save} = await import('@tauri-apps/plugin-dialog'), {writeFile} = await import('@tauri-apps/plugin-fs');
    const path = await save({defaultPath: filename, filters: [{name: extension.toUpperCase(), extensions: [extension]}]});
    if (!path) throw Error('已取消导出'); await writeFile(path, bytes); return path;
  }
  const url = URL.createObjectURL(new Blob([new Uint8Array(bytes)], {type: mime})), a = document.createElement('a');
  a.href = url; a.download = filename; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000); return filename;
}
/** SVG 与 PDF 共用部件、原生文字、底色及放置坐标。 */
async function partsVectorSvg(job: QuickElementJob, data: {width:number;height:number}, vectors: Map<string, ReturnType<typeof readPartVector>>, options: {includeBitmaps?:boolean;includeBackground?:boolean}) {
  const rows: PartVectorRow[]=[];
  for(const item of chosen(job)) {
    const vector=vectors.get(item.id);
    rows.push({id:item.id,name:item.name,box:item.placement!.box,svg:vector?.svg,bitmap:await imagePng(partBitmapSrc(item))});
    const conversion=partTextState(item);
    if(partTextActive(item))for(const layer of conversion?.rendered??[])
      rows.push({id:item.id+'::text::'+layer.text.id,name:layer.text.confirmedText,box:layer.box,text:layer.text});
  }
  const texts=rows.flatMap(row=>row.text?[row.text]:[]);
  if (!options.includeBitmaps && !texts.length && ![...vectors.values()].some(Boolean)) throw Error('请先矢量化至少一件，或勾选“包含未矢量化部件”');
  return {svg:buildPartsSvg(rows,data,{includeBitmaps:options.includeBitmaps,backgroundColor:options.includeBackground?job.assembly?.backgroundColor:undefined}),texts};
}
export async function exportParts(job: QuickElementJob, format: 'psd' | 'tiff' | 'rgb' | 'cmyk' | 'zip' | 'svg' | 'pdf', dpi = 300, vectorOptions: {includeBitmaps?:boolean;includeBackground?:boolean} = {}) {
  if (format === 'pdf' && !isTauri) throw Error('原位矢量总稿 PDF 仅桌面版支持');
  const data = await partsExportData(job), filename = partsFilename(job);
  const vectors = new Map(chosen(job).map(item=>[item.id,readPartVector(partMember(job,item.id))]));
  const guardVectors=()=>{guard(job);for(const item of chosen(job))if(readPartVector(partMember(job,item.id))?.svg!==vectors.get(item.id)?.svg)throw Error('矢量选择已变化，请重新导出');};
  if (format === 'svg' || format === 'pdf') {
    if (format === 'svg') {
      const {svg}=await partsVectorSvg(job,data,vectors,vectorOptions);guardVectors();
      return saveBytes(new TextEncoder().encode(svg),`${filename}_原位矢量总稿.svg`,'svg','image/svg+xml');
    }
    const {save}=await import('@tauri-apps/plugin-dialog');
    const outPath=await save({defaultPath:`${filename}_原位矢量总稿.pdf`,filters:[{name:'PDF',extensions:['pdf']}]});
    if (!outPath) throw Error('已取消导出');guardVectors();
    const {svg,texts}=await partsVectorSvg(job,data,vectors,vectorOptions);guardVectors();
    if(texts.length){
      const fonts=await posterFonts(true);guardVectors();
      for(const text of texts){const family=text.fontFamily?.trim()||text.fontPostScriptName;
        if(!fonts.some(f=>f.family.toLowerCase()===family.toLowerCase()&&f.postScriptName.toLowerCase()===text.fontPostScriptName.toLowerCase()))throw Error(`文字「${text.confirmedText}」缺少本机字体：${family}（${text.fontPostScriptName}）`);
      }
    }
    const {writeFile,remove}=await import('@tauri-apps/plugin-fs'),{join}=await import('@tauri-apps/api/path');
    const {assetsDir}=await import('./services/assetFiles'),{invoke}=await import('@tauri-apps/api/core');
    const svgPath=await join(await assetsDir(),`.momo_export_${uid()}_svg.bin`);
    try {
      await writeFile(svgPath,new TextEncoder().encode(svg));guardVectors();
      await invoke('parts_vector_pdf',{svgPath,outPath,wMm:data.width/dpi*25.4,hMm:data.height/dpi*25.4,allowEmbeddedImages:!!vectorOptions.includeBitmaps,allowLiveText:texts.length>0});
      return outPath;
    } finally { await remove(svgPath).catch(()=>{}); }
  }
  if (format === 'tiff') { guard(job); return exportPhotoshopTiff(data, dpi); }
  if (format === 'psd') {
    const bytes = await layeredPsdBytes(data, dpi); guard(job);
    return saveBytes(bytes, `${filename}.psd`, 'psd', 'image/vnd.adobe.photoshop');
  }
  if (format === 'zip') {
    const {default: JSZip} = await import('jszip'), zip = new JSZip(), manifest = [];
    for (const [index, item] of chosen(job).entries()) {
      const r = item.result!, name = `${String(index + 1).padStart(2, '0')}-${sanitizeFilename(item.name)}.png`;
      zip.file(name, dataUrlToBytes(await imagePng(partBitmapSrc(item))));
      const vector=vectors.get(item.id),svgName=vector?name.replace(/\.png$/i,'.svg'):undefined;
      if(vector&&svgName)zip.file(svgName,vector.svg);
      const conversion=partTextState(item),textLayers=[];
      let originalFilename: string|undefined;
      if(partTextActive(item)){
        originalFilename=name.replace(/\.png$/i,'_原高清.png');
        zip.file(originalFilename,dataUrlToBytes(await imagePng(r.src)));
        for(const [textIndex,layer]of (conversion?.rendered??[]).entries()){
          const filename=name.replace(/\.png$/i,`_文字${textIndex+1}.png`);zip.file(filename,dataUrlToBytes(layer.src));textLayers.push({filename,box:layer.box,text:layer.text});
        }
      }
      manifest.push({vector:svgName?{filename:svgName,status:'已矢量化'}:{status:'未矢量化'},textConversion:conversion?{mode:conversion.mode,texts:conversion.texts,originalFilename,textLayers}:undefined,name: item.name, filename: name, width: r.width, height: r.height, alpha: r.alpha, mask:r.mask ?? {mode:'auto',inset:0,radius:12,feather:1}, method: r.method, model: r.model, requestedSize: r.requestedSize,
        meetsTarget: r.meetsTarget, acceptedLowerResolution: !!r.allowLowerResolution, placement: {...layerRect(item.placement!.box, data.width, data.height), fit: item.placement!.fit, deviation: item.placement!.deviation, manual: !!item.placement!.manual}});
    }
    zip.file('原总稿.png', dataUrlToBytes(await imagePng(job.sourceSrc))); zip.file('组装合成图.png', dataUrlToBytes(data.composite));
    zip.file('素材信息.json', JSON.stringify({sourceSize: job.sourceSize, outputSize: {width: data.width, height: data.height}, background: job.assembly!.background, backgroundColor: job.assembly!.backgroundColor, items: manifest}, null, 2));
    const bytes = await zip.generateAsync({type: 'uint8array'}); guardVectors();
    return saveBytes(bytes, `${filename}_素材包.zip`, 'zip', 'application/zip');
  }
  if (!isTauri) throw Error('印刷 TIF 仅桌面版可用');
  const {save} = await import('@tauri-apps/plugin-dialog');
  const output = await save({defaultPath: `${filename}_${format.toUpperCase()}.tif`, filters: [{name: '印刷 TIF', extensions: ['tif']}]});
  if (!output) throw Error('已取消导出'); guard(job);
  const image = await composePositionedLayers([{name: '白底', src: solid('#ffffff'), box: [0, 0, 1, 1]}, {name: '合成', src: data.composite, box: [0, 0, 1, 1]}], data.width, data.height);
  if (format === 'cmyk') {
    const prefs = await productionPrefs(); if (!prefs.pythonPath || !prefs.iccPath) throw Error('请先在 设计工具→生产 配置 Python 与 ICC');
    guard(job); await productionRun({op: 'cmyk', image, profile: prefs.iccPath, dpi, output}); return output;
  }
  const {invoke} = await import('@tauri-apps/api/core');
  const {writeFile, remove} = await import('@tauri-apps/plugin-fs');
  const {join} = await import('@tauri-apps/api/path');
  const {assetsDir} = await import('./services/assetFiles');
  const pngPath = await join(await assetsDir(), `.momo_export_${uid()}_png.bin`);
  try {
    await writeFile(pngPath, dataUrlToBytes(image));
    await invoke('layer_export_rgb_tiff', {pngPath, outPath: output, dpi}); return output;
  } finally {
    await remove(pngPath).catch(() => {});
  }
}
