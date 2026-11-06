/** P12x-W4 浏览器入口：仅绘画返回值与桌面外壳为桩，文字和导出运行产品实现。 */
import * as text from '/src/core/partsText';
import * as engine from '/src/core/quickElements';
import * as rules from '/src/core/quickElementRules';
import * as assembly from '/src/core/partsAssembly';
import {useBoard} from '/src/core/stores/boardStore';
import {useSettings} from '/src/core/stores/settingsStore';
import {useAssets} from '/src/core/stores/assetStore';
import {DEFAULT_SETTINGS} from '/src/core/types';
import {posterFonts,recognizePoster} from '/src/core/services/posterLocal';

const q=window.p12real={text,engine,rules,assembly,modelCalls:[],files:{},stage:'启动'};
q.job=()=>useBoard.getState().nodes.find(n=>n.id==='source').data.quickElementJob;
q.put=j=>{useBoard.setState({nodes:useBoard.getState().nodes.map(n=>n.id==='source'?{...n,data:{...n.data,quickElementJob:j}}:n)});return j;};
q.canvas=async src=>{const im=new Image();im.src=src;await im.decode();const c=document.createElement('canvas');c.width=im.naturalWidth;c.height=im.naturalHeight;c.getContext('2d').drawImage(im,0,0);return c;};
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
 const boxes=scenario==='single'?[[0,0,1,1]]:[[0,0,1,.5],[0,.5,1,.5]];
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
 if(q.scenario!=='single'){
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
 q.stage='结果残字 / 自动 LaMa';const j=q.job(),ids=j.items.map(i=>i.id);
 await engine.runQuickElements(j,ids,'redraw',()=>{},engine.quoteQuickElements(j,ids));
 const i=q.job().items[0],c=i.textConversion;
 const before=i.result?.src??q.src,after=i.result?text.partBitmapSrc(i):q.src;
 return {before,after,result:{status:i.status,error:i.error,textResiduals:i.result?.textResiduals,textCheckError:i.result?.textCheckError,rawPreserved:i.result?.rawSrc===q.src},autoAdopted:!!c?.candidate?.adopted,candidateResiduals:c?.candidate?.residuals??[],texts:c?.texts??[],modelCalls:q.modelCalls.map(c=>({prompt:c.prompt,referenceCount:c.refs.length})),snapshot:q.snapshot()};
};
q.scan=async src=>q.rows(await recognizePoster(src,new AbortController().signal));
q.fonts=()=>posterFonts(true);
q.preview=async()=>{
 q.stage='④预览';const p=await assembly.partsAssemblyPreview(q.job());q.put(p.job);
 const bitmap=assembly.partsPreviewLayers(p.job,true).find(l=>!l.posterText&&l.name!=='底色');
 const c=await q.canvas(p.preview);q.outputSize={width:c.width,height:c.height};
 return {preview:p.preview,bitmap:bitmap?.src,warnings:p.job.assembly?.warnings,snapshot:q.snapshot()};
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
// 墨迹来自实际 PNG 像素；不得把 sourceBox 或图层画板边界当成墨迹框。
q.inkBox=(image,darkMaximum,alphaMinimum)=>{
 let left=image.width,top=image.height,right=-1,bottom=-1,count=0;
 for(let y=0;y<image.height;y++)for(let x=0;x<image.width;x++){const n=(y*image.width+x)*4,p=image.data;if(p[n+3]>=alphaMinimum&&.2126*p[n]+.7152*p[n+1]+.0722*p[n+2]<darkMaximum){left=Math.min(left,x);top=Math.min(top,y);right=Math.max(right,x);bottom=Math.max(bottom,y);count++;}}
 return count?[left,top,right-left+1,bottom-top+1]:null;
};
q.cleanMetrics=async({before,after,rows,darkMaximum,alphaMinimum})=>{
 const a=await q.canvas(before),b=await q.canvas(after),sx=b.width/a.width,sy=b.height/a.height;
 return rows.map(row=>{const box=row.box,counts=[a,b].map((c,index)=>{const scaleX=index?sx:1,scaleY=index?sy:1,left=Math.max(0,Math.floor(box[0]*scaleX)),top=Math.max(0,Math.floor(box[1]*scaleY)),right=Math.min(c.width,Math.ceil((box[0]+box[2])*scaleX)),bottom=Math.min(c.height,Math.ceil((box[1]+box[3])*scaleY));const p=c.getContext('2d').getImageData(left,top,right-left,bottom-top);let dark=0;for(let n=0;n<p.data.length;n+=4)if(p.data[n+3]>=alphaMinimum&&.2126*p.data[n]+.7152*p.data[n+1]+.0722*p.data[n+2]<darkMaximum)dark++;return {dark,pixels:p.width*p.height,fraction:dark/(p.width*p.height)};});return {text:row.text,box,before:counts[0],after:counts[1],remainingRatio:counts[0].fraction?counts[1].fraction/counts[0].fraction:null};});
};
q.inkMetrics=async({rows,darkMaximum,alphaMinimum,layers=q.job().items.flatMap(item=>item.textConversion?.rendered??[])})=>{
 const normal=s=>s.normalize('NFKC').replace(/\s/g,'').toLowerCase(),out=[],size=q.outputSize;
 const source=await q.canvas(q.src),context=source.getContext('2d');
 // OCR 框只限定原图采样范围；目标必须是范围内同一定义的真实深色墨迹紧框。
 const sourceRows=rows.map(row=>{
  const [x,y,w,h]=row.box,left=Math.max(0,Math.floor(x)),top=Math.max(0,Math.floor(y)),right=Math.min(source.width,Math.ceil(x+w)),bottom=Math.min(source.height,Math.ceil(y+h));
  const local=right>left&&bottom>top?q.inkBox(context.getImageData(left,top,right-left,bottom-top),darkMaximum,alphaMinimum):null;
  return {...row,ink:local?[left+local[0],top+local[1],local[2],local[3]]:null};
 });
 for(const layer of layers){
  const c=await q.canvas(layer.src),local=q.inkBox(c.getContext('2d').getImageData(0,0,c.width,c.height),darkMaximum,alphaMinimum),b=layer.box;
  const ink=local?[b[0]*size.width+local[0]*b[2]*size.width/c.width,b[1]*size.height+local[1]*b[3]*size.height/c.height,local[2]*b[2]*size.width/c.width,local[3]*b[3]*size.height/c.height]:null;
  const copy=normal(layer.text.confirmedText),matches=sourceRows.filter(r=>{const s=normal(r.text);return s&&copy&&(s.includes(copy)||copy.includes(s));});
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
