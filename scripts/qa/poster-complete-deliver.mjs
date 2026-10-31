// 真实 Qwen 补齐候选、软光效复测和可编辑文件交付；不自动采用模型重绘。
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFile,writeFile,mkdir,access,copyFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {spawn} from 'node:child_process';
const require=createRequire(import.meta.url),{build}=createRequire(require.resolve('vite/package.json'))('esbuild');
const {createCanvas,loadImage,GlobalFonts}=require(join(process.env.MOMO_QA_NODE_MODULES,'@napi-rs/canvas'));
const {initializeCanvas,readPsd}=require('ag-psd');initializeCanvas(createCanvas,undefined,(w,h)=>createCanvas(w,h).getContext('2d').createImageData(w,h));
GlobalFonts.registerFromPath('C:/Windows/Fonts/msyh.ttc','Microsoft YaHei');GlobalFonts.registerFromPath('C:/Windows/Fonts/simsun.ttc','SimSun');
const out=resolve(process.env.MOMO_POSTER_QA_DATA||'.codex/poster-complete-five-20260926'),delivery=resolve(process.env.MOMO_POSTER_QA_DELIVERY||'docs/qa/poster-rebuild/complete-five-20260926');await mkdir(delivery,{recursive:true});
const read=async p=>JSON.parse(await readFile(p,'utf8')),save=async(p,v)=>writeFile(p,JSON.stringify(v,null,2));
const exists=async p=>{try{await access(p);return true;}catch{return false;}};
async function bundle(name){const p=resolve(`node_modules/.cache/poster-complete/deliver-${name}.cjs`);await build({entryPoints:[`src/core/poster/${name}.ts`],bundle:true,platform:'node',format:'cjs',outfile:p,packages:'external',plugins:name==='qwen21'?[{name:'隔离网络传输',setup(b){b.onResolve({filter:/\/services\/comfy$/},()=>({path:'comfy',namespace:'stub'}));b.onResolve({filter:/\/ming$/},()=>({path:'ming',namespace:'stub'}));b.onLoad({filter:/.*/,namespace:'stub'},a=>({contents:a.path==='comfy'?'export async function runComfyTemplate(){throw Error("使用隔离传输")};':'export async function cancelPosterPrompt(){}',loader:'js'}));}}]:[]});return require(p);}
const {modelRepair}=await bundle('modelRepair'),{qwenPosterTemplate,posterQwenCard}=await bundle('qwen21'),{repairTarget}=await bundle('semantics');
const {buildPosterPsd,renderPosterComposite}=await bundle('export'),{buildPosterPdf}=await bundle('pdf');
const fonts=(await read('.codex/poster-tripartite-20260926/fonts/result.json')).fonts;
const renderer={createCanvas,loadImage,hasFont:n=>fonts.some(f=>f.postScriptName===n)};
function run(args,input){return new Promise((ok,fail)=>{const p=spawn(process.env.MOMO_QA_PYTHON,args,{windowsHide:true,env:{...process.env,PYTHONIOENCODING:'utf-8'}});let stdout='',stderr='';p.stdout.on('data',v=>stdout+=v);p.stderr.on('data',v=>stderr+=v);p.on('error',fail);p.on('exit',code=>code?fail(Error(stderr.slice(-2000)||stdout.slice(-2000))):ok(stdout));p.stdin.end(input??'');});}
const encoded=src=>Buffer.from(src.split(',')[1],'base64'),manifest=[];
for(const c of await read(join(out,'cases.json'))){
 const dir=join(out,c.id),dest=join(delivery,c.id);await mkdir(dest,{recursive:true});let job=await read(join(dir,'job.json'));
 if(!await exists(join(dir,'effects-refined.json'))||process.argv.includes('--refresh-effects')){
  const occupied=createCanvas(c.width,c.height),ctx=occupied.getContext('2d');for(const l of job.layers.filter(l=>l.role!=='background'&&!l.effect))ctx.drawImage(await loadImage(l.src),0,0);
  const bg=job.layers.find(l=>l.role==='background'),data=async p=>'data:image/png;base64,'+(await readFile(p)).toString('base64');
  const script=(await readFile('src-tauri/src/poster_masks.py','utf8'))+'\nimport json\nprint(json.dumps(extract_effects(json.load(sys.stdin))))';
  const effects=JSON.parse(await run(['-c',script],JSON.stringify({image:await data(job.sourceSrc),background:await data(bg.src),occupied:occupied.toDataURL(),plan:job.plan})));
  for(const e of effects.layers){const p=join(dir,e.id+'-soft.png');await writeFile(p,encoded(e.src));job.layers.find(l=>l.id===e.id).src=p;}
  await save(join(dir,'effects-refined.json'),{warnings:effects.warnings,engine:'连续场补光＋扩大软过渡＋边缘色差校正'});await save(join(dir,'job.json'),job);
 }
 if(!process.argv.includes('--export-only'))for(const layer of job.layers.filter(l=>l.role==='subject'||(c.id==='39'&&l.role==='decoration'&&!l.effect))){
  const folder=join(dir,'complete-'+layer.id);await mkdir(folder,{recursive:true});if(await exists(join(folder,'completion.png')))continue;
  console.log(c.id,layer.name,'Qwen 2.1 补齐开始');
  const mask=createCanvas(c.width,c.height);mask.getContext('2d').fillStyle='#fff';mask.getContext('2d').fillRect(0,0,c.width,c.height);
  const config={method:'qwen21',operation:'replace',resolution:'original',quality:'auto',prompt:'补齐当前物件被遮挡或切割遗漏的边缘结构，保持原产品外观、比例、尺寸和在整张画布中的位置。固定彩带、花饰及盖子完整保留。玻璃保留真实透明、内部细节与折射，去掉透过玻璃夹带的旧背景颜色。物件外真实透明，不加文字，不加阴影、光晕、倒影。'};
  const result=await modelRepair(layer.src,mask.toDataURL(),posterQwenCard,config,new AbortController().signal,()=>{},renderer,async(card,req)=>{
   const references=[];for(const [i,src] of req.refImages.entries()){const p=join(folder,`reference-${i}.png`);await writeFile(p,encoded(src));references.push(p);}
   const workflow=qwenPosterTemplate(c.width,c.height,req.prompt,references.length,true,c.seed+2000).workflow;
   const file=join(folder,'request.json');await save(file,{case:c,folder,prompt:req.prompt,references,transparent:true,label:'qwen-complete',workflow});await run(['scripts/qa/poster-complete-five.py','qwen','--request',file]);req.onRequestSpec?.({requestedSize:`${c.width}x${c.height}`});return [join(folder,'source.png')];
  },undefined,repairTarget(layer,job.layers,job.plan));
  await writeFile(join(folder,'completion.png'),encoded(result.src));await save(join(folder,'result.json'),{model:result.model,diagnostic:result.diagnostic,autoAdopted:false,layerId:layer.id});console.log(c.id,layer.name,'补齐候选完成');
 }
 const originalSources=new Map(job.layers.map(l=>[l.id,l.src]));
 const adopted=await exists(join(dir,'adopt-completion.json'))?await read(join(dir,'adopt-completion.json')):{ids:[]};
 for(const id of adopted.ids){const layer=job.layers.find(l=>l.id===id);assert.ok(layer);layer.src=join(dir,'complete-'+id,'completion.png');layer.origin='repaired';}
 await save(join(dir,'delivery-job.json'),job);
 const preview=await renderPosterComposite(job,renderer);await writeFile(join(dest,'preview.png'),preview.toBuffer('image/png'));
 await copyFile(job.sourceSrc,join(dest,'source.png'));
 const psd=await buildPosterPsd(job,'',300,renderer);await writeFile(join(dest,'original-text.psd'),psd);
 const parsed=readPsd(psd,{skipLayerImageData:true,skipCompositeImageData:true});assert.equal(parsed.width,c.width);assert.equal(parsed.children.length,job.layers.length);
 await writeFile(join(dest,'preview.pdf'),await buildPosterPdf(job,300,renderer));
 // 原文字像素和替代字体分别交付；字体来自实际本机枚举，不声称匹配原字体。
 const textReview=await exists(join(dir,'text-review.json'))?await read(join(dir,'text-review.json')):null;
 const editable=structuredClone(job);editable.texts=editable.texts.map((t,i)=>{
  if(textReview&&!textReview.editableTexts.includes(t.confirmedText))return t;
  const f=fonts.find(f=>f.postScriptName===(c.id==='36'||i>0?'MicrosoftYaHei':'SimSun'));assert.ok(f);
  const ctx=createCanvas(1,1).getContext('2d'),[x,y,w,h]=t.sourceBox;let lo=4,hi=h*1.5;
  for(let n=0;n<24;n++){const size=(lo+hi)/2;ctx.font=`${size}px "${f.family}"`;const m=ctx.measureText(t.confirmedText);if(m.width>w||m.actualBoundingBoxAscent+m.actualBoundingBoxDescent>h)hi=size;else lo=size;}
  ctx.font=`${lo}px "${f.family}"`;const metrics=ctx.measureText(t.confirmedText);
  return {...t,mode:'editable',fontConfirmed:true,fontPostScriptName:f.postScriptName,fontFamily:f.family,fontSizePx:lo,lineHeightPx:lo*1.2,baselinePx:metrics.actualBoundingBoxAscent,transform:[1,0,0,1,x,y],rotationDeg:0,color:textReview?.colors?.[t.confirmedText]??(c.id==='36'?'#f5f5f5':'#191919'),oldPixelsCleared:true};
 });
 const nativeTexts=editable.texts.filter(t=>t.mode==='editable'),nativeIds=new Set(nativeTexts.map(t=>t.id));
 editable.layers=editable.layers.map(l=>({...l,visible:l.role==='text'&&(!textReview||nativeIds.has(l.sourceTextId))?false:l.visible}));for(const [i,t]of nativeTexts.entries())editable.layers.push({id:'editable-'+t.id,textId:t.id,name:'可编辑 · '+t.confirmedText,role:'text',src:'',box:[0,0,1,1],zIndex:30+i,visible:true,origin:'text-render',sourceHash:job.sourceHash,inferred:false,adopted:false});
 const editPsd=await buildPosterPsd(editable,'',300,renderer),editParsed=readPsd(editPsd,{skipLayerImageData:true,skipCompositeImageData:true});assert.deepEqual(editParsed.children.filter(l=>l.text).map(l=>l.text.text),nativeTexts.map(t=>t.confirmedText));await writeFile(join(dest,'editable.psd'),editPsd);
 await writeFile(join(dest,'editable-preview.png'),(await renderPosterComposite(editable,renderer)).toBuffer('image/png'));
 const pdfPackage=join(dest,'Photoshop-PDF');await mkdir(pdfPackage,{recursive:true});await writeFile(join(pdfPackage,'input.psd'),editPsd);await copyFile('integrations/photoshop-poster/export-layered-pdf.jsx',join(pdfPackage,'export-layered-pdf.jsx'));
 await writeFile(join(pdfPackage,'使用说明.txt'),'在 Photoshop 中通过 文件→脚本→浏览 运行 export-layered-pdf.jsx，生成保留 Photoshop 编辑能力的 PDF。本轮未启动 Photoshop；预览 PDF 为合成图，不是通用可编辑 PDF。');
 const product=job.layers.find(l=>l.role==='subject');const moved={...job,layers:job.layers.map(l=>l.id===product?.id||l.productId===product?.id?{...l,box:[-.12,0,1,1]}:l)};await writeFile(join(dest,'moved.png'),(await renderPosterComposite(moved,renderer)).toBuffer('image/png'));
 const layerRows=[];for(const [i,l]of job.layers.entries()){await copyFile(originalSources.get(l.id),join(dest,`layer-${i}.png`));const comp=join(dir,'complete-'+l.id,'completion.png');if(await exists(comp))await copyFile(comp,join(dest,`complete-${i}.png`));layerRows.push({id:l.id,name:l.name,role:l.role,zIndex:l.zIndex,effect:l.effect,productId:l.productId,file:`layer-${i}.png`,completion:await exists(comp)?`complete-${i}.png`:undefined,adopted:adopted.ids.includes(l.id)});}
 const record={...c,vision:'k3（MiniMax-M3 独立对照）',generation:'本地 Qwen Image 2.1',completion:'本地 Qwen Image 2.1',segmentation:'SAM 2.1 CPU + GrabCut',layers:layerRows,textLayers:nativeTexts.length,psdReopened:true,visualPass:null,notes:[textReview?'仅明确读清的文字生成原生字；乱码保留像素并列为未通过':'文字经过校对；原像素字与替代字体原生字分别交付','效果为估计，透明材质为候选，不代表自动质量达标']};await save(join(dest,'report.json'),record);manifest.push(record);console.log(c.id,'交付导出完成');
}
await save(join(delivery,'manifest.json'),manifest);
