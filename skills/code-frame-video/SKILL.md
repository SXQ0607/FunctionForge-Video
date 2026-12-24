---
name: code-frame-video
description: 用代码逐帧计算来生成短视频（代码影像 / Code Film）时使用：定版式与色板、排镜头与动效、写内容与讲深度、渲染与验收；当用户要做「代码做视频」「逐帧视频」「代码影像」「程序化动画视频」「一帧一算的视频」「带源码面板的知识视频」「把 3D 世界渲成片」时使用。不用于剪映式素材拼接或实拍剪辑。
---

# 代码逐帧视频（Code Film）

**一句话**：画面 = f(frame)，一帧一算，没有素材拼接；观众看到的每一像素，和右边正在滚动的代码，是同一件事。

## 一、这条赛道的定义

| | 代码影像 | 素材拼接 | 实拍剪辑 |
|---|---|---|---|
| 画面来源 | 代码算出来 | 找来的 | 拍来的 |
| 改一处 | 整支重拍 | 重导 | 重剪 |
| 成本 | 边际 0 元 | 按次付费 | 按次付费 |
| 天花板 | 高（受限于想象力与审美） | 中 | 中 |

我们要做的是这一类里的**最好**：不只是「能跑」，而是**审美、内容、思考都到顶尖**。

## 二、四段流程

| 段 | 做什么 | 产出 | 读哪份 |
|---|---|---|---|
| A 选题与深度 | 先想清楚这期要让谁多懂一件事 | 一句话主题 + 认知增量 + 深度落点 | `references/content-depth.md` |
| B 版式与风格 | 版面、色板、字号阶、动效节奏 | 只从 `scripts/style.js` 取值 | `references/style-guide.md` |
| C 逐帧实现 | 一帧一算地画出来 | 一支可复现的片子 | `references/frame-craft.md` |
| D 渲染与验收 | 渲帧、编码、过检查器 | mp4 + 体检报告 | 本文件第五节 |

## 三、八条铁律

1. **一帧一算**：禁 CSS animation/transition、禁 setTimeout/setInterval 驱动画面、禁读墙钟。
2. **随机必须带种子**：`Math.random()` 一律换成带种子的 PRNG，否则重渲会变。
3. **风格只从 `style.js` 取**：色板 10 色、字号阶 9 级；不写字面色值、不写临时字号。
4. **一个镜头只讲一句话**：一镜一义，说不完就拆镜。
5. **右栏显示正在跑的源码**：不是装饰、不是录屏，是这份文件本身（`fetch` 自己的源码或 `fn.toString()`）。
6. **字幕、画面、声音共用一份时间轴**：`timeline.js` 由 `build_timeline.py` 生成，三处同源。
7. **改一行，整支重拍**：所有元素共用 `style.js` 的常量，不复制粘贴样式值。
8. **每支片子先过检查器**：`node scripts/audit_style.mjs <film.html>`，不绿不出片。

## 四、这套东西现在有什么

| 位置 | 是什么 |
|---|---|
| `scripts/style.js` | 固定风格：版式 / 色板 / 字号阶 / 动效节奏（唯一事实源） |
| `scripts/audit_style.mjs` | 风格合规检查器（字号、色板、逐帧纪律） |
| `references/style-guide.md` | 固定风格规范：版式、镜头语法、留白、代码面板规格 |
| `references/content-depth.md` | 内容深度构思法：认知增量、深度落点、选题评分卡、审片清单 |
| `references/frame-craft.md` | 逐帧实现规范：纯函数、弹簧、遮罩、字号、捕获提速 |
| `references/art-references.md` | 美术参考库：账号、封面公式、12 剪法、火柴人形式、参数台 |
| `codefilm/` | 母本工程：《主义》147 秒 + v2 生成艺术舞台 + **v3 三十秒正式样片** |
| `tools/genart/` | 参数化生成艺术：三张模板 + 无头渲染 + 图层合成 |

## 五、渲染与验收

    # 渲帧（快路径：页内 toBlob + POST 落盘，3 倍提速）
    node tools/genart/render.mjs --root . --page /codefilm/v2/film_v2.html \
      --capture fast --frames 900 --fps 30 --width 1920 --height 1080 --out shots/out

    # 编码
    ffmpeg -framerate 30 -i shots/out/f_%05d.jpg -c:v libx264 -crf 20 \
      -pix_fmt yuv420p out.mp4

    # 风格体检（不绿不出片）
    node skills/code-frame-video/scripts/audit_style.mjs codefilm/v2/film_v2.html

**出片前逐条打勾**：

- [ ] 开头三秒命中了「点名观众」或「结论先行」
- [ ] 每个镜头只讲一句话，字卡不超过两行
- [ ] 右栏源码就是正在跑的那份文件
- [ ] 全片字号不超过 9 种、色值不超过 8 种
- [ ] 画面里没有 CSS 动画、没有未播种随机
- [ ] 同一份时间轴同时喂给字幕、画面和声音
- [ ] 零外部素材、零按量计费服务

## 六、红线

- **素材版权**：参考账号的形象（青化欢乐秀 / Cyanide & Happiness 等）只学形式，不搬资产；
  开源件注意协议（CC BY-NC 一类不能进商业内容）；
- **平台合规**：AI 生成内容须标注；视频号禁止录播/挂机/无人直播；
- **零成本**：不得引入按秒/按张计费的渲染服务。
