import { StrictMode, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { ErrorDialog } from '../../src/ui/ErrorNotice';
import { PopSelect } from '../../src/ui/PopSelect';
import { IcText } from '../../src/ui/icons';
import { useSettings } from '../../src/core/stores/settingsStore';
import { DEFAULT_HOTKEYS, HOTKEY_LABEL } from '../../src/core/types';
import { NODE_CATALOG } from '../../src/modules/canvas/nodeCatalog';
import * as runControl from '../../src/core/runControl';
import * as runner from '../../src/core/runner';
import { useAgent } from '../../src/core/stores/agentStore';
import { useDirectorCtx } from '../../src/core/directorContext';
import { useDirector } from '../../src/core/stores/directorStore';

function Fixtures() {
  const [mode, setMode] = useState('');
  Object.assign(window, { canvasHotkeysQA: { useSettings, DEFAULT_HOTKEYS, HOTKEY_LABEL, NODE_CATALOG, runControl, runner, useAgent, useDirector, useDirectorCtx, setMode } });
  if (mode === 'error') return <ErrorDialog message="隔离错误提示，不调用模型" onClose={() => setMode('')} />;
  if (!mode) return null;
  return <aside style={{ position: 'fixed', top: 80, right: 10, zIndex: 900, padding: 12, background: 'var(--panel-solid)' }}>
    {mode === 'pop' ? <PopSelect value="one" onChange={() => setMode('')} options={[{ value: 'one', label: '测试选项', icon: <IcText /> }]} /> : <>
      <input aria-label="QA 输入框" defaultValue="原始文字" />
      <textarea aria-label="QA 多行输入框" defaultValue="原始文字" />
      <div contentEditable suppressContentEditableWarning aria-label="QA 可编辑文字" tabIndex={0}>原始文字</div>
    </>}
    <button onClick={() => setMode('')}>关闭测试控件</button>
  </aside>;
}
createRoot(document.getElementById('qa-fixtures')!).render(<StrictMode><Fixtures /></StrictMode>);
