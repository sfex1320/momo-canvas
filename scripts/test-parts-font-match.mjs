import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {existsSync} from 'node:fs';
import {mkdir,writeFile,readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
const require=createRequire(import.meta.url),{build}=createRequire(require.resolve('vite/package.json'))('esbuild');
assert.ok(existsSync('src/core/partsFontMatch.ts'),'拆件应有独立自动字体匹配模块');
const b=await build({entryPoints:['src/core/partsFontMatch.ts'],bundle:true,platform:'node',format:'esm',write:false});
const q=await import('data:text/javascript;base64,'+Buffer.from(b.outputFiles[0].text).toString('base64'));
const font=name=>({postScriptName:name.replaceAll(' ',''),family:name,label:name}),fonts=['Arial','Times New Roman','SimSun','Noto Sans SC','LXGW WenKai','Inter','Source Serif 4','Microsoft YaHei'].map(font),checks=[];
function ok(name,fn){fn();checks.push(name);console.log('通过：'+name);}
const inkBundle=await build({entryPoints:['src/core/poster/textLayout.ts'],bundle:true,platform:'node',format:'esm',write:false});
const {tightPosterInkBox}=await import('data:text/javascript;base64,'+Buffer.from(inkBundle.outputFiles[0].text).toString('base64'));
ok('纯像素紧框：四边留白、纸色、低噪点、孤点和过小回退',()=>{
 for(const background of [[255,255,255],[232,217,185]])for(const noise of [0,3]){
  const w=200,h=100,p=new Uint8ClampedArray(w*h*4);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){const ink=x>=30&&x<170&&y>=20&&y<80;for(let k=0;k<3;k++)p[(y*w+x)*4+k]=(ink?[40,65,51]:background)[k]+(noise?((x*17+y*31+k*13)%7)-3:0);p[(y*w+x)*4+3]=255;}
  p.set([0,0,0,255],(2*w+2)*4);assert.deepEqual(tightPosterInkBox(p,w,h),[30,20,140,60]);
 }
 for(const kind of ['blank','tiny','full']){
  const w=200,h=100,p=new Uint8ClampedArray(w*h*4).fill(255);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++)if(kind==='full'&&(x+y)%2||kind==='tiny'&&x>=50&&x<55&&y>=40&&y<45)p.set([0,0,0,255],(y*w+x)*4);
  assert.deepEqual(tightPosterInkBox(p,w,h),[0,0,w,h],kind);
 }
});
ok('无document时全文覆盖检查可用于服务端',()=>{assert.equal(q.partFontCoversText(font('Arial'),'秋日 ABC'),true);});
ok('注音、符号、图标字体不能被支持桩带入候选或兜底',()=>{
 const excluded=['ToneOZ-Pinyin-WenKai-Medium','中文拼音','中文注音','Zhuyin CJK','Bopomofo CJK','Ruby CJK','Furigana CJK','Wingdings','Webdings','Symbol','Dingbats','Icon CJK','Emoji','Barcode'];
 assert.deepEqual(q.partFontCandidates('秋日',excluded.map(font),()=>true),[]);
 assert.deepEqual(q.partFontCandidates('秋日',[{...font('Unclassified Font'),label:'___Pinyin'}],()=>true),[],'显示名回退不能改变注音排除规则');
 for(const family of excluded)assert.equal(q.partFontFallback('秋日',[font(family)],()=>true),undefined,family);
});
ok('缺字候选被跳过，兜底也核对全文覆盖',()=>{
 const supports=f=>f.family==='Microsoft YaHei';
 assert.deepEqual(q.partFontCandidates('秋日',fonts,supports).map(f=>f.family),['Microsoft YaHei']);
 assert.equal(q.partFontFallback('秋日',fonts,supports).family,'Microsoft YaHei');
 assert.equal(q.partFontFallback('秋日',fonts,()=>false),undefined);
 assert.equal(q.partFontFallback('Fall',fonts,f=>f.family==='Arial').family,'Arial');
});
ok('中文候选按字形覆盖排除纯拉丁字体，拉丁候选仍排除中文字体',()=>{
 assert.ok(q.partFontCandidates('秋日限定',fonts,f=>!/Arial|Inter|Times|Source Serif/.test(f.family)).every(f=>!/Arial|Inter|Times|Source Serif/.test(f.family)));
 assert.ok(q.partFontCandidates('Autumn 2026',fonts).every(f=>!/SC|WenKai|SimSun|YaHei/.test(f.family)));
});
ok('产品登记中的拼音中文字体按覆盖入池，寒蝉楷书保持开源优先',()=>{
 const chill={postScriptName:'ChillLongCangKaiShu_Bold',family:'ChillLongCangKaiShu',label:'_______Bold',weight:700};
 assert.deepEqual(q.partFontCandidates('秋日',[font('KaiTi'),chill]),[chill]);
 for(const family of ['KaiShu','KaiTi','ChillLongCangKaiShu'])assert.equal(q.partFontStyle(font(family),true),'kai',family);
 for(const family of ['SongTi','MingTi'])assert.equal(q.partFontStyle(font(family),true),'song',family);
 assert.equal(q.partFontStyle(font('HeiTi'),true),'hei');
 for(const family of ['XingShu','CaoShu','LiShu','ShouXie'])assert.equal(q.partFontStyle(font(family),true),'brush',family);
 assert.deepEqual(q.partFontCandidates('AUTUMN',[chill,font('XingShu'),font('ShouXie')],()=>true),[],'拉丁候选仍排除中文拼音字体');
});
ok('字体显示名跳过乱码且不改登记字段，保留正常中文与西文名称',()=>{
 const chill={postScriptName:'ChillLongCangKaiShu_Bold',family:'ChillLongCangKaiShu',label:'_______Bold',weight:700},before={...chill};
 for(const label of ['_______Bold','?23-ºÅ-','名称�','ºÅÌå','Ã¥Â­'])assert.equal(q.partFontDisplayName({...chill,label}),chill.family,label);
 assert.equal(q.partFontDisplayName({...chill,family:'____'}),chill.postScriptName);
 assert.equal(q.partFontDisplayName({...chill,label:''}),chill.family);
 for(const label of ['寒蝉龙藏楷书 粗体','Source Han Serif CN Bold','Café'])assert.equal(q.partFontDisplayName({...chill,label}),label);
 assert.deepEqual(chill,before);
});
ok('扫描整个登记表，开源优先且不受前32个字体限制',()=>{
 const many=[...Array.from({length:1400},(_,i)=>font('Private Latin '+i)),...fonts];
 assert.ok(q.partFontCandidates('秋日',many).some(f=>f.family==='Noto Sans SC'));assert.ok(q.partFontCandidates('Autumn',many).some(f=>f.family==='Inter'));
 assert.ok(q.partFontCandidates('Autumn',many).length<=24);
});
ok('中文宋体与拉丁Times兜底；不存在则取支持文字的首项',()=>{
 assert.equal(q.partFontFallback('秋日',fonts).family,'SimSun');assert.equal(q.partFontFallback('Fall',fonts).family,'Times New Roman');
 assert.equal(q.partFontFallback('秋日',[font('Arial'),font('Microsoft YaHei')]).family,'Microsoft YaHei');
 assert.equal(q.partFontFallback('Fall',[font('SimSun'),font('Arial')]).family,'Arial');
 assert.equal(q.partFontFallback('秋日',[]),undefined);
});
ok('缺字体换为已安装兜底，文字与颜色保留并自动确认',()=>{
 const t={confirmedText:'秋日',rawText:'秋日',fontPostScriptName:'Removed',fontFamily:'Removed',color:'#123456',fontSizePx:18.900000000000002};
 const next=q.ensurePartTextFont(t,fonts);assert.equal(next.fontPostScriptName,'SimSun');assert.equal(next.fontFamily,'SimSun');
 assert.equal(next.confirmedText,'秋日');assert.equal(next.color,'#123456');assert.equal(next.fontSizePx,18.9);assert.equal(next.confirmed,true);assert.equal(next.fontConfirmed,true);
 assert.match(next.partsFontNotice,/替换|自动/);
});

