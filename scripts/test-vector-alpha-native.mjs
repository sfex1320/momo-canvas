import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createCanvas,loadImage,backend} from './test-vector-alpha.mjs';
const dir=path.resolve(process.env.MOMO_QA_EVIDENCE??"work/build-cache/qa/test-vector-alpha-native"),hash=b=>createHash('sha256').update(b).digest('hex');
const rows=[];
for(const [name,file] of [['duck','work/build-cache/vector-samples/duck-2880.png'],['board-1','转矢量测试/画板 1.png'],['board-2','转矢量测试/画板 2.png'],['board-3','转矢量测试/画板 3.png']]){
 const bytes=await fs.readFile(file),image=await loadImage(bytes),canvas=createCanvas(192,192),ctx=canvas.getContext('2d');ctx.drawImage(image,0,0,192,192);await fs.writeFile(path.join(dir,name+'.png'),canvas.toBuffer('image/png'));
 const p=await backend.decode(bytes);let clear=0,semi=0,opaque=0;for(let i=3;i<p.rgba.length;i+=4){if(p.rgba[i]===0)clear++;else if(p.rgba[i]===255)opaque++;else semi++;}rows.push({source:file,sha256:hash(bytes),width:p.width,height:p.height,clear,semi,opaque});
}
await fs.writeFile(path.join(dir,'source-hashes.json'),JSON.stringify(rows,null,2));
const {loadCore,build}=await import('./vector-structured-test-utils.mjs');const core=await loadCore();const bundled=await build({entryPoints:['src/core/vectorRebuild/outputBackground.ts'],bundle:true,write:false,format:'esm'});const background=await import('data:text/javascript;base64,'+Buffer.from(bundled.outputFiles[0].text).toString('base64'));
const results=[];
for(const name of ['white-art-transparent','white-opaque','duck','board-1','board-2','board-3']){
 const input=path.join(dir,name+'.png'),before=hash(await fs.readFile(input)),source=await backend.decode(await fs.readFile(input));
 for(const engine of ['structured-redraw']){
  const base=path.join(dir,name+'-'+engine),svgPath=base+'.svg';
  if(engine==='structured-redraw'){const res=await core.structuredRedraw({...source,options:{tolerance:1}},backend);await fs.writeFile(svgPath,res.svg);}
  const raw=await fs.readFile(svgPath,'utf8'),svg=background.fillVectorOutputBackground(raw,source.width,source.height);if(raw!==svg)await fs.writeFile(base+'-raw-engine.svg',raw);await fs.writeFile(svgPath,svg);assert.ok(!svg.includes('fill-opacity="0"'));const result=await backend.renderToPixels(svg,source.width,source.height),image=await loadImage(Buffer.from(svg)),canvas=createCanvas(source.width,source.height);canvas.getContext('2d').drawImage(image,0,0);await fs.writeFile(base+'.png',canvas.toBuffer('image/png'));
  const at=(x,y)=>Array.from(result.rgba.slice((y*source.width+x)*4,(y*source.width+x)*4+4));
  const row={name,engine,inputUnchanged:hash(await fs.readFile(input))===before,corner:at(2,2),white:at(32,32),edgeWhite:at(65,6),hole:at(58,60)};results.push(row);
  assert.ok(row.inputUnchanged);if(name==='white-art-transparent'){assert.equal(row.corner[3],0);assert.equal(row.hole[3],0);assert.ok(row.white.every(v=>v>240));assert.ok(row.edgeWhite.every(v=>v>240));}if(name==='white-opaque')assert.equal(row.corner[3],255);
  let clearSamples=0,paintedClearSamples=0;for(let y=4;y<source.height-4;y+=5)for(let x=4;x<source.width-4;x+=5){let clear=true;for(let dy=-3;dy<=3;dy++)for(let dx=-3;dx<=3;dx++)if(source.rgba[((y+dy)*source.width+x+dx)*4+3]!==0)clear=false;if(clear){clearSamples++;if(result.rgba[(y*source.width+x)*4+3]!==0)paintedClearSamples++;}}
  Object.assign(row,{clearSamples,paintedClearSamples});assert.equal(paintedClearSamples,0,name+' '+engine+'透明内部不得生成填充');
  console.log('PASS',name,engine);
 }
}
for(const r of rows)assert.equal(hash(await fs.readFile(r.source)),r.sha256);
await fs.writeFile(path.join(dir,'native-results.json'),JSON.stringify(results,null,2));
