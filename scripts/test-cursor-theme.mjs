import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { cursorShape } from '../src/core/cursorShapes.ts';
import { CURSOR_CATALOG } from '../src/core/cursorCatalog.ts';
import { CURSOR_KINDS, cursorAsset, cursorCssValue, applyCursorStyle, normalizeCursorStyle, themeCursorDeclaration } from '../src/core/cursorTheme.ts';

const styles = ['ink','fine','paper','volume'];
const themes = ['light','dark','black'];
const svgOf = asset => decodeURIComponent(asset.url.slice('data:image/svg+xml,'.length));
const vars = new Map();
const attrs = new Map();
const root = { setAttribute:(k,v)=>attrs.set(k,v), getAttribute:k=>attrs.get(k), style:{setProperty:(k,v)=>vars.set(k,v),removeProperty:k=>vars.delete(k)} };
for (const value of [undefined,null,'invalid','url(remote)']) assert.equal(normalizeCursorStyle(value),'system');
for (const [old, current] of Object.entries({tech:'ink',pixel:'ink',sketch:'paper',minimal:'fine'})) assert.equal(normalizeCursorStyle(old),current);
for (const value of ['none','auto','inherit','var(--brush-cursor)','url(custom.cur), auto']) assert.equal(themeCursorDeclaration(value),value,'绘画工具与原生自动指针不能被改写');
assert.equal(themeCursorDeclaration('grabbing'),'var(--momo-cursor-grabbing, grabbing)');

