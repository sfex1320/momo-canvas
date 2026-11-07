import test from 'node:test';
import assert from 'node:assert/strict';
import {narrowBands} from './vector-gradient-band-utils.mjs';
test('软窄带可检出，源图已有窄带、平滑颜色漂移和源硬边不误报',()=>{
 const w=360,h=280,source=new Uint8ClampedArray(w*h*4),stripe=source.slice(),drift=source.slice(),g={type:'radial',cx:180,cy:-140,r:500};
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){const i=(y*w+x)*4,t=Math.hypot(x-g.cx,y-g.cy)/g.r,band=22*Math.exp(-(((t-.58)/.016)**2));source.set([70+120*t,100+65*t,210-90*t,255],i);stripe.set([70+120*t+band,100+65*t,210-90*t,255],i);drift.set([76+120*t,104+65*t,212-90*t,255],i);}
 assert.ok(narrowBands(source,stripe,w,h,[g]).count>0,'没有硬跳变的窄色带仍须检出');
 assert.equal(narrowBands(source,source,w,h,[g]).count,0);assert.equal(narrowBands(stripe,stripe,w,h,[g]).count,0);assert.equal(narrowBands(source,drift,w,h,[g]).count,0);
});
test('水平色场也沿渐变方向测窄带，连续命中沿横切方向累计',()=>{
 const w=360,h=280,source=new Uint8ClampedArray(w*h*4),stripe=source.slice(),g={type:'linear',x1:0,y1:0,x2:w,y2:0};
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){const i=(y*w+x)*4,t=x/w,band=28*Math.exp(-(((t-.58)/.016)**2));source.set([70+120*t,100+65*t,210-90*t,255],i);stripe.set([70+120*t+band,100+65*t,210-90*t,255],i);}
 assert.ok(narrowBands(source,stripe,w,h,[g]).count>0);assert.equal(narrowBands(stripe,stripe,w,h,[g]).count,0);
});
test('已有坏场的平滑复查不被量化归属碎缝截断，仍排除真实源硬边',()=>{
 const w=240,h=240,source=new Uint8ClampedArray(w*h*4),stripe=source.slice(),g={type:'linear',x1:0,y1:0,x2:0,y2:h};
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){const t=y/h,i=(y*w+x)*4,band=28*Math.exp(-(((t-.58)/.016)**2));source.set([70+120*t,100+65*t,210-90*t,255],i);stripe.set([70+120*t+band,100+65*t,210-90*t,255],i);}
 const owned=(x,y)=>y>h*.57&&y<h*.59;
 assert.equal(narrowBands(source,stripe,w,h,[g],owned).count,0,'严格归属窗口无法在狭窄标签中取样');
 assert.ok(narrowBands(source,stripe,w,h,[g],owned,false).count>0,'已有坏场的候选须用真实源像素窗口复查');
});
