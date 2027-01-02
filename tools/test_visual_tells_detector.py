# -*- coding: utf-8 -*-
"""test_visual_tells_detector.py — 一眼假特征探测器 pytest（纯 PIL 合成图，不渲染视频）

覆盖 TASK_SPEC 要求的 6 项 + 两条口径保护：
1  纯死黑背景 + 小亮块 → dead_background_ratio 高
2  大片纯白过曝 → 过曝 tell（veto）
3  中心清晰 / 四角高斯模糊 → edge_softness_or_focus_miss
4  丰富明暗层次纹理 → 不触发硬 fail
5  匀速 camera manifest → mechanical_linear_camera 且 manifest_fix 含缓动建议
6  每条 tell 的 manifest_fix 非空
7  暗调但有层次的镜头不被饿杀（不 veto）
8  运镜有缓动（段速差异大）不误报
"""

import json
import os

import pytest
from PIL import Image, ImageDraw

import visual_tells_detector as vtd

HERE = os.path.dirname(os.path.abspath(__file__))


# ---------------------------------------------------------------- 合成图工具
def _noise_layer(size, amplitude=26, base=128, seed=7):
    """确定性伪噪声纹理层（线性同余，不依赖 numpy/random 版本差异）。"""
    w, h = size
    img = Image.new("L", (w, h))
    px = img.load()
    state = seed
    for y in range(h):
        for x in range(w):
            state = (1103515245 * state + 12345) & 0x7FFFFFFF
            v = base + int(amplitude * ((state % 2001) / 1000.0 - 1.0))
            px[x, y] = max(0, min(255, v))
    return img


def _save(img, name):
    path = os.path.join(HERE, name)
    img.convert("RGB").save(path, quality=95)
    return path


@pytest.fixture(scope="module")
def dead_bg_frame():
    """纯死黑背景（明度 10）+ 中央小块亮器物。"""
    img = Image.new("L", (640, 480), 10)
    d = ImageDraw.Draw(img)
    d.ellipse((270, 180, 370, 320), fill=205)
    return _save(img, "tt_dead_bg.png")


@pytest.fixture(scope="module")
def blown_frame():
    """大片纯白（>15% 画面）过曝，旁边放点纹理避免判死背景。"""
    img = _noise_layer((640, 480), amplitude=40, base=120)
    d = ImageDraw.Draw(img)
    d.rectangle((40, 60, 600, 260), fill=255)      # 约 46% 画面烧成死白
    return _save(img, "tt_blown.png")


@pytest.fixture(scope="module")
def blurred_corner_frame():
    """中心清晰纹理，四角刻意高斯模糊。"""
    sharp = _noise_layer((640, 480), amplitude=70, base=128, seed=13)
    blurred = sharp.filter(__import__("PIL.ImageFilter", fromlist=["ImageFilter"]).GaussianBlur(7))
    img = blurred.copy()
    img.paste(sharp.crop((112, 84, 528, 396)), (112, 84))   # 中心 65% 保留清晰
    return _save(img, "tt_blurred_corners.png")


@pytest.fixture(scope="module")
def rich_frame():
    """丰富明暗层次：斜向渐变 + 噪声 + 高低光结构（不该被判一眼假）。"""
    img = Image.new("L", (640, 480))
    px = img.load()
    state = 991
    for y in range(480):
        for x in range(640):
            state = (1103515245 * state + 12345) & 0x7FFFFFFF
            grad = 34 + int(150 * (x / 640.0)) + int(60 * (y / 480.0))
            noise = int(20 * ((state % 2001) / 1000.0 - 1.0))
            px[x, y] = max(0, min(238, grad + noise))
    d = ImageDraw.Draw(img)
    d.ellipse((210, 140, 430, 340), outline=232, width=6)   # 主体轮廓（不烧白）
    d.line((60, 420, 580, 400), fill=210, width=4)
    return _save(img, "tt_rich_tonal.png")


@pytest.fixture(scope="module")
def dark_art_frame():
    """暗调但有层次（贴地雾 + 边缘光）：艺术镜头，不许被 veto。"""
    img = Image.new("L", (640, 480))
    px = img.load()
    state = 4242
    for y in range(480):
        for x in range(640):
            state = (1103515245 * state + 12345) & 0x7FFFFFFF
            ground = 18 + int(46 * (y / 480.0) ** 1.6)        # 地面由暗到亮的雾梯度
            noise = int(14 * ((state % 2001) / 1000.0 - 1.0))
            px[x, y] = max(0, min(200, ground + noise))
    d = ImageDraw.Draw(img)
    d.ellipse((260, 150, 400, 330), outline=190, width=5)     # 主体轮廓光
    d.rectangle((292, 330, 372, 344), fill=120)               # 贴地接触影（FLOOR.md）
    return _save(img, "tt_dark_art.png")


