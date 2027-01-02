# Nano 之外：其他开源影像/剪辑项目实证吸收方案

回答尚总的问题：除了 Nano Code2Video，还有哪些开源项目值得吸收进 FunctionForge-Video（下称 FF）。本文所有 GitHub 元数据均来自 2027-01-02 对 `https://api.github.com/repos/<owner>/<repo>` 的真实请求（请求头 `User-Agent: Doubao-FF-Research`，超时 10 秒），原样摘录在 `raw_oss_evidence.json`；核心机制摘录均来自真实抓取到的源码/README 文件（`raw_doc_evidence.json` 记录了 URL、HTTP 状态码和带行号的原文命中行）。FF 侧参数全部先读本地 `D:\projects\FunctionForge-Video\engine` 与 `tools` 源码核实，标明文件与行号，未核实的一律不写。

抓取环境说明（证据缺口如实记录）：本机网络对 `raw.githubusercontent.com` 直连不通（连接超时），GitHub API 限流后改用 jsDelivr 公开 CDN（`https://cdn.jsdelivr.net/gh/<owner>/<repo>@<分支>/<路径>`）抓取原文，文件路径先用 jsDelivr 文件清单 API 与 GitHub contents API 双重核实，证据等级不变（仍是官方仓库原文，200 状态码与行号都在 JSON 里）。

## 第一部分：六个项目真实查证元数据表

| 仓库 | Star 数 | License | 最近 push（UTC） | 语言 | 核心强项一句话 |
|---|---|---|---|---|---|
| motion-canvas/motion-canvas | 21,897 | MIT | 2026-07-02T20:01:32Z | TypeScript | 用生成器函数 `yield` 编排时间轴，补间与信号驱动的声明式代码动画 |
| remotion-dev/remotion | 83,032 | NOASSERTION（自定义许可，非 OSI 开源） | 2027-01-02T10:58:58Z | TypeScript | React 组件逐帧渲染视频，Sequence 局部时间坐标系让图层只关心自己的相对帧 |
| 3b1b/manim | 98,493 | MIT | 2026-09-09T16:23:48Z | Python | 数学动画的 rate_func 缓动函数族与 lag_ratio 错峰编排，镜头/变换设计教科书 |
| WyattBlue/auto-editor | 6,745 | Unlicense | 2027-01-02T06:37:40Z | Nim（已从 Python 重写） | 按音频响度/动作量阈值自动剪掉“死区”，用 margin 参数控制成片节奏松紧 |
| mifi/lossless-cut | 47,929 | GPL-2.0 | 2026-12-30T07:37:14Z | TypeScript | 无损剪切围绕关键帧做文章：切点自动吸附最近关键帧，smartCut 只在必要时重编码 |
| mltframework/mlt | 1,908 | LGPL-2.1 | 2027-01-02T03:27:09Z | C | 专业剪辑内核的关键帧动画通用结构（mlt_animation）与滤镜链式合成 |

以上六条记录在 `raw_oss_evidence.json` 中全部为 `http_status == 200`，star 数、License、push 时间与 API 返回逐字段一致（表中数字即 JSON 中 `stargazers_count`、`license.spdx_id`、`pushed_at` 的原样转录，严禁手工改数）。第七候选 `olive-video-editor/olive` API 返回 404（仓库不存在或已迁移），按任务书换成了上表六个全部成功。

### 各项目文档/源码真实摘录（证据等级：源码原文级）

