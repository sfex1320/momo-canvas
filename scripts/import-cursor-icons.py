"""从固定官方版本导入指针图标与许可证；运行时不访问网络。"""
import json
import re
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]

def read(url):
    request = urllib.request.Request(url, headers={"User-Agent": "MOMO-cursor-assets"})
    return urllib.request.urlopen(request, timeout=30).read().decode("utf-8")

REVISIONS = {"tabler": "0239805680a36bab4e1070529b6744924402d804", "phosphor": "2b75f3ad12b420c9504ef05df8d2564a28f8500e"}
records = {}
for library, repo, folder, suffix, license_file in [
    ("tabler", "tabler/tabler-icons", "icons/outline", "", "LICENSE"),
    ("phosphor", "phosphor-icons/core", "assets/duotone", "-duotone", "LICENSE"),
]:
    revision = REVISIONS[library]
    base = f"https://raw.githubusercontent.com/{repo}/{revision}"
    names = (["hand-finger", "hand-stop", "hand-grab", "zoom-in", "zoom-out"] if library == "tabler"
             else ["hand-pointing", "hand", "hand-grabbing", "magnifying-glass-plus", "magnifying-glass-minus"])
    for kind, name in zip(["pointer", "grab", "grabbing", "zoom-in", "zoom-out"], names):
        source = f"{base}/{folder}/{name}{suffix}.svg"
        svg = read(source)
        body = re.search(r"<svg\b[^>]*>(.*?)</svg>", svg, re.S)[1].strip()
        body = re.sub(r'<path stroke="none"[^>]*/>', '', body).strip()
        records[f"{library}:{kind}"] = dict(body=body, source=source, library=library,
            geometry=" ".join(re.findall(r'\bd="([^"]+)"', body)))
    license_path = ROOT / "public/licenses" / f"{library}-cursors.txt"
    license_path.parent.mkdir(parents=True, exist_ok=True)
    license_path.write_text(f"MOMO 鼠标图标来源：https://github.com/{repo}\n固定版本：{revision}\n\n" + read(f"{base}/{license_file}"), encoding="utf-8")

target = ROOT / "src/core/cursorCatalog.ts"
target.write_text('''// 官方图标原始路径；由 scripts/import-cursor-icons.py 导入。许可证在 public/licenses。
// 保留原始几何与双色透明度，禁止再叠加折面或膨胀高光。
export const CURSOR_CATALOG = ''' + json.dumps(records, ensure_ascii=False, indent=2) + ''' as const;
export function catalogCursor(style: string, kind: string) {
  const library = style === "paper" ? "tabler" : style === "volume" ? "phosphor" : undefined;
  const key = `${library}:${kind}`;
  if (!Object.prototype.hasOwnProperty.call(CURSOR_CATALOG, key)) return undefined;
  const icon = CURSOR_CATALOG[key as keyof typeof CURSOR_CATALOG];
  const zoom = kind.startsWith("zoom");
  return { ...icon, x: zoom ? 14 : kind === "pointer" ? (library === "tabler" ? 13 : 15) : 16,
    y: zoom ? 14 : kind === "pointer" ? (library === "tabler" ? 6 : 4) : 18 };
}
''', encoding="utf-8")
print(f"已导入 {len(records)} 个官方图标及两份许可证")
