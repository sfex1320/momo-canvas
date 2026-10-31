/** ps/v1 仅保存交换元数据；模型设置仍由既有 settingsStore 管理。 */
export interface PsAsset {assetId:string;sha256:string;mime:string;width:number;height:number;bitDepth:8|16;channels:'rgb'|'rgba'|'alpha';profile:string;iccDigest:string|null;byteLength:number;}
export interface PsBridgeInfo {protocolVersion:'ps/v1';baseUrl:string;descriptorPath:string;capabilities:string[];}
export interface PsAssetEntry {owner:string;asset:PsAsset;}
export const isPsAsset=(value:unknown):value is PsAsset=>{
  if(!value||typeof value!=='object')return false;const v=value as Record<string,unknown>;
  return typeof v.assetId==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(v.assetId)&&typeof v.sha256==='string'&&/^[a-f0-9]{64}$/.test(v.sha256)&&Number(v.width)>0&&Number(v.height)>0&&Number(v.byteLength)>0&&['image/png','image/jpeg','image/webp'].includes(String(v.mime));
};
