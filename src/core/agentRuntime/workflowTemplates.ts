import type { AgentWorkflowResources, AgentWorkflowTemplate, AgentWorkflowTemplateId } from "../types";

/** 流程指引只进入原目标规划；交接步骤没有伪造的Agent任务/完成状态。 */
export const AGENT_WORKFLOW_TEMPLATES: readonly AgentWorkflowTemplate[] = [
  {
    id: "film-short", name: "电影短片完整流程",
    summary: "原DAG可规划与生成独立正文、关键帧和镜头小样；音频、字幕、成片及视觉复核在原导演台交接。",
    stages: [
      { label: "剧本→角色/场景→逐段分镜与空间/连续性→图像/视频小样", support: "agent-dag" },
      { label: "风格/道具资料核定、导演资料/分镜采用与精确参考槽核对", support: "existing-handoff" },
      { label: "原导演台音频/字幕/成片、技术与内容检查、镜头局部返工", support: "existing-handoff" },
    ],
  },
  {
    id: "brand-advert", name: "品牌平面广告完整流程",
    summary: "原DAG可规划独立广告文案/设计任务及图像小样；真实源、文案和四画幅须在原设计入口明确绑定后交付。",
    stages: [
      { label: "品牌需求与核定文案→独立设计文本任务/图像小样", support: "agent-dag" },
      { label: "原设计入口绑定真实Logo/主图/文案、字体、独立比例与安全边界", support: "existing-handoff" },
      { label: "排版渲染→图库独立版本/可编辑组→检查→单尺寸返工", support: "existing-handoff" },
    ],
  },
];

const FILM = `电影短片阶段指引：
先将用户原始需求作为独立目标源；剧本、角色、场景、逐段分镜分别使用独立llmText节点，明确本节点唯一交付种类，禁止因技能扩写为全套。遵循真实正文合同和审核，角色/场景引用已有真实资产ID（有则注明），节点ID不能冒充资产ID。
剧本→角色/场景→分镜按依赖连接。用户明确需要风格或道具资料时，分别建立独立llmText，任务goal标明“Style Bible：风格静态约束”或“Prop Bible：逐项道具定义”，不要把两者合成一项或塞入角色/场景正文。标识属于任务元数据，模型content不重复文档前缀；风格使用四个静态字段，道具每条使用精确名称和本条真实引用数组，不能把顶层references广播给每条。仍须通过原结构和内容审核，再在原导演台明确采用，不因已有合同就宣称版本或媒体质量已通过。
逐段分镜应给出用户明确的时间、原相机/动作文字、人物站位/朝向/持物关系、空间纵深、前后景遮挡、动作先后和连续性；来源不明确就追问或标待核，不发明时长、人物、物件、音轨或均分时间。先按真实单段能力做关键帧与视频镜头小样，引用上游对应角色/场景资产；不能把全部参考分给每个镜头。
仅可用原imageGen/videoGen/comfy节点和本轮真实资源；单节点单路单份，视频时长须按原适配器/模板实际支持值选择，不假设本机H3可运行或任意总长能单次生成。
手动交接：生成后用原“导演资料与成片交付”入口建立/同步项目，审阅采用角色/场景/逐镜资料与真实参考槽；原导演台添加音频、字幕、剪辑时间线与成片导出。当前Agent DAG没有音频任务，也不自动完成字幕或成片调度。只有实际检查通过的结果可采用；技术解码不代替画面/交互/连续性和听审。
检查与局部返工：保留原镜头与旧资产，使用原“查看影响/只重做此项及下游”，再在原导演台核对新候选和更新成片；未改镜头沿用原版本。缺失交接或失败检查必须保留待处理，不用done便签宣称完整影片完成。`;

