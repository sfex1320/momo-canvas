// 两份历史Runtime回归只验证文字持久化/原Comfy回收；其他新增宿主入口一旦被调用必须失败。
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
const require = createRequire(import.meta.url), ts = require('typescript');
const blocked=names=>names.split(' ').map(name=>`export const ${name}=()=>{throw Error("隔离回归不得调用未覆盖入口：${name}")};`).join('\n');
function unusedHost(name) {
 const file=resolve('src/core/agentRuntime',name+'.ts'),tree=ts.createSourceFile(file,readFileSync(file,'utf8'),ts.ScriptTarget.Latest,true);
 const names=tree.statements.filter(n=>n.modifiers?.some(m=>m.kind===ts.SyntaxKind.ExportKeyword)).flatMap(n=>ts.isFunctionDeclaration(n)&&n.name?[n.name.text]:ts.isVariableStatement(n)?n.declarationList.declarations.filter(d=>ts.isIdentifier(d.name)).map(d=>d.name.text):[]);
 return blocked(names.join(' '));
}
export const runtimeUnusedPorts={
 './goalSupervisorHost':unusedHost('goalSupervisorHost'),
 './goalLifecycleHost':unusedHost('goalLifecycleHost'),
 '../stores/settingsStore':blocked('resolveModelCard')+'export const useSettings={getState:()=>{throw Error("隔离回归不读取真实模型配置")}};',
 '../stores/directorStore':'export const useDirector={getState:()=>{throw Error("隔离回归不读取真实导演项目")}};'+blocked('flushDirectorProjects'),
 '../stores/localGgufStore':'export const useLocalGguf={getState:()=>{throw Error("隔离回归不读取本地模型注册表")}};',
 '../services/http':blocked('xfetch trimBase readErrorBody bodyTooLargeHint'),
 '../directorDelivery':blocked('renderDirectorDelivery'),
 '../directorRender':blocked('buildRenderPlan')+'export const EXPORT_PRESETS=[];',
 '../codexRecovery':blocked('withCodexRecoveryOwner restoreAgentCodexOutputs'),
 './projectCheckpointHost':blocked('snapshotAgentProjectHost restoreAgentProjectHost'),
 './incrementalPreview':blocked('assertAgentConsumerReplacementPlanCurrent assertAgentAssetReplacementPlanCurrent assertAgentInputRestorePlanCurrent assertAgentOutputReplacementPlanCurrent assertAgentOutputRestorePlanCurrent'),
 './contentReview':blocked('reviewAgentText'),
 './designDelivery':blocked('verifyAgentDesignSourcesForSubmit'),
};
export const unusedRuntimeFunctions=blocked;
