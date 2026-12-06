import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {createRequire} from 'node:module';

const root=process.cwd(),cache=path.resolve(process.env.MOMO_QA_CACHE??'work/build-cache/stk-caption/core');
await fs.mkdir(cache,{recursive:true});Object.assign(process.env,{TEMP:cache,TMP:cache,TMPDIR:cache});
assert(await fs.access('src/core/imageCaption.ts').then(()=>true,()=>false),'本地配字核心模块尚未实现');
const require=createRequire(import.meta.url),{build}=createRequire(require.resolve('vite/package.json'))('esbuild');
const built=await build({stdin:{contents:"export * from './src/core/imageCaption'; export * from './src/core/services/codexOutputSchema';",resolveDir:root},bundle:true,platform:'node',format:'cjs',write:false,logLevel:'silent'});
const mod={exports:{}};new Function('module','exports','require',built.outputFiles[0].text)(mod,mod.exports,require);
const {CAPTION_FIELDS,CAPTION_FIELD_SCHEMAS,CAPTION_FONTS,CARTOON_CAPTION_FONTS,normalizeCaptionSpec,validateCaptionSpec,getCaptionFonts,resolveCaptionFont,layoutCaption,renderCaption}=mod.exports;
let checks=0;const ok=(value,message)=>{assert(value,message);checks++;};
const equal=(actual,want,message)=>{assert.deepEqual(actual,want,message);checks++;};
const rejected=(value,pattern)=>{assert.throws(()=>validateCaptionSpec(value),pattern);checks++;};
// 删除任一校验、让换行算作字数或错误使用 UTF-16 长度，都应使这些用例失败。
equal(normalizeCaptionSpec({text:'收到'}),{text:'收到',position:'bottom',size:'auto',color:'#ffffff',strokeColor:'#000000',strokeWidth:.14,font:'auto',bold:true,captionStyle:'default'});
equal(normalizeCaptionSpec({text:' 好 的\r\n谢谢 '} ).text,' 好 的\n谢谢 ');
assert.doesNotThrow(()=>validateCaptionSpec({text:'😀'.repeat(40)}));checks++;
assert.doesNotThrow(()=>validateCaptionSpec({text:'收'.repeat(20)+'\n'+'到'.repeat(20),strokeWidth:0,color:'#abc'}));checks++;
for(const text of ['', '  ', '\n', '字'.repeat(41), '一\n二\n三', '一\t二'])rejected({text},/文字|字|行/);
for(const size of [0,.059,.301,Infinity,NaN,'large'])rejected({text:'收到',size},/字号/);
for(const strokeWidth of [-.01,.51,Infinity,'0.1'])rejected({text:'收到',strokeWidth},/描边/);
for(const color of ['white','#12','#abcd','#12345678','#gggggg'])rejected({text:'收到',color},/颜色/);
rejected({text:'收到',strokeColor:'black'},/颜色/);rejected({text:'收到',position:'left'},/位置/);
rejected({text:'收到',font:'非法,字体'},/字体/);rejected({text:'收到',captionStyle:'comic'},/样式/);rejected({text:'收到',bold:'true'},/粗体/);
for(const key of ['position','size','color','strokeColor','strokeWidth','font','bold','captionStyle'])rejected({text:'收到',[key]:null},/位置|字号|颜色|描边|字体|粗体|样式/);
equal(CAPTION_FIELDS,['text','position','size','color','strokeColor','strokeWidth','font','bold','captionStyle']);
ok(CAPTION_FIELDS.every(key=>CAPTION_FIELD_SCHEMAS[key]),'Agent 的每个字段均有共享 schema');
// Codex 会员传输会递归检查 anyOf；缺少显式类型会让整个输出合同退回。
for(const schema of Object.values(CAPTION_FIELD_SCHEMAS)){const transport=mod.exports.sanitizeCodexOutputSchema(schema);equal(mod.exports.codexOutputSchemaTypeIncompatibility(transport),undefined,'每个配字字段及联合分支都能通过会员传输类型检查');equal(mod.exports.codexOutputSchemaIncompatibility(transport),undefined,'配字字段不使用会员传输不支持的Schema结构');}
const textSchema=CAPTION_FIELD_SCHEMAS.text;
const schemaAccepts=text=>Array.from(text).length<=textSchema.maxLength&&new RegExp(textSchema.pattern,'u').test(text)&&textSchema.anyOf.some(v=>Array.from(text).length<=v.maxLength&&new RegExp(v.pattern,'u').test(text));
for(const text of ['收到','😀'.repeat(40),'字'.repeat(20)+'\n'+'字'.repeat(20)])ok(schemaAccepts(text),'文字 schema 接受40字和手动两行');
for(const text of ['字'.repeat(41),'一\n二\n三','  ','一\t二'])ok(!schemaAccepts(text),'文字 schema 同样拒绝超长、多行和空文字');

