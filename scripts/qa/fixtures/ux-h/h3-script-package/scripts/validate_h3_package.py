#!/usr/bin/env python3
"""Validate a portable/MOMO MiniMax H3 segmented project package.

This validates deterministic contracts only: official six-section prompt shape,
segment-local numbering, real media slots, bilingual dialogue, millisecond
timelines and continuity. Real model obedience still requires generation smoke tests.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import re
import sys
from pathlib import Path
from typing import Any


REQUIRED_ROOT = ["完整剧本.md", "分段剧本-中.md", "分段剧本-英.md", "全部素材/资产提示词.md"]
H3_FIELDS = [
    "subject_definitions",
    "summary",
    "retention_analysis",
    "detailed_description",
    "overall_soundscape",
    "non_diegetic_music",
]


def read_text(path: Path) -> str:
    return path.read_text(encoding="utf-8-sig")


def sha256(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


def timestamp(ms: int) -> str:
    minutes, rem = divmod(ms, 60_000)
    seconds, millis = divmod(rem, 1000)
    return f"{minutes:02d}:{seconds:02d}.{millis:03d}"


def load_json(path: Path, errors: list[str]) -> dict[str, Any]:
    try:
        value = json.loads(read_text(path))
    except Exception as exc:  # noqa: BLE001 - aggregate every package error
        errors.append(f"{path}: JSON 无法解析：{exc}")
        return {}
    if not isinstance(value, dict):
        errors.append(f"{path}: JSON 顶层必须是对象")
        return {}
    return value


def prompt_body(text: str, label: str, errors: list[str]) -> str:
    if text.count("<<<PROMPT_START>>>") != 1 or text.count("<<<PROMPT_END>>>") != 1:
        errors.append(f"{label}: 提示词围栏必须各出现一次")
        return ""
    start = text.index("<<<PROMPT_START>>>") + len("<<<PROMPT_START>>>")
    end = text.index("<<<PROMPT_END>>>", start)
    return text[start:end].strip()


def dialogue_tags(text: str) -> list[str]:
    return [m.group(2).strip() for m in re.finditer(r"<d>\[([A-Za-z][A-Za-z -]*)\]([^<]+)</d>", text)]


def timeline_dialogue(timeline: list[dict[str, Any]]) -> list[str]:
    out: list[str] = []
    for beat in timeline:
        raw = str(beat.get("dialogue", "")).strip()
        if not raw or raw == "无":
            continue
        for part in re.split(r"\s*[；;|]\s*", raw):
            hit = re.match(r"S\d+\s*[:：]\s*(.+)", part)
            if hit:
                out.append(hit.group(1).strip())
    return out


def timeline_speaker_order(timeline: list[dict[str, Any]]) -> list[str]:
    order: list[str] = []
    for beat in timeline:
        for speaker in re.findall(r"(?:^|[；;|]\s*)(S\d+)\s*[:：]", str(beat.get("dialogue", ""))):
            if speaker not in order:
                order.append(speaker)
    return order


def official_sections(body: str, label: str, errors: list[str]) -> dict[str, str]:
    if not re.match(r"^subject_definitions\s*:", body.strip(), re.I):
        errors.append(f"{label}: 围栏正文第一行必须是 subject_definitions:")
    matches = list(re.finditer(r"^(subject_definitions|summary|retention_analysis|detailed_description|overall_soundscape|non_diegetic_music)\s*:\s*", body, re.I | re.M))
    names = [m.group(1).lower() for m in matches]
    if names != H3_FIELDS:
        errors.append(f"{label}: 顶层字段必须各出现一次并严格按官方六段顺序，当前 {names}")
    out: dict[str, str] = {}
    for index, match in enumerate(matches):
        end = matches[index + 1].start() if index + 1 < len(matches) else len(body)
        out[match.group(1).lower()] = body[match.end():end].strip()
    return out


def validate_prompt(
    body: str,
    label: str,
    pictures: list[int],
    subjects: list[int],
    speakers: dict[str, str],
    timeline: list[dict[str, Any]],
    language: str,
    errors: list[str],
) -> None:
    sections = official_sections(body, label, errors)
    definitions = sections.get("subject_definitions", "")
    defined = [int(n) for n in re.findall(r"<Subject\s+(\d+)\s*>", definitions, re.I)]
    unique_defined = list(dict.fromkeys(defined))
    if len(defined) != len(unique_defined):
        errors.append(f"{label}: subject_definitions 中存在重复 Subject 定义 {defined}")
    if unique_defined != subjects:
        errors.append(f"{label}: Subject 定义 {unique_defined} 与 manifest 局部编号 {subjects} 不一致")
    if unique_defined and unique_defined != list(range(1, max(unique_defined) + 1)):
        errors.append(f"{label}: Subject 必须从1连续编号，当前 {unique_defined}")
    used_subjects = {int(n) for n in re.findall(r"<Subject\s+(\d+)\s*>", body, re.I)}
    unknown_subjects = used_subjects - set(unique_defined)
    if unknown_subjects:
        errors.append(f"{label}: 使用了未定义 Subject {sorted(unknown_subjects)}")

    used_pictures = sorted({int(n) for n in re.findall(r"<Picture\s+(\d+)\s*>", body, re.I)})
    if used_pictures != pictures:
        errors.append(f"{label}: Picture 引用 {used_pictures} 与 manifest 槽位 {pictures} 不一致")
    if used_pictures and max(used_pictures) > 9:
        errors.append(f"{label}: MiniMax H3 每段最多9张图片，出现 Picture {max(used_pictures)}")

    if re.search(r"<d>\[S\d+\]", body, re.I):
        errors.append(f"{label}: <d> 方括号必须写语言名，禁止写 [S编号]")
    raw_tag_count = len(re.findall(r"<d>", body, re.I))
    parsed_dialogue = dialogue_tags(body)
    if raw_tag_count != len(parsed_dialogue):
        errors.append(f"{label}: 存在不合法对白标签，必须使用 <d>[Language]原文</d>")
    expected_dialogue = timeline_dialogue(timeline)
    if parsed_dialogue != expected_dialogue:
        errors.append(f"{label}: 对白 {parsed_dialogue} 与 manifest {expected_dialogue} 不一致")

    used_speakers = sorted({int(n) for n in re.findall(r"\(S(\d+)\)", body)})
    manifest_speakers = sorted(int(k[1:]) for k in speakers if re.fullmatch(r"S\d+", k))
    if used_speakers != manifest_speakers:
        errors.append(f"{label}: 说话人 {used_speakers} 与 manifest {manifest_speakers} 不一致")
    if used_speakers and used_speakers != list(range(1, max(used_speakers) + 1)):
        errors.append(f"{label}: 说话人必须按本段首次发声顺序从 S1 连续编号")

    detailed = sections.get("detailed_description", "")
    if language == "en":
        for required in ["Continuity mode:", "Spatial lock:", "Continuity bridge in:", "Continuity bridge out:"]:
            if required.lower() not in detailed.lower():
                errors.append(f"{label}: detailed_description 缺少 {required}")
    else:
        for required in ["衔接模式：", "空间锁：", "承接上段：", "结束状态："]:
            if required not in detailed:
                errors.append(f"{label}: detailed_description 缺少 {required}")


def validate_catalog(path: Path, errors: list[str], warnings: list[str]) -> None:
    if not path.exists():
        return
    text = read_text(path)
    if "MOMO_ASSET_CATALOG_V1" not in text:
        errors.append("全部素材/资产提示词.md: 缺少 MOMO_ASSET_CATALOG_V1")
    entries = re.split(r"(?m)^##\s+", text)[1:]
    if not entries:
        errors.append("全部素材/资产提示词.md: 没有资产条目")
        return
    seen_ids: set[str] = set()
    for raw in entries:
        title = raw.splitlines()[0].strip()
        asset_id = title.split("|")[0].strip()
        if not re.fullmatch(r"[A-Z][A-Z0-9-]*", asset_id):
            errors.append(f"资产 {title}: 标题首段必须是稳定字符串 asset ID")
        if asset_id in seen_ids:
            errors.append(f"资产 {title}: asset ID 重复")
        seen_ids.add(asset_id)
        if re.search(r"\|\s*Subject\s+\d+", title, re.I):
            errors.append(f"资产 {title}: 资产标题不得携带局部 Subject 编号")
        if not re.search(r"!\[[^\]]*\]\(([^)]+)\)", raw):
            errors.append(f"资产 {title}: 缺少 Markdown 媒体路径")
        for field in ["文件", "类型", "用途", "使用分段", "参考顺序"]:
            if not re.search(rf"(?m)^-\s*{field}：", raw):
                errors.append(f"资产 {title}: 缺少字段 {field}")
        if "### 中文提示词" not in raw or "### English Prompt" not in raw:
            errors.append(f"资产 {title}: 缺少中英文正式提示词小节")
        usage = re.search(r"(?m)^-\s*使用分段：\s*(.+)$", raw)
        if usage and re.search(r"[、，–—]", usage.group(1)):
            errors.append(f"资产 {title}: 使用分段必须使用 ASCII 逗号和连字符")
        file_match = re.search(r"(?m)^-\s*文件：\s*`?([^`\r\n]+)`?", raw)
        if file_match:
            rel = file_match.group(1).strip()
            if ".." in Path(rel).parts:
                errors.append(f"资产 {title}: 文件路径不得包含 ..")
            elif not (path.parent / rel).exists():
                errors.append(f"资产 {title}: 文件不存在：{rel}")
    if "English prompt summary:" in text:
        warnings.append("资产册仍含旧字段 English prompt summary，建议只保留正式 English Prompt 小节")


def validate_project(root: Path) -> tuple[list[str], list[str], dict[str, Any]]:
    errors: list[str] = []
    warnings: list[str] = []
    stats: dict[str, Any] = {"segments": 0, "duration_ms": 0, "references": 0, "max_pictures": 0}
    for rel in REQUIRED_ROOT:
        if not (root / rel).exists():
            errors.append(f"缺少根文件：{rel}")

    project_path = root / "h3-project.json"
    if not project_path.exists():
        errors.append("缺少 h3-project.json")
        return errors, warnings, stats
    project = load_json(project_path, errors)
    if project.get("schema") != "MOMO_H3_PROJECT_V3":
        errors.append("h3-project.json: schema 必须为 MOMO_H3_PROJECT_V3")
    if "subjects" in project or "speaker_map" in project:
        errors.append("h3-project.json: 不得保存项目全局 Subject 或 S 编号")
    mode = project.get("production_mode")
    if mode not in {"portable", "momo_catalog"}:
        errors.append("h3-project.json: production_mode 必须为 portable 或 momo_catalog")

    asset_ids: set[str] = set()
    for asset in project.get("assets", []) if isinstance(project.get("assets"), list) else []:
        asset_id = asset.get("asset_id")
        if not isinstance(asset_id, str) or not re.fullmatch(r"[A-Z][A-Z0-9-]*", asset_id) or asset_id in asset_ids:
            errors.append(f"h3-project.json: 非法或重复 asset_id：{asset_id}")
            continue
        asset_ids.add(asset_id)
        source = asset.get("source")
        if not isinstance(source, str) or not (root / source).exists():
            errors.append(f"资产 {asset_id}: 主素材不存在：{source}")

    segments = project.get("segments", [])
    if not isinstance(segments, list) or not segments:
        errors.append("h3-project.json: segments 必须是非空数组")
        return errors, warnings, stats
    stats["segments"] = len(segments)
    combined_en = read_text(root / "分段剧本-英.md") if (root / "分段剧本-英.md").exists() else ""
    combined_zh = read_text(root / "分段剧本-中.md") if (root / "分段剧本-中.md").exists() else ""
    previous: dict[str, Any] | None = None

    for index, seg in enumerate(segments, 1):
        sid = str(seg.get("id", "")).zfill(2)
        label = f"分段 {sid}"
        if sid != f"{index:02d}":
            errors.append(f"{label}: 项目顺序应为 {index:02d}")
        duration_ms = seg.get("duration_ms")
        if not isinstance(duration_ms, int) or not 4000 < duration_ms < 15000:
            errors.append(f"{label}: duration_ms 必须严格大于4000且小于15000")
            duration_ms = 0
        stats["duration_ms"] += duration_ms
        directory = seg.get("directory")
        if not isinstance(directory, str) or not (root / directory).is_dir():
            errors.append(f"{label}: 分段目录不存在：{directory}")
            continue
        seg_dir = root / directory
        paths = {name: seg_dir / name for name in ["segment-manifest.json", "提示词-中.md", "提示词-英.md"]}
        for path in paths.values():
            if not path.exists():
                errors.append(f"{label}: 缺少 {path.name}")
        if any(not path.exists() for path in paths.values()):
            continue

        manifest = load_json(paths["segment-manifest.json"], errors)
        if manifest.get("schema") != "MOMO_H3_SEGMENT_V3":
            errors.append(f"{label}: segment manifest schema 必须为 MOMO_H3_SEGMENT_V3")
        if manifest.get("subject_scope") != "segment-local" or manifest.get("picture_scope") != "segment-upload-order":
            errors.append(f"{label}: 缺少局部 Subject/Picture 作用域声明")
        if manifest.get("duration_ms") != duration_ms:
            errors.append(f"{label}: 项目与 manifest 时长不一致")
        if manifest.get("continuity_mode") != seg.get("continuity_mode"):
            errors.append(f"{label}: continuity_mode 不一致")
        if manifest.get("continuity_mode") == "continuity_relay":
            if previous is None or str(previous.get("end_state", "")).strip() != str(manifest.get("start_state", "")).strip():
                errors.append(f"{label}: continuity_relay 的 start_state 必须与上一段 end_state 完全一致")

        timeline = manifest.get("timeline", [])
        if not isinstance(timeline, list) or not timeline:
            errors.append(f"{label}: timeline 必须是非空数组")
            timeline = []
        cursor = 0
        for beat_no, beat in enumerate(timeline, 1):
            start_ms, end_ms = beat.get("start_ms"), beat.get("end_ms")
            if start_ms != cursor:
                errors.append(f"{label} 时间线#{beat_no}: start_ms={start_ms}，应为 {cursor}")
            if not isinstance(start_ms, int) or not isinstance(end_ms, int) or end_ms <= start_ms:
                errors.append(f"{label} 时间线#{beat_no}: 时间范围无效")
                continue
            for key in ["camera", "subjects", "action", "environment", "dialogue", "sound", "end_state"]:
                if not str(beat.get(key, "")).strip():
                    errors.append(f"{label} 时间线#{beat_no}: 缺少 {key}")
            cursor = end_ms
        if cursor != duration_ms:
            errors.append(f"{label}: 时间线终点 {cursor}ms 不等于片段时长 {duration_ms}ms")

        refs = manifest.get("references", [])
        if not isinstance(refs, list) or not refs:
            errors.append(f"{label}: references 必须是非空数组")
            refs = []
        pictures: list[int] = []
        subjects: list[int] = []
        for ref in refs:
            picture = ref.get("picture")
            if not isinstance(picture, int):
                errors.append(f"{label}: reference picture 必须是整数")
                continue
            pictures.append(picture)
            stats["references"] += 1
            subject = ref.get("subject")
            if subject is not None:
                if not isinstance(subject, int):
                    errors.append(f"{label}: Picture {picture} 的 subject 必须是整数或 null")
                else:
                    subjects.append(subject)
            asset_id = ref.get("asset_id")
            if asset_id not in asset_ids:
                errors.append(f"{label}: Picture {picture} 使用未登记 asset_id：{asset_id}")
            source = root / str(ref.get("source", ""))
            local = seg_dir / str(ref.get("local_file", ""))
            if not source.exists():
                errors.append(f"{label}: Picture {picture} 主素材不存在：{ref.get('source')}")
            if mode == "portable":
                if not local.exists():
                    errors.append(f"{label}: Picture {picture} 执行副本不存在：{ref.get('local_file')}")
                elif not re.match(rf"^RefImg{picture}_", local.name, re.I):
                    errors.append(f"{label}: Picture {picture} 文件名必须以 RefImg{picture}_ 开头")
                elif source.exists() and sha256(local) != sha256(source):
                    errors.append(f"{label}: Picture {picture} 执行副本与主素材哈希不同")
        if pictures != list(range(1, len(pictures) + 1)):
            errors.append(f"{label}: Picture 槽必须从1连续，当前 {pictures}")
        if len(pictures) > 9:
            errors.append(f"{label}: MiniMax H3 每段最多9张图片，当前 {len(pictures)}")
        if subjects != list(range(1, len(subjects) + 1)):
            errors.append(f"{label}: Subject 必须按本段从1连续，当前 {subjects}")
        stats["max_pictures"] = max(stats["max_pictures"], len(pictures))

        en_text, zh_text = read_text(paths["提示词-英.md"]), read_text(paths["提示词-中.md"])
        en_body = prompt_body(en_text, f"{label} 英文", errors)
        zh_body = prompt_body(zh_text, f"{label} 中文", errors)
        speakers = manifest.get("speaker_map", {}) if isinstance(manifest.get("speaker_map"), dict) else {}
        first_vocal_order = timeline_speaker_order(timeline)
        expected_speaker_order = [f"S{i + 1}" for i in range(len(first_vocal_order))]
        if first_vocal_order != expected_speaker_order or list(speakers) != expected_speaker_order:
            errors.append(f"{label}: 说话人必须按本段首次发声顺序从 S1 连续编号，timeline={first_vocal_order}，map={list(speakers)}")
        validate_prompt(en_body, f"{label} 英文", pictures, subjects, speakers, timeline, "en", errors)
        validate_prompt(zh_body, f"{label} 中文", pictures, subjects, speakers, timeline, "zh", errors)
        if dialogue_tags(en_body) != dialogue_tags(zh_body):
            errors.append(f"{label}: 中英文对白必须逐字一致")
        for beat in timeline:
            start, end = timestamp(beat["start_ms"]), timestamp(beat["end_ms"])
            if not re.search(rf"From\s+{re.escape(start)}\s+to\s+{re.escape(end)}", en_body, re.I):
                errors.append(f"{label} 英文: 缺少时间区间 From {start} to {end}")
            if not re.search(rf"从\s*{re.escape(start)}\s*到\s*{re.escape(end)}", zh_body):
                errors.append(f"{label} 中文: 缺少时间区间 从 {start} 到 {end}")
        if en_body not in combined_en or zh_body not in combined_zh:
            errors.append(f"{label}: 根目录汇总稿与分段提示词不一致")
        previous = manifest

    if combined_en.count("<<<PROMPT_START>>>") != len(segments) or combined_zh.count("<<<PROMPT_START>>>") != len(segments):
        errors.append("根目录双语汇总稿的围栏数量必须等于项目分段数")
    validate_catalog(root / "全部素材/资产提示词.md", errors, warnings)
    return errors, warnings, stats


def main() -> int:
    parser = argparse.ArgumentParser(description="校验双语 MiniMax H3 分段项目包")
    parser.add_argument("project_root", type=Path)
    parser.add_argument("--json", action="store_true", dest="as_json")
    args = parser.parse_args()
    root = args.project_root.resolve()
    errors, warnings, stats = validate_project(root)
    report = {"project": str(root), "ok": not errors, "stats": stats, "errors": errors, "warnings": warnings}
    if args.as_json:
        print(json.dumps(report, ensure_ascii=False, indent=2))
    else:
        print(f"H3 项目校验：{'通过' if not errors else '失败'}")
        print(f"分段 {stats['segments']}，总时长 {stats['duration_ms'] / 1000:.3f}s，引用 {stats['references']}，单段最多图片 {stats['max_pictures']}")
        for item in errors:
            print(f"错误：{item}")
        for item in warnings:
            print(f"警告：{item}")
    return 0 if not errors else 1


if __name__ == "__main__":
    sys.exit(main())
