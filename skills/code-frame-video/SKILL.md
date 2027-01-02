---
name: code-frame-video
description: 用代码逐帧计算来生成短视频（代码影像 / Code Film）时使用：定色板与版式、排镜头与动效、写 manifest、抽帧看图改稿、渲染与验收。当用户要做「代码做视频」「逐帧视频」「代码影像」「程序化动画视频」「一帧一算的视频」「3D 沙盘短视频」时使用。不用于剪映式素材拼接或实拍剪辑。
---

# 代码逐帧视频（Code Film）

**一句话**：画面 = f(t)，一个虚拟时钟驱动所有图层，每帧可独立重算、可复现。

主线产线是 **manifest 驱动的通用播放器**（`engine/player.html` + `film.manifest.json`）。
仓库里 `codefilm/src/film.html`、`v2/`、`v3/`、`v4/` 是历史手写页面存档，**不是主线**，新片一律走 manifest。

## 一、四段流程（D 段强制看图改稿）

| 段 | 做什么 | 产出 | 约束 / 参考 |
|---|---|---|---|
| A 选题与深度 | 想清楚这支片让谁多懂一件事 | 一句话主题 + 3–7 个镜头卡 | `references/content-depth.md` |
| B 色板与版式 | 按题材选色板、决定 HUD 模式、排相机与图层 | manifest 骨架 | `tokens.js`（唯一色板与字号事实源） |
| C 逐帧组装 | 用现有图层与参数填内容，不写专属页面 | `film.manifest.json` | `docs/engine.md` 字段契约 |
| D 预览 → 看图 → 改参 → 出片 | 先渲关键帧截图自查，定点改参 1–3 轮，再全量出片 | 成片 mp4 + 体检报告 | 本文件第四、五节 |

## 二、七条铁律

1. **一帧一算**：禁 CSS animation/transition、禁 `setTimeout/setInterval` 驱动画面、禁读 `Date.now()` 墙钟。
2. **随机必须带种子**：用固定种子的 PRNG（如 mulberry32），禁无种子 `Math.random()`。
3. **样式走 token**：色值、字号、间距优先从 `tokens.js` 的色板 / `typeRoles` 取，不在组件里散落硬编码 hex 或 px 字号。
4. **一个镜头只讲一句话**：一镜一义；字幕单行 ≤ 18 字、每镜最多两行（镜头卡契约），舒适目标 ≤ 16 字。
5. **图层顺序别反**：需要 `grade` 的片，把 `grade` 放在**第一层**（它把底帧画到 `#c` 覆盖层），生成艺术 / 数据 / HUD 放它后面。
6. **物理与粒子必须可复现**：粒子位置用闭式公式（`y = f(t)`）或预烘焙轨迹查表，**禁止在 `update(t)` 里做 `pos += v*dt` 的增量积分**——跳帧或乱序渲染会错位。
7. **先过预览看图，再全量出片**：不许盲渲 540 帧后直接宣布完成。

## 三、现在真正有什么图层（共 9 种）

| 类型 | pass | 用途 | 常用 params |
|---|---|---|---|
| `scene3d` | scene | 沙盘 3D 场景与灯光 | `plan`（或用顶层 `scene`） |
| `route` | scene | 发光路线管 | `reveal: [t0, t1]` |
| `snow` | scene | 3D 粒子雪（运动学下落） | `count`, `stormWindow: [t0, t1]` |
| `grade` | frame | 色阶、分色、柔和高光辉光 | `bloom`（0–0.35，建议 ≤0.2） |
| `hud` | frame | 字幕、标注、可选监控风仪表 | `mode: 'minimal' \| 'full'`、`showMarkers`、`titleCard`、`titleAt`、`post` |
| `genart` | frame | 2D 生成艺术（`rain` / `blossom` / `swallow`） | `template`, `params`, `colors`, `startAt`, `endAt` |
| `field` | frame | 参数化背景图元（网格/波点/星点等 13 种） | `kind`, `params`, `color`, `opacity` |
| `data` | frame | 数据大字、柱状图、折线 | `spec`（`kind: figure \| bars \| line`）, `startAt`, `duration`, `endAt` |
| `terminal` | frame | 真实命令输出打字面板 | `startAt`（未到时整框隐藏）、`x`, `y`, `width` |