- **Remotion**：抓到 `packages/core/src/Sequence.tsx` 与 `packages/core/src/use-current-frame.ts`（均 200）。`Sequence.tsx` 头部即引入 `AbsoluteFillElement`、`use-audio-frame` 等，配合仓库公开的 `useCurrentFrame`/`calculateRelativeFrame` 概念：Sequence 给子树一个以自己的 `from` 为原点的时间坐标系，子组件拿到的 `currentFrame` 是相对帧，音频同步由 `useAudioFrame` 在同一坐标系内对齐。
- **Motion Canvas**：抓到 `packages/core/src/tweening/timingFunctions.ts`（第 3 行 `export interface TimingFunction`，第 16/22/28/35/41 行分别是 `easeInSine`/`easeOutSine`/`easeInOutSine`/`easeInQuad`/`easeOutQuad`，统一签名 `(value, from = 0, to = 1)`）与 `packages/core/src/tweening/spring.ts`（第 7 行起 `decorate(spring, threadable())`，`spring` 是可挂进生成器线程的补间函数）。
- **Manim（3b1b 社区版，源码包为 manimlib）**：抓到 `manimlib/utils/rate_functions.py`（第 43 行 `there_and_back`、第 48 行 `there_and_back_with_pause(t, pause_ratio=1/3)`、第 79 行 `squish_rate_func`——把任意缓动曲线“压进”时间窗某个区间的组合器）与 `manimlib/animation/animation.py`（第 20 行 `DEFAULT_ANIMATION_LAG_RATIO = 0`，第 33 行 `lag_ratio: float`、第 34 行 `rate_func: Callable[[float], float] = smooth`——每个动画自带缓动函数与错峰比例）。
- **auto-editor**：抓到官方 `README.md`（200）。第 3 行自述“通过分析音频响度等多种方法自动剪视频”；第 28~38 行：用 `--margin` 改变成片节奏（pace），默认 0.2 秒，可写成 `--margin 0.3s,1.5sec` 区间；第 47~48 行：`--edit motion:threshold=0.02` 剪掉动作量低于 2% 的段落；第 50 行：默认剪辑规则是 `--edit audio:threshold=0.04,stream=all`；第 59~60 行：`threshold` 永远是 edit-method 的第一个参数，可用 `(or audio:0.03 motion:0.06)` 组合“或”逻辑。
- **LosslessCut**：抓到 `src/renderer/src/hooks/useKeyframes.ts`（第 8 行引入 `readFramesAroundTime`、`findNearestKeyFrameTime`，围绕当前时间读关键帧窗口）与 `src/renderer/src/smartcut.ts`（第 5 行 `readKeyframesAroundTime`/`findNextKeyframe`/`findKeyframeAtExactTime`，第 13 行 `needsSmartCut` 先查精确关键帧、找不到才降级智能重切）。
- **MLT**：抓到 `src/framework/mlt_animation.c`（第 42 行 `struct mlt_animation_item_s`、第 52 行 `mlt_animation_s`——滤镜参数通用的“时间/进度→值”关键帧条目结构，qt 混合滤镜的 `rect`/`opacity` 等属性都复用它做关键帧动画）。

## 第二部分：三条最适合 FF 吸收的机制（纯 JS / manifest 层落地，不引重型框架）

