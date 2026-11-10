import {loadImg} from './maskCanvas';
import type {SceneRegion} from './types';
import {repairSemanticMask,mergeSemanticRetry,semanticRepairSummary,type SemanticRepairOptions,type SemanticRepairReport,type SemanticRepairEntry} from './semanticCutoutRepair';

type MaskSource={id?:string;src:string};
type SemanticMaskRepair={regions:SceneRegion[];options?:SemanticRepairOptions;retry?:(regions:SceneRegion[])=>Promise<{regions:{id:string;src?:string;error?:string}[]}>;onProgress?:(s:string)=>void};

/** 原图颜色不变，仅合并分割蒙版和原始透明度。 */
export async function composeSemanticMask(src:string,valid:MaskSource[],signal:AbortSignal,repair?:SemanticMaskRepair){
  const original=await loadImg(src);signal.throwIfAborted();
  const w=original.naturalWidth,h=original.naturalHeight;
  if(w*h>32_000_000)throw Error('图片超过3200万像素，请先缩小尺寸');
  const canvas=document.createElement('canvas');canvas.width=w;canvas.height=h;
  const ctx=canvas.getContext('2d',{willReadFrequently:true})!;ctx.drawImage(original,0,0);
  const pixels=ctx.getImageData(0,0,w,h),alpha=new Uint8Array(w*h),mask=document.createElement('canvas');mask.width=w;mask.height=h;
  const mc=mask.getContext('2d',{willReadFrequently:true})!;
  const report:SemanticRepairReport={fillHoles:repair?.options?.fillHoles!==false,retryMissing:repair?.options?.retryMissing!==false,retryCount:0,regions:[]};
  const prepared=new Map<string,{region:SceneRegion;result:ReturnType<typeof repairSemanticMask>;entry:SemanticRepairEntry;retrySrc?:string}>();
  if(repair){
    const factor=Math.min(1,768/Math.max(w,h)),small=document.createElement('canvas');small.width=Math.max(1,Math.round(w*factor));small.height=Math.max(1,Math.round(h*factor));
    const sc=small.getContext('2d',{willReadFrequently:true})!;sc.drawImage(original,0,0,small.width,small.height);
    const image=sc.getImageData(0,0,small.width,small.height);
    const readMask=async(source:string)=>{const im=await loadImg(source);signal.throwIfAborted();sc.clearRect(0,0,small.width,small.height);sc.drawImage(im,0,0,small.width,small.height);const rgba=sc.getImageData(0,0,small.width,small.height).data;return Uint8Array.from({length:small.width*small.height},(_,i)=>rgba[i*4]);};
    for(const source of valid){
      const region=repair.regions.find(r=>r.id===source.id);if(!region)throw Error('关键词分割结果缺少对应目标');
      const result=repairSemanticMask(image,await readMask(source.src),region,repair.options);
      const entry:SemanticRepairEntry={id:region.id,holesFilled:result.holesFilled,filledPixels:result.filledPixels,clippedPixels:result.clippedPixels,suggestedPoints:result.retryPoints,retry:report.retryMissing?'not-needed':'disabled'};
      report.regions.push(entry);prepared.set(region.id,{region,result,entry});
    }
    const pending=[...prepared.values()].filter(p=>p.result.retryPoints.length);
    if(pending.length&&repair.retry){
      signal.throwIfAborted();report.retryCount=1;repair.onProgress?.('已检查内部缺口，正在补点重算 1 次…');
      const requests=pending.map(p=>({...p.region,positivePoints:[...p.region.positivePoints??[],...p.result.retryPoints]}));
      try{
        // 每次抠图最多再发一批本地请求，不重新请求视觉模型，也不循环补算。
        const retries=await repair.retry(requests);signal.throwIfAborted();
        for(const p of pending){
          const retry=retries.regions.find(r=>r.id===p.region.id),request=requests.find(r=>r.id===p.region.id)!;
          if(!retry?.src||retry.error){p.entry.retry='failed';p.entry.reason='本地补点未完成，保留原蒙版';continue;}
          const merged=mergeSemanticRetry(p.result.alpha,await readMask(retry.src),image,request);
          p.entry.retry=merged.accepted?'accepted':'rejected';p.entry.reason=merged.reason;
          if(merged.accepted){
            const next=repairSemanticMask(image,merged.alpha,p.region,{...repair.options,retryMissing:false});
            for(let i=0;i<next.added.length;i++)next.added[i]|=p.result.added[i];
            p.entry.holesFilled+=next.holesFilled;p.entry.filledPixels+=next.filledPixels;p.result=next;p.retrySrc=retry.src;
          }
        }
      }catch(e){signal.throwIfAborted();if(e instanceof Error&&e.name==='AbortError')throw e;for(const p of pending)if(p.entry.retry==='not-needed'){p.entry.retry='failed';p.entry.reason='本地补点失败，保留原蒙版';}}
    }else for(const p of pending)p.entry.retry='unavailable';
  }
  for(const region of valid){
    const image=await loadImg(region.src);signal.throwIfAborted();mc.clearRect(0,0,w,h);mc.drawImage(image,0,0,w,h);const data=mc.getImageData(0,0,w,h).data;
    const p=region.id?prepared.get(region.id):undefined;let retry:Uint8ClampedArray|undefined;
    if(p?.retrySrc){const im=await loadImg(p.retrySrc);signal.throwIfAborted();mc.clearRect(0,0,w,h);mc.drawImage(im,0,0,w,h);retry=mc.getImageData(0,0,w,h).data;}
    let repaired:Uint8Array|undefined;
    if(p){
      // 补点在缩略图上规划，填孔按原尺寸连通块执行，避免放大修补格把一个孔切成许多针孔。
      const native=Uint8Array.from({length:w*h},(_,i)=>data[i*4]),image={width:w,height:h,data:pixels.data};
      const first=repairSemanticMask(image,native,p.region,{fillHoles:report.fillHoles,retryMissing:false});
      p.entry.holesFilled=first.holesFilled;p.entry.filledPixels=first.filledPixels;p.entry.clippedPixels=first.clippedPixels;repaired=first.alpha;
      if(retry){
        for(let i=0;i<native.length;i++)native[i]=Math.max(first.alpha[i],retry[i*4]);
        const next=repairSemanticMask(image,native,p.region,{fillHoles:report.fillHoles,retryMissing:false});
        p.entry.holesFilled+=next.holesFilled;p.entry.filledPixels+=next.filledPixels;repaired=next.alpha;
      }
    }
    for(let y=0;y<h;y++){
      if(y%128===0){signal.throwIfAborted();await new Promise<void>(r=>setTimeout(r,0));}
      for(let x=0;x<w;x++){
        const i=y*w+x;alpha[i]=Math.max(alpha[i],repaired?.[i]??data[i*4]);
      }
    }
  }
  for(let y=0;y<h;y++){if(y%128===0){signal.throwIfAborted();await new Promise<void>(r=>setTimeout(r,0));}for(let x=0;x<w;x++){const i=y*w+x;pixels.data[i*4+3]=Math.round(pixels.data[i*4+3]*alpha[i]/255);}}
  ctx.putImageData(pixels,0,0);signal.throwIfAborted();
  return {src:canvas.toDataURL('image/png'),width:w,height:h,repairReport:report,repairSummary:repair?semanticRepairSummary(report):undefined};
}
