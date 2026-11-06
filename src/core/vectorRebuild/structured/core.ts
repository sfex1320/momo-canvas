/** 从本机 P1/P2c 原型移植；数学公式、阈值与遍历顺序保持不变。 */
import type { NumericArray, PaletteColor } from './types';
import {gradientRgb} from './gradientPaint';
export const CORE_METHOD='原图主色标签（去噪前），黑/白蓝像素单元边界>=1px；八邻域排除边缘；渲染按最近RGB主色判黑，分别以源核心黑/源核心白蓝为分母';
// 源图以纯化主色标签表示；像素单元边界定义的距离>=1px，等价于八邻域同为黑/非黑。
// 白/蓝之间的色界不算黑色边界；负标签为透明，不参与分类或分母。计数读取去噪前标签。
export function coreBlackMetrics(labels: NumericArray,rendered: NumericArray,palette: Pick<PaletteColor,"rgb"|"gradient">[],black: number,w: number,h: number,region?: NumericArray) {
  if(palette[black]?.gradient)black=-2;
  let blackPixels=0,renderMissingBlackPixels=0,coreBlackPixels=0,coreColorPixels=0,coreMissingBlackPixels=0,coreExtraBlackPixels=0;
  const diff=new Uint8ClampedArray(w*h*4);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++) {
    const i=y*w+x,isBlack=labels[i]===black;
    if(labels[i]<0||region&&!region[i])continue;
    let best=Infinity,color=-1;
    for(let c=0;c<palette.length;c++){const rgb=palette[c].gradient?gradientRgb(palette[c].gradient!,x+.5,y+.5):palette[c].rgb;let d=0;for(let k=0;k<3;k++)d+=(rgb[k]-rendered[i*4+k])**2;if(d<best){best=d;color=c;}}
    const renderedBlack=rendered[i*4+3]>=128&&color===black;
    if(isBlack){blackPixels++;if(!renderedBlack)renderMissingBlackPixels++;}
    let core=true;
    for(let dy=-1;dy<=1&&core;dy++)for(let dx=-1;dx<=1;dx++)if(x+dx>=0&&y+dy>=0&&x+dx<w&&y+dy<h&&(labels[(y+dy)*w+x+dx]<0||(labels[(y+dy)*w+x+dx]===black)!==isBlack)){core=false;break;}
    const gray=isBlack?105:238;diff.set([gray,gray,gray,255],i*4);
    if(!core)continue;
    if(isBlack){coreBlackPixels++;if(!renderedBlack){coreMissingBlackPixels++;diff.set([255,0,0,255],i*4);}}
    else {coreColorPixels++;if(renderedBlack){coreExtraBlackPixels++;diff.set([0,80,255,255],i*4);}}
  }
  return {blackPixels,renderMissingBlackPixels,renderMissingBlackRatio:renderMissingBlackPixels/(blackPixels||1),coreBlackPixels,coreColorPixels,coreMissingBlackPixels,coreExtraBlackPixels,coreMissingBlackRatio:coreMissingBlackPixels/(coreBlackPixels||1),coreExtraBlackRatio:coreExtraBlackPixels/(coreColorPixels||1),method:CORE_METHOD,diff};
}
