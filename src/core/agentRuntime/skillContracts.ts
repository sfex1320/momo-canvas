import type { AgentSkillScopeSection, AgentSkillScopeSnapshot, AgentTextContract } from "../types";
import type { MomoSkill } from "../skillTypes";
import { agentFingerprint } from "./models";

// 只在当前合同内提供专业参考，不执行路径、references、scripts 或工具。
// 指纹沿用现有稳定变更检测，不是密码学签名或来源授权。
const SCRIPT = "builtin-agent-script-writing", SPATIAL = "builtin-agent-spatial-depth-direction";
const KINDS = ["script", "character", "scene", "storyboard", "style", "prop", "text"];
const SOURCES: Record<string, { version: string; path: string; fingerprint?: string; reason?: string }> = {
  [SCRIPT]: { version: "1.1.0", path: "skills/script-writing/SKILL.md", fingerprint: "fa2449ad25d93be5:727" },
  [SPATIAL]: { version: "1.0.0", path: "skills/spatial-depth-direction/SKILL.md", fingerprint: "23ae3c4de0132533:375" },
  "builtin-agent-autonomous-task-planning": { version: "1.0.0", path: "skills/autonomous-task-planning/SKILL.md", reason: "自主规划专用入口；不重复注入作品正文" },
  "builtin-agent-quality-review": { version: "1.0.0", path: "skills/quality-review/SKILL.md", reason: "质检专用路径；本版不把质检指令作为作品写作参考" },
  "builtin-agent-automatic-repair": { version: "1.0.0", path: "skills/automatic-repair/SKILL.md", reason: "调度与依赖返工专用路径；不由文字参考扩大执行闭包" },
  "builtin-agent-commercial-poster-design": { version: "1.0.0", path: "skills/commercial-poster-design/SKILL.md", reason: "商业海报专用路径；本版不作为文本作品适配器" },
};
const sourceFor = (id: string) => Object.prototype.hasOwnProperty.call(SOURCES, id) ? SOURCES[id] : undefined;
function section(key: string, line: number, text: string): AgentSkillScopeSection {
  return { key, startLine: line, endLine: line, text, fingerprint: agentFingerprint(text) };
}
// 以下逐句/子句已对照完整来源审阅；不是运行时读取任意文件的指令。
const PARTS = {
  scope: section("current-artifact-contract", 7, "本次正文以当前节点的明确交付要求为输出合同。当前节点指定一类内容时，交付该类内容的完整正文；总项目目标和上游草稿作为事实与约束供本节点引用。"),
  script: section("script-only", 9, "- 当前节点要求剧本：输出故事目标、冲突、因果行动及剧情正文，按要求保留对白、段落与时长。人物和环境作为剧情中的必要信息出现。"),
  character: section("character-only", 10, "- 当前节点要求角色设定：输出角色定义条目，包含身份、年龄、外观、服装、关键道具和不可变特征，以及已提供的对应素材引用。"),
  scene: section("scene-only", 11, "- 当前节点要求场景设定：输出场景定义条目，包含入口、光源、前中后景、空间尺度和固定物，以及已提供的对应素材引用。"),
  storyboard: section("storyboard-only", 12, "- 当前节点要求分镜：输出镜头表，逐镜包含稳定 shot_id、开始与结束毫秒、剧情目的、对白、动作、机位、空间层次和所需参考素材；引用已有角色与场景定义，总时长可求和。"),
  full: section("explicit-full-set", 13, "- 当前节点明确要求全套剧本、角色、场景和分镜：依次交付这四类正文，保持标识、时长、素材和连续性同源。"),
  facts: section("user-facts", 15, "沿用用户明确的题材、时长、对白和视觉约束。"),
  references: section("real-asset-references", 15, "输入提供真实资产 ID 时，在对应条目注明该资产 ID；节点 ID 仅作节点引用，已有素材未提供资产 ID 时写“资产 ID 未提供”，尚未生成的素材写“待生成”。"),
  static: section("confirmed-static-facts", 15, "角色站位、道具数量、持物手和初始持有者沿用已明确事实"),
  transfer: section("same-prop-transfer", 15, "交接写成同一件道具按既定条件转移到接收者。"),
  preserve: section("preserve-confirmed-content", 17, "其余已确认内容保持原样。"),
  camera: section("camera-and-depth", 7, "每镜写明摄影机位置、朝向、焦距、机位高度、轨迹与时间段；用前景/中景/背景的具体物体建立遮挡关系。人物写相对远近和前后运动，不让所有角色一直在同一水平线上横向移动。"),
  interaction: section("contact-causality-and-continuity", 9, "动作分为起因、接近、接触、反作用和后果，说明视线、交互距离、接触点、支撑面与受力方向。相机推进时背景和前景须有不同视差；对焦转移要指定焦点对象。检查轴线、持物手、出入画方向和上一镜结束位置。"),
  evidence: section("planning-evidence-boundary", 11, "这些字段是供用户编辑的镜头规划依据，不证明生成模型已经实现效果。缺少真实视频时只能评审文字；视觉检查必须引用实际片段/时间点和置信度，不给无证据的“电影级通过”。"),
};
const normalized = (value: string) => value.replace(/\r\n/g, "\n");
function requireValue(condition: unknown, message: string): asserts condition { if (!condition) throw Error(`专业技能需审阅：${message}`); }
function record(value: unknown): value is Record<string, unknown> { return !!value && typeof value === "object" && !Array.isArray(value); }
function bounded(value: unknown, max: number, label: string): asserts value is string { requireValue(typeof value === "string" && value.length > 0 && value.length <= max, `${label}为空或超限`); }
function exactKeys(value: Record<string, unknown>, allowed: string[], label: string) { requireValue(Object.keys(value).every(key => allowed.includes(key)), `${label}含未知字段`); }
function checkIds(ids: readonly string[]) {
  requireValue(Array.isArray(ids) && ids.length <= 6, "所选技能最多6项，超限不截断");
  for (const id of ids) bounded(id, 160, "技能ID");
  requireValue(new Set(ids).size === ids.length, "所选技能ID重复");
}
function checkContract(contract: AgentTextContract) {
  requireValue(record(contract) && KINDS.includes(contract.kind) && typeof contract.instruction === "string", "当前合同种类或指令无效");
}
function explicitFullSet(instruction: string): boolean {
  // 只认当前合同里的同一句明确请求。资料提及、否定/含糊要求不授权全套扩写。
  if (/(?:不(?:要|需要|需|得|应|必|用|输出|交付|生成|编写|提供|制作|写|做|含|包括)|勿|别|无需|无须|禁止|排除|省略)[^。！？!?；;\n]{0,80}(?:全套|剧本|角色|场景|分镜)/.test(instruction)) return false;
  return instruction.split(/[。！？!?；;\n]/).some(sentence =>
    (/(?:请|要求|需要|输出|交付|生成|编写|提供|制作)/.test(sentence) || /^\s*全套/.test(sentence)) &&
    /(?:全套|四类|四份|四种)/.test(sentence) &&
    ["剧本", "角色", "场景", "分镜"].every(word => sentence.includes(word)) &&
    !/参考|资料|曾|提过|例如/.test(sentence));
}
function definitions(id: string, artifact: AgentTextContract["kind"], fullSet: boolean): AgentSkillScopeSection[] {
  if (id === SPATIAL) return artifact === "storyboard" ? [PARTS.camera, PARTS.interaction, PARTS.evidence] : [];
  if (id !== SCRIPT || artifact === "text" && !fullSet) return [];
  // 新Bible仅复用已逐句审阅的通用事实片段，不夹其他工位模板；无新增专业来源。
  if (artifact === "style" || artifact === "prop") return [PARTS.scope, PARTS.facts, PARTS.references, PARTS.static, PARTS.preserve];
  const artifactPart = artifact === "text" ? PARTS.full : PARTS[artifact];
  return [PARTS.scope, artifactPart, PARTS.facts, PARTS.references, PARTS.static,
    ...(artifact === "script" || artifact === "storyboard" || artifact === "text" ? [PARTS.transfer] : []), PARTS.preserve];
}
function inapplicableReason(id: string): string {
  return sourceFor(id)?.reason ?? (id === SPATIAL ? "当前版本为逐镜模板，仅适用于storyboard合同" : "本版无可审阅的通用text适配器；合同未明确要求全套四类");
}
function checkShape(snapshot: AgentSkillScopeSnapshot) {
  requireValue(record(snapshot), "快照不是对象");
  exactKeys(snapshot, ["schemaVersion", "selectorVersion", "artifact", "selectionInstruction", "skills"], "快照");
  requireValue(snapshot.schemaVersion === 1 && snapshot.selectorVersion === 1, "未知快照或选择器版本");
  requireValue(KINDS.includes(snapshot.artifact) && Array.isArray(snapshot.skills), "快照种类或技能列表无效");
  bounded(snapshot.selectionInstruction, 12000, "选择时原合同指令");
  checkIds(snapshot.skills.map(entry => entry?.skillId));
  let total = 0;
  for (const entry of snapshot.skills) {
    requireValue(record(entry), "技能快照不是对象");
    exactKeys(entry, ["skillId", "name", "version", "source", "sourcePath", "sourceFingerprint", "status", "reason", "sections"], "技能快照");
    bounded(entry.name, 200, "技能名称"); bounded(entry.version, 80, "技能版本"); bounded(entry.sourceFingerprint, 100, "来源指纹");
    requireValue(/^[0-9a-f]{1,16}:\d{1,9}$/.test(entry.sourceFingerprint), "来源指纹不是既有稳定指纹格式");
    requireValue(entry.source === "builtin" || entry.source === "import", "技能来源无效");
    const source = sourceFor(entry.skillId);
    requireValue(source ? entry.sourcePath === source.path : !Object.prototype.hasOwnProperty.call(entry, "sourcePath"), "来源路径不是登记的固定标签");
    requireValue(["applied", "not-applicable", "needs-review"].includes(entry.status), "适用状态无效");
    if (entry.reason !== undefined) bounded(entry.reason, 600, "原因");
    requireValue(Array.isArray(entry.sections) && entry.sections.length <= 8, "每技能片段最多8项");
    if (entry.status !== "applied") requireValue(!!entry.reason && entry.sections.length === 0, "非applied必须有原因且没有执行片段");
    for (const part of entry.sections) {
      requireValue(record(part), "片段不是对象"); exactKeys(part, ["key", "startLine", "endLine", "text", "fingerprint"], "片段");
      bounded(part.key, 100, "片段key"); bounded(part.text, 3000, "单片段正文"); bounded(part.fingerprint, 100, "片段指纹");
      requireValue(Number.isInteger(part.startLine) && part.startLine > 0 && Number.isInteger(part.endLine) && part.endLine >= part.startLine, "来源行范围无效");
      total += part.text.length;
    }
  }
  requireValue(total <= 8000, "单合同专业片段合计最多8000字");
}
function checkEntry(entry: AgentSkillScopeSnapshot["skills"][number], artifact: AgentTextContract["kind"], selectionInstruction: string) {
  const source = sourceFor(entry.skillId);
  if (entry.status === "needs-review") return; // 可保留无法执行的来源证据，不允许夹带片段。
  requireValue(source && entry.source === "builtin" && entry.version === source.version, "非待审条目的来源或版本未经审阅");
  if (source.fingerprint) requireValue(entry.sourceFingerprint === source.fingerprint, "来源全文指纹不是已审阅版本");
  const fullSet = artifact === "text" && explicitFullSet(selectionInstruction);
  const expected = definitions(entry.skillId, artifact, fullSet);
  if (entry.status === "not-applicable") {
    requireValue(expected.length === 0 && entry.reason === inapplicableReason(entry.skillId), "not-applicable状态或原因与当前合同不符");
    return;
  }
  requireValue(!!source.fingerprint && expected.length > 0 && entry.sections.length === expected.length, "applied没有精确适用片段");
  for (let i = 0; i < expected.length; i++) {
    const actual = entry.sections[i], reviewed = expected[i];
    for (const key of ["key", "startLine", "endLine", "text", "fingerprint"] as const)
      requireValue(actual[key] === reviewed[key], `片段${i}的${key}与已审阅实际来源不符`);
  }
}

