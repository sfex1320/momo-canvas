"""Offline Realistic Lineart inference. Inputs are JSON data, never executable plugin code."""
import base64
import hashlib
import io
from pathlib import Path

WEIGHTS = (
    ("sk_model.pth", "c686ced2a666b4850b4bb6ccf0748031c3eda9f822de73a34b8979970d90f0c6"),
    ("sk_model2.pth", "30a534781061f34e83bb9406b4335da4ff2616c95d22a585c1245aa8363e74e0"),
)


def network(nn):
    def conv(src, dst, kernel, pad, stride=1):
        return [nn.Conv2d(src, dst, kernel, stride=stride, padding=pad),
                nn.InstanceNorm2d(dst), nn.ReLU(inplace=True)]

    class Residual(nn.Module):
        def __init__(self):
            super().__init__()
            self.conv_block = nn.Sequential(nn.ReflectionPad2d(1), *conv(256, 256, 3, 0),
                                            nn.ReflectionPad2d(1), nn.Conv2d(256, 256, 3),
                                            nn.InstanceNorm2d(256))

        def forward(self, x):
            return x + self.conv_block(x)

    class Detector(nn.Module):
        def __init__(self):
            super().__init__()
            self.model0 = nn.Sequential(nn.ReflectionPad2d(3), *conv(3, 64, 7, 0))
            self.model1 = nn.Sequential(*conv(64, 128, 3, 1, 2), *conv(128, 256, 3, 1, 2))
            self.model2 = nn.Sequential(*(Residual() for _ in range(3)))
            layers = []
            for src, dst in [(256, 128), (128, 64)]:
                layers.extend([nn.ConvTranspose2d(src, dst, 3, 2, 1, output_padding=1),
                               nn.InstanceNorm2d(dst), nn.ReLU(inplace=True)])
            self.model3 = nn.Sequential(*layers)
            self.model4 = nn.Sequential(nn.ReflectionPad2d(3), nn.Conv2d(64, 1, 7), nn.Sigmoid())

        def forward(self, x):
            return self.model4(self.model3(self.model2(self.model1(self.model0(x)))))

    return Detector()


def line_map(rgb, models, short_edge, longest, dims, cv2, np, torch, Image):
    w, h = rgb.size
    scale = min(short_edge / min(w, h), longest / max(w, h))
    iw, ih = max(1, round(w * scale)), max(1, round(h * scale))
    pixels = cv2.resize(np.asarray(rgb), (iw, ih), interpolation=cv2.INTER_AREA if scale <= 1 else cv2.INTER_CUBIC)
    padded = cv2.copyMakeBorder(pixels, 0, (-ih) % 64, 0, (-iw) % 64, cv2.BORDER_REPLICATE)
    with torch.inference_mode():
        batch = torch.from_numpy(padded).permute(2, 0, 1).unsqueeze(0).float() / 255
        maps = [(model(batch)[0, 0, :ih, :iw].numpy() * 255).clip(0, 255).astype(np.uint8) for model in models]
    return [255 - np.asarray(Image.fromarray(m).resize(dims, Image.Resampling.LANCZOS), dtype=np.float32) for m in maps]


