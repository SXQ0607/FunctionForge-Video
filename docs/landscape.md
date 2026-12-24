# 生态全景：这条赛道现在到哪一步了

整理：2026-12-25 ｜ 数据来自 GitHub API 实时查询（★ 为当日值）。
共扫描 14 组关键词，命中 **67 个不重复仓库**；下表是其中真正值得看的 **40 个**。

## 零、先看清战场：已经很挤了

| 事实 | 含义 |
|---|---|
| 头部项目 ★ 已到 20k–113k | 这不是小众玩法，是有全职团队在做的赛道 |
| 「用代码做视频 / $0 AI 成本」已是主流卖点 | **我们不能拿口号当差异化** |
| 几乎所有头部项目都做了「Claude Code 技能包」 | 代理化是既定方向 |
| Remotion 官方自己出了 Agent Skills（10.2k★） | 连引擎方都下场做技能层了 |
| HeyGen 把 HyperFrames 开源了（113k★） | 商业公司下场做开源基础设施 |

**结论**：我们不跟他们比库、不比模板数量、不比星数。我们比四件更窄但更难被抄的事——
① 可验证（源码即证据）② 固定风格（机器可检）③ 零成本本地闭环 ④ 中文 IP 语境。

## 一、渲染引擎层：谁的画面是算出来的

| 仓库 | ★ | 协议 | 强项 | 我们怎么用 |
|---|---|---|---|---|
| heygen-com/hyperframes | **113.3k** | Apache-2.0 | HeyGen 开源：写 HTML 渲 MP4，带 Studio 应用，Claude Code/Codex 可用 | **最该研究的渲染路径**；我们可借它的「HTML→MP4」骨架，但保留自己的风格层与可验证右栏 |
| remotion-dev/remotion | 81.3k | **自定义（非 MIT）** | React→MP4 的事实标准，`useCurrentFrame()` 就是时间 | 不迁（>3 人公司要付费、React 对自研版式无增益），只借它的时间轴心智 |
| latent-spaces/brag | 24.8k | MIT | 「你刚做完的项目 → 一条可分享的发布视频」，一条命令 | 借它的**产品化包装**：做完即出片 |
| dmtrKovalenko/fframes | 7.7k | MIT | Rust 写的程序化视频框架，主打真快 | 借性能路线；我们已有 3× 提速，可对照他们的渲染管线 |
| nexu-io/html-video | 5.1k | Apache-2.0 | **面向编程代理**：HTML/CSS/数据 → 真 MP4，可插渲染引擎，21 模板，带 AI 配乐，明说 no per-render fees | 和我们最像的一个：**可插拔引擎 + 21 模板 + 按次不收费**；重点读它的模板协议 |
| motion-canvas/motion-canvas | 21.6k | MIT | TS，生成器 + signal 时间线 | 借 signal/时间线模型 |
| browser-use/video-use | 32.7k | MIT | 「用编程代理剪视频」 | 借剪辑侧的代理化思路 |
| PopostAI/popost | 10.5k | - | 把 10+ 平台的爆款链接变成可编辑工程，200+ 模板，支持 20+ 代理 | 借「爆款复刻 → 可编辑工程」的流程 |
| 0xS4N4TG/kinetograph | 588 | Apache-2.0 | 极快的程序化视频引擎，为代理而生 | 参考其速度设计 |
| midriver/revideo | 4.3k | MIT | Remotion 替代 | 备选 |
| mifi/editly | 5.7k | MIT | 声明式 JSON 时间线 + ffmpeg | 素材型快剪路线 |
| egoist/motionscript | 288 | - | 零依赖 CLI，从 JS/TS/JSX 渲视频，GPU 渲染插件 | 借「CLI 一条命令」的产品形态 |
| codejunkie99/zerochrome | 387 | - | 实验性零浏览器引擎，337 KB，150 fps（宣称 30.6× Remotion） | 极端工程派的参考 |

## 二、技能包 / 代理协作层：内容与模板的军火库

