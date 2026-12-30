# 案例库：别从零想风格，先来这儿挑

整理：2026-12-30 ｜ 入口：`cases/` ｜ 索引器：`tools/case_library.mjs`

## 为什么有它

之前做「新母版 / 新美术风格」（C 档）、「新题材新素材」（D 档）要烧整段对话去翻资料、想配方。
现在**别人做好的、可商用的成品案例**已经按原样入库：39 个案例 + 163 条风格目录，一条命令查得到主色、字体、出处、协议。

## 库里有什么

| 来源 | 协议 | 入库 commit | 数量 | 入库路径 | 能拿来干嘛 |
|---|---|---|---|---|---|
| [nexu-io/html-video](https://github.com/nexu-io/html-video) ★5,088 | Apache-2.0 | `016f888f1947` | **23 个成品模板** | `cases/html-video/<id>/`（yaml 元数据 + 源码 index.html + poster.svg + SKILL/example；预览 png 被 `.gitignore` 的 `*.png` 忽略，只在本地） | 每个模板带 `template.html-video.yaml`（id、描述、tags、场景）+ 可直接看的源码，抽配色/版式/节奏 |
| [artemnovitckii/claude-animation-skills](https://github.com/artemnovitckii/claude-animation-skills) ★4,568 | MIT | `e225238a715e` | **16 个风格配方** | `cases/claude-styles/<id>/`（`SKILL.md` 配方 + `template.html` 样例） | anthropic / vox / kurzgesagt / dan-koe / ps2 / sims / roblox / minecraft / low-poly / stick-figure / map-route / graph / breakdown / minimalistic-graphics / zach-3d-films / zach-d-films |
| [lumtekvn/lumreels](https://github.com/lumtekvn/lumreels) ★1,058 | MIT | `7d85351cccb8` | **163 条竖屏风格目录** | `cases/lumreels/catalog.json` | 选题索引：id / 名称 / 体裁 / 技法（shader·svg·dom）/ 难度 / 是否口播 |

归属声明与使用边界：`cases/ATTRIBUTION.md`；来源与 commit 锚点：`cases/sources.json`。

## 怎么用（三步，不烧积分）

```bash
node tools/case_library.mjs --list          # 39 案例表：id / 标题 / 主色 / tags
node tools/case_library.mjs --check         # 质量门：协议/归属/文件完整性
cat cases/html-video/frame-swiss-grid/template.html-video.yaml   # 读配方
cat cases/claude-styles/vox/SKILL.md        # 读风格配方
```

1. **挑**：`--list` 里按主色和 tags 选（如 `swiss Grid #F2F2F2`、`vox #B9AD98`、`kurzgesagt #3CF2A0`）。
2. **抽**：只抽配方（配色 / 字体 / 构图 / 节奏 / 技法），改写成我们的 token 或母版。
3. **锁**：新母版进 `tools/shot_templates.mjs` 的 `MASTERS`，在注释里写 `案例来源：<repo> templates/<id>（<license>，commit <sha>）`，生成样例 `codefilm/templates/<id>.manifest.json`，`node tools/ff.mjs build --manifest codefilm/templates/<id>.manifest.json` **六项体检全 PASS 才算数**。

## 已转化的样例（就 1 个，宁缺毋滥）

| 母版 | 案例来源 | 抽了什么 | 体检 |
|---|---|---|---|
| `swiss-grid` | html-video `frame-swiss-grid` | 72px 细网格 + 无衬线大数字 + 单一强调色 | `VISUAL OK · 6/6 帧通过`，报告 `reports/swiss-grid/report.md`，样例 `codefilm/templates/swiss-grid.manifest.json` |

已知落差（老实写）：原案例是浅底 `#F2F2F2`，我们的**纯 2D 图层没有「铺满画布的浅色底」**（浅底靠 `scene3d` 的 `scene.background` 出）；
试过 `paper` / `dawn` 色板在无 3D 图层时画面是黑底（`paper` 还被 layout 检查器判 `line-height 1.4 < 1.6`），所以 `swiss-grid` 先落成**暗底白网格版**。
浅底版要等一个 `backdrop` 图层，别硬改。

## 质量标准（什么叫「够格」，对标顶级模型产出）

两道门，缺一不算数：

**入库门**（`tools/case_library.mjs --check`，机器强制）
- 商业友好协议：Apache-2.0 / MIT / BSD / CC0；`NOASSERTION`、非商用（NC）一律不进。
- 每条必须有 `sourceUrl`、入库 commit、`LICENSE` 原件、非空文件与摘要；缺任何一项 CHECK FAIL（退出码 1）。
- 归属写进 `cases/ATTRIBUTION.md`；不搬对方商标/字体/音频。

**成品门**（`node tools/ff.mjs build`，阻断式）
- manifest / style / shots / layout / visual（像素+文字门禁 6/6 帧）/ media 全 PASS，报告落 `reports/<id>/report.md`。
- 没过 → 只当参考，不进 `MASTERS`、不算成片。

## 待转化（下一批候选，按性价比）

- `html-video/frame-data-chart-nyt`（NYT 柱图：`#1A1A1A #A91D1D #F7F5EE`）→ 我们的 `data` bars 层已具备，只差配色 token
- `html-video/frame-vignelli`（`#FFFFFF #1A1A1A #CC0000`）→ 与 `paper-big-title` 同族
- `claude-styles/kurzgesagt` / `vox` → 需要圆角扁平矢量/纸拼贴素材，我们只有程序化图元，暂不够
- `cases/lumreels/catalog.json` 里有 163 条选题，还没挑出可做的
