/** 只抽取工作区现有 Rust 转换函数到 G 盘测试壳；不修改产品 Rust、不启动桌面宿主。 */
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {cargoEnvArgs} from './qa/p13-cargo-options.mjs';
const exec=promisify(execFile),dir=resolve(process.env.MOMO_QA_NATIVE_PDF_CACHE??'work/build-cache/p12-group/native-pdf');
export async function prepareNativePdf(){
 // W11 的转换器返回警告并写 PDF 图层；直接复用同源完整导出壳，避免旧函数截取遗漏依赖。
 const {prepareNativePdf:prepare,cache}=await import('./p13-pdf-native.mjs');
 const {manifest}=await prepare(),native=join(cache,'native'),target=resolve(process.env.CARGO_TARGET_DIR??join(cache,'native-target'));
 await writeFile(join(native,'src/main.rs'),'fn main(){let a:Vec<String>=std::env::args().collect();p13_native_pdf::parts_vector_pdf_from_path(&a[1],&a[2],400./300.*25.4,240./300.*25.4,true,true).unwrap();}');
 const built=await exec('cargo',['build',...cargoEnvArgs(process.env.TEMP??cache),'--offline','--manifest-path',manifest,'--target-dir',target],{cwd:process.cwd(),env:{...process.env,CARGO_TARGET_DIR:target},maxBuffer:8*1024*1024});
 await writeFile(join(cache,'build.log'),built.stdout+built.stderr);return join(target,'debug/p13-native-pdf.exe');
}
export async function nativePdf(svgPath,pdfPath){
 const exe=await prepareNativePdf();await exec(exe,[resolve(svgPath),resolve(pdfPath)],{cwd:dir});
 const {stdout}=await exec('pdftotext',['-enc','UTF-8',resolve(pdfPath),'-']);return stdout;
}
export async function nativeTiff(rgba,layerInfo,outPath){
 await mkdir(dir,{recursive:true});const source=await readFile('src-tauri/src/layer_export.rs','utf8'),functions=source.slice(source.indexOf('fn validate_photoshop_size('),source.indexOf('/// 先完成同目录临时文件'));
 const input=join(dir,'composite.rgba'),layers=join(dir,'layers.bin'),main=join(dir,'tiff.rs'),exe=join(resolve(process.env.CARGO_TARGET_DIR??dir),'p12-tiff.exe');
 await mkdir(resolve(process.env.CARGO_TARGET_DIR??dir),{recursive:true});
 await writeFile(input,rgba);await writeFile(layers,layerInfo);await writeFile(main,`type SResult<T>=Result<T,String>;\n${functions}\nfn main(){let a:Vec<String>=std::env::args().collect();let rgba=std::fs::read(&a[1]).unwrap();let layers=std::fs::read(&a[2]).unwrap();let tiff=photoshop_tiff_bytes(&rgba,400,240,300,&layers).unwrap();std::fs::write(&a[3],tiff).unwrap();}`);
 await exec('rustc',['--edition=2021',main,'-o',exe],{cwd:dir});await exec(exe,[input,layers,resolve(outPath)],{cwd:dir});return readFile(outPath);
}
if(process.argv.includes('--build'))console.log(await prepareNativePdf());