| 仓库 | ★ | 协议 | 强项 | 我们怎么用 |
|---|---|---|---|---|
| remotion-dev/skills | 10.2k | - | Remotion 官方 Agent Skills | 官方范式，照着看结构 |
| Vincentwei1021/video-shotcraft | 28.8k | Apache-2.0 | **124 张镜头配方卡 + 150 段动效预览 + 节拍同步 + 声音设计 + 剪映导出** | **内容库级借鉴**：它的「镜头配方」正是我们缺的东西——我们只有方法论，缺可执行的镜头清单 |
| zhuyansen/awesome-claude-video-skills | 4.2k | - | 180 个仓库按类型整理，**逐个做安全评级**，中英双语 | 当索引用：先按它的安全评级筛，再看 |
| iart-ai/motion-skills | 3.7k | MIT | 56 个技能教代理做动效：动态排版、数据可视化、科普、TikTok/Reels、WebGL、Manim | 借它的**技能拆分粒度**（一个技能一件事） |
| artemnovitckii/claude-animation-skills | 3.8k | MIT | 16 个技能：PS2、模拟人生、Roblox、Vox、低多边形、我的世界、Kurzgesagt……不用素材也能做 | 借它的**风格命名法**（按频道/游戏命名技能），我们的封面公式可以照这套命名 |
| haidrrrry/claude-remotion-skill | 2.0k | MIT | 教代理做专业动效：AI 剪辑、B-roll、字幕、声音设计 | 借它的剪辑链路 |
| nateherkai/herk-edit-kit | 3.8k | - | 15 个技能 + **406 张动效卡** + HyperFrames 模板 | 动效卡是现成弹药 |
| frankxai/awesome-motion-design-agent-skills | 369 | CC0-1.0 | GSAP/Motion/Remotion/Lottie/Rive 的动效技能与**动效 QA** | 借它的 QA 思路——我们的检查器就是 QA 的机器版 |
| lumtekvn/lumreels | 998 | MIT | 文字 → 竖屏视频，160+ 风格，AI 写每场 HTML/SVG/WebGL，9:16 + 配乐 + 配音 | 借它的**风格参数化**（160 种风格的参数表） |
| imjszhang/awesome-code-video | 20 | CC0-1.0 | video-as-code 模板/动效/风格精选 | 补充索引 |
| vargHQ/code2video-templates | 9 | MIT | 给代理用的 code2video 模板（HTML/WebGL 动效、logo、科普、字幕） | 模板格式参考 |
| lumian2015/opus-5-5-video-templates | 10 | MIT | 30 个「爆款 Claude 视频」复刻模板 + 重品牌 + HyperFrames 渲 MP4 | 借**复刻爆款**的方法论 |
| 2boysfromtown/hyperframes-motion | 11 | MIT | After Effects 风格动效 + 动态排版，HTML + GSAP | 动效参考 |
| iart-ai/ad-video-skills | 32 | MIT | 把一个动效模板批量变成可 A/B 的广告素材 | 借**批量变体**（我们的参数台天然能做） |
| timscheuerai/content-vault | 51 | MIT | 内容引擎：脚本/描述/缩略图/发布 + 长文 + 动效 | 借它的**内容流水线** |

## 三、画面层：我们要站在谁肩上

| 仓库 | ★ | 协议 | 强项 | 我们怎么用 |
|---|---|---|---|---|
| mrdoob/three.js | 122.5k | MIT | 3D 标准 | 我们的 3D 世界 |
| pixijs/pixijs | 49.3k | MIT | WebGL/WebGPU 引擎 | 备选 |
| doorlessai/explainer-video | 6.1k | MIT | **纯 Three.js/Canvas 复刻 100+ 爆款频道风格（Vox/Kurzgesagt/3b1b…），主打 $0 AI 成本** | **和我们最像、也最该警惕的一个**：同样的技术主张、同样零成本。它强在风格库与渠道拆解，我们强在风格系统与可验证 |
| airbnb/lottie-web | 33.4k | MIT | AE 动画上网页 | 角色动画备选 |
| rive-app/rive-runtime | 1.5k | MIT | 2D/3D 角色运行时 | 角色动画备选 |
| processing/p5.js | 24.6k | LGPL-2.1 | 创意编码平台 | 那个 NC skill 的底座；我们已用干净实现替代 |
| vercel/satori | 14.3k | MPL-2.0 | HTML/CSS → SVG | **封面生成器直接能用** |
| shikijs/shiki | 14.0k | MIT | 语法高亮 | 我们用 highlight.js（免 WASM）；shiki 留给 Node 端 |
| OpenLabs-so/oa-design | 137 | MIT | 把设计语言做成代理技能：**类型检查过的源码 + token CSS + CLI** | **跟我们 style.js 同构的思路**，是「风格即代码」的好样板 |
| 3b1b/manim | 98.1k | MIT | 数学动画引擎 | 科普分镜备选 |
| ManimCommunity/manim | 44.8k | MIT | Python 数学动画 | 同上 |

## 四、终端 / 声音 / 后期

