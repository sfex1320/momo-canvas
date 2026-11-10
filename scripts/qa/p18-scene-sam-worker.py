"""P18-W13 离线观测：原样执行两条生产管线，不修改产品 Python/Rust。"""
import argparse
import base64
import hashlib
import io
import json
import os
import sys
from pathlib import Path

import cv2
import numpy as np
from PIL import Image

parser = argparse.ArgumentParser()
parser.add_argument('--root', required=True)
parser.add_argument('--out', required=True)
parser.add_argument('--image', required=True)
parser.add_argument('--plan', required=True)
parser.add_argument('--pipeline', choices=['scene', 'poster', 'both'], default='both')
args = parser.parse_args()
root, out = Path(args.root).resolve(), Path(args.out).resolve()
if not out.is_relative_to(root):
    raise ValueError('输出必须在当前工作区')
out.mkdir(parents=True, exist_ok=True)
checkpoint = Path(os.environ['MOMO_POSTER_MODELS']) / 'sam2.1_hiera_small.pt'
if not checkpoint.is_file():
    raise ValueError('MOMO_POSTER_MODELS 缺少 sam2.1_hiera_small.pt，不下载或改用其他模型')
image = Image.open(args.image).convert('RGBA')
plan = json.loads(Path(args.plan).read_text(encoding='utf-8'))
report = {'model': str(checkpoint), 'checkpointSha256': hashlib.sha256(checkpoint.read_bytes()).hexdigest(), 'pipelines': {}}
current = None
sources = {}


def save(stage, mask, detail=None):
    record = report['pipelines'][current]
    name = f'{len(record["stages"]):02d}-{stage}.png'
    target = out / current / name
    target.parent.mkdir(parents=True, exist_ok=True)
    mask = np.asarray(mask)
    if mask.dtype == bool:
        mask = mask.astype('uint8') * 255
    Image.fromarray(mask.astype('uint8')).save(target)
    record['stages'].append({'stage': stage, 'file': str(target.relative_to(out)), 'width': int(mask.shape[1]), 'height': int(mask.shape[0]), 'foregroundPixels': int((mask > 127).sum()), **(detail or {})})


# predict 的三个候选全部保留，包含每次实际提示与置信分；不更改选择规则。
from sam2.sam2_image_predictor import SAM2ImagePredictor
original_predict = SAM2ImagePredictor.predict


def predict(self, *a, **kw):
    masks, scores, logits = original_predict(self, *a, **kw)
    record = report['pipelines'][current]
    call = len(record['predictCalls']) + 1
    record['predictCalls'].append({'call': call, 'scores': np.asarray(scores).tolist(), 'points': np.asarray(kw.get('point_coords', [])).tolist(), 'labels': np.asarray(kw.get('point_labels', [])).tolist(), 'box': np.asarray(kw.get('box', [])).tolist()})
    for n, mask in enumerate(masks):
        save(f'predict-{call}-candidate-{n}', mask, {'samScore': float(scores[n])})
    return masks, scores, logits


SAM2ImagePredictor.predict = predict


def trace(frame, event, value):
    filename = frame.f_code.co_filename
    if filename not in sources:
        return None
    name, local = frame.f_code.co_name, frame.f_locals
    line = sources[filename][frame.f_lineno - 1].strip() if event == 'line' else ''
    if current == 'scene':
        if name == 'sam_mask' and event == 'line' and line.startswith('components,labels_map'):
            save('sam-selected-before-components', local['chosen'], {'rankings': [float(x) for x in local['rankings']]})
        if name == 'sam_mask' and event == 'return' and value is not None:
            save('sam-after-components', value)
        if name == 'refine' and event == 'return' and value is not None:
            save('before-clean-scene-mask', value[0])
        if name == 'clean_scene_mask' and event == 'return' and value is not None:
            save('after-clean-scene-mask', value)
    elif current == 'poster' and name == 'segment_poster' and event == 'line':
        if line.startswith('for x,y in positive:'):
            save('sam-selected', local['selected'], {'selectedCandidate': int(local['best'])})
        elif line.startswith('selected&=rect'):
            save('after-positive-reprompts-before-box', local['selected'])
        elif line.startswith('factor=min'):
            save('after-box', local['selected'])
        elif line.startswith('try:cv2.grabCut'):
            save('grabcut-seeds', local['mask'] * 80)
            save('grabcut-before', (local['mask'] == 1) | (local['mask'] == 3))
        elif line.startswith('alpha=cv2.resize'):
            save('grabcut-after', (local['mask'] == 1) | (local['mask'] == 3))
        elif line.startswith('count,components,stats'):
            save('after-alpha-box', local['alpha'])
        elif line.startswith('owned|='):
            save('after-components', local['alpha'])
    return trace