def _linear_camera_manifest(equal_speed=True):
    keys = []
    for i in range(6):
        x = 0.1 * i if equal_speed else 0.010 * i ** 3     # 后一种带明显缓入
        keys.append({"t": float(i), "pos": [x, 1.0, 3.0], "look": [0.0, 0.7, 0.0], "fov": 30})
    return {"schema": "functionforge/film@2", "timeline": {"camera": keys}}


# ---------------------------------------------------------------- 1) 死背景
def test_dead_void_background_flagged(dead_bg_frame):
    res = vtd.analyze_frames_for_tells([dead_bg_frame])
    assert res["metrics"]["dead_background_ratio"] > 0.55, res["metrics"]
    types = [t["type"] for t in res["tells"]]
    assert "dead_void_background" in types
    assert res["pass"] is False          # 死黑+无层次，属于 TASK_SPEC 允许的硬 fail


# ---------------------------------------------------------------- 2) 过曝
def test_blown_highlights_flagged(blown_frame):
    res = vtd.analyze_frames_for_tells([blown_frame])
    assert res["metrics"]["blown_specular_ratio"] > 0.05, res["metrics"]
    tell = next(t for t in res["tells"] if t["type"] == "blown_specular_highlights")
    assert tell["severity"] == "veto"
    assert res["pass"] is False


# ---------------------------------------------------------------- 3) 四角糊化
def test_edge_softness_detected(blurred_corner_frame):
    res = vtd.analyze_frames_for_tells([blurred_corner_frame])
    m = res["metrics"]
    assert m["edge_vs_center_sharpness_ratio"] < vtd.THRESHOLDS["edge_ratio_warn"], m
    types = [t["type"] for t in res["tells"]]
    assert "edge_softness_or_focus_miss" in types
    # 只该是 warn，不作 veto（审美不杀）
    tell = next(t for t in res["tells"] if t["type"] == "edge_softness_or_focus_miss")
    assert tell["severity"] == "warn"


# ---------------------------------------------------------------- 4) 不误杀
def test_rich_tonal_texture_passes(rich_frame):
    res = vtd.analyze_frames_for_tells([rich_frame])
    assert res["pass"] is True, res["tells"]
    assert not any(t["severity"] == "veto" for t in res["tells"])
    assert res["score"] >= 60.0


# ---------------------------------------------------------------- 5) 匀速运镜
def test_mechanical_linear_camera_flagged(rich_frame):
    res = vtd.analyze_frames_for_tells([rich_frame], _linear_camera_manifest(equal_speed=True))
    assert res["metrics"]["camera_intervals"] >= 4
    assert res["metrics"]["camera_speed_cv"] < vtd.THRESHOLDS["camera_cv_max"]
    tell = next(t for t in res["tells"] if t["type"] == "mechanical_linear_camera")
    assert "easeInOut" in tell["manifest_fix"]
    assert "关键帧" in tell["manifest_fix"]


# ---------------------------------------------------------------- 6) 每条 tell 的修复建议非空
def test_every_tell_has_manifest_fix(dead_bg_frame, blown_frame, blurred_corner_frame):
    res = vtd.analyze_frames_for_tells([dead_bg_frame, blown_frame, blurred_corner_frame], _linear_camera_manifest())
    assert res["tells"], "三张问题帧应至少查出一个假点"
    for tell in res["tells"]:
        assert set(["type", "severity", "evidence", "manifest_fix"]).issubset(tell.keys())
        assert isinstance(tell["manifest_fix"], str) and len(tell["manifest_fix"].strip()) > 20
        assert isinstance(tell["evidence"], str) and len(tell["evidence"].strip()) > 10
        assert tell["severity"] in ("veto", "warn", "info")
        assert tell["kind"] in ("surface", "wear", "density", "light", "lens", "motion", "geometry", "density/light")


# ---------------------------------------------------------------- 7) 暗调艺术镜头不被饿杀
def test_dark_art_shot_not_vetoed(dark_art_frame):
    res = vtd.analyze_frames_for_tells([dark_art_frame])
    vetoes = [t["type"] for t in res["tells"] if t["severity"] == "veto"]
    assert vetoes == [], res["tells"]
    assert res["pass"] is True