| 仓库 | ★ | 协议 | 强项 | 我们怎么用 |
|---|---|---|---|---|
| charmbracelet/vhs | 21.7k | MIT | 「你的 CLI 家庭录像机」：终端 → GIF/MP4 | **补我们缺的那半**：真实终端画面 |
| asciinema/asciinema | 18.0k | GPL-3.0 | 终端会话录制/播放/流 | 同上（注意 GPL） |
| kajisho5/ffmpeg-skill | 18.7k | MIT | 给代理的本地视频编辑器：**41 个 ffmpeg 工具 + 机器可读契约 + MCP 服务器**，剪/字幕/重构图/响度/平台导出，无云无 key | 借它的**工具契约**思路：我们的工具也该有机器可读契约 |
| SYSTRAN/faster-whisper | 27.8k | MIT | 词级转写 | 词级字幕对齐 |
| aymenhmaidiwastaken/cli-recorder | 2 | MIT | 终端录制导出 GIF/MP4，兼容 asciicast v2 | 备选 |
| WyattBlue/auto-editor | 6.6k | Unlicense | 自动去静音 | 剪口播气口 |
| ffmpegwasm/ffmpeg.wasm | 18.1k | MIT | 浏览器内 ffmpeg | 本机 ffmpeg 已够 |

## 五、代理工作室 / 剪辑台

| 仓库 | ★ | 协议 | 强项 | 我们怎么用 |
|---|---|---|---|---|
| nexu-io/openmotion | 20.8k | Apache-2.0 | 「开源版 Claude Motion & CapCut」：参考视频 → 可编辑动效，**300+ Motion.md 指南**，支持 22 个代理 | 借**品牌套件（brand kit）**与「指南即规格」的写法——和我们的 style.js 同一路 |
| diffusionstudio/editor | 3.7k | MPL-2.0 | 「视频剪辑的 VS Code」，为代理而生 | 借编辑台思路 |
| ChatCut-Inc/agent-plugin | 1.2k | Apache-2.0 | 聊天式剪辑：加字幕、去气口与口头禅、做动效、导出可编辑时间轴 | 借**可编辑时间轴**的导出格式 |
| doorlessai/stickman-video-director | 13.6k | MIT | **火柴人视频导演**：脚本 → 火柴人动画，20+ 风格，带配音/字幕/音效 | **C&H 那一路最直接的对手**；我们学形式不搬资产 |
| andyhuo520/digital-human-koubo | 2.5k | MIT | 一张照片 → 数字人口播，5 种剪辑风格 + 48 个包装组件 | 口播路参考 |

## 六、我们该借什么（集合百家所长的具体清单）

| # | 借谁 | 借什么 | 落到我们哪 |
|---|---|---|---|
| 1 | video-shotcraft | 镜头配方卡的**结构**（一张卡=一个镜头：画面/机位/时长/音效） | 我们的镜头库，做成数据表 |
| 2 | openmotion / oa-design | 「指南即规格」「token 即风格」的写法 | style.js 的扩展：把版式与镜头也做成 token |
| 3 | HyperFrames | HTML→MP4 的渲染骨架与性能 | 我们的渲染层升级（保留可验证右栏） |
| 4 | html-video | 可插拔渲染引擎 + 模板协议 | 我们的模板格式（.motion 式） |
| 5 | vhs | 终端录制 | **左下角真实终端画面**——我们缺的那半 |
| 6 | ffmpeg-skill | 工具的机器可读契约 | 我们的工具全部补一份契约 |
| 7 | explainer-video | 100+ 频道风格的拆解法 | 我们的美术参考库升级为「风格配方」 |
| 8 | motion-skills | 一个技能一件事的粒度 | 我们的技能包拆分 |
| 9 | stickman-video-director | 火柴人分镜与音效清单 | 我们的火柴人短片（自绘角色） |
| 10 | faster-whisper | 词级时间戳 | 字幕逐字对齐 |

## 七、协议红线（进商业内容前必看）

- **Remotion 不是 MIT**：API 返回 NOASSERTION（自定义许可），个人与 ≤3 人公司免费，超出要买；
- **asciinema 是 GPL-3.0**：链接无碍，改编随包分发要小心；
- **p5.js 是 LGPL-2.1**，而那个 p5 技能仓库另有 **CC BY-NC 4.0（非商用）**：
  带货内容属商业，**不能搬它的代码或预设样式**，只学方法；
- 其余多为 MIT / Apache-2.0 / BSD，可商用（保留署名与 NOTICE）。
