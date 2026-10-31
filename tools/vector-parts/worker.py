"""结构化重绘专用 Grounding DINO + SAM 2 单图 CPU worker。无网络、无全局环境写入。"""
import argparse
import ctypes
import hashlib
import io
import json
import os
from pathlib import Path
import sys
import time

os.environ.update(HF_HUB_OFFLINE="1", TRANSFORMERS_OFFLINE="1", HF_DATASETS_OFFLINE="1",
                  CUDA_VISIBLE_DEVICES="", PYTHONDONTWRITEBYTECODE="1", TOKENIZERS_PARALLELISM="false")
THREADS = min(8, os.cpu_count() or 1)
for key in ("OMP_NUM_THREADS", "MKL_NUM_THREADS", "OPENBLAS_NUM_THREADS"):
    os.environ[key] = str(THREADS)


def write_json(path, value):
    temporary = path.with_suffix(".json.tmp")
    temporary.write_text(json.dumps(value, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    temporary.replace(path)


def progress(stage, completed=0, total=3):
    print(json.dumps({"stage": stage, "completed": completed, "total": total}, ensure_ascii=False), flush=True)


def peak_memory():
    if sys.platform != "win32":
        import resource
        return {"peakWorkingSetBytes": resource.getrusage(resource.RUSAGE_SELF).ru_maxrss * 1024,
                "peakCommitBytes": 0, "method": "ru_maxrss（非 Windows，不能校准 Job）"}

    class Counters(ctypes.Structure):
        _fields_ = [("cb", ctypes.c_ulong), ("PageFaultCount", ctypes.c_ulong)] + [
            (key, ctypes.c_size_t) for key in ("PeakWorkingSetSize", "WorkingSetSize", "QuotaPeakPagedPoolUsage",
            "QuotaPagedPoolUsage", "QuotaPeakNonPagedPoolUsage", "QuotaNonPagedPoolUsage", "PagefileUsage",
            "PeakPagefileUsage", "PrivateUsage")]
    value = Counters()
    value.cb = ctypes.sizeof(value)
    kernel = ctypes.WinDLL("kernel32", use_last_error=True)
    kernel.GetCurrentProcess.restype = ctypes.c_void_p
    psapi = ctypes.WinDLL("psapi", use_last_error=True)
    psapi.GetProcessMemoryInfo.argtypes = [ctypes.c_void_p, ctypes.POINTER(Counters), ctypes.c_ulong]
    if not psapi.GetProcessMemoryInfo(kernel.GetCurrentProcess(), ctypes.byref(value), value.cb):
        raise RuntimeError("无法读取部件识别进程内存峰值")
    return {"peakWorkingSetBytes": value.PeakWorkingSetSize, "peakCommitBytes": value.PeakPagefileUsage,
            "method": "GetProcessMemoryInfo.PeakPagefileUsage；Windows 进程提交峰值"}


def encode_mask(mask, directory, stem):
    """行优先、从背景段开始的 RLE；逐掩码比较实际存储字节，选择更小者。"""
    import numpy as np
    from PIL import Image
    flat = np.asarray(mask, dtype=np.uint8).reshape(-1)
    changes = np.flatnonzero(flat[1:] != flat[:-1]) + 1
    counts = np.diff(np.concatenate(([0], changes, [flat.size]))).tolist()
    if flat[0]:
        counts.insert(0, 0)
    rle = {"format": "rle", "counts": counts}
    buffer = io.BytesIO()
    Image.fromarray((mask.astype(np.uint8) * 255)).convert("1").save(buffer, format="PNG", optimize=True)
    png = buffer.getvalue()
    name = f"masks/{stem}.png"
    png_reference = {"format": "png", "file": name}
    if len(json.dumps(rle, separators=(",", ":")).encode()) <= len(png) + len(json.dumps(png_reference, separators=(",", ":")).encode()):
        return rle
    (directory / "masks").mkdir(exist_ok=True)
    (directory / name).write_bytes(png)
    return png_reference


def model_version(lock):
    return "+".join(f'{model["repo"]}@{model["revision"]}' for model in lock["models"])


def load(lock, models):
    import torch
    from transformers import GroundingDinoForObjectDetection, GroundingDinoProcessor, Sam2Model, Sam2Processor, Sam2Config
    torch.set_num_threads(THREADS)
    torch.set_num_interop_threads(1)
    if lock["detection"]["device"] != "cpu":
        raise ValueError("部件识别锁必须使用 CPU")
    dirs = [models / model["repo"].replace("/", "_") for model in lock["models"]]
    detector = GroundingDinoForObjectDetection.from_pretrained(dirs[0], local_files_only=True).to("cpu").eval()
    dino = GroundingDinoProcessor.from_pretrained(dirs[0], local_files_only=True)
    config = Sam2Config.from_pretrained(dirs[1], local_files_only=True)
    segmenter, info = Sam2Model.from_pretrained(dirs[1], config=config, local_files_only=True, output_loading_info=True)
    missing = set(info.get("missing_keys", [])) & set(dict(segmenter.named_parameters()))
    if missing or info.get("mismatched_keys") or info.get("error_msgs"):
        raise RuntimeError("SAM 2 单图权重不完整，请在设置中修复部件识别")
    segmenter = segmenter.to("cpu").eval()
    sam = Sam2Processor.from_pretrained(dirs[1], local_files_only=True)
    return detector, dino, segmenter, sam


def generate(image, lock, loaded, directory, self_test=False):
    import torch
    import numpy as np
    detector, dino, segmenter, sam = loaded
    detections = []
    embeddings = None
    for group, prompt in enumerate(lock["detection"]["promptGroups"], 1):
        progress(f"识别部件 · 第 {group} 组", group - 1)
        inputs = dino(images=image, text=prompt + " .", return_tensors="pt").to("cpu")
        with torch.inference_mode():
            output = detector(**inputs)
        found = dino.post_process_grounded_object_detection(output, input_ids=inputs["input_ids"],
            threshold=lock["detection"]["boxThreshold"], text_threshold=lock["detection"]["textThreshold"],
            target_sizes=[(image.height, image.width)])[0]
        boxes = found["boxes"].detach().cpu().tolist()
        labels = list(found["text_labels"])
        scores = found["scores"].detach().cpu().tolist()
        # 自检小图未必能命中提示；强制一个合成框确保 SAM 编码器与解码器实际执行。
        if self_test and not boxes:
            boxes, labels, scores = [[16., 16., image.width - 16., image.height - 16.]], ["自检形状"], [1.]
        for index, (label, score, box) in enumerate(zip(labels, scores, boxes), 1):
            if len(detections) >= 256 or (len(detections) + 1) * image.width * image.height > 256 * 1024 * 1024:
                raise ValueError("部件掩码超过 256 个或 256MB 内存预算，请缩小原图")
            box = [max(0., min(float(v), float(image.width if i % 2 == 0 else image.height))) for i, v in enumerate(box)]
            if box[2] <= box[0] or box[3] <= box[1]:
                raise ValueError("部件识别返回退化检测框")
            values = sam(images=image, input_boxes=[[box]], return_tensors="pt").to("cpu")
            with torch.inference_mode():
                if embeddings is None:
                    embeddings = segmenter.get_image_embeddings(values["pixel_values"])
                prediction = segmenter(input_boxes=values["input_boxes"], image_embeddings=embeddings, multimask_output=False)
            masks = sam.post_process_masks(prediction.pred_masks.cpu(), values["original_sizes"].cpu())[0]
            mask = masks.reshape(-1, image.height, image.width)[0].numpy().astype(bool)
            detections.append({"index": index, "group": group, "label": label, "score": float(score),
                "box_xyxy": box, "sam_iou": float(prediction.iou_scores.flatten()[0].item()),
                "mask_pixels": int(mask.sum()), "mask": encode_mask(mask, directory, f"{group}-{index:03d}")})
    progress("部件识别完成", 3)
    return detections


def main():
    parser = argparse.ArgumentParser(description="本地 CPU 部件识别")
    parser.add_argument("png", type=Path, nargs="?")
    parser.add_argument("output", type=Path)
    parser.add_argument("--self-test", action="store_true")
    parser.add_argument("--lock", type=Path, default=Path(__file__).with_name("runtime-lock.json"))
    parser.add_argument("--models", type=Path, default=Path(__file__).parent / "models")
    args = parser.parse_args()
    args.output.mkdir(parents=True, exist_ok=True)
    try:
        import PIL.Image
        from PIL import ImageDraw
        raw = args.lock.read_bytes()
        lock = json.loads(raw)
        if args.self_test:
            image = PIL.Image.new("RGB", (256, 256), "white")
            ImageDraw.Draw(image).ellipse((32, 32, 224, 224), fill="black")
        else:
            if args.png is None:
                raise ValueError("请提供 PNG 图片路径")
            with PIL.Image.open(args.png) as source:
                if source.format != "PNG" or source.width * source.height > 16_777_216:
                    raise ValueError("部件识别只接受不超过 16MP 的 PNG 图片")
                # 与结构化后端一致：透明像素合成到白色，不让隐藏 RGB 污染识别。
                image = PIL.Image.new("RGB", source.size, "white")
                image.paste(source.convert("RGBA"), mask=source.convert("RGBA").getchannel("A"))
        start = time.perf_counter()
        progress("加载本地部件模型")
        loaded = load(lock, args.models)
        detections = generate(image, lock, loaded, args.output, args.self_test)
        result = {"schemaVersion": 1, "width": image.width, "height": image.height,
            "modelVersion": model_version(lock), "lockSha256": hashlib.sha256(raw).hexdigest(),
            "device": "cpu", "cpuThreads": THREADS, "detections": detections,
            "maskFormat": "逐个比较二值 PNG 与行优先背景起始 RLE 字节数，保留更紧凑者；原图尺寸",
            "elapsedSeconds": time.perf_counter() - start, "memory": peak_memory(), "selfTest": args.self_test}
        write_json(args.output / "result.json", result)
        return 0
    except Exception as error:
        write_json(args.output / "result.json", {"error": f"部件识别失败：{str(error)[:800]}。请检查本地模型，必要时在设置中修复。"})
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
