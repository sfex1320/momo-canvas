import type {QuickElementItem} from './types';

type PromptItem = Pick<QuickElementItem,'description'|'spec'> & Partial<Pick<QuickElementItem,'textMode'|'text'|'textConversion'|'box'|'describedBox'>>;
export const DESCRIPTION_STALE_IOU=.9;
/** 旧稿无描述框时只允许主动刷新，不主动提示过期。 */
export function partDescriptionStale(item:Partial<Pick<QuickElementItem,'box'|'describedBox'>>) {
  const a=item.describedBox,b=item.box;if(!a||!b)return false;
  const intersection=Math.max(0,Math.min(a[0]+a[2],b[0]+b[2])-Math.max(a[0],b[0]))*Math.max(0,Math.min(a[1]+a[3],b[1]+b[3])-Math.max(a[1],b[1]));
  const union=a[2]*a[3]+b[2]*b[3]-intersection;
  return union>0&&intersection/union<DESCRIPTION_STALE_IOU;
}
export const partNoTextPrompt='本件不绘制任何文字、字母或数字；原文字所在区域按周围底纹、颜色自然补全，保持版面其余部分不变。';
export const MAX_PART_PRESERVED_COPY=8;
export function partRemoveCopyPrompt(item:PromptItem,preprocessed=false) {
  if(item.textMode!=='editable')return '';
  const texts=[...new Set((item.textConversion?.texts??[]).map(t=>t.confirmedText.trim()).filter(Boolean))];
  const ignored=[...new Set((item.textConversion?.ignored??[]).map(t=>t.text.trim()).filter(Boolean))].slice(0,MAX_PART_PRESERVED_COPY);
  return ['图1的文字只用于定位，不要照画。'+(preprocessed?'图2已做本地去字预处理，按其底板重绘。':'图2可能仍有文字，也要全部去掉。'),'补全原稿背景，把文字全部去掉，留下干净的背景。',texts.length?`必须去掉的全部文字：${texts.map(t=>JSON.stringify(t)).join('、')}。`:'',
    '不绘制这些文字，用周围底纹、渐变和图案自然补全原文字区域，留下干净的底板；文字将由可编辑文字层回填。',ignored.length?`以下内容属于图形的一部分，保留原样：${ignored.map(t=>JSON.stringify(t)).join('、')}。`:''].filter(Boolean).join('\n');
}
/** 原文也可能被 AI 写进外观、名称或整体要求，统一去除所有已知文案。 */
export function partPromptWithoutCopy(item:PromptItem,value:string) {
  if(item.textMode!=='editable')return value;
  const copies=[item.text,item.spec?.text,...(item.textConversion?.texts??[]).flatMap(t=>[t.rawText,t.confirmedText])].filter((s):s is string=>!!s?.trim());
  const fragments=[...new Set(copies.flatMap(s=>[s,...s.split(/\s*[/／|\n；;，,、　]\s*/),...(s.match(/[a-z0-9]+/gi)??[]).filter(word=>word.length>1)]))].filter(s=>s.trim()).sort((a,b)=>b.length-a.length);
  const cleaned=fragments.reduce((s,copy)=>s.replace(new RegExp(copy.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'),'gi'),''),value).trim();
  return /^[\s\p{P}]*$/u.test(cleaned)?'':cleaned;
}

/** 字段顺序固定；无结构化描述的旧件原样沿用 description。 */
export function composeItemPrompt(item: PromptItem): string {
  if(partDescriptionStale(item))return ['只按图2当前框选范围中的可见内容重绘，保持其轮廓、比例和配色，不补回范围外的物件。',
    item.spec?.extra?.trim()?'用户补充：'+partPromptWithoutCopy(item,item.spec.extra.trim()):'',item.textMode==='editable'?partNoTextPrompt:''].filter(Boolean).join('\n');
  if (!item.spec) return item.textMode==='editable'?[partPromptWithoutCopy(item,item.description),partNoTextPrompt].filter(Boolean).join('\n'):item.description;
  const labels = {appearance: '外观', colors: '色彩', shape: '形状', material: '材质', text: '文字原文', completion: '补齐要求', extra: '用户补充'} as const;
  const prompt=(Object.keys(labels) as Array<keyof typeof labels>).flatMap(key => {
    if(item.textMode==='editable'&&key==='text')return [];
    const value = partPromptWithoutCopy(item,item.spec![key]?.trim()??'');
    return value ? [`${labels[key]}：${value}`] : [];
  }).join('\n');
  return item.textMode==='editable'?[prompt,partNoTextPrompt].filter(Boolean).join('\n'):prompt;
}
