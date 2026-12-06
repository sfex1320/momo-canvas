import type {MomoSkill} from './skillTypes';
import {PLANAR_SHEET_RULES} from './planarSheetPrompt';
import POSTER_REBUILD_RULES from '../../skills/poster-reconstruction/SKILL.md?raw';
import {H3_AUTHOR_RULES} from './studio/h3AuthoringCore';
import {ELEMENT_FLAT_RULES} from './elementFlatPlan';
import {agentRuntimeSkillSeeds} from './agentRuntime/skillSeeds';

/** 内置 Skill */
export function builtinSkills(): MomoSkill[] {
  const now = Date.now();
  return [
    ...agentRuntimeSkillSeeds(),
    ...workbenchTaskSkills(now),
    {id:'builtin-h3-segment-author',name:'H3 分段写作',version:'1.0.0',source:'builtin',description:'把已确认的剧情片段写成可审阅的动作、对白与连续性；最终模型语法由项目的提示词编译 Skill 负责。',contexts:['director.project','director.segment','prompt.video'],phase:'authoring',purpose:'segment-authoring',output:'text',instructions:'按本段已确认的剧情、时长、参考素材和对白写作。每段有明确的动作因果、人物站位、视线和结束状态，承接紧邻上一段。对白原文逐字保留，按实际发声顺序安排；不增加剧情，不平均切时长。中文供人审阅，英文画面描述交给本地 H3 提示词编译规范，编号只在本段连续。',variables:[],enabled:true,createdAt:now,updatedAt:now},
    {id:'builtin-h3-preflight',name:'H3 单段校验',version:'1.0.0',source:'builtin',description:'进入模型前检查单段结构、参考、时间轴、对白与英文正文。使用内置声明式校验器，不执行脚本。',contexts:['director.project','director.segment','prompt.video'],phase:'validate',purpose:'validate',output:'text',instructions:'通过内置单段校验器报告具体规则、行号和修正建议。项目包文件清单、哈希和资产册不属于单段校验。',validators:['h3-structure','h3-subjects','h3-pictures','h3-timeline','h3-duration','h3-dialogue','h3-language'],variables:[],enabled:true,createdAt:now,updatedAt:now},
    {id:'builtin-poster-reconstruction',name:'海报可编辑重建',version:'1.0.0',source:'builtin',kind:'workflow',description:'仅在可编辑海报入口规划图层，保留已校对文案和产品 Logo。',contexts:['poster.layout'],phase:'analyze',output:'poster-plan',instructions:POSTER_REBUILD_RULES,variables:[],enabled:true,createdAt:now,updatedAt:now},
    {id:"builtin-planar-sheet",name:"立体转平面矢量",version:"1.0.0",source:"builtin",kind:"workflow",description:"在编辑 → 拆件重绘中，将立体效果图生成平面总稿，识别框选后逐件高清重绘。",contexts:["prompt.image","studio.image","agent.image"],phase:"authoring",purpose:"compile-image-prompt",output:"text",instructions:PLANAR_SHEET_RULES,variables:[],enabled:true,createdAt:now,updatedAt:now},
    {id:"builtin-h3-bilingual-author",name:"H3 中文排版与英文执行",version:"1.0.0",source:"builtin",kind:"workflow",description:"中文文案按 H3 模式排版，翻译英文描述，保留原语对白、可见文字与参考编号。",contexts:["prompt.video","director.segment","agent.video"],phase:"authoring",purpose:"compile-video-prompt",output:"text",instructions:H3_AUTHOR_RULES,variables:[],enabled:true,createdAt:now,updatedAt:now},
    {
      id: "builtin-element-decompose", name: "单件视图重绘", version: "1.1.0", source: "builtin", kind: "workflow",
      description: "将美陈、文化墙立体效果图逐件重建为平面稿，支持正面/背面/底面、配色与尺寸。识别部件范围并逐件高清重绘。",
      contexts: ["prompt.image", "studio.image", "agent.image"], phase: "authoring", purpose: "compile-image-prompt", output: "text",
      instructions: ELEMENT_FLAT_RULES, triggers: ["单件正面重绘", "单件背面重绘", "单件底面重绘"],
      variables: [
        { key: "view", label: "视图", type: "select", options: ["正面", "背面", "底面"], default: "正面" },
        { key: "backColor", label: "背面颜色", type: "text", default: "#ffffff" },
        { key: "bottomColor", label: "底面颜色", type: "text", default: "#eeeeee" },
        { key: "background", label: "背景颜色", type: "text", default: "#ffffff" },
        { key: "size", label: "输出尺寸", type: "text", default: "1024×1024 px" },
      ], enabled: true, createdAt: now, updatedAt: now,
    },
    {
      id: "builtin-prompt-polish",
      name: "提示词精修",
      version: "1.0.0",
      description: "把粗糙的绘画意图优化为高质量中文提示词：补充主体细节、构图、光影、风格、质感、镜头信息",
      source: "builtin",
      // prompt.text 必须在列：提示词节点的工具弹窗在「无同路参考图」时只查 prompt.text，
      // 缺了它会出现「有图的节点能看到、没图的新节点上凭空消失」的错位
      contexts: ["prompt.text", "prompt.image", "prompt.video", "agent.image", "agent.video"],
      phase: "authoring",
      purpose: "compile-image-prompt",
      output: "text",
      instructions: `你是一位顶级 AI 绘画提示词专家。用户会给你一段绘画意图或粗糙提示词，请把它优化为一段高质量的中文绘画提示词。

要求：
- 补充主体细节（外貌、服装、材质、姿势）
- 补充构图（景别、视角、画面布局）
- 补充光影（光源方向、明暗对比、氛围）
- 补充风格与质感（绘画/摄影/3D、色调）
- 补充镜头信息（焦段、景深、运动）
- 保持原意，不改变用户的核心意图
- 只输出优化后的提示词本身，不要任何解释或前后缀`,
      variables: [
        {
          key: "style",
          label: "风格倾向",
          type: "select",
          options: ["自动", "电影感", "动漫", "写实摄影", "油画", "水彩", "3D 渲染"],
          default: "自动",
          hint: "引导优化方向；「自动」由模型判断",
        },
      ],
      enabled: true,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: "builtin-remote-video-prompt",
      name: "外调视频提示词规范",
      version: "1.0.0",
      description:
        "外调第三方视频 API（Kling / Google Veo / Gemini 视频等）的提示词写法规范——自然语言段落式，与本地 H3 六段式互斥使用。绑定到项目并把生效范围设为「仅外调」即可。",
      source: "builtin",
      contexts: ["prompt.video", "director.project", "studio.mv"],
      phase: "model-adapter",
      purpose: "compile-video-prompt",
      output: "text",
      instructions: `【外调视频模型提示词规范（Kling / Veo / Gemini Video 等第三方 API）】

发送给外调视频模型的提示词请遵守以下规范（与本地 ComfyUI 的 H3 结构化六段式不同，外调模型偏好连贯自然语言）：

1. 用一段连贯的自然语言描述画面：主体（谁/什么）→ 动作（做什么、先后顺序）→ 环境（在哪里、时间/天气）→ 镜头（景别、运镜方式）→ 光线与色调 → 整体风格。
2. 单段叙事：一次生成只讲一个连续动作或场景变化，不写多镜头剪辑指令（外调单次生成不做剪辑）。
3. 运镜用通用词汇（push in / pull back / pan left / tracking shot / static shot），时长语义明确（"in X seconds" 仅在模型支持时使用）。
4. 禁止出现本地工作流专用的占位语法与结构标记：不写 <Picture N> / <Video N> / <Audio N>、不写 subject_definitions、不写六段式小节头。参考素材已在请求的媒体通道里，提示词里只描述内容本身。
5. 对白与拟声直接写成引号内的台词或声音描述，不使用标记包裹。
6. 保持与项目风格锚点（色调、胶片感等）一致；负向内容（字幕、水印）交给负向参数，不在正文中反复强调。
7. 提示词语言跟随目标模型的偏好（Kling 中文友好，Veo/Gemini 系建议英文段落）；输出前保持术语准确、无歧义。

本规范用于约束「要发给外调模型前的最终提示词」：如果输入已是符合上述规范的段落式提示词，原样输出即可。`,
      variables: [
        {
          key: "lang",
          label: "提示词语言",
          type: "select",
          options: ["自动", "中文", "英文"],
          default: "自动",
          hint: "外调模型的提示词语言倾向（Kling 中文友好，Veo/Gemini 建议英文）",
        },
      ],
      enabled: true,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: "builtin-ltx-video-prompt",
      name: "LTX 视频提示词方言",
      version: "1.0.0",
      description:
        "本地 LTX-Video（ComfyUI 模板）的提示词适配：音画联合描述、多关键帧、延展与 V2V 语义。不复用 H3 六段式。绑定后把生效范围设为「仅本地」+ 关键词 LTX。",
      source: "builtin",
      contexts: ["prompt.video", "director.project"],
      phase: "model-adapter",
      purpose: "compile-video-prompt",
      output: "text",
      instructions: `【LTX-Video 提示词方言（本地 ComfyUI 通道）】

发送给 LTX 的提示词遵守以下规范（与 H3 结构化六段式不同，LTX 偏好连贯的音画联合自然语言）：

1. 一段连贯的英文优先描述：主体 → 动作与运镜（camera orbit / dolly in / static 等通用术语）→ 环境 → 光线 → 风格；把声音事件写进描述本身（LTX 支持音画联合生成，如 "waves crash as the camera pushes in"）。
2. 多关键帧模板：关键帧之间的过渡动作要写成时间上平滑衔接的一句；不写帧编号语法（帧已通过模板图片入口投喂）。
3. 延展（extend）：描述承接源视频结尾的动作延续，不重述已发生内容。
4. V2V / Retake：描述目标变化（动作、外观、风格），保持镜头与构图不变的部分明确写 "same camera, same framing"。
5. LoRA：触发词放在描述开头（如 "ltxl_realism v0.9,"），不在提示词里写权重数字（权重走模板参数）。
6. 时长/帧数/分辨率/显存约束由模板能力档案决定，提示词里不重复声明。
7. 中文需求先在内心翻译成英文再输出；对白保持原语言加引号。

本规范用于约束「发给 LTX 前的最终提示词」；若输入已符合上述规范，原样输出。`,
      variables: [],
      enabled: true,
      createdAt: now,
      updatedAt: now,
    },
  ];
}

