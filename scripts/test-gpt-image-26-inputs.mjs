// GIF/SVG 的格式、安全与上传副本；全部在内存中运行，不访问模型或用户数据。
import assert from 'node:assert/strict';
import path from 'node:path';
import {createRequire} from 'node:module';
import {mkdir,writeFile} from 'node:fs/promises';
const require=createRequire(import.meta.url),root=process.cwd();
const {build}=createRequire(require.resolve('vite/package.json'))('esbuild');
const code=await build({stdin:{contents:"export * from './src/core/services/imageResult';export * from './src/core/sanitizeSvg';",resolveDir:root},bundle:true,write:false,platform:'node',format:'cjs'});
const module={exports:{}};new Function('module','exports','require',code.outputFiles[0].text)(module,module.exports,require);
const api=module.exports,checks=[];
const check=(name,run)=>{run();checks.push({name,passed:true});console.log('PASS '+name);};
const svg='<svg xmlns="http://www.w3.org/2000/svg" width="32" height="16" viewBox="0 0 32 16"><rect width="16" height="16" fill="red"/><circle cx="24" cy="8" r="6" fill="blue"/></svg>';
const b64=s=>Buffer.from(s).toString('base64');
const gif='R0lGODlhAgABAIAAAP8AAAD/ACH5BAEKAAAALAAAAAACAAEAAAICBAoAOw==';
const animatedGif=Buffer.from('47494638396101000100800000ff000000ff0021ff0b4e45545343415045322e30030100000021f904000a0000002c000000000100010000020244010021f904000a0000002c00000000010001000002024c01003b','hex').toString('base64');
check('文件头识别 PNG/JPEG/WebP/GIF/SVG 且优先于响应格式',()=>{
  for(const [value,mime]of [[gif,'image/gif'],[b64(svg),'image/svg+xml'],['iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB','image/png'],['/9j/4AAQSkZJRgABAQAAAQABAAD/2w==','image/jpeg'],['UklGRhYAAABXRUJQVlA4IAoAAACQAQCdASo=','image/webp']]){
    const notices=[];assert.match(api.normalizeImageResult(value,'','gif',n=>notices.push(n)),new RegExp('^data:'+mime.replace('+','\\+')+';base64,'));
    assert.equal(api.sniffImageMime(value),mime);assert.equal(notices.length,mime==='image/gif'?0:1);
  }
  assert.equal(api.normalizeImageResult('plain.png','https://fixture.invalid/v1'),'https://fixture.invalid/v1/plain.png');
});
check('GIF 首帧尺寸和 SVG width/height/viewBox，缺固定尺寸返回 null',()=>{
  assert.deepEqual(api.imageResultDimensions('data:image/gif;base64,'+gif),{w:2,h:1});
  assert.deepEqual(api.imageResultDimensions('data:image/svg+xml;base64,'+b64(svg)),{w:32,h:16});
  assert.deepEqual(api.imageResultDimensions('data:image/svg+xml;base64,'+b64('<svg viewBox="-4 -2 40 20"/>')),{w:40,h:20});
  assert.equal(api.imageResultDimensions('data:image/svg+xml;base64,'+b64('<svg xmlns="http://www.w3.org/2000/svg"><rect width="10" height="10"/></svg>')),null);
  assert.equal(api.imageResultDimensions('data:image/svg+xml;base64,'+b64('<svg stroke-width="2" stroke-height="3"><rect width="10" height="10"/></svg>')),null);
  assert.equal(api.imageResultDimensions('data:image/svg+xml;base64,'+b64('<svg width="'+('9'.repeat(400))+'" height="10"/>')),null);
});
check('SVG 清除脚本/事件/外链/实体与 CSS 外部资源，正常图形及内部引用保留',()=>{
  const unsafe=`<!DOCTYPE svg [<!ENTITY x SYSTEM "file:///secret">]><svg xmlns="http://www.w3.org/2000/svg" width="32" height="16" onload="alert(1)"><script>alert(1)</script><foreignObject><div>unsafe</div></foreignObject><rect id="r" width="10" height="10" fill="red" onclick='alert(2)'/><use href="#r"/><image href="https://evil.invalid/a"/><image xlink:href="&#104;ttps://evil.invalid/b"/><image href="file:///secret"/><path style="fill:url(https://evil.invalid/a)" d="M0 0L1 1"/><style>@import 'https://evil.invalid/a';</style></svg>`;
  const safe=api.sanitizeSvg(unsafe);assert.doesNotMatch(safe,/<script|onload|onclick|foreignObject|https:\/\/evil|file:|DOCTYPE|ENTITY|@import/i);assert.match(safe,/<rect[^>]*fill="red"/);assert.match(safe,/href="#r"/);
  assert.equal(api.sniffImageMime(b64(unsafe)),'image/svg+xml');const output=api.normalizeImageResult(b64(unsafe),'');assert.doesNotMatch(Buffer.from(output.split(',')[1],'base64').toString(),/<script|onload|onclick|evil\.invalid/i);
  assert.doesNotMatch(api.sanitizeSvg('<svg><rect fill="u\\72l(//external.invalid/p)"/></svg>'),/external\.invalid/);
  assert.match(api.sanitizeSvg('<svg><style>.red{fill:red}</style><rect class="red"/></svg>'),/\.red\{fill:red\}/);
});

