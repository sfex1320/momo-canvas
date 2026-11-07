import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createHash} from 'node:crypto';
import {loadCore,build} from './vector-structured-test-utils.mjs';
const req=createRequire(import.meta.url),dir=path.resolve(process.env.MOMO_QA_EVIDENCE??'docs/qa/vector-slim-20261103/vector-alpha');
await fs.mkdir(dir,{recursive:true});
const pkg=(await fs.readdir('node_modules/.pnpm')).find(n=>/^@napi-rs\+canvas@1\./.test(n));
export const {createCanvas,loadImage,Path2D}=req(path.resolve('node_modules/.pnpm',pkg,'node_modules/@napi-rs/canvas'));
export const backend={async decode(bytes){const image=await loadImage(Buffer.from(bytes)),canvas=createCanvas(image.width,image.height),ctx=canvas.getContext('2d');ctx.drawImage(image,0,0);return {width:image.width,height:image.height,rgba:ctx.getImageData(0,0,image.width,image.height).data};},async renderToPixels(svg,w,h){return this.decode(Buffer.from(svg));}};
const core=await loadCore();
const rows=[],hash=b=>createHash('sha256').update(b).digest('hex');
const canvas=createCanvas(96,96),ctx=canvas.getContext('2d');
ctx.fillStyle='#111111';ctx.fillRect(16,16,64,64);ctx.fillStyle='#ffffff';ctx.fillRect(24,24,20,20);ctx.fillRect(58,2,20,10);ctx.fillStyle='#ffe000';ctx.fillRect(48,24,24,20);ctx.clearRect(52,54,12,12);
const transparent=canvas.toBuffer('image/png');
ctx.globalCompositeOperation='destination-over';ctx.fillStyle='#ffffff';ctx.fillRect(0,0,96,96);
const opaque=canvas.toBuffer('image/png');
for(const [name,bytes] of [['white-art-transparent',transparent],['white-opaque',opaque]]){
 await fs.writeFile(path.join(dir,name+'.png'),bytes);
 const pixels=await backend.decode(bytes),before=hash(pixels.rgba);
 const result=await core.structuredRedraw({...pixels,options:{tolerance:1}},backend);
 await fs.writeFile(path.join(dir,name+'-structured.svg'),result.svg);
 const output=await backend.renderToPixels(result.svg,96,96);
 const preview=createCanvas(96,96);preview.getContext('2d').putImageData(new (req(path.resolve('node_modules/.pnpm',pkg,'node_modules/@napi-rs/canvas')).ImageData)(output.rgba,96,96),0,0);await fs.writeFile(path.join(dir,name+'-structured.png'),preview.toBuffer('image/png'));
 const at=(x,y)=>Array.from(output.rgba.slice((y*96+x)*4,(y*96+x)*4+4));
 rows.push({name,inputHash:hash(bytes),pixelsUnchanged:hash(pixels.rgba)===before,corner:at(2,2),white:at(32,32),edgeWhite:at(65,6),hole:at(58,60),paper:result.svg.includes('id="paper"'),core:result.metrics.core});
}
await fs.writeFile(path.join(dir,process.env.VECTOR_ALPHA_BASELINE?'reproduction.json':'structured-results.json'),JSON.stringify(rows,null,2));
assert.equal(rows[0].corner[3],0,'透明背景不能变成白色');assert.equal(rows[0].hole[3],0,'内部透明孔洞不能填充');assert.ok(rows[0].white.every(v=>v>240),'白图案必须保留');assert.ok(rows[0].edgeWhite.every(v=>v>240),'接触画板边缘的白色图案必须保留');assert.equal(rows[0].paper,false);assert.equal(rows[1].corner[3],255);assert.ok(rows.every(r=>r.pixelsUnchanged));
console.log('PASS 结构化透明、孔洞、白图案、边缘白、白底及输入像素安全');

// 隐藏RGB和抗锯齿Alpha不能增加白色或污染核心分母。
const aa=new Uint8ClampedArray(32*32*4);for(let i=0;i<32*32;i++)aa.set([255,255,255,0],i*4);for(let y=8;y<24;y++)for(let x=8;x<24;x++)aa.set([0,0,0,x===8?80:x===9?160:255],(y*32+x)*4);
const purified=core.purify(aa,32,32);assert.equal(purified.labels[0],-1);assert.equal(purified.palette.length,1);assert.equal(purified.palette[0].hex,'#000000');assert.equal(purified.labels[8*32+8],-1);assert.ok(Math.abs(purified.coverages[0][8*32+9]-160/255)<1e-6);
const metrics=core.coreBlackMetrics(purified.labels,aa,purified.palette,0,32,32);assert.equal(metrics.coreColorPixels,0);assert.equal(metrics.coreMissingBlackPixels,0);
console.log('PASS 半透明黑边不增白色，透明像素不计核心白色/漏黑');

const backgroundBundle=await build({entryPoints:['src/core/vectorRebuild/outputBackground.ts'],bundle:true,write:false,format:'esm'});
const {fillVectorOutputBackground}=await import('data:text/javascript;base64,'+Buffer.from(backgroundBundle.outputFiles[0].text).toString('base64'));
const zero='<svg><path fill="#ffffff" fill-opacity="0" d="M0 0H32V32Z"/><path fill="#ffffff" fill-opacity="0.5" d="M4 4H8V8Z"/></svg>';
const clean=fillVectorOutputBackground(zero,32,32);assert.equal((clean.match(/<path/g)||[]).length,1);assert.match(clean,/fill-opacity="0.5"/);
const stroke='<svg stroke="#ffffff"><path fill-opacity="0" d="M0 0H10"/></svg>';assert.equal(fillVectorOutputBackground(stroke,32,32),stroke,'继承的可见描边不能因填充透明而删除');
console.log('PASS 仅清理零Alpha填充，保留半透明和继承描边');
