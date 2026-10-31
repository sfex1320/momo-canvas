import { DEFAULT_SETTINGS, type ImageRequestCfg } from './types';

/** 旧配置、导入和设置编辑共用归一化，非法数值不能关闭等待保护。 */
export function normalizeImageRequest(value?: Partial<ImageRequestCfg> | null): ImageRequestCfg {
  const defaults = DEFAULT_SETTINGS.imageRequest;
  const number = (v: unknown, fallback: number, min: number, max: number) =>
    typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fallback;
  const upload = value?.upload;
  return {
    timeoutSeconds: Math.round(number(value?.timeoutSeconds, defaults.timeoutSeconds, 30, 3600)),
    upload: {
      enabled: upload?.enabled === true,
      maxMB: number(upload?.maxMB, defaults.upload.maxMB, 0, 1024),
      maxEdge: Math.round(number(upload?.maxEdge, defaults.upload.maxEdge, 0, 32768)),
      maxMP: number(upload?.maxMP, defaults.upload.maxMP, 0, 256),
    },
  };
}
