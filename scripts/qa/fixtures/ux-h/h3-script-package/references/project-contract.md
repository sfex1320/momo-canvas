# 项目与资产合同

## 单一事实源

`h3-project.json` 管项目级稳定资产 ID 与分段顺序；每段的 `segment-manifest.json` 管该段的实际上传槽、局部 Subject、局部说话人、空间状态和毫秒时间线。Markdown 提示词是一次编译得到的交付文本，不得反向成为唯一数据库。

## h3-project.json

```json
{
  "schema": "MOMO_H3_PROJECT_V3",
  "title": "故事名称",
  "production_mode": "portable",
  "frame_rate": 24,
  "aspect_ratio": "16:9",
  "assets": [
    { "asset_id": "CHAR-A", "type": "character", "name": "角色A", "source": "全部素材/人物/角色A.png" }
  ],
  "segments": [
    { "id": "01", "title": "标题", "duration_ms": 6500, "directory": "分段资产库/01_标题", "continuity_mode": "opening" }
  ]
}
```

`segments` 的先后顺序就是故事顺序。`duration_ms` 必须与标题、时间线和 H5 中的片段时长一致。

## segment-manifest.json

```json
{
  "schema": "MOMO_H3_SEGMENT_V3",
  "id": "01",
  "title": "标题",
  "duration_ms": 6500,
  "purpose": "本段唯一戏剧任务",
  "continuity_mode": "opening",
  "start_state": "可见开场状态",
  "end_state": "可见结尾状态",
  "spatial_lock": {
    "camera": "相机原点、高度、朝向、焦段和移动路线",
    "axis": "主轴线及禁止跨越的一侧",
    "landmarks": { "screen_left": "左地标", "screen_right": "右地标", "background": "背景地标", "foreground": "前景地标" },
    "subjects_start": { "角色A": "起始位置、面向、姿势、手部道具" },
    "subjects_end": { "角色A": "结束位置、面向、姿势、手部道具" },
    "motion_vector": "主运动由何处指向何处"
  },
  "references": [
    { "picture": 1, "subject": 1, "asset_id": "SCENE-MAIN", "type": "scene", "name": "主场景", "source": "全部素材/场景/主场景.png", "local_file": "RefImg1_主场景.png", "required": true }
  ],
  "timeline": [
    { "start_ms": 0, "end_ms": 500, "camera": "当前构图与机位", "subjects": "人物与道具位置", "action": "动作因果", "environment": "场景与光线变化", "dialogue": "无", "sound": "声音", "end_state": "区间末态" }
  ]
}
```

时间线首项 `start_ms=0`，相邻项 `end_ms` 必须等于下一项 `start_ms`，末项 `end_ms=duration_ms`。

`asset_id` 跨段稳定；`picture`、`subject` 和 `speaker_map` 都是本段局部编号。局部编号不得被写回项目资产 ID。

## 便携执行模式

- `references[].local_file` 必须存在于本段目录。
- 文件名中的数字与 `picture` 相同且从1连续。
- `source` 指向项目主素材；执行副本与主素材应有相同 SHA-256。站位图可以是分段专属主图。
- 中文稿资产区按相同顺序写 `RefImgN`；英文稿按相同顺序使用 `<Picture N>`。

## MOMO_ASSET_CATALOG_V1

资产册继续使用 H5 已实现的 Markdown 合同。每项必须包含：

```markdown
## CHAR-A | 角色A

![角色A](人物/角色A.png)

- 文件：`人物/角色A.png`
- 类型：人物
- 用途：外观参考
- 使用分段：01, 03-05
- 参考顺序：01=2, 03-05=3

### 中文提示词

[完整中文生图提示词]

### English Prompt

[完整英文生图提示词]
```

规则：

- 路径相对 `全部素材/资产提示词.md`，不得包含 `..`。
- `使用分段` 只使用 ASCII 逗号与连字符；禁止中文顿号和长横线。
- `参考顺序` 不依赖条目排列。位置变化时必须逐段或按区间映射。
- 每项都写 `类型`、`用途`、中文提示词和 English Prompt；不存在的图片不得保留条目。
- 空间站位图另写 `中文空间锁` 与 `英文空间锁`，并在对应分段拥有真实执行副本。
- 资产册标题使用稳定字符串 ID；不得把 `Subject 11` 等局部执行编号写进资产名或条目标题。

## 参考优先级

1. 真实相邻桥接帧或专用首帧。
2. 主场景。
3. 可见主角和对手。
4. 必须保持外观的关键道具。
5. 站位图。

容量不足时先移除站位图图片，但把空间锁保留为文字；不得让后补桥接帧改变静态图片原编号的语义。
