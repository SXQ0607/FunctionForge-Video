# 出片体检报告 · 函数锻造 · 雪原沙盘

- 片子：winter-01
- 色板/画幅：night / v
- 结论：**不通过，先修**
- 时间：2026-12-28T16:48:01.589Z

| 检查项 | 结果 | 说明 |
|---|---|---|
| manifest | ❌ | } |
| style | ✅ | 风格合规：通过（0 条提示） |
| shots | ❌ | FAIL  shot w1 (雪原) - art parameter CAMERA_KEYS is not read by the film source / FAIL  shot w2 (路线推进) - art parameter uProgress is not read by the film source / 2 处问题 |
| media | ⏭️ | 还没有成片（codefilm\winter\函数锻造_雪原_10秒.mp4），先跑 ff build |

## 失败详情

### manifest

      "errors": [
        "scene: part bed wants role frost, which palette night does not have",
        "scene: part terrace_low wants role terraceSnow, which palette night does not have",
        "scene: part terrace_mid wants role terraceSnow, which palette night does not have",
        "scene: part terrace_ridge wants role terraceSnow, which palette night does not have",
        "scene: part terrace_peak wants role terraceSnow, which palette night does not have",
        "scene: part terrace_east wants role terraceSnow, which palette night does not have",
        "scene: part terrace_east_peak wants role terraceSnow, which palette night does not have",
        "scene: part chips wants role frost, which palette night does not have"
      ],
      "warnings": []
    }

### shots

    FAIL  shot w1 (雪原) - art parameter CAMERA_KEYS is not read by the film source
    FAIL  shot w2 (路线推进) - art parameter uProgress is not read by the film source
    2 处问题
