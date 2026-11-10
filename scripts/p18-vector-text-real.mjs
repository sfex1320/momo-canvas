#!/usr/bin/env node
/** 沙箱外真实 PP-OCR→自动选字体/颜色→LaMa→结构化→SVG 真文字。无付费模型，无 Rust 改动。 */
import fs from 'node:fs/promises';
import path from 'node:path';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {createHash} from 'node:crypto';
import {startTextHarness,root} from './qa/p18-vector-text-harness.mjs';
const argv=process.argv.slice(2);
if(argv.includes('--help')){console.log('MOMO_POSTER_PYTHON=... MOMO_POSTER_MODELS=... node scripts/p18-vector-text-real.mjs [--image 路径] [--out 工作区目录]；MOMO_QA_PORT 默认1722。');process.exit(0);}
const options={image:path.resolve(process.env.MOMO_QA_IMAGE??'work/build-cache/parts-fixtures/autumn-poster-crop.png'),out:path.resolve(process.env.MOMO_QA_OUT??'work/build-cache/p18-w10/real')};
for(let i=0;i<argv.length;i++){if(!['--image','--out'].includes(argv[i])||!argv[i+1])throw Error('未知参数 '+argv[i]);options[argv[i].slice(2)]=path.resolve(argv[++i]);}
const within=p=>{const r=path.relative(root,p);return !r.startsWith('..')&&!path.isAbsolute(r);};
if(!/^[gG]:/.test(root)||!within(options.image)||!within(options.out))throw Error('图片、输出及缓存必须在当前 G 盘工作区');
const cache=path.resolve(process.env.MOMO_QA_CACHE??'work/build-cache/p18-w10/real-cache');if(!within(cache))throw Error('缓存必须在当前工作区');
for(const k of ['TEMP','TMP','TMPDIR'])process.env[k]=cache;
await fs.mkdir(cache,{recursive:true});await fs.mkdir(options.out,{recursive:true});
const python=process.env.MOMO_POSTER_PYTHON??process.env.MOMO_QA_PYTHON,models=path.resolve(process.env.MOMO_POSTER_MODELS??path.join(cache,'models')),worker=path.resolve('tools/poster/worker.py');
const env={...process.env,PYTHONUTF8:'1',PYTHONDONTWRITEBYTECODE:'1',MOMO_POSTER_MODELS:models,HF_HUB_OFFLINE:'1',TRANSFORMERS_OFFLINE:'1',PADDLE_PDX_DISABLE_MODEL_SOURCE_CHECK:'True'};
for(const k of ['XDG_CACHE_HOME','HF_HOME','TORCH_HOME','PADDLE_HOME','PADDLEOCR_HOME','PADDLEX_HOME','PADDLE_PDX_CACHE_HOME','MPLCONFIGDIR','UV_CACHE_DIR'])env[k]=path.join(cache,'engine-cache',k);
const report={schemaVersion:1,startedAt:new Date().toISOString(),acceptancePassed:false,options,python,models,paidRequests:0,workerCalls:[],guard:'图形守门仅比较去字底板；文字层不参与几何像素比较，字体墨迹质量需复核',errors:[]};
let h,number=0,fontsCache;
const save=()=>fs.writeFile(path.join(options.out,'report.json'),JSON.stringify(report,null,2));
try{
 if(!python)throw Error('请设置 MOMO_POSTER_PYTHON（兼容 MOMO_QA_PYTHON），不自动更换解释器或安装环境');
 await fs.access(python);await fs.access(worker);await fs.access(options.image);await save();
 h=await startTextHarness({cache,evidence:options.out,port:Number(process.env.MOMO_QA_PORT??1722),handle:async({cmd,args})=>{
  if(cmd==='qa_exists'){const marker='/poster/models/',at=args.path.replaceAll('\\','/').indexOf(marker);if(at<0)return false;const target=path.resolve(models,args.path.slice(at+marker.length));if(path.relative(models,target).startsWith('..'))throw Error('模型路径越界');try{await fs.access(target);return true;}catch{return false;}}
  if(cmd==='poster_cancel')throw Error('真实脚本不支持中途取消 worker；请等待进程超时结果，不自动重试');
  if(cmd!=='poster_local'||!['fonts','ocr','inpaint_lama'].includes(args.operation))throw Error('禁止的宿主调用 '+cmd+' '+args.operation);
  if(args.operation==='fonts'&&fontsCache)return fontsCache;
  const dir=path.join(options.out,'worker',String(++number).padStart(3,'0')+'-'+args.operation);await fs.mkdir(dir,{recursive:true});
  const call={operation:args.operation,dir:path.relative(root,dir),startedAt:new Date().toISOString()};report.workerCalls.push(call);await save();
  await fs.writeFile(path.join(dir,'request.json'),JSON.stringify({operation:args.operation,options:args.options}));
  if(args.source?.length)await fs.writeFile(path.join(dir,'source.png'),Buffer.from(args.source));
  if(args.mask?.length)await fs.writeFile(path.join(dir,'mask.png'),Buffer.from(args.mask));
  try{const result=await promisify(execFile)(python,['-B',worker,dir],{cwd:cache,env,windowsHide:true,timeout:600000,maxBuffer:16*1024*1024});call.exitCode=0;await fs.writeFile(path.join(dir,'worker.log'),result.stdout+result.stderr);
   const value=JSON.parse(await fs.readFile(path.join(dir,'result.json'),'utf8'));if(value.image)value.src='data:image/png;base64,'+(await fs.readFile(path.join(dir,'result.png'))).toString('base64');
   if(value.texts)call.rows=value.texts;if(value.method)call.method=value.method;if(value.fonts){call.fontCount=value.fonts.length;fontsCache=value;}await save();return value;
  }catch(e){call.exitCode=typeof e.code==='number'?e.code:null;call.error=String(e.message);await fs.writeFile(path.join(dir,'worker.log'),(e.stdout??'')+(e.stderr??''));await save();throw e;}
 }});
 const bytes=await fs.readFile(options.image);report.sourceSha256=createHash('sha256').update(bytes).digest('hex');
 report.source=await h.evaluate('window.p18Api.setFixture('+JSON.stringify({name:'real-autumn',base64:bytes.toString('base64')})+')');await h.waitFor('!!window.p18Source');
 report.environment=await h.evaluate('window.p18Api.structuredTextAvailability()');if(!report.environment.ready)throw Error(report.environment.message);
 const draft=await h.evaluate('window.p18Api.recognizeStructuredText(window.p18Source,new AbortController().signal)');await fs.writeFile(path.join(options.out,'text-draft.json'),JSON.stringify(draft,null,2));report.recognized=draft.rows.length;
 await h.evaluate('window.p18Api.setTextDraft('+JSON.stringify(draft)+')');await h.waitFor('!!window.p18Config.textDraft');
 const result=await h.evaluate('window.p18Api.run("font")');await fs.writeFile(path.join(options.out,'autumn-native-text.svg'),result.svg);await fs.writeFile(path.join(options.out,'autumn-native-text.png'),Buffer.from(result.png,'base64'));
 report.replaced=result.structured.textLayer?.rows.length??0;report.method=result.structured.textLayer?.removalMethod;report.note=result.structured.textLayer?.note;report.metrics=result.metrics;report.timings=result.structured.timings;report.fonts=draft.rows.map(t=>({text:t.confirmedText,family:t.fontFamily,postScriptName:t.fontPostScriptName,weight:t.fontWeight,size:t.fontSizePx,color:t.color,rotation:t.rotationDeg}));
 if(!report.replaced)throw Error('没有可替换文字，不能标记真实替字通过');if(report.method!=='lama')throw Error('本次未完成真实 LaMa，已保存实际回退产物');
 report.acceptancePassed=true;console.log('PASS 真实 OCR / LaMa / 结构化 / 真字体',report.replaced,'行');
}catch(e){report.errors.push(String(e.stack??e));console.error(e);process.exitCode=1;}
finally{if(h){report.browserErrors=h.errors;await h.close();}report.finishedAt=new Date().toISOString();await save();}