先交代 FF 现状（全部本地源码核实）：FF 是一支 manifest 驱动、逐帧纯函数算画面的引擎。`tools/manifest.mjs:50` 的 `validateManifest` 校验 `fps`、`duration`、`layers` 等必填字段；`tools/manifest.mjs:76~99` 规定每个 shot 必须带 `id`、`name`、`dur`、`intent`、`art`、`captions`、`sfx`、`hooks` 八个字段且 `dur` 之和必须等于 `duration`；`tools/manifest.mjs:100~111` 要求每条 cue 必须有 `at`、`until`、`text` 且不越片尾。镜头运镜由 `engine/modules/camera.js:58` 的 `cameraAt(keys, t)` 采样，返回 `pos`、`look`、`fov` 三件套，第 72 行把归一化进度硬编码送进 `easeInOutCubic`（该函数定义在同文件第 38 行）；`engine/modules/timeline.js` 提供共享的时间工具：第 5 行 `clamp01`、第 6 行 `range`、第 15 行 `smooth`（smoothstep）、第 30 行 `spring(frame, delay, fps, stiffness = 150, damping = 14, mass = 0.75)` 阻尼弹簧，`engine/modules/hud.js:13` 整行导入这四个函数使用（第 580 行 `spring(frame, Math.round(TITLE_AT * FPS), FPS, 120, 16, 0.9)` 是标题弹入的真实调用）。字幕逐字揭示已经跟配音词级时间戳挂钩：`engine/modules/hud.js:546` 用 `clamp01((t - words[i].t) / 0.1)` 按词时间戳点亮字形，词表来自 `engine/player.js:118~119` 加载的 narration `lines[].words`（HUD 还支持 `wordReveal: false` 关闭逐字揭示，见 `engine/modules/hud.js:732`，词时间戳之外的降级进度走 `engine/modules/hud.js:547`）。构图门禁同样早已参数化：`engine/modules/composition.js:307` 读取 `composition.focus` 区域，第 351~353 行用 `composition.whitespace` 对照 `LAYOUT_RULES.minWhitespaceRatio` 报留白不足——机制二的局部窗口就加在这套 focus/whitespace 约束之上。音画对齐已有量化门禁：`tools/sfx_mix.py` 第 54~55 行定义 `LAG_WARN_SEC = 0.50`、`OVERRUN_WARN_SEC = 0.20`，第 330~353 行 `alignment_report` 逐句计算配音行起点 `line_start` 与字幕起点 `cue_at` 的 `lag`、结尾的 `overrun` 并产出告警。画面门禁 `visualGate`（`tools/vessel_reel.mjs:315` 取值 `deadBlack: 0.20, blownWhite: 0.08, highSat: 0.20, minRange: 24`）与 `checks` 检查数组（schema 枚举 `manifest`/`style`/`shots`/`layout`/`visual`/`media`）是 FF 已有的“自动门禁”骨架。下面三条机制全部长在这套骨架上，不新增运行时依赖。

### 机制一（治“剪辑像 PPT、节奏平”）：auto-editor 的响度阈值 + margin 节奏区间 → FF 的 shot 静默压缩建议门禁

**原理**：auto-editor 把“节奏”变成了一个可计算的二元组——先用阈值把响度低于 `audio:threshold=0.04`（默认）的“死区”剪掉，再用 `--margin 0.2s` 或区间 `0.3s,1.5s` 决定每段剪口两侧保留多少余量：margin 调小节奏变紧、调大变松。它不生成内容，只做“哪里该跳切、该多紧”的量化裁决，这与 FF “门禁只报警、不改创作”的哲学完全同构。

**FF 落点**（真实参数均已核对）：FF 的 `tools/tts_voiceover.py` 产出的 narration JSON 每行自带 `start`/`end` 秒级时间戳（`tools/sfx_mix.py:337~338` 就在读这两个字段），`engine/player.js:118~119` 已把 `lines[].words` 装进播放上下文。因此**不需要任何音频解码分析**，纯在 manifest/工具层比较三个既有数字就能落地：相邻旁白行的空隙 `gap = lines[i+1].start - lines[i].end`、单镜头时长 `shots[].dur`（校验见 `tools/manifest.mjs:90`）、片长 `duration`。建议在 `tools/manifest.mjs` 的 `validateManifest` 里加一组警告（只警告不报错，与 `tools/manifest.mjs:78` 现有“无 shot 卡只出警告”同一风格）：`gap` 超过 `rhythm.silenceThreshold` 判“死区未剪”，`gap` 小于 `rhythm.marginMin` 或镜头间无呼吸判“节奏过紧”，连续两个 shot 的 `dur` 完全相同且超过 `rhythm.flatRun` 判“节拍平板”。`rhythm` 为 manifest 新增可选对象，不动任何现有必填字段。

**改造前（现状，节奏平）**：

```json
{
  "shots": [
    { "id": "s1", "name": "开场", "dur": 4.0, "intent": "抛出问题", "captions": ["为什么你的片子像PPT"], "sfx": [], "hooks": ["首帧封面"] },
    { "id": "s2", "name": "论证", "dur": 4.0, "intent": "给出证据", "captions": ["数据摆在这里"], "sfx": [], "hooks": ["进度承诺"] },
    { "id": "s3", "name": "收尾", "dur": 4.0, "intent": "收束行动", "captions": ["现在就动手"], "sfx": [], "hooks": [] }
  ],
  "duration": 12
}
```

