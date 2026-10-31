/** 限制到原图 Alpha 上限；不能相乘，否则半透明素材被重复变淡。 */
export function sourceAlphaCeiling(pixels:Uint8ClampedArray,source:Uint8ClampedArray) {
 if(pixels.length!==source.length||pixels.length%4)throw Error('透明边界尺寸不一致');
 const output=new Uint8ClampedArray(pixels);
 for(let i=3;i<output.length;i+=4)output[i]=Math.min(output[i],source[i]);
 return output;
}
