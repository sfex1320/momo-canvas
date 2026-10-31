import {readFile} from 'node:fs/promises';
import ts from 'typescript';
// 隔离宿主时仍编译真实纯指纹函数，不能用测试内另一套哈希制造通过。
export async function actualAgentFingerprintSource(){
 const source=await readFile('src/core/agentRuntime/fingerprint.ts','utf8'),ast=ts.createSourceFile('fingerprint.ts',source,ts.ScriptTarget.Latest,true,ts.ScriptKind.TS);
 const node=ast.statements.find(n=>ts.isFunctionDeclaration(n)&&n.name?.text==='agentFingerprint');
 if(!node)throw Error('缺少真实agentFingerprint');
 return ts.transpileModule(source.slice(node.getStart(ast),node.end),{compilerOptions:{target:ts.ScriptTarget.ES2020,module:ts.ModuleKind.ESNext}}).outputText;
}
