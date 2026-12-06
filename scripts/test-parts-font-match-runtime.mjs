/** P12x：仅使用本机登记字体与 Chromium 字形，不下载字体、不访问模型。 */
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdir,writeFile,readFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {execFileSync} from 'node:child_process';
import http from 'node:http';
import {createHash} from 'node:crypto';
const require=createRequire(import.meta.url),{build}=createRequire(require.resolve('vite/package.json'))('esbuild');
const {chromium}=require(join(process.env.MOMO_QA_NODE_MODULES,'playwright'));
const dir=resolve(process.env.MOMO_QA_OUT??process.env.MOMO_QA_EVIDENCE??"work/build-cache/qa/test-parts-font-match-runtime");await mkdir(dir,{recursive:true});
const sourceHashes={};for(const file of ['src/core/partsFontMatch.ts','scripts/test-parts-font-match-runtime.mjs'])sourceHashes[file]=createHash('sha256').update(await readFile(file)).digest('hex');
const plugins=[{name:'本地像素入口',setup(b){b.onResolve({filter:/maskCanvas$/},a=>({path:a.path,namespace:'pixels'}));b.onLoad({filter:/.*/,namespace:'pixels'},()=>({contents:`export const loadImg=src=>new Promise((resolve,reject)=>{if(window.fontScanStarted!==undefined&&window.fontScanEnd===undefined)window.fontScanEnd=performance.now();const i=new Image();i.onload=()=>resolve(i);i.onerror=reject;i.src=src;});`,loader:'js'}));}}];
const bundle=await build({stdin:{contents:`export * from './src/core/partsFontMatch';export {matchPosterFonts,fontRenderer,tightPosterInkBox} from './src/core/poster/textLayout';export {sheetTextsFromOcr} from './src/core/partsTextSheet';export {sampleTextColor} from './src/core/partsTextColor';export {renderText} from './src/core/poster/export';`,resolveDir:process.cwd()},bundle:true,platform:'browser',format:'iife',globalName:'fontQA',write:false,minify:true,define:{'import.meta.url':'self.location.href'},plugins});
const workerBundle=await build({entryPoints:['src/core/partsFontMatch.ts'],bundle:true,platform:'browser',format:'esm',write:false,minify:true,define:{'import.meta.url':'self.location.href'},plugins});
const baseline=execFileSync('git',['show','d4f97e40:src/core/poster/textLayout.ts'],{encoding:'utf8'});
const legacy=await build({stdin:{contents:baseline,resolveDir:resolve('src/core/poster'),loader:'ts'},bundle:true,platform:'browser',format:'iife',globalName:'legacyFontQA',write:false,plugins});
const fixture=await readFile(process.env.MOMO_QA_FONT_IMAGE??'work/build-cache/parts-fixtures/autumn-poster-crop.png');
const fontTablePath=resolve(process.env.MOMO_QA_FONTS_FILE??'work/build-cache/parts-fixtures/production-fonts.json');
let productionFonts;
try{const value=JSON.parse(await readFile(fontTablePath,'utf8'));productionFonts=Array.isArray(value)?value:value.fonts;assert.ok(productionFonts?.length,'产品字体表不能为空');}
catch(e){if(e.code!=='ENOENT')throw e;console.warn('产品字体表缺失，回退 queryLocalFonts：'+fontTablePath);}
const server=http.createServer((req,res)=>{
 res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self'; img-src 'self' blob: data:; font-src 'self' data:");
 res.setHeader('Content-Type',req.url==='/bundle.js'||req.url==='/partsFontMatch.ts'?'text/javascript':'text/html; charset=utf-8');
 res.end(req.url==='/partsFontMatch.ts'?workerBundle.outputFiles[0].text:req.url==='/bundle.js'?bundle.outputFiles[0].text+'\n'+legacy.outputFiles[0].text:'<meta charset="utf-8"><script src="/bundle.js"></script>');
});
await new Promise(r=>server.listen(Number(process.env.MOMO_QA_PORT??1443),'127.0.0.1',r));
const browser=await chromium.launch({headless:true}),context=await browser.newContext({permissions:['local-fonts']}),page=await context.newPage();
const origin=`http://127.0.0.1:${server.address().port}`,errors=[];page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>console.log(m.text()));
await page.route('**/*',r=>r.request().url().startsWith(origin)||/^(data:|blob:)/.test(r.request().url())?r.continue():r.abort());
let result;
try{
 await page.goto(origin, { timeout: 120000 });
 result=await page.evaluate(async({fixture,productionFonts,fontTablePath})=>{
  const q=window.fontQA,entries=await window.queryLocalFonts();
  const weight=style=>/black|heavy/i.test(style)?900:/extra.?bold/i.test(style)?800:/semi.?bold|demi.?bold/i.test(style)?600:/bold/i.test(style)?700:/medium/i.test(style)?500:/thin|hairline/i.test(style)?100:/extra.?light|ultra.?light/i.test(style)?200:/light/i.test(style)?300:400;
  const fonts=productionFonts??entries.map(f=>({family:f.family,postScriptName:f.postscriptName,label:f.fullName,weight:weight(f.style),style:/italic|oblique/i.test(f.style)?'italic':'normal'}));
  const poster=[],source='data:image/png;base64,'+fixture;
  const titleRows=[['秋日',[44,210,142,86]],['限定美好',[49,291,297,96]]];
  const titleTexts=q.sheetTextsFromOcr(titleRows.map(([text,[x,y,w,h]])=>({text,confidence:.99,polygon:[[x,y],[x+w,y],[x+w,y+h],[x,y+h]]})),{width:407,height:709});
  const titleJob={sourceSrc:source,sourceSize:{width:407,height:709},outputSize:{width:407,height:709}};
  const colorImage=new Image();colorImage.src=source;await colorImage.decode();const colorCanvas=document.createElement('canvas');colorCanvas.width=colorImage.width;colorCanvas.height=colorImage.height;const colorCtx=colorCanvas.getContext('2d');colorCtx.drawImage(colorImage,0,0);const colorPixels=colorCtx.getImageData(0,0,colorCanvas.width,colorCanvas.height).data;
  for(const t of titleTexts){const picked=q.sampleTextColor(colorPixels,colorCanvas.width,colorCanvas.height,{box:t.sourceBox});t.color=picked.color;}
  await new Promise(r=>setTimeout(r,0));
  const longTasks=[],observer=new PerformanceObserver(list=>longTasks.push(...list.getEntries().map(e=>e.duration)));
  observer.observe({type:'longtask'});
  let ticks=0;const timer=setInterval(()=>ticks++,1);
  window.fontScanStarted=performance.now();
  const titleItem=await q.autoMatchPartFonts({id:'real-title',textConversion:{texts:titleTexts}},titleJob,fonts);
  const firstMatchMs=performance.now()-window.fontScanStarted;clearInterval(timer);
  await new Promise(r=>setTimeout(r,50));observer.disconnect();
  const performanceResult={fontCount:fonts.length,firstScanMs:window.fontScanEnd-window.fontScanStarted,firstMatchMs,longTasks,maxLongTaskMs:Math.max(0,...longTasks),ticks,scanTiming:'首行候选扫描、去重至首个距离渲染前；首次匹配包含两行选择与排字拟合'};
  console.log('真实字体表首次匹配：'+JSON.stringify(performanceResult));
  const titleCandidates=[];for(const t of titleTexts){const m=await q.matchPartFonts({id:'real-title'},t,titleJob,fonts),fallback=q.partFontFallback(t.confirmedText,fonts),[raw]=await q.matchPosterFonts(t,titleJob,[fallback],{orientation:t.orientation,tightInk:true});titleCandidates.push({text:t.confirmedText,box:t.sourceBox,fallback:{family:fallback.family,postScriptName:fallback.postScriptName,distance:raw.distance,hasInk:raw.hasInk},top5:m.slice(0,5).map(m=>({family:m.font.family,postScriptName:m.font.postScriptName,weight:m.font.weight,style:q.partFontStyle(m.font,true),distance:m.distance}))});}

  const preview=document.createElement('canvas');preview.width=407;preview.height=709;
  const px=preview.getContext('2d'),image=new Image();image.src=source;await image.decode();px.drawImage(image,0,0,407,709,0,0,407,709);
  // 仅为排字审阅用空白纸纹条覆盖旧标题，避免原稿残字叠加；不冒充 LaMa 结果。
  px.drawImage(image,350,203,16,185,40,203,307,185);
  const renderer=q.fontRenderer(fonts);
  function renderedBounds(t){
   const layer=q.renderText(t,renderer),c=layer.canvas,p=c.getContext('2d').getImageData(0,0,c.width,c.height).data;
   let left=c.width,top=c.height,right=-1,bottom=-1;
   for(let y=0;y<c.height;y++)for(let x=0;x<c.width;x++)if(p[(y*c.width+x)*4+3]>0){left=Math.min(left,x);top=Math.min(top,y);right=Math.max(right,x);bottom=Math.max(bottom,y);}
   return {layer,ink:[layer.left+left,layer.top+top,right-left+1,bottom-top+1]};
  }
  const title=titleItem.textConversion.texts.map(t=>{const {layer,ink}=renderedBounds(t);px.drawImage(layer.canvas,layer.left,layer.top);return {text:t.confirmedText,box:t.sourceBox,font:t.fontFamily,style:q.partFontStyle(fonts.find(f=>f.postScriptName===t.fontPostScriptName),true),displayName:q.partFontDisplayName(fonts.find(f=>f.postScriptName===t.fontPostScriptName)),postScriptName:t.fontPostScriptName,weight:t.fontWeight,color:t.color,size:t.fontSizePx,lineHeight:t.lineHeightPx,baseline:t.baselinePx,transform:t.transform,ink,areaRatio:ink[2]*ink[3]/(t.sourceBox[2]*t.sourceBox[3]),notice:t.partsFontNotice,candidates:t.partsFontCandidates};});
  const titlePreview=preview.toDataURL('image/png');
  const mergedTexts=q.sheetTextsFromOcr([['秋日',[42,205,146,92]],['限定美好',[55,292,288,63]]].map(([text,[x,y,w,h]])=>({text,confidence:.99,polygon:[[x,y],[x+w,y],[x+w,y+h],[x,y+h]]})),{width:407,height:709});
  const mergedItem=await q.autoMatchPartFonts({id:'merged-title',textConversion:{texts:mergedTexts}},titleJob,fonts),mergedTitle=[];
  for(const t of mergedItem.textConversion.texts){
   const matches=await q.matchPartFonts({id:'merged-title'},mergedTexts.find(row=>row.id===t.id),titleJob,fonts),font=fonts.find(f=>f.postScriptName===t.fontPostScriptName),fallback=q.partFontFallback(t.confirmedText,fonts),[raw]=await q.matchPosterFonts(mergedTexts.find(row=>row.id===t.id),titleJob,[fallback],{orientation:t.orientation,tightInk:true});
   mergedTitle.push({text:t.confirmedText,box:t.sourceBox,font:t.fontFamily,postScriptName:t.fontPostScriptName,weight:t.fontWeight,style:q.partFontStyle(font,true),notice:t.partsFontNotice,fallback:{family:fallback.family,distance:raw.distance},top5:matches.slice(0,5).map(m=>({family:m.font.family,postScriptName:m.font.postScriptName,weight:m.font.weight,style:q.partFontStyle(m.font,true),distance:m.distance}))});
  }
  const regular=family=>fonts.find(f=>f.family===family&&f.weight===400&&f.style==='normal');
  const coverage={arial:q.partFontCoversText(regular('Arial'),'秋日限定美好'),simSun:q.partFontCoversText(regular('SimSun'),'秋日限定美好'),arialLatin:q.partFontCoversText(regular('Arial'),'AUTUMN')};
  const toneMetrics=fonts.filter(f=>/ToneOZ-Pinyin-WenKai/.test(f.family)).map(f=>{
   const c=document.createElement('canvas').getContext('2d');c.font=`${f.weight} 48px "${f.family}"`;
   const m=c.measureText('限定美好');return {family:f.family,weight:f.weight,ascent:m.actualBoundingBoxAscent,descent:m.actualBoundingBoxDescent,ratio:(m.actualBoundingBoxAscent+m.actualBoundingBoxDescent)/48,normal:q.partFontHasNormalMetrics(f,'限定美好'),inCandidates:q.partFontCandidates('限定美好',[f]).length>0,fallback:!!q.partFontFallback('限定美好',[f])};
  });
  // Local Font Access 读取同一登记项的真实 sfnt，核对是否 TTC 与基础 cmap，不能把浏览器显示当字形证明。
  const toneEntry=entries.find(f=>f.postscriptName==='ToneOZ-Pinyin-WenKai-Medium');
  const bytes=await (await toneEntry.blob()).arrayBuffer(),view=new DataView(bytes),tag=String.fromCharCode(...new Uint8Array(bytes,0,4));
  const base=tag==='ttcf'?view.getUint32(12):0,tables={};
  for(let i=0;i<view.getUint16(base+4);i++){const p=base+12+16*i;tables[String.fromCharCode(...new Uint8Array(bytes,p,4))]=view.getUint32(p+8);}
  const cmap=tables.cmap,subtables=[];
  for(let i=0;i<view.getUint16(cmap+2);i++){
   const p=cmap+4+i*8,b=cmap+view.getUint32(p+4),format=view.getUint16(b),glyphs={};
   for(const ch of '限定美好'){
    const cp=ch.codePointAt(0);let gid=null;
    if(format===4){gid=0;const n=view.getUint16(b+6)/2;for(let j=0;j<n;j++){const end=view.getUint16(b+14+2*j),start=view.getUint16(b+16+2*n+2*j);if(cp<start||cp>end)continue;const delta=view.getInt16(b+16+4*n+2*j),ro=b+16+6*n+2*j,range=view.getUint16(ro),raw=range?view.getUint16(ro+range+2*(cp-start)):cp;gid=range&&raw===0?0:(raw+delta)&65535;break;}}
    if(format===12){gid=0;for(let j=0;j<view.getUint32(b+12);j++){const p=b+16+12*j,start=view.getUint32(p),end=view.getUint32(p+4);if(cp>=start&&cp<=end){gid=view.getUint32(p+8)+cp-start;break;}}}
    glyphs[ch]=gid;
   }
   subtables.push({platform:view.getUint16(p),encoding:view.getUint16(p+2),format,glyphs});
  }
  const pdfFontProbe={family:toneEntry.family,postScriptName:toneEntry.postscriptName,tag,bytes:bytes.byteLength,glyphCount:view.getUint16(tables.maxp+4),subtables};
  const skipped=[],verified=[];
  function available(f,text){
   const c=document.createElement('canvas');c.width=700;c.height=100;const x=c.getContext('2d');
   const draw=family=>{x.clearRect(0,0,c.width,c.height);x.font=`48px "${family}", monospace`;x.fillText(text,0,60);return x.getImageData(0,0,c.width,c.height).data;};
   const a=draw(f.family),b=draw('MOMO_FONT_MISSING'),control=draw(f.family==='SimHei'?'KaiTi':'SimHei');return document.fonts.check(`48px "${f.family}"`,text)&&(a.some((v,i)=>v!==b[i])||a.some((v,i)=>v!==control[i]));
  }
  function render(f,text,vertical=false){
   const c=document.createElement('canvas'),x=c.getContext('2d'),size=64,step=76;
   const css=`${f.style} ${f.weight} ${size}px "${f.family}"`;x.font=css;
   const runs=vertical?[...text].map((text,i)=>({text,x:0,y:i*step})):[{text,x:0,y:0}];
   const metrics=runs.map(r=>x.measureText(r.text)),left=Math.min(...runs.map((r,i)=>r.x-metrics[i].actualBoundingBoxLeft)),right=Math.max(...runs.map((r,i)=>r.x+metrics[i].actualBoundingBoxRight)),top=Math.min(...runs.map((r,i)=>r.y-metrics[i].actualBoundingBoxAscent)),bottom=Math.max(...runs.map((r,i)=>r.y+metrics[i].actualBoundingBoxDescent));
   c.width=Math.ceil(right-left);c.height=Math.ceil(bottom-top);x.font=css;x.fillStyle='#fff';x.fillRect(0,0,c.width,c.height);x.fillStyle='#000';runs.forEach(r=>x.fillText(r.text,r.x-left,r.y-top));
   return {src:c.toDataURL(),width:c.width,height:c.height};
  }
  function pad(r,padding,paper){
   const image=new Image();image.src=r.src;return image.decode().then(()=>{
    const dx=Math.round(r.width*padding),dy=Math.round(r.height*padding),c=document.createElement('canvas');c.width=r.width+dx*2;c.height=r.height+dy*2;const x=c.getContext('2d');x.fillStyle='#ffffff';x.fillRect(0,0,c.width,c.height);x.drawImage(image,dx,dy);
    // 白底字样变成当前纸色，轻噪点覆盖全 ROI，含 OCR 留白区。
    const p=x.getImageData(0,0,c.width,c.height),bg=paper==='white'?[255,255,255]:[232,217,185];
    for(let i=0;i<p.data.length;i+=4){const light=p.data[i]/255;for(let k=0;k<3;k++)p.data[i+k]=Math.max(0,Math.min(255,light*bg[k]+(paper==='noise'?((i*17+k*31)%9)-4:0)));}
    x.putImageData(p,0,0);return {src:c.toDataURL(),width:c.width,height:c.height};
   });
  }
  const tightChecks=[];
  for(const paper of ['white','paper','noise']){
   const c=document.createElement('canvas');c.width=200;c.height=100;const x=c.getContext('2d');x.fillStyle=paper==='white'?'#fff':'#e8d9b9';x.fillRect(0,0,200,100);x.fillStyle='#284133';x.fillRect(30,20,140,60);x.fillRect(2,2,1,1);
   if(paper==='noise'){const p=x.getImageData(0,0,200,100);for(let i=0;i<p.data.length;i+=4)for(let k=0;k<3;k++)p.data[i+k]+=((i*17+k*31)%7)-3;x.putImageData(p,0,0);}
   tightChecks.push({paper,actual:q.tightPosterInkBox(x.getImageData(0,0,200,100).data,200,100),expected:[30,20,140,60]});
  }
  for(const kind of ['tiny','full','blank']){const c=document.createElement('canvas');c.width=200;c.height=100;const x=c.getContext('2d');x.fillStyle='#fff';x.fillRect(0,0,200,100);x.fillStyle='#000';if(kind==='tiny')x.fillRect(50,40,5,5);if(kind==='full'){for(let y=0;y<100;y++)for(let xx=0;xx<200;xx++)if((xx+y)%2)x.fillRect(xx,y,1,1);}tightChecks.push({kind,actual:q.tightPosterInkBox(x.getImageData(0,0,200,100).data,200,100),expected:[0,0,200,100]});}
  const experimentPools=new Map();const experimentFonts=text=>{if(!experimentPools.has(text)){const pool=q.partFontCandidates(text,fonts),fallback=q.partFontFallback(text,fonts);if(fallback&&!pool.includes(fallback))pool.push(fallback);experimentPools.set(text,pool);}return experimentPools.get(text);};
  const cases=[],matrix={},selectedPools={},negative=[],sourceStyles={SimSun:'song',KaiTi:'kai',SimHei:'hei',FangSong:'song','Microsoft YaHei':'hei','Times New Roman':'serif',Arial:'sans'};
  for(const family of ['SimSun','KaiTi','SimHei','FangSong','Microsoft YaHei','Times New Roman','Arial']){
   const text=/Times|Arial/.test(family)?'GINKGO AUTUMN':'秋日限定美好',han=!/Times|Arial/.test(family),f=fonts.find(f=>f.family===family&&f.weight===400&&f.style==='normal');
   if(!f||!available(f,text)){skipped.push({family,reason:!f?'登记表无常规字体':'document.fonts/字形探测未通过'});continue;}
   for(const variant of fonts.filter(candidate=>candidate.family===family&&candidate.style==='normal'&&[400,700].includes(candidate.weight))){
   const f=variant;verified.push(f);
   for(const vertical of [false,true]){
    for(const padding of [0,.08,.15])for(const paper of ['white','paper','noise']){
    const r=await pad(render(f,text,vertical),padding,paper),t={id:family+vertical,confirmedText:text,sourceBox:[0,0,r.width,r.height],orientation:vertical?'vertical':'horizontal',fontSizePx:64,lineHeightPx:76,letterSpacingPx:12},job={sourceSrc:r.src,sourceSize:{width:r.width,height:r.height},outputSize:{width:r.width,height:r.height}},item={id:'self-'+family,textConversion:{texts:[t]}};
    const matches=await q.matchPartFonts(item,t,job,experimentFonts(t.confirmedText)),automatic=await q.autoMatchPartFonts(item,job,experimentFonts(t.confirmedText)),chosen=automatic.textConversion.texts[0],chosenFont=fonts.find(f=>f.postScriptName===chosen.fontPostScriptName),style=sourceStyles[family],selectedStyle=q.partFontStyle(chosenFont,han);
    const direct=await q.matchPosterFonts(t,job,[f],{orientation:t.orientation,tightInk:true}),fallbackFont=q.partFontFallback(text,experimentFonts(text)),fallbackMatch=(await q.matchPosterFonts(t,job,[fallbackFont],{orientation:t.orientation,tightInk:true}))[0];
    const row={family,padding,paper,weight:f.weight,text,vertical,style,selected:chosen.fontFamily,selectedWeight:chosen.fontWeight,selectedStyle,correct:style===selectedStyle,distance:matches[0]?.distance,directDistance:direct[0]?.distance,fallbackDistance:fallbackMatch.distance,hasInk:fallbackMatch.hasInk,legacyAccepted:matches[0]?.distance<=q.PART_FONT_MAX_DISTANCE,accepted:/^字体候选/.test(chosen.partsFontNotice),notice:chosen.partsFontNotice,fallback:/兜底/.test(chosen.partsFontNotice),top3:matches.slice(0,3).map(m=>({family:m.font.family,weight:m.font.weight,style:q.partFontStyle(m.font,han),distance:m.distance}))};
    cases.push(row);const key=style+' / '+(vertical?'竖':'横');matrix[key]??={};matrix[key][selectedStyle]=(matrix[key][selectedStyle]??0)+1;
    selectedPools[han?'中文':'拉丁']=q.partFontCandidates(text,fonts);
    }
    console.log('本机字体完成：'+family+' / '+f.weight+' / '+(vertical?'竖':'横'));
   }
   }
  }
  // 空白必须兜底；条纹和确定性噪点如实记录相对判定，不用它们替代OCR文字校验。
  for(const kind of ['blank','bars','noise'])for(const padding of [0,.08,.15])for(const paper of ['white','paper','noise']){
   const c=document.createElement('canvas');c.width=360;c.height=72;const x=c.getContext('2d');x.fillStyle='#fff';x.fillRect(0,0,c.width,c.height);x.fillStyle='#000';
   if(kind==='bars')for(let i=0;i<360;i+=20)x.fillRect(i,0,4,72);
   if(kind==='noise')for(let i=0;i<3000;i++)x.fillRect((i*37)%360,(i*53)%72,2,2);
   const r=await pad({src:c.toDataURL(),width:360,height:72},padding,paper);
   const t={id:kind,confirmedText:'秋日限定美好',sourceBox:[0,0,r.width,r.height]},job={sourceSrc:r.src},item={id:'negative',textConversion:{texts:[t]}},matches=await q.matchPartFonts(item,t,job,experimentFonts(t.confirmedText)),automatic=await q.autoMatchPartFonts(item,job,experimentFonts(t.confirmedText)),fallbackFont=q.partFontFallback(t.confirmedText,fonts),fallbackMatch=(await q.matchPosterFonts(t,job,[fallbackFont],{tightInk:true}))[0],chosen=automatic.textConversion.texts[0];negative.push({kind,padding,paper,distance:matches[0]?.distance,fallbackDistance:fallbackMatch.distance,hasInk:fallbackMatch.hasInk,selected:matches[0]?.font.family,automatic:chosen.fontFamily,accepted:/^字体候选/.test(chosen.partsFontNotice),notice:chosen.partsFontNotice});
  }
  // 同一生产渲染路径验证竖排、双列、旋转和非零字距，禁止只用另一套测量公式自证。
  const geometry=[];
  for(const [id,text,box,orientation,rotationDeg,spacing] of [['vertical','秋日限定',[20,30,80,260],'vertical',0,3],['columns','秋日\n限定',[20,30,150,170],'vertical',0,2],['rotated','AUTUMN',[20,30,70,280],'horizontal',90,4],['negative-rotation','AUTUMN',[20,30,70,280],'horizontal',-90,4],['diagonal','AUTUMN',[20,30,220,200],'horizontal',30,5]]){
   const t={...titleTexts[0],id,confirmedText:text,sourceBox:box,orientation,rotationDeg,letterSpacingPx:spacing,align:orientation==='vertical'?'center':'left'};
   const fitted=await q.autoMatchPartFonts({id:'geometry-'+id,textConversion:{texts:[t]}},titleJob,[regular(orientation==='vertical'?'SimSun':'Arial')]);
   const row=fitted.textConversion.texts[0];geometry.push({id,box,ink:renderedBounds(row).ink,size:row.fontSizePx});
  }
  // 用户截图原像素手工框：去掉选择框和面板，分别包住两行毛笔标题。
  for(const [text,box] of [['秋日',[49,217,130,72]],['限定美好',[58,296,284,80]]]){
   const t={id:text,confirmedText:text,sourceBox:box,orientation:'horizontal',fontSizePx:64,lineHeightPx:76,letterSpacingPx:0},job={sourceSrc:source};
   const matches=await q.matchPartFonts({id:'poster'},t,job,fonts);poster.push({text,box,top3:matches.slice(0,3).map(m=>({family:m.font.family,weight:m.font.weight,style:q.partFontStyle(m.font,true),distance:m.distance})),fallback:matches[0]?.distance>q.PART_FONT_MAX_DISTANCE});
  }
  const f=verified[0],r=render(f,'秋日限定美好'),t={confirmedText:'秋日限定美好',sourceBox:[0,0,r.width,r.height],orientation:'vertical'},job={sourceSrc:r.src},pool=verified.slice(0,5);
  const current=await q.matchPosterFonts(t,job,pool),legacy=await window.legacyFontQA.matchPosterFonts(t,job,pool);
  const rotations=[];
  const rotationFont=regular('Arial'),upright=await pad(render(rotationFont,'AUTUMN'),.15,'noise'),poolRotated=experimentFonts('AUTUMN');
  const refText={id:'upright',confirmedText:'AUTUMN',sourceBox:[0,0,upright.width,upright.height],fontSizePx:64,lineHeightPx:76,letterSpacingPx:0},reference=await q.matchPartFonts({id:'upright'},refText,{sourceSrc:upright.src},poolRotated);
  for(const rotationDeg of [-90,90]){const image=new Image();image.src=upright.src;await image.decode();const c=document.createElement('canvas');c.width=upright.height;c.height=upright.width;const x=c.getContext('2d');x.translate(c.width/2,c.height/2);x.rotate(rotationDeg*Math.PI/180);x.drawImage(image,-upright.width/2,-upright.height/2);const t={...refText,id:'rotate'+rotationDeg,rotationDeg,sourceBox:[0,0,c.width,c.height]},matches=await q.matchPartFonts({id:t.id},t,{sourceSrc:c.toDataURL()},poolRotated);rotations.push({rotationDeg,distance:matches[0].distance,uprightDistance:reference[0].distance});}
  const cancel=new AbortController(),pending=q.matchPartFonts({id:'cancelled-scan'},titleTexts[0],titleJob,fonts,cancel.signal);
  cancel.abort();const aborted=await pending.then(()=>false,e=>e.name==='AbortError');
  const recovered=await q.matchPartFonts({id:'recovered-scan'},titleTexts[0],titleJob,fonts);
  const workerCancellation={aborted,recovered:recovered.length>0,top:recovered[0]?.font.postScriptName};
  const explicitFalse=await q.matchPosterFonts(t,job,pool,{tightInk:false});
  const positiveMax=Math.max(...cases.map(c=>c.distance)),negativeMin=Math.min(...negative.map(c=>c.distance)),sweep=[.6,.7,.73,.75,.78,.8,.85,.9].map(threshold=>({threshold,acceptedPositive:cases.filter(c=>c.distance<=threshold).length,acceptedNegative:negative.filter(c=>c.distance<=threshold).length}));
  const relativeSweep=[.85,.87,.9,.92,.95,1].map(reject=>({reject,acceptedPositive:cases.filter(c=>c.hasInk!==false&&c.distance<=reject&&(c.legacyAccepted||c.distance<=c.fallbackDistance-.05)).length,acceptedTitle:titleCandidates.filter(c=>c.top5[0].distance<=reject&&c.top5[0].distance<=c.fallback.distance-.05).length,acceptedNegative:negative.filter(c=>c.hasInk!==false&&c.distance<=reject&&(c.distance<=q.PART_FONT_MAX_DISTANCE||c.distance<=c.fallbackDistance-.05)).map(c=>c.kind)}));
  return {workerCancellation,fontTable:{path:fontTablePath,source:productionFonts?'worker.py fonts':'queryLocalFonts',fallback:!productionFonts},performance:performanceResult,mergedTitle,rotations,tightChecks,titleCandidates,fontCount:fonts.length,familyCount:new Set(fonts.map(f=>f.family)).size,verified,skipped,coverage,toneMetrics,pdfFontProbe,title,titlePreview,geometry,constants:{threshold:q.PART_FONT_MAX_DISTANCE,margin:q.PART_FONT_FALLBACK_MARGIN,reject:q.PART_FONT_REJECT_DISTANCE,open:q.PART_FONT_OPEN_WEIGHT,free:q.PART_FONT_FREE_WEIGHT,quotas:q.PART_FONT_STYLE_QUOTAS,tolerance:q.PART_FONT_FIT_TOLERANCE_PX,minTitleArea:q.PART_FONT_TITLE_MIN_AREA_RATIO,maxInkHeight:q.PART_FONT_MAX_INK_HEIGHT_RATIO},calibration:{positiveMax,negativeMin,midpoint:(positiveMax+negativeMin)/2,sweep,relativeSweep,legacyAccepted:cases.filter(c=>c.legacyAccepted).length,accepted:cases.filter(c=>c.accepted).length},cases,matrix,poster,negative,selectedPools,legacyUnchanged:JSON.stringify(current)===JSON.stringify(legacy)&&JSON.stringify(current)===JSON.stringify(explicitFalse)};
 },{fixture:fixture.toString('base64'),productionFonts,fontTablePath});
 await writeFile(resolve(dir,'../title-preview.png'),Buffer.from(result.titlePreview.split(',')[1],'base64'));delete result.titlePreview;
 result.sourceHashes=sourceHashes;result.fontTable.sha256=productionFonts?createHash('sha256').update(await readFile(fontTablePath)).digest('hex'):null;result.imageSha256=createHash('sha256').update(fixture).digest('hex');
 result.errors=errors;await writeFile(join(dir,'results.json'),JSON.stringify(result,null,2));
 console.log(JSON.stringify({fontCount:result.fontCount,skipped:result.skipped,matrix:result.matrix,poster:result.poster,cases:result.cases.map(({family,vertical,selected,selectedStyle,distance,directDistance,fallback})=>({family,vertical,selected,selectedStyle,distance,directDistance,fallback}))},null,2));
 for(const check of result.tightChecks)assert.deepEqual(check.actual,check.expected,JSON.stringify(check));
 assert.equal(errors.length,0);assert.ok(result.cases.length>0,'本机字体实验不能为空');assert.ok(result.legacyUnchanged,'不传参数的海报结果须逐字节一致');
 assert.deepEqual(result.coverage,{arial:false,simSun:true,arialLatin:true},'纯拉丁 Arial 必须检出缺中文，SimSun 不得因通用族回退误判');
 assert.ok(result.toneMetrics.length>0,'本机 ToneOZ 实测不能为空');
 for(const row of result.toneMetrics){assert.ok(row.ratio>result.constants.maxInkHeight,JSON.stringify(row));assert.equal(row.normal,false);assert.equal(row.inCandidates,false);assert.equal(row.fallback,false);}
 assert.equal(result.workerCancellation.aborted,true);assert.equal(result.workerCancellation.recovered,true);
 assert.ok(result.performance.ticks>0,'1654项扫描应持续让出主线程');
 assert.ok(result.performance.longTasks.every(ms=>ms<=50),JSON.stringify(result.performance));
 assert.ok(result.performance.firstMatchMs<=15000,'首次两行匹配应在15秒内：'+JSON.stringify(result.performance));
 assert.equal(result.mergedTitle.length,2);assert.equal(result.mergedTitle[0].postScriptName,result.mergedTitle[1].postScriptName,'合并OCR两行应使用同一款字体');
 for(const row of result.mergedTitle)assert.equal(row.style,'kai',JSON.stringify(row));
 assert.equal(result.title.length,2);assert.equal(result.title[0].font,result.title[1].font,'同件两行标题应统一字体');
 for(const row of result.title)assert.equal(row.postScriptName,'ChillLongCangKaiShu_Bold','真实OCR标题应选择比SimSun更接近的楷书；不得强制替换排名');
 for(const row of result.title){assert.match(row.notice,/与同组文字保持一致.*候选.*可调整/);assert.equal(row.style,'kai');assert.doesNotMatch(row.notice,/_{2,}|[?\uFFFD]/);}
 assert.notEqual(result.pdfFontProbe.tag,'ttcf','本次 ToneOZ 文件不是 TTC 多 face');
 const unicode=result.pdfFontProbe.subtables.filter(t=>t.format===4&&(t.platform===0||t.platform===3));
 assert.ok(unicode.length>0);for(const subtable of unicode)for(const gid of Object.values(subtable.glyphs))assert.ok(gid>0&&gid<result.pdfFontProbe.glyphCount,'基础 cmap 应有真实有效 GID');
 for(const row of [...result.title,...result.geometry]){
  const [x,y,w,h]=row.box,[ix,iy,iw,ih]=row.ink,tolerance=result.constants.tolerance;
  assert.ok(ix>=x-tolerance&&iy>=y-tolerance&&ix+iw<=x+w+tolerance&&iy+ih<=y+h+tolerance,JSON.stringify(row));
  if(row.text){assert.ok(row.areaRatio>=result.constants.minTitleArea,JSON.stringify(row));assert.doesNotMatch(row.font,/ToneOZ|Pinyin|拼音|注音|Zhuyin|Ruby|Furigana/i);}
 }
 console.log(JSON.stringify({coverage:result.coverage,toneMetrics:result.toneMetrics,title:result.title,geometry:result.geometry},null,2));
 for(const row of result.rotations)assert.ok(Math.abs(row.distance-row.uprightDistance)<.02,JSON.stringify(row));
 assert.equal(result.cases.length,180,'180个既有正例须全部保留');assert.equal(result.calibration.legacyAccepted,180);assert.ok(result.calibration.accepted>=result.calibration.legacyAccepted,'相对判定不能降低自匹配接受率');
 for(const row of result.cases){assert.ok(row.distance<=result.constants.threshold,JSON.stringify(row));assert.equal(row.hasInk,true,JSON.stringify(row));assert.equal(row.accepted,true,JSON.stringify(row));if(row.style==='song')assert.equal(row.selectedStyle,'song',JSON.stringify(row));if(row.style==='kai')assert.notEqual(row.selectedStyle,'hei',JSON.stringify(row));if(row.style==='hei')assert.notEqual(row.selectedStyle,'song',JSON.stringify(row));if(row.family==='Times New Roman')assert.notEqual(row.selectedStyle,'hand',JSON.stringify(row));}
 for(const row of result.poster){assert.equal(row.top3.length,3);for(const candidate of row.top3)assert.notEqual(candidate.style,'hei',JSON.stringify(row));}
 for(const row of result.negative){assert.ok(row.distance>result.constants.threshold,JSON.stringify(row));if(row.kind==='blank'){assert.equal(row.hasInk,false,JSON.stringify(row));assert.equal(row.automatic,'SimSun',JSON.stringify(row));assert.equal(row.accepted,false,JSON.stringify(row));}else if(row.distance>result.constants.reject)assert.equal(row.automatic,'SimSun',JSON.stringify(row));}
 console.log('通过：本机横/竖排混淆矩阵、毛笔标题候选、海报无参数逐字节一致');
}finally{await browser.close();await server.close();}
