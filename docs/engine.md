# 引擎契约

## 一、manifest 字段

```jsonc
{
  "schema": "functionforge/film@2",
  "id": "sandbox-v5",              // 唯一标识，体检与缓存都以它为准
  "title": "函数锻造 · 沙盘",
  "engine": "engine/player.html",  // 播放器页面
  "palette": "night",              // paper / dawn / studio / night
  "format": "v",                   // h = 1920x1080，v = 1080x1920
  "fps": 30,
  "duration": 18,
  "exposure": 0.94,                // 色调映射曝光
  "fog": [0.062, 0.019, 0.1, 3.2], // 起止密度 + 过渡时间窗
  "route": { "reveal": [3.4, 9.6] }, // 辉光路线的推进时间窗
  "timeline": {
    "camera": [{ "t": 0, "pos": [x,y,z], "look": [x,y,z], "fov": 40 }],
    "cues":   [{ "at": 8.6, "until": 11.2, "text": "每一帧，都是算出来的" }],
    "chapters": [{ "at": 0, "label": "REVEAL" }],
    "date": "2026·03·26", "subject": "SANDBOX SIMULATION",
    "build": "BUILD 042", "title": "函数锻造", "brand": "FUNCTIONFORGE-VIDEO",
    "totalKm": 12.8
  },
  "layers": [
    { "type": "snow", "params": { "count": 2200 } },
    { "type": "sandbox3d", "params": {} },
    { "type": "grade", "params": {} },
    { "type": "terminal", "params": { "startAt": 12.2 } },
    { "type": "hud", "params": {} }
  ],
  "assets": { "geometry": "...", "route": "...", "narration": "...", "terminal": "..." },
  "shots": [{ "id": "s1", "name": "...", "dur": 3.4, "intent": "...", "captions": [...] }],
  "stages": ["validate", "timeline", "terminal", "voice", "render", "encode", "mix", "cover", "check"],
  "audio": { "voice": "codefilm/v5/make_narration.py", "bed": "codefilm/v5/make_audio.py" },
  "terminal": { "command": ["node", "tools/manifest.mjs", "validate", "..."], "asset": "..." },
  "cover": { "template": "/engine/cover.html", "at": 2.4, "title": "...", "sub": "..." },
  "output": { "video": "...", "cover": "...", "frames": "...", "reportDir": "..." },
  "checks": ["style", "shots"]
}
```

校验器：`node tools/manifest.mjs validate <manifest>`

## 二、图层 API

图层是一个工厂：`(params, context) => { pass, update(t, state) }`。

- `pass: 'scene'` 的图层在渲染 3D 之前更新（雪、沙盘）
- `pass: 'frame'` 的图层在 3D 之后、覆盖层上绘制（分级、版式、终端）

```js
// engine/layers.js
function myLayer(params, context) {
  const { ctx, width, height, manifest } = context;
  return {
    pass: 'frame',
    update(t, state) {
      // state: { t, frame, progress, shot, cameraAt, smooth, range, lerp }
    },
  };
}
export const LAYERS = { ..., myLayer };
```

context 提供：`THREE / scene / camera / renderer / ctx / width / height / manifest / timeline /
grade / source / assets / cameraAt(t) / smooth / range / lerp / project(marker)`。

## 二之二之二、场景描述：3D 侧也按数据长

3D 不再硬编码。manifest 里的 `scene` 段是一份**场景描述**：

```json
{
  "scene": {
    "roles":    { "terrace_low": "terraceSnow", "bed": "frost" },
    "surfaces": { "terrace_low": "snow", "bed": "snow" },
    "relief":   { "terrace_low": 14 },
    "finish":   { "river": { "roughness": 0.12, "emissive": "riverGlow" } },
    "lights": {
      "key":   { "color": "keyLight", "intensity": 2.2, "position": [-4.4, 8.4, 3.2] },
      "sweep": { "color": "sweepLight", "intensity": 3.1, "angle": 0.34 }
    }
  }
}
```

