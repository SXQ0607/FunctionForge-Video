# 借鉴落地清单：把这条赛道的优秀件搬进来

整理：2026-12-25 ｜ 依据：GitHub API 实测数据 + 上游 10 个仓库 README 原文。
原则：**只拿方法与结构，不搬资产；协议不合的一律不进包。**

## 一、术语（已由 awesome-code-video 佐证）

> "Code video, also called **programmatic video** or **video as code**, uses code to compose
> and render moving images."

所以对外统一说：**程序化视频（programmatic video）**，项目名 **函数锻造 · FunctionForge Video**。

## 二、逐项借鉴（可执行版）

| 上游 | 它真正强在哪 | 我们怎么搬 | 状态 |
|---|---|---|---|
| Vincentwei1021/video-shotcraft（28.8k★） | **124 张镜头配方卡** + 150 段动效预览 + 节拍同步 + 声音设计 | `codefilm/v3/shots.json`：一卡=一镜（id/意图/art 参数/字卡/音效/钩子）；`tools/audit_shots.mjs` 机器检查一镜一义、字卡≤两行、参数真实存在、钩子在 12 剪法内、卡片与页面不漂移 | ✅ 已落地 |
| nexu-io/html-video（5.1k★） | 一支片子 = 模板 + 参数 + 时间轴；**可插拔渲染引擎**；21 模板；no per-render fees | 一支片子定成一份 manifest：模板 + 参数 + 时间轴一份 JSON，换题只换 JSON | ✅ 已落地（v5 是第一份完整 manifest：film_v5.html 模板 + sandbox.solid.json 参数 + timeline.js 时间轴 + shots.json 镜头卡） |
| heygen-com/hyperframes（113k★，HeyGen 开源） | 写 HTML 渲 MP4，带 Studio，Claude Code/Codex 可用 | 借它的 HTML→MP4 骨架提速，但**保留可验证右栏**（他们没有） | ⬜ 评估中 |
| dmtrKovalenko/fframes（7.7k★） | Rust，「快速迭代 + 实时预览」才是命门 | 预览服务：页面虚拟时钟 + 拖时间轴逐帧 + 存盘自动刷新 | ✅ 已落地（`ff preview`） |
| 0xS4N4TG/kinetograph（588★） | **不依赖浏览器**渲染（Node + Rust） | 提速的终极路线；先量我们自己的渲染耗时再决定要不要换 | ⬜ 评估中 |
| doorlessai/explainer-video（6.1k★） | **132 个确定性模板**，100+ 照爆款频道风格，一句提示出 1080p MP4 | 把「风格」做成可枚举的配方：每种风格一份参数集 | ✅ 第一版已落地（style.js 从 1 套色板变 paper / night 两套 × 横竖两画幅，各带字号阶；影片用 style-palette / style-format 声明归属） |
| doorlessai/stickman-video-director（13.6k★） | 火柴人分镜 + 20+ 风格 + 配音/字幕/音效 | 做一支我们自己的火柴人短片（自绘角色，不搬他们的资产） | ⬜ 待做 |
| nateherkai/herk-edit-kit（3.8k★） | **406 张动效卡** + 剪切死气 + 故事规划 | 动效卡库；我们的参数台能承担其中一部分 | ⬜ 待做 |
| kajisho5/ffmpeg-skill（18.7k★） | 给代理一台本地视频编辑器，**并让它检查自己的输出**；41 工具 + 机器可读契约 + MCP | 渲染完自动跑四道检查 → 出报告 → 不通过就不许发 | ✅ 已落地（`ff check` + `reports/<id>/report.md`，红则退出码非零） |
| iart-ai/motion-skills（3.7k★） | 56 技能 / 19 包，**一个技能一件事** | 我们的技能包继续按一件事一个技能拆 | ✅ 已是 |
| OpenLabs-so/oa-design（137★）/ nexu-io/openmotion（20.8k★） | 设计语言做成代理技能：类型检查源码 + token + CLI；brand kit；300+ Motion.md 指南 | 风格 token 化 + CLI + 机器可读契约 | ✅ 已落地（tokens.js 统一色板/字号/间距/动效，motion.js 11 张动效卡，`ff tokens/check` 走同一套 CLI） |
| charmbracelet/vhs（21.7k★） | 终端录像机 | **我们缺的那半**：把真实命令输出录进画面（左下终端块） | ⬜ 待做（下一站） |
| SYSTRAN/faster-whisper（27.8k★） | 词级时间戳 | 字幕逐字对齐 | ✅ 已落地（不下载模型：Windows 本机 TTS 逐句合成 → 实测每句时长 → 按标点加权插值出逐字时间戳；真人口播/长稿再接 faster-whisper） |
| vercel/satori（14.3k★） | HTML/CSS → SVG | 封面生成器直接可用 | ✅ 已落地（用 Playwright 渲封面模板，零新依赖；codefilm/v5/cover.html 同样过风格检查器） |

