/** 只抽取工作区现有 Rust 转换函数到 G 盘测试壳；不修改产品 Rust、不启动桌面宿主。 */
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
const exec=promisify(execFile),dir=resolve(process.env.MOMO_QA_NATIVE_PDF_CACHE??'work/build-cache/p12-group/native-pdf');
export async function prepareNativePdf(){
 await mkdir(join(dir,'src'),{recursive:true});await mkdir(join(dir,'.cargo'),{recursive:true});
 const source=await readFile('src-tauri/src/export.rs','utf8');
 const functions=source.slice(source.indexOf('fn reject_unverified_live_text('),source.indexOf('/// 大SVG经临时文件传入'));
 await writeFile(join(dir,'src/main.rs'),`#![allow(dead_code)]\ntype SResult<T>=Result<T,String>;struct ExportResult{path:String,bytes:usize,format:String}\n${functions}\nfn main(){let a:Vec<String>=std::env::args().collect();let svg=std::fs::read_to_string(&a[1]).unwrap();let bytes=pdf_bytes_from_svg(&svg,400./300.*25.4,240./300.*25.4,true,true).unwrap();std::fs::write(&a[2],bytes).unwrap();}`);
 await writeFile(join(dir,'Cargo.toml'),'[package]\nname="p12-native-pdf"\nversion="0.0.0"\nedition="2021"\n[dependencies]\nsvg2pdf="=0.13.0"\nroxmltree="=0.20.0"\nsvgtypes="=0.15.3"\n');
 const temp=resolve(process.env.TEMP??'work/build-cache/p12-group').replaceAll('\\','/');
 await writeFile(join(dir,'.cargo/config.toml'),`[build]\ntarget-dir="${dir.replaceAll('\\','/')}/target"\n[env]\nTEMP={value="${temp}",force=true}\nTMP={value="${temp}",force=true}\nTMPDIR={value="${temp}",force=true}\n`);
 const build=await exec('cargo',['build','--offline','--target-dir',join(dir,'target')],{cwd:dir,env:{...process.env,TEMP:temp,TMP:temp,TMPDIR:temp,CARGO_TARGET_DIR:join(dir,'target')},maxBuffer:8*1024*1024});
 await writeFile(join(dir,'build.log'),build.stdout+build.stderr);return join(dir,'target/debug/p12-native-pdf.exe');
}
export async function nativePdf(svgPath,pdfPath){
 const exe=await prepareNativePdf();await exec(exe,[resolve(svgPath),resolve(pdfPath)],{cwd:dir});
 const {stdout}=await exec('pdftotext',['-enc','UTF-8',resolve(pdfPath),'-']);return stdout;
}
export async function nativeTiff(rgba,layerInfo,outPath){
 await mkdir(dir,{recursive:true});const source=await readFile('src-tauri/src/layer_export.rs','utf8'),functions=source.slice(source.indexOf('fn validate_photoshop_size('),source.indexOf('/// 先完成同目录临时文件'));
 const input=join(dir,'composite.rgba'),layers=join(dir,'layers.bin'),main=join(dir,'tiff.rs'),exe=join(dir,'p12-tiff.exe');
 await writeFile(input,rgba);await writeFile(layers,layerInfo);await writeFile(main,`type SResult<T>=Result<T,String>;\n${functions}\nfn main(){let a:Vec<String>=std::env::args().collect();let rgba=std::fs::read(&a[1]).unwrap();let layers=std::fs::read(&a[2]).unwrap();let tiff=photoshop_tiff_bytes(&rgba,400,240,300,&layers).unwrap();std::fs::write(&a[3],tiff).unwrap();}`);
 await exec('rustc',['--edition=2021',main,'-o',exe],{cwd:dir});await exec(exe,[input,layers,resolve(outPath)],{cwd:dir});return readFile(outPath);
}
if(process.argv.includes('--build'))console.log(await prepareNativePdf());
