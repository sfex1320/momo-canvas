// 真实批次调用正式分割/导出核心；仅文件与模型传输使用隔离适配器。
import {createRequire} from 'node:module';
import {readFile,writeFile,mkdir,access} from 'node:fs/promises';
import {join,resolve,dirname} from 'node:path';
import {spawn} from 'node:child_process';
const require=createRequire(import.meta.url),{build}=createRequire(require.resolve('vite/package.json'))('esbuild');
const {createCanvas,loadImage}=require(join(process.env.MOMO_QA_NODE_MODULES,'@napi-rs/canvas'));
const {initializeCanvas,readPsd}=require('ag-psd');initializeCanvas(createCanvas,undefined,(w,h)=>createCanvas(w,h).getContext('2d').createImageData(w,h));
const root=process.cwd(),out=resolve(process.env.MOMO_POSTER_QA_DATA||'.codex/poster-complete-five-20260926');await mkdir(out,{recursive:true});await mkdir('node_modules/.cache/poster-complete',{recursive:true});
async function bundle(name){const file=resolve(`node_modules/.cache/poster-complete/${name}.cjs`);await build({entryPoints:[`src/core/poster/${name}.ts`],bundle:true,platform:'node',format:'cjs',outfile:file,packages:'external'});return require(file);}
const {splitPosterMasks}=await bundle('maskSplit'),{buildPosterPsd,renderPosterComposite}=await bundle('export'),{buildPosterPdf}=await bundle('pdf'),{textsFromOcr}=await bundle('ocr'),{validatePosterPlan,posterPlanEngineRules}=await bundle('skillContract'),{posterOwnershipRules,posterMaskGuideRules}=await bundle('semantics');
await writeFile(join(out,'instructions.txt'),(await readFile('skills/poster-reconstruction/SKILL.md','utf8'))+'\n'+posterOwnershipRules+'\n'+posterMaskGuideRules+'\n'+posterPlanEngineRules('sam2'));
if(process.argv.includes('--prepare'))process.exit(0);
const python=process.env.MOMO_QA_PYTHON;
async function processRun(args,input){return new Promise((ok,fail)=>{const p=spawn(python,args,{windowsHide:true,env:{...process.env,PYTHONIOENCODING:'utf-8'}});let stdout='',stderr='';p.stdout.on('data',s=>{stdout+=s;});p.stderr.on('data',s=>{stderr+=s;});p.on('error',fail);p.on('exit',code=>code?fail(Error(stderr.slice(-1500)||stdout.slice(-1500))):ok(stdout));p.stdin.end(input??'');});}
const engine=await readFile('src-tauri/src/poster_masks.py','utf8');
const renderer={createCanvas,loadImage,hasFont:name=>name==='MicrosoftYaHei'};
const exists=async p=>{try{await access(p);return true;}catch{return false;}};
const cases=JSON.parse(await readFile(join(out,'cases.json'),'utf8'));
for(const c of cases){
 if(process.env.MOMO_POSTER_QA_IDS&&!process.env.MOMO_POSTER_QA_IDS.split(',').includes(c.id))continue;
 const folder=join(out,c.id);if(await exists(join(folder,'result.json'))){console.log(c.id,'已有结果，保留');continue;}
 const source=join(folder,'source.png'),ocr=JSON.parse(await readFile(join(folder,'ocr-confirmed.json'),'utf8'));
 const size={width:c.width,height:c.height};const texts=textsFromOcr(ocr.texts,size,size).map(t=>({...t,confirmed:true,mode:'raster-preserved'}));
 const candidates=[];
 for(const model of ['MiniMax-M3','k3'])if(await exists(join(folder,model,'plan.json'))){const raw=JSON.parse(await readFile(join(folder,model,'plan.json'),'utf8'));const check=validatePosterPlan(raw,texts.map(t=>t.confirmedText),'sam2');candidates.push({model,...check});}
 await writeFile(join(folder,'plan-validation.json'),JSON.stringify(candidates,null,2));
 const selection=await exists(join(folder,'selection.json'))?JSON.parse(await readFile(join(folder,'selection.json'),'utf8')):null;
 const chosen=candidates.find(v=>v.ok&&(!selection||v.model===selection.model));if(!chosen)throw Error(c.id+' 没有通过语义校验的规划');
 const job={schemaVersion:1,id:'test-'+c.id,boardId:'qa',sourceNodeId:'qa',sourceHash:c.id,sourceSrc:source,sourceSize:size,outputSize:size,inferenceSize:size,sourceToInference:[1,0,0,1,0,0],inferenceToOutput:[1,0,0,1,0,0],stage:'repairing',inputRevision:0,revision:0,completedStages:{},issues:[],plan:chosen.layers,texts,layers:[],splitEngine:'sam2',seed:c.seed};
 const signal=new AbortController().signal;let slot=0;
 const save=async(src,name)=>{const file=join(folder,`layer-${slot++}.png`);if(src.startsWith('data:'))await writeFile(file,Buffer.from(src.split(',')[1],'base64'));else if(src!==file)await writeFile(file,await readFile(src));return file;};
 const local=async request=>{
  console.log(c.id,request.op,'开始');const body=engine+'\nimport json\np=json.load(sys.stdin)\nr=segment_poster(p) if p["op"]=="poster_segment" else extract_effects(p)\nprint(json.dumps(r))';
  const value=JSON.parse(await processRun(['-c',body],JSON.stringify(request)));console.log(c.id,request.op,'完成');return value;
 };
 const result=await splitPosterMasks(job,renderer,signal,m=>console.log(c.id,m),local,async(seed,prompt)=>{
  const dest=join(folder,'background');await mkdir(dest,{recursive:true});const req={case:c,folder:dest,prompt,references:[seed],transparent:false,label:'qwen-background'};const path=join(dest,'request.json');await writeFile(path,JSON.stringify(req));
  await processRun(['scripts/qa/poster-complete-five.py','qwen','--request',path]);return join(dest,'source.png');
 },save);
 job.layers=result.layers;job.modelRevision=result.modelRevision;job.splitWarnings=result.warnings;await writeFile(join(folder,'job.json'),JSON.stringify(job,null,2));
 // 候选导出保留全部未确认状态；测试导出不设置软件的商业视觉通过标记。
 const preview=await renderPosterComposite(job,renderer);await writeFile(join(folder,'composite.png'),preview.toBuffer('image/png'));
 const psd=await buildPosterPsd(job,'',300,renderer);await writeFile(join(folder,'candidate.psd'),psd);const reopened=readPsd(psd,{skipCompositeImageData:true,skipLayerImageData:true});
 await writeFile(join(folder,'candidate.pdf'),await buildPosterPdf(job,300,renderer));
 const product=job.layers.find(l=>l.role==='subject');const moved={...job,layers:job.layers.map(l=>product&&(l.id===product.id||l.productId===product.id)?{...l,box:[-.08,0,1,1]}:l)};
 await writeFile(join(folder,'moved.png'),(await renderPosterComposite(moved,renderer)).toBuffer('image/png'));
 const resultMeta={id:c.id,chosenVision:chosen.model,models:candidates.map(v=>({model:v.model,valid:v.ok,errors:v.errors})),layerCount:job.layers.length,psdLayerCount:reopened.children.length,warnings:result.warnings,visualPass:null,sourceSize:size};
 await writeFile(join(folder,'result.json'),JSON.stringify(resultMeta,null,2));console.log(c.id,'分层与文件回读完成',job.layers.length);
}
