import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdir,writeFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
const require=createRequire(import.meta.url),{build}=createRequire(require.resolve('vite/package.json'))('esbuild');
const {chromium}=require(join(process.env.MOMO_QA_NODE_MODULES,'playwright'));
const dir=resolve(process.env.MOMO_QA_EVIDENCE??"work/build-cache/qa/test-parts-svg-text-runtime");await mkdir(dir,{recursive:true});
const bundle=await build({stdin:{contents:`export {buildPartsSvg} from './src/core/partsVector';export {preparePartText} from './src/core/partsText';export {renderText,textData} from './src/core/poster/export';`,resolveDir:process.cwd()},bundle:true,platform:'browser',format:'iife',globalName:'nativeTextQA',write:false,plugins:[{name:'隔离业务接口',setup(b){
 b.onResolve({filter:/stores\/|services\/|runControl|nodeEdit|quickElements|quickElementRules|vectorRebuild\/store|maskCanvas|partsTextRepair$|partsComfyEngine$/},a=>a.path.replace(/\.ts$/,'').endsWith('/imageResult')?undefined:({path:a.path,namespace:'stub'}));
 b.onLoad({filter:/.*/,namespace:'stub'},()=>({contents:'export const useBoard={};export const providersOfRole=()=>[];export const splitModelKey=()=>({});export const modelKey=()=>{};export const useUi={};export const recognizePoster=()=>{};export const repairPoster=()=>{};export const posterFonts=()=>{};export const nodeMainImage=()=>{};export const beginTask=()=>{};export const endTask=()=>{};export const abortNode=()=>{};export const quickElementsBusy=()=>{};export const editQuickElements=()=>{};export const quickElementPixelBox=()=>{};export const quickElementTextOnly=()=>false;export const quickElementFingerprint=()=>{};export const quickElementReady=()=>{};export const loadImg=()=>{};export const annotateMaskOnImage=()=>{};export const partTextAlphaMask=()=>{};export const inspectPartTextRepair=()=>{};export const modelPartTextRepair=()=>{};export const PART_TEXT_SMALL_REPAIR_COVERAGE=.04;export const partsRedrawCard=()=>{};export const readVectorDraft=()=>{};',loader:'js'}));
}}]});
const browser=await chromium.launch({headless:true});let count=0;const checks=[],geometry=[];
const ok=(name,fn)=>{fn();count++;checks.push(name);console.log('通过：'+name);};
try{
 const page=await browser.newPage();await page.addScriptTag({content:bundle.outputFiles[0].text});
 for(const orientation of ['horizontal','vertical'])for(const rotationDeg of [0,15])for(const align of ['left','center','right']){
  const result=await page.evaluate(async({rotationDeg,align,orientation})=>{
   const q=nativeTextQA,output={width:1000,height:700},fonts=[{family:'Microsoft YaHei',postScriptName:'MicrosoftYaHei'}];
   const input={id:'native',rawText:'奔跑',orientation,confirmedText:orientation==='vertical'?'共赴新程\n再启新篇':'奔跑 & <未来>\nMOMO "Canvas" \'SVG\'',confirmed:true,fontConfirmed:true,fontPostScriptName:'MicrosoftYaHei',fontFamily:'Microsoft YaHei',fontWeight:400,fontStyle:'normal',fontSizePx:24,lineHeightPx:39,letterSpacingPx:1.5,color:'#123456',align,rotationDeg,baselinePx:30,transform:[1,0,0,1,250,40],sourceBox:[0,0,320,90],mode:'editable'};
   await document.fonts.load('24px "Microsoft YaHei"',input.confirmedText);
   const item=await q.preparePartText({result:{src:'fixture',width:400,height:240},placement:{box:[.12,.16,.6,.55]},textConversion:{baseSrc:'fixture',mode:'editable',candidate:{src:'clean',adopted:true},texts:[input]}},output,fonts);
   const text=item.textConversion.rendered[0].text,renderer={createCanvas:(w,h)=>{const c=document.createElement('canvas');c.width=w;c.height=h;return c;},hasFont:()=>true};
   const layer=q.renderText(text,renderer),canvas=renderer.createCanvas(output.width,output.height);canvas.getContext('2d').drawImage(layer.canvas,layer.left,layer.top);
   const svg=q.buildPartsSvg([{id:'native',name:'文字',box:[0,0,1,1],text}],output),doc=new DOMParser().parseFromString(svg,'image/svg+xml'),el=doc.querySelector('text');
   if(!el)return {svg,missingText:true};
   const url=URL.createObjectURL(new Blob([svg],{type:'image/svg+xml'})),img=new Image();img.src=url;await img.decode();const raster=renderer.createCanvas(output.width,output.height);raster.getContext('2d').drawImage(img,0,0);URL.revokeObjectURL(url);
   function bounds(c){const p=c.getContext('2d').getImageData(0,0,c.width,c.height).data;let l=c.width,t=c.height,r=-1,b=-1;for(let y=0;y<c.height;y++)for(let x=0;x<c.width;x++)if(p[(y*c.width+x)*4+3]){l=Math.min(l,x);t=Math.min(t,y);r=Math.max(r,x);b=Math.max(b,y);}if(r<0)throw Error('文字渲染为空');return {left:l,top:t,width:r-l+1,height:b-t+1,cx:(l+r+1)/2,cy:(t+b+1)/2};}
   const matrix=el.getAttribute('transform').match(/matrix\(([^)]+)\)/)[1].split(/[ ,]+/).map(Number);
   return {svg,textContent:[...el.children].map(n=>n.textContent).join(orientation==='vertical'?'':'\n'),images:doc.querySelectorAll('image').length,spans:el.children.length,anchor:el.getAttribute('text-anchor'),spacing:el.getAttribute('letter-spacing'),matrix,psdMatrix:q.textData(text).transform,canvas:bounds(canvas),svgBounds:bounds(raster),canvasPng:canvas.toDataURL(),svgPng:raster.toDataURL()};
  },{rotationDeg,align,orientation});
  ok(`SVG 原生文字不受位图开关影响 ${orientation}/${rotationDeg}°/${align}`,()=>{assert.equal(result.missingText,undefined,'原生文字不能被纯矢量开关丢弃');assert.equal(result.images,0);assert.equal(result.spans,orientation==='vertical'?8:2);assert.equal(result.textContent,orientation==='vertical'?'共赴新程再启新篇':'奔跑 & <未来>\nMOMO "Canvas" \'SVG\'');assert.equal(result.anchor,{left:'start',center:'middle',right:'end'}[align]);assert.equal(+result.spacing,orientation==='vertical'?0:1.5);assert.deepEqual(result.matrix,result.psdMatrix);});
  const a=result.canvas,b=result.svgBounds,metrics={orientation,rotationDeg,align,canvas:a,svg:b,centerErrorPx:Math.hypot(a.cx-b.cx,a.cy-b.cy),widthError:Math.abs(a.width-b.width)/a.width,heightError:Math.abs(a.height-b.height)/a.height};geometry.push(metrics);
  await writeFile(join(dir,`text-${orientation}-${rotationDeg}-${align}.svg`),result.svg);
  for(const [name,url]of [['canvas',result.canvasPng],['svg',result.svgPng]])await writeFile(join(dir,`text-${orientation}-${rotationDeg}-${align}-${name}.png`),Buffer.from(url.split(',')[1],'base64'));
  ok(`canvas/SVG 透明外接框一致 ${orientation}/${rotationDeg}°/${align}`,()=>{for(const bounds of [a,b])assert.ok(bounds.left>0&&bounds.top>0&&bounds.left+bounds.width<1000&&bounds.top+bounds.height<700,'比较夹具不能被输出画布裁切');assert.ok(metrics.centerErrorPx<=2,JSON.stringify(metrics));assert.ok(metrics.widthError<=.03,JSON.stringify(metrics));assert.ok(metrics.heightError<=.03,JSON.stringify(metrics));});
 }
}finally{await writeFile(join(dir,'results.json'),JSON.stringify({count,checks,geometry},null,2));await browser.close();}
console.log(`原生 SVG 文字 ${count} 项通过`);
