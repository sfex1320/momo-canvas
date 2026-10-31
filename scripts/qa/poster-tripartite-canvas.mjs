// 本轮离线@napi-rs/canvas的混合字符TextMetrics漏算末尾“瓶”；用真实字形像素校正测量。
// 只作用于QA注入的Canvas，不改变产品的浏览器Canvas或PSD字号、位置。
export function measuredCanvasFactory(nativeCreate){
 const cache=new Map();
 return (w,h)=>{
  const canvas=nativeCreate(w,h),ctx=canvas.getContext('2d'),measure=ctx.measureText.bind(ctx);
  ctx.measureText=text=>{
   const key=[ctx.font,ctx.textAlign,ctx.letterSpacing,text].join('|');if(cache.has(key))return cache.get(key);
   const m=measure(text),size=Number(ctx.font.match(/([\d.]+)px/)?.[1]??16),pad=Math.ceil(size*2),width=Math.ceil(m.width+pad*2+size),height=Math.ceil(size*5);
   const probe=nativeCreate(width,height),p=probe.getContext('2d');p.font=ctx.font;p.letterSpacing=ctx.letterSpacing;p.textAlign=ctx.textAlign;p.textBaseline='alphabetic';p.fillStyle='#000';
   const x=ctx.textAlign==='center'?width/2:ctx.textAlign==='right'?width-pad:pad,y=pad;p.fillText(text,x,y);
   const data=p.getImageData(0,0,width,height).data;let minX=width,minY=height,maxX=-1,maxY=-1;
   for(let row=0;row<height;row++)for(let col=0;col<width;col++)if(data[(row*width+col)*4+3]>0){minX=Math.min(minX,col);maxX=Math.max(maxX,col);minY=Math.min(minY,row);maxY=Math.max(maxY,row);}
   const corrected=maxX<0?m:{...m,actualBoundingBoxLeft:x-minX,actualBoundingBoxRight:maxX+1-x,actualBoundingBoxAscent:y-minY,actualBoundingBoxDescent:maxY+1-y};cache.set(key,corrected);return corrected;
  };
  return canvas;
 };
}
