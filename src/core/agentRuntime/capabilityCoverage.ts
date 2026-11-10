/** 新可运行节点/主要编辑动作须明确登记；排除项是产品边界，不能用通配符吞掉新能力。 */
export const AGENT_RUNNABLE_EXCLUSIONS: Record<string, string> = {
  sceneComposite: '需要人工选面、放置与逐步审阅，暂不开放确定性计划',
  relight: '付费图片编辑，需 inline 确认与独立来源合同，后续接入',
  multiAngle: '付费多角度生成，需 inline 确认与独立来源合同，后续接入',
  charCard: '角色素材勾选与分支产出尚需人工审阅，后续接入',
  ecomImage: '长图多阶段付费生成与切片审阅尚未接入',
  storyboard: '节点内多阶段付费与逐镜采用尚未接入；可用 llmText 生产分镜正文',
  audioGen: '音频付费生成需 inline 确认及音频交付合同，后续接入',
  videoDub: '需人工明确音轨、替换/混音授权，后续接入',
  videoEnhance: 'SeedVR2 视频放大需本机 ComfyUI 与显卡，长视频显存风险高；尚无 Agent 真实验收，后续接入',
};
export const AGENT_EDIT_ACTION_COVERAGE: Record<string, { planKind?: 'enhanceLocal'; reason?: string }> = {
  '拆件重绘': { reason: '需要人工逐步审阅：识别框选、去字、蒙版、逐件采用与导出' },
  '高清': { planKind: 'enhanceLocal' },
  '本地放大': { planKind: 'enhanceLocal' },
  '模型重绘': { reason: '付费，需 agentSpendAllowed + inline 确认，本轮禁止' },
  '局部重绘': { reason: '付费且需要人工蒙版审阅，后续接入' },
  '抠图': { reason: '需要人工语义选择、蒙版候选审阅，后续接入' },
  '创意模板': { reason: '模板内多阶段付费生成需 inline 确认与逐步审阅' },
  '矢量重建': { reason: '此菜单打开交互重建工位，需人工校对/采用；Agent 另可规划 vectorize 智能矢量节点' },
  '重绘元素': { reason: '付费且依赖人工拆件采用，后续接入' },
  '改字': { reason: '付费且依赖人工字体/文字候选审阅，后续接入' },
  '裁剪': { reason: '需要明确人工框选几何，尚未开放计划参数' },
  '切图': { reason: '需要人工分格与切片采用，尚未开放计划参数' },
  '扩图': { reason: '付费，需 inline 确认与扩展区域审阅，后续接入' },
  '标记': { reason: '需要人工画笔/点位几何输入，尚未开放计划参数' },
  '尺寸': { reason: '原位写回会修改用户原图，尚未开放计划参数' },
  '视频配音': { reason: '需人工明确音轨、替换/混音授权，后续接入' },
  '视频放大（SeedVR2）': { reason: '需本机 ComfyUI 与显卡，长视频显存风险高；尚无 Agent 真实验收，后续接入' },
};
export const AGENT_DERIVED_ENGINE_EXCLUSIONS = { model: '付费模型重绘，需 agentSpendAllowed + inline 确认；本轮禁止', hybrid: '分区放大为实验方式，P18 真实海报（毕业/秋日/启航）全部退回本地、暂无收益，暂不开放给 Agent' };
