"""只读取 ComfyUI 原始 PNG，记录透明像素证据，不改变用户输出。"""
import hashlib
import json
from pathlib import Path
from PIL import Image

source = Path(r'G:\ciomfyui AI\ComfyUI-aki-v3\ComfyUI\output\Qwen21_统一工作台\图像_00013_.png')
im = Image.open(source)
alpha = im.getchannel('A')
hist = alpha.histogram()
prompt = json.loads(im.info['prompt'])
report = {
    'source': str(source), 'sha256': hashlib.sha256(source.read_bytes()).hexdigest(),
    'mode': im.mode, 'size': im.size, 'pixels': im.width * im.height,
    'alphaRange': alpha.getextrema(), 'fullyTransparentPixels': hist[0],
    'fullyOpaquePixels': hist[255], 'semitransparentPixels': sum(hist[1:255]),
    'transparentRequested': [n['inputs']['transparent'] for n in prompt.values() if n['class_type'] == 'Qwen21UnifiedEncode'],
    'changedSource': False,
}
target = Path('docs/qa/asset-comfy-20260929/alpha.json')
target.parent.mkdir(parents=True, exist_ok=True)
target.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding='utf-8')
print(json.dumps(report, ensure_ascii=True))
