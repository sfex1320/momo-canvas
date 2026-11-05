/** 原生 ESM 不解析项目的无扩展名 TS 导入；沿用项目 esbuild 加载真实文字函数。 */
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),{build}=createRequire(require.resolve('vite/package.json'))('esbuild');
export async function posterTextRuntime(names){
 const bundle=await build({stdin:{contents:`export {${names.join(',')}} from './src/core/poster/textLayout.ts';`,resolveDir:process.cwd(),loader:'ts'},bundle:true,platform:'node',format:'cjs',write:false,plugins:[{name:'隔离像素解码边界',setup(b){b.onResolve({filter:/maskCanvas$/},()=>({path:'decode',namespace:'poster-text-test'}));b.onLoad({filter:/.*/,namespace:'poster-text-test'},()=>({contents:`export function loadImg(src){return new Promise((resolve,reject)=>{const image=new Image();image.onload=()=>resolve(image);image.onerror=reject;image.src=src;});}`,loader:'js'}));}}]});
 const module={exports:{}};new Function('module','exports','require',bundle.outputFiles[0].text)(module,module.exports,require);return module.exports;
}