**HUD 选择原则**：默认 `minimal`（只有顶部克制信息条、标注、字幕、可选暗角颗粒）。`full`（角括号、镜头脊线、FRAME 计数、底部里程轨）只用于真正的沙盘/流水线纪录叙事，**不要给雨景、数据图表、敦煌色卡加假里程和 FRAME 仪表盘**。

## 四、审美红线（写给每一个使用本 Skill 的模型）

1. **高饱和色只能当点缀**：朱砂/亮橙/高纯青一类颜色面积控制在画面 **5%–10% 以内**，底色和中间调走低饱和。矿物色参考原色（`#FF461F` 等）不等于可以直接大面积铺屋顶；3D 场景色应降纯使用。
2. **三色以内 + 面积配比**：一套画面主色不超过 3 个，强调色只出现在最关键的一处。色板检查管的是“值合法”，不替你做减法。
3. **不叠字、不抢戏**：
   - 标题卡升起时场景标注会自动淡出（引擎已处理），其他时间不要让标注盖住主体脸部/关键结构；
   - 数据柱图的 `rect` 底边不要紧贴字幕区（引擎已加安全钳制，但母版本身要留呼吸空间）；
   - 字号和行高用 `typeRoles` 角色，不要同一屏出现五六种字号。
4. **别为炫技叠特效**：Bloom 默认很克制；体积/雾/粒子类效果宁少勿滥。先保证轮廓、层级、对比清楚，再加氛围。
5. **时间参数不写死**：镜头/标题/粒子的触发时间一律对齐 `manifest.duration` 和 `shots`，不要照抄 18 秒样片的时间点。

## 五、标准命令与看图自检闭环

### 0. 环境准备（一次）
```powershell
npm install                 # 安装本地 playwright-core
# 若没有 Chromium 缓存：npx playwright install chromium
# 若本机找不到 ffmpeg：pip install imageio-ffmpeg
# 可选环境变量：FF_PLAYWRIGHT=<模块路径>  FF_CHROMIUM=<chrome.exe 路径>
```

### 1. 新建骨架与预出片检查
```powershell
node tools/ff.mjs init codefilm/my-film
# ff check 默认要求成片已存在（用于发布验收）；
# 还没出片时显式加 --allow-missing-media 做预检查，报告会写明 media 为 SKIP：
node tools/ff.mjs check --manifest codefilm/my-film/film.manifest.json --allow-missing-media --skip-audio
```

### 1.5 选母版（不要自己摆版式）

`node tools/shot_templates.mjs list` 里是 8 个已锁死构图的镜头母版（深底空镜/数据大字卡/双柱对比/网格知识卡/3D 慢推/浅底大标题/流体空镜/点云）。
用 `apply <母版> <out.manifest.json> --copy ... --value ...` 生成，只填文案与数值，别改母版的图层栈与构图。

### 2. 抽关键帧截图（出片前必做）
每镜至少抽 **首帧、中点、尾帧** 三个时间点：
```powershell
node tools/preview_shots.mjs `
  --page "/engine/player.html?manifest=/codefilm/my-film/film.manifest.json" `
  --expect-manifest "my-film" `
  --times 0.2,1.5,3,5,7.5,10 --out shots/my-film-preview --width 1080 --height 1920
