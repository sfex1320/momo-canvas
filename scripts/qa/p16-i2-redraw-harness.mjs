/** I2 专用：沿用 T2 的图1/图2像素差模型桩，不读取产品蒙版、OCR 结果或样本坐标。 */
import assert from 'node:assert/strict';
export const redrawSource=`
const q=window.qa,originalReset=q.reset;
q.reset=(...args)=>{q.modelReply=undefined;q.recognizeReply=undefined;return originalReset(...args);};
q.canvas=async src=>{const im=new Image();im.src=src;await im.decode();const c=document.createElement('canvas');c.width=im.naturalWidth;c.height=im.naturalHeight;c.getContext('2d').drawImage(im,0,0);return c;};
q.annotationReply=async(source,annotation,fill)=>{
 const [canvas,marked]=await Promise.all([q.canvas(source),q.canvas(annotation)]),width=canvas.width,height=canvas.height;
 if(marked.width!==width||marked.height!==height)throw Error('图1与图2尺寸不一致');
 const ctx=canvas.getContext('2d'),original=ctx.getImageData(0,0,width,height),output=ctx.getImageData(0,0,width,height),overlay=marked.getContext('2d').getImageData(0,0,width,height).data;
 const mask=new Uint8Array(width*height),tint=[255,34,34],regions=[];let markedPixels=0,redTintPixels=0;
 for(let i=0;i<mask.length;i++){
  const n=i*4;if(original.data.subarray(n,n+4).every((v,c)=>v===overlay[n+c]))continue;
  mask[i]=1;markedPixels++;
  if(tint.every((v,c)=>Math.abs(overlay[n+c]-(original.data[n+c]*.45+v*.55))<=2)&&overlay[n+3]===original.data[n+3])redTintPixels++;
 }
 if(!markedPixels)throw Error('图2没有标出文字范围');
 const queue=new Uint32Array(mask.length);
 for(let start=0;start<mask.length;start++){
  if(mask[start]!==1)continue;
  let head=0,tail=1,left=width,top=height,right=0,bottom=0;queue[0]=start;mask[start]=2;
  while(head<tail){
   const i=queue[head++],x=i%width,y=Math.floor(i/width);left=Math.min(left,x);top=Math.min(top,y);right=Math.max(right,x);bottom=Math.max(bottom,y);
   for(const next of [x?i-1:-1,x+1<width?i+1:-1,y?i-width:-1,y+1<height?i+width:-1])if(next>=0&&mask[next]===1){mask[next]=2;queue[tail++]=next;}
  }
  const pad=Math.max(2,Math.round(Math.min(right-left+1,bottom-top+1)*.12)),bins=new Uint32Array(4*256);let samples=0;
  for(let y=Math.max(0,top-pad);y<=Math.min(height-1,bottom+pad);y++)for(let x=Math.max(0,left-pad);x<=Math.min(width-1,right+pad);x++){
   if(x>=left&&x<=right&&y>=top&&y<=bottom||mask[y*width+x])continue;
   const n=(y*width+x)*4;for(let c=0;c<4;c++)bins[c*256+original.data[n+c]]++;samples++;
  }
  if(!samples)throw Error('标注外圈没有可采样的背景');
  const color=Array.from({length:4},(_,c)=>{let count=0;for(let v=0;v<256;v++){count+=bins[c*256+v];if(count>samples/2)return v;}return 255;});
  if(fill)for(let i=0;i<tail;i++)for(let c=0;c<4;c++)output.data[queue[i]*4+c]=color[c];
  regions.push({box:[left,top,right-left+1,bottom-top+1],pixels:tail,color,samples});
 }
 let changed=0,outsideChanged=0,maxOutsideDelta=0;
 for(let i=0;i<mask.length;i++){
  const n=i*4,delta=Math.max(...Array.from({length:4},(_,c)=>Math.abs(original.data[n+c]-output.data[n+c])));
  if(delta){changed++;if(!mask[i])outsideChanged++;}if(!mask[i])maxOutsideDelta=Math.max(maxOutsideDelta,delta);
 }
 ctx.putImageData(output,0,0);
 return {src:fill?canvas.toDataURL():source,reference:{width,height,markedPixels,redTintPixels,regions,changed,outsideChanged,maxOutsideDelta}};
};
q.resetText=(count=6,behavior='obedient')=>{
 const j=q.reset(count,true),c=document.createElement('canvas');c.width=180;c.height=120;const x=c.getContext('2d');
 x.fillStyle='#eeeeee';x.fillRect(0,0,180,120);x.fillStyle='#113355';x.fillRect(12,12,14,12);x.fillRect(130,80,25,20);
 x.fillStyle='#111111';x.font='18px Arial';x.fillText('Known',35,52);const src=c.toDataURL();
 j.sourceSrc=src;j.items=j.items.map(i=>({...i,textConversion:{...i.textConversion,baseSrc:src}}));
 q.useBoard.setState({nodes:q.useBoard.getState().nodes.map(n=>({...n,data:{...n.data,src,quickElementJob:j}}))});
 q.recognizeReply=async image=>{
  const c=await q.canvas(image),data=c.getContext('2d').getImageData(0,0,c.width,c.height).data;
  for(let n=0;n<data.length;n+=4)if(data[n+3]>200&&data[n]<60&&data[n+1]<60&&data[n+2]<60)return [{text:'Known',confidence:.99,polygon:[[35,35],[90,35],[90,55],[35,55]]}];
  return [];
 };
 q.modelReply=async(card,req,call)=>{
  req.signal.throwIfAborted();q.redrawCard=card;call.cardId=card.id;call.model=card.model;call.lamaBefore=q.locals.filter(r=>r.kind==='lama').length;
  if(req.refImages.length===2&&!req.mask){
   call.kind='redraw';const reply=await q.annotationReply(req.refImages[0],req.refImages[1],behavior==='obedient');call.reference=reply.reference;call.output=reply.src;
  }else{
   if(behavior==='obedient')throw Error('听话模型的主重绘必须收到图1和图2');
   if(req.refImages.length!==1||!req.mask)throw Error('额外去字必须带一张原图和原生蒙版');
   call.kind='inpaint';call.output=req.refImages[0];
  }
  return call.output;
 };
 return j;
};
q.recheckText=async result=>{
 const before={requests:q.requests.length,usage:q.usage.length};let items=result.items;
 for(let round=0;round<2;round++)items=await Promise.all(items.map(i=>q.text.autoCleanPartText(i,new AbortController().signal,undefined,undefined,{card:q.redrawCard})));
 return {...await q.redrawSummary({...result,items}),rechecks:{rounds:2,before,after:{requests:q.requests.length,usage:q.usage.length}}};
};
q.redrawSummary=async result=>{
 const items=await Promise.all(result.items.map(async i=>{
  const first=q.requests.find(r=>r.kind==='redraw'&&r.id===Number(i.id)),[before,after]=await Promise.all([q.canvas(result.sourceSrc),q.canvas(i.result.src)]),a=before.getContext('2d').getImageData(0,0,before.width,before.height).data,b=after.getContext('2d').getImageData(0,0,after.width,after.height).data;
  let changed=0,outsideChanged=0,maxOutsideDelta=0,sourceInputChanged=0;
  // 对最终产品底板再独立比较一次；保护范围仍只从收到的两张图的差值得到。
  const original=await q.canvas(first.refs[0]),annotation=await q.canvas(first.refs[1]),p=original.getContext('2d').getImageData(0,0,before.width,before.height).data,m=annotation.getContext('2d').getImageData(0,0,before.width,before.height).data;
  for(let n=0;n<a.length;n+=4){const delta=Math.max(...Array.from({length:4},(_,c)=>Math.abs(a[n+c]-b[n+c]))),marked=Array.from({length:4},(_,c)=>p[n+c]!==m[n+c]).some(Boolean);if(Array.from({length:4},(_,c)=>p[n+c]!==a[n+c]).some(Boolean))sourceInputChanged++;if(delta){changed++;if(!marked)outsideChanged++;}if(!marked)maxOutsideDelta=Math.max(maxOutsideDelta,delta);}
  const residuals=await q.recognizeReply(i.result.src);
  return {id:i.id,status:i.status,directModelAccepted:i.result.src===first.output&&i.result.rawSrc===first.output&&!i.result.textCheckError&&!i.result.textResiduals?.length&&!residuals.length,candidate:i.textConversion.candidate?{adopted:i.textConversion.candidate.adopted,residuals:i.textConversion.candidate.residuals}:null,removal:i.result.textRemoval,residuals:i.result.textResiduals,textCheckError:i.result.textCheckError,changed,outsideChanged,maxOutsideDelta,sourceInputChanged,timings:i.result.timings};
 }));
 return {peak:q.modelPeak,localPeak:q.localPeak,requests:q.requests.map(r=>({id:r.id,kind:r.kind,cardId:r.cardId,model:r.model,refs:r.refs.length,hasMask:!!r.mask,lamaBefore:r.lamaBefore,reference:r.reference})),usage:q.usage.map(r=>({card:r.card,ok:r.ok,images:r.images})),ocr:q.locals.filter(r=>r.kind==='ocr').length,options:q.locals.filter(r=>r.kind==='ocr').map(r=>r.options),lama:q.locals.filter(r=>r.kind==='lama').length,items,percent:q.progress.filter(p=>Number.isFinite(p.percent)).map(p=>p.percent),stages:q.progress.map(p=>p.stage)};
};
`;

