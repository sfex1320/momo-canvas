import React from 'react';
import { createRoot } from 'react-dom/client';
import App from '../../src/App';
import { useSettings, resolveModelCard } from '../../src/core/stores/settingsStore';
import { useUi, pushError } from '../../src/core/stores/uiStore';
import '../../src/styles/theme.css';
import '../../src/styles/base.css';
import '../../src/modules/shell/shell.css';
import '../../src/modules/settings/settings.css';

Object.assign(window, { onboardingQA: { useSettings, useUi, resolveModelCard, pushError } });
createRoot(document.getElementById('root')!).render(<React.StrictMode><App /></React.StrictMode>);
