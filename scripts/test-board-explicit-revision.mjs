import fs from 'node:fs/promises';
import ts from 'typescript';
import assert from 'node:assert/strict';
const text=await fs.readFile('src/core/stores/boardStore.ts','utf8'),sf=ts.createSourceFile('boardStore.ts',text,ts.ScriptTarget.Latest,true,ts.ScriptKind.TS);let found;
function visit(n){if(ts.isPropertyAssignment(n)&&n.name.getText(sf)==='updateData'&&ts.isArrowFunction(n.initializer))found=n.initializer;ts.forEachChild(n,visit);}visit(sf);assert(found);let merge;function find(n){if(ts.isVariableDeclaration(n)&&n.name.getText(sf)==='merge')merge=n.initializer;ts.forEachChild(n,find);}find(found);assert(merge);
const js=ts.transpileModule('const f='+merge.getText(sf)+';export {f};',{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ES2022}}).outputText;
const apply=(old,patch,opts)=>Function('patch','opts',js.replace(/export[\s\S]*/, '')+';return f;')(patch,opts)(old);
const cases=[['explicit false preserves absent rev',{value:1},{value:2},{bumpRev:false},undefined],['explicit false preserves existing rev',{rev:7},{value:2},{bumpRev:false},7],['normal edit increments',{rev:7},{value:2},{},8],['result does not increment',{rev:7},{status:'done'},{result:true},7],['explicit true increments result',{rev:7},{status:'done'},{result:true,bumpRev:true},8],['explicit revision remains exact',{rev:7},{rev:3},{bumpRev:false},3]];
let pass=0;for(const [name,old,patch,opts,rev] of cases){const before=structuredClone(old);assert.equal(apply(old,patch,opts).rev,rev,name);assert.deepEqual(old,before);pass++;}console.log(JSON.stringify({pass,fail:0,source:'actual boardStore.updateData merge AST',modelCalls:0}));
