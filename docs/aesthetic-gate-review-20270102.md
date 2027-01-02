# 审美门禁 · 阈值独立复核（WB 2027-01-02）

> 只读复核，不改任何阈值。配套测试：`tools/test_aesthetic_gate_review.mjs`（7 项，已纳入 `test_all.mjs`）。
> 复核对象：`tools/audit_contrast.mjs` / `tools/audit_layout.mjs` / `engine/modules/audit.js`（帧级）/ `engine/modules/composition.js`（构图）/ `engine/player.js`（文本对比度）/ `tools/audit_shots.mjs`（镜头卡）。

## 1. 阈值清单（当前实测值，全部被测试锁死）

| 门禁 | 项 | 值 | 位置 |
|---|---|---|---|
| 对比度 | 正文 | **4.5:1**（WCAG AA） | `contrast.js` TEXT_AA |
| 对比度 | 大字 | **3:1** | TEXT_LARGE_AA |
| 对比度 | 图形/系列 | **3:1** | GRAPHIC_AA |
| 对比度 | 分类色互斥 | **1.25:1** | CATEGORICAL_MIN |
| 排版 | 正文最小字号 | 16px | TYPOGRAPHY_RULES.minBodyPx |
| 排版 | 中文行高 | 1.6 | cjkLineHeightMin |
| 排版 | 单行汉字上限 | **40 字** | cjkMaxCharsPerLine |
| 构图 | 竖屏主体中心 y 安全带 | 0.28 ~ 0.52 | COMPOSITION_RULES.safeBand* |
| 构图 | 三分点容差 | x 8% / y 10%；对称中轴 ±5% | thirdTolerance* / symmetryTolerance |
| 构图 | 头顶留白带 | 8% ~ 45% | minHeadroom / maxHeadroom |
| 构图 | 主体占画面 | ≤ 60%（下界 1%） | LAYOUT_RULES.maxDominantRatio |
| 构图 | 留白 | ≥ 40% | LAYOUT_RULES.minWhitespaceRatio |
| 构图 | 视线通道 | ≥ 15% 短边 | COMPOSITION_RULES.minScanRatio |
| 帧像素 | 死黑 | ≤ 18% | audit.js evaluateMetrics |
| 帧像素 | 过曝纯白 | ≤ 6% | 同上 |
| 帧像素 | 高饱和 | ≤ 12% | 同上 |
| 帧像素 | 明度层次 | p90−p10 ≥ 24 | 同上 |
| 文本（帧级） | 对比度 | 字盒 h≥24 → 3:1，否则 4.5:1 | player.js `__auditFrame` |
| 镜头卡 | 单行字幕 | ≤ 18 字 / 镜 ≤ 2 行 | audit_shots.mjs LINE_MAX / LINES_MAX |

## 2. 真实片基线（11 部 `codefilm/*/film.manifest.json`，2027-01-02 实测）

- `audit_layout.mjs`：**11/11 通过**（0 问题）。
- `audit_contrast.mjs`：**11/11 ok=true**，`advisory` 45~93 条（全是色板交叉组合提示，不拦）。
- 其中 **declaredPairs=0 的 5 部**：cad-demo、cad-demo-remix、case-launch、case-swiss、labor_shot_lab（advisory 各 46 条）；声明对 >0 的 6 部：data(11)、dawn(4)、dunhuang(8)、rain(11)、v5(11)、winter(11)。

## 3. 复核结论（按风险排序）

### 3.1 【中风险】对比度门禁只对「声明对」硬性生效，5/11 片等于空转
`auditContrast()` 的 `failures` 只来自 `manifest.contrast.pairs`（`audit_contrast.mjs:175-192`），未声明的 200+ 组交叉配对全部归入 `advisory`。实测 5/11 部片 `declaredPairs=0` → 输出 `OK`，但 `advisory` 仍 46 条。**建议**：①`manifest` 校验强制每片至少声明正文/大字/图形各 ≥1 对；或 ②在 audit 里把 `advisory` 中「实际出现在 timeline/captions 用到的 ink×surface」提升为硬性。复核测试已锁住该行为（加一个明显失败对 void/panel=1.06:1 门禁即变红）。

