// 本地 Qwen 作为测试传输层，准备和回收均经过生产 modelRepair；不调用云端。
import {createRequire} from 'node:module';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {resolve,join} from 'node:path';
const require=createRequire(import.meta.url),{createCanvas,loadImage}=require(join(process.env.MOMO_QA_NODE_MODULES,'@napi-rs/canvas'));
const {build}=createRequire(require.resolve('vite/package.json'))('esbuild');
const bundled=await build({entryPoints:['src/core/poster/modelRepair.ts'],bundle:true,platform:'node',format:'cjs',packages:'external',write:false});
await mkdir('node_modules/.cache/poster-qa',{recursive:true});const moduleFile=resolve('node_modules/.cache/poster-qa/product-repair.cjs');await writeFile(moduleFile,bundled.outputFiles[0].contents);const {modelRepair}=require(moduleFile);
const root=process.env.MOMO_POSTER_QA_DATA??'.codex/poster-five-products-20260926',cases=JSON.parse(await readFile(join(root,'cases.json'),'utf8'));
const phase=process.argv[2];if(!['prepare','check'].includes(phase))throw Error('必须指定 prepare 或 check');
const ids=process.argv.slice(3),renderer={createCanvas,loadImage,hasFont:()=>false},rows=[];
for(const c of cases){
 if(ids.length&&!ids.includes(c.id))continue;
 const folder=join(root,c.id),plan=JSON.parse(await readFile(join(folder,'plan.json'),'utf8'));
 for(const [i,l]of plan.entries()){
  if(l.role==='text')continue;
  const dir=join(folder,'complete-'+l.id);await mkdir(dir,{recursive:true});
  const src=resolve(folder,`ming-${i}.png`),im=await loadImage(src),mask=createCanvas(im.width,im.height),mc=mask.getContext('2d');mc.fillStyle='#fff';mc.fillRect(0,0,im.width,im.height);
  const config={method:'model',operation:'replace',resolution:'original',quality:'auto',prompt:l.completion};
  const generate=async(_card,req)=>{
   const {refImages,signal,onProgress,onRequestSpec,...request}=req;
   if(phase==='prepare'){
    if(refImages.length!==1)throw Error('整层替换预期只有当前独立层一个参考');
    await writeFile(join(dir,'reference-0.png'),Buffer.from(refImages[0].split(',')[1],'base64'));
    await writeFile(join(dir,'production-request.json'),JSON.stringify({...request,referenceFiles:['reference-0.png'],testTransport:'本地 Qwen Image 2.1 ComfyUI，固定1536×2048；不是在线OpenAI请求'},null,2));
    throw Error('QA_REQUEST_PREPARED');
   }
   const recorded=JSON.parse(await readFile(join(dir,'production-request.json'),'utf8'));
   if(recorded.prompt!==req.prompt)throw Error('当前生产提示词与实际任务请求不符');
   const api=JSON.parse(await readFile(join(dir,'qwen-complete-api.json'),'utf8'));
   if(api['9'].inputs.custom_width!==c.width||api['9'].inputs.custom_height!==c.height)throw Error('工作流尺寸与记录不符');
   onRequestSpec?.({requestedSize:`${c.width}x${c.height}`});return [resolve(dir,'source.png')];
  };
  try{
   const result=await modelRepair(src,mask.toDataURL(),{protocol:'openai',model:'qwen-image-2.1'},config,new AbortController().signal,()=>{},renderer,generate,undefined,{name:l.name,role:l.role});
   await writeFile(join(dir,'checked.png'),Buffer.from(result.src.split(',')[1],'base64'));
   const row={case:c.id,id:l.id,passedStructuralCheck:true,diagnostic:result.diagnostic,note:'仅生产尺寸/透明度检查，不代表语义和视觉通过'};
   await writeFile(join(dir,'production-check.json'),JSON.stringify(row,null,2));rows.push(row);
  }catch(e){
   if(phase==='prepare'&&e.message==='QA_REQUEST_PREPARED')continue;
   if(phase==='prepare')throw e;
   const row={case:c.id,id:l.id,passedStructuralCheck:false,error:e.message};await writeFile(join(dir,'production-check.json'),JSON.stringify(row,null,2));rows.push(row);
  }
 }
 console.log(c.id,phase==='prepare'?'生产补齐请求已准备':'生产候选检查已记录');
}
if(phase==='check')await writeFile(join(root,'production-checks.json'),JSON.stringify(rows,null,2));
