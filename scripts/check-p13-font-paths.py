"""沙箱外字体真机检查；只枚举字体，报告写入指定 G 盘缓存。"""
import argparse
import hashlib
import json
from pathlib import Path
import re
import runpy
import shutil

parser = argparse.ArgumentParser()
parser.add_argument('--out', required=True)
args = parser.parse_args()
root = Path(__file__).resolve().parent.parent
out = Path(args.out).resolve()
out.relative_to(root / 'work' / 'build-cache')
worker = runpy.run_path(str(root / 'tools' / 'poster' / 'worker.py'), run_name='p13_font_check')
fonts = worker['fonts']()['fonts']
missing = [font['postScriptName'] for font in fonts if not font.get('filePath') or not Path(font['filePath']).is_absolute() or not Path(font['filePath']).is_file()]
result = {'count': len(fonts), 'withPath': sum(bool(font.get('filePath')) for font in fonts), 'missing': missing, 'fonts': fonts}
out.parent.mkdir(parents=True, exist_ok=True)
assert fonts and not missing, '字体表为空，或存在缺失/不可读的文件路径'
# 沿用产品开源名称规则，不为检查另设字体白名单。
source = (root / 'src/core/partsFontMatch.ts').read_text(encoding='utf-8')
pattern = re.search(r'const open=/([^\n]+)/i;', source)
assert pattern, '无法读取产品开源字体名称规则'
open_name = re.compile(pattern.group(1), re.IGNORECASE)
open_fonts = [font for font in fonts if open_name.search(' '.join(str(font.get(key, '')) for key in ['family', 'postScriptName', 'label']))]
assert open_fonts, '本机未发现产品识别的开源字体，无法执行真实复制检查'
font = open_fonts[0]
original = Path(font['filePath'])
folder = out.parent / 'font-path-check' / 'fonts'
folder.mkdir(parents=True, exist_ok=True)
copied = folder / original.name
shutil.copyfile(original, copied)
digest = lambda path: hashlib.sha256(path.read_bytes()).hexdigest()
assert digest(original) == digest(copied), '真实字体复制后字节不一致'
result['copy'] = {'postScriptName': font['postScriptName'], 'from': str(original), 'to': str(copied), 'bytes': copied.stat().st_size, 'sha256': digest(copied)}
out.write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding='utf-8')
print(json.dumps({key: result[key] for key in ['count', 'withPath', 'missing', 'copy']}, ensure_ascii=False))
