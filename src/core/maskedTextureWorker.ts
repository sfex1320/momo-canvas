import { cleanMaskedChroma, maskedNoiseLevels } from './maskedChroma';
import { repairMaskedBackgroundTone } from './backgroundTone';
import { suppressBackgroundBlocks } from './backgroundBlocks';
import { fitSelectedTone, type FittedTone } from './fittedTone';
import { prepareTexturePixels } from './textureCleanup';
import { suppressCurvedStripes } from './maskedCurvedStripe';
import { suppressTextureStripes } from './maskedTextureStripes';
import { decodeTextureFrame, encodeTexturePng } from './maskedTexturePng';
import type { ImagePixels } from './imagePixels';

type Input={bytes:ArrayBuffer;mime:string};
export type MaskedTextureJob={source:Input;mask:Blob;stripes:boolean;candidate?:Input;backgroundTone?:boolean;exactSize?:boolean};

function readSelection(mask: ImagePixels, width: number, height: number) {
  if(mask.width!==width || mask.height!==height)throw Error('选区与原图尺寸不一致，请重新建立选区');
  const coverage=new Uint8Array(width*height);
  let left=width,top=height,right=-1,bottom=-1;
  for(let y=0;y<height;y++)for(let x=0;x<width;x++) {
    const p=y*width+x, j=p*4;
    coverage[p]=Math.round(mask.data[j]*mask.data[j+3]/255);
    if(coverage[p]){if(x<left)left=x;if(y<top)top=y;if(x>right)right=x;if(y>bottom)bottom=y;}
  }
  if(right<0)throw Error('选区为空，请先涂选需要处理的部分');
  return {coverage,left,top,right,bottom};
}
type Selection=ReturnType<typeof readSelection>;

function smoothSelection(image: ImagePixels, selection: Selection, stripes: boolean) {
  const {width,height,data}=image;
  // 边缘外保留卷积上下文；小笔迹只处理其所在的矩形。
  const left=Math.max(0,selection.left-20),top=Math.max(0,selection.top-20);
  const w=Math.min(width,selection.right+21)-left,h=Math.min(height,selection.bottom+21)-top;
  const pixels=new Uint8ClampedArray(w*h*4),weights=new Uint8Array(w*h);
  for(let y=0;y<h;y++){
    const p=(y+top)*width+left;
    pixels.set(data.subarray(p*4,(p+w)*4),y*w*4);
    weights.set(selection.coverage.subarray(p,p+w),y*w);
  }
  const stripeApplied=stripes && suppressTextureStripes(pixels,weights,w,h);
  if (stripeApplied) suppressCurvedStripes(pixels,weights,w,h);
  const levels=maskedNoiseLevels(pixels, weights, w, h);
  if(!stripeApplied && !levels.luma && !levels.chroma)return {stripeApplied:false, unchanged:true};
  const patch = prepareTexturePixels({width:w,height:h,data:pixels},'smooth','medium',Math.max(width,height)).smooth!;
  if(levels.luma<1)for(let j=0;j<patch.length;j+=4){
    for(let c=0;c<3;c++)patch[j+c]=pixels[j+c]+(patch[j+c]-pixels[j+c])*levels.luma;
  }
  cleanMaskedChroma(pixels, patch, weights, w, h, Math.max(width,height), levels.chroma);
  let changed=false;
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const p=y*w+x, i=((y+top)*width+x+left)*4, mix=weights[p]/255;
    if(!mix)continue;
    for(let c=0;c<3;c++){
      const previous=data[i+c];
      data[i+c]=previous+(patch[p*4+c]-previous)*mix;
      if(data[i+c]!==previous)changed=true;
    }
  }
  return {stripeApplied, unchanged:!changed};
}

function compositeSelection(image:ImagePixels,candidate:ImagePixels,selection:Selection){
  const {width,height,data}=image,cw=candidate.width,ch=candidate.height,src=candidate.data;
  if(Math.abs(cw*height-ch*width)>Math.max(width,height)*1.5)throw Error('候选与原图画幅不同，无法对齐选区，请选择等比例候选');
  for(let y=selection.top;y<=selection.bottom;y++){
    const v=Math.max(0,Math.min(ch-1,(y+.5)*ch/height-.5)),y0=Math.floor(v),y1=Math.min(ch-1,y0+1),fy=v-y0;
    for(let x=selection.left;x<=selection.right;x++){
      const p=y*width+x, i=p*4,weight=selection.coverage[p]/255;
      if(!weight || !data[i+3])continue;
      const u=Math.max(0,Math.min(cw-1,(x+.5)*cw/width-.5)),x0=Math.floor(u),x1=Math.min(cw-1,x0+1),fx=u-x0;
      const a=(y0*cw+x0)*4,b=(y0*cw+x1)*4,c=(y1*cw+x0)*4,d=(y1*cw+x1)*4;
      const wa=(1-fx)*(1-fy)*src[a+3]/255,wb=fx*(1-fy)*src[b+3]/255,wc=(1-fx)*fy*src[c+3]/255,wd=fx*fy*src[d+3]/255;
      const sum=wa+wb+wc+wd;
      for(let q=0;q<3;q++)data[i+q]+=weight*(wa*src[a+q]+wb*src[b+q]+wc*src[c+q]+wd*src[d+q]-sum*data[i+q]);
    }
  }
}

self.onmessage=async(event:MessageEvent<MaskedTextureJob>)=>{
  try{
    const {source,mask,candidate,stripes,backgroundTone}=event.data;
    const image=await decodeTextureFrame(source.bytes,source.mime);
    const selection=readSelection(await decodeTextureFrame(await mask.arrayBuffer(),mask.type),image.width,image.height);
    let detail:{stripeApplied:boolean;unchanged?:boolean;toneKind?:FittedTone}={stripeApplied:false};
    if(candidate){
      const replacement=await decodeTextureFrame(candidate.bytes,candidate.mime);
      if(event.data.exactSize && (replacement.width!==image.width || replacement.height!==image.height))throw Error('原底图与当前图片的像素尺寸须完全相同');
      if(event.data.exactSize){
        // The exact paste copies RGB codes. Distinct profiles can give the same codes a different colour.
        const profiles=(chunks?: Uint8Array[]) => (chunks ?? []).filter(chunk =>
          ['iCCP','cICP','gAMA','cHRM'].includes(String.fromCharCode(...chunk.subarray(4,8))))
          .sort((a,b)=>a[4]-b[4]);
        const a=profiles(image.profile), b=profiles(replacement.profile);
        if(a.length!==b.length || a.some((chunk,i)=>chunk.length!==b[i].length || chunk.some((v,j)=>v!==b[i][j])))
          throw Error('原图与底图的颜色配置不同，请先导出为相同色彩空间的 PNG');
      }
      compositeSelection(image,replacement,selection);
    } else if(backgroundTone){
      detail.toneKind=fitSelectedTone(image.data,selection.coverage,image.width,image.height);
      if (!detail.toneKind) {
        const blocksChanged = suppressBackgroundBlocks(image.data, selection.coverage, image.width, image.height);
        const toneChanged = repairMaskedBackgroundTone(image.data, selection.coverage, image.width, image.height);
        detail.unchanged = !blocksChanged && !toneChanged;
      }
    }
    else detail=smoothSelection(image,selection,stripes);
    self.postMessage({url:await encodeTexturePng(image),...detail});
  }catch(error){self.postMessage({error:error instanceof Error?error.message:'局部纹理处理失败'});}
};

