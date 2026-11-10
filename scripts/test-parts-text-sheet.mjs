import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {existsSync} from 'node:fs';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
const require=createRequire(import.meta.url),{build}=createRequire(require.resolve('vite/package.json'))('esbuild');
const dir=resolve(process.env.MOMO_QA_EVIDENCE??"work/build-cache/qa/test-parts-text-sheet");await mkdir(dir,{recursive:true});
const entry=`export * from './src/core/partsPrompt';export * from './src/core/quickElementRules';export {partSvgText} from './src/core/partsVector';export {textData} from './src/core/poster/export';${existsSync('src/core/partsTextSheet.ts')?"export * from './src/core/partsTextSheet';":''}`;
const bundle=await build({stdin:{contents:entry,resolveDir:process.cwd()},bundle:true,platform:'node',format:'esm',write:false,plugins:[{name:'隔离业务',setup(b){b.onResolve({filter:/stores\/|services\/|runControl|nodeEdit|quickElements$|vectorRebuild\/store|maskCanvas/},a=>({path:a.path,namespace:'stub'}));b.onLoad({filter:/.*/,namespace:'stub'},()=>({contents:'export const useBoard={};export const useUi={};export const useLocalGguf={};export const loadImg=()=>{};export const readVectorDraft=()=>{};',loader:'js'}));}}]});
const q=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].text).toString('base64'));
let count=0;const checks=[],failures=[];
function ok(name,fn){try{fn();count++;checks.push(name);console.log('通过：'+name);}catch(e){failures.push({name,error:e.message});console.error('失败：'+name+' '+e.message);}}
const polygon=(x,y,w,h)=>[[x,y],[x+w,y],[x+w,y+h],[x,y+h]];
const row=(text,x,y,w,h,confidence=.99)=>({text,polygon:polygon(x,y,w,h),confidence});
const job={sourceSrc:'sheet',sourceSize:{width:1000,height:1000},requirements:'保留统一配色',config:{resolution:'2K',quality:'auto',view:'original'}};
const item={id:'A',name:'2027云朵牌',role:'text',description:'标牌上写 Happy Year Of The Sheep 和2027',text:'2027 / Happy Year Of The Sheep',box:[.1,.2,.4,.3],selected:true,status:'idle',spec:{appearance:'写有2027的云朵底板',colors:'红金',shape:'云朵',material:'平涂',text:'2027 / Happy Year Of The Sheep',completion:'补齐底纹',extra:'保留 Happy Year Of The Sheep',source:'ai'}};
const editable={...item,textMode:'editable'};
ok('提示词剔除原文与文字原文字段，并追加去字句',()=>{const p=q.composeItemPrompt(editable);assert.doesNotMatch(p,/2027|Happy|Sheep|文字原文/);assert.match(p,/只删除标出区域内需去掉的文字.*标出区域以外照图1重绘.*受保护的图形文字保留原样/);});
ok('旧件 composeItemPrompt 逐字节保持原文',()=>{assert.equal(q.composeItemPrompt(item),'外观：写有2027的云朵底板\n色彩：红金\n形状：云朵\n材质：平涂\n文字原文：2027 / Happy Year Of The Sheep\n补齐要求：补齐底纹\n用户补充：保留 Happy Year Of The Sheep');});
ok('重绘 text 角色也只画底板，名称不得漏入数字原文',()=>{const req=q.quickElementRequest({model:'gpt-image-2.5',protocol:'openai'},job.config,editable,job.sourceSize);assert.doesNotMatch(req.prompt,/2027|Happy|Sheep|文字逐字/);assert.match(req.prompt,/只删除标出区域内需去掉的文字/);assert.equal(req.n,1);});
const legacy=JSON.stringify([job.sourceSrc,job.sourceSize,job.requirements,job.config,item.name,item.role,item.description,item.text,item.box,{spec:[item.spec.appearance,item.spec.colors,item.spec.shape,item.spec.material,item.spec.text,item.spec.completion,item.spec.extra,item.spec.source]}]);
ok('旧件指纹逐字节兼容，显式 raster 也不追加字段',()=>{assert.equal(q.quickElementFingerprint(job,item),legacy);assert.equal(q.quickElementFingerprint(job,{...item,textMode:'raster'}),legacy);});
ok('仅 editable 追加指纹，旧结果失效',()=>{assert.equal(q.quickElementFingerprint(job,editable),legacy.slice(0,-1)+',{"textMode":"editable"}]');assert.equal(q.quickElementReady(job,{...editable,result:{src:'old',inputFingerprint:legacy,alpha:{kind:'transparent'}}}),false);});
const cloud=[row('2027',150,10,213,95),row('Happy',10,130,131,52),row('Year',155,136,92,40),row('Of',263,137,57,40),row('The',336,135,82,43),row('Sheep',431,130,121,54)];
ok('真实云朵牌单词合并为 Happy Year Of The Sheep，2027独立',()=>{const r=q.mergeSheetTextLines(cloud,{width:700,height:500});assert.deepEqual(r.map(r=>r.text),['2027','Happy Year Of The Sheep']);assert.deepEqual(r[1].polygon,polygon(10,130,542,54));});
const t6Cloud=[
 {text:'2027',polygon:[[300,169],[512,174],[509,265],[298,260]],confidence:1},
 {text:'Happy',polygon:[[166,268],[300,272],[298,322],[165,318]],confidence:.999},
 {text:'Year',polygon:[[297,272],[388,272],[388,311],[297,311]],confidence:.999},
 {text:'Of',polygon:[[391,270],[450,270],[450,310],[391,310]],confidence:.987},
 {text:'The',polygon:[[444,268],[528,268],[528,312],[444,312]],confidence:1},
 {text:'Sheep',polygon:[[530,267],[650,272],[648,318],[528,313]],confidence:.998}
];
ok('T6真实重叠词框合并，年份独立',()=>assert.deepEqual(q.mergeSheetTextLines(t6Cloud,{width:800,height:500}).map(r=>r.text),['2027','Happy Year Of The Sheep']));
ok('T6合并行仅生成一条PosterText，字号来自并集框',()=>{const texts=q.sheetTextsFromOcr(t6Cloud,{width:800,height:500}),english=texts.filter(t=>t.confirmedText.includes('Happy'));assert.equal(texts.length,2);assert.equal(english.length,1);assert.deepEqual(english[0].sourceBox,[165,267,485,55]);assert.equal(english[0].fontSizePx,49.5);assert.equal(english[0].confidence,.987);});
ok('上下靠近且横向重叠的两行不得合并',()=>{for(const dy of [24,32,42])assert.equal(q.mergeSheetTextLines([row('第一行',20,20,180,40),row('第二行',35,20+dy,180,40)],{width:400,height:200}).length,2);});
ok('重叠超过0.35字高仍不合并',()=>assert.equal(q.mergeSheetTextLines([row('Happy',20,20,100,40),row('Year',100,20,100,40)],{width:400,height:100}).length,2));
const noise={text:'2',confidence:.554,polygon:[[208,665],[272,677],[258,757],[194,745]]};
ok('低于0.6的真实噪声默认进入ignored，正常两行保留',()=>{const ignored=[],texts=q.sheetTextsFromOcr([row('正常标题',20,20,160,40),row('正常副题',20,100,160,40),noise],{width:1000,height:1000},{ignored});assert.equal(texts.length,2);assert.deepEqual(ignored,[noise]);const restored=q.sheetTextsFromOcr(ignored,{width:1000,height:1000},{restoreIgnored:true});assert.equal(texts.length+restored.length,3);assert.equal(restored[0].confirmed,false);assert.equal(restored[0].fontConfirmed,false);assert.equal(restored[0].confidence,.554);});
ok('手动null及恰好0.6的行不被忽略，噪声不污染正常同行',()=>{const ignored=[],texts=q.sheetTextsFromOcr([row('手动',20,20,80,40,null),row('保留',20,100,80,40,.6),row('正常',20,200,80,40),row('噪声',102,200,80,40,.59)],{width:400,height:300},{ignored});assert.deepEqual(texts.map(t=>t.confirmedText),['手动','保留','正常']);assert.equal(ignored.length,1);});
ok('中文分号原文从件名与请求剔除，无textConversion也生效且指纹不变',()=>{const i={...editable,name:'共赴新程竖幅',spec:{...item.spec,text:'共赴新程；再启新篇；Happy New Year'}},before=q.quickElementFingerprint(job,i),req=q.quickElementRequest({model:'gpt-image-2.5',protocol:'openai'},job.config,i,job.sourceSize);assert.doesNotMatch(req.prompt,/共赴新程|再启新篇|Happy/i);assert.match(req.prompt,/竖幅/);assert.equal(q.quickElementFingerprint(job,i),before);});
ok('中文标点和全角空格均切分，标点空名沿用底板回退',()=>{for(const sep of ['；',';', '，',',','、','　']){const i={...editable,name:'【共赴新程】；',text:undefined,spec:{...item.spec,text:'共赴新程'+sep+'再启新篇'}};assert.equal(q.partPromptWithoutCopy(i,'共赴新程竖幅'),'竖幅');assert.match(q.quickElementRequest({model:'gpt-image-2.5',protocol:'openai'},job.config,i,job.sourceSize).prompt,/本件：独立底板或装饰/);}});
ok('先去重再合并，保留最低置信度供校对提示',()=>{const rows=q.mergeSheetTextLines([...cloud,row('Happy',10,130,131,52,.96)],{width:700,height:500});assert.equal(rows.length,2);assert.equal(rows[1].confidence,.99);const low=q.mergeSheetTextLines([row('New',0,0,80,40,.96),row('Year',90,0,80,40)],{width:200,height:100});assert.equal(low[0].confidence,.96);});
ok('真实三角牌各行不误合并',()=>{const rows=['2027','梦想正燃','年度盛典','致敬每一位','出色的你'].map((t,i)=>row(t,30,20+i*70,180,36));assert.deepEqual(q.mergeSheetTextLines(rows,{width:500,height:500}).map(r=>r.text),rows.map(r=>r.text));});
ok('中文同行不加空格',()=>assert.equal(q.mergeSheetTextLines([row('共赴',0,0,80,40),row('新程',88,0,80,40)],{width:200,height:100})[0].text,'共赴新程'));
ok('高度、基线、间隙、方向超限均不合并',()=>{for(const pair of [[row('Happy',0,0,80,40),row('Year',90,0,80,60)],[row('Happy',0,0,80,40),row('Year',90,20,80,40)],[row('Happy',0,0,80,40),row('Year',140,0,80,40)],[row('Happy',0,0,40,100),row('共赴',50,0,40,100)]])assert.equal(q.mergeSheetTextLines(pair,{width:500,height:500}).length,2);});
for(const [text,w,h,orientation,rotationDeg] of [['共赴新程',185,574,'vertical',0],['再启新篇',61,212,'vertical',0],['Happy',47,118,'horizontal',90],['New Year',38,160,'horizontal',90],['Nevr Year',38,160,'horizontal',90],['2027',213,95,'horizontal',0]])ok(`方向判定 ${text}`,()=>assert.deepEqual(q.sheetTextDirection(row(text,0,0,w,h)),{orientation,rotationDeg}));
ok('拉丁旋转方向使用多边形顶点顺序',()=>assert.deepEqual(q.sheetTextDirection({text:'Happy',polygon:[[0,118],[0,0],[47,0],[47,118]],confidence:.99}),{orientation:'horizontal',rotationDeg:-90}));
const text={id:'t',rawText:'共赴新程',confirmedText:'共赴新程',confirmed:true,fontConfirmed:true,fontPostScriptName:'MicrosoftYaHei',fontFamily:'Microsoft YaHei',fontSizePx:20,lineHeightPx:26,letterSpacingPx:2,color:'#123456',align:'left',rotationDeg:0,baselinePx:18,transform:[1,0,0,1,120,80],sourceBox:[120,80,60,30],sourcePolygon:polygon(120,80,60,30),mode:'editable',orientation:'horizontal',source:'sheet'};
const ref={x:100,y:50,w:200,h:100},visible={x:400,y:200,w:452,h:200},size={width:1200,height:800};
ok('13%比例偏差逐轴映射位置，横排字形不拉伸',()=>{const t=q.sheetTextToOutput(text,ref,visible,size);assert.deepEqual(t.transform,[1,0,0,1,445.2,260]);assert.equal(t.fontSizePx,40);assert.equal(t.letterSpacingPx,4);assert.equal(t.baselinePx,36);});
ok('竖排字号与字距按x轴比例',()=>{const t=q.sheetTextToOutput({...text,orientation:'vertical'},ref,visible,size);assert.ok(Math.abs(t.fontSizePx-45.2)<1e-9);assert.ok(Math.abs(t.letterSpacingPx-4.52)<1e-9);assert.deepEqual(t.transform,[1,0,0,1,445.2,260]);});
// P9f有意修正：±90°拉丁字形高度沿x轴，字号/行高/字距/基线统一使用sx。
ok('旋转±90°拉丁行字号及度量使用x轴比例',()=>{for(const rotationDeg of [90,-90]){const t=q.sheetTextToOutput({...text,rotationDeg},ref,visible,size);assert.ok(Math.abs(t.fontSizePx-45.2)<1e-9);assert.ok(Math.abs(t.lineHeightPx-58.76)<1e-9);assert.ok(Math.abs(t.letterSpacingPx-4.52)<1e-9);assert.ok(Math.abs(t.baselinePx-40.68)<1e-9);assert.deepEqual(t.transform,[1,0,0,1,445.2,260]);}});
ok('映射边界允许画外负坐标，拒绝退化尺寸',()=>{assert.deepEqual(q.sheetTextToOutput({...text,transform:[1,0,0,1,100,50]},ref,{...visible,x:-10,y:-20},size).transform,[1,0,0,1,-10,-20]);assert.throws(()=>q.sheetTextToOutput(text,{...ref,w:0},visible,size),/尺寸/);assert.throws(()=>q.sheetTextToOutput(text,ref,visible,{width:0,height:1}),/尺寸/);});
ok('竖排 SVG 单text、逐字tspan显式坐标，无writing-mode',()=>{const svg=q.partSvgText({...text,orientation:'vertical'});assert.equal((svg.match(/<text /g)||[]).length,1);assert.equal((svg.match(/<tspan /g)||[]).length,4);for(const [i,c]of [...text.confirmedText].entries())assert.ok(svg.includes(`<tspan x="0" y="${i*22}">${c}</tspan>`));assert.doesNotMatch(svg,/writing-mode|<image|<path/);});
ok('PSD data方向字段遵循ag-psd 31.0.2接口',()=>{assert.equal(q.textData({...text,orientation:'vertical'}).orientation,'vertical');assert.equal(q.textData(text).orientation,'horizontal');});
await writeFile(resolve(dir,'results.json'),JSON.stringify({count,checks,failures},null,2));console.log(`总稿文字 ${count} 项通过，${failures.length} 项失败`);process.exitCode=failures.length?1:0;
