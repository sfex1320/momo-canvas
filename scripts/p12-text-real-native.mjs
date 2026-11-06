/** 沿用 p12-native-pdf 的抽取方式，尺寸取实际 IPC；所有构建写入本任务缓存。 */
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
const exec=promisify(execFile);
export function nativePdfRunner(cache,env){
 let prepared;
 const dir=join(cache,'native-pdf');
 async function prepare(){
  await mkdir(join(dir,'src'),{recursive:true});await mkdir(join(dir,'.cargo'),{recursive:true});
  const source=await readFile('src-tauri/src/export.rs','utf8'),start=source.indexOf('fn reject_unverified_live_text('),end=source.indexOf('/// 大SVG经临时文件传入');
  if(start<0||end<=start)throw Error('无法定位当前 Rust PDF 转换函数，拒绝使用替代实现');
  await writeFile(join(dir,'src/main.rs'),`#![allow(dead_code)]\ntype SResult<T>=Result<T,String>;struct ExportResult{path:String,bytes:usize,format:String}\n${source.slice(start,end)}\nfn main(){let a:Vec<String>=std::env::args().collect();let svg=std::fs::read_to_string(&a[1]).unwrap();let bytes=pdf_bytes_from_svg(&svg,a[3].parse().unwrap(),a[4].parse().unwrap(),a[5].parse().unwrap(),a[6].parse().unwrap()).unwrap();std::fs::write(&a[2],bytes).unwrap();}`);
  await writeFile(join(dir,'Cargo.toml'),'[package]\nname="p12-text-real-pdf"\nversion="0.0.0"\nedition="2021"\n[dependencies]\nsvg2pdf="=0.13.0"\nroxmltree="=0.20.0"\nsvgtypes="=0.15.3"\n');
  await writeFile(join(dir,'.cargo/config.toml'),`[build]\ntarget-dir="${join(dir,'target').replaceAll('\\','/')}"\n[env]\nTEMP={value="${cache.replaceAll('\\','/')}",force=true}\nTMP={value="${cache.replaceAll('\\','/')}",force=true}\nTMPDIR={value="${cache.replaceAll('\\','/')}",force=true}\n`);
  try{const r=await exec('cargo',['build','--offline','--target-dir',join(dir,'target')],{cwd:dir,env:{...env,CARGO_TARGET_DIR:join(dir,'target')},windowsHide:true,timeout:600000,maxBuffer:8*1024*1024});await writeFile(join(dir,'build.log'),r.stdout+r.stderr);}catch(e){await writeFile(join(dir,'build.log'),(e.stdout??'')+(e.stderr??'')+'\n'+e.message);throw e;}
  return join(dir,'target/debug/p12-text-real-pdf.exe');
 }
 return async(svgPath,pdfPath,args)=>{
  // 缺检索工具时仍尝试生成 PDF，生成与检索的阻塞分别记录。
  const exe=await(prepared??=prepare());await exec(exe,[resolve(svgPath),resolve(pdfPath),String(args.wMm),String(args.hMm),String(!!args.allowEmbeddedImages),String(!!args.allowLiveText)],{cwd:dir,env,windowsHide:true,timeout:120000,maxBuffer:8*1024*1024});
  try{const r=await exec('pdftotext',['-enc','UTF-8',resolve(pdfPath),'-'],{env,windowsHide:true,timeout:120000,maxBuffer:8*1024*1024});await writeFile(pdfPath+'.txt',r.stdout);return {status:'completed',text:r.stdout};}catch(e){return {status:'blocked',reason:e.message,stderr:e.stderr??'',text:null};}
 };
}
