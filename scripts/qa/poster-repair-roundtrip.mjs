// 复用 20 张真实 Qwen 海报，调用产品分层、LaMa、几何和导出函数；不写入用户画布。
import {createRequire} from 'node:module';
import {readFile,writeFile,mkdir,access} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {spawn} from 'node:child_process';
import {createHash} from 'node:crypto';
import {measuredCanvasFactory} from './poster-tripartite-canvas.mjs';
const require=createRequire(import.meta.url),{createCanvas,loadImage}=require(join(process.env.MOMO_QA_NODE_MODULES,'@napi-rs/canvas'));
const {build}=createRequire(require.resolve('vite/package.json'))('esbuild'),{initializeCanvas,readPsd}=require('ag-psd');
initializeCanvas(createCanvas,undefined,(w,h)=>createCanvas(w,h).getContext('2d').createImageData(w,h));
const moduleFile=resolve('node_modules/.cache/poster-qa/repair-all.cjs');await mkdir(resolve('node_modules/.cache/poster-qa'),{recursive:true});
const bundled=await build({stdin:{contents:`export * from './src/core/poster/originalSplit';export * from './src/core/poster/export';export * from './src/core/poster/pdf';export * from './src/core/poster/ocr';export * from './src/core/poster/textLayout';export * from './src/core/poster/baseLayers';export * from './src/core/poster/quality';`,resolveDir:process.cwd()},bundle:true,platform:'node',format:'cjs',packages:'external',write:false});
await writeFile(moduleFile,bundled.outputFiles[0].contents);const api=require(moduleFile);
const base=resolve('.codex/poster-tripartite-20260926'),out=resolve(process.env.MOMO_POSTER_QA_OUT??'.codex/poster-repair-20260926');await mkdir(out,{recursive:true});
const read=async p=>JSON.parse(await readFile(p,'utf8')),cases=await read(join(base,'cases.json')),fonts=(await read(join(base,'fonts/result.json'))).fonts;
const renderer={createCanvas:measuredCanvasFactory(createCanvas),loadImage,hasFont:n=>fonts.some(f=>f.postScriptName===n)};
globalThis.document={createElement:()=>renderer.createCanvas(1,1),fonts:{load:async()=>[]}};
const bytes=async src=>src.startsWith('data:')?Buffer.from(src.split(',')[1],'base64'):readFile(src);
const python=join(process.env.APPDATA,'site.jinpengi.momo/poster/runtime/Scripts/python.exe');
const worker=resolve('tools/poster/worker.py'),models=join(process.env.APPDATA,'site.jinpengi.momo/poster/models');
const norm=s=>s.replace(/[\s¥￥/—–-]/g,'');
for(const sample of cases){
 if(process.argv.length>2&&!process.argv.slice(2).map(Number).includes(sample.id))continue;
 const name=String(sample.id).padStart(2,'0'),dir=join(out,name),source=join(base,name,'source.png');await mkdir(dir,{recursive:true});
 try{
  let job;try{job=await read(join(base,name,'momo-job.json'));}catch{
   const image=await loadImage(source),size={width:image.width,height:image.height};
   const all=api.textsFromOcr((await read(join(base,name,'ocr/result.json'))).texts,size,size);
   job={schemaVersion:1,id:`repair-${sample.id}`,boardId:'isolated-qa',sourceNodeId:'source',sourceSize:size,outputSize:size,inferenceSize:size,layers:[],issues:[],completedStages:{},texts:sample.copy.map((copy,i)=>{const t=all.find(t=>norm(t.rawText)===norm(copy));if(!t)throw Error(`原 OCR 未定位：${copy}`);return {...t,id:`copy-${i+1}`,confirmedText:copy,confirmed:true,fontPostScriptName:'MicrosoftYaHei',fontFamily:'Microsoft YaHei',fontConfirmed:true,mode:'editable'};})};
  }
  job={...job,sourceSrc:source,preserveSourceAlpha:true,originalTextCleared:false,stage:'repairing',layers:[],issues:[]};
  const calibrations=[];
  // 人工校准记录：原 OCR 漏掉“一”且把两行框在一起，按原图独立四边形重新框选。
  if(sample.id===12){for(const [index,polygon]of [[[104,103],[1115,103],[1115,262],[104,262]],[[122,305],[1335,228],[1335,453],[122,547]]].entries()){
   const t=job.texts[index],x=Math.min(...polygon.map(p=>p[0])),y=Math.min(...polygon.map(p=>p[1]));t.sourcePolygon=polygon;t.sourceBox=[x,y,Math.max(...polygon.map(p=>p[0]))-x,Math.max(...polygon.map(p=>p[1]))-y];calibrations.push({id:t.id,polygon,reason:'人工目视原图校准，非自动 OCR 成功'});
  }}
  const manualBoxes={3:[[2,[72,384,380,224]]],5:[[0,[92,350,565,254]]],7:[[0,[480,180,1080,224]]],13:[[0,[125,202,678,514]]],15:[[0,[245,205,1080,333]]],18:[[0,[65,112,1150,290]]],19:[[0,[52,345,955,248]]]};
  for(const [index,box]of manualBoxes[sample.id]??[]){const [x,y,w,h]=box;job.texts[index].sourceBox=box;job.texts[index].sourcePolygon=[[x,y],[x+w,y],[x+w,y+h],[x,y+h]];calibrations.push({id:job.texts[index].id,box,reason:'人工目视修正 OCR 外框过大，不计自动通过'});}
  if(sample.id===3){job.texts[2].confirmedText='新品价\n¥399';calibrations.push({id:job.texts[2].id,reason:'保留原图两行结构'});}
  if(sample.id===13)job.texts[0].confirmedText='周末\n读书会';
  if(sample.id===19)job.texts[2].confirmedText='每周五\n20:00';
  if(sample.id===14){const polygon=[[472,146],[1440,112],[1455,337],[472,386]];job.texts[0].sourcePolygon=polygon;job.texts[0].sourceBox=[472,112,983,274];calibrations.push({id:job.texts[0].id,polygon,reason:'人工四角校准标题，保留斜排'});}
  job.sourceHash=createHash('sha256').update(await readFile(source)).digest('hex');
  await writeFile(join(dir,'input.json'),JSON.stringify({job,calibrations},null,2));
  let step=0;
  const split=await api.splitOriginalText(job,renderer,async(src,mask)=>{
   const task=join(dir,`repair-${++step}`);await mkdir(task,{recursive:true});
   const sourceBytes=await bytes(src),maskBytes=await bytes(mask),key=createHash('sha256').update(sourceBytes).update(maskBytes).update(await readFile(worker)).digest('hex');
   try{if((await read(join(task,'receipt.json'))).key===key){await access(join(task,'result.png'));return join(task,'result.png');}}catch{}
   await writeFile(join(task,'source.png'),sourceBytes);await writeFile(join(task,'mask.png'),maskBytes);await writeFile(join(task,'request.json'),JSON.stringify({operation:'inpaint_lama'}));
   const started=Date.now();let log='';await new Promise((ok,fail)=>{const child=spawn(python,[worker,task],{windowsHide:true,env:{...process.env,MOMO_POSTER_MODELS:models,PYTHONIOENCODING:'utf-8'}});child.stdout.on('data',d=>log+=d);child.stderr.on('data',d=>log+=d);child.on('error',fail);child.on('exit',code=>code===0?ok():fail(Error(log.slice(-1500))));});
   await writeFile(join(task,'worker.log'),log);await writeFile(join(task,'receipt.json'),JSON.stringify({key,seconds:(Date.now()-started)/1000}));return join(task,'result.png');
  },new AbortController().signal,m=>console.log(name,m));
  for(const [i,layer]of split.entries()){const path=join(dir,`layer-${i}.png`);await writeFile(path,await bytes(layer.src));layer.src=path;}
  job.layers=split;
  // 保像素合成与原图比较，所有采用标识仍为 false。
  await writeFile(join(dir,'preserved.png'),await bytes((await api.renderPosterComposite(job,renderer)).toDataURL('image/png')));
  const fitIssues=[];
  for(let i=0;i<job.texts.length;i++)if(job.texts[i].mode==='editable')try{job.texts[i]=await api.fitPosterText(job.texts[i],job);}catch(e){fitIssues.push({id:job.texts[i].id,error:String(e)});job.texts[i].mode='raster-preserved';}
  // 仅低层导出候选测试：不把本行作为人工审阅通过或真实产品成功率。
  const candidate={...job,originalTextCleared:true};const layers=api.posterBaseLayers(candidate);
  candidate.layers=[...layers,...job.texts.filter(t=>t.mode==='editable').map((t,i)=>({id:`native-${t.id}`,textId:t.id,name:t.confirmedText,role:'text',src:'',box:[0,0,1,1],zIndex:layers.length+i,visible:true,origin:'text-render',sourceHash:job.sourceHash,inferred:false,adopted:false}))];
  await writeFile(join(dir,'background.png'),await bytes((await api.renderPosterComposite({...candidate,layers:candidate.layers.filter(l=>!l.textId)},renderer)).toDataURL('image/png')));
  const composite=await api.renderPosterComposite(candidate,renderer);await writeFile(join(dir,'candidate.png'),await bytes(composite.toDataURL('image/png')));
  const psd=await api.buildPosterPsd(candidate,'',300,renderer);await writeFile(join(dir,'input.psd'),psd);
  const doc=readPsd(psd,{skipLayerImageData:true,skipCompositeImageData:true,skipThumbnail:true});
  const count=layers=>layers.reduce((n,l)=>n+(l.text?1:0)+(l.children?count(l.children):0),0);
  await writeFile(join(dir,'poster.pdf'),await api.buildPosterPdf(candidate,300,renderer));
  await writeFile(join(dir,'export-layered-pdf.jsx'),await readFile('integrations/photoshop-poster/export-layered-pdf.jsx'));
  await writeFile(join(dir,'job.json'),JSON.stringify({...candidate,originalTextCleared:false},null,2));
  await writeFile(join(dir,'receipt.json'),JSON.stringify({id:sample.id,ok:true,sourceHash:job.sourceHash,layers:split.length,nativeTexts:count(doc.children),fitIssues,calibrations,visualAccepted:false,note:'源图复测与底层导出候选，不等于完整链路验收'},null,2));
  console.log(name,'CANDIDATE',count(doc.children),'native');
 }catch(e){await writeFile(join(dir,'receipt.json'),JSON.stringify({id:sample.id,ok:false,error:String(e)},null,2));console.log(name,'FAIL',String(e));}
}
