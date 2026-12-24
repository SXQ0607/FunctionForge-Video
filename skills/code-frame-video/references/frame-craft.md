# 逐帧实现规范

这份规范回答一个问题：**怎么让同一份代码，永远渲出同一支片子。**

## 一、虚拟时钟与纯函数

画面是 f(t)，不是「随时间变化的副作用」。页面只暴露一个入口：

    window.__setT = (t) => draw(t);
    window.__ready = true;

渲染器逐帧调用 setT(frame / fps)，每次都是同一帧的独立重算。因此：

- 不用 requestAnimationFrame 驱动画面（只用于预览）；
- 不用 Date.now、performance.now 参与绘制（预览计时除外）；
- 不用 setTimeout / setInterval 改变画面状态。

## 二、随机必须带种子

    function mulberry32(seed) {
      let a = seed >>> 0;
      return () => {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      };
    }

用法：在 build 阶段一次性生成所有随机量，绘制阶段只读表。
这样第 100 帧和第 100 帧的重渲结果完全一致。

## 三、缓动

四条基本曲线（够用且好调）：

    const clamp = (x, a = 0, b = 1) => (x < a ? a : (x > b ? b : x));
    const ease  = (x) => { x = clamp(x); return x * x * (3 - 2 * x); };
    const eout  = (x) => { x = clamp(x); return 1 - Math.pow(1 - x, 3); };
    const einp  = (x) => { x = clamp(x); return Math.pow(x, 2.2); };

弹簧（入场首选，配合遮罩）：

    function spring(frame, delay, fps, cfg) {
      const t = (frame - delay) / fps;
      if (t <= 0) return 0;
      const damping = cfg.damping, mass = cfg.mass, stiffness = cfg.stiffness;
      let x = 0, v = 0;
      for (let i = 0; i < Math.round(t * 60); i += 1) {
        const a = (-stiffness * (x - 1) - damping * v) / mass;
        v += a / 60;
        x += v / 60;
      }
      return x;
    }

用法：容器 overflow hidden，元素 translateY((1 - p) * 150px)。
比淡入高级一档（这是 Remotion 的做法，我们抄公式不抄框架）。

## 四、字号与颜色的克制

- 一镜之内，正文不超过 3 个字号；
- 一镜之内，主色不超过 3 个；
- 同一语义用同一个 token（强调就是 accent，别再发明第二种红）。

## 五、元素共用常量

所有坐标、尺寸、颜色、时长都从 style.js 取：

    import { LAYOUT, COL, TYPE, MOTION, FONT } from './style.js';

换主题只改一个文件；也避免同一个红在两处不一样这种最伤质感的事。

## 六、进度条

直接用 frame 除以总帧数，天然准，不要自己算时间。

## 七、渲染与编码

    # 快路径（页内 toBlob + POST 落盘，3 倍提速，体积三分之一）
    node tools/genart/render.mjs --root . --page /codefilm/v2/film_v2.html \
      --capture fast --frames 900 --fps 30 --width 1920 --height 1080 --out shots/out

    # 需要透明通道时用截图路径（生成艺术图层要 alpha）
    node tools/genart/render.mjs --sketch rain --out shots/genart/rain --frames 72 \
      --width 1080 --height 1920

    # 编码
    ffmpeg -framerate 30 -i shots/out/f_%05d.jpg -c:v libx264 -crf 20 -pix_fmt yuv420p out.mp4

## 八、常见坑

1. ES module 不能从 file:// 加载：页面用了 import 或 fetch 就必须走 http 伺服；
2. 页面要先声明就绪：渲染器等 window.__ready 为真再开拍；
3. CDP 截图很慢：1920×1080 每帧约 150ms，改用 capture fast；
4. Math.random 会毁掉复现：一律换种子 PRNG；
5. 字体没加载完就拍：等 document.fonts.ready 再开拍，否则前几帧是回退字体；
6. 改一处不重拍：改了 style.js 要整支重渲，不能只补几帧。