**改造后（吸收 margin 区间与静默阈值思想，节奏有松有紧）**：

```json
{
  "rhythm": { "silenceThreshold": 0.45, "marginMin": 0.15, "marginMax": 1.5, "flatRun": 2 },
  "shots": [
    { "id": "s1", "name": "开场", "dur": 2.2, "intent": "抛出问题", "captions": ["为什么你的片子像PPT"], "sfx": ["whoosh@0.0"], "hooks": ["首帧封面"] },
    { "id": "s2", "name": "论证", "dur": 6.4, "intent": "给出证据", "captions": ["数据摆在这里", "逐条对齐给你看"], "sfx": ["click@1.2"], "hooks": ["进度承诺"] },
    { "id": "s3", "name": "收尾", "dur": 3.4, "intent": "收束行动", "captions": ["现在就动手"], "sfx": ["thud@0.4"], "hooks": [] }
  ],
  "duration": 12
}
```

三镜头时长从 4/4/4 变成 2.2/6.4/3.4（短促开局、长论证、干脆收尾），`rhythm` 块把 auto-editor 的 threshold/margin 语义翻译成 FF 的门禁阈值；sfx 声明写法 `"whoosh@0.0"` 即 `tools/sfx_mix.py:271~277` 已支持的“名字@镜头内偏移秒”格式，无需新解析器。**代价与副作用**：一个纯函数检查器约几十行，零渲染开销；副作用是旁白时间戳若缺失（未跑 TTS）则检查跳过，必须在报告里如实标“未核验”，防止假绿。

### 机制二（治“配音/音效与画面动作不同步”）：Remotion 的 Sequence 局部时间坐标系 → FF 图层局部帧窗口

**原理**：Remotion 的核心不是“渲染快”，而是时间坐标系设计：`<Sequence from={30} durationInFrames={90}>` 给子树一个独立坐标系，子组件里的 `useCurrentFrame()` 从 0 起算，音频用 `use-audio-frame`（见 `Sequence.tsx` 第 14 行引入）在同一局部系里对齐——图层永远不需要知道自己在整片的绝对秒数，同步误差只在“窗口起点”一处产生。FF 的 sfx 已经有这个雏形：`tools/sfx_mix.py:283` 里 `at` 默认按镜头内相对偏移解释，`:289` 才加上 `shot.start` 换算成绝对落点，`:285` 的 `abs` 标志保留绝对写法逃生门——这正是 Sequence 思想在音效域的落地，值得推广到画面图层。

**FF 落点**（真实参数均已核对）：`engine/layers.js` 的 icons 图层第 550~551 行读 `at`/`startAt` 与 `endAt`（秒），第 558~559 行乘 `fps` 换成绝对帧，第 563 行 `smooth(frame, startFrame, startFrame + fadeFrames)` 淡入——窗口内部动画全部基于绝对帧；对比 `engine/modules/hud.js:546` 的字幕逐字揭示用的是 cue 局部相对量。两条路线并存导致改镜头时长时图层内部动画跟着漂移。吸收做法：给图层 `params` 增加可选 `from`/`span`（局部帧窗口），图层内部一律先算 `localFrame = frame - start * fps` 再在 `[from, from + span]` 内做补间；`engine/modules/timeline.js:6` 的 `range(t, a, b)` 天然就是“相对进度”计算原语（clamp 到 0..1），补一个 `localFrame` 辅助函数即可，不新增文件。manifest 层已有配套的窗口参数可复用：`engine/layers.js` 各图层通用 `startAt`/`endAt`/`fade`（icons 图层第 550~552 行），以及 data 图层在 shot_templates 里的真实用法 `startAt: 0.6, duration: 1.6, endAt: ...`（`tools/shot_templates.mjs:155`）。

**改造前（图层关心全局时间，动镜头要跟着改一堆绝对秒）**：

```json
{
  "layers": [
    { "type": "icons", "params": { "at": 7.2, "endAt": 10.8, "fade": 0.4, "icons": [{ "name": "gear", "x": 0.3, "y": 0.4 }] } }
  ]
}
```

