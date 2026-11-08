/** Vite 开发入口的静态链接：沿用测试的 resolve/load/transform 桩，省去产物生成与压缩。 */
import {readFile,stat} from 'node:fs/promises';
import {resolve,dirname,relative,isAbsolute,extname} from 'node:path';
const slash=s=>s.replaceAll('\\','/');
const hook=(plugin,name)=>typeof plugin[name]==='function'?plugin[name]:plugin[name]?.handler;
export async function linkVite({build,root,entry,virtual,options,inject}){
 const plugins=(await Promise.all([options.plugins??[]].flat(Infinity))).filter(Boolean).filter(p=>!/^vite:react-(?:babel|refresh)$/.test(p.name));
 plugins.sort((a,b)=>(a.enforce==='pre'?-1:a.enforce==='post'?1:0)-(b.enforce==='pre'?-1:b.enforce==='post'?1:0));
 const transforms=plugins.filter(p=>hook(p,'transform'));
 const aliases=Array.isArray(options.resolve?.alias)?options.resolve.alias:Object.entries(options.resolve?.alias??{}).map(([find,replacement])=>({find,replacement}));
 const sources=new Map(),directories=new Map();
 const existingDirectory=async path=>{if(!directories.has(path))directories.set(path,(async()=>{let dir=path;while(!(await stat(dir).catch(()=>undefined))?.isDirectory()){const parent=dirname(dir);if(parent===dir)return root;dir=parent;}return dir;})());return directories.get(path);};
 const adapter={name:'momo-qa-vite-link',setup(b){
  b.onResolve({filter:/.*/},async args=>{
   if(args.pluginData?.momoDefault)return;
   let id=args.path;
   for(const {find,replacement}of aliases)if(typeof find==='string'?id===find||id.startsWith(find+'/'):find.test(id)){id=typeof find==='string'?replacement+id.slice(find.length):id.replace(find,replacement);break;}
   for(const plugin of plugins){const fn=hook(plugin,'resolveId');if(!fn)continue;const result=await fn.call({resolve:async(name,importer)=>{const r=await b.resolve(name,{resolveDir:dirname(importer??entry),kind:'import-statement',pluginData:{momoDefault:true}});return r.errors.length?null:{id:r.path};}},id,args.importer||undefined,{ssr:false,isEntry:args.kind==='entry-point'});if(result){if(typeof result==='object'&&result.external)return {path:result.id,external:true};id=typeof result==='string'?result:result.id;break;}}
   if(id.startsWith('/')&&!id.startsWith('//')&&!id.startsWith('/@fs/'))id=resolve(root,'.'+id);
   if(id.startsWith('/@fs/'))id=id.slice(5);
   const path=slash(isAbsolute(id)?id:id.startsWith('.')?resolve(args.resolveDir||root,id):id);
   if(virtual.has(path)||id.startsWith('\0'))return {path,namespace:'momo-vite'};
   const raw=id.endsWith('?raw'),query=id.includes('?')?id.slice(id.indexOf('?')):'',clean=query?id.slice(0,id.indexOf('?')):id;
   if(raw){const file=isAbsolute(clean)?clean:resolve(args.resolveDir||root,clean);return {path:slash(file)+'?raw',namespace:'momo-vite'};}
   const candidate=clean.startsWith('.')?slash(resolve(args.resolveDir||root,clean)):isAbsolute(clean)?slash(clean):clean;
   const result=await b.resolve(candidate,{resolveDir:await existingDirectory(args.resolveDir||root),namespace:'file',kind:args.kind,pluginData:{momoDefault:true}});
   if(result.errors.length)return {errors:result.errors};if(result.external)return {path:result.path,external:true};
   return {path:slash(result.path)+query,namespace:'momo-vite'};
  });
  b.onLoad({filter:/.*/,namespace:'momo-vite'},async args=>{
   const raw=args.path.endsWith('?raw'),path=args.path.split('?')[0];let code=virtual.get(args.path);
   if(code===undefined)for(const plugin of plugins){const fn=hook(plugin,'load');if(!fn)continue;const loaded=await fn.call({},args.path,{ssr:false});if(loaded!=null){code=typeof loaded==='string'?loaded:loaded.code;break;}}
   code??=await readFile(path,'utf8');
   if(raw)return {contents:code,loader:'text',resolveDir:dirname(path)};
   if(inject&&slash(relative(root,path))===inject.path)code+='\n'+inject.source;
   for(const plugin of transforms){const transformed=await hook(plugin,'transform').call({},code,args.path,{ssr:false});if(transformed!=null)code=typeof transformed==='string'?transformed:transformed.code;}
   // 浏览器的 Worker 入口也链接一次；仍不执行其代码。
   const workers=[];for(const match of code.matchAll(/new\s+(?:Shared)?Worker\s*\(\s*new\s+URL\s*\(\s*["']([^"']+)["']\s*,\s*import\.meta\.url/g)){const file=resolve(dirname(path),match[1]);if((await stat(file).catch(()=>undefined))?.isFile())workers.push(file);}
   if(workers.length)code+='\n'+workers.map(file=>'import '+JSON.stringify(slash(file))+';').join('\n');
   sources.set(args.path,code);
   const extension=extname(path),loader=extension==='.tsx'?'tsx':extension==='.ts'?'ts':extension==='.jsx'?'jsx':extension==='.json'?'json':extension==='.css'?'empty':extension==='.md'?'text':'js';
   return {contents:code,loader,resolveDir:dirname(path)};
  });
 }};
 const result=await build({absWorkingDir:root,entryPoints:[entry],bundle:true,write:false,metafile:true,format:'esm',platform:'browser',jsx:options.esbuild?.jsx??'automatic',define:{'import.meta.env.DEV':'true','import.meta.env.PROD':'false','import.meta.env.MODE':'"development"'},plugins:[adapter],logLevel:'silent'});
 return {result,files:[...sources.keys()]};
}