- `roles`：每个部件借哪个**色板角色**（terraceSnow / frost / terraceLow…）
- `surfaces`：每个部件穿哪套**程序化表面**（snow / rock / sand / wood…）
- `relief`：每个部件被噪声推开多少（有起伏，不是平板）
- `lights`：光位、强度、光色、扫光的锥角

校验器会拒：角色不在色板里、表面不存在、光色不存在（`validateScenePlan`）。
换成另一个模型，只要给一份新的描述就行。

仓库里 `codefilm/winter/` 就是同一个模型的**雪原变体**：换了角色、换了表面、
换了起伏、换了光位——**一份 manifest，零代码**。

## 二之三、图元工厂（模板库怎么长大）

`engine/modules/genart/factory.js` 里是 13 个**图元族**，每个都是一个小函数加一组默认值：

| 族 | 类别 | 可调参数 |
|---|---|---|
| rain / snow / dust / stars | 背景粒子 | density、size、speed、angle、sway、seed |
| grid / scanlines / halftone | 结构纹理 | spacing、radius、width、scroll |
| bokeh | 柔焦 | density、radius、speed |
| sweep / orbit / pulse / waveform / marquee | 运动元素 | speed、width、count、radius、text |

用法：

```json
{ "type": "field", "params": {
    "kind": "halftone",
    "params": { "spacing": 22, "radius": 4 },
    "color": "dim",
    "opacity": 0.4 } }
```

写一个新图元＝写一个小函数＝**模板库按参数长出来**，而不是再手写一整张模板。
所有图元同样是帧的纯函数（测试里有守卫）。

## 二之四、数据图层

`engine/modules/data.js`：数字、柱、折线都从 manifest 的 spec 出来，
按真实时钟滚动（数字会数上去），坐标轴与标签用同一套色板。

```json
{ "type": "data", "params": {
    "spec": {
      "kind": "bars",
      "max": 25,
      "series": [{ "label": "本机", "value": 21.2 }, { "label": "上游基线", "value": 4.9 }],
      "rect": { "x": 90, "y": 940, "w": 900, "h": 420 }
    },
    "startAt": 5.8, "duration": 1.8, "endAt": 11.4 } }
```

`kind` 取 `figure`（大数字）、`bars`（柱）、`line`（折线）。

## 三、阶段 API

阶段是 manifest 里声明的一段流水线。`tools/stages.mjs`：

```js
export const STAGES = {
  myStage: { name: 'myStage', description: '干什么的', run(ctx) { /* 返回 0 成功 */ } },
};
```

ctx：`{ root, manifest, manifestPath, options, say(msg) }`。
manifest 里写 `"stages": ["validate", "myStage", "render", ...]` 即可，CLI 不需要改。

内置阶段：validate / timeline / terminal / voice / render / encode / mix / cover / check。

## 四、播放器契约

播放器对渲染器暴露：

| 成员 | 作用 |
|---|---|
| `window.__setT(t)` | 把时间轴推到 t 秒，返回该帧（渲染器逐帧调用） |
| `window.__manifest` | 当前 manifest（体检用；渲染前校验身份，防止渲错片子） |
| `window.__ready` | 资源就绪标志 |

画布约定：`#gl` 是 WebGL，`#c` 是 2D 覆盖层且带 `data-capture="1"`（渲染器只抓这一层）。

## 五、扩展点

| 想加什么 | 改哪里 |
|---|---|
| 一种新的画面元素 | `engine/layers.js` 加一个图层工厂 + manifest 里加一行 |
| 一个新的生产步骤 | `tools/stages.mjs` 加一个阶段 + manifest 的 `stages` 里加一行 |
| 一套新配色 | `skills/code-frame-video/scripts/tokens.js` 加色板与场景角色色 |
| 一种新动效 | `skills/code-frame-video/scripts/motion.js` 加一张卡 |
| 一个新模板 | `codefilm/<name>/film.manifest.json` + 素材 |
