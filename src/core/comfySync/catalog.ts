import type { ComfySyncedWorkflow, ComfyTemplate } from "../types";

export const isCatalogWorkflow = (w: ComfySyncedWorkflow) => w.status !== "source_deleted" && w.status !== "detached";
export const workflowFolder = (w: ComfySyncedWorkflow) => w.relativePath.replace(/\\/g, "/").split("/").slice(0, -1).join("/") || "根目录";
export const workflowFolderKey = (w: ComfySyncedWorkflow) => `${w.sourceId}::${workflowFolder(w)}`;

/** 多个关键词全部命中；带双引号可精确匹配名称或相对路径。 */
export function matchesWorkflow(w: ComfySyncedWorkflow, query: string, sourceName = ""): boolean {
  const q = query.trim().toLocaleLowerCase().replace(/\\/g, "/");
  if (!q) return true;
  const name = w.displayName.toLocaleLowerCase();
  const path = w.relativePath.toLocaleLowerCase().replace(/\\/g, "/");
  if (q.startsWith('"') && q.endsWith('"')) return [name, path, path.replace(/\.json$/, "")].includes(q.slice(1, -1));
  const haystack = `${name} ${path} ${sourceName.toLocaleLowerCase()}`;
  return q.split(/\s+/).every(word => haystack.includes(word));
}

/** 定制副本深拷贝所有嵌套参数/分支，断开同步标识。 */
export function editableWorkflowCopy(template: ComfyTemplate, id: string, name = `${template.name} · 定制`): ComfyTemplate {
  const copy = structuredClone(template);
  delete copy.workflowId;
  delete copy.sourceManaged;
  return { ...copy, id, name, createdAt: Date.now() };
}
