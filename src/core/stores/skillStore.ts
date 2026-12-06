/**
 * Skill Store — 安装 / 更新 / 启停 / 收藏 / 独立持久化
 * 落盘到 skills.json；Skill 本体存这里，节点/导演项目只保存 SkillBinding。
 */
import { create } from "zustand";
import { loadJSON, saveJSON } from "../persist";
import { uid } from "../utils";
import { separateSkillReferences } from "../skillReferences";
import type { MomoSkill } from "../skillTypes";
import {mergeSkillCatalog} from "../skillCatalog";

type PersistShape = { skills: MomoSkill[]; deletedBuiltinIds?: string[]; schemaVersion: 1 | 2 };

type SkillState = {
  skills: MomoSkill[];
  deletedBuiltinIds: string[];
  loaded: boolean;
  init: () => Promise<void>;
  install: (skill: MomoSkill) => Promise<void>; // 新增或更新（同 id 覆盖）
  remove: (id: string) => void;
  restoreDeletedBuiltins: () => void;
  toggleEnabled: (id: string) => void;
  toggleStarred: (id: string) => void;
  getById: (id: string) => MomoSkill | undefined;
  /** 按上下文查询已启用的 Skill（供选择器使用） */
  byContext: (ctx: string) => MomoSkill[];
};

let initOnce: Promise<void> | null = null;

export const useSkills = create<SkillState>((set, get) => ({
  skills: [],
  deletedBuiltinIds: [],
  loaded: false,

  init: () =>
    (initOnce ??= (async () => {
      const saved = await loadJSON<PersistShape>("skills.json", "v1");
      // 合并内置 Skill（用户可能禁用了内置项，保留用户的 enabled/starred 状态）
      const {builtinSkills}=await import("../skillBuiltins");
      const builtin = builtinSkills();
      // 防御：早期版本导入的 Skill 可能缺 id（展开覆盖 bug），加载时补发，避免 install 误判同 id 互相覆盖
      const userSkills = (saved?.skills ?? []).map((s) => (s.id ? s : { ...s, id: uid(8) }));
      // v1 没有删除标记，默认空；沿用 v1 存储键读取，下一次保存升级内容版本。
      const deletedBuiltinIds=Array.isArray(saved?.deletedBuiltinIds)?[...new Set(saved.deletedBuiltinIds.filter((id):id is string=>typeof id==="string"))]:[];
      set({ skills: mergeSkillCatalog(builtin,userSkills,deletedBuiltinIds), deletedBuiltinIds, loaded: true });
    })()),

  install: (skill) => {
    return (async () => {
      // 写操作前必须确保 init 完成：否则内存是空数组，会把内置 Skill 和已存数据整体覆盖落盘
      if (!get().loaded) await get().init();
      if (skill.referenceContents) skill = await separateSkillReferences(skill);
      const s = get();
      const command = skill.command?.trim().toLowerCase();
      if (command && !/^\/[\p{L}\p{N}][\p{L}\p{N}_-]{0,31}$/u.test(command)) throw Error("快捷指令以 / 开头，后接 1–32 个字母、汉字、数字或连字符");
      if (command && s.skills.some(item => item.id !== skill.id && item.command === command)) throw Error(`快捷指令 ${command} 已被占用`);
      if (command !== skill.command) skill = { ...skill, command: command || undefined };
      const idx = s.skills.findIndex((x) => x.id === skill.id);
      const skills = idx >= 0 ? s.skills.map((x) => (x.id === skill.id ? { ...skill, updatedAt: Date.now() } : x)) : [...s.skills, skill];
      const deletedBuiltinIds=s.deletedBuiltinIds.filter(id=>id!==skill.id);
      set({ skills, deletedBuiltinIds });
      await saveJSON("skills.json", "v1", { skills, deletedBuiltinIds, schemaVersion: 2 } satisfies PersistShape, {throwOnError:true});
    })();
  },

  remove: (id) => {
    void (async () => {
      if (!get().loaded) await get().init();
      const s = get();
      const target=s.skills.find(x=>x.id===id);if(!target)return;
      const {builtinSkills}=await import("../skillBuiltins");
      const isBuiltin=target.source==="builtin"||builtinSkills().some(x=>x.id===id);
      const deletedBuiltinIds=isBuiltin?[...new Set([...s.deletedBuiltinIds,id])]:s.deletedBuiltinIds;
      const skills = s.skills.filter((x) => x.id !== id);
      set({ skills, deletedBuiltinIds });
      void saveJSON("skills.json", "v1", { skills, deletedBuiltinIds, schemaVersion: 2 } satisfies PersistShape);
    })();
  },

  restoreDeletedBuiltins: () => {
    void (async()=>{
      if(!get().loaded)await get().init();
      const {builtinSkills}=await import("../skillBuiltins");
      const s=get(),ids=new Set(s.deletedBuiltinIds);
      const skills=[...s.skills,...builtinSkills().filter(x=>ids.has(x.id)&&!s.skills.some(y=>y.id===x.id))];
      set({skills,deletedBuiltinIds:[]});
      void saveJSON("skills.json","v1",{skills,deletedBuiltinIds:[],schemaVersion:2} satisfies PersistShape);
    })();
  },

  toggleEnabled: (id) => {
    void (async () => {
      if (!get().loaded) await get().init();
      const s = get();
      const skills = s.skills.map((x) => (x.id === id ? { ...x, enabled: !x.enabled, updatedAt: Date.now() } : x));
      set({ skills });
      void saveJSON("skills.json", "v1", { skills, deletedBuiltinIds:s.deletedBuiltinIds, schemaVersion: 2 } satisfies PersistShape);
    })();
  },

  toggleStarred: (id) => {
    void (async () => {
      if (!get().loaded) await get().init();
      const s = get();
      const skills = s.skills.map((x) => (x.id === id ? { ...x, starred: !x.starred } : x));
      set({ skills });
      void saveJSON("skills.json", "v1", { skills, deletedBuiltinIds:s.deletedBuiltinIds, schemaVersion: 2 } satisfies PersistShape);
    })();
  },

  getById: (id) => get().skills.find((x) => x.id === id),

  byContext: (ctx) => get().skills.filter((s) => s.enabled && s.contexts.includes(ctx as any)),
}));

/** 便利方法：React 外用 getState() 取已启用的某上下文 Skill */
export function skillsForContext(ctx: string): MomoSkill[] {
  const s = useSkills.getState();
  if (!s.loaded) void s.init();
  return s.byContext(ctx);
}

export { newSkill } from "../skillData";
