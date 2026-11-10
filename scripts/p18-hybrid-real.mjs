/** 给主仓实图验收使用：输入原图和已经用 Rust 生成的真实本地放大 PNG；本脚本不生成或伪装本地结果。 */
import fs from 'node:fs/promises';
import path from 'node:path';
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
const args=process.argv.slice(2),values={},positional=[];
for(let i=0;i<args.length;i++){if(args[i]==='--help'){console.log('node scripts/p18-hybrid-real.mjs --source 原图 --local 真实本地结果.png [--out 证据目录] [--pixel-out 大图目录] [--gt 高清原稿] [--regions 裁切配置.json] [--color-count 8|16|24|32]\n也接受：原图 真实本地结果.png [输出目录]。PSNR 硬门：相对本地最多降低 0.3dB；不通过退出 1。大图可单独放 G 盘缓存，证据只留蒙版、三联裁切及报告。不会运行 Rust、付费模型、OCR 或 ComfyUI。');process.exit(0);}if(args[i].startsWith('--'))values[args[i].slice(2)]=args[++i];else positional.push(args[i]);}
const sourceArg=values.source??positional[0],localArg=values.local??positional[1];
if(!sourceArg||!localArg){console.error('必须提供 --source 原图 和 --local 真实本地放大结果 PNG；查看 --help。');process.exit(2);}
const root=process.cwd();
function inside(p){const absolute=path.resolve(p),relative=path.relative(root,absolute);if(relative.startsWith('..'+path.sep)||relative==='..'||path.isAbsolute(relative))throw Error('路径必须位于当前项目内：'+p);return absolute;}
const sourcePath=inside(sourceArg),localPath=inside(localArg);
const cache=inside(process.env.MOMO_QA_CACHE??'work/build-cache/p18-w11/real');
const out=inside(values.out??positional[2]??process.env.MOMO_QA_EVIDENCE??path.join('docs/qa/p18/w11/real',path.parse(sourcePath).name));
const pixelOut=values['pixel-out']?inside(values['pixel-out']):out,gtPath=values.gt?inside(values.gt):undefined;
for(const key of ['TEMP','TMP','TMPDIR'])process.env[key]=cache;
process.env.MOMO_QA_CACHE=cache;
await fs.mkdir(cache,{recursive:true});await fs.mkdir(out,{recursive:true});await fs.mkdir(pixelOut,{recursive:true});
const colorCount=values['color-count']===undefined?undefined:Number(values['color-count']);
if(colorCount!==undefined&&![8,16,24,32].includes(colorCount))throw Error('颜色数只支持 8、16、24、32 或省略（自动）');
const {build,backend}=await import('./vector-structured-test-utils.mjs');
const bundled=await build({stdin:{contents:"export * from './src/core/enhanceHybrid';",resolveDir:root},bundle:true,write:false,format:'esm',platform:'node'});
const modulePath=path.join(cache,'hybrid-real-core.mjs');await fs.writeFile(modulePath,bundled.outputFiles[0].text);
const {hybridUpscale}=await import(pathToFileURL(modulePath).href+'?'+Date.now());
const sourceBytes=await fs.readFile(sourcePath),localBytes=await fs.readFile(localPath);
if(![137,80,78,71,13,10,26,10].every((v,i)=>localBytes[i]===v))throw Error('--local 必须是 PNG 文件');
const source=await backend.decode(sourceBytes),local=await backend.decode(localBytes);
const result=await hybridUpscale(source,local,{rasterBackend:backend,colorCount},{onProgress:s=>console.log(s)});
const require=createRequire(path.resolve('package.json'));
const canvasPackage=(await fs.readdir('node_modules/.pnpm')).find(n=>/^@napi-rs\+canvas@1\./.test(n));
const {createCanvas,ImageData}=require(path.resolve('node_modules/.pnpm',canvasPackage,'node_modules/@napi-rs/canvas'));
async function png(name,pixels){const c=createCanvas(pixels.width,pixels.height);c.getContext('2d').putImageData(new ImageData(pixels.rgba,pixels.width,pixels.height),0,0);await fs.writeFile(path.join(out,name),await c.encode('png'));}
const mask=result.segmentation.mask,maskPixels=new Uint8ClampedArray(mask.length*4);
for(let i=0;i<mask.length;i++){const v=Math.round(mask[i]*255);maskPixels.set([v,v,v,255],i*4);}
const outputPath=path.join(pixelOut,'output.png');
if(result.usedLocal){if(outputPath!==localPath)await fs.copyFile(localPath,outputPath);}
else{const c=createCanvas(result.pixels.width,result.pixels.height);c.getContext('2d').putImageData(new ImageData(result.pixels.rgba,result.pixels.width,result.pixels.height),0,0);await fs.writeFile(outputPath,await c.encode('png'));}
await png('mask.png',{width:source.width,height:source.height,rgba:maskPixels});await png('mask-preview.png',result.maskPreview);
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const gtBytes=gtPath?await fs.readFile(gtPath):undefined,gt=gtBytes?await backend.decode(gtBytes):undefined;
// 只允许同宽、最多相差末行 1px 的高清对照；不插值或移动原稿来改善分数。
function psnr(reference,pixels){
  if(reference.width!==pixels.width||Math.abs(reference.height-pixels.height)>1)throw Error('高清原稿须同宽且高度最多相差末行 1px');
  const height=Math.min(reference.height,pixels.height);let squared=0;
  for(let i=0;i<reference.width*height*4;i+=4)for(let c=0;c<3;c++)squared+=(reference.rgba[i+c]-pixels.rgba[i+c])**2;
  const mse=squared/(reference.width*height*3);return {mse,db:mse?10*Math.log10(255**2/mse):'Infinity',width:reference.width,height};
}
const quality=gt?{local:psnr(gt,local),hybrid:psnr(gt,result.pixels),maxLossDb:.3,method:'8-bit RGB 全图 PSNR；同宽、左上对齐，仅裁去较高图像的末行，无缩放'}:undefined;
if(quality){const loss=quality.local.db==='Infinity'?(quality.hybrid.db==='Infinity'?0:Infinity):quality.hybrid.db==='Infinity'?-Infinity:quality.local.db-quality.hybrid.db;quality.lossDb=Number.isFinite(loss)?loss:String(loss);quality.passed=loss<=quality.maxLossDb;}
const sameLocalPixels=sha(result.pixels.rgba)===sha(local.rgba),outputs=[path.relative(root,outputPath),'mask.png','mask-preview.png','report.json','report.txt'],crops=[];
let regions=values.regions?JSON.parse(await fs.readFile(inside(values.regions),'utf8')):[
  {id:'text',label:'细节候选（需人工确认是否含文字）',x:.25,y:.25,w:.25,h:.2},
  {id:'gradient',label:'渐变候选（需人工确认）',x:.1,y:.05,w:.25,h:.2},
  {id:'flat',label:'平面候选（需人工确认）',x:.65,y:.65,w:.25,h:.2}];