**改造后（局部坐标系：窗口起点一处对齐，内部动画只关心相对帧）**：

```json
{
  "layers": [
    {
      "type": "icons",
      "params": {
        "at": 7.2, "endAt": 10.8, "fade": 0.4,
        "from": 0, "span": 108,
        "icons": [{ "name": "gear", "x": 0.3, "y": 0.4, "appearAt": 12, "settleAt": 40 }]
      }
    }
  ]
}
```

`from: 0, span: 108` 声明“这层在自己的 0~108 帧里演完”，`appearAt`/`settleAt` 是局部帧；今后把 `at` 从 7.2 挪到 8.0，层内动作相对关系不变，与配音的相对对齐由 `alignment_report`（`tools/sfx_mix.py:330`）继续用 `lag`/`overrun` 双阈值把关。**代价与副作用**：`engine/layers.js` 各图层要加一个局部帧换算入口（机械改动，每个图层几行）；副作用是新增参数必须同步进 `engine/schema.json` 的 layer `params`（该文件本来就允许自由 object，见其第 128~130 行，向后兼容）；老的绝对写法继续有效，不破坏存量片子。

### 机制三（治“镜头运动千篇一律”）：Manim 的 rate_func 函数族 + Motion Canvas 的 TimingFunction 统一签名 → FF 相机关键帧自带缓动类型

**原理**：Manim 每个 Animation 构造时就带 `rate_func`（`manimlib/animation/animation.py:34`，默认 smooth）和 `lag_ratio`（第 33 行，多子对象错峰启动比例），并用 `squish_rate_func`（`rate_functions.py:79`）把任意曲线压进时间窗的子区间，`there_and_back_with_pause`（第 48 行）连“过去—停顿—回来”这种镜头呼吸感都是一个可命名函数。Motion Canvas 则证明工程化做法：所有缓动统一签名 `(value, from = 0, to = 1)`（`timingFunctions.ts:16~41`），于是缓动可以做成查表、可枚举、可校验——运镜气质从“写死”变成“数据”。

**FF 落点**（真实参数均已核对）：FF 相机唯一缓动入口在 `engine/modules/camera.js:72`——`cameraAt` 把段内进度硬编码送进 `easeInOutCubic`（engine 源码里真实存在的相机缓动只有这一条），所以全片每个推、拉、摇、移的速度曲线气质完全一样，这就是“镜头运动千篇一律”的直接根因；但查表所需的“配方”其实都已散落在仓库里：`engine/modules/timeline.js:15` 有 smoothstep 版 `smooth`、第 30 行有 `spring`，`tools/manifest.mjs:254` 生成的时间轴模块带 `easeOutCubic`，`engine/modules/data.js:51` 的数据增长动画则是把三次缓出内联写成 `eased = 1 - Math.pow(1 - progress, 3)`——缺的只是“关键帧自己声明用哪个”这一步。改造：给 `timeline.camera` 关键帧对象加可选 `ease` 字符串（枚举照 Motion Canvas 风格取 `linear`/`smooth`/`easeInCubic`/`easeOutCubic`/`easeInOutCubic`/`spring`），`cameraAt` 内查表取函数、缺省仍走 `easeInOutCubic`——默认行为不变，存量片子零影响；关键帧字段 `t`/`pos`/`look`/`fov` 均为真实存在（`tools/manifest.mjs:302` 逐字段生成，`engine/modules/camera.js:74~76` 逐字段插值）。

**改造前（每段运镜都是同一条 S 曲线）**：

```json
{
  "timeline": {
    "camera": [
      { "t": 0, "pos": [0, 1.6, 5], "look": [0, 0.8, 0], "fov": 40 },
      { "t": 3, "pos": [1.2, 1.2, 2.4], "look": [0, 0.8, 0], "fov": 34 },
      { "t": 6, "pos": [1.2, 1.2, 2.4], "look": [0, 0.8, 0], "fov": 34 }
    ]
  }
}
```

**改造后（推镜快进缓停、定段呼吸，气质各异且可被镜头语言审计复核）**：

