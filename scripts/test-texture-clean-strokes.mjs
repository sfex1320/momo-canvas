/** Basic lineart: a long stroke, a small dark pupil, isolated texture specks, tiny/transparent sources. */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { build } = createRequire(require.resolve('vite/package.json'))('esbuild');
const { outputFiles } = await build({
  entryPoints: ['src/core/textureGuide.ts'], bundle: true, write: false, format: 'esm', platform: 'browser',
});
const { buildTextureGuides } = await import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64'));
const width = 513, height = 257;
const image = new Uint8ClampedArray(width * height * 4).fill(255);
function gray(x, y, value) {
  const i = 4 * (y * width + x);
  image[i] = image[i + 1] = image[i + 2] = value;
}
for (let x=20; x<350; x++) for (let offset=-1; offset<=1; offset++) gray(x, 90 + Math.round(10 * Math.sin(x/45)) + offset, 42);
for (let y=133; y<=147; y++) for (let x=83; x<=97; x++) if ((x-90)**2+(y-140)**2 < 36) gray(x,y,15);
for (let y=173;y<230;y+=13) for (let x=100;x<300;x+=17) gray(x,y,145);
const before = image.slice();
const { line } = buildTextureGuides({width,height,data:image},'medium');
assert.deepEqual(image,before);
const ink = (x,y) => 255 - line[4*(y*width+x)];
let matched=0;
for (let x=22; x<348; x++) {
  const mid=90+Math.round(10*Math.sin(x/45));
  if (Math.max(...Array.from({length:7},(_,i)=>ink(x,mid+i-3)))>=66) matched++;
}
assert.ok(matched / 326 > .95, 'the long curved stroke must remain continuous');
let pupilInk=0, speckInk=0;
for (let y=133;y<=147;y++) for (let x=83;x<=97;x++) pupilInk+=Number(ink(x,y)>=66);
for (let y=167;y<235;y++) for (let x=90;x<310;x++) speckInk+=Number(ink(x,y)>=40);
assert.ok(pupilInk>=10,'compact dark features must survive');
assert.equal(speckInk,0,'isolated single-pixel texture should disappear');
for (const [w,h,alpha] of [[1,1,255],[1,17,0],[19,1,255],[9,7,0]]) {
  const data=new Uint8ClampedArray(4*w*h).fill(alpha===255?255:0);
  const result=buildTextureGuides({width:w,height:h,data},'medium');
  assert.ok(result.line.every(v=>v===255),'blank/transparent input must produce clean white lineart');
}
console.log(JSON.stringify({matched,expected:326,pupilInk,speckInk}));
