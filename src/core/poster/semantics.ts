import type {PosterLayer,PosterPlanLayer} from '../types';

/** 识别、拆层和补齐共用的语义边界，不根据名称猜测效果类型。 */
export const posterOwnershipRules=`产品归属补充协议（覆盖旧文档的默认拆附属品规则）：固定在产品上的彩带、花饰、瓶盖等默认作为主体整体，在主体 attachments 中逐项列中文名称；仅相邻的叶子或布景属于独立装饰。人工明确另列的附属品仍保留独立像素，用 productId 关联 subject，禁止在主体里重复保留。投影、外部光晕和倒影必须独立 decoration 层，effect 分别为 shadow/glow/reflection，可用 productId 关联产生它的主体；不要把玻璃内部高光、材质透光当成外部光效。环境光不自动归属产品。每个物件只归属一层，正常前后遮挡允许。文字内容与位置以已校对 OCR 为准，不编造字或字体名。attachments 仅允许主体填写，effect 仅允许装饰填写。`;

type Target=Pick<PosterLayer,'name'|'role'|'productId'|'effect'|'attachments'> & {description?:string;excluded?:string[]};
export const posterMaskGuideRules='蒙版定位补充：所有层（包括文字、阴影、光晕、倒影、背景）必须填写 box，严格使用0至1归一化的[x,y,width,height]，不是像素、不是0至1000、不是右下角坐标；例如左上角(0.2,0.3)、宽0.4、高0.5写[0.2,0.3,0.4,0.5]。每个实体层增加 positivePoints（6至12个归一化[x,y]，覆盖产品和各固定附属品）、negativePoints（6至12个背景/物体空洞内的点，不落在产品内）、transparentMaterial（是否玻璃等通透材质）。所有点都依据原图，不猜遮挡结构。效果层省略前景点，但不可省略box。输出前逐层核对box长度为4且x+width<=1、y+height<=1。';
export function repairOwnership(target?:Target){
 if(!target)return '';
 const label=`当前层是「${target.name}」，类型为${target.role}。`;
 const excluded=target.excluded?.length?`其他独立层内容必须排除：${target.excluded.join('、')}。`:'';
 if(target.role==='background')return `${label}仅保留完整干净背景，去掉所有主体、辅助物、海报文案及已单列的投影、光晕、倒影。${excluded}`;
 if(target.effect)return `${label}这是独立${({shadow:'投影',glow:'光晕',reflection:'倒影'} as const)[target.effect]}效果层，仅保留此效果的柔和半透明像素，保留渐变和透光。不要绘制产品实体、彩带、花饰、文字或背景；不可把它补成实心物体。${target.productId?'效果随关联产品移动，产品实体不属于本层。':''}${excluded}效果外真实透明，不得绘制棋盘格或白底。`;
 const body=target.role==='subject'?`保留完整产品及其固定附属品${target.attachments?.length?`（${target.attachments.join('、')}）`:''}，不要误删瓶盖、固定彩带和花饰；人工已列为其他图层的物件除外。独立的布景叶子、外部阴影和光晕不得夹带。`:'只保留当前层的独立元素，叶子不能带产品；关联产品仅用于联动，不得复制产品实体。';
 return `${label}${body}${excluded}${target.description?`已校准的本层范围：${target.description}。`:''}仅补齐本层被遮挡部位，保留透明材质，不增加海报文案。物体外必须真实透明，不得绘制棋盘格或白底。`;
}
export function repairTarget(layer:PosterLayer,layers:PosterLayer[],plan:PosterPlanLayer[]=[]):Target{
 const definition=plan.find(p=>p.id===layer.id);
 return {...layer,description:definition?.description,excluded:layers.filter(l=>l.id!==layer.id&&l.role!=='background').map(l=>l.name)};
}
