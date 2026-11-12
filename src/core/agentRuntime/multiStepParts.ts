import type { ImagePixels } from '../imagePixels';
import type { ModelCard, QuickElementJob } from '../types';
import type { ImageGenReq } from '../services/imageGen';
import { agentFingerprint } from './fingerprint';
import { partsCapability } from './derivedCapabilities/parts';

export type AgentPartsGenerateRequest = {prompt:string;refs?:string[];slot:string;[key:string]:unknown};
export type AgentPartsFile = {format:'psd'|'zip';name:string;mime:string;bytes:Uint8Array;width?:number;height?:number};
export type AgentPartsExportFact = {format:'psd'|'zip';path:string;name:string;byteLength:number;sha256:string;readable:boolean;itemCount:number;width:number;height:number};
export type AgentPartsFacts = {selectionConfirmed:boolean;selectedIds:string[];itemCount:number;redrawn:boolean;items:Array<{id:string;width:number;height:number;visiblePixels:number}>;exports:AgentPartsExportFact[]};
export type AgentPartsNative = {
  latest:(job:QuickElementJob)=>QuickElementJob;
  edit:(job:QuickElementJob,patch:Partial<QuickElementJob>)=>QuickElementJob;
  run:typeof import('../quickElements').runQuickElements;
  quote:typeof import('../quickElements').quoteQuickElements;
  prepare:typeof import('../partsAssembly').preparePartsAssembly;
  assemble:typeof import('../partsAssembly').assembleParts;
  file:typeof import('../partsAssembly').exportPartsBytes;
  pixels:(src:string,signal?:AbortSignal)=>Promise<ImagePixels>;
};
type BasePorts = {signal?:AbortSignal;assertCurrent:()=>void;update?:(patch:Record<string,unknown>)=>void};
export type AgentPartsPorts = BasePorts & {
  id:string;source:string;job:QuickElementJob;confirmedSelection:string;skipRedraw:boolean;
  generate:(request:AgentPartsGenerateRequest)=>Promise<{src:string;assetId?:string;w:number;h:number}>;
  /** 宿主须保存后重新读取，不能只返回原传入字节。 */
  persistFile:(file:AgentPartsFile)=>Promise<{path:string;bytes:Uint8Array}>;
  native?:AgentPartsNative;
};
const assertLive = (ports:BasePorts) => { ports.signal?.throwIfAborted();ports.assertCurrent(); };
/** 只包含用户确认的选框与重绘设置，处理进度和结果不影响确认。 */
export function agentPartsSelectionSignature(job:QuickElementJob):string {
  if (!job?.id || !Array.isArray(job.items)) throw Error('拆件任务尚未准备，请先在拆件面板识别并确认框选');
  return agentFingerprint({id:job.id,boardId:job.boardId,sourceNodeId:job.sourceNodeId,sourceSrc:job.sourceSrc,sourceSize:job.sourceSize,requirements:job.requirements,config:job.config,useOriginRef:job.useOriginRef,origin:job.origin,items:job.items.filter(item=>item.selected).map(item=>({id:item.id,name:item.name,role:item.role,box:item.box,description:item.description,text:item.text,spec:item.spec,config:item.config,mask:item.mask,textMode:item.textMode,textConversion:item.textConversion?{mode:item.textConversion.mode,source:item.textConversion.source,sourceSize:item.textConversion.sourceSize,sheetBox:item.textConversion.sheetBox,texts:item.textConversion.texts,ignored:item.textConversion.ignored}:undefined}))});
}
async function nativePorts():Promise<AgentPartsNative> {
  const [quick,assembly,pixels] = await Promise.all([import('../quickElements'),import('../partsAssembly'),import('../imagePixels')]);
  return {latest:quick.latestQuickElements,edit:quick.editQuickElements,run:quick.runQuickElements,quote:quick.quoteQuickElements,prepare:assembly.preparePartsAssembly,assemble:assembly.assembleParts,file:assembly.exportPartsBytes,pixels:(src,signal)=>pixels.readImagePixels(src,{signal})};
}
/** 第一次只做免费检测；返回后由现有用户问题卡等待框选确认。 */
export async function prepareAgentParts(id:string,source:string,ports:BasePorts):Promise<QuickElementJob> {
  assertLive(ports);
  const quick=await import('../quickElements');assertLive(ports);
  let job=await quick.newQuickElements(id,source,ports.signal??new AbortController().signal);assertLive(ports);
  if (!job.items.length) job=await quick.detectQuickElementsLocal(job,message=>ports.update?.({progress:message}));
  assertLive(ports);
  if (!job.items.length) throw Error('没有可确认的部件，请到拆件面板手动框选');
  ports.update?.({quickElementJob:{...job,step:2},agentSummary:`已免费识别 ${job.items.length} 件，请在拆件面板确认框选`,progress:undefined});
  return job;
}
function validateSelection(job:QuickElementJob) {
  if (!job?.config || !Array.isArray(job.items) || !job.sourceSize || ![job.sourceSize.width,job.sourceSize.height].every(value=>Number.isFinite(value)&&value>0)) throw Error('拆件任务或总稿尺寸不可用，请先在拆件面板重新准备');
  const items=job.items.filter(item=>item.selected);
  if (!items.length) throw Error('请至少勾选一个需要处理的部件');
  if (items.length > partsCapability.maxOutputs) throw Error(`拆件数量超过 ${partsCapability.maxOutputs} 件，请分批处理`);
  if (new Set(items.map(item=>item.id)).size!==items.length || items.some(item=>typeof item.id!=='string'||!item.id||!Array.isArray(item.box)||item.box.length!==4||!item.box.every(Number.isFinite)||item.box[0]<0||item.box[1]<0||item.box[2]<=0||item.box[3]<=0||item.box[0]+item.box[2]>1+1e-9||item.box[1]+item.box[3]>1+1e-9)) throw Error('部件编号重复或框选范围无效，请到拆件面板校准');
  return items;
}
/** 保存后的字节必须可解析，ZIP逐个核对PNG并读取内容，PSD读取层结构。 */
export async function agentPartsFileSha256(bytes:Uint8Array):Promise<string> {
  const digest=await crypto.subtle.digest('SHA-256',new Uint8Array(bytes));
  return Array.from(new Uint8Array(digest),value=>value.toString(16).padStart(2,'0')).join('');
}
export async function inspectAgentPartsFile(format:'psd'|'zip',bytes:Uint8Array,expected:{itemCount:number;width:number;height:number;sha256?:string},signal?:AbortSignal,decode?:(bytes:Uint8Array)=>Promise<{width:number;height:number;visiblePixels:number}>):Promise<void> {
  signal?.throwIfAborted();
  if (expected.sha256&&await agentPartsFileSha256(bytes)!==expected.sha256) throw Error('导出文件内容已变化或保存不完整，请恢复原文件后再交付');
  if (format==='psd') {
    const {readPsd}=await import('ag-psd');
    const psd=readPsd(bytes,{useImageData:true,skipThumbnail:true});
    signal?.throwIfAborted();
    if (psd.width!==expected.width || psd.height!==expected.height || !psd.children || psd.children.length<expected.itemCount+1 || psd.imageData?.data.length!==psd.width*psd.height*4) throw Error('PSD 导出尺寸、合成像素或部件图层数量不一致');
    return;
  }
  const {default:JSZip}=await import('jszip'),zip=await JSZip.loadAsync(bytes,{checkCRC32:true});
  signal?.throwIfAborted();
  const manifest=JSON.parse(await zip.file('素材信息.json')?.async('string')??'null');
  if (!manifest || !Array.isArray(manifest.items) || manifest.items.length!==expected.itemCount || manifest.outputSize?.width!==expected.width || manifest.outputSize?.height!==expected.height) throw Error('PNG 素材包的部件数量或总稿尺寸不一致');
  const names=new Set<string>();
  for (const item of manifest.items) {
    signal?.throwIfAborted();
    if (typeof item.filename!=='string'||names.has(item.filename)||!zip.file(item.filename)) throw Error('PNG 素材包缺少部件或文件名重复');
    names.add(item.filename);
    const png=await zip.file(item.filename)!.async('uint8array');
    if (png.length<24||!png.slice(0,8).every((v,i)=>v===[137,80,78,71,13,10,26,10][i])) throw Error('PNG 素材包包含无法读取的部件文件');
    const view=new DataView(png.buffer,png.byteOffset,png.byteLength);
    if (view.getUint32(16)!==item.width || view.getUint32(20)!==item.height || !(item.width>0&&item.height>0)) throw Error('PNG 素材包部件的实际像素尺寸不一致');
    if (decode) {
      const pixels=await decode(png);signal?.throwIfAborted();
      if (pixels.width!==item.width||pixels.height!==item.height||!pixels.visiblePixels) throw Error('PNG 素材包部件没有可读取的有效像素');
    }
  }
  signal?.throwIfAborted();
}
/** 检查结果文件的真实像素，不采用生成时缓存的 Alpha 结论。 */
export async function inspectAgentParts(job:QuickElementJob,files:AgentPartsExportFact[],ports:BasePorts&{native?:AgentPartsNative},redrawn=false):Promise<AgentPartsFacts> {
  const native=ports.native??await nativePorts(),selected=validateSelection(job),items:AgentPartsFacts['items']=[];
  for (const item of selected) {
    assertLive(ports);
    if (item.status!=='done'||!item.result?.src) throw Error(`部件「${item.name}」尚未成功输出`);
    const actual=await native.pixels(item.result.src,ports.signal);assertLive(ports);
    let visiblePixels=0;for(let i=3;i<actual.data.length;i+=4)if(actual.data[i]>0)visiblePixels++;
    if (!actual.width||!actual.height||actual.data.length!==actual.width*actual.height*4||!visiblePixels) throw Error(`部件「${item.name}」没有可见像素，不能交付空白图片`);
    if (actual.width!==item.result.width||actual.height!==item.result.height) throw Error(`部件「${item.name}」像素尺寸与保存结果不一致`);
    items.push({id:item.id,width:actual.width,height:actual.height,visiblePixels});
  }
  return {selectionConfirmed:true,selectedIds:selected.map(item=>item.id),itemCount:selected.length,redrawn,items,exports:files};
}
/** 人工确认后继续原任务；每件付费请求仍由统一图片执行端口提交。 */
export async function runAgentParts(data:Record<string,unknown>,ports:AgentPartsPorts) {
  partsCapability.validate(data);assertLive(ports);
  if (!ports.job?.id) throw Error('拆件任务尚未准备，请先在拆件面板识别并确认框选');
  const native=ports.native??await nativePorts();assertLive(ports);
  let job=native.latest(ports.job);const selected=validateSelection(job),ids=selected.map(item=>item.id);
  if (job.sourceNodeId!==ports.id||job.sourceSrc!==ports.source||!ports.confirmedSelection||agentPartsSelectionSignature(job)!==ports.confirmedSelection) throw Error('拆件框选尚未确认或已变化，请在拆件面板确认后继续');
  const redraw=data.redraw!==false&&!ports.skipRedraw;
  if (redraw&&selected.length>16) throw Error('一次最多重绘 16 件，请在拆件面板分批勾选后确认；没有自动截断清单');
  if (redraw&&job.config.modelId&&job.config.modelId!==data.modelId) throw Error('拆件面板的模型与本次已确认模型不同，请统一模型后重新确认');
  if (redraw&&selected.some(item=>item.config?.modelId&&item.config.modelId!==data.modelId)) throw Error('部件模型与本次已确认模型不同，请统一模型后重新确认');
  const config={...job.config,...(typeof data.modelId==='string'?{modelId:data.modelId}:{}),...(typeof data.resolution==='string'?{resolution:data.resolution as '2K'|'4K'}:{}),...(typeof data.quality==='string'?{quality:data.quality}:{})};
  job=native.edit(job,{config,requirements:typeof data.requirements==='string'?data.requirements:job.requirements,textRepairPolicy:'local',step:3});
  const strict={signal:ports.signal,assertCurrent:ports.assertCurrent,generate:async(_card:ModelCard,request:ImageGenReq,itemId:string)=>{
    assertLive(ports);
    const generated=await ports.generate({...request,prompt:request.prompt,refs:request.refImages,slot:itemId,modelId:data.modelId});
    assertLive(ports);
    if (!generated.src||!(generated.w>0&&generated.h>0)) throw Error('重绘未返回有效图片');
    return [generated.src];
  }};
  job=await native.run(job,ids,redraw?'redraw':'crop',message=>ports.update?.({progress:message}),redraw?native.quote(job,ids):undefined,strict);
  assertLive(ports);
  // 失败结果由原逐件队列保留；不能补跑或把部分成功算成完整交付。
  let facts=await inspectAgentParts(job,[],{...ports,native},redraw);
  const formats=(data.exportFormats??[]) as Array<'psd'|'zip'>,files:AgentPartsExportFact[]=[];
  if (data.assemble===true||formats.length) {
    job=await native.prepare(job,{outputScale:(data.outputScale??2) as 1|2|4});assertLive(ports);
    if (data.assemble===true) {job=await native.assemble(job,{},job);assertLive(ports);}
    for (const format of formats) {
      const file=await native.file(job,format);assertLive(ports);
      const sha256=await agentPartsFileSha256(file.bytes);assertLive(ports);
      const saved=await ports.persistFile(file);assertLive(ports);
      if (typeof saved.path!=='string'||!saved.path.trim()) throw Error('导出文件未能保存到可读取的位置，请检查存储空间');
      const expected={itemCount:facts.itemCount,width:file.width,height:file.height,sha256};
      await inspectAgentPartsFile(format,saved.bytes,expected,ports.signal,async bytes=>{
        let binary='';for(let p=0;p<bytes.length;p+=32768)binary+=String.fromCharCode(...bytes.subarray(p,p+32768));
        const pixels=await native.pixels('data:image/png;base64,'+btoa(binary),ports.signal);assertLive(ports);
        let visiblePixels=0;for(let i=3;i<pixels.data.length;i+=4)if(pixels.data[i]>0)visiblePixels++;
        return {width:pixels.width,height:pixels.height,visiblePixels};
      });assertLive(ports);
      files.push({format,path:saved.path,name:file.name,byteLength:saved.bytes.length,readable:true,...expected});
    }
  }
  facts={...facts,exports:files};
  const report=`Agent 已${redraw?'逐件高清重绘':'免费提取原像素'} ${facts.itemCount} 件${data.assemble===true?'，并原位组装':''}${files.length?`，导出 ${files.map(file=>file.format==='psd'?'分层 PSD':'PNG 素材包').join('、')}并回读检查`:''}`;
  ports.update?.({quickElementJob:job,multiStepFacts:facts,agentSummary:report});
  return {outputs:job.items.filter(item=>ids.includes(item.id)).map(item=>({src:item.result!.src,w:item.result!.width,h:item.result!.height})),facts,files,report,job};
}
