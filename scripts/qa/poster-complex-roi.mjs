// 每张复杂稿选择一个关键对象做真实本地 Qwen 补齐，候选不自动采用。
import {createRequire} from 'node:module';
import {readFile,writeFile,mkdir,access} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {spawn} from 'node:child_process';
const require=createRequire(import.meta.url),{build}=createRequire(require.resolve('vite/package.json'))('esbuild');
const {createCanvas,loadImage}=require(join(process.env.MOMO_QA_NODE_MODULES,'@napi-rs/canvas'));
const file=resolve('node_modules/.cache/poster-complete/complex-region.cjs');await build({entryPoints:['src/core/poster/qwenRegion.ts'],bundle:true,platform:'node',format:'cjs',outfile:file});
const {qwenForegroundRegion}=require(file),{qwenPosterTemplate}=require(resolve('node_modules/.cache/poster-complete/deliver-qwen21.cjs'));
const out=resolve('.codex/poster-complex-five-20260927');
const prompts={
 '41':'这是完整直立咖啡包装袋。右下方和左下方因前景杯子遮挡的缺口需要补成连贯封底与袋壁。保持原袋形、棕色材质与无字外观。不要咖啡杯，不要台面或投影。',
 '42':'这是系酒红蝴蝶结和连贯飘带的完整香水瓶。补齐右下方被玫瑰遮挡的玻璃瓶底，移除夹带的独立绿叶与玫瑰。保留蝴蝶结和飘带，玻璃保留真实透光和折射。瓶外真实透明，不要光环和投影。',
 '43':'保留完整蓝色精华滴管瓶的精确比例、内部管路和液体。修补切割缺口，真实透明玻璃和折射，瓶外透明，不包含台面投影或海报文字。',
 '44':'这是带白色纸边的山谷瀑布摄影卡片，照片内容和边框是同一个整体。补齐右边被其他照片遮挡的区域为连续自然山谷风景和笔直白边。卡片内不透明，卡片外透明。保持原倾斜角度、位置和可见照片内容，不添加灯塔或木屋。',
 '45':'这是完整白色陶瓷花瓶，修复轮廓切割缺口，保留原瓶口、腰部、底部的精确比例和材质。瓶外真实透明，不要摄影工作室背景，不要投影或文字。'
};
for(const c of JSON.parse(await readFile(join(out,'cases.json'),'utf8'))){
 const dir=join(out,c.id),job=JSON.parse(await readFile(join(dir,'job.json'),'utf8'));
 const subjects=job.layers.filter(l=>l.role==='subject');
 const layer=c.id==='45'?subjects.find(l=>/瓶|vase/.test(l.name+l.id)):c.id==='44'?subjects.find(l=>/山谷|瀑布|valley|waterfall/.test(l.name+l.id)):subjects[0];
 if(!layer)throw Error(c.id+' 未识别到测试目标，不能用其他物件冒充');
 const folder=join(dir,'complete-'+layer.id);await mkdir(folder,{recursive:true});
 try{await access(join(folder,'result.json'));continue;}catch{}
 console.log(c.id,layer.name,'局部补齐开始');
 try{
 const result=await qwenForegroundRegion(layer.src,layer,prompts[c.id],{createCanvas,loadImage},async r=>{
  const ref=join(folder,'reference.png');await writeFile(ref,Buffer.from(r.references[0].split(',')[1],'base64'));
  const request=join(folder,'request.json');await writeFile(request,JSON.stringify({...r,case:{...c,width:r.width,height:r.height},folder,references:[ref],label:'qwen-region',workflow:qwenPosterTemplate(r.width,r.height,r.prompt,1,true,c.seed+3000).workflow}));
  await new Promise((ok,fail)=>{const p=spawn(process.env.MOMO_QA_PYTHON,['scripts/qa/poster-complete-five.py','qwen','--request',request],{windowsHide:true,env:{...process.env,PYTHONIOENCODING:'utf-8'}});let error='';p.stdout.on('data',v=>process.stdout.write(v));p.stderr.on('data',v=>error+=v);p.on('error',fail);p.on('exit',code=>code?fail(Error(error)):ok());});return join(folder,'source.png');
 });
 await writeFile(join(folder,'completion.png'),Buffer.from(result.src.split(',')[1],'base64'));
 await writeFile(join(folder,'result.json'),JSON.stringify({model:'Qwen Image 2.1',diagnostic:result.diagnostic,rect:result.rect,autoAdopted:false,layerId:layer.id},null,2));
 console.log(c.id,'补齐候选完成');
 }catch(e){await writeFile(join(folder,'failure.json'),JSON.stringify({error:String(e),autoRetry:false}));console.log(c.id,'补齐失败，保留原分层',String(e));}
}
