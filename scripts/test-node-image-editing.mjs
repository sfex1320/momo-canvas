import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
const require=createRequire(import.meta.url),{build}=createRequire(require.resolve('vite/package.json'))('esbuild');
const bundle=await build({stdin:{contents:'export * from "./src/core/nodeImages";export * from "./src/core/nodePreview";',resolveDir:process.cwd()},bundle:true,platform:'node',format:'cjs',write:false});
await mkdir((process.env.MOMO_QA_CACHE??'work/build-cache/qa/test-node-image-editing')+"/",{recursive:true});
const file=resolve((process.env.MOMO_QA_CACHE??'work/build-cache/qa/test-node-image-editing')+"/check.cjs");await writeFile(file,bundle.outputFiles[0].contents);
const {nodeMainImage,nodePreviewMedia,canvasReferenceImages}=require(file);
const cases=[
 ['comfy',{results:['山河同月.png'],picked:0}],
 ['comfy',{results:['山河同月.png'],picked:5}],
 ['comfy',{results:[undefined,23,'海报.png'],picked:0}],
 ['imageGen',{results:['第一张.png','当前图.png'],picked:1}],
 ['enhanceLocal',{result:'高清海报.png'}],
 ['ecomImage',{result:'长海报.png'}],
 ['image',{src:'原图.png'}],
];
for(const [type,data] of cases){
 const node={id:type,type,position:{x:0,y:0},data},shown=nodePreviewMedia(node);
 assert.equal(nodeMainImage(node),shown?.kind==='image'?shown.src:undefined,`${type} 显示图片与元素/编辑入口同源，picked=${data.picked}`);
 assert.deepEqual(canvasReferenceImages([node],[node]),[shown.src],`${type} 送图同序`);
}
for(const node of [{type:'comfy',data:{results:[],videoResults:['视频.mp4']}},{type:'prompt',data:{results:['文字不能当图']}},{type:'comfy',data:{results:[],textOut:'只有说明'}},{type:'image',data:{src:''}}])assert.equal(nodeMainImage(node),undefined,'无真实图片的节点保持无图');
assert.equal(nodeMainImage(undefined),undefined);
assert.equal(nodePreviewMedia({type:'comfy',data:{results:[],videoResults:['第一段.mp4','当前段.mp4'],picked:1}})?.src,'当前段.mp4','ComfyUI 视频预览也遵循当前选中结果');
console.log('通过：ComfyUI 海报、陈旧选图、损坏首项、当前选图、高清/长图及非图输出的展示/编辑/引用一致。');
