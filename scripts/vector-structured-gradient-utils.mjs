/** 从固定 Git 基线构建只读对照包，首次运行无需预先准备文件。 */
import fs from 'node:fs/promises';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {build} from './vector-structured-test-utils.mjs';
export const cache=path.resolve(process.env.MOMO_QA_CACHE??'work/build-cache/p12-vgrad');
export async function ensureBaseline(){
 const file=path.join(cache,'baseline-core-a6164d37.mjs');await fs.mkdir(cache,{recursive:true});
 try{await fs.access(file);return file;}catch{}
 const result=await build({stdin:{contents:"export {structuredRedraw} from './src/core/vectorRebuild/structured/pipeline';",resolveDir:process.cwd()},bundle:true,write:false,format:'esm',platform:'browser',plugins:[{name:'固定基线',setup(b){b.onLoad({filter:/\.tsx?$/},args=>{
  const relative=path.relative(process.cwd(),args.path).replaceAll('\\','/');if(!relative.startsWith('src/'))return;
  return {loader:relative.endsWith('tsx')?'tsx':'ts',contents:execFileSync('git',['show',`a6164d37cc15222904dce216401e941adec8d150:${relative}`],{encoding:'utf8',maxBuffer:10*1024*1024})};
 });}}]});
 await fs.writeFile(file,result.outputFiles[0].text);return file;
}
export function fixture(kind='linear',noise=0,letter=false,w=96,h=96){
 const rgba=new Uint8ClampedArray(w*h*4);
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  const t=kind==='radial'?Math.min(1,Math.hypot(x+.5-w*.43,y+.5-h*.47)/(w*.8)):(x+.5)/w;
  const ink=letter&&x>=24&&x<72&&y>=18&&y<78&&(x<30||x>=66||y<24||y>=72||y>=45&&y<51),c=ink?[35,26,25]:[248-80*t,209-110*t,138-60*t];
  for(let j=0;j<3;j++)rgba[(y*w+x)*4+j]=Math.round(c[j]+(ink?0:noise*Math.sin(x*71+y*131+j*13)));
  rgba[(y*w+x)*4+3]=255;
 }
 return {rgba,width:w,height:h};
}
