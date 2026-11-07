"""海报专用本地 worker；请求和结果只走任务目录，不接受代码或模型下载指令。"""
import contextlib
import json
import os
from pathlib import Path
import sys

os.environ['PADDLE_PDX_DISABLE_MODEL_SOURCE_CHECK'] = 'True'
MODELS = Path(os.environ.get('MOMO_POSTER_MODELS', str(Path(__file__).parent / 'models')))
THREADS = max(1, min(12, int(os.environ.get('MOMO_POSTER_THREADS', max(1, (os.cpu_count() or 2)//2)))))
OCR_SMALL_TEXT_PX = 28
_OCR_ENGINE = None
_LAMA_MODELS = {}
_LAMA_CUDA_ERROR = None


def fonts():
    from fontTools.ttLib import TTFont, TTCollection
    roots = [Path(os.environ['WINDIR']) / 'Fonts', Path(os.environ['LOCALAPPDATA']) / 'Microsoft/Windows/Fonts']
    found = {}
    for root in roots:
        for path in root.glob('*'):
            if path.suffix.lower() not in ('.ttf', '.otf', '.ttc'): continue
            try:
                collection = TTCollection(path, lazy=True) if path.suffix.lower() == '.ttc' else None
                items = collection.fonts if collection else [TTFont(path, lazy=True)]
                for font in items:
                    names = font['name']
                    ps = names.getDebugName(6)
                    family = names.getDebugName(16) or names.getDebugName(1)
                    if ps and family: found[ps] = {'postScriptName': ps, 'family': family, 'filePath': str(path.resolve()), 'label': names.getDebugName(4) or family, 'weight': int(font['OS/2'].usWeightClass) if 'OS/2' in font else 400, 'style': 'italic' if 'head' in font and font['head'].macStyle & 2 else 'normal'}
                    font.close()
                if collection: collection.close()
            except Exception: pass
    return {'fonts': sorted(found.values(), key=lambda f: f['label'])}

def ocr_engine():
    global _OCR_ENGINE
    if _OCR_ENGINE is not None: return _OCR_ENGINE
    from paddleocr import PaddleOCR
    det = MODELS / 'PP-OCRv5_server_det'
    rec = MODELS / 'PP-OCRv5_server_rec'
    if not (det / 'inference.json').exists() or not (rec / 'inference.json').exists():
        raise RuntimeError('OCR 模型未安装；请运行项目 tools/poster/setup.ps1，可继续人工录入')
    _OCR_ENGINE = PaddleOCR(text_detection_model_dir=str(det), text_recognition_model_dir=str(rec),
        use_doc_orientation_classify=False, use_doc_unwarping=False, use_textline_orientation=False,
        # Windows Paddle 3.2 对混合长宽比识别批次会抛 Unknown exception / 原生崩溃。
        # 相同问题海报实测单条批次通过；保留 MKLDNN，避免关闭后出现访问冲突。
        device='cpu', enable_mkldnn=True, cpu_threads=THREADS, text_recognition_batch_size=1, text_rec_score_thresh=0.4)
    return _OCR_ENGINE


def recognize(root, options=None):
    from PIL import Image
    import numpy as np
    engine = ocr_engine()
    rgba = Image.open(root / 'source.png').convert('RGBA')
    original_size = rgba.size
    if rgba.width*rgba.height > 24_000_000: raise ValueError('原图超过2400万像素，请先缩小')
    options = options or {}
    limit = options.get('maxLongEdge')
    if limit and max(rgba.size) > limit:
        scale = limit/max(rgba.size)
        rgba = rgba.resize((max(1, round(rgba.width*scale)), max(1, round(rgba.height*scale))), Image.Resampling.LANCZOS)
    sx, sy = rgba.width/original_size[0], rgba.height/original_size[1]
    # 透明像素的隐藏 RGB 不属于海报内容；明暗衬底策略保持不变。
    transparent = rgba.getchannel('A').getextrema()[0] < 255
    backgrounds = [Image.alpha_composite(Image.new('RGBA', rgba.size, 'white'), rgba).convert('RGB')]
    if transparent: backgrounds.append(Image.alpha_composite(Image.new('RGBA', rgba.size, 'black'), rgba).convert('RGB'))
    texts, observed_heights = [], []
    inference_count = 0

    def scan(x, y, tile):
        nonlocal inference_count
        inference_count += 1
        for result in engine.predict(np.asarray(tile)[:, :, ::-1].copy()):
            data = result.json['res']
            for text, score, polygon in zip(data['rec_texts'], data['rec_scores'], data['rec_polys']):
                # 内部分块边界截断的半行不能当成另一条文字；全图/重叠块负责完整候选。
                xs, ys = [p[0] for p in polygon], [p[1] for p in polygon]
                if (x > 0 and min(xs) < 3) or (y > 0 and min(ys) < 3) or (x+tile.width < rgba.width and max(xs) > tile.width-3) or (y+tile.height < rgba.height and max(ys) > tile.height-3): continue
                observed_heights.append(min(max(xs)-min(xs), max(ys)-min(ys)))
                texts.append({'text': text, 'confidence': float(score), 'polygon': [[(float(p[0])+x)/sx, (float(p[1])+y)/sy] for p in polygon]})

    # 海报精修/总稿未传选项时仍是原图加重叠切片。复检先全图一次，仅小字按需追加。
    def scan_tiles(background):
        for y in range(0, rgba.height, 1120):
            for x in range(0, rgba.width, 1120):
                scan(x, y, background.crop((x, y, min(x+1400, rgba.width), min(y+1400, rgba.height))))

    mode = options.get('tiles', 'always')
    tiled = max(rgba.size) > 1600 and mode == 'always'
    if mode != 'auto':
        # 保留旧默认的白底全图/切块、黑底全图/切块候选顺序。
        for background in backgrounds:
            scan(0, 0, background)
            if tiled: scan_tiles(background)
    else:
        for background in backgrounds: scan(0, 0, background)
        expected = options.get('minTextHeight')
        small_text = (expected is not None and expected*min(sx, sy) < OCR_SMALL_TEXT_PX) or any(0 < h < OCR_SMALL_TEXT_PX for h in observed_heights)
        tiled = max(rgba.size) > 1600 and small_text
        if tiled:
            for background in backgrounds: scan_tiles(background)
    return {'texts': texts, 'device': 'cpu', 'ocr': {'originalSize': list(original_size), 'inputSize': list(rgba.size), 'inferenceCount': inference_count, 'tiled': tiled}}


def lama_model(torch, device):
    if device not in _LAMA_MODELS:
        model_path = MODELS / 'big-lama.pt'
        if not model_path.exists(): raise RuntimeError('LaMa 模型未安装，请运行 setup.ps1 -WithLama')
        # 关闭逐尺寸 profiling 预热，避免常驻 LaMa 遇到新尺寸时反复编译。
        torch._C._jit_set_profiling_executor(False)
        torch._C._jit_set_profiling_mode(False)
        torch.set_num_threads(THREADS)
        _LAMA_MODELS[device] = torch.jit.load(str(model_path), map_location=device).eval()
    return _LAMA_MODELS[device]


def repair(root, method='telea'):
    import cv2
    import numpy as np
    from PIL import Image
    image = Image.open(root / 'source.png')
    if image.width*image.height > 24_000_000: raise ValueError('原图超过2400万像素，请先缩小')
    source = np.array(image.convert('RGBA'))
    mask = np.array(Image.open(root / 'mask.png').convert('L'))
    if mask.shape != source.shape[:2]: raise ValueError('遮罩尺寸与图像不一致')
    if not np.any(mask): raise ValueError('请先绘制待修补区域')
    if np.count_nonzero(mask) > mask.size * .9: raise ValueError('拒绝整图修补，请缩小遮罩')
    # 仅适合纯色、小范围纹理；复杂背景必须人工确认，不冒充 LaMa 补全。
    if method == 'erase':
        source[:, :, 3] = np.round(source[:, :, 3].astype('float32') * (1-mask.astype('float32')/255)).astype('uint8')
        Image.fromarray(source).save(root / 'result.png')
        return {'image': True, 'method': 'erase', 'needsReview': True, 'device': 'cpu'}
    device, fallback_reason = 'cpu', None
    if method == 'lama':
        global _LAMA_CUDA_ERROR
        import torch
        # 裁到遮罩周围保留 128px 上下文，避免 2K 全图 CPU FFT 的内存峰值。
        yy, xx = np.where(mask > 0)
        x0, y0 = max(0, int(xx.min())-128), max(0, int(yy.min())-128)
        x1, y1 = min(source.shape[1], int(xx.max())+129), min(source.shape[0], int(yy.max())+129)
        rgb = source[y0:y1, x0:x1, :3].copy()
        crop_mask = (mask[y0:y1, x0:x1] > 0).astype('float32')
        h, w = rgb.shape[:2]
        # 大标题只缩放模型上下文，补丁仍按原尺寸与原遮罩贴回；不放大全图或改变遮罩外像素。
        original_shape = (w, h)
        if w*h > 2_000_000:
            scale = (2_000_000/(w*h))**.5
            rgb = cv2.resize(rgb, (max(8, int(w*scale)), max(8, int(h*scale))), interpolation=cv2.INTER_AREA)
            crop_mask = cv2.resize(crop_mask, (rgb.shape[1], rgb.shape[0]), interpolation=cv2.INTER_NEAREST)
            h, w = rgb.shape[:2]
        padded = np.pad(rgb, ((0, (-h)%8), (0, (-w)%8), (0, 0)), mode='symmetric')
        padded_mask = np.pad(crop_mask, ((0, (-h)%8), (0, (-w)%8)), mode='symmetric')
        def infer(target):
            model = lama_model(torch, target)
            with torch.inference_mode():
                return model(torch.from_numpy(padded.transpose(2,0,1).copy()).float().unsqueeze(0).to(target)/255,
                    torch.from_numpy(padded_mask.copy()).unsqueeze(0).unsqueeze(0).to(target))[0].detach().cpu()
        cuda_available = False
        if not _LAMA_CUDA_ERROR:
            try: cuda_available = torch.cuda.is_available()
            except Exception as error: _LAMA_CUDA_ERROR = 'CUDA 检测失败，已回退 CPU：'+str(error)[:500]
        try:
            device = 'cuda' if cuda_available else 'cpu'
            patch_tensor = infer(device)
            fallback_reason = _LAMA_CUDA_ERROR
        except Exception as error:
            if device != 'cuda': raise
            # GPU 错误只回退本地 CPU；相同已失败的 CUDA 上下文不反复使用。
            _LAMA_CUDA_ERROR = fallback_reason = 'CUDA 失败，已回退 CPU：'+str(error)[:500]
            _LAMA_MODELS.pop('cuda', None)
            with contextlib.suppress(Exception): torch.cuda.empty_cache()
            device = 'cpu'
            patch_tensor = infer(device)
        filled = source[:, :, :3].copy()
        patch = np.clip(patch_tensor.permute(1,2,0).numpy()[:h,:w]*255, 0, 255).astype('uint8')
        if (w, h) != original_shape: patch = cv2.resize(patch, original_shape, interpolation=cv2.INTER_CUBIC)
        filled[y0:y1, x0:x1] = patch
    else:
        filled = cv2.inpaint(source[:, :, :3], (mask > 0).astype('uint8') * 255, 3, cv2.INPAINT_TELEA)
    alpha = mask[:, :, None].astype('float32') / 255
    source[:, :, :3] = np.round(source[:, :, :3] * (1-alpha) + filled * alpha).astype('uint8')
    # 透明画布上的旧字也占 Alpha；只补 RGB 会把旧字轮廓变成彩色鬼影。
    # Alpha 仅在同一授权遮罩内插值，半透明素材及遮罩外保持原值。
    if np.any(source[:, :, 3] < 255):
        filled_alpha = cv2.inpaint(source[:, :, 3], (mask > 0).astype('uint8') * 255, 3, cv2.INPAINT_TELEA)
        weight = mask.astype('float32') / 255
        source[:, :, 3] = np.round(source[:, :, 3]*(1-weight)+filled_alpha*weight).astype('uint8')
    Image.fromarray(source).save(root / 'result.png')
    return {'image': True, 'method': method, 'needsReview': True, 'device': device, **({'fallbackReason': fallback_reason} if fallback_reason else {})}

def execute(root):
    request = json.loads((root / 'request.json').read_text(encoding='utf-8'))
    with contextlib.redirect_stdout(sys.stderr):
        op = request['operation']
        if op == 'scene_refine':
            from scene_worker import run
            result = run(root)
        else:
            result = fonts() if op == 'fonts' else recognize(root, request.get('ocr')) if op == 'ocr' else repair(root, 'lama' if op == 'inpaint_lama' else 'erase' if op == 'erase_alpha' else 'telea') if op in ('inpaint','inpaint_lama','erase_alpha') else None
        if result is None: raise ValueError('不支持的海报操作')
    (root / 'result.json').write_text(json.dumps(result, ensure_ascii=False), encoding='utf-8')


def serve():
    print(json.dumps({'ready': True}), flush=True)
    # Windows 上后台读 stdin 会阻塞 Paddle/PaddleX 的句柄查询；只在主线程读。
    # 空闲由 Rust 回收，父端关闭 stdin 后自然收到 EOF 并退出。
    for line in sys.stdin:
        root = None
        try:
            root = Path(json.loads(line)).resolve()
            allowed = os.environ.get('MOMO_POSTER_TASKS')
            if allowed and root.parent != Path(allowed).resolve(): raise ValueError('任务目录超出本地海报范围')
            execute(root)
            reply = {'task': str(root), 'ok': True}
        except Exception as error:
            print(str(error), file=sys.stderr)
            reply = {'task': str(root) if root else None, 'ok': False, 'error': str(error)[:800]}
        print(json.dumps(reply, ensure_ascii=False), flush=True)


def main():
    if sys.argv[1:] == ['--serve']: serve()
    else: execute(Path(sys.argv[1]).resolve())


if __name__ == '__main__':
    try: main()
    except Exception as error:
        print(str(error), file=sys.stderr)
        sys.exit(1)