if(!Array.isArray(regions)||regions.length!==3)throw Error('裁切配置须含文字、渐变、平面三处区域');
function canvas(p){const c=createCanvas(p.width,p.height);c.getContext('2d').putImageData(new ImageData(p.rgba,p.width,p.height),0,0);return c;}
const reference=canvas(gt??source),localCanvas=canvas(local),hybridCanvas=result.usedLocal?localCanvas:canvas(result.pixels);
for(const r of regions){
  if(!['text','gradient','flat'].includes(r.id)||![r.x,r.y,r.w,r.h].every(Number.isFinite)||r.x<0||r.y<0||r.w<=0||r.h<=0||r.x+r.w>1||r.y+r.h>1)throw Error('裁切区域无效');
  const width=384,height=256,header=48,c=createCanvas(width*3,height+header),ctx=c.getContext('2d');ctx.fillStyle='#20242a';ctx.fillRect(0,0,c.width,c.height);ctx.font='14px sans-serif';ctx.fillStyle='#fff';
  const labels=[gt?'高清原稿':'源图放大查看（无高清原稿）','真实本地放大',result.usedLocal?'分区：已退回同一本地结果':'分区：已采用'];
  const bounds=[];
  for(const [i,p] of [reference,localCanvas,hybridCanvas].entries()){
    const comparableHeight=i===0&&gt?Math.min(gt.height,local.height):p.height;
    const x=Math.round(r.x*p.width),y=Math.round(r.y*comparableHeight),w=Math.min(p.width-x,Math.round(r.w*p.width)),h=Math.min(comparableHeight-y,Math.round(r.h*comparableHeight));
    const scale=Math.min(width/w,height/h),dw=w*scale,dh=h*scale;ctx.fillText(labels[i],i*width+8,18);ctx.fillText(r.label,i*width+8,37);
    ctx.drawImage(p,x,y,w,h,i*width+(width-dw)/2,header+(height-dh)/2,dw,dh);bounds.push({x,y,width:w,height:h});
  }
  const name='crop-'+r.id+'.png';await fs.writeFile(path.join(out,name),await c.encode('png'));outputs.push(name);crops.push({...r,bounds,file:name});
}
const exitCode=quality&&!quality.passed?1:0;
const report={source:{path:path.relative(root,sourcePath),sha256:sha(sourceBytes),width:source.width,height:source.height},local:{path:path.relative(root,localPath),sha256:sha(localBytes),width:local.width,height:local.height,provenance:'调用方提供的本地放大 PNG；本脚本未运行 Rust，需结合输入来源核验'},gt:gt?{path:path.relative(root,gtPath),sha256:sha(gtBytes),width:gt.width,height:gt.height}:undefined,colorCount:colorCount??'auto',usedLocal:result.usedLocal,sameLocalPixels,quality,report:result.report,reportDetail:result.reportDetail,metrics:result.metrics,crops,outputs,exitCode};
await fs.writeFile(path.join(out,'report.json'),JSON.stringify(report,null,2));await fs.writeFile(path.join(out,'report.txt'),result.report+'\n'+result.reportDetail+'\n');
console.log(result.report);if(quality)console.log('PSNR 本地 '+quality.local.db+'dB / 分区 '+quality.hybrid.db+'dB；最多降低 0.3dB：'+(quality.passed?'通过':'失败'));console.log('报告与裁切：'+path.relative(root,out));process.exitCode=exitCode;
