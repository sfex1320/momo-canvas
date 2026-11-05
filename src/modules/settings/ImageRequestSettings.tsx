import { useSettings } from '../../core/stores/settingsStore';
import { normalizeImageRequest } from '../../core/imageRequest';
import { NumberInput } from '../../ui/NumberInput';
import { Switch } from '../../ui/kit';
import { SetCard, SetRow } from './SetUI';

const UPLOAD_LIMITS = [
  ['maxMB', '单张大小', 'MB', 1024, 0.5, '按图片文件计算'],
  ['maxEdge', '最长边', '像素', 32768, 256, '超出时等比缩小'],
  ['maxMP', '总像素', '百万像素', 256, 1, '宽 × 高的上限'],
] as const;

export function ImageRequestSettings() {
  const saved = useSettings(s => s.settings.imageRequest);
  const update = useSettings(s => s.update);
  const config = normalizeImageRequest(saved);
  const upload = config.upload;
  return <div className="model-request-settings" data-testid="image-request-settings">
    <SetCard title="请求等待" help="服务商自己的等待上限可能更短，以先到者为准。">
      <SetRow label={<label htmlFor="image-request-timeout">生图等待时限</label>} desc="等待绘画服务开始响应，默认 600 秒">
        <span className="set-unit-input">
          <NumberInput id="image-request-timeout" aria-label="生图等待时限（秒）" className="input sm"
            min={30} max={3600} step={30} value={config.timeoutSeconds}
            onChange={e => update('imageRequest', { ...config, timeoutSeconds: e.currentTarget.valueAsNumber })} />
          <span className="set-unit">秒</span>
        </span>
      </SetRow>
    </SetCard>

    <SetCard title="参考图上传"
      help={<>仅作用于绘画参考图和编辑原图。单张 MB 按图片文件计算；Base64 请求体通常会再大约三分之一。多图合计仍受服务商限制。<br /><br />对话识图、视频和 ComfyUI 上传使用各自的设置。</>}>
      <SetRow label="压缩绘画参考图" desc="只压缩上传副本，原图保留；透明图与编辑蒙版同步处理。默认关闭">
        <Switch label="压缩绘画参考图" on={upload.enabled} onChange={enabled => update('imageRequest', { ...config, upload: { ...upload, enabled } })} />
      </SetRow>
      <div className={`set-subrows ${upload.enabled ? '' : 'set-card-muted'}`} aria-disabled={!upload.enabled}>
        {UPLOAD_LIMITS.map(([key, label, unit, max, step, desc]) => <SetRow key={key} label={label} desc={`${desc}；0 表示不限制`}>
          <span className="set-unit-input">
            <NumberInput className="input sm" aria-label={`${label}（${unit}）`} min={0} max={max} step={step} disabled={!upload.enabled}
              value={upload[key]} onChange={e => update('imageRequest', { ...config, upload: { ...upload, [key]: e.currentTarget.valueAsNumber } })} />
            <span className="set-unit">{unit}</span>
          </span>
        </SetRow>)}
      </div>
    </SetCard>
  </div>;
}
