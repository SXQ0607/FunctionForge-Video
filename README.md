# 函数锻造 · FunctionForge Video

**画面不是模型画的，是程序算出来的。**

| 项 | 值 |
|---|---|
| 中文名 | **函数锻造** |
| 英文名 | **FunctionForge Video** |
| 仓库 | `github.com/SXQ0607/functionforge-video` |
| 副标 | 程序化视频产线 · Programmatic Video Line |
| 一句话 | 画面不是模型画的，是程序算出来的。 |

「锻造」说明产出物是**打出来的**：从函数（代码）锻造出影像。
「Video」是媒介标记——往后还要有 FunctionForge Audio / Image，锻造方法不变。

> **仓库不放视频**：样片、素材、成片一律留在本机与 D 资产库；
> 仓库只放可复现它们的代码、模板、规格与检查器。

## 五层融合

| 层 | 借谁 | 我们自己做的 |
|---|---|---|
| **A 出片引擎** | Remotion / Motion Canvas / editly / Manim | 模板 + 时间轴双轨（`style.js` 常量 + `timeline` 节拍） |
| **B 终端影像** | vhs / asciinema | 真实终端画面进版式（**待做**，是我们缺的那半） |
| **C 画面层** | three.js / p5 / 生成艺术 | 参数台：密度、角度、浓度 = 美术指导 |
| **D 声音后期** | ffmpeg / faster-whisper / auto-editor | 代码合成音床 + 逐字字幕 |
| **E 代理协作** | VibeVideoAgent / motion-video-kit | 技能包 + 风格检查器 = 代理可执行的质量规范 |

合起来是一条命令的产线：**一份选题 JSON → 竖屏 mp4 + 封面 + 源码面板 + 字幕**。

## 目录

```text
functionforge-video/
├─ README.md                    本文件：宣言、架构、路线
├─ LICENSE                      MIT
├─ skills/code-frame-video/     技能包：风格常量 + 检查器 + 方法论 + 同类地图
├─ engine/                     **通用引擎**：manifest 驱动的图层播放器
├─ codefilm/                    片子＝manifest＋素材：v5 沙盘片 / dawn 晨光片
├─ tools/                       逐帧渲染、生成艺术参数台、建模打包、镜头卡与包体检
└─ docs/                        生态地图与融合设计
```

样片位置（本机 / 资产库，**不入库**）：