```json
{
  "timeline": {
    "camera": [
      { "t": 0, "pos": [0, 1.6, 5], "look": [0, 0.8, 0], "fov": 40, "ease": "easeOutCubic" },
      { "t": 3, "pos": [1.2, 1.2, 2.4], "look": [0, 0.8, 0], "fov": 34, "ease": "spring" },
      { "t": 6, "pos": [1.2, 1.2, 2.4], "look": [0, 0.8, 0], "fov": 34, "ease": "linear" }
    ]
  }
}
```

`ease: "spring"` 复用 `engine/modules/timeline.js:30` 的弹簧（`stiffness`/`damping`/`mass` 默认 150/14/0.75，落点带轻微过冲，适合“怼到脸上”的强调镜）；改动集中在 `cameraAt` 一个函数内约十行查表。改完必须过 `tools/shot_language_audit.mjs` 复核，它的相邻镜头冗余判定常量 `REDUNDANT_POS_DIST = 0.35`、`REDUNDANT_ANGLE_DEG = 8`、`REDUNDANT_FOV_DELTA = 5`（该文件第 31~33 行）保证“换了缓动但机位仍原地踏步”的假换镜会被抓出来。**代价与副作用**：`ease` 是纯增量字段，schema（`engine/schema.json:78~92` 对 timeline 内部只做宽松 object 约束）无需收紧即可兼容；副作用是 spring 缓动段内可能过冲越位，需要审计脚本对 `pos` 下限 `MIN_CAMERA_Y = 0.25`（第 29 行）做越界检查后才能放开。

### 附带一条低成本门禁思路（LosslessCut/MLT）

LosslessCut 的裁决逻辑是“先找精确证据，找不到才降级”：`smartcut.ts:22` 先 `findKeyframeAtExactTime` 精确匹配关键帧，落空才走 `findNextKeyframe` 吸附最近关键帧。翻译成 FF 门禁语言：视觉门禁 `visualGate`（`tools/vessel_reel.mjs:315`，参数 `deadBlack`/`blownWhite`/`highSat`/`minRange`）复核 cue 对齐时，也应先要求 `cue.at` 与配音行 `start` 的 `lag` 在精确容差内（现有常量 `LAG_WARN_SEC = 0.50` 是第一档），超一档再降为“吸附到最近的 shot 边界”建议，而不是直接放行。MLT 的 `mlt_animation_item_s`（`mlt_animation.c:42`）则印证：把“时间→值”关键帧做成独立于具体滤镜的通用数据结构，FF 未来若把 `ease` 从 camera 推广到 HUD/数据图层，应一次抽象成共享的 key track，而不是每个图层各写一份插值。

## 明确不吸收清单（防审美污染）

Remotion 的 React/无头浏览器渲染管线不吸收——FF 是零依赖纯 Canvas 逐帧引擎，引入 React 等于换心脏；Remotion 的 License 是 `NOASSERTION`（自定义商业许可），只吸收“局部时间坐标系”这一公开概念，不复制其源码。Remotion 的 `calculateRelativeFrame` 这类符号在 FF 源码中不存在（已全文检索确认），本文所有新增参数名都明确标注为“建议新增”，与“真实存在”严格区分。Blender 系与任何需要 Slurm/集群的方案按题设红线整体排除。Manim 只借 rate_func/lag_ratio 的数学，不借它的场景对象体系（与 FF 的 manifest 单文件真源哲学冲突）。

## 落地优先级与验收口径

1. 机制三先行（改动面最小、治“千篇一律”最见效，审计工具现成）；2. 机制一次之（纯 manifest 层检查器，喂现有 narration JSON 即可跑）；3. 机制二最后做（涉及多图层入口改造，等前两条在下一支片子上验证后再推）。三条全部完成后，`checks` 数组（`engine/schema.json:175~186`）扩为可选含 `rhythm`，验收口径是：审计报告里节奏告警清零、`alignment_report` 的 `max_lag` 不超过 0.5 秒、相邻镜头过 `shot_language_audit` 冗余判定不报“假换镜”。
