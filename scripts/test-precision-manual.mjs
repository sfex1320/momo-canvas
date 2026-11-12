import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

const require = createRequire(import.meta.url);
const { build } = createRequire(require.resolve('vite/package.json'))('esbuild');
const result = await build({
  entryPoints: ['src/modules/canvas/PrecisionCutout.tsx'], bundle: true, platform: 'node', format: 'cjs', write: false,
  loader: {'.css': 'empty', '.md': 'text'},
  external: ['react', 'react/jsx-runtime'], logLevel: 'silent',
  plugins: [{ name: '不初始化桌面环境', setup(builder) {
    builder.onResolve({filter:/\/backgroundSession$/},()=>({path:'backgroundSession',namespace:'手绘静态宿主'}));
    builder.onLoad({filter:/.*/,namespace:'手绘静态宿主'},()=>({contents:'import {useState,useRef} from "react";export const useBackgroundSession=()=>({useState,useRef,sessionId:0});'}));
    builder.onResolve({ filter: /\/productionTools$/ }, () => ({ path: 'productionTools', namespace: '离线渲染' }));
    builder.onLoad({ filter: /.*/, namespace: '离线渲染' }, () => ({ contents: `export const productionRun = () => { throw Error('静态回归不调用生产工具'); };export const productionPrefs=()=>{throw Error('静态回归不读取未使用的生产配置');};` }));
  } }],
});
const module = { exports: {} };
new Function('module', 'exports', 'require', result.outputFiles[0].text)(module, module.exports, require);
const markup = renderToStaticMarkup(React.createElement(module.exports.PrecisionCutout, {
  src: 'data:image/png;base64,', item: { id: 'test', name: '测试图层', role: 'subject', box: [0, 0, 1, 1] }, onSave() {}, onClose() {},
}));
assert.match(markup, /<button[^>]*>直接手绘<\/button>/, '原精细蒙版弹窗应直接提供无需模型的手绘入口');
assert.match(markup, /保留笔/);
assert.match(markup, /删除笔/);
assert.match(markup, /应用蒙版/);
console.log('通过：原精细蒙版弹窗保留既有笔刷与应用入口，并提供直接手绘模式。');
