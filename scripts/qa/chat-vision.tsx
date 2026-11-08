// 真实模型设置页、服务商编辑器与 ModelPicker；不挂载应用或模型执行器。
import { createRoot } from 'react-dom/client';
import { ModelsTab } from '../../src/modules/settings/tabs/ModelsTab';
import { ModelPicker } from '../../src/ui/ModelPicker';
import { useSettings, resolveModelCard } from '../../src/core/stores/settingsStore';
import { chatCaps } from '../../src/core/modelMeta';
import '../../src/styles/theme.css';
import '../../src/styles/base.css';
import '../../src/modules/settings/settings.css';

await useSettings.getState().init();
if (!useSettings.getState().settings.models.providers.length) {
  useSettings.getState().importSettings({ models: { providers: [{
    id: 'vision-qa', name: 'OpenAI · 识图设置', baseUrl: 'https://example.invalid/v1', apiKey: 'qa-placeholder',
    models: {
      chat: { protocol: 'openai', models: ['gpt-6-luna', 'gpt-6.1-terra', 'custom-chat', 'custom/' + 'long-model-name-'.repeat(8)] },
      image: { protocol: 'openai', models: ['gpt-image-2'] },
    },
  }], defaults: { chat: 'vision-qa::gpt-6-luna' } } });
}
createRoot(document.getElementById('root')!).render(
  <main style={{ maxWidth: 760, padding: 24 }}>
    <div className="set-card" data-testid="chat-picker" style={{ maxWidth: 400, marginBottom: 16 }}>
      <div className="set-card-h"><span className="set-card-title">对话模型</span></div>
      <ModelPicker role="chat" onChange={() => {}} />
    </div>
    <ModelsTab />
  </main>,
);
Object.assign(window, { chatVisionQA: { useSettings, resolveModelCard, chatCaps } });
