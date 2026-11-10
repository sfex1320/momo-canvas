import {composeSemanticMask} from '../../src/core/semanticMask';
import type {SceneRegion} from '../../src/core/types';

const load=(src:string)=>new Promise<HTMLImageElement>((resolve,reject)=>{const im=new Image();im.onload=()=>resolve(im);im.onerror=()=>reject(Error('离线图片读取失败'));im.src=src;});

/** 覆盖率是框内占比，不是没有人工真值的对象召回率。孔洞使用 8 邻域。 */
export function maskMetrics(alpha:Uint8Array,width:number,height:number,region:SceneRegion){
  const p=region.polygon,left=Math.max(0,Math.floor(Math.min(...p.map(v=>v[0]))*width)),right=Math.min(width,Math.ceil(Math.max(...p.map(v=>v[0]))*width));
  const top=Math.max(0,Math.floor(Math.min(...p.map(v=>v[1]))*height)),bottom=Math.min(height,Math.ceil(Math.max(...p.map(v=>v[1]))*height));
  let foreground=0,outside=0,holeCount=0,holeArea=0;
  for(let i=0;i<alpha.length;i++)if(alpha[i]>=128){foreground++;const x=i%width,y=Math.floor(i/width);if(x<left||x>=right||y<top||y>=bottom)outside++;}
  const seen=new Uint8Array(alpha.length),queue=new Int32Array(alpha.length);
  for(let i=0;i<alpha.length;i++){
    if(alpha[i]>=128||seen[i])continue;
    let head=0,tail=1,edge=false;queue[0]=i;seen[i]=1;
    while(head<tail){const k=queue[head++],x=k%width,y=Math.floor(k/width);if(x<=left||x>=right-1||y<=top||y>=bottom-1)edge=true;
      for(let yy=Math.max(0,y-1);yy<=Math.min(height-1,y+1);yy++)for(let xx=Math.max(0,x-1);xx<=Math.min(width-1,x+1);xx++){const next=yy*width+xx;if(alpha[next]<128&&!seen[next]){seen[next]=1;queue[tail++]=next;}}
    }
    if(!edge){holeCount++;holeArea+=tail;}
  }
  const hit=(point:number[])=>alpha[Math.min(height-1,Math.floor(point[1]*height))*width+Math.min(width-1,Math.floor(point[0]*width))]>=128;
  const positives=region.positivePoints??[],negatives=region.negativePoints??[];
  return {width,height,foregroundPixels:foreground,boxPixels:(right-left)*(bottom-top),boxCoverage:(foreground-outside)/Math.max(1,(right-left)*(bottom-top)),enclosedHoleCount:holeCount,enclosedHoleArea:holeArea,outsidePixels:outside,outsideRatio:outside/Math.max(1,foreground),positiveHits:positives.filter(hit).length,positiveCount:positives.length,negativeHits:negatives.filter(hit).length};
}

export async function inspectSemanticMask(src:string,maskSrc:string,region:SceneRegion,channel:'red'|'alpha'='red',suggestions:number[][]=[]){
  const source=await load(src),mask=await load(maskSrc),w=source.naturalWidth,h=source.naturalHeight;
  const canvas=document.createElement('canvas');canvas.width=w;canvas.height=h;const ctx=canvas.getContext('2d',{willReadFrequently:true})!;
  ctx.drawImage(mask,0,0,w,h);const rgba=ctx.getImageData(0,0,w,h),alpha=Uint8Array.from({length:w*h},(_,i)=>rgba.data[i*4+(channel==='red'?0:3)]);
  const metrics=maskMetrics(alpha,w,h,region);
  for(let i=0;i<alpha.length;i++)rgba.data.set([alpha[i],alpha[i],alpha[i],255],i*4);
  ctx.putImageData(rgba,0,0);const maskPng=canvas.toDataURL('image/png');
  ctx.clearRect(0,0,w,h);ctx.drawImage(source,0,0);const overlay=ctx.getImageData(0,0,w,h);
  for(let i=0;i<alpha.length;i++)if(alpha[i]>=128){const k=i*4;overlay.data[k]=Math.round(overlay.data[k]*.55);overlay.data[k+1]=Math.round(overlay.data[k+1]*.55+180*.45);overlay.data[k+2]=Math.round(overlay.data[k+2]*.55+255*.45);}
  ctx.putImageData(overlay,0,0);
  suggestions.forEach(([x,y],n)=>{ctx.beginPath();ctx.arc(x*w,y*h,9,0,Math.PI*2);ctx.fillStyle='#ff9b25';ctx.fill();ctx.lineWidth=3;ctx.strokeStyle='#181818';ctx.stroke();ctx.font='bold 24px sans-serif';ctx.fillStyle='#181818';ctx.fillText(String(n+1),x*w+13,y*h+8);});
  const preview=document.createElement('canvas');preview.width=Math.min(960,w);preview.height=Math.round(h*preview.width/w);preview.getContext('2d')!.drawImage(canvas,0,0,preview.width,preview.height);
  return {metrics,maskPng,overlayPng:preview.toDataURL('image/png')};
}

Object.assign(window,{p18sam:{composeSemanticMask,inspectSemanticMask}});
