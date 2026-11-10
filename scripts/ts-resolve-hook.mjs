// node --experimental-strip-types 的相对导入补全 hook：
// 源码内相对 import 不带扩展名（bundler 解析），node ESM 直跑时补 .ts / /index.ts
import { readFile } from 'node:fs/promises';
import ts from 'typescript';

// 与项目的 bundler 语义一致：支持 enum/参数属性、TSX 和 Vite 原文资源。
// 只转换模块，不替换产品规则、断言或持久化端口。
export async function load(url, context, next) {
  const file = new URL(url);
  if (file.protocol === 'file:' && file.search === '?raw') {
    file.search = '';
    return { format: 'module', shortCircuit: true, source: `export default ${JSON.stringify(await readFile(file, 'utf8'))};` };
  }
  if (file.protocol === 'file:' && /\.tsx?$/.test(file.pathname)) {
    const source = await readFile(file, 'utf8');
    const output = ts.transpileModule(source, {
      fileName: file.pathname,
      compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext, jsx: ts.JsxEmit.ReactJSX },
    });
    return { format: 'module', shortCircuit: true, source: output.outputText };
  }
  return next(url, context);
}

export async function resolve(specifier, context, next) {
  if (specifier.startsWith(".") || specifier.startsWith("/")) {
    try {
      return await next(specifier, context);
    } catch (err) {
      for (const suffix of [".ts", "/index.ts", ".tsx", ".json"]) {
        try {
          return await next(specifier + suffix, context);
        } catch {
          /* 试下一个后缀 */
        }
      }
      throw err;
    }
  }
  return next(specifier, context);
}
