/** 从本机 P1/P2c 原型移植；数学公式、阈值与遍历顺序保持不变。 */
import type { NumericArray, PaletteColor } from './types';
export const CORE_METHOD='原图主色标签（去噪前），黑/白蓝像素单元边界>=1px；八邻域排除边缘；渲染按最近RGB主色判黑，分别以源核心黑/源核心白蓝为分母';
// 源图以纯化主色标签表示；像素单元边界定义的距离>=1px，等价于八邻域同为黑/非黑。
// 白/蓝之间的色界不算黑色边界；负标签为透明，不参与分类或分母。计数读取去噪前标签。
/** 只缓存不变量，插值与距离的运算顺序保持 gradientRgb / 原 CPU 定义。 */
export function corePaletteSampler(palette:Pick<PaletteColor,'rgb'|'gradient'>[]) {
  const gradients=palette.map(c=>c.gradient?{g:c.gradient,colors:c.gradient.stops.map(s=>[1,3,5].map(i=>parseInt(s.color.slice(i,i+2),16)))}:undefined),scratch=[0,0,0];
  const sample=(c:number,x:number,y:number,out:number[]=scratch):number[]=>{
    const gradient=gradients[c];if(!gradient)return palette[c].rgb;
    const {g,colors}=gradient;
    const t=Math.max(0,Math.min(1,g.type==='linear'?((x-g.x1)*(g.x2-g.x1)+(y-g.y1)*(g.y2-g.y1))/((g.x2-g.x1)**2+(g.y2-g.y1)**2):Math.hypot(x-g.cx,y-g.cy)/g.r));
    let index=1;while(index<g.stops.length-1&&g.stops[index].offset<t)index++;
    const a=g.stops[index-1],b=g.stops[index],f=(t-a.offset)/(b.offset-a.offset);
    for(let k=0;k<3;k++)out[k]=colors[index-1][k]*(1-f)+colors[index][k]*f;
    return out;
  };
  const nearest=(rgba:NumericArray,i:number,x:number,y:number)=>{
    let best=Infinity,color=-1;
    for(let c=0;c<palette.length;c++){const rgb=sample(c,x+.5,y+.5);let d=0;for(let k=0;k<3;k++)d+=(rgb[k]-rgba[i*4+k])**2;if(d<best){best=d;color=c;}}
    return color;
  };
  return {sample,nearest};
}
export function coreBlackMetrics(labels: NumericArray,rendered: NumericArray,palette: Pick<PaletteColor,"rgb"|"gradient">[],black: number,w: number,h: number,region?: NumericArray) {
  if(palette[black]?.gradient)black=-2;
  let blackPixels=0,renderMissingBlackPixels=0,coreBlackPixels=0,coreColorPixels=0,coreMissingBlackPixels=0,coreExtraBlackPixels=0;
  const diff=new Uint8ClampedArray(w*h*4);
  const {nearest}=corePaletteSampler(palette);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++) {
    const i=y*w+x,isBlack=labels[i]===black;
    if(labels[i]<0||region&&!region[i])continue;
    const color=nearest(rendered,i,x,y);
    const renderedBlack=rendered[i*4+3]>=128&&color===black;
    if(isBlack){blackPixels++;if(!renderedBlack)renderMissingBlackPixels++;}
    let core=true;
    for(let dy=-1;dy<=1&&core;dy++)for(let dx=-1;dx<=1;dx++)if(x+dx>=0&&y+dy>=0&&x+dx<w&&y+dy<h&&(labels[(y+dy)*w+x+dx]<0||(labels[(y+dy)*w+x+dx]===black)!==isBlack)){core=false;break;}
    const gray=isBlack?105:238,offset=i*4;diff[offset]=gray;diff[offset+1]=gray;diff[offset+2]=gray;diff[offset+3]=255;
    if(!core)continue;
    if(isBlack){coreBlackPixels++;if(!renderedBlack){coreMissingBlackPixels++;diff[offset]=255;diff[offset+1]=0;diff[offset+2]=0;}}
    else {coreColorPixels++;if(renderedBlack){coreExtraBlackPixels++;diff[offset]=0;diff[offset+1]=80;diff[offset+2]=255;}}
  }
  return {blackPixels,renderMissingBlackPixels,renderMissingBlackRatio:renderMissingBlackPixels/(blackPixels||1),coreBlackPixels,coreColorPixels,coreMissingBlackPixels,coreExtraBlackPixels,coreMissingBlackRatio:coreMissingBlackPixels/(coreBlackPixels||1),coreExtraBlackRatio:coreExtraBlackPixels/(coreColorPixels||1),method:CORE_METHOD,diff};
}
