import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { cursorAsset, cursorCssValue } from '../../src/core/cursorTheme.ts';

// 只启动后台无头浏览器与本地文件页；不连接 MOMO 或任意网络来源。
const workspace=resolve(dirname(fileURLToPath(import.meta.url)),'../..');
const out=resolve(workspace,process.argv[2] || process.env.MOMO_QA_CURSOR_PREVIEW_OUT || 'work/qa/cursor-preview');
const require=createRequire(import.meta.url);
const { chromium }=require(process.env.MOMO_QA_PLAYWRIGHT || 'C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const manifest=JSON.parse(await readFile(resolve(out,'manifest.json'),'utf8'));
const svgs=await Promise.all(manifest.map(async item=>({...item,svg:await readFile(resolve(out,item.file),'utf8')})));
const browser=await chromium.launch({headless:true});
const page=await browser.newPage({viewport:{width:1360,height:1000},deviceScaleFactor:2});
const errors=[],network=[];
page.on('pageerror',error=>errors.push(error.message));
page.on('console',message=>{if(message.type()==='error') errors.push(message.text());});
await page.route('**/*',route=>{const url=route.request().url();if(url.startsWith('file:')||url.startsWith('data:'))return route.continue();network.push(url);return route.abort();});
try {
  await page.goto(pathToFileURL(resolve(out,'index.html')).href, { timeout: 120000 });
  await page.waitForFunction(()=>window.cursorPreviewQA&&document.querySelectorAll('[data-cursor-preview]').length===40);
  await page.evaluate(async()=>{await Promise.all([...document.images].map(image=>image.decode()));});
  const svgResults=await page.evaluate(records=>records.map(item=>{
    const doc=new DOMParser().parseFromString(item.svg,'image/svg+xml');
    const parsed=!doc.querySelector('parsererror')&&doc.documentElement.namespaceURI==='http://www.w3.org/2000/svg';
    const host=document.createElement('div');host.style.display='none';host.innerHTML=item.svg;document.body.append(host);
    const geometry=[...host.querySelectorAll('path[d]')].filter(path=>path.getAttribute('d')).every(path=>Number.isFinite(path.getTotalLength())&&path.getTotalLength()>0);
    host.remove();return {theme:item.theme,style:item.style,kind:item.kind,parsed,geometry};
  }),svgs);
  assert.ok(svgResults.every(result=>result.parsed&&result.geometry),'所有 SVG 必须通过浏览器 XML 与路径解析');
  await page.locator('#overview').screenshot({path:resolve(out,'comparison.png')});
  await page.screenshot({path:resolve(out,'all-semantics.png'),fullPage:true});
  for(const theme of ['light','dark','black']) {
    await page.evaluate(theme=>window.cursorPreviewQA.setTheme(theme),theme);
    await page.waitForFunction(theme=>document.documentElement.dataset.theme===theme,theme);
    const samples=await page.locator('[data-cursor-preview]').evaluateAll(nodes=>nodes.map(node=>({style:node.closest('[data-cursor-design]').dataset.cursorDesign,title:node.title,url:node.querySelector('img').getAttribute('src'),cursor:node.style.cursor})));
    assert.equal(samples.length,40);
    const kinds=['default','pointer','text','grab','grabbing','zoom-in','zoom-out','crosshair','ew-resize','not-allowed'];
    for(const [index,sample] of samples.entries()) {
      const kind=kinds[index%10];
      assert.equal(sample.url,cursorAsset(sample.style,kind,theme).url,'设置图片必须与真实资源同源');
      // 浏览器可能把 url 中的引号规范化，直接检查热点与语义部分。
      const expected=cursorCssValue(sample.style,kind,theme);
      assert.equal(sample.cursor.slice(sample.cursor.lastIndexOf(')')+1),expected.slice(expected.lastIndexOf(')')+1));
    }
    await page.locator('#picker-root').screenshot({path:resolve(out,`settings-${theme}.png`)});
  }
  for(const style of ['fine','paper','volume','ink']) {
    await page.locator(`button[data-cursor-design="${style}"]`).click();
    assert.equal(await page.evaluate(()=>window.cursorPreviewQA.state().cursorStyle),style);
    assert.equal(await page.locator(`button[data-cursor-design="${style}"]`).getAttribute('aria-pressed'),'true');
  }
  await page.getByRole('button',{name:'系统默认',exact:true}).click();
  assert.equal(await page.evaluate(()=>document.documentElement.style.getPropertyValue('--momo-cursor-default')),'');
  for(const width of [1024,850,560,360]) {
    await page.setViewportSize({width,height:900});
    const overflow=await page.locator('#picker-root').evaluate(root=>[root,...root.querySelectorAll('.cursor-style-option,.cursor-style-samples')].filter(node=>node.scrollWidth>node.clientWidth+1).map(node=>({class:node.className,width:node.clientWidth,scroll:node.scrollWidth})));
    assert.deepEqual(overflow,[],`${width}px 设置组件不应溢出`);
  }
  await page.locator('#picker-root').screenshot({path:resolve(out,'settings-narrow.png')});
  assert.deepEqual(network,[],'隔离审查不访问任何网络来源');
  assert.deepEqual(errors,[],'浏览器不得出现 SVG 路径或运行时错误');
  const result={svgCount:svgs.length,xmlAndGeometry:true,previewSourceMatch:true,themes:['light','dark','black'],responsiveWidths:[1024,850,560,360],selectionAndSystemRestore:true,networkRequests:network,pageErrors:errors,deviceScaleFactor:2};
  await writeFile(resolve(out,'browser-results.json'),JSON.stringify(result,null,2));
  console.log(`通过：${svgs.length} 个 SVG 的 XML/路径解析、三主题真实预览同源、选择与系统恢复、4 档宽度、2x 截图；网络请求 0。`);
} finally {await browser.close();}