// 实测宽度的差异才证明字体可用；这个可注入测宽边界替代浏览器，不模拟字体判断函数本身。
const withFonts=(installed)=>(text,size,font)=>Array.from(text).length*size*(installed.some(name=>font.includes(name))?1:.6);
const first=CAPTION_FONTS[0].value,third=CAPTION_FONTS[2].value,fifth=CAPTION_FONTS[4].value;
const available=withFonts([third,fifth]);
equal(new Set(getCaptionFonts(available).map(font=>font.label)).size,getCaptionFonts(available).length,'字体别名不能重复显示');
equal(getCaptionFonts(available).filter(v=>v.available).map(v=>v.value),[third,fifth]);
equal(resolveCaptionFont('auto',available),third);equal(resolveCaptionFont(first,available),third);
equal(resolveCaptionFont(fifth,available),fifth);equal(resolveCaptionFont('auto',withFonts([])),'sans-serif');
const cartoonFirst=CARTOON_CAPTION_FONTS[0].value,cartoonSecond=CARTOON_CAPTION_FONTS.find(row=>row.value==='HYPangDunDun').value;
equal(resolveCaptionFont('auto',withFonts([first,cartoonSecond,cartoonFirst]),'cartoon'),cartoonFirst,'卡通字体按固定顺序优先，不被默认字体抢先');
equal(resolveCaptionFont('auto',withFonts([first,cartoonSecond]),'cartoon'),cartoonSecond,'第一款缺失时选择下一款实际测宽可用字体');
equal(resolveCaptionFont('auto',withFonts([first]),'cartoon'),first,'卡通字体都不可用时退回实际默认字体');
equal(resolveCaptionFont('本机新安装中文字体',withFonts(['本机新安装中文字体'])),'本机新安装中文字体','字体枚举得到的真实字体不受固定候选列表限制');
equal(resolveCaptionFont('未安装字体',withFonts([first])),first,'任意未安装字体必须测宽后如实退回');
const cartoonSpec=normalizeCaptionSpec({text:'收到',captionStyle:'cartoon'});equal(cartoonSpec.strokeWidth,.22);equal(normalizeCaptionSpec({...cartoonSpec,color:'#ffde59',strokeWidth:.3}).color,'#ffde59');
const cartoonLayout=layoutCaption({text:'收到',captionStyle:'cartoon'},400,400,withFonts([first,cartoonFirst]));equal(cartoonLayout.fontUsed,cartoonFirst);equal(cartoonLayout.fontFallback,false);
const explicitFont=layoutCaption({text:'收到',captionStyle:'cartoon',font:first},400,400,withFonts([first,cartoonFirst]));equal(explicitFont.fontUsed,first);equal(explicitFont.fontFallback,false,'主动选择普通字体时不能谎称未安装卡通字体');
const cartoonFallback=layoutCaption({text:'收到',captionStyle:'cartoon'},400,400,withFonts([first]));equal(cartoonFallback.fontUsed,first);equal(cartoonFallback.fontFallback,true,'结果必须记录卡通字体回退');
const measure=withFonts([first]);
const inside=(layout,width,height)=>{
  const margin=Math.ceil(Math.min(width,height)*.04),b=layout.box;
  ok(b.x>=margin&&b.y>=margin&&b.x+b.w<=width-margin&&b.y+b.h<=height-margin,'文字及描边始终保留短边 4% 边距');
  ok(layout.fontSize>0&&Number.isFinite(layout.fontSize),'字号为有限正数');
  ok(layout.lines.every(line=>line.y>=b.y&&line.y<=b.y+b.h&&line.x>=b.x&&line.x+line.width<=b.x+b.w),'基线与文字范围在外框内');
};
const one=layoutCaption({text:'收到'},400,400,measure);inside(one,400,400);equal(one.lines.map(v=>v.text),['收到']);equal(one.fontUsed,first);
const manual=layoutCaption({text:'收到\n谢谢老板'},400,400,measure);inside(manual,400,400);equal(manual.lines.map(v=>v.text),['收到','谢谢老板']);ok(manual.lines[1].y>manual.lines[0].y,'第二行基线在第一行之下');
const wrapped=layoutCaption({text:'好'.repeat(10)},400,400,measure);inside(wrapped,400,400);equal(wrapped.lines.length,2);equal(wrapped.lines.map(v=>v.text).join(''),'好'.repeat(10));
const shrunk=layoutCaption({text:'收'.repeat(40),size:.3},200,400,measure);inside(shrunk,200,400);equal(shrunk.lines.length,2);ok(shrunk.fontSize<12,'40 字不截断且会缩小到比例下限以下以完整放入');equal(shrunk.lines.map(v=>v.text).join(''),'收'.repeat(40));
const bottom=one,top=layoutCaption({text:'收到',position:'top'},400,400,measure),center=layoutCaption({text:'收到',position:'center'},400,400,measure);
inside(top,400,400);inside(center,400,400);equal(top.box.y,16);equal(bottom.box.y+bottom.box.h,384);ok(Math.abs(center.box.y+center.box.h/2-200)<=.5,'居中位置按整体文字框居中');
const unstroked=layoutCaption({text:'收到',strokeWidth:0},400,400,measure),thick=layoutCaption({text:'收到',strokeWidth:.4},400,400,measure);
ok(thick.box.w>unstroked.box.w&&thick.box.h>unstroked.box.h,'描边扩大返回外框');inside(thick,400,400);
const overhang=(text,size,font,bold)=>({width:measure(text,size,font,bold),actualBoundingBoxLeft:size*.2,actualBoundingBoxRight:measure(text,size,font,bold)+size*.3,actualBoundingBoxAscent:size*.95,actualBoundingBoxDescent:size*.25});
const over=layoutCaption({text:'字'.repeat(20),size:.3},220,110,overhang);inside(over,220,110);equal(over.lines.map(v=>v.text).join(''),'字'.repeat(20));
const radius=over.fontSize*.14/2;
ok(over.lines.every(line=>line.x-over.fontSize*.2-radius>=over.box.x&&line.x+line.width+over.fontSize*.3+radius<=over.box.x+over.box.w&&line.y-over.fontSize*.95-radius>=over.box.y&&line.y+over.fontSize*.25+radius<=over.box.y+over.box.h),'倾斜字形的左右溢出、上升部、下降部与描边都被外框包含');
for(const [width,height] of [[800,100],[100,800],[55,55],[4096,4096]])for(const position of ['top','center','bottom'])inside(layoutCaption({text:'一二三四五六七八九十十一十二十三十四十五十六十七十八',position,strokeWidth:.5},width,height,measure),width,height);
assert.throws(()=>layoutCaption({text:'收到'},0,10,measure),/尺寸/);checks++;
assert.throws(()=>layoutCaption({text:'收到'},100,100,()=>NaN),/测量/);checks++;

