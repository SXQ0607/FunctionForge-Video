# 同类项目地图（A/B/C/D/E）

整理：2026-12-25 ｜ 数据来自 GitHub API 实时查询（星数为当日值）。
用途：知道自己站在哪儿、该借什么、**哪些协议碰不得**。

## A. 代码出片引擎

| 仓库 | ★ | 许可 | 定位 | 我们的取舍 |
|---|---|---|---|---|
| remotion-dev/remotion | 81.3k | **自定义（非 MIT）** | React → MP4，`useCurrentFrame()` 就是时间 | **不迁**：>3 人公司要付费；React 心智对自研版式无增益 |
| motion-canvas/motion-canvas | 21.6k | MIT | TS，生成器 + signal 时间线 | 借它的 signal/时间线模型 |
| midriver/revideo | 4.3k | MIT | Remotion 替代 | 备选 |
| mifi/editly | 5.7k | MIT | 声明式 JSON 时间线 + ffmpeg | 素材型快剪路线，与我们不是一条线 |
| ManimCommunity/manim | 44.8k | MIT | Python 数学动画 | 科普分镜备选 |
| 3b1b/manim | 98.1k | MIT | 3b1b 的动画引擎 | 同上 |
| TerryG907/html2mp4 | 1 | — | 任意 HTML/CSS/GSAP/Canvas/Three.js 动画逐帧确定性渲成 MP4，明说「为 AI 编程代理而生」 | **跟我们做的是同一件事，必读源码** |

## B. 终端 / 代码影像

| 仓库 | ★ | 许可 | 定位 | 我们的取舍 |
|---|---|---|---|---|
| charmbracelet/vhs | 21.7k | MIT | 「你的 CLI 家庭录像机」：终端 → GIF/MP4 | **补我们缺的那半**：真实终端画面 |
| asciinema/asciinema | 18.0k | GPL-3.0 | 终端会话录制/播放/流 | 同上，注意 GPL |

## C. 画面层

| 仓库 | ★ | 许可 | 定位 | 我们的取舍 |
|---|---|---|---|---|
| mrdoob/three.js | 122.5k | MIT | 3D | 我们的 3D 世界就用它 |
| pixijs/pixijs | 49.3k | MIT | WebGL/WebGPU 引擎 | 备选 |
| airbnb/lottie-web | 33.4k | MIT | AE 动画播网页 | 角色动画备选 |
| processing/p5.js | 24.6k | LGPL-2.1 | 创意编码平台 | 参考 skill 的底座；我们已用干净实现替代 |
| vercel/satori | 14.3k | MPL-2.0 | HTML/CSS → SVG | **封面生成器直接能用** |
| shikijs/shiki | 14.0k | MIT | 语法高亮 | 我们用 highlight.js（浏览器免 WASM）；shiki 留给 Node 端 |

## D. 声音与后期

| 仓库 | ★ | 许可 | 定位 | 我们的取舍 |
|---|---|---|---|---|
| SYSTRAN/faster-whisper | 27.8k | MIT | 词级转写 | **词级字幕对齐** |
| ffmpegwasm/ffmpeg.wasm | 18.1k | MIT | 浏览器内 ffmpeg | 本机 ffmpeg 已够 |
| WyattBlue/auto-editor | 6.6k | Unlicense | 自动去静音 | 剪口播气口 |

## E. 这条赛道的新研究与「代理协作」

| 仓库 | ★ | 定位 | 对我们的意义 |
|---|---|---|---|
| echris6/motion-video-kit | 1,542 | Claude Code 技能包：独立批评回路、28 支上线片提炼的动效原则、质量红线、声音设计 | **最直接的对手**：他们有「批评回路」，我们有「风格检查器」——两种质量保证机制 |
| adunext/adu-motion-video | 1,303 | 模板升级为 MotionGit `.motion` 开放格式，代码级动画模板 | 开放模板格式是好方向：**我们的 style.js 就是雏形** |
| Kling-Keye/VibeVideoAgent | 42 | MCP 工具，让 Claude Code / Codex 写视频时有眼睛有耳朵 | 「代理看得见自己的输出」= 我们的检查器 + 抽帧对比 |
| makevoid/motion-graphics-music-video-skill | 249 | 一段音乐 + 一句提示词 → motion graphics | 音乐驱动的动效生成，可借鉴 |
| andyluu98/VideoMotion | 3 | Claude Code 插件，86 套风格，HyperFrames + GSAP 并行搭景 | 「不预设分镜」的做法值得看 |
| zsyverse/awesome-code2video | 7 | code-driven video generation 的论文/基准/工具清单 | 读论文清单 |

## 协议红线

- **Remotion 不是 MIT**（API 返回 NOASSERTION = 自定义许可）：个人与 ≤3 人公司免费，超出要买；
- **asciinema 是 GPL-3.0**：链接进我们的仓库没问题，**改造成二进制随包分发要小心**；
- **p5.js 是 LGPL-2.1**，而那个 p5 技能仓库另有 **CC BY-NC 4.0（非商用）**：
  带货内容属商业，**不能搬它的代码或预设样式**，只学方法；
- 凡是要进商业内容的件，先看 license 再合。

## 我们的差异化（四条，别人没有或没做透）

1. **可验证**：右栏显示正在跑的源码，观众能当场核对；
2. **固定风格**：style.js 是唯一事实源 + 检查器不绿不出片（不是靠人手盯）；
3. **零成本**：全部本机，不碰按量计费服务；
4. **可复现**：画面是帧号的纯函数，重渲必得同一支片子。
