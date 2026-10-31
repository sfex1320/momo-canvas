import type {AgentImageSizeValue,AgentImageCountValue,ModelCard,CustomProtocol} from '../types';
import {AGENT_IMAGE_MAX_COUNT,requireImageCount} from '../imageCount';
import {GPT_RATIOS,GPT_TIERS,gptSize,imageFamily} from '../modelMeta';
export const AGENT_IMAGE_SIZE_FIELDS=['size','width','height','aspect','resolution'] as const;
const plain=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v)&&[Object.prototype,null].includes(Object.getPrototypeOf(v));
function fail():never{throw Error('绘画尺寸包无效，请使用原模型支持的比例与像素档位');}
function dimensions(w:unknown,h:unknown){if(typeof w!=='number'||typeof h!=='number'||![w,h].every(n=>Number.isInteger(n)&&n>=256&&n<=3840&&n%16===0)||w*h>3840*2160||w/h<1/3||w/h>3)fail();}
export function validateAgentImageSize(value:unknown):asserts value is AgentImageSizeValue{
 if(!plain(value)||Object.keys(value).some(k=>!(AGENT_IMAGE_SIZE_FIELDS as readonly string[]).includes(k)))fail();
 const {size,width,height,aspect,resolution}=value;
 if(resolution!==undefined&&(typeof resolution!=='string'||!GPT_TIERS.includes(resolution)))fail();
 if(aspect!==undefined&&(typeof aspect!=='string'||aspect!=='auto'&&!gptSize(aspect,String(resolution??'1K'))))fail();
 if(width!==undefined||height!==undefined){dimensions(width,height);if(aspect==='auto')fail();}
 if(size!==undefined){if(typeof size!=='string')fail();if(!['default','auto'].includes(size)){const m=/^(\d{3,4})x(\d{3,4})$/u.exec(size);if(!m)fail();dimensions(Number(m[1]),Number(m[2]));if(width!==undefined&&size!==`${width}x${height}`)fail();}}
}
export function readAgentImageSize(data:Record<string,unknown>):AgentImageSizeValue{if(!plain(data))fail();const value=Object.fromEntries(AGENT_IMAGE_SIZE_FIELDS.filter(k=>data[k]!==undefined).map(k=>[k,data[k]]));validateAgentImageSize(value);return structuredClone(value);}
export function applyAgentImageSize(data:Record<string,unknown>,value:AgentImageSizeValue):Record<string,unknown>{validateAgentImageSize(value);const out={...data};for(const key of AGENT_IMAGE_SIZE_FIELDS)delete out[key];for(const key of AGENT_IMAGE_SIZE_FIELDS)if(value[key]!==undefined)out[key]=value[key];return out;}
export function agentImageSizeChoice(value:unknown):AgentImageSizeValue{
 if(!plain(value))fail();if(value.mode==='auto'){if(Object.keys(value).some(k=>k!=='mode'))fail();return{size:'default',aspect:'auto'};}
 if(value.mode!=='preset'||Object.keys(value).some(k=>!['mode','ratio','tier'].includes(k))||typeof value.ratio!=='string'||!GPT_RATIOS.includes(value.ratio)||typeof value.tier!=='string'||!GPT_TIERS.includes(value.tier))fail();const s=gptSize(value.ratio,value.tier);if(!s)fail();const result={size:'default',aspect:value.ratio,resolution:value.tier,width:s.w,height:s.h};validateAgentImageSize(result);return result;
}
/** Codex复用原尺寸文字目标；两类请求均须另验真实像素，不承诺硬像素控制。 */
export function assertAgentImageSizeModel(card:Pick<ModelCard,'protocol'|'model'>){if(card.protocol==='codex'&&card.model==='codex-image')return;if(card.protocol!=='openai'||imageFamily(card)!=='gpt')throw Error('尺寸事务支持原GPT Image/OpenAI与Codex会员图片通道，请保留支持的原模型');}
/** 数量缺省保留缺省；模型/协议上限仍用实际请求的唯一合同。 */
export function validateAgentImageCount(value:unknown):asserts value is AgentImageCountValue{if(!plain(value)||value.present!==false&&value.present!==true||Object.keys(value).some(k=>k!=='present'&&(value.present!==true||k!=='value'))||value.present===true&&(!Number.isSafeInteger(value.value)||Number(value.value)<1||Number(value.value)>AGENT_IMAGE_MAX_COUNT))throw Error('图片数量须保留缺省或为原协议支持的正安全整数');}
export function readAgentImageCount(data:Record<string,unknown>):AgentImageCountValue{const value:AgentImageCountValue=data.count===undefined?{present:false}:{present:true,value:data.count as number};validateAgentImageCount(value);return value;}
export function applyAgentImageCount(data:Record<string,unknown>,value:AgentImageCountValue):Record<string,unknown>{validateAgentImageCount(value);const out={...data};if(value.present)out.count=value.value;else delete out.count;return out;}
export function assertAgentImageCountValue(card:ModelCard,value:AgentImageCountValue,proto?:CustomProtocol){validateAgentImageCount(value);requireImageCount(card,value.present?value.value:undefined,proto);}