export function assertTextRedraw(value,count,{uncooperative=false}={}){
 assert.equal(value.peak,3,'默认全局模型上限须实际达到 3');
 assert.equal(value.localPeak,2,'本地处理必须用独立上限 2');
 assert.deepEqual(value.items.map(i=>i.id),Array.from({length:count},(_,id)=>String(id)),'件数、归属和顺序保持完整');
 assert.equal(value.requests.length,count*(uncooperative?2:1));
 assert.equal(value.usage.length,value.requests.length,'计费记录与实际模型调用逐次一致');
 assert.ok(value.usage.every(r=>r.ok&&r.images===1&&r.card==='qa'));
 assert.equal(value.usage.reduce((n,r)=>n+r.images,0),value.requests.length,'计费图片数与调用数一致');
 assert.equal(value.requests.filter(r=>r.kind==='redraw').length,count);
 assert.equal(value.requests.filter(r=>r.kind==='inpaint').length,uncooperative?count:0);
 for(let id=0;id<count;id++)assert.equal(value.requests.filter(r=>r.kind==='redraw'&&r.id===id).length,1,'每件仅一次主重绘');
 assert.ok(value.requests.every(r=>r.cardId==='qa'&&r.model==='gpt-image-2.5'));
 const main=value.requests.filter(r=>r.kind==='redraw');
 assert.ok(main.every(r=>r.refs===2&&!r.hasMask&&r.reference.markedPixels>0&&r.reference.redTintPixels===r.reference.markedPixels));
 // P16 新流程重绘前不再做 LaMa 预处理，包括模型槽占用期间；次数必须为 0。
 assert.ok(main.every(r=>r.lamaBefore===0));assert.equal(value.lama,0);
 assert.equal(value.ocr,count*(uncooperative?2:1),'仅结果复检；带残字时追加一次修后复检，不重复扫描');
 assert.ok(value.options.every(o=>o?.maxLongEdge===2048&&o.tiles==='auto'));
 assert.equal(value.percent.at(-1),100);assert.ok(value.percent.every((v,n,a)=>v>=0&&v<=100&&(!n||v>=a[n-1])));
 assert.ok(value.stages.some(s=>s?.includes('复检')));
 for(const item of value.items){
  assert.equal(item.status,'done');assert.equal(item.removal.modelId,'qa::gpt-image-2.5');assert.equal(item.sourceInputChanged,0,'图1保留总稿原像素');assert.equal(item.outsideChanged,0,'框外最终底板逐像素不变');assert.equal(item.maxOutsideDelta,0);
  assert.ok(['preprocessMs','modelMs','checkMs','removeTextMs'].every(k=>Number.isFinite(item.timings[k])&&item.timings[k]>=0));assert.ok(item.timings.checkMs>0);
  if(uncooperative){
   assert.equal(item.removal.extraCalls,1,'大残字最多追加一次模型去字');assert.equal(item.removal.method,'model-inpaint');assert.ok(item.removal.coverage>.04);
   assert.equal(item.candidate?.adopted,false,'残字未清零不得自动采用');assert.equal(item.directModelAccepted,false);assert.ok(item.candidate.residuals.length>0);assert.ok(item.residuals.length>0);
   assert.equal(item.changed,0,'未采用候选时保留原高清件');assert.ok(item.timings.removeTextMs>0);
  }else{
   assert.equal(item.removal.extraCalls,0);assert.equal(item.removal.method,'model-regions');assert.equal(item.directModelAccepted,true,'听话模型的干净底板须直接自动采用');assert.equal(item.candidate,null,'无需额外局部去字候选');
   assert.deepEqual(item.residuals,[]);assert.equal(item.textCheckError,undefined);assert.ok(item.changed>0,'标注内文字像素确实去掉');assert.equal(item.timings.removeTextMs,0,'干净模型结果不执行额外去字');
  }
 }
 if(uncooperative){assert.ok(value.stages.some(s=>s?.includes('去字')));assert.ok(value.requests.filter(r=>r.kind==='inpaint').every(r=>r.refs===1&&r.hasMask));assert.equal(value.rechecks.rounds,2);assert.deepEqual(value.rechecks.after,value.rechecks.before,'同一结果自动复检两轮不得继续计费');}
 else assert.ok(main.every(r=>r.reference.changed>0&&r.reference.outsideChanged===0&&r.reference.maxOutsideDelta===0));
}
