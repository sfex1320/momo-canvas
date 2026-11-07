/** W17：真实透明部件原尺寸后处理对比；不重新拟合两遍，不访问模型。 */
import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {loadOptimizeApi,backend,cache,out,fixtureRoot} from './vector-structure-optimize-utils.mjs';
const api=await loadOptimizeApi(),require=createRequire(path.resolve('package.json'));
const canvasDir=(await fs.readdir('node_modules/.pnpm')).find(n=>/^@napi-rs\+canvas@1\./.test(n)),{createCanvas}=require(path.resolve('node_modules/.pnpm',canvasDir,'node_modules/@napi-rs/canvas'));
const rows=[],fixtures=[{name:'balloons',label:'新春竖牌与气球组合',file:'1793975819938_oRx6gO.png'},{name:'frame',label:'共创辉煌镂空相框',file:'1793975416714_N-UCLW.png'}];
function alpha(rgba){let zero=0,partial=0,opaque=0,min=255,max=0;for(let i=3;i<rgba.length;i+=4){const a=rgba[i];min=Math.min(min,a);max=Math.max(max,a);if(!a)zero++;else if(a<255)partial++;else opaque++;}return {min,max,zero,partial,opaque,transparentShare:(zero+partial)/(rgba.length/4)};}
function whiteMae(a,b){let sum=0;for(let i=0;i<a.length;i+=4)for(let c=0;c<3;c++)sum+=Math.abs(a[i+c]*a[i+3]/255+255-a[i+3]-(b[i+c]*b[i+3]/255+255-b[i+3]));return sum/(a.length/4*3);}
async function comparison(name,images,width,height){
 const scale=Math.min(1,540/width,760/height),w=Math.round(width*scale),h=Math.round(height*scale),canvas=createCanvas(w*3,h+44),ctx=canvas.getContext('2d');
 ctx.fillStyle='#f1f1f1';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.font='16px sans-serif';ctx.fillStyle='#333333';
 for(let k=0;k<3;k++){ctx.fillStyle='#333333';ctx.fillText(['原始透明图','关闭优化','自动优化'][k],k*w+12,28);for(let y=44;y<h+44;y+=12)for(let x=0;x<w;x+=12){ctx.fillStyle=((Math.floor(x/12)+Math.floor((y-44)/12))%2)?'#d9d9d9':'#f4f4f4';ctx.fillRect(k*w+x,y,Math.min(12,w-x),Math.min(12,h+44-y));}
  const layer=createCanvas(width,height),lc=layer.getContext('2d'),data=lc.createImageData(width,height);data.data.set(images[k]);lc.putImageData(data,0,0);ctx.drawImage(layer,k*w,44,w,h);
 }await fs.writeFile(path.join(out,name+'-alpha-comparison.png'),canvas.toBuffer('image/png'));
}
for(const f of fixtures){
 const input=await backend.decode(await fs.readFile(path.resolve(fixtureRoot,'real-20261106/assets',f.file))),stats=alpha(input.rgba);
 assert.ok(stats.zero>0&&stats.max>0,'必须先确认源图包含真实 Alpha');
 if(process.argv.includes('--previews-only')){const a=(await backend.renderToPixels(await fs.readFile(path.join(cache,f.name+'-before.svg'),'utf8'),input.width,input.height)).rgba,b=(await backend.renderToPixels(await fs.readFile(path.join(cache,f.name+'-after.svg'),'utf8'),input.width,input.height)).rgba;await comparison(f.name,[input.rgba,a,b],input.width,input.height);continue;}
 const options={tolerance:1,colorCount:8,gradient:'auto',layering:'stacked',structureOptimize:'off'},row={...f,width:input.width,height:input.height,alpha:stats,options};rows.push(row);
 await fs.writeFile(path.join(out,'alpha-real-results.json'),JSON.stringify({rows},null,2));console.log('开始真实透明件',JSON.stringify(row));
 const before=await api.structuredRedraw({...input,options},backend),after=await api.optimizeStructure(before,[],{...input,options:{...options,structureOptimize:'auto'}},backend);
 const measure=r=>({objects:api.svgStructure(r.svg).paths,anchors:api.svgStructure(r.svg).anchors,mae:r.metrics.color.maeRGB});
 row.before=measure(before);row.after=measure(after);row.optimization={...after.optimization,alternate:{...after.optimization.alternate,data:'省略正文'}};
 const a=(await backend.renderToPixels(before.svg,input.width,input.height)).rgba,b=(await backend.renderToPixels(after.svg,input.width,input.height)).rgba;
 row.optimizationMae=whiteMae(a,b);row.afterAlpha=alpha(b);row.gates={noFailure:!after.optimization.failure,mae:row.after.mae<=row.before.mae+1};
 await comparison(f.name,[input.rgba,a,b],input.width,input.height);
 await fs.writeFile(path.join(cache,f.name+'-before.svg'),before.svg);await fs.writeFile(path.join(cache,f.name+'-after.svg'),after.svg);
 await fs.writeFile(path.join(out,'alpha-real-results.json'),JSON.stringify({rows},null,2));console.log('完成真实透明件',JSON.stringify(row));
 assert.ok(Object.values(row.gates).every(Boolean),'真实透明件后处理必须成功且不放宽 MAE 守门');
}
