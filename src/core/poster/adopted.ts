import type {AppNode,PosterJob} from '../types';
import {productLinkNumbers} from './products.ts';

/** 画布通用编辑不能静默绕过海报语义快照；拖动卡片位置不改变输出位置。 */
export function verifyAdoptedPoster(job:PosterJob,groupId:string,nodes:AppNode[]){
 const members=nodes.filter(n=>n.parentId===groupId);
 const links=productLinkNumbers(job.layers);
 const changed=members.length!==job.layers.length||job.layers.some(layer=>{
  const member=members.find(n=>n.id===`${groupId}_${layer.id}`),data=member?.data as Record<string,unknown>|undefined;
  const text=layer.textId?job.texts.find(t=>t.id===layer.textId):undefined;
  return !data||data.posterLayerId!==layer.id||data.posterProductId!==(links.has(layer.id)?(layer.productId??layer.id):undefined)||data.src!==layer.src||!!data.ignored===layer.visible||data.name!==layer.name||JSON.stringify(data.posterText)!==JSON.stringify(text)||JSON.stringify((data.elemMeta as {box?:unknown}|undefined)?.box)!==JSON.stringify(layer.box);
 });
 if(changed)throw Error('画布成员已偏离采用的海报版本。请打开“编辑海报”，在面板调整图层并重新采用后导出；原有修改仍保留。');
}
