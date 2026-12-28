# 函数锻造 · FunctionForge Video

**程序化视频产线。一份 manifest 进去，一支可复现的片子出来，外加一份体检报告。**

零云、零按次计费、零素材库存。建模用自家 agentcad-K1，渲染用本机 Chromium + three.js，
口播用 Windows 本机语音，音床用 ffmpeg 合成，封面用本机 Playwright 渲模板。

## 快速开始

```powershell
git clone git@github.com:SXQ0607/FunctionForge-Video.git
cd FunctionForge-Video

node tools/ff.mjs init codefilm/my-film      # 生成一份 manifest 骨架
node tools/ff.mjs build --manifest codefilm/my-film/film.manifest.json
node tools/ff.mjs check  --manifest codefilm/my-film/film.manifest.json
```

出片 = 渲染 + 编码 + 混音 + 封面 + 体检，约一分钟（18 秒片子，i9-14900HX 实测）。

## 架构

```text
film.manifest.json      一支片子的全部描述：引擎 / 色板 / 图层栈 / 相机 / 字幕 / 镜头卡 / 输出
      │
      ├─ engine/player.js    播放器：读 manifest → 实例化图层 → 一个时钟驱动全部
      ├─ engine/layers.js    图层注册表：加一种画面元素 = 加一个图层
      ├─ engine/modules/     实现：场景、材质、分级、辉光路线、天气、版式、终端
      ├─ engine/cover.html   封面模板（同一套色板与字号阶）
      └─ tools/ff.mjs        产线 CLI：按 manifest 声明的阶段依次执行
```

**换一支片子＝换一份 manifest，不写新代码。** 仓库里已有五支跑在同一引擎上：
`codefilm/v5/`（3D 夜戏沙盘 18 秒）、`codefilm/dawn/`（同一模型换色板换机位 10 秒）、
`codefilm/rain/`（纯 2D 生成艺术 8 秒）、`codefilm/data/`（数据卡 12 秒）、
`codefilm/winter/`（同一模型的雪原变体）。后四支没有任何专属代码，只有一份 manifest。

## 目录

```text
engine/                通用引擎（播放器、图层、模块、封面模板、manifest schema）
codefilm/v5/           片子：manifest + 素材 + 本机口播脚本
codefilm/dawn/         另一支片子：只换 manifest
codefilm/rain/         第三支：纯 2D 生成艺术（雨帘），同样零专属代码
codefilm/data/         第四支：数据卡（数字/柱/折线 + 图元背景）
codefilm/winter/       第五支：雪原沙盘（同一模型，换一份场景描述）
skills/code-frame-video/
  scripts/tokens.js    设计 token：四套色板 × 横竖画幅，各带字号阶/间距/动效/分级
  scripts/motion.js    动效卡：11 张，纯函数
  scripts/style.js     风格的唯一事实源（从 tokens 转出）
  scripts/audit_style.mjs  风格检查器
  references/          方法论：风格规范、内容深度、逐帧实现、美术参考、生态地图
tools/
  ff.mjs               产线 CLI（build / check / preview / stages / init）
  stages.mjs           阶段注册表：加能力＝加一个阶段
  manifest.mjs         manifest 校验器 + 时间轴生成
  report.mjs           体检报告（JSON + Markdown）
  test_pipeline.mjs    单元测试
  make_sandbox.py      沙盘建模脚本（agentcad 实体文档）
  objpack.py           OBJ → 浏览器直读的扁平几何
  make_cover.mjs       封面渲染
  preview_server.mjs   实时预览（拖时间轴逐帧、存盘刷新）
docs/
  engine.md            引擎契约：manifest 字段、图层 API、阶段 API、扩展点
  capability.md        能力清单与边界
  benchmark.md         性能与审美的对照（本机实测 vs 上游自述）
  gaps.md              差距清单：哪里不好、改了什么、还欠什么
  adoption.md          借鉴落地清单（逐条对应上游仓库）
  landscape.md         生态全景（67 个仓库扫描）
```

## 体检：出片前自己查

```powershell
node tools/ff.mjs check --manifest codefilm/v5/film.manifest.json
# reports/sandbox-v5/report.md
```

| 检查 | 内容 |
|---|---|
| manifest | 契约、时长和、字幕与卡片一致性、图层类型、素材路径 |
| style | 色板、字号阶、逐帧纪律（禁未播种随机 / 墙钟 / CSS 动画） |
| shots | 一镜一义、字卡 ≤ 两行、参数在源码里真实存在、钩子在 12 剪法内、与源码不漂移 |
| layout | 主体在平台安全区内、主体 ≤60% 画幅、留白 ≥40%、单行 ≤40 字、正文字号 ≥16px、行高 ≥1.6 |
| media | 分辨率、时长、音轨、响度、黑帧段 |

阻断式规则 40 条 + 11 项媒体探测 + 6 项构图排版规则。任何一条红，`ff build` 退出码非零。

## 零成本

| 环节 | 工具 | 成本 |
|---|---|---|
| 建模 | agentcad-K1（自家，纯标准库） | 0 |
| 画面 | three.js + Canvas2D，本机 Chromium | 0 |
| 口播 | Windows System.Speech（Huihui Desktop） | 0 |
| 字幕对齐 | TTS 实测时长 + 标点加权插值（逐字时间戳） | 0 |
| 音乐床 | ffmpeg lavfi 合成 | 0 |
| 封面 | 本机 Playwright 渲模板 | 0 |
| 体检 | 本机 node 检查器 | 0 |

## 借鉴与自研

这个项目把同类项目里验证过的做法收进一条可检查的产线，逐条对应见 `docs/adoption.md`：

| 借鉴自 | 借鉴了什么 | 在哪儿 |
|---|---|---|
| nexu-io/html-video | 一支片子＝模板＋参数＋时间轴一份 JSON | manifest |
| heygen-com/hyperframes | HTML→确定性 MP4、可 seek 的动画 | 虚拟时钟 + 逐帧渲染 |
| Vincentwei1021/video-shotcraft | 一卡一镜的配方卡 | shots + 镜头卡检查器 |
| nexu-io/openmotion / oa-design | 风格做成 token + 机器可读契约 | tokens.js + 两个检查器 |
| kajisho5/ffmpeg-skill | 渲完自己查，机器可读契约 | report.mjs |
| charmbracelet/vhs | 真实终端进画面 | terminal 图层 + terminal 阶段 |
| SYSTRAN/faster-whisper | 词级时间戳 | 本机 TTS 实测时长插值（不下模型） |
| vercel/satori | 封面也是模板 | engine/cover.html |
| doorlessai/explainer-video | $0 成本、确定性模板 | 整条产线 |
| dmtrKovalenko/fframes / kinetograph | 迭代速度 | 待补（见 gaps.md） |

**没借鉴的**：没有搬任何一家的代码、素材或预设样式；只取结构与方法。

## 已知差距

见 `docs/gaps.md`：渲染速度落后最快的两个项目约一个数量级；画质上限低于 Blender 级管线；
图层库只有五种；没有无浏览器渲染路径。

## 协议

MIT。第三方件各带原许可，见 `NOTICE.md`。**不含任何 CC BY-NC 件**——商业用途不碰非商用素材。

© SXQ0607