const {chromium}=require('C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const browser=await chromium.launch({headless:true});
try{
  const bundle=await build({stdin:{contents:"import * as upload from './src/core/imageUpload';import * as pixels from './src/core/imagePixels';import {imageDims,imageDimsSync} from './src/core/imageInfo';import {uploadImageToComfy} from './src/core/services/comfy';window.g26Inputs={...upload,...pixels,imageDims,imageDimsSync,uploadImageToComfy};",resolveDir:root},bundle:true,write:false,platform:'browser',format:'iife',plugins:[{name:'拒绝外部资源',setup(b){b.onResolve({filter:/assetFiles$/},a=>({path:a.path,namespace:'fixture'}));b.onResolve({filter:/\/http$|^\.\/http$/},a=>({path:a.path,namespace:'http'}));b.onLoad({filter:/.*/,namespace:'fixture'},()=>({loader:'js',contents:"export const fetchBytes=async src=>{const data=window.g26FixtureBytes?.[src];if(!data)throw Error('不得访问外部图片');return {bytes:Uint8Array.from(atob(data.b64),c=>c.charCodeAt(0)),mime:data.mime};};"}));b.onLoad({filter:/.*/,namespace:'http'},()=>({loader:'js',contents:"export const trimBase=s=>s;export const readErrorBody=r=>r.text();export const xfetch=async(url,init)=>{if(!url.endsWith('/upload/image'))throw Error('禁止真实网络');const file=init.body.get('image');window.g26Uploaded={bytes:new Uint8Array(await file.arrayBuffer()),mime:file.type};return new Response(JSON.stringify({name:'fixture.png'}),{status:200});};"}));}}]});
  const page=await browser.newPage();await page.setContent('<!doctype html><body></body>');await page.addScriptTag({content:bundle.outputFiles[0].text});
  const report=await page.evaluate(async({svg,gif,animatedGif})=>{
    const q=window.g26Inputs,checks=[],check=(name,ok)=>{if(!ok)throw Error(name);checks.push({name,passed:true});};
    const svgUrl='data:image/svg+xml;base64,'+btoa(svg),gifUrl='data:image/gif;base64,'+gif;
    const pngHeader=src=>src.startsWith('data:image/png;base64,iVBORw0KGgo');
    const cfg={enabled:false,maxEdge:16,maxMP:0,maxMB:0};
    check('SVG viewBox 固有尺寸不采用浏览器默认值',(await q.imageDims('data:image/svg+xml;base64,'+btoa('<svg viewBox="0 0 40 10"/>'))).w===40);
    check('SVG 无固定尺寸返回 null',await q.imageDims('data:image/svg+xml;base64,'+btoa('<svg><rect width="2" height="2"/></svg>'))===null);
    const progress=[];
    for(const [name,src,width,height]of [['GIF',gifUrl,2,1],['SVG',svgUrl,16,8]]){
      const result=await q.prepareImageUpload([src],undefined,cfg,undefined,s=>progress.push(s));
      check(name+' 上传关闭压缩时仍转换 PNG',pngHeader(result.refImages[0]));
      const img=new Image();img.src=result.refImages[0];await img.decode();check(name+' 尺寸与上传上限正确',img.naturalWidth===width&&img.naturalHeight===height);
      const pixels=await q.readImagePixels(src);check(name+' 本地像素入口可解码',pixels.width>0&&pixels.height>0&&pixels.data.length===pixels.width*pixels.height*4);
      const bytes=await q.imagePixelBytes(src);check(name+' Worker 字节入口为 PNG',bytes.mime==='image/png'&&bytes.bytes[0]===137&&bytes.bytes[1]===80);
    }
    check('转换进度明确说明 PNG 第一帧',progress.some(s=>s.includes('已转成 PNG 第一帧')));
    const original=(await q.prepareImageUpload([gifUrl],undefined,cfg)).refImages[0];
    check('旧静态 PNG 关闭压缩时逐字节保留',(await q.prepareImageUpload([original],undefined,cfg)).refImages[0]===original);
    const pair=await q.prepareImageUpload([svgUrl],svgUrl,{enabled:true,maxEdge:8,maxMP:0,maxMB:0});
    const a=new Image(),b=new Image();a.src=pair.refImages[0];b.src=pair.mask;await Promise.all([a.decode(),b.decode()]);check('首图与叠加图按同坐标缩放',a.naturalWidth===8&&a.naturalHeight===4&&a.naturalWidth===b.naturalWidth&&a.naturalHeight===b.naturalHeight);
    const overlay=document.createElement('canvas');overlay.width=32;overlay.height=16;const paired=await q.prepareImageUpload([svgUrl],overlay.toDataURL(),cfg);b.src=paired.mask;await b.decode();check('SVG 首图与 PNG 标注同步缩放',b.naturalWidth===16&&b.naturalHeight===8);
    const animated=await q.prepareImageReference('data:image/gif;base64,'+animatedGif,cfg);await new Promise(r=>setTimeout(r,220));const first=await q.readImagePixels(animated);check('动画 GIF 只读取第一帧且不会随时间改变',first.data[0]===255&&first.data[1]===0&&first.width===1);
    window.g26FixtureBytes={'asset://localhost/no-extension':{b64:btoa(svg),mime:'application/octet-stream'}};
    check('无扩展名资产按文件头转 PNG',pngHeader(await q.prepareImageReference('asset://localhost/no-extension',cfg)));
    const sourceUrl = 'http://asset.localhost/denoise-image.png';
    window.g26FixtureBytes[sourceUrl] = { b64: original.split(',')[1], mime: 'application/octet-stream' };
    for (const enabled of [false, true]) {
      const result = await q.prepareImageUpload([sourceUrl], sourceUrl, { ...cfg, enabled });
      check('静态资产的参考图和蒙版含实际 PNG 字节（压缩' + enabled + '）', result.refImages[0] === original && result.mask === original);
    }
    window.g26FixtureBytes[sourceUrl] = { b64: '', mime: 'image/png' };
    try { await q.prepareImageUpload([sourceUrl], undefined, cfg); throw Error('错误地接受空图'); }
    catch (e) { check('空资产在发送前报错', e.message.includes('参考图为空')); }
    window.g26FixtureBytes[sourceUrl] = { b64: btoa('<!DOCTYPE html><html><body>Login required</body></html>'), mime: 'image/png' };
    let mislabeledError;
    try { await q.prepareImageUpload([sourceUrl], undefined, cfg); } catch(e) { mislabeledError=e; }
    check('扩展名与响应头均为 PNG 的错误网页在本地被拒绝', Boolean(mislabeledError));
    const entitySvg='data:image/svg+xml;base64,'+btoa('<svg width="&#51;2" height="&#49;6"><rect width="32" height="16" fill="red"/></svg>');
    const entityPair=await q.prepareImageUpload([entitySvg],overlay.toDataURL(),cfg);
    b.src=entityPair.mask;await b.decode();check('原 SVG 尺寸以数字实体表示时蒙版同步缩放',b.naturalWidth===16&&b.naturalHeight===8);
    const remotePair=await q.prepareImageUpload(['asset://localhost/no-extension'],overlay.toDataURL(),cfg);b.src=remotePair.mask;await b.decode();check('无扩展名资产与标注同步转换',pngHeader(remotePair.refImages[0])&&b.naturalWidth===16&&b.naturalHeight===8);
    const viewPair=await q.prepareImageUpload(['data:image/svg+xml;base64,'+btoa('<svg viewBox="0 0 32 16"><rect width="32" height="16" fill="red"/></svg>')],overlay.toDataURL(),cfg);check('viewBox-only 原图配标注不受浏览器默认尺寸干扰',pngHeader(viewPair.refImages[0]));
    await q.uploadImageToComfy('https://fixture.invalid','asset://localhost/no-extension',s=>progress.push(s));check('ComfyUI 实际上传副本为 PNG',window.g26Uploaded.mime==='image/png'&&window.g26Uploaded.bytes[0]===137&&window.g26Uploaded.bytes[1]===80);
    const svgBlob=URL.createObjectURL(new Blob([svg],{type:'image/svg+xml'}));window.g26FixtureBytes[svgBlob]={b64:btoa(svg),mime:'image/svg+xml'};try{check('Blob 参考转成 PNG',pngHeader(await q.prepareImageReference(svgBlob,cfg)));}finally{URL.revokeObjectURL(svgBlob);}
    try{await q.rasterizeImageBytes(new TextEncoder().encode('<svg width="1000000000000000000000" height="10"/>'),'image/svg+xml');check('拒绝异常巨大 SVG',false);}catch(e){check('异常巨大 SVG 提示清楚',e.message.includes('尺寸过大'));}
    try{await q.rasterizeImageBytes(new TextEncoder().encode(svg),'image/svg+xml',{maxEdge:8,maxMP:1,rejectOversize:true});check('本地处理可保留原超限拒绝规则',false);}catch(e){check('本地超限拒绝而非静默缩小',e.message.includes('超出本次处理上限'));}
    return checks;
  },{svg,gif,animatedGif});
  for(const item of report){checks.push(item);console.log('PASS '+item.name);}
}finally{await browser.close();}
if(process.env.MOMO_QA_EVIDENCE){await mkdir(process.env.MOMO_QA_EVIDENCE,{recursive:true});await writeFile(path.join(process.env.MOMO_QA_EVIDENCE,'gpt-image-26-inputs.json'),JSON.stringify({checks},null,2));}
console.log('通过 '+checks.length+' 项 GIF/SVG 输入与安全检查（无真实网络）。');