const ADVERT = `品牌平面广告阶段指引：
先确认品牌真实资产、Logo/主图身份、已核定文案原文、交付用途与独立比例。只引用本轮选区已有真实资产（ID来自实际上下文/后续原绑定入口核验）；不借用其他项目资产，不凭名称猜品牌，不编造授权/文案/产品信息。用户禁止项优先。
原DAG先建立一个独立通用text合同的llmText设计任务（不是剧本/角色/场景/分镜），供原设计入口在首次执行前绑定。若用户只要图像小样，可另用原imageGen/comfy；图像小样不冒充精确排版或四比例商业成品。
手动交接：在原设计入口“设计与四尺寸交付”明确绑定该任务、真实Logo/主图、核定文案、真实安装字体和四画幅/独立比例，冻结来源SHA与布局合同后，仍由原runtime调用原模型返回对象布局。未冻结前禁止把自行拼出的设计JSON/比例/字体参数当成已验证合同，不以未绑定的普通文本自动出四图。若设计要作为首项产出，先选“关键确认”或“手动协作”，在首次执行前完成绑定。
原设计入口按合同串行CPU排版渲染，检查文字/安全边界/Logo及主图可见性，保存图库独立版本和可编辑组；保存完成才可作为current。程序检查不代替真实设计视觉审阅，不以fixture或模型passed当四图验收。
检查与单尺寸返工：通过原设计入口只返工选定一尺寸，其他比例三份保留原版与来源；手改组不覆盖，旧版/失败/来源记录不抹除。缺文案、真资产、字体、比例或服务能力须追问或列待核，不捏造交付完成。`;

// 元数据不是需求原文；JSON Unicode转义保持ID可还原，避免目录名被旧硬约束parser读成新要求。
const metadataJson = (value: unknown) => JSON.stringify(value).replace(/[\u007f-\uffff]/g, ch => `\\u${ch.charCodeAt(0).toString(16).padStart(4, "0")}`);

/** 不缓存目录；每次提交仅投影本次真实资源，最终白名单仍由原规划/提交校验。 */
export function compileAgentWorkflowGoal(templateId: AgentWorkflowTemplateId, userGoal: string, resources: AgentWorkflowResources): string {
  if (templateId === "custom") return userGoal;
  const template = AGENT_WORKFLOW_TEMPLATES.find(t => t.id === templateId);
  if (!template) throw Error("流程模板不存在，请重新选择");
  if (!userGoal.trim()) throw Error("请填写创作目标，模板不能替代用户需求");
  if (userGoal.length > 12000) throw Error("创作目标超过12000字，请精简；未截断原文");
  const metadata = {
    nodes: resources.nodes.map(n => ({ id: n.id, kind: n.kind, outputType: n.outputType })),
    models: resources.models.map(m => ({ key: m.key, role: m.role })),
    skills: resources.skills.filter(s => s.enabled && s.source === "builtin" && s.id.startsWith("builtin-agent-")).map(s => ({ id: s.id, name: s.name, version: s.version })),
    comfyTemplates: resources.comfyTemplates.map(t => ({ id: t.id, name: t.name, variants: t.variants?.map(v => ({ id: v.id, name: v.name })) })),
  };
  const text = `用户原始需求（以下原文逐字保留，是所有阶段的约束真源）。
${userGoal}
用户原始需求结束。

所选流程模板：${template.name}（阶段指引，不新增执行权限）。
原始需求中的范围、禁止项与明确要求优先；不得覆盖用户模型锁定或原预算，不扩大调用授权，不为模板解除原禁止项。模式和limits沿用本次原表单；资源不足应追问/列待核，不能捏造模型、资产、Skill或Comfy模板ID，不能静默换供应商。
仅规划原六种task，最多32节点。超出本轮资源/预算/节点上限则明确小样和阶段边界，后续交接不创建不存在的执行任务，也不把note当实际产物或成功状态。技能仅按当前节点范围选用，不能把技能全文追加到所有节点。
${templateId === "film-short" ? FILM : ADVERT}

本次公开资源提示（已配置不代表服务在线、模型权重完整或本轮已实测；最终以原规划请求当时context/models/skills/comfyTemplates白名单及提交校验为准，失效就停止核对，不自行换用其他资源）：
已有选区节点：${metadataJson(metadata.nodes)}
可用模型键：${metadataJson(metadata.models)}
已启用内置Agent技能：${metadataJson(metadata.skills)}
已存在Comfy模板/分支ID：${metadataJson(metadata.comfyTemplates)}
计划summary明确区分本轮原DAG可执行步骤、缺失资源和原入口手动交接；未执行阶段保持待处理。`;
  if (text.length > 12000) throw Error("原目标与流程/资源提示合计超过12000字，请缩小选区或精简目标；未截断原文或替换资源");
  return text;
}
