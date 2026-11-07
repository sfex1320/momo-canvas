/** V3b 开发诊断：复用只读像素/轮廓，每档独立拟合并重新栅格测量。 */
import fs from 'node:fs/promises';
import path from 'node:path';
import v8 from 'node:v8';
import {pathToFileURL} from 'node:url';
import {build,backend} from '../vector-structured-test-utils.mjs';
const cache='work/build-cache/structured-simplify';await fs.mkdir(cache,{recursive:true});
const before=process.argv.includes('--before');
const sweep=process.env.SIMPLIFY_CONFIG?JSON.parse(process.env.SIMPLIFY_CONFIG):{};
const bundle=await build({stdin:{contents:"export {layeredSvg} from './src/core/vectorRebuild/structured/render';export {coreBlackMetrics} from './src/core/vectorRebuild/structured/core';export * from './src/core/vectorRebuild/structured/refit';export * from './src/core/vectorRebuild/structured/drawing';export * from './src/core/vectorRebuild/structuredCandidate';",resolveDir:process.cwd()},bundle:true,write:false,format:'esm',platform:'node',plugins:[{name:'冻结V3或诊断参数',setup(b){b.onLoad({filter:/vectorRebuild[/\\]structured[/\\][^/\\]+\.ts$/},async a=>{
 let contents=await fs.readFile(before?path.join(cache,'before-src',path.basename(a.path)):a.path,'utf8');
 for(const [from,to] of Object.entries(sweep))contents=contents.replaceAll(from,to);
 return {loader:'ts',contents};
});}}]});
const file=path.resolve(cache,`probe-${before?'before':'after'}.mjs`);await fs.writeFile(file,bundle.outputFiles[0].text);const api=await import(pathToFileURL(file).href+'?'+Date.now());
for(const name of (process.env.SIMPLIFY_SAMPLES??'duck-192').split(',')){
 const image=await backend.decode(await fs.readFile(name.startsWith('duck')?`work/build-cache/vector-samples/${name}.png`:`转矢量测试/画板 ${name.at(-1)}.png`));
 const stateFile=`${cache}/${name}-v3.bin`;let checkpoint;
 try{if(process.argv.includes('--fresh'))throw Error('新管线');checkpoint=v8.deserialize(await fs.readFile(stateFile));}catch{const sessions=new api.StructuredRefitSessions();await sessions.run(name,{...image,options:{tolerance:1,computeDevice:'cpu'}},backend);checkpoint=sessions.checkpoint(name);if(before)await fs.writeFile(stateFile,v8.serialize(checkpoint));}
 const {state,result}=checkpoint,rows=[];
 for(const tolerance of (process.env.SIMPLIFY_TOLERANCES??'1,3,.3').split(',').map(Number)){
  const t=performance.now(),parts=api.fitDrawing(state.sources,tolerance,50);
  if(process.env.SIMPLIFY_USE_V3_VISIBLE)for(const part of parts)part.paths=part.paths.map(p=>p.description==='透明内区底色承托'?p:result.plan.parts.find(q=>q.id===part.id).paths.find(q=>q.id===p.id)??p);
  if(process.env.SIMPLIFY_USE_V3_ALPHA)for(const part of parts)part.paths=part.paths.map(p=>p.preserveAlpha?result.plan.parts.find(q=>q.id===part.id).paths.find(q=>q.id===p.id):p);
  if(process.env.SIMPLIFY_ROUND_ALPHA)for(const part of parts)part.paths=part.paths.map(p=>{
   if(!p.preserveAlpha)return p;const amount=Number(process.env.SIMPLIFY_ROUND_ALPHA),positions=p.anchors.map(a=>a.position),n=positions.length;
   const handles=positions.map((q,i)=>{const a=positions[(i+n-1)%n],b=positions[(i+1)%n],dx=b[0]-a[0],dy=b[1]-a[1],l=Math.hypot(dx,dy)||1,m=Math.min(Math.hypot(q[0]-a[0],q[1]-a[1]),Math.hypot(b[0]-q[0],b[1]-q[1]))*amount;return [dx/l*m,dy/l*m];});
   const anchors=positions.map((position,i)=>({...p.anchors[i],type:'smooth',angle:null,handleIn:position.map((v,k)=>v-handles[i][k]),handleOut:position.map((v,k)=>v+handles[i][k])})),segments=anchors.map((a,i)=>({type:'curve',p0:a.position,p1:anchors[(i+1)%n].position,c1:a.handleOut,c2:anchors[(i+1)%n].handleIn}));return {...p,anchors,segments};
  });
  if(process.env.SIMPLIFY_COLLAPSE_WHITE)for(const part of parts)if(part.paths.some(p=>p.preserveAlpha&&p.role==='base-face')){
   part.paths=part.paths.filter(p=>!(p.role==='face'&&p.color===result.plan.palette[result.plan.white].hex&&!p.preserveAlpha));
   const hidden=part.paths.filter(p=>p.role==='base-face'&&!p.preserveAlpha);part.paths=part.paths.filter(p=>!hidden.includes(p));const i=part.paths.findLastIndex(p=>p.preserveAlpha);part.paths.splice(i+1,0,...hidden);
  }
  for(const part of parts)if(part.paths.some(p=>p.preserveAlpha&&p.role==='base-face'))part.paths=part.paths.filter(p=>!(process.env.SIMPLIFY_DROP_WHITE&&p.role==='face'&&p.color===result.plan.palette[result.plan.white].hex)&&!(process.env.SIMPLIFY_DROP_UNDERLAY&&p.role==='base-face'&&!p.preserveAlpha));
  if(process.env.SIMPLIFY_RAW_BASE)for(const part of parts)for(const p of part.paths)if(p.preserveAlpha&&p.role==='base-face'){const points=state.sources.find(q=>q.id===part.id).geometries.find(q=>q.preserveAlpha&&q.role==='base-face').points;p.anchors=points.map(position=>({position,type:'corner',angle:90,handleIn:null,handleOut:null}));p.segments=points.map((p0,i)=>({type:'line',p0,p1:points[(i+1)%points.length]}));}
  const svg=api.layeredSvg({...result.plan,parts}),pixels=await backend.renderToPixels(svg,image.width,image.height);
  const core=api.coreBlackMetrics(state.sourceLabels,pixels.rgba,result.plan.palette,result.plan.black,image.width,image.height);delete core.diff;
  let white=0,black=0,alpha=0;
  for(let i=0;i<image.rgba.length;i+=4){const a=image.rgba[i+3]/255,b=pixels.rgba[i+3]/255;alpha+=Math.abs(image.rgba[i+3]-pixels.rgba[i+3]);for(let k=0;k<3;k++){white+=Math.abs(image.rgba[i+k]*a+255*(1-a)-pixels.rgba[i+k]*b-255*(1-b));black+=Math.abs(image.rgba[i+k]*a-pixels.rgba[i+k]*b);}}
  const row={name,tolerance,anchors:parts.reduce((n,p)=>n+p.paths.reduce((n,p)=>n+p.anchors.length,0),0),ms:performance.now()-t,white:white/(image.width*image.height*3),black:black/(image.width*image.height*3),alpha:alpha/(image.width*image.height),core,paths:parts.flatMap(p=>p.paths.map(q=>({part:p.id,id:q.id,role:q.role,description:q.description,preserveAlpha:q.preserveAlpha,anchors:q.anchors.length,curves:q.segments.filter(s=>s.type==='curve').length,deviation:q.deviation,sided:q.sidedDeviation})))};
  rows.push(row);await fs.writeFile(`${cache}/${name}-${before?'before':'after'}-${tolerance}.svg`,svg);console.log(JSON.stringify({...row,paths:row.paths.map(p=>[p.id,p.anchors])}));
 }
 await fs.writeFile(`${cache}/${name}-${before?'before':'after'}.json`,JSON.stringify(rows,null,2));
}
