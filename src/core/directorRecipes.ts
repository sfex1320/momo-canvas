import type { DirectorProject } from "./types";

/** 删除模板失效的配方和孤儿引用；Take 内的历史快照保持原样。 */
export function pruneDeadRecipeProject(
  project: DirectorProject,
  templates: ReadonlyArray<{ id: string }>,
): { project: DirectorProject; removedCount: number } {
  const templateIds = new Set(templates.map((t) => t.id));
  const recipes = project.recipes.filter((r) => r.engine !== "comfy" || !r.templateId || templateIds.has(r.templateId));
  const recipeIds = new Set(recipes.map((r) => r.id));
  const defaultRecipeId = project.defaultRecipeId && recipeIds.has(project.defaultRecipeId) ? project.defaultRecipeId : undefined;
  let changed = recipes.length !== project.recipes.length || defaultRecipeId !== project.defaultRecipeId;
  const scenes = project.scenes.map((scene) => {
    let sceneChanged = false;
    const segments = scene.segments.map((segment) => {
      if (!segment.recipeId || recipeIds.has(segment.recipeId)) return segment;
      changed = sceneChanged = true;
      return { ...segment, recipeId: undefined };
    });
    return sceneChanged ? { ...scene, segments } : scene;
  });
  return {
    project: changed ? { ...project, recipes, defaultRecipeId, scenes } : project,
    removedCount: project.recipes.length - recipes.length,
  };
}

/** 无可用执行入口时，给出本地多参考工作流的明确配置位置。 */
export const DIRECTOR_RECIPE_GUIDANCE = "请在顶部「生成配方」选择模板，或打开「管理配方…」创建配方；H3 多参考视频请先在「设置 → ComfyUI 模板」导入含图片参考入口的视频工作流，再选择「多参考视频」。";
