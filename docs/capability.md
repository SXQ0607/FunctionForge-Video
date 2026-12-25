# 能力内核：一条命令出片，出片前自己查

整理：2026-12-26 ｜ 零成本、零付费服务、零素材库存。

## 一、一条命令

```powershell
node tools/ff.mjs build --manifest codefilm/v5/film.manifest.json
```

这条命令按顺序做完：校验 manifest → 由 manifest 重新生成时间轴 → 逐帧渲染 →
编码 → 合成口播与音乐床 → 出封面 → 跑四道检查 → 写体检报告。
**任何一道检查不通过，进程退出码非零，片子不许发。**

子命令：

| 命令 | 作用 |
|---|---|
| `ff build` | 全流程出片并体检 |
| `ff check` | 只跑体检（片子已出） |
| `ff preview` | 实时预览：拖时间轴看帧，改文件即刷新 |
| `ff cover` | 只出封面 |
| `ff init` | 新建一个 manifest 骨架 |

## 二、manifest：一份 JSON 定义一支片子

```json
{
  "schema": "functionforge/film@1",
  "id": "sandbox-v5",
  "template": "codefilm/v5/film_v5.html",
  "palette": "night",
  "format": "v",
  "fps": 30,
  "duration": 18,
  "timeline": { "camera": [...], "cues": [...], "chapters": [...] },
  "shots": [ { "id": "s1", "dur": 3.4, "intent": "...", "captions": [...] } ],
  "output": { "video": "...", "cover": "...", "frames": "...", "reportDir": "..." }
}
```

- 时间轴是**生成的**（`node tools/manifest.mjs timeline <manifest> <out.js>`），
  所以字幕、画面、声音共用一份时间轴，不会各说各话。
- manifest 同时是**镜头配方卡**：检查器直接拿它当卡片源，卡上写的参数
  必须在源码里真实存在（`SCENE_PARAMS` + 源码防漂移）。
- 校验器会拒绝：缺字段、色板不认识、字幕与卡片对不上、镜头时长和与总时长不符、
  字幕超出 18 字。

## 三、token：风格是数据，不是习惯

```js
import { colorToken, typeScale, motionToken } from './tokens.js';
colorToken('night', 'ui', 'amber');   // '#FFB35C'
typeScale('night', 'v').mono;          // [16,18,20,22,24,32,40]
motionToken('night', 'captionIn');     // 'enter-fade'
```

- 两套色板（paper 纸墨 / night 夜戏）× 横竖两画幅，各带字号阶
- 颜色、字号、间距、动效全部有名字；片子只许引用，不许写字面值
- 检查器逐文件核对：越界的色值/字号直接判失败
- 动效卡库 11 张（进场/出场/强调/转场/错位），纯函数、帧的纯函数

## 四、动效卡：和借鉴对象比，我们多了"可复算"

```js
import { motionAt } from './motion.js';
motionAt('enter-rise', 7);  // { progress, props: { y, alpha } }
```

卡片是数据，不是代码：改一张卡，所有用它的片子同时变。
借鉴对象里的动效多半是写死在组件里的，改一次要翻十个文件。

## 五、体检报告：渲完自己查

```powershell
node tools/ff.mjs check --manifest codefilm/v5/film.manifest.json
# reports/sandbox-v5/report.json + report.md
```

| 检查 | 内容 |
|---|---|
| manifest | 契约、时长和、字幕与卡片一致性 |
| style | 色板、字号阶、逐帧纪律（无 Math.random / 无墙钟 / 无 CSS 动画） |
| shots | 一镜一义、字卡≤两行、参数真实存在、钩子在 12 剪法内、与源码不漂移 |
| media | 分辨率、时长、音轨、响度（mean/max dB）、黑帧段 |

## 六、实时预览：改参数秒级看到

```powershell
node tools/ff.mjs preview --manifest codefilm/v5/film.manifest.json
# http://127.0.0.1:5173/__preview
```

拖时间轴 = 逐帧预览（调用页面自己的虚拟时钟，和渲染器同一条路径）；
改文件即自动刷新。

## 七、零成本闭环

| 环节 | 用什么 | 成本 |
|---|---|---|
| 建模 | agentcad-K1（自家，纯标准库） | 0 |
| 画面 | three.js + Canvas2D，本机 Chromium | 0 |
| 口播 | Windows System.Speech（Huihui Desktop） | 0 |
| 音乐床 | ffmpeg lavfi 合成 | 0 |
| 封面 | 本机 Playwright 渲模板 | 0 |
| 字幕对齐 | TTS 实测时长 + 标点加权插值 | 0 |
| 检查 | 本机 node 检查器 | 0 |

## 八、能力对照：集合百家之长

| 能力 | html-video | hyperframes | explainer-video | shotcraft | ffmpeg-skill | vhs | openmotion | **我们** |
|---|---|---|---|---|---|---|---|---|
| 一份 manifest 定义片子 | ✅ | 部分 | ❌ | ❌ | ❌ | ❌ | ❌ | ✅ 模板+参数+时间轴+镜头卡一份 JSON，带契约校验 |
| 风格 token 化 + 机器检查 | ❌ | ❌ | 模板多但无检查 | ❌ | ❌ | ❌ | ✅ | ✅ 两套色板×两画幅 + token 解析器 + linter |
| 出片前自检报告 | ❌ | ❌ | ❌ | 卡片检查 | ✅ | ❌ | ❌ | ✅ 一份报告四道检查，红则退出码非零 |
| 逐字级字幕对齐 | ✅ | 部分 | ✅ | ❌ | ❌ | ❌ | ❌ | ✅ 本机实测时长插值，**不下模型** |
| 零成本本地闭环 | 部分 | ✅ | ✅ | ❌ | ✅ | ✅ | ✅ | ✅ 画面+建模+配音+音乐+封面+检查全本机 |
| 真实源码/真实命令可核对 | ❌ | ❌ | ❌ | ❌ | ❌ | ✅ | ❌ | ✅ 右栏与终端块都是真文件 |
| 改参数秒级预览 | ❌ | ✅ Studio | ✅ | ❌ | ❌ | ❌ | ✅ | ✅ 拖时间轴即逐帧，存盘即刷新 |
| 封面也是模板 | ❌ | ✅ | ✅ | ✅ | ❌ | ❌ | ✅ | ✅ 同一色板字号阶，同样过检查器 |
| 动效可复用 | ❌ | ❌ | ❌ | ✅ 卡片 | ❌ | ❌ | ✅ | ✅ 动效卡是数据，改一张全片生效 |

**我们的位置**：不是又一个"能出片"的库，而是把别人分散的能力合成一条**可检查的产线**——
manifest 统一描述、token 统一风格、卡片统一镜头、检查器统一验收、报告统一交代。
