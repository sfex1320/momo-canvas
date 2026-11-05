import { useSettings } from './stores/settingsStore';
import { generateImage as submit, type ImageGenReq } from './services/imageGen';
import { normalizeImageRequest } from './imageRequest';
import type { ModelCard } from './types';

/** 应用入口冻结本次设置；协议层只消费请求，不直接读写设置。 */
export function generateImage(card: ModelCard, req: ImageGenReq): Promise<string[]> {
  const config = normalizeImageRequest(useSettings.getState().settings.imageRequest);
  return submit(card, { ...req, codexAllowCredits: useSettings.getState().settings.codexAllowCredits === true, timeoutMs: config.timeoutSeconds * 1000, upload: config.upload });
}