# ---------------------------------------------------------------- 8) 缓动运镜不误报
def test_eased_camera_not_flagged_as_mechanical(rich_frame):
    res = vtd.analyze_frames_for_tells([rich_frame], _linear_camera_manifest(equal_speed=False))
    assert res["metrics"]["camera_intervals"] >= 4
    assert res["metrics"]["camera_speed_cv"] > vtd.THRESHOLDS["camera_cv_max"]
    assert "mechanical_linear_camera" not in [t["type"] for t in res["tells"]]


# ---------------------------------------------------------------- 9) plastic 项单独不判 fail
def test_plastic_flat_never_alone_fails():
    """纯平灰面（无死背景、无死白）只该出 info，不能单独把 pass 判 False。"""
    img = Image.new("L", (640, 480), 150)
    d = ImageDraw.Draw(img)
    d.rectangle((0, 300, 640, 480), fill=90)          # 一块暗地，制造明度层次
    path = _save(img, "tt_flat_plastic.png")
    res = vtd.analyze_frames_for_tells([path])
    assert res["metrics"]["plastic_flat_surface_ratio"] > vtd.THRESHOLDS["plastic_warn"]
    plastic_tells = [t for t in res["tells"] if t["type"] == "plastic_flat_surfaces"]
    assert plastic_tells and plastic_tells[0]["severity"] == "info"
    assert res["pass"] is True


# ---------------------------------------------------------------- 10) 报告结构 & CLI
def test_report_shape_and_cli(rich_frame, tmp_path):
    frames_dir = tmp_path / "frames"
    frames_dir.mkdir()
    Image.open(rich_frame).save(str(frames_dir / "f_00000.jpg"), quality=92)
    Image.open(rich_frame).save(str(frames_dir / "f_00001.jpg"), quality=92)

    out_json = tmp_path / "report.json"
    code = vtd.main(["--frames-dir", str(frames_dir), "--out", str(out_json), "--limit", "2"])
    assert out_json.exists()
    data = json.loads(out_json.read_text(encoding="utf-8"))
    for key in ("pass", "score", "metrics", "tells", "summary_md"):
        assert key in data
    assert data["summary_md"].startswith("###")
    assert len(data["frames"]) == 2
    assert code in (0, 1)

    md = out_json.with_suffix(".md")
    assert md.exists() and "一眼假特征机检" in md.read_text(encoding="utf-8")


def test_empty_frames_is_fail_not_crash():
    res = vtd.analyze_frames_for_tells([])
    assert res["pass"] is False and res["tells"] == []
    assert "没有可分析的帧" in res["summary_md"]


# ---------------------------------------------------------------- 追加：所有 manifest_patch 图层参数 100% 命中真实源码字段白名单
def test_manifest_patch_params_match_real_engine_whitelist(dead_bg_frame, blown_frame, blurred_corner_frame):
    res = vtd.analyze_frames_for_tells([dead_bg_frame, blown_frame, blurred_corner_frame], _linear_camera_manifest())
    assert res["tells"]
    mist_keys = {"layers", "width", "depth", "height", "y", "opacity", "seed", "color", "startAt", "endAt"}
    vol_keys = {"color", "height", "radius", "topRadius", "angle", "opacity", "x", "y", "z", "startAt", "endAt"}
    wash_inner_keys = {"count", "radius", "drift", "opacity", "seed", "blend", "color"}
    ht_inner_keys = {"spacing", "radius", "angle", "color", "seed"}
    story_keys = {"rimLevel", "keyLevel", "hemiLevel", "rimPos", "keyPos"}
    grade_keys = {"saturate", "bloom"}

    for tell in res["tells"]:
        p = tell.get("manifest_patch") or {}
        for lay in p.get("add_layers", []):
            lt = lay["type"]
            lp = lay["params"]
            if lt == "mist":
                assert set(lp.keys()).issubset(mist_keys), f"bad mist keys: {set(lp.keys()) - mist_keys}"
            elif lt == "volumetric":
                assert set(lp.keys()).issubset(vol_keys), f"bad vol keys: {set(lp.keys()) - vol_keys}"
            elif lt == "field":
                if lp.get("kind") == "wash":
                    assert set(lp.keys()).issubset({"kind", "opacity", "params", "color"})
                    assert set(lp.get("params", {}).keys()).issubset(wash_inner_keys)
                elif lp.get("kind") == "halftone":
                    assert set(lp.keys()).issubset({"kind", "opacity", "params", "color"})
                    assert set(lp.get("params", {}).keys()).issubset(ht_inner_keys)
                else:
                    raise AssertionError(f"unexpected field kind: {lp.get('kind')}")
        assert set((p.get("story3d_params") or {}).keys()).issubset(story_keys)
        assert set((p.get("grade_params") or {}).keys()).issubset(grade_keys)
