/** P12x-W4 浏览器入口：仅绘画返回值与桌面外壳为桩，文字和导出运行产品实现。 */
import * as text from '/src/core/partsText';
import * as engine from '/src/core/quickElements';
import * as rules from '/src/core/quickElementRules';
import * as assembly from '/src/core/partsAssembly';
import {useBoard} from '/src/core/stores/boardStore';
import {useSettings} from '/src/core/stores/settingsStore';
import {useAssets} from '/src/core/stores/assetStore';
import {useUsage} from '/src/core/stores/usageStore';
import {DEFAULT_SETTINGS} from '/src/core/types';
import {posterFonts,recognizePoster} from '/src/core/services/posterLocal';

const q=window.p12real={text,engine,rules,assembly,modelCalls:[],files:{},stage:'启动'};
q.job=()=>useBoard.getState().nodes.find(n=>n.id==='source').data.quickElementJob;
q.put=j=>{useBoard.setState({nodes:useBoard.getState().nodes.map(n=>n.id==='source'?{...n,data:{...n.data,quickElementJob:j}}:n)});return j;};
q.canvas=async src=>{const im=new Image();im.src=src;await im.decode();const c=document.createElement('canvas');c.width=im.naturalWidth;c.height=im.naturalHeight;c.getContext('2d').drawImage(im,0,0);return c;};
// 模型桩只读取收到的原图和红色标注，不读取 OCR 行、产品蒙版或样本坐标。
q.annotationReply=async(source,annotation,fill)=>{
 const [canvas,marked]=await Promise.all([q.canvas(source),q.canvas(annotation)]),width=canvas.width,height=canvas.height;
 if(marked.width!==width||marked.height!==height)throw Error('图1与图2尺寸不一致');
 const ctx=canvas.getContext('2d'),original=ctx.getImageData(0,0,width,height),overlay=marked.getContext('2d').getImageData(0,0,width,height).data;
 const mask=new Uint8Array(width*height),tint=[255,34,34],regions=[];let markedPixels=0,redTintPixels=0;
 for(let i=0;i<mask.length;i++){
  const n=i*4;if(original.data.subarray(n,n+4).every((v,c)=>v===overlay[n+c]))continue;
  mask[i]=1;markedPixels++;
  if(tint.every((v,c)=>Math.abs(overlay[n+c]-(original.data[n+c]*.45+v*.55))<=2)&&overlay[n+3]===original.data[n+3])redTintPixels++;
 }
 if(!markedPixels)throw Error('图2没有标出文字范围');
 if(fill){
  const queue=new Uint32Array(mask.length);
  for(let start=0;start<mask.length;start++){
   if(mask[start]!==1)continue;
   let head=0,tail=1,left=width,top=height,right=0,bottom=0;queue[0]=start;mask[start]=2;
   while(head<tail){
    const i=queue[head++],x=i%width,y=Math.floor(i/width);left=Math.min(left,x);top=Math.min(top,y);right=Math.max(right,x);bottom=Math.max(bottom,y);
    for(const next of [x?i-1:-1,x+1<width?i+1:-1,y?i-width:-1,y+1<height?i+width:-1])if(next>=0&&mask[next]===1){mask[next]=2;queue[tail++]=next;}
   }
   // 从标注连通区域外圈取各通道中值，只改图2实际标出的像素。
   const pad=Math.max(2,Math.round(Math.min(right-left+1,bottom-top+1)*.12)),bins=new Uint32Array(4*256);let samples=0;
   for(let y=Math.max(0,top-pad);y<=Math.min(height-1,bottom+pad);y++)for(let x=Math.max(0,left-pad);x<=Math.min(width-1,right+pad);x++){
    if(x>=left&&x<=right&&y>=top&&y<=bottom||mask[y*width+x])continue;
    const n=(y*width+x)*4;for(let c=0;c<4;c++)bins[c*256+original.data[n+c]]++;samples++;
   }
   if(!samples)throw Error('标注外圈没有可采样的背景');
   const color=Array.from({length:4},(_,c)=>{let count=0;for(let v=0;v<256;v++){count+=bins[c*256+v];if(count>samples/2)return v;}return 255;});
   for(let i=0;i<tail;i++)for(let c=0;c<4;c++)original.data[queue[i]*4+c]=color[c];
   regions.push({box:[left,top,right-left+1,bottom-top+1],pixels:tail,color,samples});
  }
  ctx.putImageData(original,0,0);
 }
 return {src:fill?canvas.toDataURL():source,reference:{width,height,markedPixels,redTintPixels,regions}};
};
q.modelReply=async(card,req)=>{
 req.signal.throwIfAborted();
 const call={card,prompt:req.prompt,refs:[...req.refImages],mask:req.mask};q.modelCalls.push(call);
 const obedient=q.scenario!=='uncooperative';
 if(req.refImages.length===2){const reply=await q.annotationReply(req.refImages[0],req.refImages[1],obedient);call.reference=reply.reference;call.output=reply.src;}
 else{if(obedient)throw Error('听话模型的主重绘必须收到图1和图2');call.output=req.refImages[0];}
 req.onRequestSpec?.({requestedSize:req.size});return [call.output];
};
q.rows=rows=>rows.map(t=>({...t,box:t.polygon?[Math.min(...t.polygon.map(p=>p[0])),Math.min(...t.polygon.map(p=>p[1])),Math.max(...t.polygon.map(p=>p[0]))-Math.min(...t.polygon.map(p=>p[0])),Math.max(...t.polygon.map(p=>p[1]))-Math.min(...t.polygon.map(p=>p[1]))]:t.sourceBox}));
q.snapshot=()=>q.job().items.map(i=>({id:i.id,box:i.box,textMode:i.textMode,stateActive:!!text.partTextState(i),texts:i.textConversion?.texts??[],ignored:i.textConversion?.ignored??[],ocrError:i.textConversion?.ocrError}));
q.setup=async({src,scenario,dryRun})=>{
 q.scenario=scenario;q.dryRun=dryRun;q.files={};q.modelCalls=[];q.stage='初始化';
 if(dryRun){
  const c=document.createElement('canvas');c.width=640;c.height=708;const x=c.getContext('2d');x.fillStyle='#edc987';x.fillRect(0,0,c.width,c.height);
  // 浅色画框覆盖整幅，避免纯色夹具的前景紧框缩放混入文字补行验收。
  x.strokeStyle='#cfaa73';x.lineWidth=2;x.strokeRect(1,1,c.width-2,c.height-2);
  // 两个亮色角标只用于从输入像素分辨上下裁片，OCR 桩不依赖调用次数。
  for(const [y,color] of [[2,'#e1bd7b'],[356,'#caa873']]){x.fillStyle=color;x.fillRect(2,y,8,8);}
  q.dryRows=[];x.fillStyle='#123456';
  for(const [copy,left,top,size,font] of [['秋日',49,100,100,'SimSun'],['限定美好',49,291,100,'SimSun'],['GINKGO AUTUMN 2026',49,520,25,'Times New Roman']]){
   x.font=size+'px "'+font+'"';const m=x.measureText(copy),l=left+m.actualBoundingBoxLeft,t=top+m.actualBoundingBoxAscent;x.fillText(copy,l,t);
   const data=x.getImageData(left,top,Math.ceil(m.actualBoundingBoxRight+m.actualBoundingBoxLeft)+2,Math.ceil(m.actualBoundingBoxAscent+m.actualBoundingBoxDescent)+2),ink=q.inkBox(data,128,128);
   q.dryRows.push({text:copy,box:[left+ink[0],top+ink[1],ink[2],ink[3]],confidence:.99});
  }
  src=c.toDataURL();
 }
 q.src=src;const c=await q.canvas(src);q.size={width:c.width,height:c.height};
 const provider={id:'qa',name:'隔离绘画桩',baseUrl:'http://127.0.0.1:9/v1',apiKey:'qa-only',models:{image:{protocol:'openai',models:['gpt-image-2.5']}}};
 useSettings.setState({settings:{...DEFAULT_SETTINGS,models:{providers:[provider],defaults:{image:'qa::gpt-image-2.5'}}}});
 useAssets.setState({items:[],loaded:false,collect:async input=>({path:input.src})});
 useUsage.setState({loaded:true,rows:{}});
 const boxes=['single','uncooperative'].includes(scenario)?[[0,0,1,1]]:[[0,0,1,.5],[0,.5,1,.5]];
 const items=boxes.map((box,n)=>({id:'part-'+n,name:n?'下半海报':'秋日海报',role:'decoration',description:'保留原背景和构图',box,mask:{mode:'none'},selected:true,status:'idle'}));
 const j={version:1,id:'p12-real-'+scenario+'-'+Date.now(),boardId:'qa-board',sourceNodeId:'source',sourceSrc:src,sourceSize:q.size,revision:0,requirements:'保留原图',config:{resolution:'original',quality:'auto',view:'original',modelId:'qa::gpt-image-2.5'},assembly:{outputScale:1,background:'transparent',fingerprint:''},items};
 const nodes=[{id:'source',type:'image',position:{x:0,y:0},data:{src,name:'真实文字链路',quickElementJob:j}}];
 useBoard.setState({activeId:j.boardId,loaded:false,nodes,edges:[],boards:{[j.boardId]:{meta:{id:j.boardId,name:'隔离验收',createdAt:1,updatedAt:1},nodes,edges:[]}},archived:{}});
 return {size:q.size,src};
};
q.enable=async()=>{
 q.stage='总稿 OCR / 自动字体颜色';
 const ids=q.job().items.slice(0,q.scenario==='mixed'?1:2).map(i=>i.id);
 await text.setPartTextMode(q.job(),ids,'editable');
 const before=q.snapshot();
 if(!['single','uncooperative'].includes(q.scenario)){
  q.stage='合并';const j=q.job();engine.editQuickElements(j,{items:rules.mergeQuickItems(j.items,j.items.map(i=>i.id),j)});
  const deadline=performance.now()+120000;
  while(q.job().items.some(i=>i.textConversion?.mergeOcrPending)||engine.quickElementsBusy(q.job().id)){
   if(performance.now()>=deadline)throw Error('合并后自动 OCR 补行未在120秒内结束');
   await new Promise(r=>setTimeout(r,25));
  }
 }
 return {beforeMerge:before,afterMerge:q.snapshot()};
};
q.redraw=async()=>{
 q.stage='模型按区域去字 / 残字复检';const j=q.job(),ids=j.items.map(i=>i.id);
 await engine.runQuickElements(j,ids,'redraw',()=>{},engine.quoteQuickElements(j,ids));
 const callsBeforeRecheck=q.modelCalls.length;
 // 同一高清结果再次自动处理也不得追加第二笔局部去字费用。
 if(q.scenario==='uncooperative')for(let n=0;n<2;n++){
  const current=q.job(),item=current.items[0],next=await text.autoCleanPartText(item,new AbortController().signal,undefined,undefined,{card:q.modelCalls[0].card});
  q.put({...current,items:[next,...current.items.slice(1)]});
 }
 const i=q.job().items[0],c=i.textConversion,first=q.modelCalls[0];
 const before=first?.refs[0]??q.src,after=i.result?text.partBitmapSrc(i):q.src;
 const sourcePixels=await q.pixels({before:q.src,after:before,boxes:[],channelTolerance:0});
 // 模型直接去干净时没有 LaMa 候选，以产品实际采用底板且复检通过作为自动采用。
 const directModelAccepted=i.status==='done'&&!c?.candidate&&!i.result?.textResiduals?.length&&!i.result?.textCheckError&&after===i.result?.src&&i.result?.rawSrc===first?.output;
 return {before,after,modelInput:before,annotation:first?.refs[1],candidate:c?.candidate?.src,
  result:{status:i.status,error:i.error,textResiduals:i.result?.textResiduals,textCheckError:i.result?.textCheckError,textRemoval:i.result?.textRemoval,rawPreserved:!!first&&i.result?.rawSrc===first.output},
  autoAdopted:!!c?.candidate?.adopted||directModelAccepted,directModelAccepted,candidatePresent:!!c?.candidate,candidateAdopted:!!c?.candidate?.adopted,candidateResiduals:c?.candidate?.residuals??[],
  sourceUnchanged:sourcePixels.changed===0,sourcePixelChanges:sourcePixels.changed,callsBeforeRecheck,automaticRechecks:q.scenario==='uncooperative'?2:0,
  usage:Object.entries(useUsage.getState().rows).map(([key,value])=>({key,...value})),texts:c?.texts??[],
  modelCalls:q.modelCalls.map(call=>({prompt:call.prompt,referenceCount:call.refs.length,hasMask:!!call.mask,cardId:call.card.id,model:call.card.model,reference:call.reference})),snapshot:q.snapshot()};
};
q.showRepairStatus=async()=>{
 const [{createElement},{createRoot},{PartTextRepairStatus}]=await Promise.all([import('react'),import('react-dom/client'),import('/src/modules/canvas/parts/PartTextRepairStatus')]);
 const mount=document.createElement('div');document.body.append(mount);
 createRoot(mount).render(createElement(PartTextRepairStatus,{job:q.job(),item:q.job().items[0],busy:false,onAction:()=>{throw Error('本场景只读检查去字提示');}}));
};
q.scan=async src=>q.rows(await recognizePoster(src,new AbortController().signal));
q.fonts=()=>posterFonts(true);
q.preview=async()=>{
 q.stage='④预览';const p=await assembly.partsAssemblyPreview(q.job());q.put(p.job);
 const bitmap=assembly.partsPreviewLayers(p.job,true).find(l=>!l.posterText&&l.name!=='底色');
 const c=await q.canvas(p.preview);q.outputSize={width:c.width,height:c.height};
 return {preview:p.preview,bitmap:bitmap?.src,warnings:p.job.assembly?.warnings,snapshot:q.snapshot(),nativeTextCount:q.nativeTextLayers().length};
};
q.export=async format=>{
 q.stage='导出 '+format;await assembly.exportParts(q.job(),format,300,{includeBitmaps:true});
 const entry=Object.entries(q.files).find(([path])=>path.endsWith('.'+format));
 return entry?{name:entry[0],base64:q.base64(entry[1])}:null;
};
q.base64=bytes=>{let s='';for(let n=0;n<bytes.length;n+=32768)s+=String.fromCharCode(...bytes.subarray(n,n+32768));return btoa(s);};
q.svgTexts=svg=>{const d=new DOMParser().parseFromString(svg,'image/svg+xml');if(d.querySelector('parsererror'))throw Error('SVG 无法解析');return [...d.querySelectorAll('text')].map(t=>({text:t.textContent,font:t.getAttribute('font-family'),weight:t.getAttribute('font-weight')}));};
q.pixels=async({before,after,boxes,channelTolerance,boxPaddingFraction,boxPaddingMinimum,boxRasterEdge})=>{
 const a=await q.canvas(before),b=await q.canvas(after);if(a.width!==b.width||a.height!==b.height)throw Error('去字前后尺寸不一致');
 const x=a.getContext('2d'),y=b.getContext('2d'),p=x.getImageData(0,0,a.width,a.height),r=y.getImageData(0,0,b.width,b.height),d=x.createImageData(a.width,a.height);
 let changed=0,outsideChanged=0,outsidePixels=0,maxOutsideDelta=0;
 const rects=boxes.map(([l,t,w,h])=>{const pad=Math.max(boxPaddingMinimum,Math.round(boxPaddingFraction*Math.min(w,h)))+boxRasterEdge;return [l-pad,t-pad,l+w+pad,t+h+pad];});
 for(let n=0;n<p.data.length;n+=4){const px=(n/4)%a.width,py=Math.floor(n/4/a.width),inside=rects.some(v=>px>=v[0]&&py>=v[1]&&px<v[2]&&py<v[3]);let delta=0;for(let c=0;c<4;c++)delta=Math.max(delta,Math.abs(p.data[n+c]-r.data[n+c]));if(!inside){outsidePixels++;maxOutsideDelta=Math.max(maxOutsideDelta,delta);if(delta>channelTolerance)outsideChanged++;}if(delta>channelTolerance)changed++;d.data[n]=delta?255:0;d.data[n+1]=delta?40:0;d.data[n+2]=delta?40:0;d.data[n+3]=255;}
 x.putImageData(d,0,0);return {diff:a.toDataURL(),width:a.width,height:a.height,changed,outsideChanged,outsidePixels,maxOutsideDelta,authorizedBoxes:rects};
};
// P17 诊断：只认本次部件 texts 的授权，不能把总稿 OCR（含部件外界面文字）当成去字清单。
q.normalText=s=>(s??'').normalize('NFKC').replace(/\s/g,'').toLowerCase();
q.overlapArea=(a,b)=>Math.max(0,Math.min(a[0]+a[2],b[0]+b[2])-Math.max(a[0],b[0]))*Math.max(0,Math.min(a[1]+a[3],b[1]+b[3])-Math.max(a[1],b[1]));
q.authorizedTextRows=(items=q.snapshot())=>items.filter(i=>i.textMode==='editable'&&i.stateActive).flatMap(item=>item.texts.filter(t=>q.normalText(t.confirmedText)&&!t.ignored&&!t.dismissed&&!(item.ignored??[]).some(r=>q.normalText(r.text)===q.normalText(t.rawText??t.confirmedText)&&q.overlapArea(q.rows([r])[0].box,t.sourceBox)>0)).map(t=>({id:t.id,partId:item.id,text:t.confirmedText,box:t.sourceBox,polygon:t.sourcePolygon})));
// 原生文字以④实际可见的导出图层为准：位图兜底、隐藏行和跨件去重后未输出的行不参与墨迹验收。
q.nativeTextLayers=()=>assembly.partsPreviewLayers(q.job()).filter(l=>l.posterText&&!l.hidden).map(l=>({...l,text:l.posterText}));
q.isInk=(p,n,darkMaximum,alphaMinimum,polarity)=>p[n+3]>=alphaMinimum&&(polarity==='alpha'||(polarity==='light'?255-(.2126*p[n]+.7152*p[n+1]+.0722*p[n+2]):.2126*p[n]+.7152*p[n+1]+.0722*p[n+2])<darkMaximum);
// P17 诊断：截图深底浅字不能把背景数成墨迹；用原图行框外圈中值固定极性，前后共用同一判定。
q.inkPolarity=(canvas,box,darkMaximum,alphaMinimum)=>{
 const [x,y,w,h]=box,pad=Math.max(2,Math.round(.12*Math.min(w,h))),left=Math.max(0,Math.floor(x-pad)),top=Math.max(0,Math.floor(y-pad)),right=Math.min(canvas.width,Math.ceil(x+w+pad)),bottom=Math.min(canvas.height,Math.ceil(y+h+pad)),bins=new Uint32Array(256);let count=0;
 const p=canvas.getContext('2d').getImageData(left,top,right-left,bottom-top).data;
 for(let py=top;py<bottom;py++)for(let px=left;px<right;px++){const n=((py-top)*(right-left)+px-left)*4;if(px>=x&&px<x+w&&py>=y&&py<y+h||p[n+3]<alphaMinimum)continue;bins[Math.round(.2126*p[n]+.7152*p[n+1]+.0722*p[n+2])]++;count++;}
 if(!count)return {polarity:'alpha',backgroundLuminance:null};
 let total=0;for(let value=0;value<256;value++){total+=bins[value];if(total>count/2)return {polarity:value<darkMaximum?'light':'dark',backgroundLuminance:value};}
};
// 墨迹来自实际 PNG 像素；不得把 sourceBox 或图层画板边界当成墨迹框。透明文字层直接按 Alpha 取紧框。
q.inkBox=(image,darkMaximum,alphaMinimum,polarity='dark')=>{
 let left=image.width,top=image.height,right=-1,bottom=-1,count=0;
 for(let y=0;y<image.height;y++)for(let x=0;x<image.width;x++){const n=(y*image.width+x)*4;if(q.isInk(image.data,n,darkMaximum,alphaMinimum,polarity)){left=Math.min(left,x);top=Math.min(top,y);right=Math.max(right,x);bottom=Math.max(bottom,y);count++;}}
 return count?[left,top,right-left+1,bottom-top+1]:null;
};
q.cleanMetrics=async({before,after,rows,darkMaximum,alphaMinimum})=>{
 const a=await q.canvas(before),b=await q.canvas(after),sx=b.width/a.width,sy=b.height/a.height;
 return rows.map(row=>{const box=row.box,contrast=q.inkPolarity(a,box,darkMaximum,alphaMinimum),counts=[a,b].map((c,index)=>{const scaleX=index?sx:1,scaleY=index?sy:1,left=Math.max(0,Math.floor(box[0]*scaleX)),top=Math.max(0,Math.floor(box[1]*scaleY)),right=Math.min(c.width,Math.ceil((box[0]+box[2])*scaleX)),bottom=Math.min(c.height,Math.ceil((box[1]+box[3])*scaleY));const p=c.getContext('2d').getImageData(left,top,right-left,bottom-top);let ink=0;for(let n=0;n<p.data.length;n+=4)if(q.isInk(p.data,n,darkMaximum,alphaMinimum,contrast.polarity))ink++;return {ink,pixels:p.width*p.height,fraction:ink/(p.width*p.height)};});return {id:row.id,partId:row.partId,text:row.text,box,...contrast,before:counts[0],after:counts[1],remainingRatio:counts[0].fraction?counts[1].fraction/counts[0].fraction:null};});
};
// P17 诊断：先限定源位置，再精确比文案；只允许几何相邻的 OCR 切词精确拼回，禁止跨位置按子串并框。
q.matchSourceRows=(rows,text)=>{
 const copy=q.normalText(text.confirmedText),box=text.sourceBox,score=r=>q.overlapArea(r.box,box)/(r.box[2]*r.box[3]+box[2]*box[3]-q.overlapArea(r.box,box));
 const nearby=rows.filter(r=>q.overlapArea(r.box,box)>0),exact=nearby.filter(r=>q.normalText(r.text)===copy).sort((a,b)=>score(b)-score(a));
 if(exact.length)return [exact[0]];
 const axis=text.orientation==='vertical'?1:0,ordered=nearby.sort((a,b)=>a.box[axis]-b.box[axis]);
 for(let start=0;start<ordered.length;start++)for(let end=start+1;end<=ordered.length;end++){const group=ordered.slice(start,end);if(q.normalText(group.map(r=>r.text).join(''))===copy)return group;}
 return [];
};
q.inkMetrics=async({rows,darkMaximum,alphaMinimum,layers=q.nativeTextLayers()})=>{
 const out=[],size=q.outputSize;
 const source=await q.canvas(q.src),context=source.getContext('2d');
 // OCR 框只限定原图采样范围；目标必须是按原图局部极性检测的真实墨迹紧框。
 const sourceRows=rows.map(row=>{
  const [x,y,w,h]=row.box,left=Math.max(0,Math.floor(x)),top=Math.max(0,Math.floor(y)),right=Math.min(source.width,Math.ceil(x+w)),bottom=Math.min(source.height,Math.ceil(y+h));
  const contrast=q.inkPolarity(source,row.box,darkMaximum,alphaMinimum),local=right>left&&bottom>top?q.inkBox(context.getImageData(left,top,right-left,bottom-top),darkMaximum,alphaMinimum,contrast.polarity):null;
  return {...row,...contrast,ink:local?[left+local[0],top+local[1],local[2],local[3]]:null};
 });
 for(const layer of layers.filter(l=>!l.bitmapFallback)){
  const c=await q.canvas(layer.src),local=q.inkBox(c.getContext('2d').getImageData(0,0,c.width,c.height),darkMaximum,alphaMinimum,'alpha'),b=layer.box;
  const ink=local?[b[0]*size.width+local[0]*b[2]*size.width/c.width,b[1]*size.height+local[1]*b[3]*size.height/c.height,local[2]*b[2]*size.width/c.width,local[3]*b[3]*size.height/c.height]:null;
  const matches=q.matchSourceRows(sourceRows,layer.text);
  const truth=matches.length&&matches.every(r=>r.ink)?[Math.min(...matches.map(r=>r.ink[0])),Math.min(...matches.map(r=>r.ink[1])),Math.max(...matches.map(r=>r.ink[0]+r.ink[2])),Math.max(...matches.map(r=>r.ink[1]+r.ink[3]))]:null;
  const target=truth?[truth[0]*size.width/q.size.width,truth[1]*size.height/q.size.height,(truth[2]-truth[0])*size.width/q.size.width,(truth[3]-truth[1])*size.height/q.size.height]:null;
  const intersection=ink&&target?Math.max(0,Math.min(ink[0]+ink[2],target[0]+target[2])-Math.max(ink[0],target[0]))*Math.max(0,Math.min(ink[1]+ink[3],target[1]+target[3])-Math.max(ink[1],target[1])):0;
  const centerOffsetRatio=ink&&target?Math.hypot(ink[0]+ink[2]/2-target[0]-target[2]/2,ink[1]+ink[3]/2-target[1]-target[3]/2)/Math.min(target[2],target[3]):null;
  out.push({id:layer.text.id,text:layer.text.confirmedText,ink,sourceInk:target,target,matchedSourceRows:matches.map(r=>r.text),iou:ink&&target?intersection/(ink[2]*ink[3]+target[2]*target[3]-intersection):0,centerOffsetRatio,bitmapFallback:!!layer.bitmapFallback});
 }
 return out;
};
// 仅 dry-run 重放合并前截短几何；拟合与 PNG 渲染沿用产品实现，不改当前作业。
q.dryGeometryInkMetrics=async({texts,fonts,shiftX=0,...metrics})=>{
 if(!q.dryRun)throw Error('几何对照仅限 dry-run');
 const [{fitPartText},{fontRenderer},{renderText}]=await Promise.all([import('/src/core/partsFontMatch'),import('/src/core/poster/textLayout'),import('/src/core/poster/export')]);
 const renderer=fontRenderer(fonts),layers=[];
 for(const original of texts){
  const text=await fitPartText(original),layer=renderText(text,renderer);
  layers.push({text,src:layer.canvas.toDataURL(),box:[layer.left/q.size.width+shiftX/q.outputSize.width,layer.top/q.size.height,layer.canvas.width/q.size.width,layer.canvas.height/q.size.height]});
 }
 return q.inkMetrics({...metrics,layers});
};
// dry-run 的图像引擎只按授权蒙版填色；仍由产品代码生成蒙版、合回与复检。
q.dryPoster=async({operation,source,mask})=>{
 if(operation==='fonts')return {fonts:[{family:'SimSun',postScriptName:'SimSun',label:'宋体',weight:400,style:'normal'},{family:'Times New Roman',postScriptName:'TimesNewRomanPSMT',label:'Times New Roman',weight:400,style:'normal'}]};
 const c=await q.canvas('data:image/png;base64,'+q.base64(new Uint8Array(source))),ctx=c.getContext('2d');
 if(operation==='ocr'){
  const half=c.height===q.size.height/2,offset=half&&ctx.getImageData(4,4,1,1).data[0]===202?c.height:0,rows=[];
  for(const original of q.dryRows){
   let [x,y,w,h]=original.box;y-=offset;const top=Math.max(0,y),bottom=Math.min(c.height,y+h);if(bottom<=top)continue;
   const pixels=ctx.getImageData(x,top,w,bottom-top),ink=q.inkBox(pixels,128,128);if(!ink)continue;
   let copy=original.text,confidence=original.confidence;
   if(top!==y||bottom!==y+h){
    if(y<0){copy='い';confidence=.48;x+=9;w-=18;y=top;h=Math.min(23,bottom-top);}else{y+=1;x+=6;w-=9;h=bottom-y;}
   }else if(ink[3]<h*.85){copy='瓜人人人';confidence=.48;[x,y,w,h]=[x+ink[0],top+ink[1],ink[2],ink[3]];}
   rows.push({text:copy,confidence,polygon:[[x,y],[x+w,y],[x+w,y+h],[x,y+h]]});
  }
  return {texts:rows};
 }
 if(operation==='inpaint_lama'){
  const m=await q.canvas('data:image/png;base64,'+q.base64(new Uint8Array(mask))),md=m.getContext('2d').getImageData(0,0,c.width,c.height).data,p=ctx.getImageData(0,0,c.width,c.height);for(let n=0;n<p.data.length;n+=4)if(md[n]){p.data[n]=237;p.data[n+1]=201;p.data[n+2]=135;}ctx.putImageData(p,0,0);return {image:true,src:c.toDataURL(),method:'lama',needsReview:true};
 }
 throw Error('dry-run 不支持操作 '+operation);
};
q.ready=true;
