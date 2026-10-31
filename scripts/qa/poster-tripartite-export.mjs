// 将真实模型/OCR结果送进 MOMO 的生产几何与PSD导出模块；不写用户画布存档。
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFile,writeFile,mkdir,access} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {mergeOcrCandidates} from '../../src/core/poster/ocr.ts';
import {measuredCanvasFactory} from './poster-tripartite-canvas.mjs';
const require=createRequire(import.meta.url),runtime=process.env.MOMO_QA_NODE_MODULES;
assert.ok(runtime,'需要已安装的 Canvas 运行时路径');
const {createCanvas,loadImage}=require(join(runtime,'@napi-rs/canvas')),{readPsd,initializeCanvas}=require('ag-psd'),{build}=createRequire(require.resolve('vite/package.json'))('esbuild');
initializeCanvas(createCanvas,undefined,(w,h)=>createCanvas(w,h).getContext('2d').createImageData(w,h));
const out=resolve('.codex/poster-tripartite-20260926');
const read=async p=>JSON.parse(await readFile(p,'utf8'));
const cases=await read(join(out,'cases.json')),fonts=(await read(join(out,'fonts/result.json'))).fonts;
const bundle=await build({entryPoints:['src/core/poster/export.ts'],bundle:true,platform:'node',format:'esm',packages:'external',write:false});
await mkdir('node_modules/.cache/poster-tripartite',{recursive:true});const modulePath=resolve('node_modules/.cache/poster-tripartite/export.mjs');await writeFile(modulePath,bundle.outputFiles[0].contents);
const {buildPosterPsd,renderPosterComposite}=await import(pathToFileURL(modulePath).href+'?v='+Date.now());
const renderer={createCanvas:process.env.POSTER_QA_MING_VARIANT?measuredCanvasFactory(createCanvas):createCanvas,loadImage,hasFont:n=>fonts.some(f=>f.postScriptName===n)};
const bounds=p=>{const x=Math.min(...p.map(v=>v[0])),y=Math.min(...p.map(v=>v[1]));return [x,y,Math.max(...p.map(v=>v[0]))-x,Math.max(...p.map(v=>v[1]))-y];};
const norm=s=>s.replace(/[\s/¥￥:：.。—–-]/g,'').toLowerCase();
function distance(a,b){a=Array.from(a);b=Array.from(b);let row=Array.from({length:b.length+1},(_,i)=>i);for(let i=1;i<=a.length;i++){const next=[i];for(let j=1;j<=b.length;j++)next[j]=Math.min(next[j-1]+1,row[j]+1,row[j-1]+Number(a[i-1]!==b[j-1]));row=next;}return row[b.length];}
function candidates(items){
 const raw=items.map((t,i)=>({...t,ids:[i],box:bounds(t.polygon)})),all=[...raw];
 for(const item of raw){
  const row=raw.filter(t=>{const a=item.box,b=t.box,overlap=Math.min(a[1]+a[3],b[1]+b[3])-Math.max(a[1],b[1]);return overlap/Math.min(a[3],b[3])>.45;}).sort((a,b)=>a.box[0]-b.box[0]);
  for(let from=0;from<row.length;from++)for(let to=from+2;to<=row.length;to++){const part=row.slice(from,to),box=bounds(part.flatMap(t=>t.polygon));all.push({text:part.map(t=>t.text).join(' '),ids:part.flatMap(t=>t.ids),box,confidence:Math.min(...part.map(t=>t.confidence??0)),polygon:[[box[0],box[1]],[box[0]+box[2],box[1]],[box[0]+box[2],box[1]+box[3]],[box[0],box[1]+box[3]]]});}
 }
 return all;
}
function chooseColor(image,box){
 const c=createCanvas(Math.ceil(box[2]),Math.ceil(box[3])),ctx=c.getContext('2d');ctx.drawImage(image,...box,0,0,c.width,c.height);const data=ctx.getImageData(0,0,c.width,c.height).data,values=[];
 for(let i=0;i<data.length;i+=16)values.push([data[i],data[i+1],data[i+2],.299*data[i]+.587*data[i+1]+.114*data[i+2]]);
 values.sort((a,b)=>a[3]-b[3]);const lo=values[Math.floor(values.length*.05)],hi=values[Math.floor(values.length*.95)],mid=values[Math.floor(values.length*.5)];const rgb=mid[3]-lo[3]>hi[3]-mid[3]?lo:hi;return '#'+rgb.slice(0,3).map(v=>v.toString(16).padStart(2,'0')).join('');
}
const start=Number(process.env.POSTER_QA_START??1),stop=Number(process.env.POSTER_QA_STOP??21),reports=[];
for(const sample of cases.filter(c=>c.id>=start&&c.id<stop)){
 const dir=join(out,String(sample.id).padStart(2,'0'));
 try{
  const source=await loadImage(join(dir,'source.png')),raw=await read(join(dir,'ocr/result.json')),ocr=mergeOcrCandidates(raw.texts,{width:source.width,height:source.height}),options=candidates(ocr),used=new Set();
  const variant=process.env.POSTER_QA_MING_VARIANT,mingDir=variant?join(dir,variant):dir;
  const ming=await read(join(mingDir,variant?'ming-fixed-receipt.json':'ming-receipt.json'));assert.equal(ming.status,'success');assert.equal(ming.files.length,sample.rasterTitle?4:3);
  assert.ok(ming.files.slice(0,-1).every(f=>f.mode==='RGBA'&&f.alpha?.[0]<250&&f.alpha?.[1]>0),'前景没有真实透明像素');
  const scale=sample.outputLongEdge/Math.max(source.width,source.height),outputSize={width:Math.round(source.width*scale),height:Math.round(source.height*scale)},calibration=[];
  let overrides={};try{overrides=await read(join(dir,'calibration.json'));}catch{}
  const texts=sample.copy.map((copy,i)=>{
   const ranked=options.filter(t=>!t.ids.some(id=>used.has(id))).map(t=>({t,score:distance(norm(copy),norm(t.text))/Math.max(norm(copy).length,norm(t.text).length,1)})).sort((a,b)=>a.score-b.score||(b.t.box[2]*b.t.box[3]-a.t.box[2]*a.t.box[3]));
   const found=ranked[0]??{score:1,t:{text:'',ids:[],box:[],polygon:[]}};if(found.score>.65&&!overrides[i]?.box)throw Error(`第${i+1}条文字无法可靠定位，需要人工框选：${copy}`);
   if(found.score<=.65)found.t.ids.forEach(id=>used.add(id));const box=overrides[i]?.box??found.t.box;
   const fontName=overrides[i]?.font??([1,2,4,7,14,15,17,18].includes(sample.id)?'SimSun':i<2?'MicrosoftYaHei-Bold':'MicrosoftYaHei');const font=fonts.find(f=>f.postScriptName===fontName);assert.ok(font,'缺少本机字体 '+fontName);
   const probe=createCanvas(1,1).getContext('2d'),css=size=>`${font.style??'normal'} ${font.weight??400} ${size}px "${font.family}"`;
   let lo=4,hi=box[3]*scale*1.5;
   for(let n=0;n<24;n++){const size=(lo+hi)/2;probe.font=css(size);const m=probe.measureText(copy);if(m.width>box[2]*scale||m.actualBoundingBoxAscent+m.actualBoundingBoxDescent>box[3]*scale)hi=size;else lo=size;}
   probe.font=css(lo);const m=probe.measureText(copy),id=`copy-${i+1}`;
   calibration.push({id,requested:copy,rawOcr:found.score<=.65?found.t.text:"",manualBox:Boolean(overrides[i]?.box),matchDistance:found.score,box,fontSubstitution:fontName,sourceCopyNotAssumedExact:true});
   return {id,rawText:found.score<=.65?found.t.text:"",confirmedText:copy,confirmed:true,sourceBox:box,sourcePolygon:overrides[i]?.box?[[box[0],box[1]],[box[0]+box[2],box[1]],[box[0]+box[2],box[1]+box[3]],[box[0],box[1]+box[3]]]:found.t.polygon,confidence:found.score<=.65?found.t.confidence:undefined,fontPostScriptName:fontName,fontFamily:font.family,fontWeight:font.weight,fontStyle:font.style,fontSizePx:lo,lineHeightPx:lo*1.3,letterSpacingPx:0,color:overrides[i]?.color??chooseColor(source,box),align:'left',rotationDeg:0,baselinePx:m.actualBoundingBoxAscent,transform:[1,0,0,1,box[0]*scale,box[1]*scale],mode:sample.rasterTitle&&i===0?'raster-preserved':'editable',fontConfirmed:true,oldPixelsCleared:false};
  });
  const layers=ming.files.map((f,i)=>({id:`ming-${i}`,name:sample.rasterTitle?['保留艺术标题','原正文文字','主体','背景'][i]:['原像素文字','主体','背景'][i],role:i===ming.files.length-1?'background':i===ming.files.length-2?'subject':'text',src:join(mingDir,f.file),box:[0,0,1,1],zIndex:ming.files.length-1-i,visible:sample.rasterTitle?i!==1:i!==0,origin:'ming',sourceHash:ming.promptId,inferred:true,adopted:false}));
  let layerOverrides={};try{layerOverrides=await read(join(variant?mingDir:dir,'layer-overrides.json'));}catch{}
  for(const [index,patch] of Object.entries(layerOverrides)){const layer=layers[Number(index)];assert.ok(layer,'人工校准图层不存在');Object.assign(layer,patch);}
  const edited=texts.filter(t=>t.mode==='editable');edited.forEach((t,i)=>layers.push({id:`editable-${t.id}`,name:`可编辑文字-${t.id}`,textId:t.id,role:'text',src:'',box:[0,0,1,1],zIndex:layers.length,visible:true,origin:'text-render',sourceHash:'qa-copy',inferred:false,adopted:false}));
  const qwen=await read(join(dir,'qwen-receipt.json'));
  const job={schemaVersion:1,id:`tripartite-${sample.id}`,boardId:'isolated-qa',sourceNodeId:`source-${sample.id}`,sourceSrc:join(dir,'source.png'),sourceHash:qwen.files?.[0]?.sha256??'see-qwen-bypass-receipt',inputRevision:1,revision:1,stage:'review_result',sourceSize:{width:source.width,height:source.height},inferenceSize:{width:ming.files[0].width,height:ming.files[0].height},outputSize,sourceToInference:[ming.files[0].width/source.width,0,0,ming.files[0].height/source.height,0,0],inferenceToOutput:[outputSize.width/ming.files[0].width,0,0,outputSize.height/ming.files[0].height,0,0],texts,layers,issues:[],originalTextCleared:false,completedStages:{},modelRevision:'Qwen Image 2.1 + MING INT8'};
  const background=await renderPosterComposite({...job,layers:layers.filter(l=>!l.textId)},renderer);
  await writeFile(join(dir,'momo-background.png'),background.toBuffer('image/png'));
  for(const layer of layers.filter(l=>l.textId)){const c=await renderPosterComposite({...job,layers:[layer]},renderer);layer.src=join(dir,layer.id+'.png');await writeFile(layer.src,c.toBuffer('image/png'));}
  const preview=await renderPosterComposite(job,renderer),psd=await buildPosterPsd(job,'',300,renderer),parsed=readPsd(psd,{skipLayerImageData:true,skipCompositeImageData:true,skipThumbnail:true});
  assert.deepEqual(parsed.children.filter(l=>l.text).map(l=>l.text.text.replace(/\r/g,'\n')),edited.map(t=>t.confirmedText));assert.equal(parsed.width,outputSize.width);assert.equal(parsed.height,outputSize.height);
  await writeFile(join(dir,'momo.psd'),psd);await writeFile(join(dir,'momo-preview.png'),preview.toBuffer('image/png'));await writeFile(join(dir,'momo-job.json'),JSON.stringify(job,null,2));
  await writeFile(join(dir,'text-calibration.json'),JSON.stringify(calibration,null,2));
  const report={id:sample.id,name:sample.name,ok:true,variant:variant??'baseline',outputSize,textLayers:edited.length,keptRasterTitles:sample.rasterTitle?1:0,rawOcrCount:ocr.length,requestedCopyExactInPsd:true,manualLayerCalibration:layerOverrides,manualPolicy:'使用测试预先定义文案进行校对，OCR匹配仅定位；字体为明确替代，视觉质量另审。此处为底层导出候选验证，是否可进入产品下一步以layer-validation及视觉审核为准',calibration};
  reports.push(report);await writeFile(join(dir,'momo-receipt.json'),JSON.stringify(report,null,2));console.log('MOMO',sample.id,'PASS',edited.length,'文字层');
 }catch(e){const report={id:sample.id,name:sample.name,ok:false,error:String(e)};reports.push(report);await writeFile(join(dir,'momo-receipt.json'),JSON.stringify(report,null,2));console.log('MOMO',sample.id,'FAIL',String(e));}
}
await writeFile(join(out,'momo-batch.json'),JSON.stringify(reports,null,2));
