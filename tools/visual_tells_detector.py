# -*- coding: utf-8 -*-
"""visual_tells_detector.py — Nano Code2Video「一眼假」特征本地自动探测器

把 NVIDIA Nano Code2Video 的评审口径（judge/）与工艺卡（kit/cards/）里纯像素就能算出来的
原则，做成可挂进 FF 产线的视觉特征机检模块，并输出可直接改 FF manifest 的修复建议。

参考与对应关系（全部为本地只读资料）：
- judge/TELLS.md    一眼假的分类：surface / wear / density / geometry / light / lens / motion
                    → tell 必须说清「哪里、什么、该看到什么」，修复给参数不给空话
- judge/TILE.md     按 1:1 分块看边缘，缩放会掩盖糊化 → 边缘/中心锐度比绝不缩放原图
- judge/FLOOR.md    东西与地面要「接触」，不能凭空结束 → 死背景/贴地雾判断的审美依据
- judge/CHECK.md    曝光要「没有大片死白、没有大片压成空黑」→ 死白/死黑阈值
- cards/lensfilm.md 质感来自粗糙度、AO、颗粒；细节在 100% 下必须留得住 → 塑料感与锐度检查
- cards/light.md    主体比周围亮 0.5~1 stop，黑控制在一成以内 → 发灰打光建议
- cards/motion.md   手写的匀速/正弦读起来像机器，且会被量出来 → 相机匀速度变异系数
- cards/frame.md    安静区不是空区，要有光与质感 → 「纯色死背景」与「有层次的暗调」要分开

主入口：
    analyze_frames_for_tells(frame_paths: list, manifest: dict = None) -> dict
    返回 {"pass": bool, "score": float, "metrics": {...},
          "tells": [{"type","severity","evidence","manifest_fix"}], "summary_md": str}

CLI：
    python visual_tells_detector.py --frames-dir DIR [--manifest M.json] --out report.json [--md report.md] [--limit N]

实现约束：纯 PIL + 标准库（不依赖 numpy），不做删除、不写帧目录、不渲染视频。
"""

from __future__ import annotations

import argparse
import json
import math
import os
import sys
from datetime import datetime

from PIL import Image, ImageChops, ImageFilter, ImageStat

__all__ = [
    "analyze_frames_for_tells",
    "analyze_frame_metrics",
    "camera_motion_metrics",
    "THRESHOLDS",
    "main",
]

# ---------------------------------------------------------------- 阈值口径
# 全部集中在 THRESHOLDS，便于产线按片种微调；默认值即 TASK_SPEC 口径。
THRESHOLDS = {
    "dead_background_warn": 0.55,     # 死背景占比 warn
    "dead_background_veto": 0.75,     # 死背景 veto（还要叠加 p90-p10 < 20）
    "dead_background_dark_max": 70.0, # 判「暗」的块均值上限（0~255 明度）
    "dead_background_mad_max": 4.5,   # 判「低方差/纯色」的块内平均绝对偏差上限（near-Gaussian 时 sigma≈1.25*MAD）
    "blown_warn": 0.05,               # 死白（>248）占比 warn
    "blown_veto": 0.15,               # 死白占比 veto
    "black_warn": 0.35,               # 死黑（<8）占比 warn
    "edge_ratio_warn": 0.35,          # 平均边缘锐度 < 中心 × 0.35 记 tell
    "edge_center_floor": 3.0,         # 中心本身够锐的下限（平均高频能量）
    "plastic_warn": 0.50,             # 极低微纹理平坦块占比
    "plastic_mad_max": 1.8,           # 判「极低微纹理」的块内平均绝对偏差上限
    "pale_warn": 0.50,                # 明度层次「发灰」程度（0 有层次 / 1 全平）
    "pale_dead_bg_gate": 0.40,        # 发灰 tell 需叠加死背景占比
    "pale_flat_p_range": 60.0,        # p95-p5 低于此值算层次不足
    "camera_cv_max": 0.08,            # 相机段速变异系数 < 0.08 记匀速机械运镜
    "camera_min_intervals": 4,        # 至少 4 个速度区间才下结论
}

# 高亮/暗部 percentile 的取值范围（0~255 明度）
P_BLACK = 8
P_WHITE = 248

# 分块统计的块边长（像素）与 1:1 锐度裁块尺寸
BLOCK = 16
CENTER_CROP = (320, 240)

SMALL_FRAME = (900, 700)   # 小于此尺寸改按 30% 比例取裁块，绝不缩放原图


# ---------------------------------------------------------------- 基础工具
def _percentile(hist, total, q):
    """从 256 桶直方图取分位数（0~255）。"""
    if total <= 0:
        return 0.0
    target = q / 100.0 * total
    acc = 0
    for i, c in enumerate(hist):
        acc += c
        if acc >= target:
            return float(i)
    return 255.0


