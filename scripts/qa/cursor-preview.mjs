import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { runInNewContext } from 'node:vm';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CURSOR_KINDS, CURSOR_STYLES, cursorAsset, cursorCssValue } from '../../src/core/cursorTheme.ts';

// 所有审查产物留在本工作树；生成过程不访问网络或应用服务。
const workspace = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const baselineRevision = 'f0140e0830ad1b8b76d88531cffedf2d156902d2';
const out = resolve(workspace,process.argv[2] || process.env.MOMO_QA_CURSOR_PREVIEW_OUT || 'work/qa/cursor-preview');
await mkdir(resolve(out,'svg'),{recursive:true});
const styles=CURSOR_STYLES.filter(style=>style.value!=='system');
const themes=[['light','白色'],['dark','深空蓝'],['black','深邃黑']];
const primary=['default','pointer','text','grab','grabbing','zoom-in','zoom-out','crosshair','ew-resize','not-allowed'];
const names={default:'箭头',pointer:'点击','context-menu':'上下文菜单',help:'帮助',progress:'处理中',wait:'等待',cell:'单元格',crosshair:'十字',text:'文本','vertical-text':'竖排文本',alias:'快捷方式',copy:'复制',move:'移动','no-drop':'不可放置','not-allowed':'禁止',grab:'张手',grabbing:'握住','all-scroll':'全向滚动','col-resize':'列宽','row-resize':'行高','n-resize':'北向尺寸','e-resize':'东向尺寸','s-resize':'南向尺寸','w-resize':'西向尺寸','ne-resize':'东北尺寸','nw-resize':'西北尺寸','se-resize':'东南尺寸','sw-resize':'西南尺寸','ew-resize':'水平尺寸','ns-resize':'垂直尺寸','nesw-resize':'东北西南尺寸','nwse-resize':'西北东南尺寸','zoom-in':'放大','zoom-out':'缩小'};
const manifest=[];
for(const [theme] of themes) for(const {value:style} of styles) for(const kind of CURSOR_KINDS) {
  const asset=cursorAsset(style,kind,theme);
  const file=`svg/${theme}-${style}-${kind}.svg`;
  const svg=decodeURIComponent(asset.url.slice('data:image/svg+xml,'.length));
  await writeFile(resolve(out,file),svg);
  manifest.push({theme,style,kind,file,x:asset.x,y:asset.y,css:cursorCssValue(style,kind,theme)});
}
await writeFile(resolve(out,'manifest.json'),JSON.stringify(manifest,null,2));
const themeCss=await readFile(resolve(workspace,'src/styles/theme.css'),'utf8');
const scopedCss=themeCss.replaceAll(':root[data-theme=', '.theme-block[data-theme=');
const swatch=(theme,style,kind,detail=false)=>{
  const item=manifest.find(item=>item.theme===theme&&item.style===style&&item.kind===kind);
  return `<span class="swatch" data-style="${style}" data-kind="${kind}" data-theme="${theme}" data-x="${item.x}" data-y="${item.y}" style='cursor:${item.css}'><img width="32" height="32" src="${item.file}" alt="${names[kind]}"/>${detail?`<img width="64" height="64" src="${item.file}" alt="2倍细节"/><small>热点 ${item.x}, ${item.y}</small>`:''}</span>`;
};
const summary=themes.map(([theme,name])=>`<section class="theme-block" data-theme="${theme}"><h2>${name}<small>32px 原尺寸 · 悬停可试用</small></h2><div class="summary"><span></span>${primary.map(kind=>`<small>${names[kind]}</small>`).join('')}${styles.map(style=>`<b>${style.label}</b>${primary.map(kind=>swatch(theme,style.value,kind)).join('')}`).join('')}</div></section>`).join('');
const full=themes.map(([theme,name])=>`<section class="theme-block" data-theme="${theme}"><h2>${name} · 全部 ${CURSOR_KINDS.length} 种语义<small>32px + 64px 细节 · 坐标为 32px 热点</small></h2><div class="full"><span></span>${styles.map(style=>`<b>${style.label}</b>`).join('')}${CURSOR_KINDS.map(kind=>`<div><b>${names[kind]}</b><small>${kind}</small></div>${styles.map(style=>swatch(theme,style.value,kind,true)).join('')}`).join('')}</div></section>`).join('');
await writeFile(resolve(out,'index.html'),`<!doctype html><html lang="zh-CN" data-theme="light"><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/><title>MOMO 鼠标设计审查</title><link rel="stylesheet" href="picker.css"/><style>${themeCss}\n${scopedCss}
html,body{height:auto;overflow:visible}
body{margin:0;background:var(--bg-app);color:var(--text-1);font-family:var(--font-ui);font-size:var(--fs-13)}main{max-width:1280px;margin:auto;padding:var(--sp-6)}h1{font-size:var(--fs-20);margin:0 0 var(--sp-2)}h2{font-size:var(--fs-16);margin:0 0 var(--sp-4)}small{font-size:var(--fs-11);color:var(--text-2)}h2 small{margin-left:var(--sp-4);font-weight:400}p{color:var(--text-2)}.theme-block{background:var(--bg-canvas);color:var(--text-1);padding:var(--sp-5);border:1px solid var(--panel-border);border-radius:var(--r-md);margin:var(--sp-4) 0}.summary{display:grid;grid-template-columns:120px repeat(10,minmax(0,1fr));align-items:center;text-align:center;gap:var(--sp-2)}.summary>b{text-align:left;font-weight:600}.swatch{display:flex;justify-content:center;align-items:center;gap:var(--sp-3);padding:var(--sp-1);border-radius:var(--r-sm)}.swatch:hover{background:var(--hover)}img{flex-shrink:0}.full{display:grid;grid-template-columns:160px repeat(4,minmax(0,1fr));gap:var(--sp-2);align-items:center}.full>div small{display:block}.full .swatch{flex-wrap:wrap;border-bottom:1px solid var(--panel-border)}.full .swatch small{width:100%;text-align:center}#picker-root{padding:var(--sp-4);background:var(--panel-solid);border-radius:var(--r-md)}.picker-wrap{margin:var(--sp-6) 0}.picker-wrap>p{margin-top:var(--sp-3)}
</style></head><body><main><div id="overview"><h1>MOMO · 四套鼠标设计</h1><p>原创独立轮廓 / 三主题 / 相同语义与热点 / 系统原生回退</p>${summary}</div><div class="picker-wrap"><h2>实际设置组件 · 隔离设置桩</h2><div id="picker-root"></div><p>页面只加载视觉组件；无账户、持久化或生成请求。下方为全部语义与双倍细节。</p></div>${full}</main><script src="picker.js"></script></body></html>`);

