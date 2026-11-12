import { PLANAR_SHEET_RULES } from '../../planarSheetPrompt';
import type { DerivedCapability } from './types';

const fields = ['requirements', 'modelId', 'resolution', 'quality', 'redraw', 'assemble', 'exportFormats', 'outputScale'];
/** 拆件入口只接受平面总稿；需要转平面时先规划普通生图节点。 */
export const partsCapability: DerivedCapability = {
  kind: 'parts', nodeKind: 'imageEdit', multiStage: true, fields,
  fieldSchema(field) {
    if (['requirements', 'modelId'].includes(field)) return {type:'string', maxLength:field === 'modelId' ? 500 : 12000};
    if (field === 'resolution') return {enum:['2K', '4K']};
    if (field === 'quality') return {enum:['auto', 'high', 'medium', 'low']};
    if (field === 'redraw' || field === 'assemble') return {type:'boolean'};
    if (field === 'exportFormats') return {type:'array', maxItems:2, uniqueItems:true, items:{enum:['psd', 'zip']}};
    if (field === 'outputScale') return {enum:[1, 2, 4]};
  },
  validate(data) {
    if (Object.keys(data).some(key => !fields.includes(key))) throw Error('拆件参数包含不支持的字段');
    for (const key of ['requirements', 'modelId']) if (data[key] !== undefined && (typeof data[key] !== 'string' || String(data[key]).length > (key === 'modelId' ? 500 : 12000) || /data:[^;]+;base64,/i.test(String(data[key])))) throw Error(key === 'modelId' ? '拆件模型必须是已配置的模型编号' : '拆件要求过长或包含图片编码');
    if (typeof data.modelId === 'string' && (!data.modelId.trim() || data.modelId.startsWith('comfy-template:'))) throw Error('助手拆件重绘请使用有效的绘画模型编号；ComfyUI 模板请在拆件面板手动运行');
    if (data.resolution !== undefined && (typeof data.resolution !== 'string' || !['2K','4K'].includes(data.resolution))) throw Error('拆件重绘清晰度只支持 2K 或 4K');
    if (data.quality !== undefined && (typeof data.quality !== 'string' || !['auto','high','medium','low'].includes(data.quality))) throw Error('拆件重绘质量请使用自动、高、中或低');
    for (const key of ['redraw','assemble']) if (data[key] !== undefined && typeof data[key] !== 'boolean') throw Error(key === 'redraw' ? '是否重绘必须填写是或否' : '是否组装必须填写是或否');
    if (data.outputScale !== undefined && (typeof data.outputScale !== 'number' || ![1,2,4].includes(data.outputScale))) throw Error('组装输出倍率只支持 1、2 或 4 倍');
    if (data.exportFormats !== undefined && (!Array.isArray(data.exportFormats) || data.exportFormats.length > 2 || data.exportFormats.some(v => !['psd','zip'].includes(v)) || new Set(data.exportFormats).size !== data.exportFormats.length)) throw Error('拆件导出只支持分层 PSD 和 PNG 素材包，格式不能重复');
  },
  source:{media:'image',min:1,max:1,dependencyKinds:['imageGen','comfy','imageEdit','enhanceLocal','parts'],needsDimensions:true},
  requestCount: data => data.redraw === false ? 0 : (data.quickElementJob as {items?:Array<{selected?:boolean}>} | undefined)?.items?.filter(item=>item.selected).length ?? 1,
  costClass:'paid', costClassFor:data => data.redraw === false ? 'free-local' : 'paid',
  assertAvailable() {},
  execute:context => context.original(context.id),
  outputPaths:data => (Array.isArray(data.results) ? data.results : []).filter((v):v is string => typeof v === 'string' && !!v),
  outputChecks(data, actual) {
    const f = actual.partsFacts as import('../multiStepParts').AgentPartsFacts | undefined;
    const requested = Array.isArray(data.exportFormats) ? data.exportFormats : [];
    return [
      {rule:'derived-output',passed:data.status === 'done' && Array.isArray(data.results) && data.results.length === f?.itemCount && data.results.length > 0,evidence:`拆件结果 ${Array.isArray(data.results) ? data.results.length : 0} 件`},
      {rule:'parts-confirmation',passed:f?.selectionConfirmed === true,evidence:f?.selectionConfirmed ? '已按用户确认的框选执行' : '尚未核实用户确认的框选'},
      {rule:'parts-count',passed:!!f && f.itemCount > 0 && f.itemCount === f.selectedIds.length && f.items.length === f.itemCount && new Set(f.selectedIds).size === f.itemCount && f.items.every((item,i) => item.id === f.selectedIds[i]),evidence:`勾选 ${f?.selectedIds.length ?? 0} 件 / 实际 ${f?.itemCount ?? 0} 件`},
      {rule:'parts-pixels',passed:!!f?.items.length && f.items.every(item => item.width > 0 && item.height > 0 && item.visiblePixels > 0),evidence:'逐件重新读取图片像素；空白或无法解码的部件不能交付'},
      {rule:'parts-exports',passed:!!f && requested.length === f.exports.length && requested.every(format => f.exports.some(file => file.format === format && file.readable && file.byteLength > 0 && file.itemCount === f.itemCount)),evidence:requested.length ? `导出 ${f?.exports.length ?? 0}/${requested.length} 份，保存后重新读取并解析` : '本目标未要求导出文件'},
    ];
  },
  requiredChecks:['derived-output','parts-confirmation','parts-count','parts-pixels','parts-exports'],
  engines:['parts'],maxOutputs:128,maxEvidenceAssets:128,maxChecks:1024,outputKind:'image',retainRejectedOutputs:true,
  editActions:{'拆件重绘':true,'重绘元素':true},
  purpose:'从一张平面部件总稿免费建立拆件任务并本地识别框选；请用户到拆件面板确认，选择「已确认」才逐件付费重绘，或「跳过重绘只要框选」免费提取原像素。一次最多重绘16件；可按目标组装和导出分层PSD/PNG素材包。立体效果图需先用imageGen配合平面总稿要求转平面，不绕过图片费用授权。',
  plannerContext:{planarSheetPrompt:PLANAR_SHEET_RULES,sourcePreparation:'若输入是立体效果图，先建imageGen，使用现有平面总稿规则转为单张平面部件总稿，再连接parts；已有平面稿不重复生成。',manualStep:'本地识别后总控提问：请到拆件面板确认框选，选「已确认」或「跳过重绘只要框选」；不能由模型自答。'},
  assetName:'Agent 拆件结果',sectionPattern:/拆件|重绘元素|部件|素材包/u,
};