```

### 3. 模型必须实际读图自检（不可只打勾）
用读图/视觉能力查看上面生成的截图（小字区域裁切放大看），逐张回答这 6 个问题，并记录修改参数：
1. 第一眼看到的焦点是不是这一镜想讲的东西？（不是就先砍装饰、缩背景对比）
2. 有没有文字与文字、文字与关键形体、注释与字幕底板重叠或被裁切？
3. 高饱和色是不是铺得太满（超过 10%）？暗部有没有死黑成一片、亮部有没有糊成白块？
4. HUD 信息是否跟内容有关（有没有假里程、假数据、无关英文术语）？能不能再删一层？
5. 中文字形是否统一、对比度是否够（浅底深字、深底浅字，alpha 叠完仍清晰）？
6. 镜头切换有没有节奏变化，还是 7 个镜头全是一个机位缓慢横移？

**修改纪律**：只改 `manifest` 里的定点字段（`camera`、`scene.roles`、`layers[].params`、`shots` 文案），1–3 轮内收敛；每改一轮重新渲那几张问题时间点的截图复查。**禁止为了修一处文字重叠而把整份 manifest 或源码全篇重写。**

### 4. 全量出片与发布验收
```powershell
# 纯视觉片（无配音）快速出片（跳过配音与混音）：
node tools/ff.mjs build --manifest codefilm/my-film/film.manifest.json --skip-audio
# 或严格指定阶段：
node tools/ff.mjs build --manifest codefilm/my-film/film.manifest.json --stages validate,render,encode,check
# 单独跑发布体检（缺成片、黑屏、时长/尺寸不对、文字/参数漂移都会非零退出）：
node tools/ff.mjs check --manifest codefilm/my-film/film.manifest.json
```

## 五之二、可用图层（manifest 的 layers[].type）

| type | 作用 |
|---|---|
| scene3d | 3D 沙盘 + 灯光 + 地板 |
| route | 沿路径发光的路线 |
| snow | 3D 景内雪点 |
| grade | 色板分级（饱和/对比/分离调色/溢出） |
| terminal | 终端命令输出（逐行打字） |
| genart | 生成艺术模板（雨帘/群鸟/落花） |
| field | 图元（17 族：雨/雪/尘/星、网格/扫描/半调、散景、**wash 光池**、**debris 物理落屑**、**fluid 流体染料**、扫光/环绕/脉冲/波形/走字） |
| data | 数据图（figure 大数字 / bars 柱 / line 折线） |
| volumetric | 体积光柱（加性光锥，顶亮底淡，边缘渐隐） |
| splat | 3D 高斯泼溅点云（协方差投影 + 深度排序 + 软件光栅） |
| mist | 贴地体积雾片（3–5 层噪声平面漂移，不是全局均匀雾） |

离线底板：`tools/pathtrace.mjs` 对同一几何体做真实路径追踪（BVH + 余弦半球采样 + 阴影射线），出 PNG 静帧底板（spp 4 / 180×320 约 3 秒），补光栅器做不到的 GI/接触影。

离线底板： 对同一几何体做真实路径追踪（BVH + 半球采样 + 阴影射线），出 PNG 静帧底板（spp 4 / 180×320 约 3 秒），补光栅器做不到的 GI/接触影。
| hud | 版式层（顶栏/字幕/标题卡/刻度） |

## 六、体检到底查什么（诚实口径）

- `manifest`：契约、色板合法性、图层类型、时长和、字幕一致、场景灯光/角色色、引用的几何与源素材文件真实存在（`narration`/`terminal` 生成物未到阶段只告警）。
- `style`：源码正则审计色值与字号阶、禁未播种随机/墙钟/CSS 动画。它是**代码风格约束，不等于画面好看**。
- `shots`：镜头意图长度、字卡行数与字数、模板参数白名单与真实 `DEFAULTS` 对齐、沙盘参数在真实 JS 源码或 manifest 中有依据（绝不把卡片 JSON 自己拼进源码自证）、字幕源交叉核对（路径解析失败直接报错，不再静默跳过）。
- `layout`：**manifest 预检契约**（焦点框在安全区内、主体 1%–60%、声明留白 ≥40%、中文行字数、正文字号行高 token）。它读的是声明框，真实画面拥挤度必须靠第 3 步看图把关。
- `visual`：**像素 + 文字双层硬门禁**（`tools/audit_visual.mjs`，可独立跑，也是 `ff check` 的一环）。它在 headless Chromium 里渲真实帧，合成 `body 背景 → #gl → #c` 后直接量像素与文字盒：
  - 像素：死黑（luma<6）≤18%、过曝（luma>250）≤6%、高饱和（S>0.65 且 luma>18）≤12%、明度层次 p90−p10 ≥24。阈值可在 manifest 里写 `visualGate: {deadBlack, blownWhite, highSat, minRange}` 覆盖。
  - 文字：盒间重叠 ≥12px² 判重叠、越出安全区判越界、WCAG 对比度（大字 h≥24 用 3:1，其余 4.5:1）；对比度用**盒外一圈像素的中位亮度**当背景，淡入中（ink alpha <0.5）的文字不判对比度。
  - 抽样点取片长中间稳态段（前 1.0s / 后 1.0s 的 HUD 淡入淡出不算），默认 6 点等距。
