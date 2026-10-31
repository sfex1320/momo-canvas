import { createRoot } from 'react-dom/client';
import { SettingsDialog } from '../../src/modules/settings/SettingsDialog';
import { useSettings } from '../../src/core/stores/settingsStore';
import { useUi } from '../../src/core/stores/uiStore';
import '../../src/styles/theme.css';
import '../../src/styles/base.css';
import '../../src/modules/settings/settings.css';

await useSettings.getState().init();
Object.assign(window, { settingsOrganizationQA: { useSettings, useUi } });
createRoot(document.getElementById('root')!).render(<SettingsDialog />);
useUi.getState().openSettings('models');
