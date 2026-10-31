import assert from 'node:assert/strict';
import {nodePreviewMedia} from '../src/core/nodePreview.ts';
import { createRequire } from 'node:module';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
const require = createRequire(import.meta.url);
const { build } = createRequire(require.resolve('vite/package.json'))('esbuild');
const dir = await mkdtemp(join(tmpdir(), 'momo-scene-media-'));
const bundled = await build({ stdin: { contents: 'export * from "./src/core/nodeImages"; export * from "./src/core/sceneComposite/state";', resolveDir: resolve('.') }, bundle: true, platform: 'node', format: 'cjs', write: false });
const moduleFile = join(dir, 'media.cjs');
await writeFile(moduleFile, bundled.outputFiles[0].contents);
const { nodeMainImage, canvasReferenceImages, normalizeScene, sceneSignature } = require(moduleFile);
try {

// 若新节点只出现在目录却未接入图片链路，这些真实入口会立即失败。
const data = normalizeScene({status:'done',background:{src:'背景.png',label:'背景',nodeId:'bg',slot:'main'},result:'合成图.png',outputPrompt:'保留图案'});
data.outputKey=sceneSignature(data);
const composite={id:'scene',type:'sceneComposite',position:{x:0,y:0},data};
const bg={id:'bg',type:'image',position:{x:0,y:0},data:{src:'背景.png'}};
assert.deepEqual(nodePreviewMedia(composite),{src:'合成图.png',kind:'image'});
assert.equal(nodeMainImage(composite),'合成图.png');
const group={id:'group',type:'group',position:{x:0,y:0},data:{}};
assert.deepEqual(canvasReferenceImages([bg,group,{...composite,parentId:'group'}],[group],[{source:'bg',target:'scene'}]),['合成图.png']);
assert.equal(nodeMainImage({...composite,data:{...data,promptExtra:'修改要求'}}),undefined,'改说明后不能把旧图送入助手');
assert.deepEqual(canvasReferenceImages([bg,composite],[composite],[]),[],'断开绑定源不可传旧图');
assert.deepEqual(canvasReferenceImages([{...bg,data:{src:'新背景.png'}},composite],[composite],[{source:'bg',target:'scene'}]),[],'背景源换图不可传旧图');
assert.equal(nodePreviewMedia({...composite,data:{}}),null);
console.log('通过：合成预览保留历史结果，助手只接收当前有效合成图。');
} finally { await rm(dir,{recursive:true,force:true}); }
