import type { DirectorProject } from "../types";

/** A single-segment recovery draft and the film may both cover this segment.
 * An empty entry in the newer draft deliberately clears an old assignment. */
export function previsSegmentNotes(project: DirectorProject, segmentId: string): string {
  const drafts = [project.previsDrafts?.film, project.previsDrafts?.["segment-"+segmentId]]
    .sort((a,b) => Number(b?.momoEdited || 0) - Number(a?.momoEdited || 0));
  for (const draft of drafts) {
    const notes = draft?.momoSegmentNotes;
    if (!notes || typeof notes !== "object" || !Object.prototype.hasOwnProperty.call(notes,segmentId)) continue;
    const value = (notes as Record<string,unknown>)[segmentId];
    return typeof value === "string" ? value.trim() : "";
  }
  return "";
}
