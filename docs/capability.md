# 能力清单

日期：2026-12-31 ｜ 性能与审美的对照数字见 `docs/benchmark.md`（实测与上游自述分栏标注）。

本轮新增的性能测量工具：`node tools/perf/run.mjs --manifest <file> --runs 15`（纯绘制 / 整链 / 冷热启动 / 体检耗时，中位数口径，原始结果存 `reports/perf/`）。

本文只写能力本身：每个能力做什么、怎么用、边界在哪。评分不在这里给。

## 零、架构（这一层的根本）

| 件 | 职责 | 位置 |
|---|---|---|
| manifest | 一份 JSON 描述一支片子：引擎、色板/画幅、图层栈、相机关键帧、字幕、镜头卡、输出路径 | codefilm/*/film.manifest.json |
| 播放器 | 读 manifest → 实例化图层 → 一个时钟驱动全部 | engine/player.js |
| 图层注册表 | 每种画面元素一个工厂（3D 沙盘 / 雪 / 版式 / 分级），新元素＝加一个图层 | engine/layers.js |
| 实现模块 | 场景、材质、分级、辉光路线、天气、版式 | engine/modules/ |
| 产线 CLI | 校验 → 渲染 → 编码 → 混音 → 封面 → 体检 → 报告 | tools/ff.mjs |

**换片子＝换 manifest。** 已有两支片子跑在同一引擎上：v5 夜戏沙盘（18 秒）与 dawn 晨光沙盘（10 秒），
后者没有任何专属代码，只有一份 manifest。

## 一、一条命令

```powershell
node tools/ff.mjs build --manifest codefilm/v5/film.manifest.json
```

顺序：校验 manifest → 由 manifest 重新生成时间轴 → 逐帧渲染 → 编码 →
合成口播与音乐床 → 出封面 → 跑七道检查 → 写体检报告。
任何一道检查不通过，进程退出码非零。

| 子命令 | 作用 | 实测耗时（18 s 成片） |
|---|---|---|
| `ff build` | 全流程出片并体检 | 约 1 分钟 |
| `ff check` | 只跑体检 | 2.0 s |
| `ff preview` | 实时预览（拖时间轴逐帧、存盘刷新） | — |
| `ff cover` | 只出封面 | 2.4 s |
| `ff init` | 新建 manifest 骨架 | — |

## 二、manifest

一份 JSON 定义一支片子：模板、色板、画幅、帧率、时长、相机关键帧、字幕时间轴、
镜头配方卡、输出路径。

- 时间轴是**生成的**（`tools/manifest.mjs timeline`），字幕、画面、声音共用一份时间轴。
- manifest 同时是镜头配方卡，检查器直接拿它当卡片源。
- 校验器会拒：缺字段、色板不认识、字幕与卡片对不上、镜头时长和与总时长不符、
  字幕超 18 字、意图超 20 字、镜头缺必填字段。

## 三、设计 token

```js
colorToken('night', 'ui', 'amber');   // '#FFB35C'
typeScale('night', 'v').mono;          // [16,18,20,22,24,32,40]
motionToken('night', 'captionIn');     // 'enter-fade'
spaceToken('night', 'margin');         // 56
```

- 两套色板（paper / night）× 横竖两画幅，各带字号阶、间距阶、动效 token
- 颜色 token 共 60 个（含地形色阶）
- 片子只许引用，不许写字面色值；越界由 linter 判失败
- 未知 token 抛错，不返回 undefined

## 四、动效卡

11 张卡（进场 / 出场 / 强调 / 转场 / 错位），是数据不是代码：

```js
motionAt('enter-rise', 7);  // { progress, props: { y, alpha } }
```

纯函数、帧的纯函数：同一帧永远同一个值。

## 五、体检报告

| 检查 | 内容 |
|---|---|
| manifest | 契约、时长和、字幕与卡片一致性 |
| style | 色板、字号阶、逐帧纪律（禁未播种随机 / 墙钟 / CSS 动画） |
| shots | 一镜一义、字卡≤两行、参数在源码里真实存在、钩子在 12 剪法内、与源码不漂移 |
| contrast | 影片实际用色对的对比度（AA 4.5 / 大字 3 / 图形 3），声明用色对硬判、色板全交叉仅提示 |
| layout | 构图与排版：主体在安全区内、主体≤60%、留白≥40%、重心在上中部、贴三分点、视线通道、单行字数、正文字号、行高 |
| visual | 真渲帧：黑场 / 过曝 / 高饱和 / 文字重叠 / 文字越界 / 文字对比度 |
| media | 分辨率、时长、音轨、响度（mean/max dB）、黑帧段 |

阻断式规则合计 40 条（风格 9 + 镜头卡 16 + manifest 契约 15），另有 11 项媒体探测，
外加五道审美检查（对比度 / 构图 / 中文排版 / 留白占比 / 分类色）——不合规则出不了片。
报告写到 `reports/<id>/report.md` 与 `report.json`。

## 六、实时预览

```powershell
node tools/ff.mjs preview --manifest codefilm/v5/film.manifest.json
# http://127.0.0.1:5173/__preview
```

拖时间轴＝逐帧预览（调用页面自己的虚拟时钟，与渲染器同一条路径）；改文件自动刷新。

## 七、画面质感（本轮新增）

| 能力 | 做法 | 代码 |
|---|---|---|
| 程序化表面 | 9 套配方（砂/岩/瓦/木/水/沥青/叶/金属），每套出反照率细节 + 法线 + 粗糙度 | `codefilm/v5/src/look.js` |
| 地形起伏 | 顶点位移（fractal noise），顶点共享不撕裂 | `look.js` `displaceSurface` |
| 接触暗部 | 顶点级接触阴影 | `look.js` `bakeContactShade` |
| 色调分级 | 每套色板一份 grade：饱和/对比/亮度 + 分离调色 + bloom 阈值 + 色散 | `look.js` `gradeFrame`、`tokens.js` |
| 桌面置景 | 参数化散置碎石/草丛/测量桩（405 零件 / 6808 面） | `tools/make_sandbox.py` |

## 八、零成本闭环

| 环节 | 工具 | 成本 |
|---|---|---|
| GLB 导入 | 无依赖 glTF 2.0 二进制读入器（节点 TRS 累积、Y-up→Z-up、米→毫米） | `engine/modules/glb.js`、`tools/obj2asset.mjs` |
| 建模 | agentcad-K1（自家，纯标准库）；任意 OBJ 走 `tools/obj2asset.mjs` 导入 | 0 |
| 画面 | three.js + Canvas2D，本机 Chromium | 0 |
| 口播 | Windows System.Speech（Huihui Desktop） | 0 |
| 音乐床 | ffmpeg lavfi 合成 | 0 |
| 封面 | 本机 Playwright 渲模板 | 0 |
| 字幕对齐 | TTS 实测时长 + 标点加权插值 | 0 |
| 体检 | 本机 node 检查器 | 0 |

## 八之二、本轮新增的物理与审片能力（2026-12-28）

| 能力 | 做法 | 代码 |
|---|---|---|
| 像素 + 文字门禁 | 真渲帧量死黑/过曝/高饱和/层次，逐文字盒量重叠/越界/对比度 | `engine/modules/audit.js`、`tools/audit_visual.mjs`、`player.js __auditFrame` |
| 光柱体积 | 加性光锥（顶亮底淡 + 法线柔边），可呼吸/摆动 | `engine/layers.js` `volumetric` |
| 粒子物理 + 碰撞 | 重力/风/阻力 + AABB 反弹，确定性可回放 | `engine/modules/physics.js`、`factory.js` `debris` |
| 体积雾（雾片） | 多层噪声雾平面，各自相位漂移 + 呼吸 | `engine/modules/mist.js`、`engine/layers.js` mist |
| Rapier 刚体预模拟 | 离线固定步长解算 → 轨迹缓存；回放只查表（rigid 图元） | `tools/bake_rigid.mjs` |
| 流体 flipbook | 离线稳定流体 → 每帧 alpha 网格，双线性放大回放（fluidbook 图元） | `tools/bake_fluid.mjs` |
| 逐顶点 AO | 路径追踪器打半球射线烘焙 AO，乘入顶点色 | `engine/modules/pathtrace.js` `bakeVertexAO`、`tools/bake_ao.mjs` |
| 路径追踪（离线 GI） | BVH + 余弦半球路径采样 + 阴影射线 → 线性 HDR → ACES 色调 → PNG 底板 | `engine/modules/pathtrace.js`、`tools/pathtrace.mjs` |
| 镜头母版库 | 8 个锁死构图母版（空镜/数据卡/双柱/网格/3D慢推/浅底标题/流体/点云）+ `shot_templates.mjs` |
| 一键看图包 | 网格版 + 字幕/主体放大裁片 + 逐盒 JSON + A/B 对比 | `tools/visual_review.mjs` |
| 3D 高斯泼溅 | 协方差矩阵 → 雅可比投影 → 2x2 特征分解 → 深度排序软件光栅（无 GPU） | `engine/modules/splat.js`、`engine/layers.js` `splat` |
| 2D 流体 | 稳定流体：半拉格朗日平流 + Jacobi 压力投影 + 染料密度 | `engine/modules/fluid.js`、`factory.js` `fluid` |
| 氛围光池 | 柔和径向底色，给暗画面真实影调层次 | `factory.js` `wash` |

## 九、边界与落后项

按 `docs/benchmark.md` 的口径，以下几项我们**落后**：

1. **出片吞吐**：本机实测整链 20–28 fps（1080×1920）。纯绘制只要 1.07–1.51 ms/帧，
   已超过 zerochrome 自述的纯引擎（150.65 fps ≈ 6.6 ms/帧）——**瓶颈在存帧不在渲染**，
   优化路径明确但本轮没做。相对 fframes（自述 30× 于 Remotion）仍差约一个数量级。
2. **冷启动**：浏览器引擎 0.53 s（2D）/ 1.38 s（3D），对方 Rust 引擎单帧冷启自述 47.83 ms，
   差约一个数量级，且是架构差异（浏览器 vs 原生）。
3. **风格广度**：4 套色板 × 2 画幅 ＝ 8 套 + 11 张动效卡 + 3 张生成艺术模板 + 9 套程序化表面；
   explainer-video 是 132 个模板、100+ 频道风格，仍差一个数量级。
4. **单帧画质上限**：已有贴图、起伏、接触阴影、分级，但仍无全局光照、无路径追踪、无后期抗锯齿与景深；
   达不到 Blender 级参考片的画质。逐条差距见 `docs/gaps.md`。
5. **美术指导**：我们目前是一套手调夜戏配色，缺少成规模的人工风格配方。
6. **终端本体**：真实命令输出进画面这一层还没做（vhs 那一半）。
7. **无浏览器渲染**：kinetograph 那种不依赖浏览器的路径还没评估。

这些差距不靠检查器能补：3–5 需要渲染技术栈与大量人工配方，1–2 需要换渲染后端，
6–7 是功能缺口。
