/** 复制同一 export.rs 到隔离 Cargo 测试壳；不启动 Tauri，不更换实现，不下载依赖。 */
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {createHash} from 'node:crypto';
import {cargoEnvArgs} from './qa/p13-cargo-options.mjs';
const exec=promisify(execFile);
export const cache=resolve(process.env.MOMO_QA_NATIVE_PDF_CACHE??process.env.MOMO_QA_CACHE??'work/build-cache/p13-pdf');
/** 从产品清单读取 PDF 写入依赖，所有原生 PDF 测试壳共用。 */
export async function nativePdfManifest(name){
 const product=await readFile(new URL('../src-tauri/Cargo.toml',import.meta.url),'utf8');
 const dependencies=product.split(/^\[dependencies\][ \t]*\r?$/m)[1]?.split(/^\[/m)[0],pdfWriter=dependencies?.match(/^pdf-writer[ \t]*=[^\r\n]+/m)?.[0];
 if(!pdfWriter)throw Error('产品 Cargo.toml 缺少 pdf-writer 依赖，拒绝生成不一致的 PDF 测试壳');
 return '[package]\nname='+JSON.stringify(name)+'\nversion="0.0.0"\nedition="2021"\n[dependencies]\n'+pdfWriter+'\nsvg2pdf="=0.13.0"\nresvg="=0.45.1"\nroxmltree="=0.20.0"\nsvgtypes="=0.15.3"\nserde={version="1",features=["derive"]}\nserde_json="1"\nbase64="=0.22.1"\nimage={version="=0.25.10",default-features=false,features=["png"]}\n';
}
export async function prepareNativePdf(outputCache=cache){
 const native=join(outputCache,'native');
 await mkdir(join(native,'src'),{recursive:true});await mkdir(join(outputCache,'tmp'),{recursive:true});
 const source=await readFile('src-tauri/src/export.rs','utf8');
 const generator=`
#[cfg(test)] mod p13_samples {
 use super::*;
 #[test] #[ignore] fn export_p13_samples(){
  let manifest=std::env::var("MOMO_QA_PDF_CASES").expect("请指定 PDF 样例清单");
  let cases:serde_json::Value=serde_json::from_slice(&std::fs::read(manifest).unwrap()).unwrap();
  for case in cases.as_array().unwrap(){
   let svg=case["svg"].as_str().unwrap();let pdf=case["pdf"].as_str().unwrap();
   let result=parts_vector_pdf_from_path(svg,pdf,case["wMm"].as_f64().unwrap(),case["hMm"].as_f64().unwrap(),case["images"].as_bool().unwrap_or(true),case["text"].as_bool().unwrap_or(true));
   if let Some(expected)=case["error"].as_str(){let error=result.err().expect("应拒绝该样例");assert!(error.contains(expected),"{error}");std::fs::write(format!("{pdf}.error.txt"),error).unwrap();}
   else{result.unwrap_or_else(|e|panic!("{svg}: {e}"));}
  }
 }
}
`;
 await writeFile(join(native,'src/lib.rs'),source+generator);
 await writeFile(join(native,'build.rs'),'fn main() {}\n');
 await writeFile(join(native,'Cargo.toml'),await nativePdfManifest('p13-native-pdf'));
 await writeFile(join(native,'Cargo.lock'),await readFile('src-tauri/Cargo.lock'));
 return {manifest:join(native,'Cargo.toml'),sourceSha256:createHash('sha256').update(source).digest('hex')};
}
export async function nativeCargo(args,label,extraEnv={}){
 const {manifest,sourceSha256}=await prepareNativePdf();
 const env={...process.env,...extraEnv,TEMP:join(cache,'tmp'),TMP:join(cache,'tmp'),TMPDIR:join(cache,'tmp'),CARGO_TARGET_DIR:resolve(extraEnv.CARGO_TARGET_DIR??process.env.CARGO_TARGET_DIR??join(cache,'native-target'))};
 const command=['test',...cargoEnvArgs(env.TEMP),'--offline','--manifest-path',manifest,...args];
 try{const result=await exec('cargo',command,{cwd:process.cwd(),env,maxBuffer:16*1024*1024});await writeFile(join(cache,label+'.log'),result.stdout+result.stderr);return {exitCode:0,command,sourceSha256,log:label+'.log'};}
 catch(error){await writeFile(join(cache,label+'.log'),(error.stdout??'')+(error.stderr??''));throw error;}
}