const arrowTips = { ink:[5,3], fine:[6,4], paper:[4,4], volume:[5,4] };
const pointerTips = { ink:[13,3], fine:[14,3], paper:[12,3], volume:[14,3] };
const lensCenters = { ink:[12,12], fine:[13,13], paper:[13,13], volume:[13,13] };
let count = 0;
for (const style of styles) {
  for (const theme of themes) {
    root.setAttribute('data-theme',theme);
    applyCursorStyle(style,root);
    assert.equal(attrs.get('data-cursor-style'),style);
    assert.equal(vars.size,CURSOR_KINDS.length);
    for (const kind of CURSOR_KINDS) {
      const asset=cursorAsset(style,kind,theme), svg=svgOf(asset);
      count++;
      assert.ok(Number.isInteger(asset.x)&&Number.isInteger(asset.y)&&asset.x>=0&&asset.x<32&&asset.y>=0&&asset.y<32,`${style}/${kind} 热点在画布内`);
      assert.match(svg,/^<svg xmlns="http:\/\/www.w3.org\/2000\/svg" width="32" height="32" viewBox="0 0 32 32"/);
      assert.match(svg,/<\/svg>$/);
      assert.match(svg,/geometricPrecision/);
      assert.match(svg,/data-cursor-source="momo"/);
      assert.doesNotMatch(svg,/<(?:script|image|foreignObject|animate|filter)|href=|crispEdges|NaN|undefined|Infinity/);
      for (const [, reference] of svg.matchAll(/url\(#([^)]*)\)/g)) assert.ok(svg.includes(`id="${reference}"`),'SVG 内部引用必须有定义');
      const css=cursorCssValue(style,kind,theme);
      assert.equal(css,`url("${asset.url}") ${asset.x} ${asset.y}, ${kind}`,'CSS 与预览必须使用相同资源和热点，并保留语义回退');
      assert.equal(vars.get(`--momo-cursor-${kind}`),css,'三主题应用必须与生成资源一致');
      assert.equal(cursorCssValue('system',kind,theme),kind);
    }
  }
  for (const kind of CURSOR_KINDS) {
    const light=cursorAsset(style,kind,'light'),dark=cursorAsset(style,kind,'dark'),black=cursorAsset(style,kind,'black');
    assert.notEqual(light.url,dark.url,'白色主题需要深色材质');
    assert.equal(dark.url,black.url,'两个暗色主题共用亮色材质');
    assert.deepEqual([light.x,light.y],[dark.x,dark.y],'主题切换不改变热点');
    assert.deepEqual([black.x,black.y],[dark.x,dark.y]);
  }
  for (const [kinds, expected] of [[['default','copy','alias','help','context-menu'],arrowTips[style]],[['pointer'],pointerTips[style]],[['zoom-in','zoom-out'],lensCenters[style]],[['grab','grabbing','text','vertical-text','crosshair','cell','move','all-scroll','not-allowed','no-drop','wait','progress'],[16,16]]]) {
    for (const kind of kinds) {
      const asset=cursorAsset(style,kind);
      assert.deepEqual([asset.x,asset.y],expected,`${style}/${kind} 使用尖端、镜心或稳定掌心热点`);
    }
  }
  for (const kind of ['pointer','grab','grabbing']) assert.match(cursorShape(style,kind).d,/Z$/,'手型外轮廓闭合，内部分隔单独绘制');
  assert.equal(new Set(['pointer','grab','grabbing'].map(kind=>cursorShape(style,kind).d)).size,3,'点击、张手、握住必须分别设计');
  assert.notEqual(cursorAsset(style,'zoom-in').url,cursorAsset(style,'zoom-out').url,'放大和缩小必须区分');
  for (const kind of ['copy','alias','help','context-menu']) assert.notEqual(cursorAsset(style,kind).url,cursorAsset(style,'default').url,'箭头附加标记不能丢失');
  for (const [kinds, angle] of [[['col-resize','e-resize','w-resize','ew-resize'],0],[['row-resize','n-resize','s-resize','ns-resize'],90],[['ne-resize','sw-resize','nesw-resize'],-45],[['nw-resize','se-resize','nwse-resize'],45]]) {
    for (const kind of kinds) {
      assert.equal(cursorShape(style,kind).transform,`rotate(${angle} 16 16)`);
      const asset=cursorAsset(style,kind);
      assert.deepEqual([asset.x,asset.y],[16,16]);
    }
  }
  assert.equal(cursorShape(style,'vertical-text').transform,'rotate(90 16 16)');
}
for (const kind of CURSOR_KINDS) {
  assert.equal(new Set(styles.map(style=>cursorShape(style,kind).d)).size,4,kind+' 必须有四套独立轮廓，不能只换颜色');
  assert.equal(new Set(styles.map(style=>cursorAsset(style,kind).url)).size,4);
}
root.setAttribute('data-theme','light');applyCursorStyle('paper',root);
const lightCursor=vars.get('--momo-cursor-default');
root.setAttribute('data-theme','dark');applyCursorStyle('paper',root);
assert.notEqual(vars.get('--momo-cursor-default'),lightCursor,'主题切换重应用');
applyCursorStyle('system',root);assert.equal(vars.size,0,'恢复系统清掉全部自定义指针');
applyCursorStyle('ink',root);applyCursorStyle('invalid',root);assert.equal(vars.size,0,'无效配置回到系统');

// 历史目录不再参与运行时；固定来源与许可继续保留，避免素材溯源丢失。
for (const [key,icon] of Object.entries(CURSOR_CATALOG)) {
  const library=key.split(':')[0];
  assert.match(icon.source,/githubusercontent\.com\/.+\/[a-f0-9]{40}\//);
  assert.ok(icon.body.includes('<path'));
  const license=readFileSync(new URL(`../public/licenses/${library}-cursors.txt`,import.meta.url),'utf8');
  assert.match(license,/MIT License/);
  assert.ok(license.includes(icon.source.match(/\/[a-f0-9]{40}\//)[0].slice(1,-1)));
}
assert.match(readFileSync(new URL('../public/licenses/lucide-cursors.txt',import.meta.url),'utf8'),/ISC License/);
console.log(`通过：${count} 个三主题本地 SVG、四套独立轮廓、三种手势、热点、方向变换、附加标记、主题重应用、系统恢复、迁移与历史许可。`);
