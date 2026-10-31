/** 专用 Photoshop 模型任务；普通改图原文不扩写，其他任务有明确的输出契约。 */
export type PhotoshopModelTask='image-edit'|'subject-mask'|'reference-style'|'texture';
/** 自定义模板只含首图变量时，不能把第二张真实参考图隐式丢弃后仍发布参考能力。 */
export function photoshopModelCapabilities(protocol:string,templates:readonly string[]=[]):PhotoshopModelTask[]{const tasks:PhotoshopModelTask[]=['image-edit','subject-mask','texture'];if(['codex','openai','gemini'].includes(protocol))return [...tasks,'reference-style'];if(!protocol.startsWith('custom:'))return[];const source=templates.join('\n'),all=/\{\{images\}\}/.test(source),first=/\{\{image\}\}/.test(source),second=/\{\{image2\}\}/.test(source);if(!all&&!first)return[];return all||first&&second?[...tasks,'reference-style']:tasks;}
export function preparePhotoshopModelRequest(value:unknown):{type:PhotoshopModelTask;prompt:string;executionKind:string;referenceAssetId?:string}{
 const v=value as {type?:unknown;parameters?:Record<string,unknown>}|null,p=v?.parameters;
 if(!v||!['image-edit','subject-mask','reference-style','texture'].includes(String(v.type))||!p||typeof p!=='object'||Array.isArray(p))throw Error('MODEL_REQUEST_INVALID');
 const type=v.type as PhotoshopModelTask,allowed=type==='reference-style'?['prompt','referenceAssetId']:['prompt'];
 if(Object.keys(p).length!==allowed.length||Object.keys(p).some(k=>!allowed.includes(k))||typeof p.prompt!=='string'||!p.prompt.trim()||p.prompt.length>6000||/data:[^;]+;base64,/i.test(p.prompt))throw Error('MODEL_REQUEST_INVALID');
 const referenceAssetId=type==='reference-style'?p.referenceAssetId:undefined;
 if(type==='reference-style'&&(typeof referenceAssetId!=='string'||!/^[A-Za-z0-9_-]{1,128}$/.test(referenceAssetId)))throw Error('MODEL_REFERENCE_INVALID');
 const prefix=type==='subject-mask'?'根据输入第一张原图，只输出指定对象的原尺寸灰阶蒙版。白色255表示保留的前景，黑色0表示背景，灰色仅用于真实边缘。整张图片不透明、RGB三个分量严格相等；不输出原图、彩色图片、文字或检查底，不裁切、不缩放、不移动对象。对象描述：\n':type==='reference-style'?'第一张是需要处理的原图，第二张是明确选定的风格参考。保持第一张图的原尺寸、排版、文字内容、对象位置与透明边界，只按第二张参考统一光色和质感。用户要求：\n':type==='texture'?'输出与输入原图完全同尺寸的独立整稿纹理素材；保持均匀基底，不复刻原图的文字、人像或产品。材质覆盖整个画布，后续由Photoshop以独立图层混合；不裁切、不缩放。纹理要求：\n':'';
 return {type,prompt:prefix+p.prompt,executionKind:`model-${type}`,...(typeof referenceAssetId==='string'?{referenceAssetId}:{})};
}
/** 确定性解码守门：彩色编辑结果不能成为蒙版，不自动二值化/尺寸适配。 */
export function validateSubjectMaskPixels(image:{pixels:Uint8ClampedArray|Uint8Array;width:number;height:number},width:number,height:number):Uint8Array{
 if(image.width!==width||image.height!==height||!Number.isSafeInteger(width)||!Number.isSafeInteger(height)||width<=0||height<=0||image.pixels.length!==width*height*4)throw Error('MODEL_MASK_DIMENSIONS_INVALID');
 const alpha=new Uint8Array(width*height);let low=0,high=0;
 for(let i=0;i<alpha.length;i++){const n=i*4,value=image.pixels[n];if(image.pixels[n+1]!==value||image.pixels[n+2]!==value||image.pixels[n+3]!==255)throw Error('MODEL_MASK_NOT_GRAYSCALE');alpha[i]=value;if(value<=16)low++;if(value>=239)high++;}
 if(!low||!high)throw Error('MODEL_MASK_DEGENERATE');return alpha;
}
