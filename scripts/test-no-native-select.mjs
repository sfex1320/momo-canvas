/** 全仓原生下拉禁用；用 AST 扫描真实 JSX，避免注释误报。 */
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import ts from 'typescript';
const violations=[];let checked=0;
function walk(dir){for(const e of fs.readdirSync(dir,{withFileTypes:true})){const p=path.join(dir,e.name);if(e.isDirectory())walk(p);else if(p.endsWith('.tsx')){checked++;const sf=ts.createSourceFile(p,fs.readFileSync(p,'utf8'),ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);function visit(n){if((ts.isJsxOpeningElement(n)||ts.isJsxSelfClosingElement(n))&&n.tagName.getText(sf)==='select')violations.push(`${p}:${sf.getLineAndCharacterOfPosition(n.getStart()).line+1}`);ts.forEachChild(n,visit)}visit(sf)}}}
walk('src');assert.deepEqual(violations,[],'原生下拉必须改用带选项图标与 triggerIcon 的 PopSelect');console.log(`通过：${checked} 个 TSX 文件无原生下拉`);
