import { cursorShape } from "../src/core/cursorShapes.ts";
import { CURSOR_CATALOG } from "../src/core/cursorCatalog.ts";
import assert from 'node:assert/strict';
import { CURSOR_KINDS, cursorAsset, cursorCssValue, applyCursorStyle, normalizeCursorStyle, themeCursorDeclaration } from '../src/core/cursorTheme.ts';
for (const value of [undefined,null,'invalid','url(remote)']) assert.equal(normalizeCursorStyle(value),'system');
const vars = new Map();
const root = {setAttribute(k,v){this[k]=v;},style:{setProperty:(k,v)=>vars.set(k,v),removeProperty:k=>vars.delete(k)}};
for (const style of ['ink','fine','paper','volume']) {
  applyCursorStyle(style,root);
  assert.equal(vars.size,CURSOR_KINDS.length);
  for (const kind of CURSOR_KINDS) {
    const asset=cursorAsset(style,kind),svg=decodeURIComponent(asset.url.split(',')[1]);
    assert.ok(asset.x>=0&&asset.x<32&&asset.y>=0&&asset.y<32);
    assert.match(svg,/width="32" height="32"/);
    assert.doesNotMatch(svg,/<(?:script|image|foreignObject)|href=/);
    assert.ok(vars.get(`--momo-cursor-${kind}`).endsWith(`, ${kind}`));
    assert.equal(cursorCssValue('system',kind),kind);
  }
}
applyCursorStyle('system',root);assert.equal(vars.size,0,'恢复系统必须清掉全部自定义指针');
assert.equal(themeCursorDeclaration('grabbing'),'var(--momo-cursor-grabbing, grabbing)');
for(const value of ['none','auto','inherit','var(--brush-cursor)','url(custom.cur), auto']) assert.equal(themeCursorDeclaration(value),value,'绘画工具与原生自动指针不能被改写');
assert.equal(normalizeCursorStyle('tech'),'ink');
assert.equal(normalizeCursorStyle('pixel'),'ink');
assert.equal(normalizeCursorStyle('sketch'),'paper');
assert.equal(normalizeCursorStyle('minimal'),'fine');
for (const kind of CURSOR_KINDS) {
  const assets=['ink','fine','paper','volume'].map(style=>decodeURIComponent(cursorAsset(style,kind).url.split(',')[1]));
  assert.equal(new Set(assets).size,4,'每个语义都需要完整四套外观');
  for(const svg of assets) { assert.doesNotMatch(svg,/crispEdges/); assert.match(svg,/geometricPrecision/); }
  if (['pointer','grab','grabbing','zoom-in','zoom-out'].includes(kind)) {
    assert.match(assets[2],/data-cursor-source="tabler"/,'叠纸抓手与镜框必须走官方素材');
    assert.match(assets[3],/data-cursor-source="phosphor"/,'琉璃抓手与镜框必须走官方素材');
    for (const svg of assets.slice(2)) assert.doesNotMatch(svg,/clipPath|linearGradient/,'手型不得再叠加折面或膨胀高光');
  } else {
    assert.match(assets[2],/clipPath/,'叠纸其他语义保留折面');
    assert.match(assets[3],/linearGradient/,'立体其他语义保留体积光');
  }
}
console.log('四套指针全部语义、热点、离线资源、系统恢复及 CSS 回退通过');

for(const style of ['ink','fine','paper','volume']) for(const kind of CURSOR_KINDS) {
  const light=cursorAsset(style,kind,'light'),dark=cursorAsset(style,kind,'dark'),black=cursorAsset(style,kind,'black');
  assert.notEqual(light.url,dark.url,'白色主题需要独立深色材质');
  assert.equal(dark.url,black.url,'深色主题保持原亮色材质');
  assert.deepEqual([light.x,light.y],[dark.x,dark.y],'主题切换不能改变热点');
}
root.getAttribute=k=>root[k];
root.setAttribute('data-theme','light');applyCursorStyle('paper',root);
const lightCursor=vars.get('--momo-cursor-default');
root.setAttribute('data-theme','dark');applyCursorStyle('paper',root);
assert.notEqual(vars.get('--momo-cursor-default'),lightCursor,'应用指针读取当前界面主题');
console.log('白色主题深色配色、深色保持、旧像素迁移及主题切换通过');

for (const kind of CURSOR_KINDS) {
  const outlines=['ink','fine','paper','volume'].map(style=>cursorShape(style,kind).d);
  assert.equal(new Set(outlines).size,4,kind+' 必须有四套独立轮廓，不能只换颜色');
}
for(const style of ['ink','fine','paper','volume']) assert.notEqual(cursorShape(style,'grab').d,cursorShape(style,'grabbing').d,'张手和握手必须区分');
console.log('四套独立外形及张手/握手区分通过');
for (const [key, icon] of Object.entries(CURSOR_CATALOG)) {
  const [library, kind] = key.split(':');
  const style = library === 'tabler' ? 'paper' : 'volume';
  const svg = decodeURIComponent(cursorAsset(style, kind, 'light').url.split(',')[1]);
  assert.ok(svg.includes(icon.body), '真实指针必须保留官方素材的全部原始路径与透明度');
  assert.match(icon.source, /githubusercontent\.com\/.+\/[a-f0-9]{40}\//, '素材来源必须锁定提交版本');
}
console.log('官方素材完整路径、透明度与固定来源通过');
