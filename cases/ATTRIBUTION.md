# 案例库归属声明（ATTRIBUTION）

`cases/` 里是**别人做好的、可商用的成品案例**，原样入库，供 FunctionForge Video 的母版 / 色调 / 版式选型做参考。
**没有一行是我们的原创**；我们的原创在 `engine/`、`tools/`、`codefilm/`。每个来源都保留了原始 LICENSE 与 commit 锚点，详见 `cases/sources.json`。

| 来源 | 仓库 | 协议 | 入库 commit | 入库内容 |
|---|---|---|---|---|
| html-video | [nexu-io/html-video](https://github.com/nexu-io/html-video) | Apache-2.0 | `016f888f1947`（2026-12-23） | `cases/html-video/<id>/`：24 个模板的 `template.html-video.yaml`（id/描述/标签/license 元数据）+ 源码 `index.html` + 预览图；`LICENSE`、`NOTICE.md` 原样保留 |
| claude-styles | [artemnovitckii/claude-animation-skills](https://github.com/artemnovitckii/claude-animation-skills) | MIT | `e225238a715e`（2026-12-14） | `cases/claude-styles/<id>/`：16 个风格（anthropic / vox / kurzgesagt / dan-koe / ps2 / sims / roblox / minecraft / low-poly / stick-figure / map-route / graph / breakdown / minimalistic-graphics / zach-3d-films / zach-d-films）的 `SKILL.md`（配方）与 `template.html`（样例）；`LICENSE` 原样保留 |
| lumreels | [lumtekvn/lumreels](https://github.com/lumtekvn/lumreels) | MIT | `7d85351cccb8`（2026-12-30） | `cases/lumreels/catalog.json`：163 条竖屏风格目录（名称/体裁/技法/难度）；`LICENSE` 原样保留 |

## 使用边界（写死，别踩）

1. 这些案例只做**参考与选型**：抽配方（配色/字体/构图/节奏）改写成我们自己的 manifest / token，**不把对方代码直接塞进渲染链路**。
2. 原样派生时保留归属：在对应 manifest 或文档里写明「案例来源：<repo>@<commit>（<license>）」。
3. 不搬运对方的商标、字体文件（字体各自有 OFL 许可，未随案例入库）与音频素材。
4. 只收商业友好协议（Apache-2.0 / MIT / BSD / CC0）；`NOASSERTION` / 非商用协议一律不进库。
