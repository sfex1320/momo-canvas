import { useComfy } from "./stores/comfyStore";
import { useDirector } from "./stores/directorStore";
import { toast } from "./stores/uiStore";
import { pruneDeadRecipeProject } from "./directorRecipes";
import type { DirectorProject } from "./types";

/** 模板表未加载时绝不把空内存误当成模板删除。 */
export function pruneDeadRecipes(projectId: string): DirectorProject | undefined {
  const cur = useDirector.getState().getById(projectId);
  const comfy = useComfy.getState();
  if (!cur || !comfy.loaded) return cur;
  const result = pruneDeadRecipeProject(cur, comfy.templates);
  if (result.project === cur) return cur;
  useDirector.getState().updateProject(projectId, {
    recipes: result.project.recipes,
    scenes: result.project.scenes,
    defaultRecipeId: result.project.defaultRecipeId,
  });
  if (result.removedCount) toast(`已清理 ${result.removedCount} 个失效配方，${result.project.defaultRecipeId ? "相关片段改用项目默认配方" : "请在顶部「生成配方」重新选择生成方式"}`, "info");
  return useDirector.getState().getById(projectId);
}

/** 打开项目和批量预检共用：先加载模板，再清理并返回最新项目。 */
export async function prepareDirectorProjectRecipes(project: DirectorProject): Promise<DirectorProject> {
  await useComfy.getState().init();
  return pruneDeadRecipes(project.id) ?? pruneDeadRecipeProject(project, useComfy.getState().templates).project;
}
