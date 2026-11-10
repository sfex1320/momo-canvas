import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {join,resolve} from 'node:path';
import {mkdir,writeFile} from 'node:fs/promises';
const require=createRequire(import.meta.url),{createCanvas,loadImage}=require(join(process.env.MOMO_QA_NODE_MODULES,'@napi-rs/canvas'));
const {build}=createRequire(require.resolve('vite/package.json'))('esbuild'),{initializeCanvas,readPsd}=require('ag-psd');
initializeCanvas(createCanvas,undefined,(w,h)=>createCanvas(w,h).getContext('2d').createImageData(w,h));
const b=await build({entryPoints:['src/core/poster/export.ts'],bundle:true,platform:'node',format:'cjs',packages:'external',write:false});
await mkdir((process.env.MOMO_QA_CACHE??'work/build-cache/qa/test-poster-product-psd')+"/",{recursive:true});const file=resolve((process.env.MOMO_QA_CACHE??'work/build-cache/qa/test-poster-product-psd')+"/product-psd.cjs");await writeFile(file,b.outputFiles[0].contents);const api=require(file);
const image=(color,x)=>{const c=createCanvas(64,64),ctx=c.getContext('2d');ctx.fillStyle=color;ctx.fillRect(x,8,24,44);return c.toDataURL();};
// 两产品图层交错，柔和半透明投影/光晕不能因归组而重排或重复叠加。
const layers=[
 {id:'bg',role:'background',src:image('#eee',0)},
 {id:'shadow',role:'decoration',productId:'a',src:image('rgba(0,0,0,.2)',10)},
 {id:'b',role:'subject',src:image('#85c',25)},
 {id:'a',role:'subject',src:image('#d85',15)},
 {id:'ribbon',role:'decoration',productId:'b',src:image('rgba(0,255,0,.4)',30)},
 {id:'glow',role:'decoration',productId:'a',src:image('rgba(255,255,0,.3)',5)},
].map((l,i)=>({...l,name:l.id,zIndex:i,box:[0,0,1,1],visible:true}));
const job={outputSize:{width:64,height:64},sourceSize:{width:64,height:64},layers,texts:[]};
const renderer={createCanvas,loadImage,hasFont:()=>false};
const original=await api.renderPosterComposite({...job,layers:layers.map(({productId,...l})=>l)},renderer);
const linked=await api.renderPosterComposite(job,renderer);
assert.deepEqual(linked.getContext('2d').getImageData(0,0,64,64).data,original.getContext('2d').getImageData(0,0,64,64).data,'链接不得改变合成像素');
for(const preserveSourceAlpha of [false,true]){
 const bytes=await api.buildPosterPsd({...job,preserveSourceAlpha,sourceSrc:image('rgba(0,0,0,.5)',0)},'',300,renderer);
 const psd=readPsd(bytes,{skipCompositeImageData:true,skipLayerImageData:true,skipThumbnail:true});
 const read=preserveSourceAlpha?psd.children[0].children:psd.children;
 assert.deepEqual(read.map(l=>l.name),layers.map(l=>l.name));
 assert.equal(read[1].linkGroup,read[3].linkGroup);assert.equal(read[3].linkGroup,read[5].linkGroup);
 assert.equal(read[2].linkGroup,read[4].linkGroup);assert.notEqual(read[2].linkGroup,read[3].linkGroup);
 assert.equal(read[0].linkGroup,0);assert.equal(read[3].linkGroupEnabled,true);
 const dir=process.env.MOMO_QA_EVIDENCE??'work/build-cache/qa/test-poster-product-psd';
 await mkdir(dir,{recursive:true});
 await writeFile(`${dir}/${preserveSourceAlpha?'transparent':'opaque'}.psd`,bytes);
}
await assert.rejects(()=>api.buildPosterPsd({...job,layers:layers.map(l=>l.id==='shadow'?{...l,productId:'missing'}:l)},'',300,renderer),/产品归属/);
console.log('通过：真实 PSD 链接回读、两个产品交错层序、Alpha 组内链接、合成像素逐字节一致及无效归属拦截');