export function compileAgentSkillContract(contract: AgentTextContract, selectedSkills: readonly MomoSkill[]): AgentSkillScopeSnapshot {
  checkContract(contract); requireValue(Array.isArray(selectedSkills), "所选技能不是数组"); checkIds(selectedSkills.map(skill => skill?.id));
  bounded(contract.instruction, 12000, "选择时原合同指令");
  const snapshot: AgentSkillScopeSnapshot = { schemaVersion: 1, selectorVersion: 1, artifact: contract.kind, selectionInstruction: contract.instruction, skills: [] };
  for (const skill of selectedSkills) {
    bounded(skill.name, 200, "技能名称"); bounded(skill.version, 80, "技能版本");
    requireValue((skill.source === "builtin" || skill.source === "import") && typeof skill.instructions === "string", "所选技能来源或全文无效");
    const source = sourceFor(skill.id), actualText = normalized(skill.instructions);
    const entry: AgentSkillScopeSnapshot["skills"][number] = {
      skillId: skill.id, name: skill.name, version: skill.version, source: skill.source,
      ...(source ? { sourcePath: source.path } : {}), sourceFingerprint: agentFingerprint(actualText),
      status: "needs-review", reason: "来源、版本或正文尚未经过本选择器审阅", sections: [],
    };
    if (!skill.enabled) entry.reason = "所选技能已停用，重新审阅后才可新提交";
    else if (source && skill.source === "builtin" && skill.version === source.version && (!source.fingerprint || source.fingerprint === entry.sourceFingerprint)) {
      const parts = definitions(skill.id, contract.kind, explicitFullSet(contract.instruction));
      if (!parts.length) { entry.status = "not-applicable"; entry.reason = inapplicableReason(skill.id); }
      else {
        // 提取实际传入instructions中的文字；注册表常量只用来核对范围和指纹。
        const lines = actualText.split("\n");
        entry.sections = parts.map(part => {
          const line = lines.slice(part.startLine - 1, part.endLine).join("\n"), start = line.indexOf(part.text);
          requireValue(start >= 0, "实际来源缺少已审阅片段");
          const text = line.slice(start, start + part.text.length);
          requireValue(agentFingerprint(text) === part.fingerprint, "实际来源片段指纹不符");
          return { ...part, text };
        });
        entry.status = "applied"; delete entry.reason;
      }
    }
    snapshot.skills.push(entry);
  }
  validateAgentSkillContract(snapshot, contract, selectedSkills.map(skill => skill.id));
  return snapshot;
}
export function validateAgentSkillContract(snapshot: AgentSkillScopeSnapshot, contract: AgentTextContract, selectedIds: readonly string[]): void {
  checkContract(contract); checkShape(snapshot); checkIds(selectedIds);
  requireValue(snapshot.artifact === contract.kind, "快照artifact与当前合同不一致");
  requireValue(snapshot.skills.length === selectedIds.length && snapshot.skills.every((entry, index) => entry.skillId === selectedIds[index]), "快照与任务选中ID集合/顺序不一致");
  if (contract.kind === "text" && contract.instruction !== snapshot.selectionInstruction) {
    const ordinaryRework = ["\n修改：", "\n本轮局部修改（优先于原要求中的冲突部分）："].some(marker => contract.instruction.startsWith(snapshot.selectionInstruction + marker));
    const repair = contract.repair;
    const fieldRework = !!repair && typeof repair.sourceAttemptId === "string" && repair.sourceAttemptId.length > 0 && repair.sourceAttemptId.length <= 160 &&
      Array.isArray(repair.editableFields) && repair.editableFields.length > 0 && repair.editableFields.every(field => typeof field === "string" && field.length > 0) &&
      (repair.structureVersion === undefined || repair.structureVersion === 2);
    // 来源是否为同task的真实done整稿、原raw/字段合法性仍由既有store校验；此处不授予返工权限。
    requireValue(ordinaryRework || fieldRework, "text当前指令与冻结选择原合同不同，普通新合同不可借旧全套范围扩写");
  }
  for (const entry of snapshot.skills) checkEntry(entry, contract.kind, snapshot.selectionInstruction);
}
export function assertAgentSkillSourcesForSubmit(snapshot: AgentSkillScopeSnapshot, currentSkills: readonly MomoSkill[]): void {
  checkShape(snapshot); requireValue(Array.isArray(currentSkills), "当前技能列表无效");
  for (const entry of snapshot.skills) {
    checkEntry(entry, snapshot.artifact, snapshot.selectionInstruction);
    requireValue(entry.status !== "needs-review", `技能${entry.skillId}仍需审阅`);
    const current = currentSkills.filter(skill => skill.id === entry.skillId);
    requireValue(current.length === 1, `技能${entry.skillId}不存在或ID重复`);
    const skill = current[0]; requireValue(skill.enabled, `技能${entry.skillId}已停用`);
    requireValue(skill.source === entry.source && skill.version === entry.version && typeof skill.instructions === "string" && agentFingerprint(normalized(skill.instructions)) === entry.sourceFingerprint,
      `技能${entry.skillId}来源/版本/正文已变化，需重新审阅`);
  }
}
