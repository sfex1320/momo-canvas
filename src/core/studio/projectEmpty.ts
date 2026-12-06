import type { AssetItem, DirectorProject } from "../types";
import { projectHasContent } from "./projectDisplay";

/** 清理与首次导入共用的保守空白判定；命名、素材、绑定或已写内容一律保留。 */
export function projectRetentionReason(
  project: DirectorProject,
  assets: ReadonlyArray<Pick<AssetItem, "director" | "projectMirrors">> = [],
  busyProjectIds: readonly string[] = [],
): string | undefined {
  if (busyProjectIds.includes(project.id)) return "有任务在运行";
  if (project.workspace) return "已绑定项目文件夹";
  if (assets.some(a => a.director?.projectId === project.id || a.projectMirrors?.[project.id])) return "包含关联素材";
  if (project.script.trim() || project.scripts?.length) return "包含剧本";
  if (project.scenes.length || Object.keys(project.previsDrafts ?? {}).length) return "包含场景或预演";
  if (projectHasContent(project)) return "包含创作内容";
  if (project.packageArchive || project.agentStyleBible || project.agentStoryboard || project.directorSession ||
    project.directorProposals?.length || project.visualReviews?.length || project.deliveries?.length ||
    project.pendingManifestCleanups?.length || project.primaryScriptId) return "包含版本或制作记录";
  const hasValue = (value: unknown): boolean => typeof value === "string" ? !!value.trim()
    : Array.isArray(value) ? value.some(hasValue)
    : value !== null && typeof value === "object" ? Object.values(value).some(hasValue) : !!value;
  if (project.videoSpecDefaults?.linkedOutput || project.videoSpecDefaults?.durationSec != null || (project.aspect && project.aspect !== "16:9")) return "自定义了项目规格";
  if (hasValue(project.ruleSet)) return "已设置制作规则";
  if (project.name.trim() && project.name.trim() !== "未命名项目") return "已命名";
  return undefined;
}

export function isPristineEmptyProject(
  project: DirectorProject,
  assets: ReadonlyArray<Pick<AssetItem, "director" | "projectMirrors">> = [],
  busyProjectIds: readonly string[] = [],
): boolean {
  return !projectRetentionReason(project, assets, busyProjectIds);
}

/** 当前项目与在途项目由调用方排除；返回稳定 ID，确认时必须重新核对内容。 */
export function emptyProjectIds(
  projects: readonly DirectorProject[],
  assets: ReadonlyArray<Pick<AssetItem, "director" | "projectMirrors">> = [],
  excludedProjectIds: readonly string[] = [],
): string[] {
  return projects.filter(p => !excludedProjectIds.includes(p.id) && isPristineEmptyProject(p, assets)).map(p => p.id);
}
