import type { MomoSkill, SkillPurpose } from './skillTypes';

export const VALID_SKILL_PURPOSES: readonly SkillPurpose[] = ['script-plan','segment-authoring','compile-video-prompt','compile-image-prompt','project-package','validate'];
type PurposeSource = Pick<MomoSkill,'purpose'|'name'|'instructions'|'contexts'|'phase'> & Pick<Partial<MomoSkill>,'purposes'>;

/** 纯路由元数据推断；不引用设置和持久化。 */
export function purposesOfSkill(sk: PurposeSource): SkillPurpose[] {
  const declared = sk.purposes?.filter(p=>VALID_SKILL_PURPOSES.includes(p));
  if (declared?.length) return [...new Set(declared)];
  if (sk.purpose) return [sk.purpose];
  if (/^h3-script-package$/i.test(sk.name)) return ['script-plan','project-package'];
  if (/^h3-prompt-writing$/i.test(sk.name)) return ['compile-video-prompt'];
  const hay = `${sk.name}\n${sk.instructions.slice(0,1500)}`;
  if (/剧本拆分|拆解|拆分能力|script[- ]?plan|分段规划|故事规划|接力规划/.test(hay)) return ['script-plan'];
  if (/项目包|交付规范|project[- ]?package|导出校验/.test(hay)) return ['project-package'];
  if (/提示词结构|提示词写作|prompt.{0,6}writ|H3 提示词|六段式|输出.{0,8}提示词|方言/.test(hay)) return ['compile-video-prompt'];
  if (sk.phase === 'model-adapter') return ['compile-video-prompt'];
  if (sk.phase === 'validate') return ['validate'];
  return ['segment-authoring'];
}
export function purposeOfSkill(sk: PurposeSource): SkillPurpose { return purposesOfSkill(sk)[0]; }
