import { IcCopy, IcDownload } from '../../ui/icons';
import { fetchBytes } from '../../core/services/assetFiles';
import { isTauri, sanitizeFilename, errMsg } from '../../core/utils';
import { toast } from '../../core/stores/uiStore';

/** 只读取当前图片的原始 SVG 字节，不经过位图保存或缩略图。 */
export default function SvgDrawTools({ src, name }: { src: string; name?: string }) {
  async function source() {
    const { bytes } = await fetchBytes(src);
    const code = new TextDecoder().decode(bytes);
    if (!/<svg\b/i.test(code)) throw Error('当前图片不是 SVG，请重新选择矢量图');
    return { bytes, code };
  }
  async function copy() {
    try { const { code } = await source(); await navigator.clipboard.writeText(code); toast('已复制 SVG 代码', 'ok'); }
    catch (error) { toast(errMsg(error), 'err'); }
  }
  async function save() {
    try {
      const { bytes } = await source(), filename = `${sanitizeFilename(name || '矢量图').replace(/\.svg$/i, '').slice(0, 80)}.svg`;
      if (isTauri) {
        const { save } = await import('@tauri-apps/plugin-dialog');
        const path = await save({ defaultPath: filename, filters: [{ name: 'SVG 矢量图', extensions: ['svg'] }] });
        if (!path) return;
        const { writeFile } = await import('@tauri-apps/plugin-fs'); await writeFile(path, bytes); toast('已保存 SVG', 'ok');
      } else {
        const url = URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: 'image/svg+xml' }));
        const anchor = document.createElement('a'); anchor.href = url; anchor.download = filename; anchor.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      }
    } catch (error) { toast(errMsg(error), 'err'); }
  }
  return <><button className="nt-btn" title="保存 SVG" onClick={() => void save()}><IcDownload size={14} />保存 SVG</button><button className="nt-btn" title="复制代码" onClick={() => void copy()}><IcCopy size={14} />复制代码</button></>;
}
