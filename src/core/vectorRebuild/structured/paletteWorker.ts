/** 色板预览只重放共用算法；完整覆盖率不跨线程，也不进入预览缓存。 */
import {decodeImagePixels, type PixelResource} from '../../imagePixels';
import {colorMergeRegions, prepareColorPalette, type ColorBox} from './colorMerge';
import {removeNoise} from './raster';
import type {Purified, StructuredOptions, StructureCorrection} from './types';

export type MergePalette = Pick<Purified, 'labels'|'palette'|'diagnostics'|'transparent'>;
export type PaletteRequest =
  | {type:'analyze'; image:PixelResource; width:number; height:number; options?:StructuredOptions; corrections:StructureCorrection[]}
  | {type:'transparency'; image:PixelResource}
  | {type:'regions'; labels:Int16Array; colors:number; width:number; height:number; box:ColorBox; partial:boolean};
export type PaletteResponse = {value:MergePalette|{blocks:Uint32Array}|{transparent:boolean}}|{error:string};

/** 源探针也按条带扫描 Alpha，避免冷打开在主线程读回整图。 */
async function imageTransparency(image:PixelResource){
  const bitmap=await createImageBitmap(new Blob([image.bytes!],{type:image.mime}));
  const canvas=new OffscreenCanvas(bitmap.width,Math.min(256,bitmap.height));
  try{
    if(Math.max(bitmap.width,bitmap.height)>16384||bitmap.width*bitmap.height>64_000_000)throw Error('图片无法解码或超过16384边长/64MP预算');
    const context=canvas.getContext('2d',{willReadFrequently:true});if(!context)throw Error('无法探测原图透明像素');
    for(let y=0;y<bitmap.height;y+=canvas.height){
      const height=Math.min(canvas.height,bitmap.height-y);context.clearRect(0,0,canvas.width,canvas.height);
      context.drawImage(bitmap,0,y,bitmap.width,height,0,0,bitmap.width,height);
      const pixels=context.getImageData(0,0,bitmap.width,height).data;
      for(let i=3;i<pixels.length;i+=4)if(pixels[i]<255)return true;
    }
    return false;
  }finally{bitmap.close();canvas.width=canvas.height=1;}
}

// 仅由模块 Worker 加载；禁止在主线程降级执行逐像素分析。
const scope=globalThis as unknown as {onmessage:(event:MessageEvent<PaletteRequest>)=>void; postMessage:(value:PaletteResponse,transfer:Transferable[])=>void};
scope.onmessage=async({data})=>{
  try {
    if(data.type==='transparency')scope.postMessage({value:{transparent:await imageTransparency(data.image)}},[]);
    else if(data.type==='analyze'){
      const image=await decodeImagePixels(data.image);
      if(image.width!==data.width||image.height!==data.height)throw Error('原图尺寸已变化，请重新生成');
      const p=prepareColorPalette(image.data,data.width,data.height,data.options,data.corrections);
      removeNoise(p.labels,data.width,data.height,3);
      const value:MergePalette={labels:p.labels,palette:p.palette,diagnostics:p.diagnostics,...(p.transparent!==undefined?{transparent:p.transparent}:{})};
      scope.postMessage({value},[value.labels.buffer as ArrayBuffer]);
    }else{
      // 主线程只需要各色块数；连通块的像素列表始终留在本线程。
      const blocks=new Uint32Array(data.colors);
      const p={labels:data.labels} as Purified;
      for(const region of colorMergeRegions(p,data.box,data.width,data.height,data.partial))blocks[region.color]++;
      scope.postMessage({value:{blocks}},[blocks.buffer]);
    }
  }catch(error){scope.postMessage({error:error instanceof Error?error.message:'颜色分析失败'},[]);}
};
