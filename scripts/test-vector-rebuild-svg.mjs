// 根端独立攻击/格式回归：直接执行待审源码，不复制安全算法，不改验收断言。
import {createRequire} from 'node:module';
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const source=process.argv[2]??path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const dir=path.resolve(process.env.MOMO_QA_EVIDENCE??'work/build-cache/qa/vector-rebuild-svg');
await fs.mkdir(dir,{recursive:true});
const req=createRequire(path.join(source,'package.json'));
const {build}=createRequire(req.resolve('vite/package.json'))('esbuild');
const result=await build({entryPoints:[path.join(source,'src/core/vectorRebuild/svgAudit.ts')],bundle:true,platform:'browser',format:'iife',globalName:'vectorAudit',write:false});
const browserRequire=createRequire('C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/placeholder.js');
const {chromium}=browserRequire('playwright');
const wrap=body=>`<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20">${body}</svg>`;
const cases=[
 ['受控可编辑文字',wrap('<text xml:space="preserve" font-family="ArialMT" font-weight="400" font-style="normal" font-size="12" letter-spacing="0" text-anchor="start" fill="#181818" transform="matrix(1 0 0 1 2 2)"><tspan x="0" y="12">AB &amp; 中文</tspan></text>'),true],
 ['文字外链',wrap('<text font-family="url(https://bad.invalid)">AB</text>'),false],
 ['文字嵌套脚本',wrap('<text><script>bad</script></text>'),false],
 ['tspan不能游离',wrap('<tspan x="0" y="12">AB</tspan>'),false],
 ['文字数值无效',wrap('<text font-size="NaN">AB</text>'),false],
 ['文字矩阵尾部非法',wrap('<text transform="matrix(1 0 0 1 2 2 injected)">AB</text>'),false],
 ['文字超字符预算',wrap('<text>'+('字'.repeat(16385))+'</text>'),false],
 ['xml属性限定space',wrap('<text xml:lang="zh">AB</text>'),false],
 ['文字不能嵌图形',wrap('<text><path d="M0 0L1 1"/></text>'),false],
 ['渐变自引用',wrap('<defs><linearGradient id="g" href="#g"/></defs><path fill="url(#g)" d="M0 0L10 0L0 10Z"/>'),false],
 ['clipPath递归引用',wrap('<defs><clipPath id="c"><path d="M0 0L10 0L0 10Z" clip-path="url(#c)"/></clipPath></defs><path d="M0 0L10 0L0 10Z" clip-path="url(#c)"/>'),false],
 ['路径非有限坐标',wrap('<path d="M0 0L1e999 1"/>'),false],
 ['单路径2000001命令超过几何预算',wrap('<path d="M0 0'+('L1 1'.repeat(2_000_001))+'"/>'),false],
 ['正常本地渐变链',wrap('<defs><linearGradient id="g1"><stop offset="0" stop-color="#000"/><stop offset="1" stop-color="#fff"/></linearGradient><linearGradient id="g2" href="#g1"/></defs><path fill="url(#g2)" d="M0 0L10 0L0 10Z"/>'),true],
 ['正常SVG',wrap('<path d="M0 0L10 0L0 10Z" fill="#fff"/>'),true],
 ['metadata中脚本',wrap('<metadata><script>alert(1)</script></metadata>'),false],
 ['实体编码外部URL',wrap('<path fill="url(&#104;ttps://example.invalid/a.svg#p)" d="M0 0L1 1"/>'),false],
 ['CSS外部URL协议不限http',wrap('<path style="fill:url(ftp://example.invalid/a.svg#p)" d="M0 0L1 1"/>'),false],
 ['错误namespace','<svg xmlns="https://example.invalid/fake"><path d="M0 0L1 1"/></svg>',false],
 ['重复属性',wrap('<path d="M0 0L1 1" fill="red" fill="blue"/>'),false],
 ['无引号属性',wrap('<path d="M0 0L1 1" fill=red/>'),false],
 ['文档根外文本','injected'+wrap('<path d="M0 0L1 1"/>'),false],
 ['样式表处理指令','<?xml-stylesheet href="https://example.invalid/a.css"?>'+wrap('<path d="M0 0L1 1"/>'),false],
 ['未知属性',wrap('<path d="M0 0L1 1" arbitrary="value"/>'),false],
 ['嵌入位图',wrap('<image href="data:image/png;base64,AA=="/>'),false],
 ['外部DTD','<!DOCTYPE svg SYSTEM "file:///secret">'+wrap(''),false],
];
for(const tag of ['linearGradient','radialGradient']){
 for(const value of ['auto','sRGB','linearRGB']){
  cases.push([`${tag}合法色彩插值${value}`,wrap(`<defs><${tag} id="g" color-interpolation="${value}"><stop offset="0" stop-color="#ff0000"/><stop offset="1" stop-color="#0000ff"/></${tag}></defs><path fill="url(#g)" d="M0 0H20V20H0Z"/>`),true,{tag,value}]);
 }
 for(const value of ['', 'unknown', 'linearrgb', 'sRGB linearRGB', 'url(#g)', 'url(https://example.invalid/g.svg#g)', 'javascript:alert(1)', 'linearRGB;fill:red']){
  cases.push([`${tag}拒绝非法色彩插值${JSON.stringify(value)}`,wrap(`<defs><${tag} id="g" color-interpolation="${value}"/></defs><path fill="url(#g)" d="M0 0H20V20H0Z"/>`),false]);
 }
}
for(const tag of ['path','g','svg','stop']){
 cases.push([`${tag}不扩展色彩插值属性`,wrap(`<${tag} color-interpolation="linearRGB"/>`),false]);
}
let rows;const browser=await chromium.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
try {const page=await browser.newPage();await page.setContent('<!doctype html><title>SVG隔离安全回归</title>');await page.addScriptTag({content:result.outputFiles[0].text});
 rows=await page.evaluate(cases=>cases.map(([name,svg,expected,gradient])=>{
  const r=globalThis.vectorAudit.auditSvg(svg);
  const gradientPreserved=!gradient || (r.ok && globalThis.vectorAudit.auditSvg(r.svg).ok && new DOMParser().parseFromString(r.svg,'image/svg+xml').querySelector(gradient.tag)?.getAttribute('color-interpolation')===gradient.value);
  return{name,expected,actual:r.ok,passed:r.ok===expected&&gradientPreserved,reason:r.reason??null,...(gradient?{gradientPreserved}:{})};
 }),cases);
}finally{await browser.close();}
await fs.writeFile(path.join(dir,'review-independent-svg-results.json'),JSON.stringify({scope:'独立根端审查；不代表产品GUI或真实引擎验收',source,rows},null,2));
for(const r of rows)console.log(`${r.passed?'PASS':'FAIL'} ${r.name}: ${r.actual} expected ${r.expected}`);
process.exitCode=rows.every(r=>r.passed)?0:1;

