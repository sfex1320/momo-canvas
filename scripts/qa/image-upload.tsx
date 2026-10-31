import { createRoot } from 'react-dom/client';
import { ImageRequestSettings } from '../../src/modules/settings/ImageRequestSettings';
import { prepareImageUpload, uploadDimensions } from '../../src/core/imageUpload';
import { generateImage } from '../../src/core/imageGeneration';
import { useSettings } from '../../src/core/stores/settingsStore';
import { normalizeImageRequest } from '../../src/core/imageRequest';
import { xfetch } from '../../src/core/services/http';
import { runCustomFlow } from '../../src/core/services/customProto';
import '../../src/styles/theme.css';
import '../../src/styles/base.css';
import '../../src/modules/settings/settings.css';

await useSettings.getState().init();
Object.assign(window, { uploadQA: { prepareImageUpload, uploadDimensions, generateImage, useSettings, normalizeImageRequest, xfetch, runCustomFlow } });
createRoot(document.getElementById('root')!).render(<main style={{ maxWidth: 860, padding: 24, margin: 'auto' }}><ImageRequestSettings /></main>);

