/** 仅供已经显式Canvas sRGB转换的输出调用；标记空间，不改IDAT或像素。 */
export function markConvertedSrgbPng(png:Uint8Array):Uint8Array {
 const sig=[137,80,78,71,13,10,26,10];if(png.length<45||!sig.every((n,i)=>png[i]===n))throw Error('MODEL_OUTPUT_ENCODE');
 const view=new DataView(png.buffer,png.byteOffset,png.byteLength);if(view.getUint32(8)!==13||String.fromCharCode(...png.subarray(12,16))!=='IHDR'||png[24]!==8||png[25]!==6)throw Error('MODEL_OUTPUT_FORMAT');
 let off=8,srgb=false,idat=false,ended=false;
 while(off+12<=png.length){const n=view.getUint32(off);if(n>png.length-off-12)throw Error('MODEL_OUTPUT_ENCODE');const kind=String.fromCharCode(...png.subarray(off+4,off+8));if(kind==='iCCP')throw Error('MODEL_OUTPUT_PROFILE_UNVERIFIED');if(kind==='sRGB'){if(n!==1||png[off+8]>3)throw Error('MODEL_OUTPUT_PROFILE_UNVERIFIED');srgb=true;}if(kind==='IDAT')idat=true;off+=n+12;if(kind==='IEND'){ended=true;break;}}
 if(!idat||!ended||off!==png.length)throw Error('MODEL_OUTPUT_ENCODE');if(srgb)return png;
 const tag=new Uint8Array([0,0,0,1,115,82,71,66,0,174,206,28,233]),out=new Uint8Array(png.length+tag.length);out.set(png.subarray(0,33));out.set(tag,33);out.set(png.subarray(33),46);return out;
}