// 真实规模登记表：同一中文家族的字重分别登记成 family。
const weights=[['Thin',100],['Extra-Light',200],['DemiLight',300],['Regular',400],['Medium',500],['SemiBold',600],['Bold',700],['Black',900]];
const registry=[...['Noto Sans CJK','Noto Sans S Chinese','MiSans','HarmonyOS Sans SC'].flatMap(base=>weights.map(([suffix,weight])=>({...font(base+' '+suffix),weight}))),
 ...['Noto Serif SC','LXGW WenKai','ZCOOL KuaiLe','SimSun','KaiTi','SimHei','华文行楷','Private CJK Display','Times New Roman','Arial','Comic Sans MS','Private Latin'].map(font)];
while(registry.length<1417)registry.push(font('Private Latin '+registry.length));
ok('1417登记表同款最多常规/粗两档，所有中文风格都有代表',()=>{
 const selected=q.partFontCandidates('秋日限定美好',registry),counts=new Map();
 for(const f of selected){const base=f.family.replace(/(?:[ -](?:Thin|Extra-Light|DemiLight|Regular|Medium|SemiBold|Bold|Black))$/i,'');counts.set(base,(counts.get(base)??0)+1);}
 assert.ok([...counts.values()].every(n=>n<=2),JSON.stringify([...counts]));
 assert.ok(selected.some(f=>/Serif|SimSun/.test(f.family)),'宋体缺席');
 assert.ok(selected.some(f=>/WenKai|KaiTi/.test(f.family)),'楷体缺席');
 assert.ok(selected.some(f=>/KuaiLe|行楷/.test(f.family)),'书法缺席');
 assert.ok(selected.some(f=>/Sans|SimHei/.test(f.family)),'黑体缺席');
 assert.ok(selected.some(f=>/Display/.test(f.family)),'其他缺席');assert.ok(selected.length<=24);
});
ok('字重/样式后缀大小写、连接符、中文与紧连名归一',()=>{
 for(const suffix of [' Black','-Bold','_Light',' Medium','Thin',' Regular',' DemiLight',' Normal','Semibold','DemiBold','Heavy',' Extra-Light','UltraLight','ExtraBold','Book','Hairline',' 粗','细','中','特粗','-Italic'])assert.equal(q.partFontBaseFamily('Example CJK'+suffix),q.partFontBaseFamily('Example CJK'),suffix);
});
ok('常规与粗体最近400/700；开源、免费商用按类优先，缺许可类用本机补',()=>{
 const selected=q.partFontCandidates('秋日',registry),noto=selected.filter(f=>q.partFontBaseFamily(f.family)==='notosanscjk');
 assert.deepEqual(noto.map(f=>f.weight).sort(),[400,700]);
 assert.ok(selected.some(f=>f.family==='Noto Serif SC'));assert.ok(!selected.some(f=>f.family==='SimSun'));
 assert.ok(!selected.some(f=>f.family==='KaiTi'));assert.ok(selected.some(f=>f.family==='Private CJK Display'));
 const local=q.partFontCandidates('秋日',[font('SimSun'),font('KaiTi'),font('华文行楷'),font('SimHei')]);assert.equal(local.length,4);
 const freeOnly=q.partFontCandidates('秋日',[font('MiSans'),font('HarmonyOS Sans SC'),font('SimHei')]);assert.ok(freeOnly.every(f=>!/SimHei/.test(f.family)));
 const latin=q.partFontCandidates('Autumn',registry);for(const style of ['serif','sans','hand','other'])assert.ok(latin.some(f=>q.partFontStyle(f,false)===style),style);
});
// 只替换浏览器像素依赖：阈值、候选保存、参数传递与缓存仍执行真实生产代码。
const stubbed=await build({entryPoints:['src/core/partsFontMatch.ts'],bundle:true,platform:'node',format:'esm',write:false,plugins:[{name:'像素边界桩',setup(b){
 b.onResolve({filter:/poster\/textLayout$/},()=>({path:'layout',namespace:'stub'}));
 b.onLoad({filter:/.*/,namespace:'stub'},()=>({contents:`export async function matchPosterFonts(t,j,fonts,options){globalThis.fontCalls.push({t,fonts,options});return fonts.map(font=>({font,distance:globalThis.fontDistances?.(t,font)??globalThis.fontDistance,...(options?.tightInk?{hasInk:!globalThis.fontBlank?.(t)}:{})}));}`,loader:'js'}));
}}]});
const runtime=await import('data:text/javascript;base64,'+Buffer.from(stubbed.outputFiles[0].text).toString('base64'));
globalThis.fontCalls=[];globalThis.fontDistance=runtime.PART_FONT_MAX_DISTANCE+1;
const t={id:'t',confirmedText:'秋日',sourceBox:[0,0,80,100],orientation:'vertical',fontPostScriptName:'NotoSansSC',fontFamily:'Noto Sans SC'},item={id:'unit',textConversion:{texts:[t]}},job={sourceSrc:'source'};
const failed=await runtime.autoMatchPartFonts(item,job,fonts);
ok('距离超过拒绝上限使用宋体兜底、候选仍保留且文案可调整',()=>{
 assert.equal(failed.textConversion.texts[0].fontFamily,'SimSun');assert.ok(failed.textConversion.texts[0].partsFontCandidates.includes('NotoSansSC'));assert.match(failed.textConversion.texts[0].partsFontNotice,/未找到.*兜底.*可调整/);
 assert.ok(globalThis.fontCalls.every(c=>c.options.orientation==='vertical'&&c.options.tightInk===true));
});
globalThis.fontDistance=.01;const accepted=await runtime.autoMatchPartFonts({...item,id:'unit-close'},job,fonts);
ok('阈值内采用加权最近候选',()=>{assert.notEqual(accepted.textConversion.texts[0].fontFamily,'SimSun');});
const relativeFonts=['SimSun','Noto Serif SC','LXGW WenKai'].map(font);
globalThis.fontDistances=(t,f)=>f.family==='LXGW WenKai'?1:f.family==='SimSun'?1.05:1.2;
const relativeCallStart=globalThis.fontCalls.length;
const relativeItem={...item,id:'relative'},relative=await runtime.autoMatchPartFonts(relativeItem,job,relativeFonts);
ok('超过绝对阈值但明显优于宋体的开源楷体应接受',()=>{
 const row=relative.textConversion.texts[0];assert.equal(row.fontFamily,'LXGW WenKai');assert.match(row.partsFontNotice,/字体候选.*可调整/);assert.doesNotMatch(row.partsFontNotice,/兜底/);
});
const afterRelative=globalThis.fontCalls.length;
await runtime.autoMatchPartFonts(relativeItem,job,relativeFonts);
ok('兜底不在许可候选池时也测距，重复自动匹配复用兜底距离缓存',()=>{
 assert.ok(globalThis.fontCalls.slice(relativeCallStart,afterRelative).some(c=>c.fonts.some(f=>f.family==='SimSun')));
 assert.equal(globalThis.fontCalls.length,afterRelative);
});
globalThis.fontDistances=(t,f)=>f.family==='LXGW WenKai'?1:f.family==='SimSun'?.87:1.2;
const newFallbackFonts=relativeFonts.map(f=>f.family==='SimSun'?{...f,postScriptName:'SimSunAlt'}:f);
const changedFallback=await runtime.autoMatchPartFonts(relativeItem,job,newFallbackFonts);
ok('只有兜底face改变也必须使缓存失效并使用新距离',()=>{
 assert.equal(changedFallback.textConversion.texts[0].fontPostScriptName,'SimSunAlt');assert.ok(globalThis.fontCalls.length>afterRelative);
});
for(const [id,nearest,fallback,want] of [['near-margin',1, .89,'SimSun'],['beyond-margin',1,.91,'LXGW WenKai'],['reject',1.2,1.5,'SimSun']]){
 globalThis.fontDistances=(t,f)=>f.family==='LXGW WenKai'?nearest:f.family==='SimSun'?fallback:2;
 const chosen=await runtime.autoMatchPartFonts({...item,id},job,relativeFonts);
 ok('相对改善幅度与拒绝上限：'+id,()=>assert.equal(chosen.textConversion.texts[0].fontFamily,want));
}
globalThis.fontDistances=(t,f)=>f.family==='LXGW WenKai'?1:1.02;
const openFallback=await runtime.autoMatchPartFonts({...item,id:'raw-fallback'},job,[font('Noto Serif SC'),font('LXGW WenKai')]);
ok('兜底为开源字体时相对判定仍用未加权距离',()=>assert.equal(openFallback.textConversion.texts[0].fontFamily,'LXGW WenKai'));
globalThis.fontDistances=(t,f)=>f.family==='Inter'?1:f.family==='Times New Roman'?1.05:2;
const relativeLatin=await runtime.autoMatchPartFonts({id:'latin-relative',textConversion:{texts:[{...t,confirmedText:'GINKGO AUTUMN'}]}},job,fonts);
ok('英文超过绝对阈值但明显优于Times时也可接受候选',()=>assert.equal(relativeLatin.textConversion.texts[0].fontFamily,'Inter'));
globalThis.fontBlank=()=>true;globalThis.fontDistances=(t,f)=>f.family==='LXGW WenKai'?.1:1;
const blank=await runtime.autoMatchPartFonts({...item,id:'no-ink'},job,relativeFonts);
ok('无墨迹即使距离低于绝对阈值也一律兜底',()=>assert.equal(blank.textConversion.texts[0].fontFamily,'SimSun'));
delete globalThis.fontBlank;delete globalThis.fontDistances;
const first=await runtime.matchPartFonts(item,t,job,fonts),cached=await runtime.matchPartFonts(item,t,job,fonts);const callCount=globalThis.fontCalls.length;
await runtime.matchPartFonts(item,{...t,orientation:'horizontal'},job,fonts);
ok('同件缓存复用，方向变化失效；海报路径不传新参数',()=>{
 assert.equal(first,cached);assert.ok(globalThis.fontCalls.length>callCount);
});
const panel=await readFile('src/modules/canvas/PosterRebuildPanel.tsx','utf8');
ok('海报精修保持原三参数调用',()=>{assert.ok(panel.includes('matchPosterFonts(text,job,rankFonts(fonts,fontSearch))'));});
globalThis.fontDistance=runtime.PART_FONT_MAX_DISTANCE+1;
const latinFallback=await runtime.autoMatchPartFonts({id:'latin',textConversion:{texts:[{...t,confirmedText:'AUTUMN'}]}},job,fonts);
ok('拉丁超阈值回退Times',()=>{assert.equal(latinFallback.textConversion.texts[0].fontFamily,'Times New Roman');});
globalThis.fontDistance=0;
const oneFont=[font('Arial')],oneText={...t,confirmedText:'AUTUMN'},oneItem={id:'cache-lru'};
const lru=await runtime.matchPartFonts(oneItem,oneText,job,oneFont);
for(let i=0;i<63;i++)await runtime.matchPartFonts({id:'cache-'+i},oneText,job,oneFont);
assert.equal(await runtime.matchPartFonts(oneItem,oneText,job,oneFont),lru);
await runtime.matchPartFonts({id:'cache-extra'},oneText,job,oneFont);
ok('64条LRU命中提升最近访问，超限淘汰最老项',()=>{});
const oldCalls=globalThis.fontCalls.length;await runtime.matchPartFonts({id:'cache-0'},oneText,job,oneFont);
ok('被淘汰项需要重新比较',()=>{assert.ok(globalThis.fontCalls.length>oldCalls);});
const changed=await runtime.matchPartFonts(oneItem,{...oneText,letterSpacingPx:8},job,oneFont);
ok('字距变化使匹配缓存失效',()=>{assert.notEqual(changed,lru);});