def execute_source(text, filename):
    sources[filename] = text.splitlines()
    namespace = {'__name__': 'p18_offline', '__file__': filename}
    exec(compile(text, filename, 'exec'), namespace)
    return namespace


def png(mask):
    stream = io.BytesIO()
    Image.fromarray(mask).save(stream, format='PNG')
    return 'data:image/png;base64,' + base64.b64encode(stream.getvalue()).decode()


try:
    for pipeline in (['scene', 'poster'] if args.pipeline == 'both' else [args.pipeline]):
        current = pipeline
        record = {'stages': [], 'predictCalls': []}
        report['pipelines'][pipeline] = record
        if pipeline == 'scene':
            scene = execute_source((root / 'tools/poster/scene_worker.py').read_text(encoding='utf-8'), 'p18_scene_worker.py')
            # 与实际关键词入口一致：scene_worker 先限制到 1800，再调用 refine_result。
            small = image.convert('RGB')
            small.thumbnail((1800, 1800))
            sys.settrace(trace)
            mask, result = scene['refine_result'](small, plan['regions'][0])
            sys.settrace(None)
            record['result'] = {**result, 'id': plan['regions'][0]['id'], 'src': png(mask)}
            record['notApplicable'] = ['框求交（SAM 使用外扩框）', 'GrabCut（SAM 成功时不执行）', '漏正点补算（只在候选全部不合格时去框重算）']
        else:
            # Rust production_tools.rs 的确切拼接顺序；__name__ 隔离 stdin 主入口。
            combined = (root / 'src-tauri/src/poster_masks.py').read_text(encoding='utf-8') + '\n' + (root / 'src-tauri/src/production_tools.py').read_text(encoding='utf-8')
            poster = execute_source(combined, 'p18_production_tools.py')
            # 只固定权重来源，不扫描用户目录或下载模型；模型与产品为同一个 small。
            def fixed_sam():
                import torch
                from sam2.build_sam import build_sam2
                torch.set_num_threads(6)
                return SAM2ImagePredictor(build_sam2('configs/sam2.1/sam2.1_hiera_s.yaml', str(checkpoint), device='cpu', apply_postprocessing=False)), checkpoint.name
            poster['poster_sam'] = fixed_sam
            r = plan['regions'][0]
            points = np.asarray(r['polygon'])
            lo, hi = points.min(axis=0), points.max(axis=0)
            layer = {'id': r['id'], 'name': r['name'], 'role': 'subject', 'box': [*lo.tolist(), *(hi-lo).tolist()], 'positivePoints': r.get('positivePoints', []), 'negativePoints': r.get('negativePoints', [])}
            payload = {'op': 'poster_segment', 'engine': 'sam2', 'image': png(np.asarray(image)), 'plan': [layer, {'id': 'background', 'name': '背景', 'role': 'background', 'box': [0, 0, 1, 1]}], 'texts': []}
            sys.settrace(trace)
            value = poster['run'](payload)
            sys.settrace(None)
            rgba = Image.open(io.BytesIO(base64.b64decode(value['layers'][0]['src'].split(',')[1])))
            mask = np.asarray(rgba)[:, :, 3]
            record['result'] = {'id': r['id'], 'src': png(mask), 'model': value['model']}
        save('final-before-ts', mask)
    report['exitCode'] = 0
except Exception as error:
    sys.settrace(None)
    report['error'] = str(error)
    report['exitCode'] = 1
    raise
finally:
    (out / 'python-report.json').write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding='utf-8')
