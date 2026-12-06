import type {MomoSkill} from "./skillTypes";

/** 1.0.0 原始内置正文；只认原文和换行差异，用户编辑过的指令保持原样。 */
const LEGACY_SCRIPT_WRITING_INSTRUCTIONS=`---
name: script-writing
description: 目标需要生成剧本、角色设定、场景或镜头文本时使用。
---
# 剧本与素材定义

保留用户指定题材、时长、对白和视觉约束。输出故事目标、冲突、因果动作、场景和人物表，再写可执行镜头段落；每镜包含稳定 shot_id、开始/结束毫秒、剧情目的、对白、动作、机位和所需参考素材。总时长要可求和，不以“约两分钟”掩盖不完整段落。

角色设定记录年龄、外观、服装、关键道具、不可变特征；场景记录入口、光源、空间尺度和固定物。分镜引用这些定义，不在不同镜头悄悄变装或改变持物手。素材尚未生成时明确写“待生成”，不能伪造已存在的资产 ID。

修改第三镜时仅重写该镜及确有连续性影响的后续镜头，列明影响理由；保留其余镜头内容。输出作品正文和必要结构数据，不输出私有思维过程。
`;

/** 4752c0ab 中1.0.0的完整内置规划正文；只迁移原文，保留用户改写。 */
const LEGACY_AUTONOMOUS_TASK_PLANNING_INSTRUCTIONS=`---
name: autonomous-task-planning
description: 自然语言目标需要在现有 Momo 节点中拆解为有依赖、可执行和可恢复的任务时使用。
---
# 自主任务规划

先明确交付物、强制文案、素材、比例、时长和预算。只追问缺失且会改变核心方向的内容，最多三问；一般细节列为可修改的假设。给出两到三个真正有差异的创意方向时，用关键问题承载方向选择，不为无关细节阻塞。

把每个可检查的产物映射到现有节点。文本目标先建 prompt，再由 llmText 产生剧本/场景/角色/分镜；需要真实图片时接 imageGen，需要本地工作流时仅引用已列出的 ComfyUI 模板 ID。依赖不能遗漏，彼此独立的角色和场景可以并行。输入素材只引用传入的真实节点 ID，不能凭空造图片、文件或服务地址。

先小样、后正式生产。两分钟影片按真实单段能力拆镜，不能提交一条 120 秒视频。不要把剧本当成已出片，不把假设、估价或 LLM 自评分当客观验收。

输出必须符合当前提供的 JSON Schema；不输出脚本命令、发布、删除、安装依赖或绕过预算的方法。每个任务要能说明预期输出、前置依赖和检查方式。任务失败只返工相关下游，未知提交等待核对。
`;

/** 删除标记同时过滤内置种子与历史保存项，更新、重启不能复活被删技能。 */
export function mergeSkillCatalog(builtins:MomoSkill[],installed:MomoSkill[],deletedBuiltinIds:string[]):MomoSkill[]{
  const removed=new Set(deletedBuiltinIds),merged=builtins.filter(s=>!removed.has(s.id));
  for(const s of installed){
    if(removed.has(s.id))continue;
    const index=merged.findIndex(b=>b.id===s.id);
    if(index<0){merged.push(s);continue;}
    const seed=merged[index];
    merged[index]=s.id==="builtin-element-decompose"&&s.source==="builtin"&&s.name==="元素拆解"&&s.version==="1.0.0"
      ? {...s,name:seed.name,version:seed.version,description:seed.description}:s;
    if(s.id==="builtin-agent-script-writing"&&s.source==="builtin"&&s.version==="1.0.0"
      &&seed.source==="builtin"&&seed.version==="1.1.0"
      &&s.instructions.replace(/\r\n/g,"\n")===LEGACY_SCRIPT_WRITING_INSTRUCTIONS){
      merged[index]={...s,version:seed.version,instructions:seed.instructions};
    }
    if(s.id==="builtin-agent-autonomous-task-planning"&&s.source==="builtin"&&s.version==="1.0.0"
      &&seed.source==="builtin"&&seed.version==="1.1.0"
      &&s.instructions.replace(/\r\n/g,"\n")===LEGACY_AUTONOMOUS_TASK_PLANNING_INSTRUCTIONS){
      merged[index]={...s,version:seed.version,instructions:seed.instructions};
    }
    // 仅同步内置项的旧界面名称，保留用户改名、指令与启停设置。
    if(s.source==="builtin"){
      const current=merged[index];
      const name=s.id==="builtin-planar-sheet"&&current.name==="效果图转平面总稿"?seed.name:current.name;
      const description=current.description.replace(/元素抠图与分层/g,"元素分层");
      if(name!==current.name||description!==current.description)merged[index]={...current,name,description};
    }
  }
  return merged;
}