globalThis.fontDistances=(t,f)=>t.id==='accepted'?(f.family==='KaiTi'?.1:.5):2;
const clusterFonts=['SimSun','KaiTi','SimHei'].map(font),line=(id,size,orientation='horizontal')=>({...t,id,fontSizePx:size,orientation});
globalThis.fontDistances=(t,f)=>f.family==='KaiTi'?.75:f.family==='SimSun'?.8:2;
const marginBoundary=await runtime.autoMatchPartFonts({...item,id:'margin-boundary'},job,clusterFonts);
ok('恰好改善0.05也接受，边界使用小于等于',()=>assert.equal(marginBoundary.textConversion.texts[0].fontFamily,'KaiTi'));
globalThis.fontDistances=(t,f)=>t.id==='accepted'?(f.family==='KaiTi'?.1:.5):2;
const cluster=await runtime.autoMatchPartFonts({id:'cluster',textConversion:{texts:[line('short',60),line('accepted',80),line('chain',105),line('small',20),line('vertical',60,'vertical')]}},job,clusterFonts);
ok('按相邻字号1.4分簇，未接受行沿用同组最佳接受字体；不混方向',()=>{
 const rows=cluster.textConversion.texts;
 assert.deepEqual(rows.map(t=>t.fontFamily),['KaiTi','KaiTi','KaiTi','SimSun','SimSun']);
 assert.match(rows[0].partsFontNotice,/与同组文字保持一致/);assert.match(rows[2].partsFontNotice,/与同组文字保持一致/);
 assert.equal(rows[0].partsFontCandidates.length,3,'一致化不改候选列表');
});
globalThis.fontDistances=(t,f)=>t.id==='accepted'?(f.family==='KaiTi'?.1:.5):t.id==='second'?(f.family==='SimHei'?.05:.6):2;
const twoAccepted=await runtime.autoMatchPartFonts({id:'two-accepted',textConversion:{texts:[line('accepted',80),line('second',70),line('short',60)]}},job,clusterFonts);
ok('有通过均值规则的共同候选时，已接受和未接受行统一最小总距离字体',()=>{
 assert.deepEqual(twoAccepted.textConversion.texts.map(t=>t.fontFamily),['SimHei','SimHei','SimHei']);
 assert.ok(twoAccepted.textConversion.texts.every(t=>/与同组文字保持一致/.test(t.partsFontNotice)));
});
globalThis.fontDistances=(t,f)=>f.family==='SimSun'?.65:t.id==='accepted'?(f.family==='KaiTi'?.08:.4):(f.family==='SimHei'?.09:.55);
const joint=await runtime.autoMatchPartFonts({id:'joint-accepted',textConversion:{texts:[line('accepted',80),line('second',70)]}},job,clusterFonts);
ok('两行均已接受也按共同候选的加权距离均值统一，不修改各行候选列表',()=>{
 assert.deepEqual(joint.textConversion.texts.map(t=>t.fontFamily),['SimHei','SimHei']);
 assert.deepEqual(joint.textConversion.texts[0].partsFontCandidates,['KaiTi','SimHei','SimSun']);
 assert.deepEqual(joint.textConversion.texts[1].partsFontCandidates,['SimHei','KaiTi','SimSun']);
});
globalThis.fontDistances=(t,f)=>t.id==='accepted'?(f.family==='KaiTi'?.1:.5):t.id==='second'?(f.family==='SimHei'?.05:.6):2;
const independent=await runtime.autoMatchPartFonts({id:'independent',textConversion:{texts:[line('short',70)]}},job,clusterFonts);
assert.equal(independent.textConversion.texts[0].fontFamily,'SimSun');
globalThis.fontDistances=(t,f)=>t.id==='accepted'?(f.family==='KaiTi'?.8:1.1):2;
const relativeCluster=await runtime.autoMatchPartFonts({id:'relative-cluster',textConversion:{texts:[line('accepted',80),line('short',60)]}},job,clusterFonts);
ok('相对判定接受的行也可带动同簇未接受行',()=>{
 assert.deepEqual(relativeCluster.textConversion.texts.map(t=>t.fontFamily),['KaiTi','KaiTi']);assert.match(relativeCluster.textConversion.texts[1].partsFontNotice,/与同组.*可调整/);
});
globalThis.fontBlank=t=>t.id==='short';
const blankCluster=await runtime.autoMatchPartFonts({id:'blank-cluster',textConversion:{texts:[line('accepted',80),line('short',60)]}},job,clusterFonts);
ok('无墨迹行在有已接受同簇文字时仍保留兜底',()=>assert.equal(blankCluster.textConversion.texts[1].fontFamily,'SimSun'));
delete globalThis.fontBlank;
delete globalThis.fontDistances;globalThis.fontDistance=.01;
for(const [family,weight] of [['中文常规',undefined],['CJK Medium',400],['中文粗体',300]]){
 const registered={...font(family),weight},selected=await runtime.autoMatchPartFonts({id:family,textConversion:{texts:[{...t,confirmedText:'秋日'}]}},job,[registered]);
 ok('写入字重用登记值：'+family,()=>{assert.equal(selected.textConversion.texts[0].fontWeight,weight??400);});
}

