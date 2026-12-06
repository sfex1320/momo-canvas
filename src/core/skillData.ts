import type { MomoSkill } from './skillTypes';
import { uid } from './utils';

/** 无 store 依赖的 Skill 工厂，供安全导入与离线测试共用。 */
export function newSkill(partial: Partial<MomoSkill>): MomoSkill {
  const now=Date.now();
  const merged:MomoSkill={id:uid(8),name:'未命名 Skill',version:'1.0.0',description:'',source:'import',contexts:['prompt.text'],phase:'authoring',output:'text',instructions:'',variables:[],enabled:true,createdAt:now,updatedAt:now,...partial};
  if(!merged.id)merged.id=uid(8);
  return merged;
}
