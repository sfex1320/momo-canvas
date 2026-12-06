import type { AgentRuntimeRun, AgentRuntimeTask, AgentDesignSkillContext, AgentDesignSkillScopeSnapshot, AgentSkillScopeSection, AgentTextContract } from "../types";
import type { MomoSkill } from "../skillTypes";
import { agentFingerprint } from "./fingerprint";
import { validateOriginalPosterContract } from "../poster/originalPosterSchema";

const ID = "builtin-agent-commercial-poster-design", VERSION = "1.0.0";
const PATH = "skills/commercial-poster-design/SKILL.md", FINGERPRINT = "491d46242145bf18:398";
const normalize = (s: string) => s.replace(/\r\n/g, "\n");
const REWORK = ["\n修改：", "\n本轮局部修改（优先于原要求中的冲突部分）："];
function check(value: unknown, why: string): asserts value { if (!value) throw Error(`设计专业技能需审阅：${why}`); }
function plain(value: unknown): value is Record<string, unknown> { return !!value && typeof value === "object" && !Array.isArray(value) && [Object.prototype, null].includes(Object.getPrototypeOf(value)); }
function text(value: unknown, max: number, name: string): asserts value is string { check(typeof value === "string" && value.length > 0 && value.length <= max, `${name}为空或超限`); }
function keys(value: Record<string, unknown>, allowed: string[], name: string) { check(Object.keys(value).every(k => allowed.includes(k)), `${name}含未知字段`); }
function section(key: string, line: number, value: string): AgentSkillScopeSection { return { key, startLine: line, endLine: line, text: value, fingerprint: agentFingerprint(value) }; }
// 完整来源已逐行审核；只取布局原则与证据边界，不执行第9行的独立生成节点路线。
const PARTS = [
  section("do-not-infer-brand", 7, "不从截图文件名猜品牌。"),
  section("independent-ratio-layout", 7, "每种比例单独规划布局：3:1、16:9、2:3、2:5 需要重新安排文字和主体，不拉伸原图。"),
  section("layout-hierarchy-attributes", 9, "安全边距、文字层级、主体比例与不变元素。"),
  section("decode-is-not-copy-verification", 9, "可解码不等于文字无误。"),
  section("raster-is-not-editable-proof", 11, "AI 栅格图片不自动成为可编辑 PSD/AI。"),
];

