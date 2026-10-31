import { useSettings } from '../../core/stores/settingsStore';
import { normalizeImageRequest } from '../../core/imageRequest';
import { NumberInput } from '../../ui/NumberInput';
import { Switch } from '../../ui/kit';

export function ImageRequestSettings() {
  const saved = useSettings(s => s.settings.imageRequest);
  const update = useSettings(s => s.update);
  const config = normalizeImageRequest(saved);
  const upload = config.upload;
  return <div className="model-request-settings" data-testid="image-request-settings">
    <div className="set-card model-runtime-card">
      <div className="set-card-h">请求等待</div>
      <div className="model-setting-line">
        <div className="model-setting-copy">
          <label className="model-setting-name" htmlFor="image-request-timeout">生图等待时限</label>
          <div className="set-hint">等待绘画服务开始响应，默认 600 秒。</div>
        </div>
        <div className="model-setting-number">
          <NumberInput id="image-request-timeout" aria-label="生图等待时限（秒）" className="input sm"
            min={30} max={3600} step={30} value={config.timeoutSeconds}
            onChange={e => update('imageRequest', { ...config, timeoutSeconds: e.currentTarget.valueAsNumber })} />
          <span>秒</span>
        </div>
      </div>
      <div className="set-hint model-setting-footnote">服务商自己的等待上限仍可能更短。</div>
    </div>

    <div className="set-card model-runtime-card">
      <div className="set-card-h">图片上传</div>
      <div className="model-setting-toggle">
        <Switch label="压缩绘画参考图" on={upload.enabled} onChange={enabled => update('imageRequest', { ...config, upload: { ...upload, enabled } })} />
        <div className="model-setting-copy">
          <div className="model-setting-name">压缩绘画参考图</div>
          <div className="set-hint">仅压缩上传副本，原图保留。默认关闭。</div>
        </div>
      </div>
      <div className="model-upload-fields">
        {([
          ['maxMB', '单张大小', 'MB', 1024, 0.5],
          ['maxEdge', '最长边', '像素', 32768, 256],
          ['maxMP', '总像素', '百万像素', 256, 1],
        ] as const).map(([key, label, unit, max, step]) => <label key={key} className="model-upload-field">
          <span>{label}<small>（{unit}）</small></span>
          <NumberInput className="input sm" min={0} max={max} step={step} disabled={!upload.enabled}
            value={upload[key]} onChange={e => update('imageRequest', { ...config, upload: { ...upload, [key]: e.currentTarget.valueAsNumber } })} />
        </label>)}
      </div>
      <div className="set-hint model-setting-footnote">0 表示不限制；启用后同时满足三个上限。透明图与编辑蒙版会同步处理。</div>
      <details className="model-setting-details">
        <summary>适用范围与体积计算</summary>
        <div className="set-hint">仅作用于绘画参考图和编辑原图。单张 MB 按图片文件计算；Base64 请求体通常会增加约三分之一。多图合计仍受服务商限制。对话识图、视频和 ComfyUI 上传使用各自设置。</div>
      </details>
    </div>
  </div>;
}
