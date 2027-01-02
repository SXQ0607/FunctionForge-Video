# -*- coding: utf-8 -*-
"""local_neural_voice 纯逻辑测试（秒过，不加载 GPU 模型）。"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import local_neural_voice as lnv


def test_selftest_passes():
    assert lnv.selftest() is True


def test_style_templates_prevent_slow_speech():
    for name in ("craft_story", "casual_chat", "curious_highlight", "warm_share"):
        s = lnv.build_segments(["先看整体，瓶身往下收。"], style=name, polish=False)[0]
        assert "每分钟" in s["instruct"]
        assert s["expected_duration_sec"] < 5.0


def test_polish_does_not_duplicate_colloquial_prefix():
    txt = "来，咱们先看这个瓶子吧，你看它多稳。"
    assert lnv.polish_spoken_text(txt) == txt
    txt2 = "先看整体，它的肚子往下坠。"
    out = lnv.polish_spoken_text(txt2)
    assert out.startswith("来，咱们先看整体")


def test_build_segments_accepts_multiline_string():
    segs = lnv.build_segments("第一句。\n\n第二句。", style="warm_share", polish=False)
    assert len(segs) == 2 and segs[0]["speaker"] == "Serena"


def test_unknown_style_raises():
    try:
        lnv.build_segments(["你好"], style="non_exist_style")
        assert False, "should raise"
    except ValueError:
        pass


def test_align_chars_to_words_matches_narration_schema():
    ws = lnv.align_chars_to_words("你看这瓶子。", 1.0, 1.2)
    assert len(ws) == 6
    assert ws[0]["ch"] == "你" and ws[0]["t"] >= 1.0
    assert all("ch" in w and "t" in w and "span" in w for w in ws)


def test_apply_feedback_speeds_up_slow_speech():
    r = lnv.apply_feedback_adjustment("craft_story", "太拖了，说话慢吞吞的说快点")
    assert r["chars_per_sec_override"] is not None and r["chars_per_sec_override"] > 5.0
    assert "每分钟约310字" in r["instruct"] or "每分钟约300字" in r["instruct"]


def test_apply_feedback_switches_to_female_speaker():
    r = lnv.apply_feedback_adjustment("craft_story", "换个女声，还是太正经了")
    assert r["speaker"] == "Serena" and "女声" in r["instruct"]
