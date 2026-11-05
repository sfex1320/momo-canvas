// 实测 MING 返回 Alpha 最大仅4的空层，以及仅有少量透明噪点的实心前景。
import assert from 'node:assert/strict';
import {posterTextRuntime} from './qa/poster-text-runtime.mjs';
const {inspectPosterLayer}=await posterTextRuntime(['inspectPosterLayer']);
const originalImage=globalThis.Image,originalDocument=globalThis.document;
let pixels;
globalThis.Image=class {width=100;height=100;set src(value){queueMicrotask(()=>this.onload());}};
globalThis.document={createElement(){return {width:0,height:0,getContext(){return {drawImage(){},getImageData(){return {data:pixels};}};}};}};
function alpha(value){pixels=new Uint8ClampedArray(100*100*4);for(let i=3;i<pixels.length;i+=4)pixels[i]=value;}
try{
 alpha(4);await assert.rejects(inspectPosterLayer('噪点空主体',true),/空|可见/);
 alpha(255);pixels[3]=249;await assert.rejects(inspectPosterLayer('伪透明前景',true),/透明/);
 alpha(255);pixels[3]=0;await assert.rejects(inspectPosterLayer('单点透明噪声',true),/透明/);
 alpha(255);assert.deepEqual(await inspectPosterLayer('完整背景',false),{width:100,height:100});
 alpha(0);for(let n=0;n<20;n++)pixels[n*4+3]=255;
 assert.deepEqual(await inspectPosterLayer('小字层',true),{width:100,height:100});
 alpha(160);assert.deepEqual(await inspectPosterLayer('半透明玻璃',true),{width:100,height:100});
 console.log('通过：低Alpha空层、伪透明噪声被拒绝；完整背景、小字和半透明玻璃保留');
}finally{globalThis.Image=originalImage;globalThis.document=originalDocument;}
