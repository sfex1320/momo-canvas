import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {join,resolve} from 'node:path';
const require=createRequire(import.meta.url),{createCanvas,loadImage}=require(join(process.env.MOMO_QA_NODE_MODULES,'@napi-rs/canvas'));
const {build}=createRequire(require.resolve('vite/package.json'))('esbuild');
const bundled=await build({stdin:{contents:"export * from './src/core/poster/products';export * from './src/core/poster/export'",resolveDir:process.cwd()},bundle:true,platform:'node',format:'cjs',packages:'external',write:false});
await mkdir('node_modules/.cache/poster-qa',{recursive:true});const file=resolve('node_modules/.cache/poster-qa/product-movement.cjs');await writeFile(file,bundled.outputFiles[0].contents);const api=require(file);
const root='.codex/poster-five-products-20260926',out='docs/qa/poster-rebuild/five-products-20260926';
const read=async p=>JSON.parse(await readFile(p,'utf8')),cases=await read(join(root,'cases.json')),rows=[];
for(const c of cases){
 const plan=await read(join(root,c.id,'plan.json')),links=api.productLinkNumbers(plan);assert.deepEqual(api.productLinkErrors(plan),[]);
 const layers=plan.map((l,i)=>({...l,src:resolve(root,c.id,`ming-${i}.png`),box:[0,0,1,1],visible:true,zIndex:plan.length-i-1}));
 const moved=api.moveProductLayers(layers,'product',-.06,-.04);
 for(const [i,l]of layers.entries())assert.deepEqual(moved[i].box,l.id==='product'||l.productId==='product'?[-.06,-.04,1,1]:l.box);
 const job={layers:moved,texts:[],sourceSize:{width:c.width,height:c.height},outputSize:{width:c.width,height:c.height}};
 const canvas=await api.renderPosterComposite(job,{createCanvas,loadImage,hasFont:()=>false});await writeFile(join(out,c.id,'moved-product.png'),canvas.toBuffer('image/png'));
 const group=await api.renderPosterComposite({...job,layers:layers.filter(l=>l.id==='product'||l.productId==='product')},{createCanvas,loadImage,hasFont:()=>false});await writeFile(join(out,c.id,'product-only.png'),group.toBuffer('image/png'));
 rows.push({id:c.id,associated:plan.filter(l=>l.productId).map(l=>l.id),links:Object.fromEntries(links),deltaOutputPixels:{x:-.06*c.width,y:-.04*c.height},allAssociatedMoved:true,backgroundAndTextStayed:true,note:'生产联动与合成测试；若背景/文字层夹带产品或效果，残留会原地留下，不能因此判整张通过'});
}
await writeFile(join(out,'movement-check.json'),JSON.stringify(rows,null,2));console.log('通过：5 张真实拆层素材的生产位置联动及合成；像素分离质量另判');
