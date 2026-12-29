# 函数锻造 · FunctionForge Video

**程序化视频产线。一份 manifest 进去，一支可复现的片子出来，外加一份体检报告。**

零云、零按次计费、零素材库存。渲染用本机 Chromium + three.js，口播用 Windows 本机语音，
音床用 ffmpeg 合成，封面用本机 Playwright 渲模板。
（说明：仓库自带 `tools/make_sandbox.py` 是自包含的参数化几何生成器，产出 `schema: "agentcad/1"` 字段的 JSON；
任意 `.obj`（agentcad-K1 / Blender / SketchUp 导出）用 `node tools/obj2asset.mjs --in x.obj --out codefilm/x/assets/model.json --part name` 直接导入，几何路径会校验文件存在。）

## 快速开始

```powershell
git clone git@github.com:SXQ0607/FunctionForge-Video.git
cd FunctionForge-Video
npm install                          # 安装本地 playwright-core（无 Chromium 缓存时再跑 npx playwright install chromium）
# 本机没有 ffmpeg 时可装：pip install imageio-ffmpeg

node tools/ff.mjs init codefilm/my-film      # 生成可直接出片的 manifest 骨架
# 先抽关键帧截图并看图改参（详见 skills/code-frame-video/SKILL.md 第五节）
node tools/ff.mjs build --manifest codefilm/my-film/film.manifest.json --skip-audio
node tools/ff.mjs check  --manifest codefilm/my-film/film.manifest.json
```

出片 = 渲染 + 编码 + 混音 + 封面 + 体检。耗随机型与捕获路径变化较大（`docs/benchmark.md` 数字为加程序化材质前测得，仅作历史量级参考，需重测）。

## 架构

```text
film.manifest.json      一支片子的全部描述：引擎 / 色板 / 图层栈 / 相机 / 字幕 / 镜头卡 / 输出
      │
      ├─ engine/player.js    播放器：读 manifest → 实例化图层 → 一个时钟驱动全部
      ├─ engine/layers.js    图层注册表：加一种画面元素 = 加一个图层
      ├─ engine/modules/     实现：场景、材质、分级/辉光、路线、版式 HUD、终端、数据、生成艺术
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
  scripts/tokens.js    设计 token：六套色板（paper/dunhuang/cinema/dawn/studio/night）× 横竖画幅
  scripts/motion.js    动效卡：11 张，纯函数
  scripts/style.js     风格的唯一事实源（从 tokens 转出）
  scripts/audit_style.mjs  风格检查器
  references/          方法论：风格规范、内容深度、逐帧实现、美术参考、生态地图
tools/
  ff.mjs               产线 CLI（build / check / preview / stages / init）
  stages.mjs           阶段注册表：加能力＝加一个阶段
  manifest.mjs         manifest 校验器 + 时间轴生成
  report.mjs           体检报告（JSON + Markdown）
  audit_visual.mjs     像素 + 文字门禁（渲染真实帧量死黑/过曝/高饱和/层次/文字重叠越界对比度）
  shot_templates.mjs   8 个锁死构图的镜头母版（list / apply）
  visual_review.mjs    一键看图包（网格版 + 局部放大 + JSON + A/B 对比）
  test_pipeline.mjs    单元测试
  make_sandbox.py      沙盘几何生成脚本（纯标准库自包含生成，打 agentcad/1 schema 标签）
  obj2asset.mjs       任意 OBJ / GLB 导入成引擎几何资产（OBJ v/vn/f 解析 + GLB glTF2 读入、米→毫米、Y-up→Z-up）
  pathtrace.mjs       离线路径追踪出 PNG 底板（BVH + 余弦半球采样 + ACES 色调）
  bake_ao.mjs         离线烘焙逐顶点环境光遮蔽（路径追踪半球采样 → assets.ao）
  bake_rigid.mjs      Rapier 预模拟刚体 → 轨迹缓存（浏览器只查表）
  bake_fluid.mjs      流体做离线 flipbook → 每帧 alpha 网格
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
# 发布体检（缺成片即判失败）：
node tools/ff.mjs check --manifest codefilm/v5/film.manifest.json
# 还没渲染成片时的预检查（明确跳过 media，报告结论写“预检查通过”，绝不冒充“可以出片”）：
node tools/ff.mjs check --manifest codefilm/v5/film.manifest.json --allow-missing-media --skip-audio
```

| 检查 | 内容 |
|---|---|
| manifest | 契约、色板合法、时长和、字幕与卡片一致、图层类型、灯光/角色色、引擎与素材文件在磁盘存在 |
| style | 色板、字号阶（按当前 manifest 色板与画幅）、逐帧纪律（禁未播种随机 / 墙钟 / CSS 动画） |
| shots | 一镜一义、字卡 ≤ 两行、参数经 JS 源码/manifest 真实谓词核对（不再把卡片 JSON 拼进源码自证）、字幕源核对 |
| layout | **预检声明契约**：焦点框在安全区内、主体 ≤60%、声明留白 ≥40%、单行 ≤40 字；真实画面留白与遮挡需看图核对 |
| media | 分辨率、时长容差、音轨（预期有声时）、≥0.4s 黑段，并抽中段帧像素验证非黑片（平均亮度 <4/255 判失败） |

`ff build` 末尾的 `check` 会强制要求成片存在并通过媒体像素检查，任一检查红则退出码非零。注意：机器体检只能证明“文件没坏、风格守纪”，不能替代看截图审片；审美自检流程见 `skills/code-frame-video/SKILL.md` 第五节。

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
