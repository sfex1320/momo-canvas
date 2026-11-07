#!/usr/bin/env node
/** P13-W12：多样本发现问题，不设产品质量门禁；仅隔离流程错误退出 1。 */
import {createRequire} from 'node:module';
import {mkdir,readFile,writeFile,access} from 'node:fs/promises';
import {resolve,join,relative,isAbsolute,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import http from 'node:http';
import {cliOptions,localRunner} from './p13-local-runner.mjs';
import {nativePdfManifest} from './p13-pdf-native.mjs';

const ROOT=resolve(fileURLToPath(new URL('..',import.meta.url))),CACHE=join(ROOT,'work/build-cache/p13-multi'),EVIDENCE=join(ROOT,'docs/qa/p13/p13-multi');
const FIXTURES='work/build-cache/parts-fixtures/',require=createRequire(import.meta.url),exec=promisify(execFile);
const options=cliOptions(),argv=process.argv.slice(2),arg=key=>{const i=argv.indexOf(key);if(i<0)return;const value=argv[i+1];if(!value||value.startsWith('--'))throw Error(key+' 缺少参数');return value;};
const MODE=options.dryRun?'dry-run':'real',OUT=resolve(options.out??join(CACHE,'out'),MODE),PORT=Number(process.env.MOMO_QA_PORT??1474);
const within=(base,path)=>{const r=relative(base,resolve(path));return r===''||r!=='..'&&!r.startsWith('..'+(process.platform==='win32'?'\\':'/'))&&!isAbsolute(r);};
const hash=b=>createHash('sha256').update(b).digest('hex'),normal=s=>(s??'').normalize('NFKC').replace(/\s/gu,'').toLowerCase();
// 锚点只取人工可读文字；乱码和未校对正文不计为“预期全文”。裁片对照也走完全相同的管线。
export const samples=[
 {id:'autumn',path:FIXTURES+'autumn-poster-crop.png',categories:['中文','书写字体','复杂背景'],expected:['秋日','限定美好']},
 {id:'gongfu',path:FIXTURES+'real-sheet-gongfu-sunburst.png',categories:['竖排中文','英文','渐变花纹','多部件'],expected:['因你闪耀','共赴新程','2027','Happy Year Of The Sheep']},
 {id:'exhibition',path:FIXTURES+'real-20261106/assets/blob-68007130e305.png',categories:['竖排中文','英文','书法','渐变','多部件'],expected:['共创辉煌','一起耀未来','启航新征程','2027']},
 {id:'complex-41',path:FIXTURES+'poster-rebuild-complex/41.png',categories:['小字密集','价格','多层级'],expected:['把日子','慢慢冲开','第二件半价','69']},
 {id:'complex-42',path:FIXTURES+'poster-rebuild-complex/42.png',categories:['拉丁单位','摄影背景','多元素'],expected:['香遇秋光','限定香氛礼盒','50mL']},
 {id:'complex-43',path:FIXTURES+'poster-rebuild-complex/43.png',categories:['小字密集','三产品','浅色文字'],expected:['早晚养护三重奏','精华','面霜','乳液']},
 {id:'complex-44',path:FIXTURES+'poster-rebuild-complex/44.png',categories:['照片拼贴','复杂背景','小字密集'],expected:['把周末交给山海','山谷漫步','灯塔日落','森林小住']},
 {id:'complex-45',path:FIXTURES+'poster-rebuild-complex/45.png',categories:['图文混排','小字密集','艺术标题'],expected:['器物之间','当代陶艺特展','2026.10.18','11.08']},
 {id:'text-control',path:FIXTURES+'real-20261106/assets/blob-68007130e305.png',crop:[.53,.70,.33,.27],categories:['纯文字','数字'],expected:['2027'],exhaustive:true},
 {id:'no-text-control',path:FIXTURES+'poster-rebuild-complex/44.png',crop:[.06,.30,.22,.30],categories:['无文字','照片'],expected:[],exhaustive:true},
];
const selected=arg('--sample')?.split(','),cases=samples.filter(s=>!selected||selected.includes(s.id));
if(argv.includes('--help')){console.log('node scripts/p13-multisample.mjs [--dry-run] [--python 路径 --models 目录] [--gpu-python 路径] [--single] [--sample autumn,complex-42] [--out 本任务缓存内目录]');process.exit(0);}
if(selected?.some(id=>!samples.some(s=>s.id===id))||!cases.length)throw Error('--sample 包含未知或空样本');
if(resolve(process.cwd())!==ROOT||!/^g:/i.test(ROOT)||!within(CACHE,OUT))throw Error('请在本 G 盘工作区运行，--out 必须位于 work/build-cache/p13-multi');
for(const key of ['--python','--models','--gpu-python','--out','--sample'])if(argv.includes(key))arg(key);
// 只用显式传入的解释器和模型，只读；Python 不写字节码，引擎缓存全部重定向到本任务缓存（下一段）。
for(const key of ['TEMP','TMP','TMPDIR'])process.env[key]=CACHE;
// 覆盖各引擎默认缓存；不修改机器或用户级环境设置。
for(const key of ['XDG_CACHE_HOME','HF_HOME','TORCH_HOME','PADDLE_HOME','PADDLEOCR_HOME','PADDLEX_HOME','PADDLE_PDX_CACHE_HOME','MPLCONFIGDIR','UV_CACHE_DIR','CUDA_CACHE_PATH','NUMBA_CACHE_DIR','TRITON_CACHE_DIR'])process.env[key]=join(CACHE,'engine-cache',key);
Object.assign(process.env,{HF_HUB_OFFLINE:'1',TRANSFORMERS_OFFLINE:'1',PADDLE_PDX_DISABLE_MODEL_SOURCE_CHECK:'True',PYTHONDONTWRITEBYTECODE:'1'});
await mkdir(OUT,{recursive:true});await mkdir(EVIDENCE,{recursive:true});
const constants={lowConfidence:.6,colorSuspiciousMaxChannel:24,coreStableDelta:18,coreBackgroundDelta:36,darkLuminance:128,alphaMinimum:128,outsideChannelTolerance:0};
const report={schemaVersion:1,mode:MODE,simulated:options.dryRun,qualityGate:false,realQualityVerified:false,startedAt:new Date().toISOString(),port:PORT,constants,samples:[],flowErrors:[],blockedRequests:[],sourceHashes:{},environment:{node:process.version,cache:CACHE,python:options.python??null,models:options.models??null,paidRequests:false}};
const reportPath=join(OUT,'summary.json'),save=()=>writeFile(reportPath,JSON.stringify(report,null,2));
const sourceFiles=['src/core/quickElements.ts','src/core/quickElementRules.ts','src/core/partsText.ts','src/core/partsTextColor.ts','src/core/partsTextSheet.ts','src/core/partsFontMatch.ts','src/core/partsPixelWorker.ts','src/core/partsAssembly.ts','src/core/layering.ts','src-tauri/src/export.rs','tools/poster/worker.py','scripts/p13-local-runner.mjs','scripts/p13-multisample.mjs'];

function levenshtein(a,b){const row=Array.from({length:b.length+1},(_,i)=>i);for(let i=1;i<=a.length;i++){let prev=row[0];row[0]=i;for(let j=1;j<=b.length;j++){const old=row[j];row[j]=Math.min(row[j]+1,row[j-1]+1,prev+(a[i-1]===b[j-1]?0:1));prev=old;}}return row[b.length];}
function expectedDiff(rows,sample){
 const texts=rows.map(r=>normal(r.text)),joined=texts.join(''),anchors=sample.expected.map(text=>{const expected=normal(text),found=joined.includes(expected);const distances=texts.map(value=>({observed:value,edits:levenshtein(expected,value)})).sort((a,b)=>a.edits-b.edits);return {expected:text,found,nearest:distances[0]??null};});
 return {annotation:sample.exhaustive?'full':'anchors-only',anchors,missing:anchors.filter(a=>!a.found).map(a=>a.expected),unexpected:sample.exhaustive?rows.filter(r=>!sample.expected.some(t=>normal(t).includes(normal(r.text))||normal(r.text).includes(normal(t)))):null};
}
const b64=bytes=>Buffer.from(bytes).toString('base64');
async function png(path,src){if(!src?.startsWith('data:image/png;base64,'))throw Error('图片产物不是 PNG');await writeFile(path,Buffer.from(src.slice(src.indexOf(',')+1),'base64'));}

// 产品 Rust 文件原样复制到本任务缓存。真实运行才离线编译一次，不启动/重启 Tauri。
function nativePdf(){
 const dir=join(CACHE,'native-pdf'),target=join(CACHE,'native-target');let ready;
 async function prepare(){
  await mkdir(join(dir,'src'),{recursive:true});await writeFile(join(dir,'src/export.rs'),await readFile(join(ROOT,'src-tauri/src/export.rs')));
  await writeFile(join(dir,'src/main.rs'),'mod export; fn main(){let a:Vec<String>=std::env::args().collect();match export::parts_vector_pdf_from_path(&a[1],&a[2],a[3].parse().unwrap(),a[4].parse().unwrap(),a[5].parse().unwrap(),a[6].parse().unwrap()){Ok(r)=>println!("{}",serde_json::to_string(&r).unwrap()),Err(e)=>{eprintln!("{e}");std::process::exit(1)}}}\n');
  await writeFile(join(dir,'Cargo.toml'),await nativePdfManifest('p13-multisample-pdf'));
  await writeFile(join(dir,'Cargo.lock'),await readFile(join(ROOT,'src-tauri/Cargo.lock')));
  const args=['build','--offline','--manifest-path',join(dir,'Cargo.toml'),'--target-dir',target],start=Date.now();
  try{const r=await exec('cargo',args,{cwd:dir,env:{...process.env,CARGO_TARGET_DIR:target},windowsHide:true,timeout:600000,maxBuffer:16*1024*1024});await writeFile(join(dir,'build.log'),r.stdout+r.stderr);report.nativeBuild={command:['cargo',...args],exitCode:0,ms:Date.now()-start};}
  catch(e){await writeFile(join(dir,'build.log'),(e.stdout??'')+(e.stderr??''));throw Error('原生 PDF 离线构建失败，见 '+join(dir,'build.log')+'：'+e.message);}
  return join(target,'debug/p13-multisample-pdf.exe');
 }
 return async args=>{
  const executable=await(ready??=prepare());
  try{const r=await exec(executable,[args.svgPath,args.outPath,String(args.wMm),String(args.hMm),String(!!args.allowEmbeddedImages),String(!!args.allowLiveText)],{cwd:dir,windowsHide:true,env:process.env,timeout:180000,maxBuffer:8*1024*1024});return JSON.parse(r.stdout);}
  catch(e){throw Error((e.stderr??'').trim()||e.message);}
 };
}

const source=String.raw`
import * as engine from './src/core/quickElements';import * as text from './src/core/partsText';import * as rules from './src/core/quickElementRules';import * as assembly from './src/core/partsAssembly';
import {runPartsPixelTask} from './src/core/partsPixelClient';import {imageCanvas} from './src/core/imagePixels';import {composePositionedLayers} from './src/core/layering';import {readPsd} from 'ag-psd';
import {useBoard} from './src/core/stores/boardStore';import {useSettings} from './src/core/stores/settingsStore';import {useAssets} from './src/core/stores/assetStore';import {useUsage} from './src/core/stores/usageStore';
import {DEFAULT_SETTINGS} from './src/core/types';import {recognizePoster} from './src/core/services/posterLocal';import {matchPosterFonts} from './src/core/poster/textLayout';
const q=window.qa={engine,text,rules,assembly,fonts:[],files:{},modelCalls:[],locals:[],stage:'启动'};
q.base64=bytes=>{let s='';for(let n=0;n<bytes.length;n+=32768)s+=String.fromCharCode(...bytes.subarray(n,n+32768));return btoa(s);};
q.canvas=imageCanvas;q.job=()=>useBoard.getState().nodes.find(n=>n.id==='source').data.quickElementJob;
q.put=j=>{useBoard.getState().updateData('source',{quickElementJob:j},{result:true});return j;};
q.scan=async src=>recognizePoster(src,new AbortController().signal,{longEdge:2048,tiles:'auto'});
q.setup=async({src,sample,dir,dryRun,fonts})=>{
 q.dir=dir;q.dryRun=dryRun;q.fonts=fonts;q.files={};q.modelCalls=[];q.locals=[];q.stage='初始化';
 const original=await imageCanvas(src),inputSize={width:original.width,height:original.height};
 if(sample.crop){const b=rules.quickElementPixelBox(sample.crop,inputSize),c=document.createElement('canvas');c.width=b.w;c.height=b.h;c.getContext('2d').drawImage(original,b.x,b.y,b.w,b.h,0,0,b.w,b.h);src=c.toDataURL();}
 q.fixtureSrc=src;
 if(dryRun){
  const c=document.createElement('canvas');c.width=480;c.height=320;const x=c.getContext('2d');x.fillStyle='#ffffff';x.fillRect(0,0,480,320);
  // 统一合成件验证流程，不伪装为此样本的真实 OCR；没有按样本修正产品输出。
  if(!sample.categories.includes('纯文字')){x.fillStyle='#b37f31';x.fillRect(310,160,100,90);}
  if(sample.categories.includes('无文字')){x.fillStyle='#b37f31';x.fillRect(35,45,180,55);}
  else{for(const [copy,color,y] of [['秋日','#123456',90],['P13 DEMO','#205090',145]]){x.font='36px '+(copy==='秋日'?'SimSun':'Arial');x.fillStyle=color;x.fillText(copy,35,y);}}
  src=c.toDataURL();
 }
 q.src=src;const c=await imageCanvas(src),size={width:c.width,height:c.height};q.size=size;
 const j={version:1,id:'p13-multi-'+sample.id+'-'+Date.now(),boardId:'board',sourceNodeId:'source',sourceSrc:src,sourceSize:size,revision:0,requirements:'保留背景与构图',config:{resolution:'original',quality:'auto',view:'original',modelId:'qa::gpt-image-2.5'},assembly:{outputScale:1,background:'sampled',fingerprint:''},items:[]};
 const nodes=[{id:'source',type:'image',position:{x:0,y:0},data:{src,name:sample.id,quickElementJob:j}}];
 useBoard.setState({activeId:'board',loaded:false,nodes,edges:[],boards:{board:{meta:{id:'board',name:sample.id,createdAt:1,updatedAt:1},nodes,edges:[]}},archived:{}});
 useSettings.setState({settings:{...DEFAULT_SETTINGS,models:{providers:[{id:'qa',name:'本地绘画桩',baseUrl:'http://127.0.0.1:9/v1',apiKey:'qa-only',models:{image:{protocol:'openai',models:['gpt-image-2.5']}}}],defaults:{image:'qa::gpt-image-2.5'}}}});
 useAssets.setState({items:[],loaded:false,collect:async input=>({path:input.src})});useUsage.setState({record:()=>{},todayCost:()=>0});
 return {fixtureSize:inputSize,workingSize:size,simulated:dryRun};
};
q.dryOcr=async src=>{
 const c=await imageCanvas(src),p=c.getContext('2d').getImageData(0,0,c.width,c.height).data,rows=[];
 for(const [copy,color] of [['秋日',[18,52,86]],['P13 DEMO',[32,80,144]]]){let l=c.width,t=c.height,r=-1,b=-1,count=0;
  for(let y=0;y<c.height;y++)for(let x=0;x<c.width;x++){const k=(y*c.width+x)*4;if(p[k+3]>128&&color.every((v,n)=>Math.abs(v-p[k+n])<=2)){count++;l=Math.min(l,x);r=Math.max(r,x);t=Math.min(t,y);b=Math.max(b,y);}}
  if(count>=12)rows.push({text:copy,confidence:.99,polygon:[[l,t],[r+1,t],[r+1,b+1],[l,b+1]]});
 }return rows;
};
q.dryRepair=async(src,mask)=>{
 const c=await imageCanvas(src),m=await imageCanvas(mask),x=c.getContext('2d'),p=x.getImageData(0,0,c.width,c.height),md=m.getContext('2d').getImageData(0,0,m.width,m.height).data;
 if(c.width!==m.width||c.height!==m.height)throw Error('模拟蒙版尺寸不一致');
 for(let k=0;k<p.data.length;k+=4)if(md[k])p.data[k]=p.data[k+1]=p.data[k+2]=255;
 x.putImageData(p,0,0);return c.toDataURL();
};
q.detect=async()=>{
 const d=await runPartsPixelTask({type:'detect',sheet:{src:q.src}});let fallback;
 if(d.uniform&&d.parts.length)await engine.detectQuickElementsLocal(q.job(),()=>{});
 else{fallback=d.reason||'本地未检测到部件';engine.editQuickElements(q.job(),{items:[{id:'whole-sheet',name:'整图手动框（本地检测未适用）',role:'decoration',description:'保留整图',box:[0,0,1,1],selected:true,status:'idle'}]});}
 engine.editQuickElements(q.job(),{items:q.job().items.map(i=>({...i,mask:{mode:'none'}}))});
 return {uniform:d.uniform,reason:d.reason,diagnostics:d.diagnostics,background:d.background,localCount:d.parts.length,fallback:!!fallback,fallbackReason:fallback,items:q.job().items.map(i=>({id:i.id,name:i.name,box:i.box,fgBox:i.fgBox}))};
};
const rect=row=>{const p=row.polygon;return [Math.min(...p.map(v=>v[0])),Math.min(...p.map(v=>v[1])),Math.max(...p.map(v=>v[0])),Math.max(...p.map(v=>v[1]))];};
const overlaps=(i,row)=>{const b=rules.quickElementPixelBox(i.box,q.size),r=rect(row);return r[0]<b.x+b.w&&r[2]>b.x&&r[1]<b.y+b.h&&r[3]>b.y;};
q.textCoverage=rows=>({ids:q.job().items.filter(i=>rows.some(row=>overlaps(i,row))).map(i=>i.id),uncovered:rows.filter(row=>!q.job().items.some(i=>overlaps(i,row)))});
q.enable=async id=>{await text.setPartTextMode(q.job(),[id],'editable');return q.job().items.find(i=>i.id===id).textConversion?.ocrError;};
const median=a=>{a.sort((a,b)=>a-b);return a.length?a[Math.floor(a.length/2)]:null;};
const distance=(a,b)=>Math.max(...a.map((v,k)=>Math.abs(v-b[k])));
const rgb=s=>/^#[a-f\d]{6}$/i.test(s)?[0,2,4].map(k=>parseInt(s.slice(k+1,k+3),16)):null;
const contains=(x,y,p)=>{let inside=false;for(let i=0,j=p.length-1;i<p.length;j=i++)if((p[i][1]>y)!==(p[j][1]>y)&&x<(p[j][0]-p[i][0])*(y-p[i][1])/(p[j][1]-p[i][1])+p[i][0])inside=!inside;return inside;};
// 独立诊断采样：原图多边形内 3×3 稳定、明显异于外圈底色的像素中位数，不调用产品取色器自证。
function coreColor(image,t,k){
 const {width:w,height:h,data:p}=image,b=t.sourceBox,poly=t.sourcePolygon,l=Math.max(1,Math.floor(b[0])),top=Math.max(1,Math.floor(b[1])),r=Math.min(w-1,Math.ceil(b[0]+b[2])),bottom=Math.min(h-1,Math.ceil(b[1]+b[3]));
 const pixel=(x,y)=>[p[(y*w+x)*4],p[(y*w+x)*4+1],p[(y*w+x)*4+2]],ring=[[],[],[]];
 for(let y=Math.max(0,top-3);y<Math.min(h,bottom+3);y++)for(let x=Math.max(0,l-3);x<Math.min(w,r+3);x++)if(!contains(x+.5,y+.5,poly)&&p[(y*w+x)*4+3]>=200)pixel(x,y).forEach((v,n)=>ring[n].push(v));
 const background=ring.map(median),values=[[],[],[]];let count=0;
 if(background.every(v=>v!==null))for(let y=top;y<bottom;y++)for(let x=l;x<r;x++){
  if(!contains(x+.5,y+.5,poly)||p[(y*w+x)*4+3]<200)continue;const c=pixel(x,y);if(distance(c,background)<=k.coreBackgroundDelta)continue;
  let stable=true;for(let dy=-1;dy<=1&&stable;dy++)for(let dx=-1;dx<=1;dx++)if(p[((y+dy)*w+x+dx)*4+3]<200||distance(c,pixel(x+dx,y+dy))>k.coreStableDelta){stable=false;break;}
  if(stable){count++;c.forEach((v,n)=>values[n].push(v));}
 }
 const color=count?values.map(median):null,selected=rgb(t.color),maxChannel=color&&selected?distance(color,selected):null;
 return {color:color?'#'+color.map(v=>v.toString(16).padStart(2,'0')).join(''):null,background,pixels:count,maxChannel,euclidean:color&&selected?Math.hypot(...color.map((v,n)=>v-selected[n])):null,suspicious:maxChannel===null||maxChannel>k.colorSuspiciousMaxChannel,method:'原图多边形内稳定高对比核心中位数；复杂底纹可能混入，需看图'};
}
q.rowMetrics=async constants=>{
 const c=await imageCanvas(q.src),image=c.getContext('2d').getImageData(0,0,c.width,c.height),out=[];
 for(const item of q.job().items)for(const t of item.textConversion?.texts??[]){
  const font=q.fonts.find(f=>f.postScriptName===t.fontPostScriptName&&f.family===t.fontFamily),selected=font?await matchPosterFonts(t,text.partTextJob(item),[font],{orientation:t.orientation,tightInk:true}):[];
  out.push({itemId:item.id,id:t.id,text:t.confirmedText,confidence:t.confidence,box:t.sourceBox,polygon:t.sourcePolygon,orientation:t.orientation,rotationDeg:t.rotationDeg,color:t.color,core:coreColor(image,t,constants),font:{family:t.fontFamily,postScriptName:t.fontPostScriptName,weight:t.fontWeight,size:t.fontSizePx,fallback:/兜底/.test(t.partsFontNotice??'')||!t.partsFontCandidates?.length,notice:t.partsFontNotice,distance:selected[0]?.distance??null,distanceKind:'所选字体紧墨迹原始距离（不含许可优先级加权）',hasInk:selected[0]?.hasInk??null,candidates:t.partsFontCandidates}});
 }return out;
};
q.residuals=async()=>{const rows=await q.scan(q.bottom),items=q.job().items,texts=items.flatMap(i=>i.textConversion?.texts??[]),ignored=items.flatMap(i=>i.textConversion?.ignored??[]);return {rows,residuals:rows.filter(row=>text.partResidualHit(row,texts,ignored)),ignoredSourceRows:ignored};};
q.redraw=async()=>{const j=q.job();await engine.runQuickElements(j,j.items.map(i=>i.id),'redraw',()=>{},engine.quoteQuickElements(j));return q.job().items.map(i=>({id:i.id,status:i.status,error:i.error,ready:rules.quickElementReady(q.job(),i),textCheckError:i.result?.textCheckError,textResiduals:i.result?.textResiduals,method:i.result?.method,timings:i.result?.timings,preprocessed:i.result?.notice,candidateAdopted:i.textConversion?.candidate?.adopted}));};
q.assemble=async()=>{const preview=await assembly.partsAssemblyPreview(q.job());q.put(preview.job);await assembly.assembleParts(q.job(),{},preview.job);const data=await assembly.partsExportData(q.job());q.data=data;q.put(data.job);
 q.bottom=await composePositionedLayers(data.layers.filter(l=>!l.posterText&&!l.hidden),data.width,data.height);
 return {groupId:q.job().assembly.groupId,members:useBoard.getState().nodes.filter(n=>n.parentId===q.job().assembly.groupId).map(n=>({name:n.data.name,text:n.data.posterText?.confirmedText})),warnings:q.job().assembly.warnings,layers:data.layers.map(l=>({name:l.name,text:l.posterText?.confirmedText,hidden:l.hidden,box:l.box,group:l.group})),size:{width:data.width,height:data.height}};
};
q.pixelMetrics=async constants=>{
 const parts=[];
 for(const item of q.job().items){
  if(!item.result)continue;const crop=rules.quickElementPixelBox(item.box,q.size),before=await runPartsPixelTask({type:'textCrop',image:{src:q.src},box:item.box}),a=await imageCanvas(before.png),raw=await imageCanvas(text.partBitmapSrc(item)),b=document.createElement('canvas');b.width=a.width;b.height=a.height;b.getContext('2d').drawImage(raw,0,0,b.width,b.height);
  const p=a.getContext('2d').getImageData(0,0,a.width,a.height).data,r=b.getContext('2d').getImageData(0,0,b.width,b.height).data,conversion=text.partTextState(item),rows=conversion?.texts??[];
  const local=rows.map(t=>({...t,sourceBox:[t.sourceBox[0]-crop.x,t.sourceBox[1]-crop.y,t.sourceBox[2],t.sourceBox[3]],sourcePolygon:t.sourcePolygon.map(([x,y])=>[x-crop.x,y-crop.y])})),ignored=(conversion?.ignored??[]).map(t=>({...t,polygon:t.polygon.map(([x,y])=>[x-crop.x,y-crop.y])}));
  const mask=text.partTextRemovalMask(a.width,a.height,local,ignored).getContext('2d').getImageData(0,0,a.width,a.height).data;
  let outside=0,changed=0,max=0,authorized=0;
  for(let n=0;n<p.length;n+=4){if(mask[n]){authorized++;continue;}outside++;let d=0;for(let k=0;k<4;k++)d=Math.max(d,Math.abs(p[n+k]-r[n+k]));max=Math.max(max,d);if(d>constants.outsideChannelTolerance)changed++;}
  const dark=local.map(t=>{const [x,y,w,h]=t.sourceBox,l=Math.max(0,Math.floor(x)),top=Math.max(0,Math.floor(y)),right=Math.min(a.width,Math.ceil(x+w)),bottom=Math.min(a.height,Math.ceil(y+h));let pixels=0,old=0,current=0;
   for(let py=top;py<bottom;py++)for(let px=l;px<right;px++){const n=(py*a.width+px)*4;pixels++;if(p[n+3]>=constants.alphaMinimum&&.2126*p[n]+.7152*p[n+1]+.0722*p[n+2]<constants.darkLuminance)old++;if(r[n+3]>=constants.alphaMinimum&&.2126*r[n]+.7152*r[n+1]+.0722*r[n+2]<constants.darkLuminance)current++;}
   return {text:t.confirmedText,pixels,beforeDark:old,afterDark:current,beforeFraction:pixels?old/pixels:null,afterFraction:pixels?current/pixels:null,remainingRatio:old?current/old:null};
  });
  parts.push({id:item.id,textOnly:!!conversion?.textOnly,method:item.result.method,resampled:raw.width!==a.width||raw.height!==a.height,authorizedPixels:authorized,outsidePixels:outside,outsideChanged:changed,outsideChangedRatio:outside?changed/outside:0,maxOutsideChannelDelta:max,reference:'总稿原裁片与实际使用底板；纯文字件为空 Alpha，框外变化仅供诊断',dark});
 }return parts;
};
q.export=async format=>{await assembly.exportParts(q.job(),format,300,{includeBitmaps:true});return Object.keys(q.files).find(p=>p.toLowerCase().endsWith('.'+format));};
q.readPsd=base64=>{const bytes=Uint8Array.from(atob(base64),c=>c.charCodeAt(0)),psd=readPsd(bytes,{skipCompositeImageData:true,skipLayerImageData:true,skipThumbnail:true});const tree=layers=>(layers??[]).map(l=>({name:l.name,hidden:!!l.hidden,text:l.text?.text,children:l.children?tree(l.children):undefined}));return {width:psd.width,height:psd.height,tree:tree(psd.children)};};
q.images=async()=>{
 const original=await imageCanvas(q.src),red=document.createElement('canvas');red.width=original.width;red.height=original.height;const x=red.getContext('2d');x.drawImage(original,0,0);x.strokeStyle='#ed1838';x.fillStyle='#ed1838';x.lineWidth=Math.max(1,original.width/800);
 for(const item of q.job().items)for(const t of item.textConversion?.texts??[]){const p=t.sourcePolygon;x.beginPath();p.forEach(([xx,yy],n)=>n?x.lineTo(xx,yy):x.moveTo(xx,yy));x.closePath();x.stroke();x.save();x.globalAlpha=.22;x.fill();x.restore();}
 const sources=[q.src,q.bottom,q.data.composite,red.toDataURL()],labels=['原图','去字底板','④ 组装结果','文字框（红色）'],c=document.createElement('canvas'),w=640,h=Math.round(w*original.height/original.width),ctx=c.getContext('2d');c.width=w*2;c.height=(h+42)*2;ctx.fillStyle='#ededed';ctx.fillRect(0,0,c.width,c.height);ctx.font='18px sans-serif';
 for(let n=0;n<4;n++){const im=await imageCanvas(sources[n]),left=(n%2)*w,top=Math.floor(n/2)*(h+42);ctx.fillStyle='#222';ctx.fillText(labels[n]+(q.dryRun?' [SIMULATED]':''),left+12,top+28);ctx.drawImage(im,left,top+42,w,h);}
 return {original:q.src,bottom:q.bottom,assembled:q.data.composite,textBoxes:sources[3],comparison:c.toDataURL()};
};
q.ready=true;
`;

const stubs={
 core:`export class Channel{};export class Resource{};export const convertFileSrc=p=>p;export const invoke=(cmd,args)=>window.p13Invoke(cmd,args);`,
 path:`export const appDataDir=async()=>window.qa.dir+'/shell';export const join=async(...p)=>p.join('/');export const basename=p=>p.replaceAll('\\\\','/').split('/').pop();export const dirname=p=>p.slice(0,p.lastIndexOf('/'));export const extname=p=>p.slice(p.lastIndexOf('.'));`,
 dialog:`export const save=async o=>window.qa.dir+'/'+o.defaultPath;export const open=async()=>null;`,
 fs:`export const exists=p=>window.p13Exists(p);export const mkdir=async()=>{};export const writeFile=async(p,b)=>{window.qa.files[p]=new Uint8Array(b);await window.p13Write(p,window.qa.base64(b));};export const readFile=async p=>{if(!window.qa.files[p])throw Error('隔离文件不存在 '+p);return window.qa.files[p];};export const remove=async p=>{delete window.qa.files[p];};export const readTextFile=async p=>new TextDecoder().decode(await readFile(p));export const writeTextFile=async(p,s)=>writeFile(p,new TextEncoder().encode(s));export const readDir=async()=>[];export const stat=async()=>({});export const rename=async()=>{};export const copyFile=async()=>{};`,
 poster:`export const posterFonts=async()=>window.qa.fonts;export async function recognizePoster(src,signal,options){signal.throwIfAborted();const q=window.qa,start=performance.now();try{return (await window.p13Local('ocr',{src,options,dryRows:q.dryRun?await q.dryOcr(src):undefined})).texts;}finally{q.locals.push({operation:'ocr',ms:performance.now()-start});}}export async function repairPoster(src,mask,signal,method){signal.throwIfAborted();const q=window.qa,start=performance.now();try{const result=await window.p13Local('inpaint_lama',{src,mask});return {...result,src:q.dryRun?await q.dryRepair(src,mask):result.src,method:'lama',needsReview:true};}finally{q.locals.push({operation:'lama',ms:performance.now()-start});}}export const refineScenePixels=()=>{throw Error('未授权');};export const refineScenePixelBatch=refineScenePixels;export const calibrateScenePlanes=refineScenePixels;`,
 image:`export async function generateImage(card,req){req.signal?.throwIfAborted();const q=window.qa,src=req.refImages?.[1];if(!src)throw Error('绘画桩缺少去字裁片');q.modelCalls.push({model:card.model,referenceCount:req.refImages.length,prompt:req.prompt,returned:'产品预处理后的裁片',requestedSize:req.size});req.onRequestSpec?.({requestedSize:req.size});return [src];}`,
 llm:`export const chatStream=()=>{throw Error('多样本验收禁止对话模型请求');};export const chatOnce=chatStream;export const chatPromptResult=chatStream;export const prepareVisionMessages=chatStream;export const OPTIMIZE_SYSTEM='隔离验收';`,
};

async function harness(runner){
 const {build}=createRequire(require.resolve('vite/package.json'))('esbuild');
 const plugin={name:'P13 多样本隔离外壳',setup(b){
  b.onResolve({filter:/\?raw$/},a=>({path:resolve(a.resolveDir,a.path.replace(/\?raw$/,'')),namespace:'raw'}));b.onLoad({filter:/.*/,namespace:'raw'},async a=>({contents:await readFile(a.path,'utf8'),loader:'text'}));
  b.onResolve({filter:/posterLocal$|imageGeneration$|(?:^|\/)services\/llm$|^\.\/llm$|^@tauri-apps\/api\/(?:path|core)$|^@tauri-apps\/plugin-(?:fs|dialog)$/},a=>({path:a.path.includes('posterLocal')?'poster':a.path.includes('imageGeneration')?'image':a.path.endsWith('llm')?'llm':a.path.includes('plugin-fs')?'fs':a.path.includes('plugin-dialog')?'dialog':a.path.endsWith('/core')?'core':'path',namespace:'stub'}));
  b.onLoad({filter:/.*/,namespace:'stub'},a=>({contents:stubs[a.path],loader:'js'}));
 }};
 const bundle=await build({stdin:{contents:source,resolveDir:ROOT,loader:'tsx'},bundle:true,platform:'browser',format:'esm',write:false,loader:{'.md':'text','.css':'empty'},define:{'import.meta.env.DEV':'false'},plugins:[plugin]});
 const workers={};for(const name of ['partsPixelWorker','partsFontMatch'])workers['/'+name+'.ts']=(await build({entryPoints:['src/core/'+name+'.ts'],bundle:true,platform:'browser',format:'esm',write:false})).outputFiles[0].text;
 const server=http.createServer((req,res)=>{if(req.url==='/'){res.setHeader('Content-Type','text/html; charset=utf-8');res.end('<meta charset="utf-8"><script type="module" src="/qa.js"></script>');}else{const body=req.url==='/qa.js'?bundle.outputFiles[0].text:workers[req.url];res.statusCode=body?200:404;res.setHeader('Content-Type','text/javascript');res.end(body??'');}});
 const {chromium}=require(join(process.env.MOMO_QA_NODE_MODULES??'C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules','playwright'));
 const exportPdf=nativePdf();let browser,current;
 try{
  await new Promise((yes,no)=>server.listen(PORT,'127.0.0.1',yes).once('error',no));
  browser=await chromium.launch({headless:true,downloadsPath:join(CACHE,'downloads')});const context=await browser.newContext({permissions:['local-fonts'],viewport:{width:1280,height:960}}),origin='http://127.0.0.1:'+PORT;
  await context.route('**/*',route=>route.request().url().startsWith(origin+'/')||/^(data:|blob:)/.test(route.request().url())?route.continue():(report.blockedRequests.push({sample:current?.id,url:route.request().url().split('?')[0]}),route.abort()));
  for(const sample of cases){
   current={...sample,mode:MODE,status:'running',issues:[],errors:[],timings:{},artifacts:{}};report.samples.push(current);const dir=join(OUT,sample.id);await mkdir(dir,{recursive:true});const page=await context.newPage();page.setDefaultTimeout(600000);
   page.on('pageerror',e=>current.errors.push({step:'browser',message:e.message}));
   const safePath=p=>{const value=resolve(p);if(!within(dir,value))throw Error('隔离导出路径越界');return value;};
   await page.exposeFunction('p13Write',async(p,data)=>{p=safePath(p);await mkdir(dirname(p),{recursive:true});await writeFile(p,Buffer.from(data,'base64'));});
   await page.exposeFunction('p13Exists',async p=>{const marker='/poster/models/',index=p.indexOf(marker);if(index<0)return true;if(options.dryRun)return true;const path=resolve(options.models,p.slice(index+marker.length));if(!within(resolve(options.models),path))throw Error('模型检查路径越界');try{await access(path);return true;}catch{return false;}});
   await page.exposeFunction('p13Local',(op,args)=>{if(!['ocr','inpaint_lama'].includes(op))throw Error('未授权本地操作 '+op);return runner.run(op,args);});
   await page.exposeFunction('p13Invoke',async(cmd,args={})=>{
    if(cmd==='parts_vector_pdf'){
     const value={...args,svgPath:safePath(args.svgPath),outPath:safePath(args.outPath)};current.pdfInput={widthMm:args.wMm,heightMm:args.hMm,images:args.allowEmbeddedImages,text:args.allowLiveText};current.artifacts.pdfInput=relative(dir,args.svgPath);current.artifacts.pdf=relative(dir,args.outPath);
     if(options.dryRun){current.pdf={status:'simulated',searchableText:null,reason:'dry-run 未调用 Rust / pdftotext，不宣称 PDF 已回读'};return {};}
     return exportPdf(value);
    }
    if(cmd==='plugin:store|load')return 1;if(cmd==='plugin:store|get')return [null,false];if(cmd.startsWith('plugin:store|'))return cmd.endsWith('|entries')?[]:null;if(cmd.startsWith('plugin:event|'))return 1;
    throw Error('未授权原生调用 '+cmd);
   });
   await page.addInitScript(()=>{window.__TAURI_INTERNALS__={invoke:(cmd,args)=>window.p13Invoke(cmd,args),transformCallback:()=>1,metadata:{currentWindow:{label:'qa'},currentWebview:{label:'qa'}}};});
   const started=Date.now();
   async function step(name,fn){console.log('['+sample.id+'] '+name);const t=Date.now();try{return await fn();}finally{current.timings[name]=Date.now()-t;await save();}}
   // 独立导出失败也要保留另一格式、对比图和其余样本；错误依然使最终退出 1。
   async function attempt(name,fn){try{return await step(name,fn);}catch(e){current.errors.push({step:name,message:e.message});current.issues.push(name+' 流程错误：'+e.message);console.error('['+sample.id+'] '+name+'：'+e.message);}}
   try{
    await step('载入',async()=>{const bytes=await readFile(join(ROOT,sample.path));current.sha256=hash(bytes);await page.goto(origin);await page.waitForFunction(()=>window.qa?.ready);current.input=await page.evaluate(o=>window.qa.setup(o),{src:'data:image/png;base64,'+b64(bytes),sample,dir:dir.replaceAll('\\','/'),dryRun:options.dryRun,fonts:runner.fonts});});
    current.detection=await step('本地框选',()=>page.evaluate(()=>window.qa.detect()));if(current.detection.fallback)current.issues.push('本地框选未适用，整图手动框继续：'+current.detection.fallbackReason);
    current.ocr=await step('总稿 OCR',async()=>{const rows=await page.evaluate(()=>window.qa.scan(window.qa.src));return {lineCount:rows.length,lowConfidenceCount:rows.filter(r=>(r.confidence??0)<constants.lowConfidence).length,rows,difference:expectedDiff(rows,options.dryRun?{expected:sample.categories.includes('无文字')?[]:['秋日','P13 DEMO'],exhaustive:true}:sample)};});
    const coverage=await page.evaluate(rows=>window.qa.textCoverage(rows),current.ocr.rows),ids=coverage.ids;current.ocr.uncoveredByParts=coverage.uncovered;if(coverage.uncovered.length)current.issues.push('框选未覆盖 OCR 行 '+coverage.uncovered.length);
    await step('逐件 OCR / 自动取色与字体',async()=>{for(const id of ids){console.log('['+sample.id+'] OCR '+id);const error=await page.evaluate(id=>window.qa.enable(id),id);if(error)throw Error(id+' OCR 处理未完成：'+error);}});
    current.rows=await step('字形核心取色 / 字体距离',()=>page.evaluate(c=>window.qa.rowMetrics(c),constants));
    current.textOnly=await page.evaluate(()=>window.qa.job().items.map(i=>({id:i.id,textMode:i.textMode,textCount:i.textConversion?.texts.length??0,textOnly:i.textConversion?.textOnly??false,residualRatio:i.textConversion?.textOnlyResidualRatio??null,ignored:i.textConversion?.ignored??[]})));
    current.redraw=await step('去字裁片模型桩 / 复检',()=>page.evaluate(()=>window.qa.redraw()));
    if(current.redraw.some(r=>r.status==='failed'))throw Error('部件流程失败：'+current.redraw.filter(r=>r.status==='failed').map(r=>r.id+' '+r.error).join('；'));
    const unready=current.redraw.filter(r=>!r.ready);if(unready.length)current.issues.push('产品判定未就绪 '+unready.length+' 件；组装沿用产品筛选规则');
    current.assembly=await step('④ 组装到隔离画布',()=>page.evaluate(()=>window.qa.assemble()));
    current.removal=await step('残字 / 框外像素 / 深色像素',async()=>({...await page.evaluate(()=>window.qa.residuals()),parts:await page.evaluate(c=>window.qa.pixelMetrics(c),constants)}));
    current.removal.allOcrCount=current.removal.rows.length;current.removal.ocrResidualCount=current.removal.residuals.length;current.removal.highConfidenceResidualCount=current.removal.residuals.filter(r=>(r.confidence??0)>=.8).length;
    await step('保存四联对比图',async()=>{const images=await page.evaluate(()=>window.qa.images());for(const [name,src]of Object.entries(images)){await png(join(dir,name+'.png'),src);current.artifacts[name]=name+'.png';}});
    await attempt('导出 PSD 并从文件回读',async()=>{const path=await page.evaluate(()=>window.qa.export('psd'));if(!path)throw Error('PSD 未写出');current.psd=await page.evaluate(data=>window.qa.readPsd(data),b64(await readFile(safePath(path))));current.artifacts.psd=relative(dir,path);});
    await attempt('导出 PDF 并提取可检索文字',async()=>{
     await page.evaluate(()=>window.qa.export('pdf'));if(options.dryRun)return;
     const path=safePath(join(dir,current.artifacts.pdf)),bytes=await readFile(path);if(bytes.subarray(0,5).toString()!=='%PDF-')throw Error('PDF 文件头无效');
     const pdftotext=process.env.MOMO_QA_PDFTOTEXT??'C:/Program Files/Git/mingw64/bin/pdftotext.exe',r=await exec(pdftotext,['-enc','UTF-8',path,'-'],{env:process.env,windowsHide:true,timeout:120000,maxBuffer:16*1024*1024});await writeFile(path+'.txt',r.stdout);
     const exported=current.assembly.layers.filter(l=>l.text&&!l.hidden).map(l=>l.text),missing=exported.filter(t=>!normal(r.stdout).includes(normal(t)));
     current.pdf={status:'read-back',bytes:bytes.length,searchableText:r.stdout,exportedTexts:exported,missingExportedTexts:missing,difference:expectedDiff([{text:r.stdout}],sample)};
    });
    if(current.ocr.difference.missing.length)current.issues.push('OCR 缺少锚点：'+current.ocr.difference.missing.join('、'));
    if(current.ocr.difference.unexpected?.length)current.issues.push('全文对照出现额外 OCR 行 '+current.ocr.difference.unexpected.length);
    if(current.ocr.lowConfidenceCount)current.issues.push('低置信度行 '+current.ocr.lowConfidenceCount);
    const suspicious=current.rows.filter(r=>r.core.suspicious);if(suspicious.length)current.issues.push('取色核心差异/无核心 '+suspicious.length);
    const fallback=current.rows.filter(r=>r.font.fallback);if(fallback.length)current.issues.push('字体兜底 '+fallback.length);
    if(current.removal.ocrResidualCount)current.issues.push('底板 OCR 残字 '+current.removal.ocrResidualCount+'（按产品已知字/未知字规则，原始行另存）');
    const outside=current.removal.parts.filter(p=>p.outsideChanged);if(outside.length)current.issues.push('授权文字蒙版外变化 '+outside.length+' 件');
    for(const r of current.redraw)if(r.textCheckError||r.textResiduals?.length)current.issues.push(r.id+' '+(r.textCheckError??r.textResiduals.join('、')));
    if(Object.keys(current.assembly.warnings??{}).length)current.issues.push('组装警告，详见 assembly.warnings');
    if(current.pdf?.missingExportedTexts?.length)current.issues.push('PDF 未检索到导出的文字 '+current.pdf.missingExportedTexts.length);
    if(current.psd){const flatten=tree=>tree.flatMap(l=>[l,...flatten(l.children??[])]),psdTexts=flatten(current.psd.tree).filter(l=>l.text).map(l=>normal(l.text));current.psd.missingExportedTexts=current.assembly.layers.filter(l=>l.text).filter(l=>!psdTexts.includes(normal(l.text))).map(l=>l.text);if(current.psd.missingExportedTexts.length)current.issues.push('PSD 回读缺少原生字层 '+current.psd.missingExportedTexts.length);}
    current.status='completed';
   }catch(e){current.status='flow-error';current.errors.push({step:Object.keys(current.timings).at(-1)??'启动',message:e.message});current.issues.push('流程错误：'+e.message);console.error('['+sample.id+'] '+e.message);}
   finally{
    try{const detail=await page.evaluate(()=>({modelCalls:window.qa?.modelCalls,locals:window.qa?.locals}));Object.assign(current,detail);}catch{}
    if(current.errors.length){current.status='flow-error';report.flowErrors.push({sample:sample.id,errors:current.errors});}
    current.timings.totalMs=Date.now()-started;await writeFile(join(dir,'metrics.json'),JSON.stringify(current,null,2));await save();await page.close();
   }
  }
 }finally{await browser?.close();await new Promise(r=>server.close(r));}
}

let runner;
try{
 for(const path of sourceFiles)report.sourceHashes[path]=hash(await readFile(join(ROOT,path)));
 if(!options.dryRun&&(!options.python||!options.models))throw Error('真实运行必须显式提供 --python 和 --models（或 MOMO_POSTER_PYTHON / MOMO_POSTER_MODELS），不读取 AppData');
 runner=await localRunner({...options,cache:CACHE},'multisample-'+MODE);
 if(!within(CACHE,runner.root))throw Error('localRunner 任务目录未位于 p13-multi 缓存');
 const dryFonts=['SimSun','Arial','Times New Roman'].map(f=>({family:f,postScriptName:f==='Times New Roman'?'TimesNewRomanPSMT':f,label:f,weight:400,style:'normal'}));
 const fonts=await runner.run('fonts',{fonts:dryFonts});if(!fonts.fonts?.length)throw Error('本机字体枚举为空');runner.fonts=fonts.fonts;report.fontCount=fonts.fonts.length;report.fontSource=options.dryRun?'模拟最小本机字体清单':'真实本地 Worker 枚举';
 await harness(runner);
}catch(e){report.flowErrors.push({step:'harness',message:e.message});console.error(e.stack??e.message);}
finally{
 try{await runner?.close();}catch(e){report.flowErrors.push({step:'close',message:e.message});}
 report.localCalls=runner?.records??[];report.pythonStarts=runner?.starts??0;report.finishedAt=new Date().toISOString();await save();
 const summary={mode:MODE,simulated:options.dryRun,qualityGate:false,realQualityVerified:false,startedAt:report.startedAt,finishedAt:report.finishedAt,report:relative(ROOT,reportPath).replaceAll('\\','/'),sampleCount:report.samples.length,flowErrors:report.flowErrors,samples:report.samples.map(r=>({id:r.id,path:r.path,crop:r.crop,categories:r.categories,status:r.status,ocrLines:r.ocr?.lineCount,lowConfidence:r.ocr?.lowConfidenceCount,colorSuspicious:r.rows?.filter(t=>t.core.suspicious).length,fontFallback:r.rows?.filter(t=>t.font.fallback).length,residualOcr:r.removal?.ocrResidualCount,textOnly:r.textOnly?.filter(t=>t.textOnly).length,psd:r.psd?'read-back':'not-run',pdf:r.pdf?.status??'not-run',ms:r.timings.totalMs,issues:r.issues}))};
 await writeFile(join(EVIDENCE,MODE+'-summary.json'),JSON.stringify(summary,null,2));
 console.table(summary.samples.map(r=>({样本:r.id,流程:r.status,OCR:r.ocrLines,低置信:r.lowConfidence,可疑色:r.colorSuspicious,兜底:r.fontFallback,残字:r.residualOcr,纯文字:r.textOnly,PSD:r.psd,PDF:r.pdf,毫秒:r.ms,问题:r.issues.join('；')})));
 console.log((options.dryRun?'模拟流程；真实 OCR/LaMa/PDF/视觉质量未验证。':'真实本地流程；质量问题仅记录，须人工看图。')+'\n汇总：'+reportPath);if(report.flowErrors.length)process.exitCode=1;
}
