import { cleanTextureStrokes, reducedLuma } from './textureStrokes';
import type { ImagePixels } from './imagePixels';
import { processBlurSharpen } from './blurSharpen';

type Strength = 'light' | 'medium' | 'strong';

/** 滑窗局部均值，列缓冲随行扫描，边界延展。 */
function boxMean(input: Float32Array, w: number, h: number, radius: number) {
  const row = new Float32Array(input.length), output = new Float32Array(input.length);
  const divisor = radius * 2 + 1, sums = new Float64Array(w);
  for (let y = 0; y < h; y++) {
    const start = y * w;
    let sum = (radius + 1) * input[start];
    for (let d = 1; d <= radius; d++) sum += input[start + Math.min(w - 1, d)];
    for (let x = 0; x < w; x++) {
      row[start+x] = sum / divisor;
      sum += input[start+Math.min(w-1,x+radius+1)] - input[start+Math.max(0,x-radius)];
    }
  }
  for (let x = 0; x < w; x++) sums[x] = row[x] * (radius + 1);
  for (let d = 1; d <= radius; d++) for (let x = 0; x < w; x++) sums[x] += row[Math.min(h-1,d)*w+x];
  for (let y = 0; y < h; y++) {
    const bottom = Math.min(h-1,y+radius+1)*w, top = Math.max(0,y-radius)*w;
    for (let x = 0; x < w; x++) {
      output[y*w+x] = sums[x] / divisor;
      sums[x] += row[bottom+x] - row[top+x];
    }
  }
  return output;
}

function luma(pixels: Uint8ClampedArray) {
  return Float32Array.from({length: pixels.length / 4}, (_, i) => {
    const p = i * 4, a = pixels[p+3] / 255;
    return ((54*pixels[p] + 183*pixels[p+1] + 19*pixels[p+2]) / 256)*a + 255*(1-a);
  });
}

/** 细尺度梯度、非极大抑制、双阈值连通追踪。较粗尺度的对比度控制纹理碎线。 */
function structuralInk(fine: Float32Array, broad: Float32Array, w: number, h: number, strength: Strength) {
  const n = w*h, magnitude = new Float32Array(n), angle = new Int32Array(n);
  const confidence = new Float32Array(n), kept = new Uint8Array(n);
  const low = {light: 2.2, medium: 3.2, strong: 5}[strength];
  const high = {light: 6, medium: 9, strong: 13}[strength];
  for (let y=1; y<h-1; y++) for (let x=1; x<w-1; x++) {
    const p=y*w+x;
    const dx=(3*(fine[p-w+1]-fine[p-w-1]) + 10*(fine[p+1]-fine[p-1]) + 3*(fine[p+w+1]-fine[p+w-1]))/32;
    const dy=(3*(fine[p+w-1]-fine[p-w-1]) + 10*(fine[p+w]-fine[p-w]) + 3*(fine[p+w+1]-fine[p-w+1]))/32;
    magnitude[p] = Math.hypot(dx,dy);
    angle[p] = Math.abs(dy)<.414*Math.abs(dx) ? 1 : Math.abs(dx)<.414*Math.abs(dy) ? w : dx*dy>0 ? w+1 : w-1;
  }
  const offsets = [-w-1,-w,-w+1,-1,1,w-1,w,w+1];
  const queue = new Int32Array(n);
  for (let p=w+1; p<n-w-1; p++) {
    const m=magnitude[p], d=angle[p];
    if (m<low || m<magnitude[p-d] || m<=magnitude[p+d]) continue;
    const coarse = Math.hypot(broad[p+1]-broad[p-1], broad[p+w]-broad[p-w]);
    confidence[p] = m * Math.min(1, .25 + coarse / (m+1));
  }
  for (let seed=w+1; seed<n-w-1; seed++) {
    if (kept[seed] || confidence[seed]<high) continue;
    queue[0]=seed; kept[seed]=1;
    let head=0, tail=1;
    while (head<tail) {
      const p=queue[head++];
      for (const offset of offsets) {
        const q=p+offset;
        if (!kept[q] && confidence[q]>=low) { kept[q]=1; queue[tail++]=q; }
      }
    }
    if (tail < 8) for (let i=0; i<tail; i++) kept[queue[i]]=2;
  }
  const ink = new Float32Array(n);
  for (let p=w+1; p<n-w-1; p++) {
    if (kept[p]!==1) continue;
    const strength = Math.min(225, 65 + 25*Math.sqrt(confidence[p]));
    ink[p] = Math.max(ink[p],strength);
    for (const d of [-1,1,-w,w]) ink[p+d]=Math.max(ink[p+d],strength*.12);
  }
  return ink;
}