// GIF 内容伪装成 PNG 也必须在任何 DOM 解码或第一帧转换前拒绝。
const gif='R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
for(const mime of ['image/gif','image/png']){await assert.rejects(renderCaption(`data:${mime};base64,${gif}`,{text:'收到'}),/动图暂不支持本地配字，可以先转成静态图/);checks++;}
const blob=URL.createObjectURL(new Blob([Buffer.from(gif,'base64')],{type:'image/png'}));
try{await assert.rejects(renderCaption(blob,{text:'收到'}),/动图暂不支持本地配字/);checks++;}finally{URL.revokeObjectURL(blob);}
const abort=new AbortController();abort.abort();await assert.rejects(renderCaption('data:image/png;base64,AA==',{text:'收到'},abort.signal),{name:'AbortError'});checks++;
const evidence=path.resolve(process.env.MOMO_QA_EVIDENCE??cache);await fs.mkdir(evidence,{recursive:true});await fs.writeFile(path.join(evidence,'caption-unit-summary.json'),JSON.stringify({exitCode:0,checks,areas:['validation','unicode','layout','manual/automatic wrapping','shrink','margin','positions','stroke/overhang bounds','font fallback','cartoon ordered fallback and outline','GIF sniff','abort']},null,2));
console.log(`PASS ${checks} caption layout/validation/font/GIF assertions`);