function workbenchTaskSkills(now: number): MomoSkill[] {
  const defaults = { version: "1.0.0", source: "builtin", kind: "workflow", phase: "analyze", output: "text", enabled: true, createdAt: now, updatedAt: now } as const;
  return [
    { ...defaults, id: "builtin-wb-brand-application", name: "应用品牌规范", contexts: ["agent.image"],
      description: "按已确认的标志、主辅色、字体和安全区检查画面。",
      instructions: "从用户本轮文案与已引用的资产读取品牌规范。逐项检查标志是否清晰、主辅色是否分工、标题和标志是否越过安全区。每次修改只处理指出的版式或品牌问题，保留正版标志和确认过的文案。资料缺失时列出具体缺项，避免自行补造品牌事实。",
      variables: [{ key: "deliverable", label: "交付场景", type: "select", options: ["品牌海报", "电商首图", "社交媒体"], default: "品牌海报" }] },
    { ...defaults, id: "builtin-wb-continuity-review", name: "镜头连续性检查", contexts: ["agent.video"], purpose: "validate",
      description: "对照相邻镜头的入出点，标出需要修正的帧或动作。",
      instructions: "仅使用本轮提供的相邻镜头和参考。对照上一镜末帧与下一镜首帧，按人物位置、视线、道具接触、镜头轴线、主光、音轨六项检查。每项记录明确的画面证据。没有相邻素材时列出缺件。只给局部修正建议，保留已经通过的镜头与原对白。",
      variables: [{ key: "focus", label: "检查重点", type: "select", options: ["全部", "人物与视线", "道具与动作", "光线与音轨"], default: "全部" }] },
    { ...defaults, id: "builtin-wb-character-sheet", name: "角色一致性设定", contexts: ["agent.image", "prompt.text", "prompt.image"],
      description: "从人物参考整理可用于换姿势、三视图与换镜头的固定特征。",
      instructions: "根据提供的角色参考，把固定特征（脸型、五官、发型、身形、核心服饰与独特标记）和本镜可变因素（表情、姿态、机位、环境）分开。写出三视角共用的身份描述与应核对的细节。有冲突的参考先逐项列明，保留用户确认的版本。不推测未经提供的年龄、身份或背景故事。",
      variables: [] },
    { ...defaults, id: "builtin-wb-product-main-image", name: "电商主图构图", contexts: ["agent.image", "prompt.text", "ecom.layout"],
      description: "根据商品参考设计镜头、材质光、画面比例和文案留白。",
      instructions: "保留商品原比例、真实包装、Logo 和辨识部件。输出一条主图构图方案与两条可替换方案，每条说明主体位置、景别、背景、补光方向和文案留白。先写明用户提供的目标比例。无法核实的卖点和规格保持待补充，画内不凭空生成文案或证书。",
      variables: [] },
    { ...defaults, id: "builtin-wb-shot-breakdown", name: "剧本拆镜清单", contexts: ["agent.video", "prompt.video"],
      description: "把剧本拆成有明确拍摄意图和素材需求的镜头表。",
      instructions: "按动作因果和信息转折拆镜。每个镜头写明目的、景别与机位、开头画面、关键动作、结尾状态、原对白和需引用的角色/场景/道具。无法确认的时间或素材用待确认表示。先交镜头表，等待用户确认后再进入素材生成。",
      variables: [] },
    { ...defaults, id: "builtin-wb-reference-inventory", name: "参考素材整理", contexts: ["agent.image", "agent.video"],
      description: "按素材用途和镜头关联整理参考，找出重复、冲突与缺项。",
      instructions: "只将本轮素材按角色、场景、道具、声音、成片或视觉参考分类。每项记录用户可识别的文件名、可见内容、适用镜头、已确认状态。相似件列为候选重复，保留版本差异。单独列出内容、分辨率或授权需要用户确认的项，不删除或覆盖原件。",
      variables: [] },
  ];
}
