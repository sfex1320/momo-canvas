import { create } from "zustand";
import { loadJSON, saveJSON } from "../persist";
import { pushError } from "./uiStore";
import type { BrandKit } from "../types";

export const emptyBrand = (): BrandKit => ({ name: "", colors: [], fonts: "", rules: "", forbidden: "", logoAssetIds: [], enabled: false });
let writes = Promise.resolve();
export const useDesign = create<{ brands: Record<string, BrandKit>; init: () => Promise<void>; save: (boardId: string, kit: BrandKit) => void }>((set,get) => ({
  brands: {},
  init: async () => { const brands = await loadJSON<Record<string,BrandKit>>("design-kits.json","v1"); if (brands && typeof brands==="object") set({brands:Object.fromEntries(Object.entries(brands).filter(([,b])=>b && Array.isArray(b.colors) && Array.isArray(b.logoAssetIds)).map(([id,b])=>[id,{...emptyBrand(),...b}]))}); },
  save: (boardId,kit) => {
    const brands = {...get().brands,[boardId]:kit}; set({brands});
    writes = writes.catch(()=>{}).then(()=>saveJSON("design-kits.json","v1",brands)).catch(e=>pushError("品牌包保存",String(e)));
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