### 3.2 【低-中风险】两套字幕长度上限不一致：layout 40 字 vs audit_shots 18 字
`TYPOGRAPHY_RULES.cjkMaxCharsPerLine = 40`，`audit_shots.mjs LINE_MAX = 18 / LINES_MAX = 2`。同一句字幕走 `timeline.cues` 可过 40 字，但写成 shots[].captions 扇 18 字即挂——两个门禁口径不统一（被测试锁住差值）。**建议**统一成同一常量来源（如都从 tokens.js 引 `CJK_CAPTION_MAX`），或明确「cue 可 40（旁白字幕），卡片行限 18」并在 docs 写明。当前 vessel_reel 生成的 cue 都 ≤13 字，暂时不痛。

### 3.3 【低-中风险】「大字 3:1」判据用的是实测字盒高，不是字号
`player.js:380`：`(b.h >= 24) ? 3 : 4.5`，而 `b.h = actualBoundingBoxAscent + actualBoundingBoxDescent`（`player.js:186-190`，中文实测约 0.88~1.0×字号）。即 24px 字号往往测得 h≈22~24，可能落到 4.5:1 档。**结论**：方向上偏严（更安全），不是 bug；但「24px→3:1」的文案与实际行为有偏差。**建议**：若想真对齐 WCAG large text，可改为读 `fontSize`（ctx.font 已解析），或把阈值写进注释说明「按字盒高」。

### 3.4 【低风险】`visualGate.minRange` 是死参数
`tools/vessel_reel.mjs:313` 传了 `visualGate: { deadBlack: 0.24, blownWhite: 0.08, highSat: 0.34, minRange: 24 }`，但 `evaluateMetrics()` 只认 deadBlack/blownWhite/highSat，层次阈值硬编码 24，`minRange` 永远不被读（若读入，也不生效）。另：vessel_reel 把三个像素上限放宽（0.24/0.08/0.34 vs 家规 0.18/0.06/0.12）——3D PBR 亮面多，高饱和放宽 2.8× 合理但要有依据，建议 docs 注明理由或收敛到 0.20。
**建议**：`evaluateMetrics` 支持 `limits.minRange`（默认 24）；vessel_reel 的 visualGate 写明是「3D 产线放宽」。

### 3.5 【信息】构图阈值偏「竖屏」：横向 h 格式跳过 upperMiddle 检查
`evaluateComposition` 的 `safeBand 0.28–0.52` 只对 `format==='v'` 生效；横向片只查三分点/头留白/占比/留白。属设计选择，不算 bug，但横向片的安全区门禁弱一档，建议在 docs 写明。

## 4. 测试（已入 test_all）

`tools/test_aesthetic_gate_review.mjs`：7 项 —— 阈值数字锁、帧级像素四条边界、构图竖屏安全带/三分点/对称、11 片真实基线全过、声明对为空时门禁通过+加失败对变红、两套字幕上限差值锁、player.js 大字判据存在性。

## 5. 修复落地（WB 2027-01-02，经豆包授权）

| 发现 | 修复 | 文件 |
|---|---|---|
| 3.1 对比度门禁 declaredPairs=0 空转 | `auditContrast` 在 manifest 未声明 `contrast.pairs` 时回落 `defaultContrastPairs(palette)`（ink/dim/amber/line 压 void/panel 等，按调色板实际存在的 token 动态取），结果新增 `declaredSource: 'manifest' \| 'default_fallback'`，CLI 打印通知 | `tools/audit_contrast.mjs` |
| 3.2 字幕 40 字 vs 18 字两套上限 | `TYPOGRAPHY_RULES.cjkMaxCharsPerLine` 40 → **18**（layout 门禁随之收紧）；`audit_shots.mjs` `LINE_MAX` 改为读同一常量（单一来源） | `skills/.../tokens.js`、`tools/audit_shots.mjs` |
| 3.4 `visualGate.minRange` 死参数 + 上限过宽 | `evaluateMetrics` 真读 `limits.minRange`（默认 24）；`vessel_reel.mjs` visualGate 上限收拢：deadBlack 0.24→0.20、highSat 0.34→0.20（blownWhite 0.08、minRange 24 不变） | `engine/modules/audit.js`、`tools/vessel_reel.mjs` |

- 复核测试同步更新：`tools/test_aesthetic_gate_review.mjs` 7 项（含 default_fallback 断言、minRange 生效断言、统一 18 字断言）。
- 回归：`node tools/test_all.mjs` 9/9 通过；11 片 in-repo 基线仍全过（cues 最长 18 = dawn，正好卡线通过）。
