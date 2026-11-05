import { createRoot } from 'react-dom/client';
import { CursorStylePicker } from '../../src/modules/settings/CursorStylePicker';
import { setPreviewTheme, previewState } from './cursor-preview-store';
import '../../src/styles/theme.css';
import '../../src/styles/base.css';
import '../../src/modules/settings/settings.css';

createRoot(document.getElementById('picker-root')!).render(<CursorStylePicker/>);
Object.assign(window,{cursorPreviewQA:{setTheme:setPreviewTheme,state:previewState}});