def _block_stats(gray, block=BLOCK):
    """返回 (bw, bh, means, mads)。

    用 BOX 重采样求块均值，再把块均值铺回原尺寸与原图取绝对差，再 BOX 到块网格，
    得「块内平均绝对偏差」(MAD)——纯 C 级 PIL 运算，是块标准差的稳健低成本代理
    （near-Gaussian 纹理下 sigma ≈ 1.25 * MAD）。逐像素方差在纯 Python 下对 2M 像素太慢。
    """
    w, h = gray.size
    bw = max(1, w // block)
    bh = max(1, h // block)
    small_mean = gray.resize((bw, bh), Image.BOX)
    means = list(small_mean.tobytes())          # L 模式：每像素 1 字节，直接给出块均值

    mean_full = small_mean.resize((w, h), Image.NEAREST)
    dev = ImageChops.difference(gray, mean_full)
    small_mad = dev.resize((bw, bh), Image.BOX)
    mads = list(small_mad.tobytes())
    return bw, bh, means, mads


def _region_block_indexes(bw, bh):
    """边框（外圈 1/8）+ 四角（1/4 见方）的块索引：Nano FLOOR/TILE 的「看四周和四角」。"""
    band_x = max(1, bw // 8)
    band_y = max(1, bh // 8)
    corner_w = max(1, bw // 4)
    corner_h = max(1, bh // 4)
    idx = set()
    for y in range(bh):
        for x in range(bw):
            if x < band_x or x >= bw - band_x or y < band_y or y >= bh - band_y:
                idx.add(y * bw + x)
                continue
            in_left = x < corner_w
            in_right = x >= bw - corner_w
            in_top = y < corner_h
            in_bottom = y >= bh - corner_h
            if (in_left or in_right) and (in_top or in_bottom):
                idx.add(y * bw + x)
    return idx


def _detail_energy(region):
    """1:1 原尺寸下的高频（细节）能量均值。

    用「原图 - 高斯模糊」的绝对差当作梯度/拉普拉斯能量的稳健代理：
    与 FIND_EDGES/拉普拉斯核不同，差值不被 0/255 截断，糊化区域会稳定地掉下来。
    """
    if region.size[0] < 4 or region.size[1] < 4:
        return 0.0
    low = region.filter(ImageFilter.GaussianBlur(1.2))
    diff = ImageChops.difference(region, low)
    return float(ImageStat.Stat(diff).mean[0])


def _sharpness_crops(size):
    """中心 320x240 与四角 320x240 的裁块坐标（原图过小按 30% 比例，且不越界）。"""
    w, h = size
    cw, ch = CENTER_CROP
    if w < SMALL_FRAME[0] or h < SMALL_FRAME[1]:
        cw, ch = int(w * 0.3), int(h * 0.3)
    cw = max(16, min(cw, w))
    ch = max(16, min(ch, h))
    cx = (w - cw) // 2
    cy = (h - ch) // 2
    corners = [(0, 0), (w - cw, 0), (0, h - ch), (w - cw, h - ch)]
    corner_boxes = [(x, y, x + cw, y + ch) for (x, y) in corners]
    return (cx, cy, cx + cw, cy + ch), corner_boxes


# ---------------------------------------------------------------- 单帧像素检查
def analyze_frame_metrics(path):
    """对单帧算全部像素指标（不缩放原图）。返回 dict。"""
    with Image.open(path) as src:
        src.load()
        gray = src.convert("L")
    w, h = gray.size
    hist = gray.histogram()
    total = float(sum(hist)) or 1.0

    # 1) 死白 / 死黑（CHECK.md：没有大片死白，没有大片压成空黑）
    blown = sum(hist[P_WHITE + 1:]) / total
    black = sum(hist[:P_BLACK]) / total

    p05 = _percentile(hist, total, 5)
    p10 = _percentile(hist, total, 10)
    p50 = _percentile(hist, total, 50)
    p90 = _percentile(hist, total, 90)
    p95 = _percentile(hist, total, 95)

    # 2) 死背景 / 空展台：边框与四角里「低方差且暗」的纯色块占比
    bw, bh, means, mads = _block_stats(gray)
    region = _region_block_indexes(bw, bh)
    dead_hit = 0
    for i in region:
        if mads[i] <= THRESHOLDS["dead_background_mad_max"] and means[i] <= THRESHOLDS["dead_background_dark_max"]:
            dead_hit += 1
    dead_ratio = dead_hit / float(len(region) or 1)

    # 3) 塑料感：极低微纹理的平坦块占比（全画幅；仅为 info/warn 提示）
    flat_hit = 0
    for i in range(len(mads)):
        if mads[i] <= THRESHOLDS["plastic_mad_max"] and 20.0 <= means[i] <= 235.0:
            flat_hit += 1
    plastic_ratio = flat_hit / float(len(mads) or 1)

    # 4) 1:1 边缘 vs 中心锐度（TILE.md：分块看边缘，别缩图）
    center_box, corner_boxes = _sharpness_crops((w, h))
    center_energy = _detail_energy(gray.crop(center_box))
    corner_energies = [_detail_energy(gray.crop(box)) for box in corner_boxes]
    edge_energy = sum(corner_energies) / float(len(corner_energies) or 1)
    edge_ratio = (edge_energy / center_energy) if center_energy > 0 else None

    # 5) 光影发灰：明度 p95-p5 越窄越平（0 有层次 / 1 全平）
    p_range = p95 - p05
    pale = max(0.0, min(1.0, (THRESHOLDS["pale_flat_p_range"] - p_range) / THRESHOLDS["pale_flat_p_range"]))

    return {
        "file": os.path.basename(str(path)),
        "size": [w, h],
        "dead_background_ratio": round(dead_ratio, 4),
        "blown_specular_ratio": round(blown, 4),
        "dead_black_ratio": round(black, 4),
        "edge_vs_center_sharpness_ratio": None if edge_ratio is None else round(edge_ratio, 4),
        "edge_sharpness_edges": round(edge_energy, 3),
        "edge_sharpness_center": round(center_energy, 3),
        "plastic_flat_surface_ratio": round(plastic_ratio, 4),
        "pale_flat_contrast_ratio": round(pale, 4),
        "luminance_p05": p05,
        "luminance_p10": p10,
        "luminance_p50": p50,
        "luminance_p90": p90,
        "luminance_p95": p95,
        "contrast_p90_p10": p90 - p10,
    }


# ---------------------------------------------------------------- 相机运镜检查
def _looks_like_camera_track(value):
    if not isinstance(value, list) or len(value) < 2:
        return False
    for k in value:
        if not isinstance(k, dict):
            return False
        if "t" not in k:
            return False
        if "pos" not in k and "fov" not in k:
            return False
    return True


def _collect_camera_tracks(node, out, depth=0):
    """递归找 manifest 里的 camera 关键帧轨（顶层 timeline.camera 或分镜内的）。"""
    if depth > 8:
        return
    if isinstance(node, dict):
        for key, val in node.items():
            if key == "camera" and _looks_like_camera_track(val):
                out.append(val)
            else:
                _collect_camera_tracks(val, out, depth + 1)
    elif isinstance(node, list):
        for item in node:
            _collect_camera_tracks(item, out, depth + 1)


def _track_speeds(track):
    """关键帧相邻段速度（单位/秒）。跳过同刻关键帧（剪切点），不把剪切当匀速。"""
    keys = []
    for k in track:
        try:
            t = float(k.get("t"))
        except (TypeError, ValueError):
            continue
        pos = k.get("pos") or [0.0, 0.0, 0.0]
        try:
            p = tuple(float(x) for x in list(pos)[:3])
        except (TypeError, ValueError):
            continue
        if len(p) < 3:
            continue
        keys.append((t, p))
    keys.sort(key=lambda it: it[0])
    speeds = []
    for (t0, p0), (t1, p1) in zip(keys, keys[1:]):
        dt = t1 - t0
        if dt <= 1e-6:            # 同一时刻换机位/换镜：剪切点，不是运动
            continue
        dist = math.dist(p0, p1)
        speeds.append(dist / dt)
    return speeds


def camera_motion_metrics(manifest):
    """运镜死匀速检查（motion.md：手写匀速/正弦读起来像机器，且会被量出来）。"""
    result = {
        "camera_tracks": 0,
        "camera_intervals": 0,
        "camera_speed_cv": None,
        "camera_interval_speeds": [],
        "camera_motion_range": None,
    }
    if not isinstance(manifest, dict):
        return result
    tracks = []
    _collect_camera_tracks(manifest, tracks)
    result["camera_tracks"] = len(tracks)

    best = []
    for track in tracks:
        speeds = _track_speeds(track)
        if len(speeds) > len(best):
            best = speeds
    if not best:
        return result

    result["camera_intervals"] = len(best)
    result["camera_interval_speeds"] = [round(s, 4) for s in best]
    mean = sum(best) / len(best)
    if mean > 0:
        var = sum((s - mean) ** 2 for s in best) / len(best)
        result["camera_speed_cv"] = round(math.sqrt(var) / mean, 4)
    else:
        result["camera_speed_cv"] = 0.0
    lo, hi = min(best), max(best)
    result["camera_motion_range"] = None if lo <= 0 else round(hi / lo, 3)
    return result


# ---------------------------------------------------------------- 汇总
_METRIC_KEYS = (
    "dead_background_ratio",
    "blown_specular_ratio",
    "dead_black_ratio",
    "edge_vs_center_sharpness_ratio",
    "edge_sharpness_edges",
    "edge_sharpness_center",
    "plastic_flat_surface_ratio",
    "pale_flat_contrast_ratio",
    "luminance_p05",
    "luminance_p10",
    "luminance_p50",
    "luminance_p90",
    "luminance_p95",
    "contrast_p90_p10",
)


def _aggregate(per_frame):
    """多帧取均值；锐度比为 None 的帧不参与该指标平均。"""
    out = {}
    for key in _METRIC_KEYS:
        vals = [m[key] for (_, m) in per_frame if m.get(key) is not None]
        out[key] = round(sum(vals) / len(vals), 4) if vals else None
    return out


def _worst_frame(per_frame, key, mode="max"):
    """取某指标最差的一帧，用作 evidence 的定位。"""
    cand = [(m[key], m["file"]) for (_, m) in per_frame if m.get(key) is not None]
    if not cand:
        return None, None
    chosen = max(cand) if mode == "max" else min(cand)
    return chosen[1], chosen[0]


def _manifest_fix_dead_void():
    return (
        "补背景层次（以下参数均已对照 FF 源码核实）："
        "① 增加 `mist` 贴地雾层，图层 params 设 `layers: 4, y: 0.18, height: 1.2, opacity: 0.24`"
        "（注意 mist 调浓度用 opacity 和 layers 层数，mist.js 里没有 density 字段）；"
        "② 增加 `volumetric` 体积光锥层，params 设 `x: -2.4, y: 5.5, z: -1.8, height: 7, radius: 2.2, topRadius: 0.1, angle: 0.38, opacity: 0.22`"
        "（光锥顶点在 x/y/z 向下展开，光强字段叫 opacity 不叫 intensity，angle 单位是弧度）；"
        "③ 增加 `field` 光池层，params 写 `kind: \"wash\", opacity: 1.0, params: {count: 2, radius: 0.6, drift: 0.05, opacity: 0.24}`"
        "（注意 field 双层结构：外层 params.opacity 是图层总透明度、内层 params.params 才是原语参数，两者相乘别都写小）；"
        "④ 把 `story3d` 的 `rimLevel` 提到 2.2 并配合 `rimPos` 放到主体侧后方，让器物轮廓从暗背景里脱开。"
    )


def _manifest_fix_blown():
    return (
        "压高光（按 FF 真实参数）："
        "① `grade` 图层 params 只读 `saturate` 和 `bloom`（对比度/亮度由色板 `gradeToken` 决定，图层上写 contrast 无效）："
        "把该 grade 层 `params.bloom` 降到 `0.12` 以内、`params.saturate` 微调到 `0.92`；"
        "② 收敛光源强度：降低 `story3d` 的 `keyLevel` 或把 `keyPos` 移离正反射角，把 `rimLevel` 控制在不溢出的范围；"
        "③ 釉面/金属高光过死时，把 `gltfActors` 对应 actor 材质 `roughness` 从 0.35 调到 0.45 打散镜面死白；"
        "④ 相机 `timeline.camera` 机位侧移 0.2 m 避开正对光源反射角（`fov` 保持不变）。"
    )


def _manifest_fix_black():
    return (
        "抬阴影（按 FF 真实参数）："
        "① 提高 `story3d` 的 `rimLevel` 到 2.2 勾出轮廓光、适度上调 `hemiLevel` 补环境底光（不要一下拉满免得画面发平）；"
        "② 暗部背景用 `mist` 贴地雾承接：图层 params 写 `layers: 3, y: 0.15, height: 1.4, opacity: 0.12`（mist 读 opacity 不读 density）；"
        "③ 若整体饱和度闷黑，可在 `grade` 图层 params 微调 `saturate: 0.95`，靠 `bloom`（如 `bloom: 0.12`）柔化高光辉光拉出暗部呼吸感。"
    )


def _manifest_fix_edge():
    return (
        "救主体清晰度与聚焦感（FF 光栅器无 f-stop 光圈字段）："
        "把 `timeline.camera` 该镜头关键帧的 `fov` 收窄 2°（如 30→28）、`pos` 沿视线方向推进约 0.3 m，"
        "让主体在画面里的高度占比达到 55% 以上，避免主体偏离画面中心或贴到被背景光斑干扰的边缘；"
        "如需浅景深观感，把 `field` 的 `kind: \"bokeh\"` 光斑原语放在背景层（图层 `opacity` 控制在 0.15 以内），"
        "别在前景主体上叠光斑。"
    )


def _manifest_fix_plastic():
    return (
        "破塑料感（field 里没有 grain 颗粒原语，别写 kind=grain）："
        "① 叠胶片细纹理用 `field` 的 `kind: \"halftone\"` 半调原语，图层 params 写 `kind: \"halftone\", opacity: 0.06, params: {spacing: 18, radius: 2}`（保持极淡）；"
        "② 保持 `hud` 图层 `post: true`（引擎自带克制暗角与颗粒不要关）；"
        "③ `gltfActors` 材质若过于油亮可微调 `roughness`（0.35→0.48）打散均匀塑料反光；"
        "④ 补一层 `mist` 贴地雾（`opacity: 0.12`）拉开前景与背景的空气透视层次，暗调留白保留。"
    )


def _manifest_fix_camera():
    return (
        "破匀速机械运镜（camera.js 段内已内置 easeInOutCubic 缓入缓出，manifest 无 ease 开关）："
        "要让段与段的速度有节奏变化，需在 `timeline.camera` 按非等距时间点 `t` 插入关键帧——"
        "长推段内多布 1~2 个缓动采样点（位置按 easeInOutCubic 曲线比例取，不要 t 等分、pos 也等分），"
        "并让不同镜头段的位移幅度与 `t` 间隔拉开 1.6~2.2 倍差异（单段位移 0.35~0.6 m、时长 2~3 s），"
        "各段平均速度 CV 提升到 0.15 以上。"
    )


def _manifest_fix_pale():
    return (
        "加光影层次（按 FF 真实参数）："
        "`story3d` 侧逆光 `rimLevel` 从 2.2 提到 3.0 并把 `rimPos` 转到主体后侧约 135° 方位，"
        "`keyPos` 移到侧前方约 110°、`keyLevel` 维持 1.0 让主体比背景亮出明暗交界；"
        "再叠一束 `volumetric` 侧后光柱（params 写 `x: -2.2, y: 5.0, z: -1.6, height: 7, radius: 1.8, topRadius: 0.1, angle: 0.35, opacity: 0.18`）"
        "——注意 volumetric 光强字段是 `opacity` 不是 `intensity`，别把亮度参数写成无人读取的字段。"
    )


_TELL_META = {
    "dead_void_background": {
        "kind": "density/light",
        "source": "judge/FLOOR.md + cards/frame.md：空展台、四周一片纯色死背景",
        "fix": _manifest_fix_dead_void,
    },
    "blown_specular_highlights": {
        "kind": "light",
        "source": "judge/CHECK.md + cards/light.md：大片死白烧掉釉面质地",
        "fix": _manifest_fix_blown,
    },
    "crushed_black_no_detail": {
        "kind": "light",
        "source": "judge/CHECK.md + cards/light.md：大片压成空黑，看不到暗部的东西",
        "fix": _manifest_fix_black,
    },
    "edge_softness_or_focus_miss": {
        "kind": "lens",
        "source": "judge/TILE.md + cards/lensfilm.md：1:1 下边缘糊化、主体偏出焦平面",
        "fix": _manifest_fix_edge,
    },
    "plastic_flat_surfaces": {
        "kind": "surface",
        "source": "cards/lensfilm.md + judge/TELLS.md(surface)：过于光滑的塑料/展台感",
        "fix": _manifest_fix_plastic,
    },
    "mechanical_linear_camera": {
        "kind": "motion",
        "source": "cards/motion.md + cards/frame.md：运镜死匀速、无缓动",
        "fix": _manifest_fix_camera,
    },
    "pale_flat_lighting": {
        "kind": "light",
        "source": "cards/light.md：光影发灰、主体与背景不分层",
        "fix": _manifest_fix_pale,
    },
}


def _tell(tell_type, severity, evidence, patch=None):
    meta = _TELL_META[tell_type]
    return {
        "type": tell_type,
        "severity": severity,
        "evidence": evidence,
        "manifest_fix": meta["fix"](),
        "kind": meta["kind"],
        "source": meta["source"],
        "manifest_patch": patch or {},
    }


def _build_tells(metrics, per_frame):
    """按 TASK_SPEC 口径出 tell；只有两种情况给 veto（不乱杀暗调艺术镜头）。"""
    t = THRESHOLDS
    tells = []

    dead = metrics.get("dead_background_ratio") or 0.0
    contrast = metrics.get("contrast_p90_p10")
    contrast = 255.0 if contrast is None else contrast
    if dead > t["dead_background_warn"]:
        worst_file, worst_val = _worst_frame(per_frame, "dead_background_ratio")
        severe = dead > t["dead_background_veto"] and contrast < 20.0
        tells.append(
            _tell(
                "dead_void_background",
                "veto" if severe else "warn",
                (
                    "边框与四角的低方差暗块（块内平均绝对偏差<=%.1f 且均值<=%.0f）占该区域 %.0f%%（阈值 %.0f%%），"
                    "最差 %s 达 %.0f%%；明度 p90-p10=%.0f（<20 即无层次）。"
                    "四周与四角基本是同一种暗色，主体像摆在没做完的展台上——"
                    "judge/TELLS.md 的 density/light 条目：东西在纯色底上直接结束，没有地面接触与环境反射。"
                    % (
                        t["dead_background_mad_max"],
                        t["dead_background_dark_max"],
                        dead * 100,
                        t["dead_background_warn"] * 100,
                        worst_file or "-",
                        (worst_val or 0) * 100,
                        contrast,
                    )
                ),
                {"add_layers": [
                    {"type": "mist", "params": {"layers": 4, "y": 0.18, "height": 1.2, "opacity": 0.24}},
                    {"type": "volumetric", "params": {"x": -2.4, "y": 5.5, "z": -1.8, "height": 7, "radius": 2.2, "topRadius": 0.1, "angle": 0.38, "opacity": 0.22}},
                    {"type": "field", "params": {"kind": "wash", "opacity": 1.0, "params": {"count": 2, "radius": 0.6, "drift": 0.05, "opacity": 0.24}}},
                ], "story3d_params": {"rimLevel": 2.2}},
            )
        )

    blown = metrics.get("blown_specular_ratio") or 0.0
    if blown > t["blown_warn"]:
        worst_file, worst_val = _worst_frame(per_frame, "blown_specular_ratio")
        severe = blown > t["blown_veto"]
        tells.append(
            _tell(
                "blown_specular_highlights",
                "veto" if severe else "warn",
                (
                    "明度>%d 的死白像素占 %.1f%%（阈值 %.0f%%，veto 线 %.0f%%），最差 %s 达 %.1f%%；"
                    "大片高光区没有轮廓和釉面细节，只看到一块均匀白面——"
                    "judge/TELLS.md 的 light 条目：真实镜头的高光是小的、有形状的（灯芯、釉面反光），不是一块白饼。"
                    % (P_WHITE, blown * 100, t["blown_warn"] * 100, t["blown_veto"] * 100, worst_file or "-", (worst_val or 0) * 100)
                ),
                {"grade_params": {"bloom": 0.12, "saturate": 0.92}, "story3d_params": {"keyLevel": 1.0}, "actor_material": {"roughness": 0.45}},
            )
        )

    black = metrics.get("dead_black_ratio") or 0.0
    if black > t["black_warn"]:
        worst_file, worst_val = _worst_frame(per_frame, "dead_black_ratio")
        tells.append(
            _tell(
                "crushed_black_no_detail",
                "warn",
                (
                    "明度<%d 的死黑像素占 %.1f%%（阈值 %.0f%%），最差 %s 达 %.1f%%；"
                    "暗部没有细节也没有环境反光——"
                    "judge/CHECK.md：大片压成空黑，观众在该看出来处看不到东西。"
                    % (P_BLACK, black * 100, t["black_warn"] * 100, worst_file or "-", (worst_val or 0) * 100)
                ),
                {"story3d_params": {"rimLevel": 2.2, "hemiLevel": 0.6}, "add_layers": [{"type": "mist", "params": {"layers": 3, "y": 0.15, "height": 1.4, "opacity": 0.12}}]},
            )
        )

    ratio = metrics.get("edge_vs_center_sharpness_ratio")
    center_e = metrics.get("edge_sharpness_center") or 0.0
    if ratio is not None and center_e >= t["edge_center_floor"] and ratio < t["edge_ratio_warn"]:
        worst_file, worst_val = _worst_frame(per_frame, "edge_vs_center_sharpness_ratio", mode="min")
        tells.append(
            _tell(
                "edge_softness_or_focus_miss",
                "warn",
                (
                    "1:1 原尺寸裁块（中心 320x240、四角各 320x240，未缩放）：四角平均高频能量 %.2f，"
                    "中心 %.2f，边缘/中心比 %.2f（阈值 %.2f），最差 %s 仅 %.2f；"
                    "中心够锐而四周整体糊化，像只把主体对上了焦、四角被抹平——"
                    "judge/TILE.md 的分块审片口径与 judge/TELLS.md 的 lens 条目（焦点落错、四角失光）。"
                    % (
                        metrics.get("edge_sharpness_edges") or 0.0,
                        center_e,
                        ratio,
                        t["edge_ratio_warn"],
                        worst_file or "-",
                        worst_val if worst_val is not None else 0.0,
                    )
                ),
                {"camera_key_patch": {"fovDeltaDeg": -2, "pushInMeters": 0.3}, "bokeh_background_only": True},
            )
        )

    plastic = metrics.get("plastic_flat_surface_ratio") or 0.0
    if plastic > t["plastic_warn"]:
        worst_file, worst_val = _worst_frame(per_frame, "plastic_flat_surface_ratio")
        tells.append(
            _tell(
                "plastic_flat_surfaces",
                "info",
                (
                    "极低微纹理平坦块（块内平均绝对偏差<=%.1f）占全画幅 %.1f%%（阈值 %.0f%%），最差 %s 达 %.1f%%；"
                    "大片表面没有粗糙度、AO 与颗粒层次——"
                    "cards/lensfilm.md 的质感口径：细节在 100%% 下必须留得住，表面要有微凹凸与磨损。"
                    "暗调留白是合理审美，本项只作提示，不单独判 fail。"
                    % (
                        t["plastic_mad_max"],
                        plastic * 100,
                        t["plastic_warn"] * 100,
                        worst_file or "-",
                        (worst_val or 0) * 100,
                    )
                ),
                {"actor_material": {"roughness": 0.48}, "hud_params": {"post": True}, "add_layers": [{"type": "field", "params": {"kind": "halftone", "opacity": 0.06, "params": {"spacing": 18, "radius": 2}}}, {"type": "mist", "params": {"layers": 3, "opacity": 0.12}}]},
            )
        )

    cv = metrics.get("camera_speed_cv")
    intervals = metrics.get("camera_intervals") or 0
    if cv is not None and intervals >= t["camera_min_intervals"] and cv < t["camera_cv_max"]:
        speeds = metrics.get("camera_interval_speeds") or []
        tells.append(
            _tell(
                "mechanical_linear_camera",
                "warn",
                (
                    "timeline.camera 相邻关键帧段速 %d 段，速度变异系数 %.3f（阈值 %.2f，说明基本是一条匀速直线），"
                    "段速区间 %.4f~%.4f 单位/秒——没有任何缓入缓出；"
                    "cards/motion.md：手写匀速/正弦在一整颗镜头里读起来就是一架机器，而且会被量出来；"
                    "cards/frame.md：一个移动要有起、有因、有收，两端都该缓。"
                    % (
                        intervals,
                        cv,
                        t["camera_cv_max"],
                        min(speeds) if speeds else 0.0,
                        max(speeds) if speeds else 0.0,
                    )
                ),
                {"camera_key_track": {"strategy": "non_uniform_time_and_eased_pos_samples", "target_speed_cv_min": 0.15}},
            )
        )

    pale = metrics.get("pale_flat_contrast_ratio") or 0.0
    if pale > t["pale_warn"] and dead > t["pale_dead_bg_gate"]:
        tells.append(
            _tell(
                "pale_flat_lighting",
                "warn",
                (
                    "明度 p95-p5 只有 %.0f 级（不足 %.0f 即算层次发灰，发灰度 %.2f），且死背景占比 %.0f%% 已过 %.0f%%；"
                    "主体和背景挤在同一个亮层里，光没有方向、没有想法——"
                    "cards/light.md：主体要比周围亮 0.5~1 stop，暗部要有来处的补光，而不是整体一片平灰。"
                    % (
                        (metrics.get("luminance_p95") or 0) - (metrics.get("luminance_p05") or 0),
                        t["pale_flat_p_range"],
                        pale,
                        dead * 100,
                        t["pale_dead_bg_gate"] * 100,
                    )
                ),
                {"story3d_params": {"rimLevel": 3.0, "keyLevel": 1.0, "rimPos": [[0, [3.2, 2.2, -2.6]]], "keyPos": [[0, [-2.8, 2.4, 2.6]]]}, "add_layers": [{"type": "volumetric", "params": {"x": -2.2, "y": 5.0, "z": -1.6, "height": 7, "radius": 1.8, "topRadius": 0.1, "angle": 0.35, "opacity": 0.18}}]},
            )
        )

    order = {"veto": 0, "warn": 1, "info": 2}
    tells.sort(key=lambda it: order.get(it["severity"], 3))
    return tells


def _score(metrics, tells):
    t = THRESHOLDS
    score = 100.0
    dead = metrics.get("dead_background_ratio") or 0.0
    blown = metrics.get("blown_specular_ratio") or 0.0
    black = metrics.get("dead_black_ratio") or 0.0
    plastic = metrics.get("plastic_flat_surface_ratio") or 0.0
    ratio = metrics.get("edge_vs_center_sharpness_ratio")
    cv = metrics.get("camera_speed_cv")

    if dead > t["dead_background_veto"]:
        score -= 35
    elif dead > t["dead_background_warn"]:
        score -= 18
    if blown > t["blown_veto"]:
        score -= 30
    elif blown > t["blown_warn"]:
        score -= 12
    if black > t["black_warn"]:
        score -= 8
    if ratio is not None and ratio < t["edge_ratio_warn"]:
        score -= 10
    if plastic > t["plastic_warn"]:
        score -= 5
    if (metrics.get("pale_flat_contrast_ratio") or 0) > t["pale_warn"]:
        score -= 6
    if cv is not None and (metrics.get("camera_intervals") or 0) >= t["camera_min_intervals"] and cv < t["camera_cv_max"]:
        score -= 10
    return round(max(0.0, min(100.0, score)), 1)


def _summary_md(result, frame_paths, manifest_path=None):
    m = result["metrics"]
    tells = result["tells"]
    verdict = "PASS" if result["pass"] else "FAIL"
    lines = []
    lines.append("### 一眼假特征机检（Nano judge/cards 口径 · 纯像素）")
    lines.append("")
    lines.append(
        "**判定：%s**　score **%.1f**/100　帧数 %d%s"
        % (verdict, result["score"], len(frame_paths), ("　manifest: " + str(manifest_path)) if manifest_path else "")
    )
    lines.append("")
    lines.append("| 指标 | 值 | 口径 |")
    lines.append("| --- | --- | --- |")
    rows = [
        ("dead_background_ratio", "死背景/空展台占比", ">0.55 warn，>0.75 且 p90-p10<20 veto"),
        ("blown_specular_ratio", "死白 >248 占比", ">5% warn，>15% veto"),
        ("dead_black_ratio", "死黑 <8 占比", ">35% warn"),
        ("edge_vs_center_sharpness_ratio", "四角/中心 1:1 高频能量比", "<0.35 且中心够锐 → tell"),
        ("plastic_flat_surface_ratio", "极低微纹理平坦块占比", ">0.50 仅 info"),
        ("camera_speed_cv", "相机段速变异系数", "<0.08 且 >=4 段 → tell"),
        ("pale_flat_contrast_ratio", "发灰度（p95-p5 越窄越大）", ">0.50 且死背景>0.40 → warn"),
    ]
    for key, label, rule in rows:
        val = m.get(key)
        shown = "-" if val is None else ("%.4f" % val if isinstance(val, float) else str(val))
        lines.append("| %s | %s | %s |" % (label, shown, rule))
    lines.append(
        "| 明度 p05/p50/p95 | %.0f / %.0f / %.0f | p90-p10=%.0f |"
        % (
            m.get("luminance_p05") or 0,
            m.get("luminance_p50") or 0,
            m.get("luminance_p95") or 0,
            m.get("contrast_p90_p10") or 0,
        )
    )
    lines.append("")
    if tells:
        lines.append("#### 查出的假点（按严重度，veto 优先）")
        lines.append("")
        for i, tl in enumerate(tells, 1):
            lines.append("**%d. [%s] %s**（%s）" % (i, tl["severity"], tl["type"], tl["kind"]))
            lines.append("")
            lines.append("- 证据：%s" % tl["evidence"])
            lines.append("- 修改建议：%s" % tl["manifest_fix"])
            lines.append("- 依据：%s" % tl["source"])
            lines.append("")
    else:
        lines.append("未查出假点：六项像素指标均在阈值内。")
        lines.append("")
    if result.get("errors"):
        lines.append("读取失败帧：%d 张（见 report.errors）" % len(result["errors"]))
        lines.append("")
    return "\n".join(lines)


def analyze_frames_for_tells(frame_paths, manifest=None, max_frames=None):
    """主入口：对一组帧做「一眼假」机检，可附带 manifest 一起查运镜。"""
    paths = [str(p) for p in (frame_paths or [])]
    if max_frames:
        paths = paths[: int(max_frames)]

    per_frame = []
    errors = []
    for p in paths:
        try:
            per_frame.append((p, analyze_frame_metrics(p)))
        except Exception as exc:                     # 单帧坏掉不拖垮整批
            errors.append({"frame": p, "error": "%s: %s" % (type(exc).__name__, exc)})

    if not per_frame:
        return {
            "schema": "tells_gate/visual_tells@1",
            "pass": False,
            "score": 0.0,
            "metrics": {},
            "tells": [],
            "frames": [],
            "errors": errors,
            "summary_md": "### 一眼假特征机检\n\n没有可分析的帧（frame_paths 为空或全部读取失败），判定 FAIL。",
        }

    metrics = _aggregate(per_frame)
    metrics.update(camera_motion_metrics(manifest))
    tells = _build_tells(metrics, per_frame)
    passed = not any(tl["severity"] == "veto" for tl in tells)

    result = {
        "schema": "tells_gate/visual_tells@1",
        "pass": passed,
        "score": _score(metrics, tells),
        "metrics": metrics,
        "tells": tells,
        "frames": [m for (_, m) in per_frame],
        "errors": errors,
    }
    result["summary_md"] = _summary_md(result, paths)
    return result


# ---------------------------------------------------------------- CLI
def _collect_frames(frames_dir, limit=None, exts=(".jpg", ".jpeg", ".png", ".bmp")):
    names = sorted(n for n in os.listdir(frames_dir) if os.path.splitext(n)[1].lower() in exts)
    if limit:
        names = names[: int(limit)]
    return [os.path.join(frames_dir, n) for n in names]


def main(argv=None):
    ap = argparse.ArgumentParser(description="Nano Code2Video「一眼假」特征本地自动探测器（纯 PIL）")
    ap.add_argument("--frames-dir", required=True, help="待检帧目录（只读）")
    ap.add_argument("--manifest", default=None, help="FF manifest json（用于运镜匀速检查）")
    ap.add_argument("--out", required=True, help="报告 json 输出路径")
    ap.add_argument("--md", default=None, help="报告 md 输出路径（缺省与 --out 同名 .md）")
    ap.add_argument("--limit", type=int, default=None, help="最多分析多少张帧（缺省全部）")
    args = ap.parse_args(argv)

    frames = _collect_frames(args.frames_dir, args.limit)
    manifest = None
    if args.manifest:
        with open(args.manifest, "r", encoding="utf-8") as fh:
            manifest = json.load(fh)

    result = analyze_frames_for_tells(frames, manifest)
    result["generated_at"] = datetime.now().isoformat(timespec="seconds")
    result["frames_dir"] = os.path.abspath(args.frames_dir)
    result["manifest_path"] = os.path.abspath(args.manifest) if args.manifest else None
    result["summary_md"] = _summary_md(result, frames, args.manifest)

    out_path = os.path.abspath(args.out)
    os.makedirs(os.path.dirname(out_path) or ".", exist_ok=True)
    with open(out_path, "w", encoding="utf-8") as fh:
        json.dump(result, fh, ensure_ascii=False, indent=2)

    md_path = os.path.abspath(args.md) if args.md else os.path.splitext(out_path)[0] + ".md"
    with open(md_path, "w", encoding="utf-8") as fh:
        fh.write(result["summary_md"])

    print(
        json.dumps(
            {
                "pass": result["pass"],
                "score": result["score"],
                "frames": len(frames),
                "tells": [tl["type"] for tl in result["tells"]],
                "report": out_path,
                "report_md": md_path,
            },
            ensure_ascii=False,
        )
    )
    return 0 if result["pass"] else 1


if __name__ == "__main__":
    sys.exit(main())
