import { loadJSONChecked, saveJSON } from '../persist';
export interface PhotoshopVersionLink {bridgeAssetId:string;momoAssetId:string;sourceDigest:string;owner:string;boardId?:string;nodeId?:string;recipeId?:string;recipeVersion?:number;versionGroupId?:string;memberId?:string;}
const FILE='photoshop-bridge-links.json';
/** 不写画布/模型设置；所有关联元数据集中在专用持久清单。 */
export async function readPhotoshopLinks():Promise<PhotoshopVersionLink[]>{
  const r=await loadJSONChecked<PhotoshopVersionLink[]>(FILE,'v1');
  if(!r.ok)throw Error('Photoshop 关联登记无法读取，已停止自动导入');
  return r.value??[];
}
export async function savePhotoshopLinks(links:PhotoshopVersionLink[]):Promise<void>{await saveJSON(FILE,'v1',links,{throwOnError:true});}
