import { create } from "zustand";
import { loadJSON, saveJSON } from "../persist";
import { isWebCloudApp } from "../../platform/env";
import { bindCloudSnapshot, requireCloudSpace } from "../../platform/cloudSession";
import type { BrandKit } from "../types";

export const emptyBrand = (): BrandKit => ({ name: "", colors: [], fonts: "", rules: "", forbidden: "", logoAssetIds: [], enabled: false });
let writes = Promise.resolve();
export const useDesign = create<{ brands: Record<string, BrandKit>; init: () => Promise<void>; save: (boardId: string, kit: BrandKit) => Promise<void> }>((set,get) => ({
  brands: {},
  init: async () => {
    const space = isWebCloudApp ? requireCloudSpace() : undefined;
    const brands = await loadJSON<Record<string, BrandKit>>("design-kits.json", "v1");
    if (space && requireCloudSpace() !== space) return;
    const kits = Object.entries(brands ?? {}).filter(([, kit]) => kit && Array.isArray(kit.colors) && Array.isArray(kit.logoAssetIds));
    set({ brands: Object.fromEntries(kits.map(([id, kit]) => [id, { ...emptyBrand(), ...kit }])) });
  },
  save: async (boardId, kit) => {
    const previous = get().brands;
    const brands = { ...previous, [boardId]: structuredClone(kit) };
    if (isWebCloudApp) bindCloudSnapshot(brands, requireCloudSpace());
    set({ brands });
    const pending = writes.catch(() => {}).then(() => saveJSON("design-kits.json", "v1", brands, { throwOnError: true }));
    writes = pending;
    try { await pending; } catch (error) {
      if (get().brands === brands) set({ brands: previous });
      throw error;
    }
  },
}));

export function brandPrompt(boardId: string, prompt: string) {
  const b=useDesign.getState().brands[boardId];
  if(!b?.enabled) return prompt;
  const colors=b.colors.map(value=>value.trim()).filter(Boolean);
  const lines=[colors.length ? `标准色：${colors.join("、")}` : "",b.fonts.trim() ? `字体要求：${b.fonts.trim()}` : "",b.rules.trim(),b.forbidden.trim() ? `禁止：${b.forbidden.trim()}` : ""].flatMap(value=>value.split(/\r?\n/).map(line=>line.trim()).filter(Boolean));
  const name=b.name.trim();
  if(!name&&!lines.length) return prompt;
  const block=[name ? `【品牌规范：${name}】` : "【品牌规范】",...lines].join("\n");
  return prompt ? `${prompt}\n${block}` : block;
}
