/** 导出产物浏览器截图；使用已有 Vite，不打开 MOMO 或占用鼠标键盘。 */
import fs from 'node:fs/promises';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),{chromium}=require('C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
for(const key of ['TEMP','TMP','TMPDIR'])process.env[key]='G:/Project/momo智能画布/work/build-cache/tmp';
const dir='docs/qa/svg-structure-20261103';
const html=`<!doctype html><html lang="zh"><meta charset="utf-8"><title>SVG 结构复核</title><style>
:root{--paper:#f5f6f8;--ink:#172033;--line:#d3dae4;--tile:#dce2eb;--space:18px;--font:15px}body{margin:0;padding:24px;background:var(--paper);color:var(--ink);font:var(--font)/1.6 sans-serif}body[data-theme=blue]{--paper:#111c30;--ink:#e3ebfa;--line:#354962;--tile:#273853}body[data-theme=black]{--paper:#101114;--ink:#eeeef0;--line:#34363e;--tile:#252832}h1{font-size:22px;margin:0 0 8px}p{margin:0 0 20px}.grid{display:grid;grid-template-columns:repeat(3,1fr);gap:var(--space)}figure{margin:0;border:1px solid var(--line);padding:12px}figcaption{margin:0 0 10px}img{width:100%;height:310px;object-fit:contain;background:conic-gradient(var(--tile) 25%,transparent 0 50%,var(--tile) 0 75%,transparent 0) 0 0/20px 20px}section{margin-top:24px}code{word-break:break-all}ul{padding-left:20px}.detail{height:180px;overflow:auto;font-size:12px}@media(max-width:1100px){img{height:250px}}
</style><body><h1>结构化 SVG · 独立对象与透明背景</h1><p>真实导出 SVG 与独立 @napi-rs/canvas 栅格图；本页是隔离 QA 产物，不是桌面 GUI 验收。</p>
<div class="grid"><figure><figcaption>原图 · 192px 小黄鸭</figcaption><img src="/work/build-cache/vector-samples/duck-192.png"></figure><figure><figcaption>修复前 · 黑底与复合路径</figcaption><img src="duck-192-cpu-before.svg"></figure><figure><figcaption>修复后 · 白底形 / 填色 / 墨迹</figcaption><img src="duck-192-cpu-after.svg"></figure></div>
<section class="grid"><figure><figcaption>修复后 · 画板 1</figcaption><img src="board-1-cpu-after.svg"></figure><figure><figcaption>修复后 · 画板 2</figcaption><img src="board-2-cpu-after.svg"></figure><figure><figcaption>修复后 · 画板 3</figcaption><img src="board-3-cpu-after.svg"></figure></section>
<section><strong>小黄鸭真实 SVG 对象树</strong><ul class="detail" id="tree"></ul></section><script>
document.body.dataset.theme=new URLSearchParams(location.search).get('theme')||'light';
fetch('duck-192-cpu-after.svg').then(r=>r.text()).then(s=>{let xml=new DOMParser().parseFromString(s,'image/svg+xml');for(let n of xml.querySelectorAll('g,path')){let li=document.createElement('li');li.textContent=n.tagName+' · '+n.id;document.querySelector('#tree').append(li)}window.qaReady=true});
</script></body></html>`;
await fs.writeFile(`${dir}/preview.html`,html);
const browser=await chromium.launch({headless:true});
try{
 for(const width of [1024,1280,1440])for(const theme of ['light','blue','black']){
  const page=await browser.newPage({viewport:{width,height:1080},deviceScaleFactor:1});
  await page.goto(`http://[::1]:1430/${dir}/preview.html?theme=${theme}`, { timeout: 120000 });
  await page.waitForFunction(()=>window.qaReady);await page.evaluate(()=>Promise.all([...document.images].map(i=>i.decode())));
  await page.screenshot({path:`${dir}/preview-${theme}-${width}.png`,fullPage:true});
  await page.close();
 }
 console.log('PASS：真实导出 SVG，3种背景 × 1024/1280/1440，共9张隔离预览截图');
}finally{await browser.close();}
