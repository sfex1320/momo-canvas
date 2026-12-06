/** SeedVR2 的空白守门与本地尺寸/Alpha 对齐，不使用有负权重的插值核。 */
import type {ImagePixels} from './imagePixels';
import type {SeedvrSize} from './enhanceSeedvrWorkflow';

export const SEEDVR_BLANK_THRESHOLDS = {
  sampleLongEdge:64,
  stdDev:3,
  whiteMean:250,
  blackMean:5,
  sourceMeanChange:3,
} as const;
export type SeedvrLuminance = {mean:number;stdDev:number;samples:number;width:number;height:number};
type Tap = {indices:number[];weights:number[]};

function validPixels(image:ImagePixels) {
  if(!Number.isSafeInteger(image.width)||!Number.isSafeInteger(image.height)||image.width<1||image.height<1||
    image.data.length!==image.width*image.height*4)throw Error('图片像素或尺寸无效');
}
/** 放大用中心对齐双线性，缩小用像素覆盖面积；所有权重均非负且和为 1。 */
function taps(length:number,target:number):Tap[] {
  const ratio=length/target;
  return Array.from({length:target},(_,i)=>{
    if(ratio<=1) {
      const position=(i+0.5)*ratio-0.5,lo=Math.floor(position),frac=position-lo;
      const a=Math.max(0,Math.min(length-1,lo)),b=Math.max(0,Math.min(length-1,lo+1));
      return a===b?{indices:[a],weights:[1]}:{indices:[a,b],weights:[1-frac,frac]};
    }
    const from=i*ratio,to=(i+1)*ratio,indices:number[]=[],weights:number[]=[];
    for(let j=Math.floor(from);j<Math.ceil(to)&&j<length;j++) {
      const weight=(Math.min(to,j+1)-Math.max(from,j))/ratio;
      if(weight>0){indices.push(j);weights.push(weight);}
    }
    return {indices,weights};
  });
}
export function seedvrLuminance(image:ImagePixels):SeedvrLuminance {
  validPixels(image);
  const scale=Math.min(1,SEEDVR_BLANK_THRESHOLDS.sampleLongEdge/Math.max(image.width,image.height));
  const width=Math.max(1,Math.round(image.width*scale)),height=Math.max(1,Math.round(image.height*scale));
  const xs=taps(image.width,width),ys=taps(image.height,height);
  let sum=0,squares=0,samples=0;
  for(const y of ys)for(const x of xs) {
    let light=0,coverage=0;
    for(let yi=0;yi<y.indices.length;yi++)for(let xi=0;xi<x.indices.length;xi++) {
      const index=(y.indices[yi]*image.width+x.indices[xi])*4;
      const weight=y.weights[yi]*x.weights[xi]*image.data[index+3]/255;
      light+=((2126*image.data[index]+7152*image.data[index+1]+722*image.data[index+2])/10000)*weight;
      coverage+=weight;
    }
    if(coverage>0) {
      const value=light/coverage;
      samples+=coverage;sum+=value*coverage;squares+=value*value*coverage;
    }
  }
  const mean=samples?sum/samples:0;
  return {mean,stdDev:samples?Math.sqrt(Math.max(0,squares/samples-mean*mean)):0,samples,width,height};
}
export function detectSeedvrBlank(source:ImagePixels,output:ImagePixels) {
  const input=seedvrLuminance(source),result=seedvrLuminance(output),t=SEEDVR_BLANK_THRESHOLDS;
  const sourceHasContent=input.samples>0&&(input.stdDev>=t.stdDev || input.mean>t.blackMean&&input.mean<t.whiteMean ||
    Math.abs(input.mean-result.mean)>=t.sourceMeanChange);
  const blank=sourceHasContent&&(result.samples===0 || result.stdDev<t.stdDev&&(result.mean>t.whiteMean||result.mean<t.blackMean));
  return {blank,input,output:result};
}
export function seedvrHasAlpha(image:ImagePixels) {
  validPixels(image);
  for(let i=3;i<image.data.length;i+=4)if(image.data[i]<255)return true;
  return false;
}
export function seedvrRgb(image:ImagePixels):ImagePixels {
  validPixels(image);
  const data=new Uint8ClampedArray(image.data);
  for(let i=3;i<data.length;i+=4)data[i]=255;
  return {width:image.width,height:image.height,data};
}
async function resample(data:Uint8ClampedArray,width:number,height:number,channels:number,target:SeedvrSize,signal?:AbortSignal,associateAlpha=false) {
  signal?.throwIfAborted();
  if(!Number.isSafeInteger(target.width)||!Number.isSafeInteger(target.height)||target.width<1||target.height<1)
    throw Error('目标尺寸无效');
  if(width===target.width&&height===target.height)return new Uint8ClampedArray(data);
  const xs=taps(width,target.width),ys=taps(height,target.height);
  const result=new Uint8ClampedArray(target.width*target.height*channels);
  for(let row=0;row<target.height;row++) {
    signal?.throwIfAborted();
    // 大图分段让出事件循环，使取消和进度能及时处理；不保留整张浮点中间图。
    if(row>0&&row%32===0&&target.width*target.height>=65536)
      await new Promise<void>(resolve=>setTimeout(resolve,0));
    const y=ys[row];
    for(let col=0;col<target.width;col++) {
      const x=xs[col],out=(row*target.width+col)*channels;
      let coverage=1;
      if(associateAlpha&&channels===4) {
        coverage=0;
        for(let yi=0;yi<y.indices.length;yi++)for(let xi=0;xi<x.indices.length;xi++)
          coverage+=data[(y.indices[yi]*width+x.indices[xi])*4+3]/255*y.weights[yi]*x.weights[xi];
      }
      for(let channel=0;channel<channels;channel++) {
        let value=0;
        for(let yi=0;yi<y.indices.length;yi++)for(let xi=0;xi<x.indices.length;xi++) {
          const pixel=(y.indices[yi]*width+x.indices[xi])*channels;
          const alpha=associateAlpha&&channels===4&&channel<3?data[pixel+3]/255:1;
          value+=data[pixel+channel]*y.weights[yi]*x.weights[xi]*alpha;
        }
        // 只在显式要求时按 Alpha 加权颜色；浮点计算后再量化，避免半透明边缘变黑。
        result[out+channel]=associateAlpha&&channels===4&&channel<3?(coverage>0?value/coverage:0):value;
      }
    }
  }
  signal?.throwIfAborted();return result;
}
export async function resizeSeedvrPixels(image:ImagePixels,target:SeedvrSize,signal?:AbortSignal,associateAlpha=false):Promise<ImagePixels> {
  validPixels(image);
  return {...target,data:await resample(image.data,image.width,image.height,4,target,signal,associateAlpha)};
}
/** Alpha 只用原图，不采用模型生成的透明度；RGB 已在调用方完成尺寸对齐。 */
export async function restoreSeedvrAlpha(rgb:ImagePixels,source:ImagePixels,signal?:AbortSignal):Promise<ImagePixels> {
  validPixels(rgb);validPixels(source);
  const alpha=new Uint8ClampedArray(source.width*source.height);
  for(let i=0;i<alpha.length;i++)alpha[i]=source.data[i*4+3];
  const resized=await resample(alpha,source.width,source.height,1,rgb,signal);
  for(let i=0;i<resized.length;i++)rgb.data[i*4+3]=resized[i];
  return rgb;
}

