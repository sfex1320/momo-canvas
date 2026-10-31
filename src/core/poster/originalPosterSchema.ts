// 从originalPoster.ts真实纯校验逐字抽取；不含renderer/store/服务依赖。
import type { OriginalPosterSpec, OriginalPosterContract } from "../types";
import { posterOutputSize } from "./geometry.ts";
const ID=/^[A-Za-z0-9_-]{1,100}$/, RESERVED_IDS=new Set(['__proto__','prototype','constructor']), SHA=/^[a-f0-9]{64}$/, COLOR=/^#[a-f\d]{6}$/i;
function fail(message:string):never{throw Error(message);}
function object(value:unknown):Record<string,unknown>{
  if(!value||typeof value!=='object'||Array.isArray(value)||![Object.prototype,null].includes(Object.getPrototypeOf(value)))fail('排版字段必须是普通对象');
  return value as Record<string,unknown>;
}
function keys(value:Record<string,unknown>,allowed:string[]){if(Object.keys(value).some(k=>!allowed.includes(k)))fail('排版包含未允许字段');}
function list(value:unknown,max:number,label:string):unknown[]{if(!Array.isArray(value)||!value.length||value.length>max)fail(`${label}数量无效`);return value;}
function id(value:unknown):asserts value is string{if(typeof value!=='string'||!ID.test(value)||RESERVED_IDS.has(value))fail('排版标识无效或命中原型保留键');}
function number(value:unknown,min:number,max:number,label:string):asserts value is number{if(typeof value!=='number'||!Number.isFinite(value)||value<min||value>max)fail(`${label}无效`);}
function text(value:unknown,max:number,label:string):asserts value is string{if(typeof value!=='string'||!value.trim()||value.length>max||/[\u0000-\u0008\u000b-\u001f\u007f]/u.test(value))fail(`${label}为空或含控制字符`);}
function unique(values:string[],label:string){if(new Set(values).size!==values.length)fail(`${label}标识重复`);}
function stable(value:unknown):string{
  if(Array.isArray(value))return `[${value.map(stable).join(',')}]`;
  if(value&&typeof value==='object')return `{${Object.entries(value).sort(([a],[b])=>a.localeCompare(b)).map(([k,v])=>`${JSON.stringify(k)}:${stable(v)}`).join(',')}}`;
  return JSON.stringify(value)??'null';
}
function base(value:unknown,spec:boolean){
  const v=object(value);keys(v,['schemaVersion','fixture','fixtureLabel','requiredCopy','sourceAssets','variants']);
  if(v.schemaVersion!==1||typeof v.fixture!=='boolean')fail('排版合同版本或fixture标识无效');
  if(v.fixture){text(v.fixtureLabel,160,'fixture样稿标识');}else if(v.fixtureLabel!==undefined)fail('非fixture不得携带fixture标识');
  const copies=list(v.requiredCopy,12,'必备文案').map(c=>{const a=object(c);keys(a,['id','text','minFontSizePx']);id(a.id);text(a.text,2000,'必备文案');
    // 本切片不改换行或不可见空白；多行另用显式合同，不能改字后归一化作比较。
    if(/[\r\n\t\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]/u.test(a.text))fail('文案含不支持的换行或不可见字符');
    number(a.minFontSizePx,4,512,'合同字号下限');return a;});
  unique(copies.map(c=>c.id as string),'文案');
  if(v.fixture&&!copies.some(c=>c.text===v.fixtureLabel))fail('fixture样稿标识必须是实际必备文案');
  const assets=list(v.sourceAssets,8,'源资产').map(c=>{const a=object(c);keys(a,['id','role','sha256']);id(a.id);if(typeof a.role!=='string'||!['logo','image'].includes(a.role)||typeof a.sha256!=='string'||!SHA.test(a.sha256))fail('源资产来源或SHA无效');return a;});
  unique(assets.map(a=>a.id as string),'源资产');
  const variants=list(v.variants,8,'尺寸方案').map(c=>{const a=object(c);keys(a,['id','width','height','safePx','bleedPx',...(spec?['elements']:[])]);id(a.id);
    number(a.width,16,8192,'输出尺寸');number(a.height,16,8192,'输出尺寸');if(!Number.isInteger(a.width)||!Number.isInteger(a.height))fail('输出尺寸必须为整数');
    posterOutputSize({posterJob:{outputSize:{width:a.width,height:a.height}}});number(a.safePx,0,Math.min(a.width,a.height)/2-1,'安全区');
    if(!Number.isInteger(a.safePx)||a.bleedPx!==0)fail('本版只允许整数安全区及零出血数字物料');return a;});
  unique(variants.map(a=>a.id as string),'尺寸方案');return {v,copies,assets,variants};
}
function inside(r:{x:number;y:number;width:number;height:number},width:number,height:number,safe:number){
  return r.x>=safe&&r.y>=safe&&r.x+r.width<=width-safe&&r.y+r.height<=height-safe;
}

