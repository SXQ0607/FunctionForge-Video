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
| nexu-io/html-video（5.1k★） | 一支片子 = 模板 + 参数 + 时间轴；**可插拔渲染引擎**；21 模板；no per-render fees | 把「一支片子」定成一份 manifest：模板 + 参数 + 时间轴一份 JSON，换题只换 JSON；渲染器按 manifest 跑 | ⬜ 下一步 |
| heygen-com/hyperframes（113k★，HeyGen 开源） | 写 HTML 渲 MP4，带 Studio，Claude Code/Codex 可用 | 借它的 HTML→MP4 骨架提速，但**保留可验证右栏**（他们没有） | ⬜ 评估中 |
| dmtrKovalenko/fframes（7.7k★） | Rust，「快速迭代 + 实时预览」才是命门 | 我们先做「改参数秒级预览」的本地预览服务（页面已有虚拟时钟 `__setT`，加 watch 即可） | ⬜ 下一步 |
| 0xS4N4TG/kinetograph（588★） | **不依赖浏览器**渲染（Node + Rust） | 提速的终极路线；先量我们自己的渲染耗时再决定要不要换 | ⬜ 评估中 |
| doorlessai/explainer-video（6.1k★） | **132 个确定性模板**，100+ 照爆款频道风格，一句提示出 1080p MP4 | 把「风格」做成可枚举的配方：每种风格一份参数集（我们的风格库目前 3 张生成艺术模板） | ⬜ 下一步 |
| doorlessai/stickman-video-director（13.6k★） | 火柴人分镜 + 20+ 风格 + 配音/字幕/音效 | 做一支我们自己的火柴人短片（自绘角色，不搬他们的资产） | ⬜ 待做 |
| nateherkai/herk-edit-kit（3.8k★） | **406 张动效卡** + 剪切死气 + 故事规划 | 动效卡库；我们的参数台能承担其中一部分 | ⬜ 待做 |
| kajisho5/ffmpeg-skill（18.7k★） | 给代理一台本地视频编辑器，**并让它检查自己的输出**；41 工具 + 机器可读契约 + MCP | 渲染完自动抽帧 → 跑检查器 → 出报告（我们已有一半：风格检查器 + 镜头卡检查器） | ⬜ 下一步 |
| iart-ai/motion-skills（3.7k★） | 56 技能 / 19 包，**一个技能一件事** | 我们的技能包继续按一件事一个技能拆 | ✅ 已是 |
| OpenLabs-so/oa-design（137★）/ nexu-io/openmotion（20.8k★） | 设计语言做成代理技能：类型检查源码 + token + CLI；brand kit；300+ Motion.md 指南 | style.js 是雏形；下一步补「镜头配方」「风格配方」两份 token，并给工具补机器可读契约 | ⬜ 下一步 |
| charmbracelet/vhs（21.7k★） | 终端录像机 | **我们缺的那半**：把真实命令输出录进画面（左下终端块） | ⬜ 待做 |
| SYSTRAN/faster-whisper（27.8k★） | 词级时间戳 | 字幕逐字对齐（现在是按字数均分的近似） | ⬜ 待做 |
| vercel/satori（14.3k★） | HTML/CSS → SVG | 封面生成器直接可用 | ⬜ 待做 |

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
