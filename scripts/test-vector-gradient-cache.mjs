/** 性能缓存不得改变数值合同；比较固定树的真实导出，不复制算法实现。 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {loadApi} from './vector-continuous-gradient-utils.mjs';
const api=await loadApi(),before=await loadApi(true,false,'b5afa6673cbef38b7835831c3c8cd50e74a5c02e');
test('8位与浮点 RGB→Lab 和渐变插值与固定树逐值相同',()=>{
 for(let i=0;i<4096;i++){const rgb=i<256?[i,255-i,i>>1]:[i*17.123%280-10,i*13.571%255,i*7.331%255];assert.deepEqual(api.rgbToLab(rgb),before.rgbToLab(rgb));}
 for(let k=2;k<=17;k++){const g={type:'linear',x1:0,y1:0,x2:400,y2:200,stops:Array.from({length:k},(_,i)=>({offset:i/(k-1),color:'#'+((i*63763+1827415)%0xffffff).toString(16).padStart(6,'0')}))};
  for(let j=0;j<=1024;j++)assert.deepEqual(api.gradientStopRgb(g,j/1024),before.gradientStopRgb(g,j/1024));
  g.stops[0].color='#111111';assert.deepEqual(api.gradientStopRgb(g,0),before.gradientStopRgb(g,0),'同一对象手动改色仍必须生效');
 }
});
test('主色缓存保留旧量化、混色、透明边与同距离决策的全部字节',()=>{
 const width=79,height=57,rgba=new Uint8ClampedArray(width*height*4);
 for(let i=0;i<width*height;i++)rgba.set([Math.round((i%width)*255/width),Math.round((i%17)*255/17),Math.round((Math.floor(i/width)%13)*255/13),i%11?255:i%256],i*4);
 for(const colorCount of [undefined,2,4,8,16,32])assert.deepEqual(api.purify(rgba,width,height,{colorCount}),before.purify(rgba,width,height,{colorCount}));
 for(const rgb of [[0,0,0],[255,255,255],[31,73,129]]){for(let i=0;i<rgba.length;i+=4)rgba.set([...rgb,255],i);assert.deepEqual(api.purify(rgba,width,height),before.purify(rgba,width,height));}
});
test('色标直方图与残差中位选择保留固定树拟合的全部字节',()=>{
 const w=40,h=30,rgba=new Uint8ClampedArray(w*h*4),labs=new Float32Array(w*h*3),samples=Array.from({length:w*h},(_,i)=>i);
 for(const radial of [false,true]){
  for(let i=0;i<w*h;i++){const x=i%w,y=Math.floor(i/w),t=radial?Math.min(1,Math.hypot(x-17,y-13)/35):x/w;rgba.set([50+130*t,20+120*t,210-90*t,255],i*4);labs.set(api.rgbToLab(Array.from(rgba.slice(i*4,i*4+3))),i*3);}
  const expected=before.robustFit(samples,rgba,labs,w,h);assert.ok(expected);assert.deepEqual(api.robustFit(samples,rgba,labs,w,h),expected);
 }
});