def along_stroke(ink, scale, cv2, np):
    # A structure tensor gives the local tangent. Average along it to bridge small breaks
    # without blurring across two nearby contours (for example, an eyelid and an eyebrow).
    smooth = cv2.GaussianBlur(ink, (0, 0), .75)
    dx = cv2.Sobel(smooth, cv2.CV_32F, 1, 0)
    dy = cv2.Sobel(smooth, cv2.CV_32F, 0, 1)
    a = cv2.GaussianBlur(dx * dx - dy * dy, (0, 0), 2 * scale)
    b = cv2.GaussianBlur(2 * dx * dy, (0, 0), 2 * scale)
    normal = .5 * np.arctan2(b, a)
    tx, ty = -np.sin(normal), np.cos(normal)
    y, x = np.indices(ink.shape, dtype=np.float32)
    result = ink * .30
    for offset, weight in [(1.0, .23), (2.6, .12)]:
        for sign in (-1, 1):
            result += weight * cv2.remap(ink, x + offset * sign * scale * tx, y + offset * sign * scale * ty,
                                         cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
    return result


def keep_strokes(ink, scale, cv2, np, backbone_only=False):
    # Assess entire connected strokes. Small, dark round marks can be eyes or punctuation.
    count, labels, stats, _ = cv2.connectedComponentsWithStats(np.uint8(ink >= (45 if backbone_only else 41)), connectivity=8)
    span = np.max(stats[1:, 2:4], axis=1)
    area = stats[1:, cv2.CC_STAT_AREA]
    if backbone_only:
        # Long high-resolution lines can be real strands/petal boundaries missed at half size.
        keep = (span > 27 * scale) & (area > 47 * scale**2)
        return np.where(np.r_[False, keep][labels], np.clip((ink - 29) * 1.57, 0, 210) * .87, 0)
    peak = np.zeros(count, dtype=np.float32)
    np.maximum.at(peak, labels.ravel(), ink.ravel())
    peak = peak[1:]
    keep = ((span >= 14 * scale) & (area >= 13 * scale**2) & (peak >= 59))
    keep |= ((span >= 5 * scale) & (area >= 18 * scale**2) & (peak >= 90))
    keep |= (area >= 12 * scale**2) & (peak >= 141)
    mask = np.r_[False, keep][labels].astype(np.uint8)
    # Include each accepted stroke's antialiased fringe.
    return ink * cv2.dilate(mask, np.ones((3, 3), np.uint8))


def clean_line(fine, coarse, smaller, scale, cv2, np):
    gate = np.clip((cv2.GaussianBlur(coarse, (0, 0), max(.6, 12 * scale)) - 2) / 12, 0, 1)
    gate = gate * gate * (3 - 2 * gate)
    fine = along_stroke(np.clip((fine * gate - 15) * 255 / 195, 0, 255), scale, cv2, np)
    smaller = along_stroke(np.clip((smaller * gate - 15) * 255 / 195, 0, 255), scale, cv2, np)
    radius = max(1, round(3 * scale))
    kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * radius + 1, 2 * radius + 1))
    support = cv2.GaussianBlur(cv2.dilate(smaller, kernel), (0, 0), 1.2)
    agreement = np.clip((support - 15) / 66, 0, 1)
    ink = fine * (.33 + .67 * agreement)
    near = cv2.dilate(fine, np.ones((3, 3), np.uint8))
    ink = np.maximum(ink, np.minimum(.64 * smaller, .85 * near))
    cleaned = np.clip((keep_strokes(ink, scale, cv2, np) - 30) * 238 / 125, 0, 238)
    backbone = keep_strokes(fine, scale, cv2, np, backbone_only=True)
    return np.uint8(255 - np.maximum(cleaned, backbone))


def run(request):
    try:
        import cv2
        import numpy as np
        import torch
        from PIL import Image
    except (ImportError, OSError) as exc:
        raise RuntimeError("ComfyUI 配套 Python 缺少可用的 PyTorch、Pillow、NumPy 或 OpenCV：" + str(exc)) from exc
    torch.set_num_threads(4)
    cv2.setNumThreads(2)
    folder = Path(request["weights"])
    models = []
    for name, expected in WEIGHTS:
        path = folder / name
        if not path.is_file():
            raise ValueError("未安装线稿权重 " + name)
        if path.stat().st_size > 32 * 1024 * 1024 or hashlib.sha256(path.read_bytes()).hexdigest() != expected:
            raise ValueError("线稿权重与已验证版本不符：" + name)
        model = network(torch.nn)
        model.load_state_dict(torch.load(path, map_location="cpu", weights_only=True))
        models.append(model.eval())
    if request["image"] is None:
        return {"available": True}

    raw = base64.b64decode(request["image"], validate=True)
    with Image.open(io.BytesIO(raw)) as opened:
        w, h = opened.size
        if opened.format != "PNG" or min(w, h) < 1 or max(w, h) > 8192 or w*h > 24_000_000:
            raise ValueError("线稿输入须为 2400 万像素、单边 8192 像素以内的 PNG")
        if "A" in opened.getbands() or "transparency" in opened.info:
            rgba = opened.convert("RGBA")
            rgb = Image.new("RGB", opened.size, "white")
            rgb.paste(rgba, mask=rgba.getchannel("A"))
        else:
            rgb = opened.convert("RGB")
    ratio = min(1, 1536 / max(w, h))
    dims = (max(1, round(w * ratio)), max(1, round(h * ratio)))
    fine, coarse = line_map(rgb, models, 768, 1536, dims, cv2, np, torch, Image)
    # Observe the same scene at a lower resolution with the already loaded fine detector.
    smaller, = line_map(rgb, models[:1], 416, 832, dims, cv2, np, torch, Image)
    line = clean_line(fine, coarse, smaller, max(.35, max(dims) / 1536), cv2, np)
    out = io.BytesIO()
    Image.fromarray(line).save(out, format="PNG")
    return {"png": base64.b64encode(out.getvalue()).decode("ascii"), "width": dims[0], "height": dims[1]}

