import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {createRequire} from 'node:module';
import {join,resolve} from 'node:path';
const require=createRequire(import.meta.url),runtime=process.env.MOMO_QA_NODE_MODULES;assert.ok(runtime);
const {chromium}=require(join(runtime,'playwright'));
const out=resolve(process.env.MOMO_QA_EVIDENCE??'docs/qa/parts-workflow-20261104/p2/fixture');await fs.mkdir(out,{recursive:true});
const url=`http://[::1]:${process.env.MOMO_QA_PORT??1430}`,browser=await chromium.launch({headless:true}),page=await browser.newPage({viewport:{width:1280,height:900},acceptDownloads:true}),errors=[];
page.on('pageerror',e=>errors.push(e.message));
await page.route('**/*',r=>r.request().url().startsWith(url+'/')||/^(data:|blob:)/.test(r.request().url())?r.continue():r.abort());
try {
 await page.goto(url+'/scripts/qa/quick-elements.html', { timeout: 120000 });await page.waitForFunction(()=>window.qeQA?.job());
 const result=await page.evaluate(async()=>{
  const q=window.qeQA,a=await import('/src/core/partsAssembly.ts'),math=await import('/src/core/partsAssemble.ts'),rules=await import('/src/core/quickElementRules.ts'),geometry=await import('/src/core/layerGeometry.ts'),layers=await import('/src/core/layering.ts');
  const detection=await fetch('/docs/qa/parts-workflow-20261104/detect-mengchong.json').then(r=>r.json());
  const source=new Image();source.src='/docs/qa/parts-workflow-20261104/mengchong-crop.png';await source.decode();
  const sheet=document.createElement('canvas');sheet.width=source.naturalWidth;sheet.height=source.naturalHeight;const ctx=sheet.getContext('2d');ctx.drawImage(source,0,0);const raw=ctx.getImageData(0,0,sheet.width,sheet.height);
  const src=sheet.toDataURL();q.reset();q.useBoard.getState().updateData('qa-source',{src,quickElementJob:undefined});
  let job=await q.engine.newQuickElements('qa-source',src,new AbortController().signal);
  const hd=[],references=[];
  const items=detection.parts.map((part,index)=>{
   const roi=rules.quickElementPixelBox(part.box,job.sourceSize),crop=ctx.getImageData(roi.x,roi.y,roi.w,roi.h);
   // 夹具模拟高清件：只抠除接近底色的像素，2倍最近邻，然后四边各加37像素透明留白。
   for(let p=0;p<crop.data.length;p+=4)if(Math.max(...detection.background.map((v,c)=>Math.abs(v-crop.data[p+c])))<=10)crop.data[p+3]=0;
   const partCanvas=document.createElement('canvas');partCanvas.width=roi.w;partCanvas.height=roi.h;partCanvas.getContext('2d').putImageData(crop,0,0);
   const large=document.createElement('canvas');large.width=roi.w*2+74;large.height=roi.h*2+74;const lc=large.getContext('2d');lc.imageSmoothingEnabled=false;lc.drawImage(partCanvas,37,37,roi.w*2,roi.h*2);
   const png=large.toDataURL(),id=`fixture-${index+1}`,item={id,name:`部件 ${index+1}`,role:'decoration',description:'合成高清夹具',...part,selected:true,status:'done'};
   const alpha=math.alphaBounds(lc.getImageData(0,0,large.width,large.height).data,large.width,large.height),ref=math.referenceBoundsFor(raw.data,sheet.width,sheet.height,item,detection.background);
   hd.push({name:id,src:png,alpha,width:large.width,height:large.height});references.push(ref);
   return {...item,result:{src:png,rawSrc:png,width:large.width,height:large.height,method:'redraw',alpha:{kind:'transparent',transparentFraction:.3,visibleFraction:.7,message:'夹具透明'},inputFingerprint:rules.quickElementFingerprint(job,item),meetsTarget:true,reviewed:true}};
  });
  job=q.engine.editQuickElements(job,{items});job=await a.assembleParts(job,{outputScale:2,background:'sampled'});
  const exported=await a.partsExportData(job),overlay=document.createElement('canvas');overlay.width=exported.width;overlay.height=exported.height;const oc=overlay.getContext('2d');const image=new Image();image.src=exported.composite;await image.decode();oc.drawImage(image,0,0);oc.globalAlpha=.5;oc.drawImage(sheet,0,0,overlay.width,overlay.height);
  const table=job.items.map((item,index)=>{
   const p=item.placement,r=geometry.layerRect(p.box,exported.width,exported.height),h=hd[index],alpha=h.alpha,ref=references[index],sx=r.width/h.width,sy=r.height/h.height;
   const placed={x:(r.left+alpha.x*sx)/2,y:(r.top+alpha.y*sy)/2,w:alpha.w*sx/2,h:alpha.h*sy/2};
   const distance=Math.hypot(placed.x+placed.w/2-ref.x-ref.w/2,placed.y+placed.h/2-ref.y-ref.h/2);
   return {index:index+1,ref,placed,deviation:p.deviation,centerPx:distance,centerFraction:distance/Math.max(ref.w,ref.h),widthRatio:placed.w/ref.w,heightRatio:placed.h/ref.h,placement:p.box};
  });
  window.partsFixture={job,a,layers,hd,references};q.useUi.setState({quickElementStep:4});
  return {composite:exported.composite,overlay:overlay.toDataURL(),table,hd:hd.map(({name,src})=>({name,src})),width:exported.width,height:exported.height,current:a.partsAssemblyCurrent(job)};
 });
 assert.equal(result.current,true);assert.equal(result.table.length,21);
 for(const name of ['composite','overlay'])await fs.writeFile(join(out,`${name}.png`),Buffer.from(result[name].split(',')[1],'base64'));
 await fs.mkdir(join(out,'hd'),{recursive:true});for(const h of result.hd)await fs.writeFile(join(out,'hd',`${h.name}.png`),Buffer.from(h.src.split(',')[1],'base64'));
 await fs.writeFile(join(out,'alignment.json'),JSON.stringify({width:result.width,height:result.height,items:result.table},null,2));
 for(const row of result.table){assert.ok(row.centerFraction<=.02,`部件${row.index}中心`);assert.ok(Math.abs(row.widthRatio-1)<=.02,`部件${row.index}宽度`);assert.ok(Math.abs(row.heightRatio-1)<=.02,`部件${row.index}高度`);}
 await page.waitForSelector('.qe-assemble .poster-plan-box');await page.waitForTimeout(200);
 const box=page.locator('.qe-assemble .poster-plan-box').first();await box.click();const before=await page.evaluate(()=>window.qeQA.job().items[0].placement);
 const corner=await box.locator('[data-resize="se"]').boundingBox();assert.ok(corner);
 await page.mouse.move(corner.x+corner.width/2,corner.y+corner.height/2);await page.mouse.down();await page.mouse.move(corner.x+20,corner.y+15,{steps:5});await page.mouse.up();
 await page.waitForFunction(()=>window.qeQA.job().items[0].placement.manual===true);
 const adjusted=await page.evaluate(()=>{const i=window.qeQA.job().items[0],p=i.placement,s=window.qeQA.job().sourceSize;return {manual:p.manual,ratio:p.box[2]*s.width/(p.box[3]*s.height),expected:i.result.width/i.result.height,stale:!window.partsFixture.a.partsAssemblyCurrent(window.qeQA.job())};});
 assert.equal(adjusted.manual,true);assert.ok(Math.abs(adjusted.ratio-adjusted.expected)<1e-8);assert.equal(adjusted.stale,true);assert.equal(await page.locator('.qe-steps li').nth(4).getByRole('button').isEnabled(),false);
 await page.getByRole('button',{name:'重置位置',exact:true}).first().click();
 await page.waitForFunction(()=>!window.qeQA.job().items[0].placement);
 await page.getByRole('button',{name:'组装到画布',exact:true}).click();await page.waitForFunction(()=>window.partsFixture.a.partsAssemblyCurrent(window.qeQA.job()));
 const reset=await page.evaluate(()=>window.qeQA.job().items[0].placement);assert.deepEqual(reset.box,before.box);
 await page.getByRole('checkbox',{name:'叠加原总稿',exact:true}).check();await page.getByRole('slider',{name:'原总稿不透明度'}).fill('0.5');
 const layouts=[];
 for(const step of [4,5]){
  if(step===5)await page.getByRole('button',{name:'继续导出',exact:true}).click();
  for(const theme of ['light','dark','black'])for(const width of [1280,1440]){
   await page.setViewportSize({width,height:900});await page.evaluate(t=>document.documentElement.dataset.theme=t,theme);await page.waitForTimeout(150);
   const geometry=await page.evaluate(()=>{const el=document.querySelector('.qe-dialog'),r=el.getBoundingClientRect(),footer=document.querySelector('.qe-footer').getBoundingClientRect(),body=document.querySelector('.qe-body');return {left:r.left,right:r.right,footerBottom:footer.bottom,overflow:el.scrollWidth>el.clientWidth,bodyOverflow:body.scrollWidth>body.clientWidth,current:document.querySelectorAll('.qe-steps [aria-current="step"]').length};});
   assert.equal(geometry.overflow,false);assert.equal(geometry.bodyOverflow,false);assert.equal(geometry.current,1);assert.ok(geometry.left>=0&&geometry.right<=width&&geometry.footerBottom<=900);layouts.push({step,theme,width,...geometry});
   await page.screenshot({path:join(out,`step-${step}-${theme}-${width}.png`)});
  }
 }
 const download=page.waitForEvent('download');await page.getByRole('button',{name:'导出素材包 ZIP',exact:true}).click();const zip=await download;await zip.saveAs(join(out,'素材包.zip'));
 const {default:JSZip}=await import('jszip'),archive=await JSZip.loadAsync(await fs.readFile(join(out,'素材包.zip'))),manifest=JSON.parse(await archive.file('素材信息.json').async('text'));
 assert.equal(manifest.items.length,21);assert.equal(manifest.outputSize.width,result.width);assert.equal(manifest.background,'sampled');assert.ok(archive.file('原总稿.png'));assert.ok(archive.file('组装合成图.png'));assert.ok(manifest.items.every(i=>i.placement.width>0&&i.placement.height>0));
 const psdDownload=page.waitForEvent('download');await page.getByRole('button',{name:'导出分层 PSD',exact:true}).click();await (await psdDownload).saveAs(join(out,'组装分层.psd'));
 const {createCanvas,ImageData,loadImage}=require(join(runtime,'@napi-rs/canvas')),{initializeCanvas,readPsd}=require('ag-psd');initializeCanvas(createCanvas,(w,h)=>new ImageData(w,h));
 const psd=readPsd(await fs.readFile(join(out,'组装分层.psd')));assert.equal(psd.children.length,23);assert.equal(psd.children[0].name,'原总稿（参考）');assert.equal(psd.children[0].hidden,true);assert.equal(psd.children[1].name,'底色');
 const readback=[];for(const row of result.table){const layer=psd.children[row.index+1],b=row.placement,left=Math.round(b[0]*result.width),top=Math.round(b[1]*result.height),width=Math.round((b[0]+b[2])*result.width)-left,height=Math.round((b[1]+b[3])*result.height)-top;
  for(const [v,expected] of [[layer.left,left],[layer.top,top],[layer.right-layer.left,width],[layer.bottom-layer.top,height]])assert.ok(Math.abs(v-expected)<=1);readback.push({index:row.index,left:layer.left,top:layer.top,width:layer.right-layer.left,height:layer.bottom-layer.top});}
 const compositeImage=await loadImage(Buffer.from(result.composite.split(',')[1],'base64')),compositeCanvas=createCanvas(result.width,result.height);compositeCanvas.getContext('2d').drawImage(compositeImage,0,0);
 for(const [x,y] of [[0,0],[100,100],[900,500],[1500,1100]])assert.deepEqual([...psd.canvas.getContext('2d').getImageData(x,y,1,1).data],[...compositeCanvas.getContext('2d').getImageData(x,y,1,1).data]);
 await fs.writeFile(join(out,'psd-readback.json'),JSON.stringify({count:23,hiddenReference:psd.children[0].hidden,items:readback},null,2));
 await fs.writeFile(join(out,'results.json'),JSON.stringify({checks:7,parts:21,psdLayers:23,maxCenterFraction:Math.max(...result.table.map(r=>r.centerFraction)),maxSizeError:Math.max(...result.table.flatMap(r=>[Math.abs(r.widthRatio-1),Math.abs(r.heightRatio-1)])),layouts,adjusted,errors},null,2));
 assert.deepEqual(errors,[]);console.log('21件夹具对位、锁比例微调/重置、过期拦截、12张截图、完整ZIP、23层PSD回读：7组通过');
}finally{await browser.close();}
