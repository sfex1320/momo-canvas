import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
const require=createRequire(import.meta.url),{build}=createRequire(require.resolve('vite/package.json'))('esbuild');
const bundle=await build({entryPoints:['src/core/partsTextColor.ts'],bundle:true,platform:'node',format:'esm',write:false});
const {sampleTextColor}=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].text).toString('base64'));
const w=120,h=70,region={box:[15,12,90,46]},checks=[];
function image(color,alpha=255){const d=new Uint8ClampedArray(w*h*4);for(let p=0;p<d.length;p+=4)d.set([...color,alpha],p);return d;}
function rect(d,x,y,bw,bh,color,alpha=255){for(let j=y;j<y+bh;j++)for(let i=x;i<x+bw;i++)d.set([...color,alpha],(j*w+i)*4);}
const rgb=hex=>hex.slice(1).match(/../g).map(v=>parseInt(v,16));
function near(actual,expected){rgb(actual).forEach((v,i)=>assert.ok(Math.abs(v-expected[i])<3,`${actual} 与 ${expected} 相差过大`));}
function ok(name,fn){fn();checks.push(name);console.log('通过：'+name);}
ok('黄色标牌深色文字，排除1px抗锯齿',()=>{const d=image([247,210,45]);for(let x=25;x<90;x+=20){rect(d,x,20,14,30,[130,120,55]);rect(d,x+1,21,12,28,[24,38,52]);}const s=sampleTextColor(d,w,h,region);near(s.color,[24,38,52]);assert.equal(s.background,'#f7d22d');assert.ok(s.confidence>.5);});
ok('透明底白填充深色描边，候选包含描边',()=>{const d=image([0,0,0],0);rect(d,25,20,70,30,[25,35,45]);rect(d,28,23,64,24,[255,255,255]);const s=sampleTextColor(d,w,h,region);assert.equal(s.color,'#ffffff');assert.equal(s.background,'transparent');assert.ok(s.candidates.some(c=>c.color==='#19232d'));assert.ok(s.candidates.length<=4);});
ok('渐变背景文字不被背景簇占据',()=>{const d=image([0,0,0]);for(let y=0;y<h;y++)for(let x=0;x<w;x++)rect(d,x,y,1,1,[190+Math.round(x/3),175+Math.round(x/3),80+Math.round(x/3)]);rect(d,30,25,60,20,[32,46,68]);near(sampleTextColor(d,w,h,region).color,[32,46,68]);});
ok('±6确定噪声多次结果稳定',()=>{for(let seed=1;seed<=6;seed++){const d=image([235,205,60]);rect(d,30,20,60,30,[40,60,80]);let n=seed;for(let p=0;p<d.length;p+=4)for(let c=0;c<3;c++){n=(Math.imul(n,1664525)+1013904223)>>>0;d[p+c]+=n%13-6;}near(sampleTextColor(d,w,h,region).color,[40,60,80]);}});
ok('2px细笔画降级并降低置信度',()=>{const d=image([245,220,80]);for(let x=25;x<95;x+=10)rect(d,x,20,2,30,[30,40,50]);const s=sampleTextColor(d,w,h,region);near(s.color,[30,40,50]);assert.ok(s.confidence>0&&s.confidence<=.45);});
ok('多边形外同色干扰不计入占比和置信度',()=>{const d=image([245,220,80]);rect(d,30,25,35,12,[30,40,50]);const polygon=[[20,18],[75,18],[75,48],[20,48]],a=sampleTextColor(d,w,h,{box:region.box,polygon});rect(d,82,20,20,30,[30,40,50]);const b=sampleTextColor(d,w,h,{box:region.box,polygon});assert.deepEqual(a,b);near(b.color,[30,40,50]);});
ok('透明与半透明像素排除，空图返回无把握结果',()=>{const d=image([5,10,15],199);const s=sampleTextColor(d,w,h,region);assert.equal(s.confidence,0);assert.deepEqual(s.candidates,[]);assert.equal(s.background,'transparent');});
ok('候选按份额排序且不超过4个，拒绝无效尺寸',()=>{const d=image([0,0,0],0);for(let i=0;i<6;i++)rect(d,18+i*14,20,10,10+i*3,[30+i*35,10+i*15,50]);const s=sampleTextColor(d,w,h,region);assert.equal(s.candidates.length,4);assert.ok(s.candidates.every((c,i,a)=>!i||c.share<=a[i-1].share));assert.throws(()=>sampleTextColor(d,0,h,region));});
const dir=resolve(process.env.MOMO_QA_EVIDENCE??"work/build-cache/qa/test-parts-text-color");await mkdir(dir,{recursive:true});await writeFile(resolve(dir,'results.json'),JSON.stringify({count:checks.length,checks},null,2));console.log(`文字取色：${checks.length}项通过`);