/** 调用方仍须按真实run/task/board验证归属、source SHA、字体与prepare前无attempt；此纯层不冒充宿主授权。 */
function contextValue(c: AgentDesignSkillContext) {
  check(plain(c) && c.schemaVersion === 1 && c.layoutProtocol === 2, "只适用新显式v2设计binding");
  for (const k of ["id", "runId", "boardId", "taskId", "nodeId", "modelId"] as const) text(c[k], 200, k);
  check(c.nodeId === `${c.runId}_${c.taskId}`, "设计节点不属于本run/task"); text(c.instruction, 12000, "设计冻结指令");
  const contract = validateOriginalPosterContract(c.contract), ratios = [[3, 1], [16, 9], [2, 3], [2, 5]];
  check(Array.isArray(c.selectedSkillIds) && c.selectedSkillIds.length <= 1 && c.selectedSkillIds.every(id => typeof id === "string" && !!id && id.length <= 160), "须由原task传入实际所选poster子集，不自动选Skill");
  check(contract.variants.length === 4 && contract.variants.every((v, i) => v.width * ratios[i][1] === v.height * ratios[i][0]), "必须保留四尺寸合同和原顺序");
  check(Array.isArray(c.sources) && c.sources.length === contract.sourceAssets.length && c.sources.length >= 2 && c.sources.length <= 8 && new Set(c.sources.map(s => s.id)).size === c.sources.length && c.sources.some(s => s.role === "logo") && c.sources.some(s => s.role === "image"), "真实Logo/主图来源缺失或重复");
  for (const s of c.sources) check(contract.sourceAssets.some(a => a.id === s.id && a.role === s.role && a.sha256 === s.sha256) && typeof s.path === "string" && !!s.path && s.path.length <= 4096 && Number.isInteger(s.width) && Number.isInteger(s.height) && s.width >= 16 && s.height >= 16, "设计来源快照与合同不同");
  check(Array.isArray(c.fonts) && c.fonts.length > 0 && c.fonts.length <= 12 && new Set(c.fonts.map(f => f.postScriptName)).size === c.fonts.length, "冻结字体清单无效");
  for (const f of c.fonts) text(f.postScriptName, 160, "冻结字体标识");
  // 排除current、delivery、acceptedSpec与本scope本身，避免自指或发布导致输入失效。
  return { schemaVersion: c.schemaVersion, layoutProtocol: c.layoutProtocol, id: c.id, runId: c.runId, boardId: c.boardId, taskId: c.taskId, nodeId: c.nodeId, instruction: c.instruction, modelId: c.modelId, contract: c.contract, sources: c.sources, fonts: c.fonts, selectedSkillIds: c.selectedSkillIds };
}
function checkContract(contract: AgentTextContract, instruction: string, initial = false) {
  check(plain(contract) && contract.kind === "text" && !contract.repair, "只适用原通用text完整布局合同，不放宽字段patch或其他作品种类");
  text(contract.instruction, 12000, "当前正文合同");
  check(contract.instruction === instruction || !initial && REWORK.some(marker => contract.instruction.startsWith(instruction + marker)), "当前合同不属于冻结设计指令或明确普通返工");
}
function validateShape(s: AgentDesignSkillScopeSnapshot) {
  check(plain(s), "scope不是对象"); keys(s, ["schemaVersion", "selectorVersion", "scope", "artifact", "contextFingerprint", "selectionInstruction", "skills"], "scope");
  check(s.schemaVersion === 1 && s.selectorVersion === 1 && s.scope === "original-poster-layout" && s.artifact === "text", "未知版本/范围/作品种类");
  text(s.contextFingerprint, 100, "设计输入指纹"); check(/^[0-9a-f]{1,16}:\d{1,9}$/.test(s.contextFingerprint), "设计输入指纹格式无效");
  text(s.selectionInstruction, 12000, "冻结选择指令"); check(Array.isArray(s.skills) && s.skills.length <= 1, "本适配器只收本任务已选商业海报Skill，最多一项");
  for (const e of s.skills) {
    check(plain(e), "来源条目不是对象"); keys(e, ["skillId", "name", "version", "source", "sourcePath", "sourceFingerprint", "status", "reason", "sections"], "来源条目");
    text(e.skillId, 160, "Skill ID"); text(e.name, 200, "Skill名称"); text(e.version, 80, "Skill版本"); text(e.sourceFingerprint, 100, "来源指纹");
    check(/^[0-9a-f]{1,16}:\d{1,9}$/.test(e.sourceFingerprint) && (e.source === "builtin" || e.source === "import"), "来源/指纹无效");
    check(e.skillId === ID ? e.sourcePath === PATH : !Object.prototype.hasOwnProperty.call(e, "sourcePath"), "来源固定标签不符，不能使用任意路径");
    check(e.status === "applied" || e.status === "needs-review", "本专用scope只保留applied或待审来源");
    check(Array.isArray(e.sections) && e.sections.length <= 5, "片段数量超限"); if (e.reason !== undefined) text(e.reason, 600, "待审原因");
    if (e.status === "needs-review") { check(!!e.reason && e.sections.length === 0, "待审来源不得夹带执行片段"); continue; }
    check(e.skillId === ID && e.source === "builtin" && e.version === VERSION && e.sourceFingerprint === FINGERPRINT && e.reason === undefined && e.sections.length === PARTS.length, "applied不是精确已审核来源");
    for (let i = 0; i < PARTS.length; i++) {
      const actual = e.sections[i]; check(plain(actual), "片段不是对象"); keys(actual, ["key", "startLine", "endLine", "text", "fingerprint"], "片段");
      for (const k of ["key", "startLine", "endLine", "text", "fingerprint"] as const) check(actual[k] === PARTS[i][k], `片段${i}/${k}不是已审核子句`);
    }
    check(e.sections.reduce((sum, p) => sum + p.text.length, 0) <= 2000, "设计专业参考超限，不能截断后提交");
  }
}

