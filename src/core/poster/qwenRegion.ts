import type {PosterLayer,ImageResultDiagnostic} from '../types';
import type {PosterRenderer} from './export';

/** 小元素整层补齐先聚焦已有实体，再原位还原，避免大片透明画布诱发整张海报重绘。 */
export async function qwenForegroundRegion(src:string,target:Pick<PosterLayer,'name'|'attachments'>,prompt:string,renderer:PosterRenderer,generate:(r:{width:number;height:number;prompt:string;references:string[];transparent:boolean})=>Promise<string>,regenerate=false){
 const image=await renderer.loadImage(src) as HTMLImageElement,w=image.naturalWidth||image.width,h=image.naturalHeight||image.height;
 const full=renderer.createCanvas(w,h),ctx=full.getContext('2d')!;ctx.drawImage(image,0,0);const data=ctx.getImageData(0,0,w,h).data;
 let x0=w,y0=h,x1=0,y1=0;
 for(let y=0;y<h;y++)for(let x=0;x<w;x++)if(data[(y*w+x)*4+3]>=16){x0=Math.min(x0,x);y0=Math.min(y0,y);x1=Math.max(x1,x+1);y1=Math.max(y1,y+1);}
 if(x1<=x0||y1<=y0)throw Error('当前层没有可补齐实体');
 const margin=Math.max(16,Math.round(Math.max(x1-x0,y1-y0)*.12));x0=Math.max(0,x0-margin);y0=Math.max(0,y0-margin);x1=Math.min(w,x1+margin);y1=Math.min(h,y1+margin);
 const cw=x1-x0,ch=y1-y0,rw=Math.max(64,Math.round(cw/32)*32),rh=Math.max(64,Math.round(ch/32)*32);
 const crop=renderer.createCanvas(rw,rh);crop.getContext('2d')!.drawImage(image,x0,y0,cw,ch,0,0,rw,rh);
 const instruction=regenerate?`重新设计一件独立元素。参考图仅用于确定位置、朝向、构图范围；新外形、材质和附属品以用户要求为准，不复制旧物件。保持输出画幅，物体外真实透明，不绘制场景或独立投影。${prompt}`:`参考图只展示「${target.name}」这一件独立物体。修复这件物体自身缺失的边缘，严格保持参考外形、材质、颜色和构图比例。${target.attachments?.length?`完整保留其固定部件：${target.attachments.join('、')}。`:''}输出仍仅有参考物体，周围真实透明，不新增物件或场景。${prompt}`;
 const raw=await generate({width:rw,height:rh,prompt:instruction,references:[crop.toDataURL('image/png')],transparent:true});
 const result=await renderer.loadImage(raw) as HTMLImageElement,aw=result.naturalWidth||result.width,ah=result.naturalHeight||result.height;
 if(!aw||!ah||Math.max(aw,ah)>8192||aw*ah>24_000_000)throw Error('局部候选超出安全尺寸，原始结果已保留');
 if(Math.abs((aw/ah)/(rw/rh)-1)>.015)throw Error('局部补齐返回画幅不符，原始候选已保留');
 const check=renderer.createCanvas(aw,ah),cc=check.getContext('2d')!;cc.drawImage(result,0,0);const pixels=cc.getImageData(0,0,aw,ah).data;let visible=0,transparent=0;
 for(let i=3;i<pixels.length;i+=4){if(pixels[i]>=16)visible++;if(pixels[i]<240)transparent++;}
 if(visible<4||transparent<Math.max(4,aw*ah*.01))throw Error('局部前景未返回有效透明区域；不能靠补回空画布伪造透明结果');
 ctx.clearRect(0,0,w,h);ctx.drawImage(result,x0,y0,cw,ch);
 const diagnostic:ImageResultDiagnostic={requestedSize:`${rw}x${rh}`,actual:{w:aw,h:ah},notice:`局部请求 ${rw}×${rh}，模型返回 ${aw}×${ah}；按原位置合回 ${w}×${h} 图层。`};
 return {src:full.toDataURL('image/png'),raw,diagnostic,rect:[x0,y0,cw,ch]};
}
