import {loadImg} from './maskCanvas';

/** 原图颜色不变，仅合并分割蒙版和原始透明度。 */
export async function composeSemanticMask(src:string,valid:{src:string}[],signal:AbortSignal){
  const original=await loadImg(src);signal.throwIfAborted();
  const w=original.naturalWidth,h=original.naturalHeight;
  if(w*h>32_000_000)throw Error('图片超过3200万像素，请先缩小尺寸');
  const canvas=document.createElement('canvas');canvas.width=w;canvas.height=h;
  const ctx=canvas.getContext('2d',{willReadFrequently:true})!;ctx.drawImage(original,0,0);
  const pixels=ctx.getImageData(0,0,w,h),alpha=new Uint8Array(w*h),mask=document.createElement('canvas');mask.width=w;mask.height=h;
  const mc=mask.getContext('2d',{willReadFrequently:true})!;
  for(const region of valid){const image=await loadImg(region.src);signal.throwIfAborted();mc.clearRect(0,0,w,h);mc.drawImage(image,0,0,w,h);const data=mc.getImageData(0,0,w,h).data;
    for(let i=0;i<alpha.length;i++)alpha[i]=Math.max(alpha[i],data[i*4]);}
  for(let y=0;y<h;y++){if(y%128===0){signal.throwIfAborted();await new Promise<void>(r=>setTimeout(r,0));}for(let x=0;x<w;x++){const i=y*w+x;pixels.data[i*4+3]=Math.round(pixels.data[i*4+3]*alpha[i]/255);}}
  ctx.putImageData(pixels,0,0);signal.throwIfAborted();
  return {src:canvas.toDataURL('image/png'),width:w,height:h};
}
