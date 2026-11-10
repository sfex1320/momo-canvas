import assert from 'node:assert/strict';
import {nodePreviewMedia} from '../src/core/nodePreview.ts';
const preview = (type, data) => nodePreviewMedia({type, data});
for (const type of ['image', 'video']) {
 assert.deepEqual(preview(type, {src: '本地媒体'}), {src: '本地媒体', kind: type});
 assert.equal(preview(type, {src: ''}), null);
}
for (const type of ['imageGen', 'comfy', 'relight', 'multiAngle']) {
 const media = preview(type, {results: ['第一张', '当前图'], picked: 1});
 assert.equal(media.src, '当前图', `${type} 预览当前选图`);
 assert.equal(media.kind, 'image');
 assert.equal(preview(type, {results: ['第一张'], picked: 99}).src, '第一张', '旧记录选图越界仍可预览');
 assert.equal(preview(type, {results: []}), null);
}
for (const type of ['videoGen', 'videoDub', 'videoEnhance']) {
 assert.deepEqual(preview(type, {resultUrl: 'asset://视频.mp4'}), {src: 'asset://视频.mp4', kind: 'video'});
}
assert.equal(preview('comfy', {results: [], videoResults: ['视频结果']}).kind, 'video');
assert.equal(preview('comfy', {results: ['图片结果'], videoResults: ['视频结果']}).src, '图片结果', '与节点主结果显示一致');
assert.equal(preview('enhanceLocal', {result: '高清图'}).src, '高清图');
assert.equal(preview('relight', {results: ['打光图']}).compareUpstream, true);
assert.equal(preview('multiAngle', {results: ['多角度图']}).compareUpstream, true);
assert.equal(preview('vectorize', {svg: '<svg><path /></svg>'}).src, 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent('<svg><path /></svg>'));
assert.equal(preview('director', {outputUrl: 'asset://成片.mp4', cover: '封面图'}).kind, 'video');
assert.equal(preview('director', {cover: '封面图'}).src, '封面图');
assert.equal(preview('ecomImage', {result: '完整长图', slides: [{img: '切片'}]}).src, '完整长图');
assert.deepEqual(preview('ecomImage', {slides: [{img: '切片一'}, {}, {img: '切片三'}]}).images, ['切片一', '切片三']);
assert.deepEqual(preview('charCard', {
 deliverables: ['portrait', 'turnaround'], results: {portrait: ['立绘'], turnaround: ['三视图'], sheet: ['未勾选的设定卡']},
}).images, ['三视图', '立绘'], '角色预览与当前勾选素材的显示顺序一致');
for (const type of ['llmText', 'prompt', 'chat', 'audio', 'audioGen', 'note', 'combine', 'stylePreset', 'storyboard', 'group']) {
 assert.equal(preview(type, {result: '普通文字不是图片', cover: '非媒体节点封面'}), null, `${type} 不冒充图片输出`);
}
assert.equal(preview('charCard', {results: {}}), null);
assert.equal(preview('imageGen', null), null);
assert.equal(preview('imageGen', {results: [null, 123, '有效图片'], picked: 0}).src, '有效图片');
console.log('所有媒体类型预览、当前选图、角色清单、矢量结果及非媒体排除通过');
import {calculatePixels,pixelParamPairs} from '../src/core/pixelCalculator.ts';
import {dependencyWarnings} from '../src/core/comfySync/classify.ts';
assert.deepEqual(calculatePixels('k',4,1,1,0,0,16),{width:4096,height:4096,pixels:16777216,mp:16.777216,k:4,ratio:'1:1'});
assert.equal(calculatePixels('k',4,9,16,0,0,16).height,4096);
assert.equal(calculatePixels('k',4,9,16,0,0,16).width,2304);
assert.equal(calculatePixels('mp',8,1,1,0,0,16).width,2832);
assert.equal(calculatePixels('size',0,0,0,1080,1920,1).ratio,'9:16');
assert.equal(calculatePixels('k',-1,1,1,0,0,16),null);
assert.equal(calculatePixels('mp',1e12,1,1,0,0,16),null);
assert.equal(calculatePixels('size',0,0,0,NaN,1920,1),null);
const p=(nodeId,input)=>({nodeId,input,key:nodeId+'.'+input,kind:'number',value:1024,label:input});
assert.equal(pixelParamPairs([p('1','width'),p('2','height')]).length,0,'不能跨节点配错宽高');
assert.equal(pixelParamPairs([p('1','width'),p('1','height'),p('2','width'),p('2','height')]).length,2);
const warnings=dependencyWarnings({nodes:[{type:'Fast Groups Bypasser (rgthree)'},{type:'Fast Groups Muter (rgthree)'},{type:'Power Lora Loader (rgthree)'}]},{});
assert.equal(warnings.length,1);assert.match(warnings[0],/Power Lora/);
console.log('尺寸计算、宽高配对、前端虚拟节点诊断通过');
import {createRequire} from 'node:module';
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
const require=createRequire(import.meta.url);
const {build}=createRequire(require.resolve('vite/package.json'))('esbuild');
const dir=await mkdtemp(join(tmpdir(),'momo-virtual-node-'));
try {
 const built=await build({entryPoints:[resolve('src/modules/comfy/frontendConvert.ts')],bundle:true,platform:'node',format:'cjs',write:false,plugins:[{name:'仅隔离执行服务',setup(b){b.onResolve({filter:/core\/services\/comfy$/},()=>({path:'comfy',namespace:'mock'}));b.onLoad({filter:/.*/,namespace:'mock'},()=>({contents:'export const pruneDisabled=(wf)=>wf;',loader:'js'}));}}]});
 const file=join(dir,'converter.cjs');await writeFile(file,built.outputFiles[0].contents);
 const {convertFrontendWorkflow}=require(file);
 const result=convertFrontendWorkflow({nodes:[{id:1,type:'Fast Groups Bypasser (rgthree)'},{id:2,type:'Fast Groups Muter (rgthree)'},{id:3,type:'SaveImage',inputs:[],widgets_values:['测试']}],links:[]},{SaveImage:{input:{required:{filename_prefix:['STRING',{}]}}}});
 assert.deepEqual(Object.keys(result.workflow),['3']);
 assert.equal(result.workflow['3'].inputs.filename_prefix,'测试');
 assert.equal(result.warnings.length,0);
 console.log('前端控制节点转换过滤通过，正常节点参数保持');
} finally {await rm(dir,{recursive:true,force:true});}
