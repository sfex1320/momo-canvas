/** 生图规划与能力读取共用说明，不影响执行授权或模型能力校验。 */
export const AGENT_IMAGE_GENERATION_RULES = `background:"transparent" 只能选 imageFeatures.transparent=true 的模型；贴纸、表情、图标、可叠加素材需透明背景时优先直接生成透明图。
outputFormat:"gif" 是 GPT Image 2.6 动图（gifFrameCount 2–16、gifFrameMs 20–2000 毫秒，gifSize 缺省 auto），不能透明；动态表情每个表情一个 imageGen，只选 imageFeatures.gif=true 的模型，提示词只写单个表情动作、不写文字。
outputFormat:"svg" 只能纯文字生成、单张；同一角色或形象的多张图，必须把同一张照片或角色设定图（或已生成的静态表情）作为每个任务的 inputs/dependsOn，保持形象一致。
用户给照片/角色图要「表情包/贴纸套图/一套表情」时，静态用 creativePreset，presetId 选 ai-sticker9/ai-sticker16，inputs 填该照片节点；expressions 用点名表情，否则默认；要文字时 captions 只用用户原话或明确约定的词，本地配字，不让模型在图里写字。
计划按实际请求数估算；超上限时任务卡请用户放宽，无需为省次数少做用户要求的表情。`;