// 只替换 Canvas 字节边界，验证逐字、双回退、缓存、异常墨迹与旧稿保护的真实逻辑。
let draws=0;const missing=new Set(['限','Z']),probeFonts=[];
globalThis.document={createElement(){let css='',glyph='';return {width:0,height:0,getContext(){return {
 set font(v){css=v;},get font(){return css;},clearRect(){},fillText(s){glyph=s;draws++;probeFonts.push(css);},
 measureText(){return {actualBoundingBoxAscent:/Tall CJK/.test(css)?80:22,actualBoundingBoxDescent:2};},
 getImageData(){const generic=/sans-serif$/.test(css)?2:1,known=css.includes('"'),bad=/Missing CJK|Missing Latin/.test(css)&&missing.has(glyph);return {data:new Uint8ClampedArray([known&&!bad?3:generic,0,0,255])};}
 };}};}};
ok('逐字探测不跳过中文名、不只测前8字；拉丁同样检查',()=>{
 assert.equal(q.partFontCoversText(font('Missing CJK'),'秋日天地玄黄宇宙洪荒限'),false);
 assert.equal(q.partFontCoversText(font('Missing Latin'),'AZ'),false);
 assert.equal(q.partFontCoversText(font('SimSun'),'秋日限'),true);
});
ok('字体加字符缓存复用，空白不绘制，双回退都比较',()=>{
 const before=draws;q.partFontCoversText(font('SimSun'),'秋 日\n限限');assert.equal(draws,before);
 assert.ok(probeFonts.some(s=>s.endsWith('serif'))&&probeFonts.some(s=>s.endsWith('sans-serif')));
});
ok('无注音名字但墨迹高度异常的字体也排除',()=>{
 assert.deepEqual(q.partFontCandidates('秋日',[font('Tall CJK')]),[]);
 assert.equal(q.partFontFallback('秋日',[font('Tall CJK')]),undefined);
});
const missingRows=await runtime.autoMatchPartFonts({id:'missing-all',textConversion:{texts:[{...t,confirmedText:'限'}]}},job,[font('Missing CJK')]);
ok('全部缺字保留最近字体并明确提示缺字，不展示缺字候选',()=>{
 const row=missingRows.textConversion.texts[0];assert.equal(row.fontFamily,'Missing CJK');assert.match(row.partsFontNotice,/缺.*限/);assert.deepEqual(row.partsFontCandidates,[]);
});
ok('旧稿已选缺字字体换兜底，字号与位置不变',()=>{
 const old={...t,confirmedText:'限',fontPostScriptName:'MissingCJK',fontFamily:'Missing CJK',fontSizePx:64.3,transform:[1,0,0,1,12.3,45.6]},next=runtime.ensurePartTextFont(old,[font('Missing CJK'),font('SimSun')]);
 assert.equal(next.fontFamily,'SimSun');assert.match(next.partsFontNotice,/缺.*限/);assert.equal(next.fontSizePx,old.fontSizePx);assert.deepEqual(next.transform,old.transform);
});
ok('超过命名字符上限时说明截断，重复导出保护不累积提示',()=>{
 const text=Array.from({length:q.PART_FONT_GLYPH_LIMIT+2},(_,i)=>String.fromCodePoint(0x4e00+i)).join('');
 const old={...t,confirmedText:text,fontPostScriptName:'SimSun',fontFamily:'SimSun',fontSizePx:40,lineHeightPx:48,baselinePx:34};
 const once=q.ensurePartTextFont(old,[font('SimSun')]),twice=q.ensurePartTextFont(once,[font('SimSun')]);
 assert.match(once.partsFontNotice,new RegExp(`仅检查前 ${q.PART_FONT_GLYPH_LIMIT}`));
 assert.equal(twice.partsFontNotice,once.partsFontNotice);
});
ok('未知中文名字只按真实覆盖入池，并逐字排除部分缺字字体',()=>{
 assert.ok(q.partFontCandidates('秋日',[font('Unclassified Font')]).some(f=>f.family==='Unclassified Font'));
 assert.deepEqual(q.partFontCandidates('秋日限',[font('Missing CJK')]),[]);
 const old={...t,confirmedText:'秋日',fontPostScriptName:'KaiTi',fontFamily:'KaiTi',fontConfirmed:true,partsFontNotice:'人工选择',transform:[1,0,0,1,12,34]};
 const saved=q.ensurePartTextFont(old,[font('KaiTi'),font('SimSun')]);assert.equal(saved.fontFamily,'KaiTi');assert.equal(saved.partsFontNotice,old.partsFontNotice);assert.deepEqual(saved.transform,old.transform);
});
delete globalThis.document;
const dir=resolve(process.env.MOMO_QA_EVIDENCE??'docs/qa/parts-workflow-20261104/p12x-fontfinal/unit');await mkdir(dir,{recursive:true});
await writeFile(resolve(dir,'results.json'),JSON.stringify({checks,count:checks.length},null,2));
