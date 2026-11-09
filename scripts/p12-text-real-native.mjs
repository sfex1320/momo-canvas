/** 复用同源完整 PDF 导出壳，尺寸取实际 IPC；所有构建写入本任务缓存。 */
import {mkdir,writeFile,access} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {prepareNativePdf} from './p13-pdf-native.mjs';
const exec=promisify(execFile);
// P17 诊断：不能依赖启动终端的 PATH；与其他原生 PDF 验收共用 Git 自带工具，并在编译前报告缺失。
export async function pdfTextTool(env=process.env){
 const path=env.MOMO_QA_PDFTOTEXT??'C:/Program Files/Git/mingw64/bin/pdftotext.exe';
 try{await access(path);}catch{throw Error('PDF 检索工具不存在：'+path+'；请设置 MOMO_QA_PDFTOTEXT 为可执行文件完整路径');}
 return path;
}
export function nativePdfRunner(cache,env){
 let prepared;
 // 原生编译统一复用本工作区 target，临时源码和日志仍在任务缓存。
 const dir=join(cache,'native-pdf'),target=resolve('src-tauri/target');
 async function prepare(){
  await mkdir(join(dir,'.cargo'),{recursive:true});
  const {manifest}=await prepareNativePdf(dir);
  await writeFile(join(dir,'native/src/main.rs'),'fn main(){let a:Vec<String>=std::env::args().collect();p13_native_pdf::parts_vector_pdf_from_path(&a[1],&a[2],a[3].parse().unwrap(),a[4].parse().unwrap(),a[5].parse().unwrap(),a[6].parse().unwrap()).unwrap();}');
  await writeFile(join(dir,'.cargo/config.toml'),`[build]\ntarget-dir="${target.replaceAll('\\','/')}"\n[env]\nTEMP={value="${cache.replaceAll('\\','/')}",force=true}\nTMP={value="${cache.replaceAll('\\','/')}",force=true}\nTMPDIR={value="${cache.replaceAll('\\','/')}",force=true}\n`);
  try{const r=await exec('cargo',['build','--offline','--manifest-path',manifest,'--target-dir',target],{cwd:dir,env:{...env,CARGO_TARGET_DIR:target},windowsHide:true,timeout:600000,maxBuffer:8*1024*1024});await writeFile(join(dir,'build.log'),r.stdout+r.stderr);}catch(e){await writeFile(join(dir,'build.log'),(e.stdout??'')+(e.stderr??'')+'\n'+e.message);throw e;}
  return join(target,'debug/p13-native-pdf.exe');
 }
 return async(svgPath,pdfPath,args)=>{
  const pdftotext=await pdfTextTool(env);
  const exe=await(prepared??=prepare());await exec(exe,[resolve(svgPath),resolve(pdfPath),String(args.wMm),String(args.hMm),String(!!args.allowEmbeddedImages),String(!!args.allowLiveText)],{cwd:dir,env,windowsHide:true,timeout:120000,maxBuffer:8*1024*1024});
  try{const r=await exec(pdftotext,['-enc','UTF-8',resolve(pdfPath),'-'],{env,windowsHide:true,timeout:120000,maxBuffer:8*1024*1024});await writeFile(pdfPath+'.txt',r.stdout);return {status:'completed',text:r.stdout};}catch(e){return {status:'blocked',reason:e.message,stderr:e.stderr??'',text:null};}
 };
}
