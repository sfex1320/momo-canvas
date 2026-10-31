/** 导入蒙版保留原PNG字节；头部只作早期预算检查，像素由native独立验证。 */
import { sha256Hex } from "./hash";

export async function vectorGlyphMaskFromPng(bytes: Uint8Array, source: {width:number;height:number}): Promise<{src:string;hash:string}> {
  if(bytes.byteLength<33||bytes.byteLength>4*1024*1024)throw Error("字形蒙版为空或超过4MiB预算");
  const signature=[137,80,78,71,13,10,26,10];
  if(!signature.every((v,i)=>bytes[i]===v))throw Error("字形蒙版必须为PNG");
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  if(view.getUint32(8)!==13||String.fromCharCode(...bytes.subarray(12,16))!=="IHDR")throw Error("PNG头部无效");
  if(view.getUint32(16)!==source.width||view.getUint32(20)!==source.height)throw Error("字形蒙版须与原图完全同尺寸");
  if(![1,2,4,8].includes(bytes[24]!))throw Error("字形蒙版仅支持不超过8bit；拒绝16bit蒙版静默窄化");
  let binary="";
  for(let i=0;i<bytes.length;i+=16384)binary+=String.fromCharCode(...bytes.subarray(i,i+16384));
  return {src:`data:image/png;base64,${btoa(binary)}`,hash:await sha256Hex(bytes)};
}
