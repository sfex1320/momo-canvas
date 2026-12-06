import {readFile} from 'node:fs/promises';
import ts from 'typescript';
// 隔离宿主时仍编译真实纯指纹模块，保留缓存声明，不能用测试内另一套哈希制造通过。
export async function actualAgentFingerprintSource(){
 const source=await readFile('src/core/agentRuntime/fingerprint.ts','utf8'),ast=ts.createSourceFile('fingerprint.ts',source,ts.ScriptTarget.Latest,true,ts.ScriptKind.TS);
 const node=ast.statements.find(n=>ts.isFunctionDeclaration(n)&&n.name?.text==='agentFingerprint');
 if(!node)throw Error('缺少真实agentFingerprint');
 if(ast.statements.some(n=>ts.isImportDeclaration(n)||ts.isImportEqualsDeclaration(n)))throw Error('指纹模块必须保持纯函数与本地缓存，不接入宿主');
 return ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2020,module:ts.ModuleKind.ESNext}}).outputText;
}