/** 白纸上的负局部对比线条补回睫毛、饰件刻线等内部结构。色稿以平滑亮度作为引导。 */
function lineInk(luminance: Float32Array, w: number, h: number, strength: Strength) {
  const scale = Math.max(.5, Math.max(w,h)/1536);
  const narrow = Math.max(1,Math.round(({light:1,medium:1.3,strong:2}[strength])*scale));
  const middle = Math.max(2,Math.round(({light:3,medium:4,strong:6}[strength])*scale));
  const fine = boxMean(boxMean(luminance,w,h,narrow),w,h,narrow);
  const broad = boxMean(boxMean(fine,w,h,middle),w,h,middle);
  const ink = structuralInk(fine,broad,w,h,strength);
  const shoulder = {light:2.5,medium:4,strong:7}[strength];
  for(let i=0; i<fine.length; i++) {
    const detail = fine[i]*.3 + luminance[i]*.7;
    const contrast = (broad[i]-detail) * Math.min(2,130/(45+broad[i]));
    const dark = Math.max(0, contrast-shoulder);
    ink[i] = Math.max(ink[i], Math.min(226,dark*8.5));
  }
  return ink;
}

export function buildTextureGuides(image: ImagePixels, strength: Strength) {
  const { width, height } = image, lumaPixels = luma(image.data);
  const small = reducedLuma(lumaPixels, width, height);
  const fine = lineInk(lumaPixels, width, height, strength);
  const broad = lineInk(small.data, small.width, small.height, strength);
  const line = cleanTextureStrokes(fine, broad, width, height, small.width, small.height, boxMean);
  return {line, color: buildTextureColor(image, strength)};
}

export function buildTextureColor(image: ImagePixels, strength: Strength) {
  const { width:w, height:h, data } = image;
  const scale = Math.max(.5, Math.max(w,h)/1536);
  const blurRadius = Math.max(.8, ({light:5,medium:14,strong:27}[strength])*scale);
  const color = processBlurSharpen(data,w,h,{mode:'blur',radius:blurRadius,dither:false}).pixels;
  const guide = luma(color), radius = Math.max(2, Math.round(12 * scale * ({light:.7,medium:1,strong:1.5}[strength])));
  const mean = boxMean(guide,w,h,radius);
  const variance = boxMean(guide.map(v=>v*v),w,h,radius);
  for(let i=0; i<variance.length; i++) variance[i]=Math.max(0,variance[i]-mean[i]*mean[i]) + 180;
  for(let c=0;c<3;c++){
    const channel=Float32Array.from({length:guide.length},(_,i)=>color[i*4+c]);
    const meanChannel=boxMean(channel,w,h,radius), a=boxMean(channel.map((v,i)=>v*guide[i]),w,h,radius);
    for(let i=0;i<a.length;i++){
      a[i]=(a[i]-mean[i]*meanChannel[i])/variance[i];
      meanChannel[i]-=a[i]*mean[i];
    }
    const gain=boxMean(a,w,h,radius), offset=boxMean(meanChannel,w,h,radius);
    for(let i=0;i<guide.length;i++){
      // 透明边缘沿用上一阶段的预乘高斯颜色。
      if(color[i*4+3]===255)color[i*4+c]=gain[i]*guide[i]+offset[i];
    }
  }
  return color;
}