/** contract 必须来自调用方冻结的真实文案/资产/交付目标，不能采用模型自己改过的合同。 */
export function validateOriginalPosterSpec(value:unknown,contract:OriginalPosterContract):OriginalPosterSpec{
  const actual=base(value,true),expected=base(contract,false);
  const pick=(b:ReturnType<typeof base>)=>({...b.v,variants:b.variants.map(({elements:_,...v})=>v)});
  if(stable(pick(actual))!==stable(pick(expected)))fail('排版方案与冻结合同的文案、来源、字号或尺寸不一致');
  const spec=actual.v as unknown as OriginalPosterSpec;
  for(const v of spec.variants){
    const elements=list(v.elements,32,'排版图层') as OriginalPosterSpec['variants'][number]['elements'];
    unique(elements.map(e=>{id(object(e).id);return e.id;}),'图层');
    if(elements[0]?.type!=='background'||elements.filter(e=>e.type==='background').length!==1)fail('必须且只能有第一层不透明背景');
    let sawText=false;
    for(const e of elements){const a=object(e);
      if(e.type==='background'){keys(a,['id','type','color']);if(typeof e.color!=='string'||!COLOR.test(e.color))fail('背景颜色无效');continue;}
      if(!['image','text'].includes(e.type))fail('排版包含未允许图层类型');
      keys(a,e.type==='image'?['id','type','assetId','fit','x','y','width','height']:['id','type','copyId','fontPostScriptName','fontSizePx','minFontSizePx','lineHeightPx','color','x','y','width','height']);
      for(const k of ['x','y','width','height'] as const){number(e[k],k==='width'||k==='height'?1:0,8192,'图层坐标');if(!Number.isInteger(e[k]))fail('图层坐标须为整数像素');}
      if(!inside(e,v.width,v.height,v.safePx))fail(`图层「${e.id}」越出安全区：x=${e.x},y=${e.y},width=${e.width},height=${e.height},right=${e.x+e.width},bottom=${e.y+e.height}；合法边界left/top=${v.safePx},right=${v.width-v.safePx},bottom=${v.height-v.safePx}`);
      if(e.type==='image'){
        if(sawText||e.fit!=='contain'||!spec.sourceAssets.some(a=>a.id===e.assetId))fail('图片只允许已知源资产contain，且须在文字之前');
      }else{
        sawText=true;const copy=spec.requiredCopy.find(c=>c.id===e.copyId);if(!copy)fail('文字图层引用未知文案');
        text(e.fontPostScriptName,160,'字体标识');if(/["\\]/u.test(e.fontPostScriptName)||typeof e.color!=='string'||!COLOR.test(e.color))fail('字体或文字颜色无效');
        number(e.minFontSizePx,copy.minFontSizePx,512,'图层字号下限');number(e.fontSizePx,e.minFontSizePx,512,'文字字号');number(e.lineHeightPx,e.fontSizePx,1024,'行高');
      }
    }
    for(const c of spec.requiredCopy)if(elements.filter(e=>e.type==='text'&&e.copyId===c.id).length!==1)fail(`必备文案「${c.id}」必须恰好出现一次`);
    for(const a of spec.sourceAssets)if(elements.filter(e=>e.type==='image'&&e.assetId===a.id).length!==1)fail(`源资产「${a.id}」必须恰好出现一次`);
    const texts=elements.filter((e):e is Extract<typeof e,{type:'text'}>=>e.type==='text');
    for(let i=0;i<texts.length;i++)for(let j=0;j<i;j++)if(Math.min(texts[i].x+texts[i].width,texts[j].x+texts[j].width)>Math.max(texts[i].x,texts[j].x)&&Math.min(texts[i].y+texts[i].height,texts[j].y+texts[j].height)>Math.max(texts[i].y,texts[j].y))fail('文字框重叠，不能确认每条文案可见');
  }
  return structuredClone(spec);
}

/** 对冻结合同复用同一base规则，不构造或渲染虚拟海报。 */
export function validateOriginalPosterContract(value: unknown): OriginalPosterContract { return structuredClone(base(value, false).v) as unknown as OriginalPosterContract; }
