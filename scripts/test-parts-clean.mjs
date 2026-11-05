/** 真实透明模型结果为真值；浏览器解码、压平和像素比较，不发送模型请求。 */
import assert from 'node:assert/strict';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {existsSync} from 'node:fs';
import {createRequire} from 'node:module';
import {createHash} from 'node:crypto';
import {join,resolve,dirname} from 'node:path';
const require=createRequire(import.meta.url),{chromium}=require(join(process.env.MOMO_QA_NODE_MODULES,'playwright'));
const ts=require('typescript'),{build}=createRequire(require.resolve('vite/package.json'))('esbuild');
const dir=resolve(process.env.MOMO_QA_EVIDENCE??'docs/qa/parts-workflow-20261104/p9b/after/02');await mkdir(dir,{recursive:true});
const baseline='docs/qa/parts-workflow-20261104/p9b/before/source/src/core/maskCanvas.ts';
const legacySource=await readFile(existsSync(baseline)?baseline:'src/core/maskCanvas.ts','utf8');
const legacy=ts.transpileModule(legacySource.slice(legacySource.indexOf('export async function chromaKey('),legacySource.indexOf('/** 透明图层')).replace('export async function','async function'),{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText;
// 默认固定测生产；显式回放只允许冻结候选，不再接受任意环境变量替换源码。
const replay=process.argv.includes('--replay-candidate'),productionSource='src/core/partsClean.ts';
const candidateSource='docs/qa/parts-workflow-20261104/p9b/candidate/partsClean.ts';
const strictSource='docs/qa/parts-workflow-20261104/p9b/r2/before/source/src/core/partsClean.ts';
const cleanSource=replay?candidateSource:productionSource;
const bundle=async(source,name,extra='',resolveDir=dirname(resolve(source)))=>(await build({stdin:{contents:await readFile(source,'utf8')+extra,resolveDir,sourcefile:resolve(source),loader:'ts'},bundle:true,write:false,format:'iife',globalName:name})).outputFiles[0].text;
const current=await bundle(cleanSource,'partsClean',replay?'':'\nexport {cleanPartPixelsInternal, partCleanProtection};');
const strict=await bundle(strictSource,'strictClean','',dirname(resolve(productionSource))),candidate=await bundle(candidateSource,'candidateClean');
const fixtures=resolve('work/build-cache/parts-fixtures/redraws'),manifest=JSON.parse(await readFile(join(fixtures,'manifest.json'),'utf8'));
const browser=await chromium.launch({headless:true});const page=await browser.newPage();
const rows=[],synthetic=[],units=[];let passed=0;const failures=[];
try{
 await page.route('**/*',r=>r.abort());
 await page.addScriptTag({content:`async function loadImg(src){const i=new Image();i.src=src;await i.decode();return i;}function canvasOf(w,h){const c=document.createElement('canvas');c.width=w;c.height=h;return [c,c.getContext('2d')];}${legacy};window.legacyKey=chromaKey;${current};window.currentClean=partsClean;${strict};window.strictClean=strictClean;${candidate};window.candidateClean=candidateClean;`});
 if(current){
  units.push(...await page.evaluate(()=>{
   const checks=[],run=(name,fn)=>{try{fn();checks.push({name,pass:true});}catch(e){checks.push({name,pass:false,error:e.message});}},assert=(value,message)=>{if(!value)throw Error(message);};
   const image=(w,h,rgba=[255,255,255,255])=>{const data=new Uint8ClampedArray(w*h*4);for(let p=0;p<data.length;p+=4)data.set(rgba,p);return {data,width:w,height:h};};
   const paint=(a,x,y,w,h,color)=>{for(let v=y;v<y+h;v++)for(let u=x;u<x+w;u++)a.data.set(color,(v*a.width+u)*4);};
   run('边缘取色忽略 alpha=0 的黑色 RGB，支持微量非零 Alpha',()=>{const a=image(20,20,[0,0,0,0]);a.data.set([250,251,252,1],4*4);assert(JSON.stringify(currentClean.samplePartEdgeColor(a))==='[250,251,252]','透明 RGB 不应参与众数');});
   run('全透明边缘无取色证据，保留深色描边与原始 Alpha',()=>{const a=image(20,20,[0,0,0,0]);paint(a,1,1,18,18,[0,0,0,255]);const r=currentClean.cleanPartPixels(a);assert(r.data.every((v,i)=>v===a.data[i]),'无边缘底色不应吃描边');});
   run('总稿色差10与 Alpha16 阈值、封闭底色填孔',()=>{const a=image(20,20);paint(a,4,4,12,12,[244,255,255,16]);paint(a,5,5,10,10,[255,255,255,255]);const c=currentClean.partSheetContour({...a,background:[255,255,255]});assert(c.mask[10*20+10]===1,'封闭白孔必须归为件内部');assert(c.bounds.x===4&&c.bounds.w===12,'总稿紧框应包含色差11及Alpha16');const b=image(20,20,[245,255,255,255]);assert(currentClean.partSheetContour({...b,background:[255,255,255]})===null,'色差10不应被算作前景');});
   run('硬泛洪不穿过软边通道，柔化仅限被清除区域的一圈边界',()=>{const a=image(32,32);paint(a,8,8,16,16,[25,80,130,255]);paint(a,9,9,14,14,[255,255,255,255]);paint(a,8,15,1,1,[235,235,235,255]);const before=a.data.slice(),r=currentClean.cleanPartPixels(a),alpha=(x,y)=>r.data[(y*32+x)*4+3];assert(alpha(0,0)===0,'外缘硬底应移除');assert(alpha(16,16)===255,'软边不得导通内孔');assert(alpha(8,15)>0&&alpha(8,15)<255,'只柔化外侧相邻软边');assert(a.data.every((v,i)=>v===before[i]),'纯函数不得改输入');assert(r.data.every((v,i)=>i%4===3||v===before[i]),'不得改 RGB');assert(r.notice==='未能取得总稿轮廓，抠底可能不准','回退应说明');});
   run('填孔后的总稿内部逐字节保留，外缘仍可清除',()=>{const reference=image(32,32);paint(reference,8,8,16,16,[40,80,130,255]);paint(reference,9,9,14,14,[255,255,255,255]);const hd=image(160,96);paint(hd,30,20,100,56,[40,80,130,255]);paint(hd,31,21,98,54,[255,255,255,255]);paint(hd,30,47,1,1,[250,250,250,255]);const r=currentClean.cleanPartPixels(hd,{...reference,background:[255,255,255]});assert(r.usedReference,'必须使用轮廓');for(let y=25;y<70;y++)for(let x=40;x<120;x++)for(let c=0;c<4;c++)assert(r.data[(y*160+x)*4+c]===hd.data[(y*160+x)*4+c],'轮廓内部 RGBA 不应变化');assert(r.data[3]===0,'外部应透明');});
   run('不纯总稿和空裁片都回退，仍使用修正后的硬泛洪',()=>{const hd=image(32,32);paint(hd,10,10,12,12,[30,80,130,255]);for(const ref of [{...image(8,8),background:null},{...image(8,8),background:[255,255,255]}]){const r=currentClean.cleanPartPixels(hd,ref);assert(!r.usedReference&&!!r.notice,'回退必须提示');assert(r.data[3]===0,'回退应清外缘');assert(r.data[(15*32+15)*4+3]===255,'回退不得改前景');}});
   run('透明总稿白色前景和高清 Alpha 外接框可对位',()=>{const ref=image(20,20,[0,0,0,0]);paint(ref,4,4,12,12,[255,255,255,255]);const hd=image(80,40,[0,0,0,0]);paint(hd,20,8,40,24,[255,255,255,255]);const r=currentClean.cleanPartPixels(hd,{...ref,background:'transparent'});assert(r.usedReference,'透明总稿应可取白色轮廓');assert(r.data.every((v,i)=>v===hd.data[i]),'已有Alpha对位不得破坏白色前景');});
   run('无前景时不伪造轮廓，错误像素尺寸明确拒绝',()=>{const a=image(10,10),r=currentClean.cleanPartPixels(a,{...a,background:[255,255,255]});assert(!r.usedReference&&r.data[3]===0,'空前景应回退清理');let failed=false;try{currentClean.cleanPartPixels({data:new Uint8ClampedArray(3),width:1,height:1});}catch{failed=true;}assert(failed,'错误尺寸应拒绝');});
   return checks;
  }));
  for(const c of units){if(c.pass){passed++;console.log(`通过：${c.name}`);}else{failures.push(`${c.name}：${c.error}`);console.error(failures.at(-1));}}
 }
 const pixelFixtures=await page.evaluate(async replay=>{
  const image=(w,h,rgba=[255,255,255,255])=>{const data=new Uint8ClampedArray(w*h*4);for(let p=0;p<data.length;p+=4)data.set(rgba,p);return {data,width:w,height:h};};
  const paint=(a,x,y,w,h,color)=>{for(let v=y;v<y+h;v++)for(let u=x;u<x+w;u++)a.data.set(color,(v*a.width+u)*4);};
  const stats=(data,truth)=>{let tp=0,fp=0,fn=0;for(let i=3;i<data.length;i+=4){const a=truth.data[i]>=128,b=data[i]>=128;if(a&&b)tp++;else if(a)fn++;else if(b)fp++;}return {iou:tp/(tp+fp+fn),holes:fn/(tp+fn),tp,fp,fn};};
  const fixtures=[],dark=[214,220,226,255],refColor=[100,130,160,255];
  // 宽浅色断口经两像素通道连入大片近底色内面；真值仍是完整不透明面板。
  for(const background of [[255,255,255],[243,244,246]])for(const gapWidth of [104,160]){
   const input=image(400,320,[...background,255]),truth=image(400,320,[0,0,0,0]),reference=image(96,76);
   paint(reference,8,8,80,60,refColor);paint(input,40,40,320,240,dark);paint(truth,40,40,320,240,[...background,255]);
   const near=background.map(v=>v-4),gap=background.map(v=>v-3),gapX=40+(320-gapWidth)/2;
   paint(input,56,56,288,208,[...near,255]);paint(input,gapX,40,gapWidth,1,[...gap,255]);paint(input,199,41,2,15,[...near,255]);
   input.data.set([near[0],near[1],near[2],173],(160*400+200)*4);truth.data[(160*400+200)*4+3]=173;
   fixtures.push({file:`adversary-${background[0]===255?'white':'gray'}-${gapWidth}.png`,name:'宽断口浅色面板',kind:'adversary',input,truth,reference:{...reference,background:[255,255,255]},gapFraction:gapWidth/320,gapColorDistance:Math.hypot(...gap.map((v,i)=>v-background[i])),background:background[0]===255?'#ffffff':'#f3f4f6'});
  }
  // 整行没有深色证据时，对位仍依总稿；不能把浅色横带从核心截断。
  {
   const base=fixtures[0],input={...base.input,data:base.input.data.slice()},truth={...base.truth,data:base.truth.data.slice()};
   paint(input,40,150,320,2,[251,251,251,255]);
   fixtures.push({file:'core-blank-rows.png',name:'整行近底色横带',kind:'blank-row',input,truth,reference:base.reference,background:'#ffffff'});
  }
  // 紧框宽高比为总稿的0.9/1.1倍，高清还额外削去角部，避免只验证矩形贴框。
  for(const [panelWidth,drift] of [[288,-.1],[352,.1]]){
   const input=image(432,320),truth=image(432,320,[0,0,0,0]),reference=image(96,76),left=(432-panelWidth)/2;
   const inside=(x,y,l,t,w,h,corner)=>{const u=(x+.5-l)/w,v=(y+.5-t)/h;return u>=0&&u<1&&v>=0&&v<1&&Math.min(u,1-u)+Math.min(v,1-v)>=corner;};
   for(let y=0;y<76;y++)for(let x=0;x<96;x++)if(inside(x,y,8,8,80,60,.2))reference.data.set(refColor,(y*96+x)*4);
   for(let y=0;y<320;y++)for(let x=0;x<432;x++)if(inside(x,y,left,40,panelWidth,240,.24)){
    const edge=[[-3,0],[3,0],[0,-3],[0,3]].some(([dx,dy])=>!inside(x+dx,y+dy,left,40,panelWidth,240,.24));
    input.data.set(edge?dark:[251,251,251,255],(y*432+x)*4);truth.data.set([251,251,251,255],(y*432+x)*4);
   }
   fixtures.push({file:`drift-${drift<0?'minus':'plus'}10.png`,name:'削角面板比例漂移',kind:'drift',input,truth,reference:{...reference,background:[255,255,255]},drift,aspectRatioScale:(panelWidth/240)/(80/60),background:'#ffffff'});
  }
  for(const [file,w,h,pw,ph,expectedRadius,expectedCorePixels] of [['core-min8',160,96,100,56,8,3360],['core-fallback1',400,160,240,12,4,928],['core-empty',400,160,240,6,0,0]]){
   const input=image(w,h),truth=image(w,h,[0,0,0,0]),left=(w-pw)/2,top=(h-ph)/2,reference=image(w,h);
   for(const a of [input,truth,reference])paint(a,left,top,pw,ph,refColor);
   fixtures.push({file:file+'.png',name:file,kind:'core-radius',input,truth,reference:{...reference,background:[255,255,255]},expectedRadius,expectedCorePixels,background:'#ffffff'});
  }
  const results=[];
  for(const f of fixtures){
   const {input,truth,reference}=f,{width:w,height:h}=input,[flat,fx]=canvasOf(w,h);fx.putImageData(new ImageData(input.data,w,h),0,0);
   const oldImage=await loadImg(await legacyKey(flat.toDataURL(),{edgeConnected:true,tolerance:24,soft:16})),[oldCanvas,ox]=canvasOf(w,h);ox.drawImage(oldImage,0,0);
   const old=ox.getImageData(0,0,w,h).data,strict=strictClean.cleanPartPixels(input,reference).data,candidate=candidateClean.cleanPartPixels(input,reference).data;
   const before=input.data.slice(),production=currentClean.cleanPartPixels(input,reference).data;
   const noCore=replay?candidate:currentClean.cleanPartPixelsInternal(input,reference,false).data;
   const masks=replay?null:currentClean.partCleanProtection(input,reference);
   let corePixels=0,coreBackground=0,coreByteChanges=0;
   if(masks?.core)for(let p=0;p<w*h;p++)if(masks.core[p]){corePixels++;if(truth.data[p*4+3]<128)coreBackground++;for(let c=0;c<4;c++)if(production[p*4+c]!==before[p*4+c])coreByteChanges++;}
   const r={file:f.file,name:f.name,kind:f.kind,background:f.background,old:stats(old,truth),strict:stats(strict,truth),candidate:stats(candidate,truth),current:stats(production,truth),noCore:stats(noCore,truth),corePixels,coreBackground,coreBackgroundFraction:corePixels?coreBackground/corePixels:0,coreByteChanges,coreRadius:masks?.coreRadius??null,gapFraction:f.gapFraction,gapColorDistance:f.gapColorDistance,drift:f.drift,aspectRatioScale:f.aspectRatioScale};
   const errors=[],assert=(v,m)=>{if(!v)errors.push(m);};
   assert(input.data.every((v,i)=>v===before[i]),'不得修改输入');assert(production.every((v,i)=>i%4===3||v===before[i]),'不得修改RGB');
   assert(r.current.iou>=.97,`IoU ${r.current.iou} < 0.97`);assert(r.current.holes<.005,`内部空洞 ${r.current.holes} >= 0.5%`);
   if(!replay){assert(coreByteChanges===0,'核心RGBA必须逐字节保留');assert(noCore.every((v,i)=>v===candidate[i]),'关闭核心必须复现冻结候选');}
   if(f.kind==='blank-row'&&!replay)assert(corePixels>0&&r.noCore.holes-r.current.holes>.2,'无颜色证据的整行也必须保留核心');
   if(f.kind==='adversary'){
    assert(f.gapFraction>=.3&&f.gapColorDistance<=15,'断口必须足够宽且接近底色');assert(r.candidate.holes>.2&&r.noCore.holes>.2,'关闭核心须出现超过20%的明显空洞');
    assert(r.noCore.holes-r.current.holes>.2,'核心应实际阻止内部挖空');if(!replay)assert(corePixels>0,'面板应有非空核心');
   }
   if(f.kind==='drift'){
    assert(Math.abs(f.aspectRatioScale-(1+f.drift))<1e-12,'必须实际存在±10%宽高比漂移');
    if(!replay){assert(corePixels>0,'漂移件必须有非空核心');assert(r.coreBackgroundFraction<=.002,`核心含真值背景 ${r.coreBackgroundFraction} > 0.2%`);}
   }
   if(f.kind==='core-radius'&&!replay){assert(r.coreRadius===f.expectedRadius,`错误核心半径 ${r.coreRadius}`);assert(corePixels===f.expectedCorePixels,`错误核心面积 ${corePixels}`);}
   const thumb=280,th=Math.round(h/w*thumb),views=[truth.data,input.data,old,strict,candidate,production],[comparison,cx]=canvasOf(thumb*6,th+30);cx.font='16px sans-serif';
   for(let col=0;col<6;col++){
    const x=col*thumb;cx.fillStyle='#fff';cx.fillRect(x,0,thumb,30);cx.fillStyle='#222';cx.fillText(['Alpha truth','Flattened','Old','Strict','Candidate','Production core'][col],x+8,21);
    for(let y=0;y<th;y+=10)for(let u=0;u<thumb;u+=10){cx.fillStyle=(u/10+y/10)%2?'#c8c8c8':'#eee';cx.fillRect(x+u,y+30,10,10);}
    const [c,ctx]=canvasOf(w,h);ctx.putImageData(new ImageData(new Uint8ClampedArray(views[col]),w,h),0,0);cx.drawImage(c,x,30,thumb,th);
   }
   results.push({...r,errors,png:comparison.toDataURL().split(',')[1]});
  }
  return results;
 },replay);
 for(const {png,errors,...record} of pixelFixtures){
  synthetic.push(record);await writeFile(join(dir,record.file),Buffer.from(png,'base64'));console.log(JSON.stringify(record));
  if(!errors.length){passed++;console.log(`通过：纯像素 ${record.file} 核心保护与真实Alpha`);}else{for(const error of errors)failures.push(`${record.file}：${error}`);console.error(errors.join('\n'));}
 }
 if(!process.argv.includes('--units-only')){
 const detect=(await build({entryPoints:['src/core/partsDetect.ts'],bundle:true,write:false,format:'iife',globalName:'partsDetect'})).outputFiles[0].text;await page.addScriptTag({content:detect+';window.detectSheetParts=partsDetect.detectSheetParts;'});
 const sheet=await readFile(resolve(fixtures,manifest.sheet));
 await page.evaluate(async b=>{const image=await loadImg('data:image/png;base64,'+b);const [c,x]=canvasOf(image.width,image.height);x.drawImage(image,0,0);window.sheet=x.getImageData(0,0,c.width,c.height);window.sheetBackground=detectSheetParts(sheet.data,sheet.width,sheet.height);},sheet.toString('base64'));
 for(const item of manifest.items){
  const src=(await readFile(join(fixtures,item.file))).toString('base64');
  const result=await page.evaluate(async({src,item})=>{
   const image=await loadImg('data:image/png;base64,'+src),w=image.width,h=image.height,[original,ox]=canvasOf(w,h);ox.drawImage(image,0,0);const truth=ox.getImageData(0,0,w,h);
   const [sx,sy,sw,sh]=item.sheetBoxPx,[crop,cx]=canvasOf(sw,sh),[sc,scx]=canvasOf(sheet.width,sheet.height);scx.putImageData(sheet,0,0);cx.drawImage(sc,sx,sy,sw,sh,0,0,sw,sh);
   const reference={...cx.getImageData(0,0,sw,sh),data:cx.getImageData(0,0,sw,sh).data,width:sw,height:sh,background:sheetBackground.uniform?sheetBackground.background:null};
   const stats=data=>{let tp=0,fp=0,fn=0;for(let i=3;i<data.length;i+=4){const a=truth.data[i]>=128,b=data[i]>=128;if(a&&b)tp++;else if(a)fn++;else if(b)fp++;}return {iou:tp/(tp+fp+fn),holes:fn/(tp+fn),tp,fp,fn};};
   const rows=[],canvases=[];
   for(const color of ['#ffffff','#f3f4f6']){
    const [flat,fx]=canvasOf(w,h);fx.fillStyle=color;fx.fillRect(0,0,w,h);fx.drawImage(original,0,0);const input=fx.getImageData(0,0,w,h);
    const old=await loadImg(await legacyKey(flat.toDataURL(),{edgeConnected:true,tolerance:24,soft:16})),[oc,ocx]=canvasOf(w,h);ocx.drawImage(old,0,0);
    const clean=currentClean.cleanPartPixels(input,reference),strict=strictClean.cleanPartPixels(input,reference),candidate=candidateClean.cleanPartPixels(input,reference);
    const [nc,nx]=canvasOf(w,h);nx.putImageData(new ImageData(new Uint8ClampedArray(clean.data),w,h),0,0);
    const toCanvas=data=>{const [c,x]=canvasOf(w,h);x.putImageData(new ImageData(new Uint8ClampedArray(data),w,h),0,0);return c;};
    rows.push({background:color,old:stats(ocx.getImageData(0,0,w,h).data),strict:stats(strict.data),candidate:stats(candidate.data),current:stats(clean.data),usedReference:clean.usedReference});canvases.push(flat,oc,toCanvas(strict.data),toCanvas(candidate.data),nc);
   }
   const thumb=320,th=Math.round(h/w*thumb),[comparison,tx]=canvasOf(thumb*6,(th+30)*2);tx.font='16px sans-serif';
   for(let row=0;row<2;row++)for(let col=0;col<6;col++){
    const x=col*thumb,y=row*(th+30);tx.fillStyle='#fff';tx.fillRect(x,y,thumb,30);tx.fillStyle='#222';tx.fillText(['Alpha truth','Flattened','Old','Strict','Candidate','Production core'][col],x+8,y+21);
    for(let v=0;v<th;v+=12)for(let u=0;u<thumb;u+=12){tx.fillStyle=((u/12+v/12)%2)?'#c8c8c8':'#eeeeee';tx.fillRect(x+u,y+30+v,12,12);}tx.drawImage(col===0?original:canvases[row*5+col-1],x,y+30,thumb,th);
   }
   return {rows,png:comparison.toDataURL().split(',')[1],sheetBackground:sheetBackground.background,width:w,height:h};
  },{src,item});
  await writeFile(join(dir,item.file),Buffer.from(result.png,'base64'));
  for(const row of result.rows){const record={file:item.file,name:item.name,width:result.width,height:result.height,...row};rows.push(record);console.log(JSON.stringify(record));
   try{assert.ok(row.current.iou>=(item.part==='p04'?.93:.97),`${item.file}/${row.background} IoU ${row.current.iou}`);if(item.part!=='p04')assert.ok(row.current.holes<.005,`${item.file}/${row.background} 内部空洞 ${row.current.holes}`);passed++;console.log(`通过：${item.file}/${row.background} IoU 与内部空洞`);}catch(e){failures.push(e.message);console.error(e.message);}
  }
 }
 assert.ok(rows.some(r=>r.file.startsWith('redraw-p02')&&(r.old.iou<.97||r.old.holes>=.005)),'旧算法必须在主背景板红测');passed++;console.log('通过：旧算法在真实主背景板红测失败');
 }
}finally{await browser.close();const hashes={};for(const source of [cleanSource,strictSource,candidateSource])hashes[source]=createHash('sha256').update(await readFile(source)).digest('hex');await writeFile(join(dir,'results.json'),JSON.stringify({source:cleanSource,sourceSha256:hashes[cleanSource],hashes,replay,legacySha256:createHash('sha256').update(legacySource).digest('hex'),passed,failures,units,synthetic,rows},null,2));}
console.log(`轮廓抠底 ${passed} 项通过，${failures.length} 项失败`);assert.deepEqual(failures,[]);