## 三、我们的位置（他们没有的四条）

1. **可验证**：右栏显示此刻正在跑的源码——观众能当场核对；
2. **固定风格 + 机器可检**：`style.js` 唯一事实源 + 三个检查器（风格 / 镜头卡 / 开头三秒），不靠人手盯；
3. **零成本本地闭环**：无云、无按次计费、无素材库存；
4. **中文 IP 语境**：旧时规矩 + 一件货的内容资产，不是通用模板。

**必须警惕**：`explainer-video` 说的就是我们说的话（纯 Three.js/Canvas、$0 AI 成本、100+ 频道风格）。
口号不是护城河，可验证 + 可检查 + 中文 IP 才是。

## 四、协议红线

- Remotion 是**自定义许可**（API 返回 NOASSERTION）：个人与 ≤3 人公司免费，超出要买；
- asciinema 是 GPL-3.0：链接无碍，改编随包分发要小心；
- p5.js 是 LGPL-2.1，而那个 p5 技能仓库另有 **CC BY-NC 4.0（非商用）**：带货内容属商业，
  **不能搬它的代码或预设样式**，只学方法；
- 其余多为 MIT / Apache-2.0 / BSD，可商用（保留署名与 NOTICE）。

## 五、本轮落地（2026-12-26 · v5 沙盘片）

| 借鉴自 | 怎么落地 | 证据 |
|---|---|---|
| Remotion @remotion/captions 的词级时间轴 | 字幕不再按字数均分，改由本机 TTS 实测时长驱动的逐字时间戳 | codefilm/v5/make_narration.py → assets/narration.json → src/hud.js 逐字显形 |
| Remotion @remotion/openai-whisper 的对齐思路 | 不下模型也能对齐：逐句合成 + 实测 + 标点加权插值 | 四句口播实测 1.94 / 1.84 / 2.10 / 2.45 秒，全部卡进各自的字幕窗 |
| agentcad-K1（SXQ0607 自家） | 用代码驱动建模补上建模短板 | 137 个零件 → agentcad → 3400 三角面 → assets/sandbox.json |
| video-shotcraft 的镜头卡 | 配方卡升级为场景片版本：卡上写的参数必须在源码里真实存在 | tools/audit_shots.mjs 的 SCENE_PARAMS + 源码防漂移检查 |
| satori 的封面也是模板 | 封面 = HTML 模板 + 参数（标题/副标/背景帧），走同一套色板与字号阶 | codefilm/v5/cover.html + tools/make_cover.mjs |
| kajisho5/ffmpeg-skill 的渲完自己查 | 渲染 → 抽帧 → 三道检查器 → 报告的闭环已成形 | 风格检查 / 镜头卡检查 / agentcad validate |
| explainer-video 的零成本路线 | 配音也本机合成（Windows System.Speech），零按量计费 | 画面 + 配音 + 音乐床全部本机生成 |

**新增的零成本能力**：本机中文口播（Huihui Desktop）、逐字字幕对齐、模板化封面生成。