// 复用现有 Vite 的 esbuild；不安装依赖，真实设置存储替换为本地纯桩。
const require=createRequire(import.meta.url);
const {build}=createRequire(require.resolve('vite'))('esbuild');
await build({absWorkingDir:workspace,entryPoints:['scripts/qa/cursor-preview-ui.tsx'],bundle:true,outfile:resolve(out,'picker.js'),format:'iife',jsx:'automatic',define:{'process.env.NODE_ENV':'"production"'},plugins:[{name:'隔离设置存储',setup(build){build.onResolve({filter:/core\/stores\/settingsStore$/},()=>({path:resolve(workspace,'scripts/qa/cursor-preview-store.ts')}));}}],logLevel:'warning'});

// 固定本轮快照，后续合并后重跑也不会把新设计误记成改版前状态。
const ts=require('typescript');
function baselineModule(file, dependencies={}) {
  const source=execFileSync('git',['show',`${baselineRevision}:${file}`],{cwd:workspace,encoding:'utf8'});
  const exports={};
  const js=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText;
  runInNewContext(js,{exports,require:name=>{if(!(name in dependencies))throw Error(`未授权的基线依赖：${name}`);return dependencies[name];}});
  return exports;
}
const catalog=baselineModule('src/core/cursorCatalog.ts');
const before=baselineModule('src/core/cursorShapes.ts',{'./cursorCatalog.ts':catalog});
const oldCell=(style,kind)=>{
  const shape=before.cursorShape(style,kind), icon=catalog.catalogCursor(style,kind);
  const source=icon ? `${icon.library==='tabler'?'Tabler':'Phosphor'} / MIT` : style==='fine'&&['grab','grabbing'].includes(kind)?'Lucide 改编 / ISC':'自绘';
  return `${source} · ${shape.x},${shape.y}`;
};
const newCell=(style,kind)=>{const asset=cursorAsset(style,kind);return `${asset.x},${asset.y}`;};
const inventory=CURSOR_KINDS.map(kind=>`| ${names[kind]} \`${kind}\` | ${styles.map(style=>oldCell(style.value,kind)).join(' | ')} | ${styles.map(style=>newCell(style.value,kind)).join(' / ')} |`).join('\n');
await writeFile(resolve(out,'README.md'),`# MOMO 鼠标样式审查记录\n\n基线：\`${baselineRevision}\`；审查产物生成于所选输出目录。\n\n打开 [完整对比页](index.html) 或 [三主题对比图](comparison.png)。对比页包含四套 × 34 种语义 × 三主题的 408 个 SVG，原尺寸 32px 与 64px 放大细节；设置区域直接使用真实 CursorStylePicker，存储替换为不持久化的纯桩。\n\n## 改版前来源、热点与许可盘点\n\n单元格为“来源 / 许可 · x,y”；热点为 32px 坐标。system 全部交给操作系统，来源、热点、大小与无障碍配置均由系统决定。最后一列为改版后 ink / fine / paper / volume 热点，四套现在全部使用本项目原创路径。\n\n| 语义 | ink（改前） | fine（改前） | paper（改前） | volume（改前） | 改后热点：ink / fine / paper / volume |\n|---|---|---|---|---|---|\n${inventory}\n\n## 现有设计问题与本轮处理\n\n- 混合材质：paper 的手型、镜框是 Tabler 线描，其他语义是折纸；volume 对应语义是 Phosphor 双色，其他语义是带多层高光的立体。改为各自完整原创形状，整套统一折面或圆润曲面。\n- 小尺寸清晰度：原材质有 3px 白边、两层平移阴影和装饰层，容易挤占 32px 内部细节；fine 点击外轮廓未闭合。现在用窄反差边、闭合手型与分离的内部线，不加模糊、偏移、动画。\n- 语义精度：原 \`context-menu\` 被 \`includes("text")\` 当成文本，热点 16,16。现在为箭头加菜单标记，热点跟随箭头尖端；测试覆盖该路径。\n- 拖动稳定：原 ink/fine 张手和握住热点有 1–2px 差异；现在四套都固定为掌心 16,16。箭头、点击分别使用尖端，放大缩小使用镜心。\n- 主题：白色主题分别为深石墨、深海蓝、莓果、靛紫；深空蓝和深邃黑使用银灰、冰蓝、暖金、淡紫。几何与热点不随主题改变；设置修改主题的现有重应用调用保留。\n- 高 DPI：仍是本地 32px SVG / CSS 变量机制。矢量资源可重栅格；审查提供 2x 浏览器截图与 64px 细节，不用 64px 游标替换 32px 逻辑大小。尚未在 Windows 多显示器 4K 与所有缩放比例下实测。\n\n## 四套设计定稿\n\n- ink / 曜石磨砂：紧凑、实心、明确的直线转折。减少材质噪声，强调一眼辨认的动作剪影。\n- fine / 精致线条：1.6px 独立线描；舒展的张手、收拢的握住与细长 I 形插入点，适合低干扰操作。\n- paper / 叠纸折光：切角手型、八角镜框、折翼箭头；窄接缝和有限折面贯穿全部语义。\n- volume / 琉璃立体：圆润指腹、胶囊尺寸箭头、柔和曲面与单次渐变；不使用膨胀高光或模糊。\n\n## 许可与交付边界\n\n未新增第三方素材。旧 Lucide（ISC）、Tabler（MIT）、Phosphor（MIT）许可及固定目录完整保留；原始目录与导入脚本不再参与当前运行时轮廓生成。\`public/licenses/momo-cursors.txt\` 说明原创与历史来源，不变更项目整体许可。\n\n没有修改 cursorStyle 键、五个取值或旧值迁移；没有修改原生/Rust、Agent runtime 或其他设置页。没有启动 MOMO、生成请求、安装依赖、提交或推送。\n\n默认输出目录为 \`work/qa/cursor-preview/\`（相对当前工作树），可通过首个位置参数或 \`MOMO_QA_CURSOR_PREVIEW_OUT\` 环境变量覆盖，参数优先。未交付 Figma。\n\n## 可复现验证\n\n- \`node --experimental-strip-types scripts/test-cursor-theme.mjs\`：408 个资源、轮廓互异、三手势、热点、方向、语义回退、旧配置、主题应用与历史许可。\n- \`node --experimental-strip-types scripts/qa/cursor-preview.mjs\`：生成本目录的 SVG、HTML、盘点表、设置组件桩。\n- \`node --experimental-strip-types scripts/qa/cursor-preview-check.mjs\`：浏览器 XML/路径解析、图像解码、真实设置组件同源、选择和系统恢复、1024/850/560/360px 无溢出、2x 截图、零网络请求；结果见 browser-results.json。\n- \`node G:/Project/momo智能画布/node_modules/typescript/bin/tsc --noEmit -p tsconfig.json\`：项目完整类型检查。\n\n截图使用已有 Playwright 依赖，路径可用 MOMO_QA_PLAYWRIGHT 覆盖；只运行后台无头浏览器，本页没有连接真实存储或原生桥接。\n`);
console.log(`已生成 ${manifest.length} 个 SVG、三主题完整 HTML 与真实设置组件桩：${out}`);
