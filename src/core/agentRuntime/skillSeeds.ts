import type { MomoSkill } from "../skillTypes";
import planning from "../../../skills/autonomous-task-planning/SKILL.md?raw";
import script from "../../../skills/script-writing/SKILL.md?raw";
import spatial from "../../../skills/spatial-depth-direction/SKILL.md?raw";
import poster from "../../../skills/commercial-poster-design/SKILL.md?raw";
import quality from "../../../skills/quality-review/SKILL.md?raw";
import repair from "../../../skills/automatic-repair/SKILL.md?raw";

const seeds = [
  ["autonomous-task-planning", "自主任务规划", "自然语言目标的依赖规划与关键追问", planning],
  ["script-writing", "剧本与素材定义", "剧本、角色、场景和分镜文本", script],
  ["spatial-depth-direction", "空间纵深与物理互动", "摄影机、遮挡、接触因果和连续性", spatial],
  ["commercial-poster-design", "商业海报与延展", "强制文案与不同画幅重新布局", poster],
  ["quality-review", "可审计质量检查", "工程证据与视觉判断分开验收", quality],
  ["automatic-repair", "定点返工", "依赖闭包、旧版本与有限重试", repair],
];
export function agentRuntimeSkillSeeds(): MomoSkill[] {
  const now = Date.now();
  return seeds.map(([slug, name, description, instructions]) => ({ id: `builtin-agent-${slug}`, name, description, instructions, version: slug === "script-writing" || slug === "autonomous-task-planning" ? "1.1.0" : "1.0.0", source: "builtin", kind: "workflow", contexts: ["agent.image", "agent.video", "studio.director"], phase: "analyze", purpose: slug === "quality-review" || slug === "automatic-repair" ? "validate" : "script-plan", output: "text", variables: [], enabled: true, createdAt: now, updatedAt: now }));
}