- `media`：真实跑 ffprobe/ffmpeg 检测分辨率、时长（±容差）、音轨（预期有音轨时）、≥0.4s 黑段，并抽取中段帧缩略像素验证不是黑片（平均亮度 <4/255 判失败）。

## 六之二、电影感工艺手册与镜头防假自检（融合 Nano Code2Video 方法论补充）

补充参考手册 2：`skills/code-frame-video/references/oss-harvest-playbook.md`（吸收 Motion Canvas / Manim 缓动、auto-editor 节奏阈值、Remotion 局部时间窗等其他开源项目实证机制）。治「镜头像 PPT 慢推、缺细节展示」可用 `tools/edit_rhythm_director.mjs` 把长镜头切分为 2~4 秒细节跳切镜头组（输出已通过 `validateManifest` 契约测试）：
  `node tools/edit_rhythm_director.mjs --manifest <film.manifest.json> --out <report.json> --subject-height 1.3`

出片/写 manifest 前建议阅读补充参考手册：`skills/code-frame-video/references/craft-playbook.md`（把 Nano Code2Video 工艺卡心法翻译成了 FF 原生图层参数配方、景别「切镜三变」铁律、5 类题材分镜配方与 20 条冷读自查）。配套两个本地自检工具（纯新增独立文件，不依赖集群/Blender）：
- 出片前镜头语言/伪切镜审计（景别分布、相邻机位是否重复、给出替换机位参数）：
  `node tools/shot_language_audit.mjs --manifest <film.manifest.json> --subject-height 1.3 --out <report.json>`
- 预览帧「一眼假」特征机检（死背景展台占比、高光死白、1:1 边缘糊化、运镜死匀速等）：
- 镜头构图/机位候选提案（Nano DP 多候选盲选思路，为某镜头生成 3 套差异化机位候选，可加 `--apply A|B|C` 另存应用后的新 manifest，不改原文件）：
  `node tools/candidate_director.mjs --manifest <film.manifest.json> --shot 0 --out <out_dir>`
- 本地离线口语配音（Qwen3-TTS 本地 GPU 推理、零云端 API、带口语情绪指令与语速控制）：想替代在线 `edge-tts` 播音腔时，在 manifest 写 `"audio": {"voice": "tools/local_neural_voice.py", "ttsStyle": "casual_chat"}`（可选 `craft_story`/`casual_chat`/`curious_highlight`/`warm_share`），`ff build` 的 voice 阶段会直接产出与原版同契约的 `audio/narration.wav` 与 `assets/narration.json`（自动贴合字幕时间窗）。

  `python tools/visual_tells_detector.py --frames-dir <抽帧目录> --manifest <film.manifest.json> --out <report.json>`

## 七、红线

- **版权**：参考账号只学形式不搬形象；开源材质/字体注意协议（CC BY-NC 不进商业内容）。
- **平台合规**：AI 生成内容按平台要求标注；不用于无人直播/录播挂机。
- **零按次计费**：默认链路不依赖按秒/按张付费的云渲染服务。