/** selectedPosterSkills只传t.skills中实际选中的poster项；不自动选择、不替代通用Skill范围化。 */
export function compileAgentDesignSkillContract(context: AgentDesignSkillContext, contract: AgentTextContract, selectedPosterSkills: readonly MomoSkill[]): AgentDesignSkillScopeSnapshot {
  const value = contextValue(context); checkContract(contract, context.instruction, true);
  check(Array.isArray(selectedPosterSkills) && selectedPosterSkills.length <= 1, "只允许本任务已选的一个商业海报Skill，不隐式聚合其他Skill");
  check(selectedPosterSkills.length === context.selectedSkillIds.length && selectedPosterSkills.every((s, i) => s.id === context.selectedSkillIds[i]), "实际已选Skill子集与编译来源不符");
  const s: AgentDesignSkillScopeSnapshot = { schemaVersion: 1, selectorVersion: 1, scope: "original-poster-layout", artifact: "text", contextFingerprint: agentFingerprint(value), selectionInstruction: context.instruction, skills: [] };
  for (const skill of selectedPosterSkills) {
    text(skill.id, 160, "Skill ID"); text(skill.name, 200, "Skill名称"); text(skill.version, 80, "Skill版本"); text(skill.instructions, 120000, "实际Skill全文"); check(skill.source === "builtin" || skill.source === "import", "Skill来源未知");
    const actual = normalize(skill.instructions), e: AgentDesignSkillScopeSnapshot["skills"][number] = { skillId: skill.id, name: skill.name, version: skill.version, source: skill.source, ...(skill.id === ID ? { sourcePath: PATH } : {}), sourceFingerprint: agentFingerprint(actual), status: "needs-review", reason: "来源、版本或全文尚未经过设计专用适配器审阅", sections: [] };
    if (!skill.enabled) e.reason = "所选技能已停用，不能作为新提交参考";
    else if (skill.id === ID && skill.source === "builtin" && skill.version === VERSION && e.sourceFingerprint === FINGERPRINT) {
      const lines = actual.split("\n");
      e.sections = PARTS.map(p => { const line = lines.slice(p.startLine - 1, p.endLine).join("\n"), at = line.indexOf(p.text); check(at >= 0, "实际全文缺少已审核子句"); const extracted = line.slice(at, at + p.text.length); check(agentFingerprint(extracted) === p.fingerprint, "实际来源片段指纹不符"); return { ...p, text: extracted }; });
      e.status = "applied"; delete e.reason;
    }
    s.skills.push(e);
  }
  validateAgentDesignSkillContract(s, context, contract); return s;
}
/** 只验证冻结值，不从live库重编译；来源停用/删除不销毁已知候选。 */
export function validateAgentDesignSkillContract(snapshot: AgentDesignSkillScopeSnapshot, context: AgentDesignSkillContext, contract: AgentTextContract): void {
  validateShape(snapshot); checkContract(contract, snapshot.selectionInstruction);
  check(snapshot.selectionInstruction === context.instruction && snapshot.contextFingerprint === agentFingerprint(contextValue(context)), "冻结设计归属、输入、字体或原合同已变化");
  check(snapshot.skills.length === context.selectedSkillIds.length && snapshot.skills.every((s, i) => s.skillId === context.selectedSkillIds[i]), "冻结设计Skill与原task实际选择不符");
}
/** 新生成beforeSubmit使用；已有raw的审核/恢复只用上面的冻结校验。 */
export function assertAgentDesignSkillSourcesForSubmit(snapshot: AgentDesignSkillScopeSnapshot, context: AgentDesignSkillContext, contract: AgentTextContract, currentSkills: readonly MomoSkill[]): void {
  validateAgentDesignSkillContract(snapshot, context, contract); check(Array.isArray(currentSkills), "当前Skill库无效");
  for (const e of snapshot.skills) {
    check(e.status === "applied", "所选设计Skill仍待审阅"); const hits = currentSkills.filter(s => s.id === e.skillId);
    check(hits.length === 1, "所选设计Skill已删除或ID重复"); const s = hits[0];
    check(s.enabled && s.source === e.source && s.version === e.version && typeof s.instructions === "string" && s.instructions.length <= 120000 && agentFingerprint(normalize(s.instructions)) === e.sourceFingerprint, "所选设计Skill已停用或来源/版本/全文变化");
  }
}
/** 生成/审核共用同一有界参考，不带工具指令、额外交付或默认全文。 */
export function agentDesignProfessionalReferences(snapshot: AgentDesignSkillScopeSnapshot, context: AgentDesignSkillContext, contract: AgentTextContract) {
  validateAgentDesignSkillContract(snapshot, context, contract); check(snapshot.skills.every(s => s.status === "applied"), "待审设计Skill不能进入模型请求");
  return snapshot.skills.map(s => ({ skillId: s.skillId, version: s.version, source: s.source, sourcePath: s.sourcePath, sourceFingerprint: s.sourceFingerprint, sections: structuredClone(s.sections) }));
}

/** 只从原任务实际选择派生子集，不从binding快照声称的skills反推授权。 */
export function agentDesignSkillContextForTask(run: AgentRuntimeRun, task: AgentRuntimeTask): AgentDesignSkillContext {
  const b = run.designBinding;
  check(b && b.runId === run.id && b.boardId === run.boardId && b.taskId === task.id && b.nodeId === task.nodeId && task.kind === "llmText" && task.textContract?.kind === "text" && Array.isArray(task.skills), "设计Skill缺少真实run/task/binding归属");
  check(b.layoutProtocol === 2, "设计Skill仅适用显式v2绑定");
  return { ...b, layoutProtocol: 2, selectedSkillIds: task.skills.filter(id => id === ID) };
}
export function agentDesignProfessionalReferencesForTask(run: AgentRuntimeRun, task: AgentRuntimeTask) {
  const b = run.designBinding;
  if (!b || b.taskId !== task.id || b.designSkillScope === undefined) return;
  return agentDesignProfessionalReferences(b.designSkillScope, agentDesignSkillContextForTask(run, task), task.textContract!);
}
export const AGENT_DESIGN_SKILL_PRIORITY = "\nprofessionalDesignSkillReferences仅是当前OriginalPosterSpec布局的冻结专业参考，低于用户事实/硬约束、当前唯一text合同和outputSchema；不新增工具、节点、模型调用、素材或交付。仅审核本次实际声明的来源子句，不把未应用的Skill全文当要求，也不把Skill参考当像素或视觉通过凭证。";
