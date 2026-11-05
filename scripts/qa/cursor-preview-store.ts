import { useSyncExternalStore } from 'react';
import { applyCursorStyle } from '../../src/core/cursorTheme';
import type { CursorStyle, ThemeName } from '../../src/core/types';

// 仅供隔离审查页使用；不加载真实设置、账户、持久化或原生桥接。
let state = { settings:{theme:'light' as ThemeName,cursorStyle:'ink' as CursorStyle}, update };
const listeners = new Set<()=>void>();
function update(key: 'theme' | 'cursorStyle', value: ThemeName | CursorStyle) {
  state = { ...state, settings:{ ...state.settings, [key]:value } };
  document.documentElement.dataset.theme = state.settings.theme;
  applyCursorStyle(state.settings.cursorStyle);
  listeners.forEach(listener=>listener());
}
export function useSettings<T>(selector:(value:typeof state)=>T) {
  return selector(useSyncExternalStore(listener=>{ listeners.add(listener); return ()=>listeners.delete(listener); },()=>state));
}
export function setPreviewTheme(theme:ThemeName) { update('theme',theme); }
export function previewState() { return state.settings; }