- 三十秒正式样片 → `D:\个人本地资产库\02_视频\函数锻造\`
- 《主义》147 秒母本成片 → `D:\个人本地资产库\02_视频\爵士恏猫_虚拟世界_v0.1\`

## 四条差异化

1. **可验证**：右栏显示此刻正在跑的源码——观众能当场核对；
2. **固定风格**：`style.js` 是唯一事实源，检查器不绿不出片，不靠人手盯；
3. **零成本**：渲染、编码、配音全在本机，不碰按量计费服务；
4. **可复现**：画面是帧号的纯函数，重渲必得同一支片子（种子随机 + 虚拟时钟）。

## 路线

| 阶段 | 做什么 | 状态 |
|---|---|---|
| 一 | 固定风格 + 检查器 + 逐帧纪律 | ✅ 完成 |
| 二 | 生成艺术参数台（雨帘/梅枝/燕群）+ 图层合成 | ✅ 完成 |
| 三 | 三十秒正式样片（真语法着色 + 弹簧入场 + 逐字字幕 + 合成音床） | ✅ 完成 |
| 四 | **终端本体**：vhs 录真实终端画面进版式 | ⬜ 待做 |
| 五 | 词级字幕对齐（faster-whisper）+ 声音设计 | ⬜ 待做 |
| 六 | 封面生成器（satori / 白底衬线斜体）+ 一条命令出片 | ⬜ 待做 |
| 七 | 开放模板格式（把 style.js + timeline 打包成 .motion 式的格式） | ⬜ 待做 |
| 八 | **沙盘片 v5**：agentcad-K1 建模 + 辉光路线 + 体积光雪 + 纪录片 HUD + 立体金字 | ✅ 完成 |

## 能力内核（一条命令）

```powershell
node tools/ff.mjs build --manifest codefilm/v5/film.manifest.json
```

校验 manifest → 生成时间轴 → 逐帧渲染 → 编码 → 合成口播与音乐床 → 出封面 →
四道检查 → 写体检报告。**检查不通过，退出码非零，片子不许发。**

| 能力 | 入口 |
|---|---|
| manifest（模板+参数+时间轴+镜头卡一份 JSON） | `tools/manifest.mjs` |
| 设计 token（色板/字号阶/间距/动效，全有名字） | `skills/code-frame-video/scripts/tokens.js` |
| 动效卡库（11 张，纯函数） | `skills/code-frame-video/scripts/motion.js` |
| 体检报告（manifest/style/shots/media 四道） | `tools/report.mjs` |
| 实时预览（拖时间轴逐帧，存盘即刷新） | `tools/preview_server.mjs` |
| 能力测试（20 项，纯函数，无浏览器） | `tools/test_pipeline.mjs` |

能力清单见 `docs/capability.md`；性能与审美的对照数字（本机实测 vs 上游自述，
含我们落后于谁）见 `docs/benchmark.md`；逐条借鉴证据见 `docs/adoption.md`。

## 架构：片子是数据，不是代码

```text
film.manifest.json   引擎 + 色板/画幅 + 图层栈 + 相机 + 字幕 + 镜头卡 + 输出
      │
      ├─ engine/player.html   通用播放器：读 manifest，实例化图层，一个时钟驱动全部
      ├─ engine/layers.js     图层注册表（sandbox3d / snow / hud / grade）
      ├─ engine/modules/      实现层：场景、材质、分级、路线、天气、版式
      └─ tools/ff.mjs         一条命令：校验 → 生成 → 渲帧 → 编码 → 混音 → 封面 → 体检
```

**换一支片子＝换一份 manifest，不写新代码。** 现在已有两支：
codefilm/v5/film.manifest.json（夜戏沙盘 18 秒）与 codefilm/dawn/film.manifest.json
（晨光沙盘 10 秒，同一引擎、同一模型、不同色板机位字幕）。
色板、材质、灯光、版式颜色全部从 token 取（paper / dawn / studio / night 四套）。

## v5 沙盘片：程序化视频的成片范式

十八秒竖屏，一支**没有一帧是素材**的片子：

```text
tools/make_sandbox.py   137 个参数化零件 -> agentcad 实体文档
  agentcad build        -> 每部件一个 OBJ（3400 个三角面）
  tools/objpack.py      -> assets/sandbox.json（浏览器直读的扁平几何）
  codefilm/v5/          three.js 沙盘 + Canvas2D 覆盖层（辉光路线 / 体积光雪 / HUD / 立体金字）
  tools/genart/render.mjs  逐帧 540 张
  codefilm/v5/make_audio.py  ffmpeg lavfi 合成音床 -> 混流
```

三道机器检查，不绿不出片：

```powershell
node skills/code-frame-video/scripts/audit_style.mjs --palette=night codefilm/v5/film_v5.html codefilm/v5/src/*.js
node tools/audit_shots.mjs codefilm/v5/shots.json codefilm/v5/film_v5.html --palette=night
python -m agentcad.cli validate codefilm/v5/sandbox.solid.json
```

风格系统因此扩成**多色板 + 多画幅**：`style.js` 里 paper（纸墨）与 night（夜戏）
两套色板，各自带字号阶；影片用 `style-palette: night` / `style-format: v` 声明自己属于哪一套，
检查器按声明核对，越界即失败。

## 协议

MIT。随包的第三方件各带原许可：three.js(MIT)、highlight.js(BSD-3)、
Noto Serif SC（OFL-1.1，许可证见 noto-cjk 官方仓库）。**不含任何 CC BY-NC 件**——
带货内容属商业，那类素材一律不进包。
