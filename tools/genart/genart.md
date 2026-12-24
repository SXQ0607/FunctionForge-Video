# 创意美工参数台（genart）

**一句话**：把「人话」翻译成「美术参数」，把美术参数变成可复现的画面。

## 为什么要有这一层

参考的 p5-animation skill 真正的价值不是那三个动画，而是它的组织法：
**模板（每个美术常量留成参数）＋ 参数目录 ＋ 自然语言→参数规则**。
人只需要说「雨密一点、斜一点」，剩下的由参数决定画面——这正是「代码即美术」的用法。

我们照这个思路做了一套自己的：

- **代码是干净实现**：参考仓库是 CC BY-NC 4.0（非商用 + 署名），带货内容属商业，
  不能直接搬它的代码或预设样式。本目录的三个模板都是重新写的，MIT 可商用；
  只学方法，不抄代码。
- **不依赖 p5.js**：原生 Canvas 2D，渲染走本机 Chromium，和我们现有的逐帧渲染管线同源。
- **帧是纯函数**：画面只由帧号决定，重渲一定得到同样的帧，可以直接进成片。

## 三张模板

| 模板 | 画面 | 用在哪 |
|---|---|---|
| `rain` | 三层视差雨丝 + 地面溅圈 + 玻璃折射水痕 | 雨窗、雨夜古街、任何需要「雨感」的镜头 |
| `blossom` | 墨笔梅枝 + 渐开花 + 飘落花瓣 | 春节选题、礼盒、窗外枝头 |
| `swallow` | 燕群斜掠 + 扑翼 + 滑翔 | 幌子、檐下、拜年、开场空镜 |

## 参数目录

### rain

| 参数 | 默认 | 改它会发生什么 |
|---|---|---|
| `LAYERS` | 3 | 视差层数，越多层越厚 |
| `DENSITY` | 160 | 每层雨丝数量，「密一点」就加大 |
| `SPEED` | 900 | 下落速度 px/秒 |
| `ANGLE` | 7 | 雨丝与竖直夹角，「斜一点」就加大 |
| `LENGTH` | 130 | 雨丝长度，越长越像运动模糊的水 |
| `WIDTH` | 1.2 | 雨丝芯粗 |
| `SOFT` | 3.6 | 柔光层宽度倍率 |
| `COLOR` | `#c9d8ea` | 雨丝颜色，暖场可用 `#f0e2c8` |
| `OPACITY` | 0.3 | 整体浓度 |
| `SPLASH_RATE` | 0.6 | 地面溅圈密度 |
| `BLOBS` | 5 | 玻璃上的水痕团数量 |
| `WIND` | 0.35 | 横向飘移量 |
| `GUST` | 0.18 | 阵风摆动幅度 |
| `SEED` | 20261224 | 随机种子，换种子换雨型 |

### blossom

| 参数 | 默认 | 改它会发生什么 |
|---|---|---|
| `BRANCH_COUNT` | 4 | 主枝条数 |
| `BRANCH_COLOR` | `#3f332b` | 枝干颜色（墨色） |
| `BRANCH_WIDTH` | 9 | 主干粗细 |
| `GROWTH_SPEED` | 0.5 | 生长快慢 |
| `MAX_DEPTH` | 4 | 分叉层数，越少越疏朗 |
| `SPREAD_MIN` / `SPREAD_MAX` | 0.2 / 0.42 | 分叉张角 |
| `BLOOM_COLOR` / `BLOOM_CORE` | `#e6aebc` / `#f7dcac` | 花瓣双色 |
| `BLOOM_SIZE` | 14 | 花朵大小 |
| `BLOOM_DELAY` | 1.2 | 花比枝晚开多久（秒） |
| `BLOOM_CHANCE` | 0.7 | 每节枝上开花的概率 |
| `SWAY_AMPLITUDE` | 8 | 风摆幅度 |
| `PETALS` | 22 | 落瓣数量 |

### swallow

| 参数 | 默认 | 改它会发生什么 |
|---|---|---|
| `FLOCK_SIZE` | 14 | 燕群数量 |
| `BIRD_COLOR` | `#2b2b33` | 剪影颜色 |
| `BIRD_SCALE` | 1 | 整体大小 |
| `SPEED_MIN` / `SPEED_MAX` | 150 / 260 | 飞行速度区间 |
| `WING_FLAP` | 7.5 | 扑翼频率 |
| `GLIDE` | 0.28 | 滑翔占比 |
| `ARC` | 0.18 | 飞行弧线高度 |
| `STAGGER` | 0.06 | 队形错开 |
| `HEIGHT` | 0.42 | 飞行高度（画面比例） |

## 我们的色板

| 名称 | Hex | 用在哪 |
|---|---|---|
| 墨 | `#2b2b33` | 燕子剪影、枝干深色 |
| 焦墨 | `#3f332b` | 梅枝 |
| 胭脂 | `#c0483f` | 强调、封红 |
| 藤黄 | `#d4a843` | 灯笼暖光、金字 |
| 月白 | `#dbe4f0` | 雨丝冷光 |
| 宣纸 | `#f2ece0` | 背景纸色 |
| 藕荷 | `#e6aebc` | 花瓣 |
| 鹅黄 | `#f7dcac` | 花心 |
| 黛蓝 | `#2d3f5c` | 夜、远景 |

## 人话 → 参数

规则：**先认效果，再认修饰词**。

| 人话 | 落到 |
|---|---|
| 「雨」「下雨」「雨帘」「要雨感」 | `sketch=rain` |
| 「雨密一点」 | `DENSITY` ×1.6 |
| 「雨斜一点」 | `ANGLE` +6 |
| 「风大」 | `WIND` ×1.5、`GUST` ×1.6 |
| 「雨要小」 | `DENSITY` ×0.6、`OPACITY` ×0.8 |
| 「梅花」「枝头开花」「下雪般的花」 | `sketch=blossom` |
| 「花开得多」 | `BLOOM_CHANCE` → 0.95、`BRANCH_COUNT` +2 |
| 「枝稀一点」 | `MAX_DEPTH` −1 |
| 「风一吹」 | `SWAY_AMPLITUDE` ×1.6 |
| 「燕子」「鸟群」「飞鸟」 | `sketch=swallow` |
| 「一群」/「就两只」 | `FLOCK_SIZE` 14 / 2 |
| 「飞快点」 | `SPEED_MIN/MAX` ×1.4 |

## 渲染与合成

    node tools/genart/render.mjs --sketch rain --out out_gen/rain --frames 72 \
      --width 1080 --height 1920 --set DENSITY=140 --set ANGLE=14

输出是**带透明通道的 PNG 序列**，可以直接压在已渲染的画面上：

    # 成片管线里合成（伪代码）
    overlay = Image.open('out_gen/rain/f_0000.png')
    base = Image.open('out_film_html/f_0000.png')
    base.alpha_composite(overlay)

内景镜头要把雨限制在窗口里，用遮罩羽化边缘：

    python composite_overlay.py --frames out_film_html/frames \\
      --overlay out_gen/rain --out out_film_html/frames_rain \\
      --start 860 --count 48 --mask '40,0,1040,260'

> 内景的雨必须被限制在窗框内，否则像屋里在下雨；`--mask x0,y0,x1,y1` 就是干这个的。

## 加一张新模板

1. 在 `templates/` 建 `<name>.js`，导出 `DEFAULTS` 与 `createSketch(overrides)`；
2. `draw(ctx, frame, w, h)` 必须是**帧号的纯函数**，不要跨帧累积状态；
3. `render.mjs` 不用改就能调用新模板；
4. 在本文件登记参数与改法，并给一句「人话示例」。
