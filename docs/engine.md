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
  "checks": ["style", "shots", "layout", "visual"]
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

`engine/modules/genart/factory.js` 里是 17 个**图元族**，每个都是一个小函数加一组默认值：

| 族 | 类别 | 可调参数 |
|---|---|---|
| rain / snow / dust / stars | 背景粒子 | density、size、speed、angle、sway、seed |
| grid / scanlines / halftone | 结构纹理 | spacing、radius、width、scroll |
| bokeh | 柔焦 | density、radius、speed |
| wash | 氛围光池（影调层次） | count、radius、drift、opacity |
| debris | 有物理的落屑（重力/风/碰撞反弹） | count、size、gravity、wind、drag、restitution、friction、life、floorRatio |
| fluid | 2D 稳定流体染料（半拉格朗日平流 + 压力投影） | grid、seed、sources、simFps、wind、dissipation、viscosity、diffusion |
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

## 二之五、体积光图层

`volumetric` 是 3D 侧的一层可见光束（three.js 的 SpotLight 只照亮表面，看不见光柱）。
它是一根截锥网格 + 加性着色器：沿光轴衰减（`pow(t, uPower)`，t=1 在光源端最亮）、
侧缘用视角/法线夹角（fresnel 式）柔化，所以边缘是渐隐的，不会露硬三角边。

```json
{ "type": "volumetric", "params": {
    "x": 0.6, "y": 8, "z": 2.0,
    "height": 8, "radius": 1.5, "topRadius": 0.12,
    "opacity": 0.19, "power": 1.9, "sway": 0.10,
    "color": "sweepLight", "fadeIn": 0.6, "fadeOut": 1.2 } }
```

- `opacity` 是创作者的形状旋钮（0.15–0.22 是"看得见但不盖字"的甜区；拉到 0.30+ 会让顶栏小字掉到 4.5:1 以下）
- `sway` 是光束在时间上的轻微摆动幅度（0 = 定点光，0.3+ = 像探照灯）
- `y`/`height` 是光源在地面以上的高度；光锥从 `(x, y, z)` 垂直向下打到地板

## 二之六、高斯泼溅图层（splat）

`splat` 把场景几何体当 3D 高斯点云渲染：每个 splat 带 3x3 协方差（旋转 × 尺度），
按透视投影的雅可比 J 压成 2x2 屏幕协方差，特征分解成椭圆（长短轴 + 角度），
深度排序后由软件光栅器逐像素做 alpha 合成（无 WebGL、无 GPU 状态）。

```json
{ "type": "splat", "params": { "stride": 1, "scale": 0.045, "alpha": 0.8, "downsample": 2 } }
```

- `stride` 顶点采样步长（1 = 每个顶点一个 splat，2 = 隔一个取一个）
- `scale` 世界单位下的 splat 半径
- `downsample` 光栅化缓冲降采样倍数（2 = 540x960 缓冲放大到成片，速度约 4 倍）
- 采样来自 `assets.geometry`（毫米坐标自动换算到世界单位，与 scene3d 一致）

## 二之七、路径追踪（离线 GI 底板）

实时引擎是光栅器：只算直射光，不弹跳。`engine/modules/pathtrace.js` 是离线那一半：
对同一份几何体建 BVH，做余弦加权半球路径采样（直射带阴影射线 + N 次弹跳），
输出线性 HDR 缓冲，再经 ACES + sRGB 色调映射写成 PNG 底板。

```powershell
node tools/pathtrace.mjs --manifest codefilm/v5/film.manifest.json `
  --out shots/gi_plate.png --width 180 --height 320 --spp 4 --depth 3 --time 4
```

- 输出是**静帧底板**：可当 `genart`/`field` 之外的合成底（预览、封面、镜头首帧），
  不是逐帧实时路径追踪（那需要 GPU 或数量级更长的渲染时间）
- 本机实测：180×320 / spp 4 / depth 3 = 3.0 s（i9-14900HX 单线程 JS）；90×160 / spp 2 = 0.5 s
- 确定性：同 seed 同帧同结果（单测守护）

## 二之八、体积雾图层（mist）

`mist` 是雾片堆（fog cards）：多层不同高度的半透明噪声平面，各自以不同相位漂移与呼吸，
在 FogExp2 的全局均匀雾之外给低空一层会动的贴地雾。贴图是播种值噪声现场生成，不依赖素材文件。

```json
{ "type": "mist", "params": { "layers": 3, "opacity": 0.07, "y": 0.35, "height": 1.2, "width": 26, "depth": 18 } }
```

- `layers` 雾片层数（3–5 是甜区，太多会把画面洗灰）
- `opacity` 单层不透明度（0.06–0.09 可见但不压文字对比度；超过 0.12 顶栏小字会掉到 4.5:1 以下）
- `y` / `height` 雾层堆叠的底高与总厚度

## 二之九、镜头母版库（一次锁死的构图，AI 只填文案）

母版不是小图元，是一整镜：色板、图层栈、安全区焦点框、留白比例、字幕节奏都已定死。
调用方只填文案/数值/主体，不许改动构图。

```powershell
node tools/shot_templates.mjs list
node tools/shot_templates.mjs apply data-figure codefilm/my/film.manifest.json --copy "本机实测" --value 21.2 --unit FPS
```

| 母版 | 用途 |
|---|---|
| dark-subtitle | 深底空镜 + 一条字幕 |
| data-figure | 单个大数字数据卡 |
| data-bars | 双柱对比卡 |
| math-grid | 深底网格知识卡 |
| 3d-push | 无 HUD 3D 慢推（含光柱 + 雾） |
| paper-big-title | 浅底衬线大标题（dawn） |
| fluid-mist | 流体染料空镜 |
| splat-cloud | 模型的高斯泼溅点云 |

八个母版的 manifest 样例在 `codefilm/templates/`，全部通过 `ff check` 的 manifest/shots/layout/visual。

## 二之十、一键看图包（visual_review）

```powershell
node tools/visual_review.mjs --manifest codefilm/v5/film.manifest.json --shots 3,9 --out shots/review_v5
node tools/visual_review.mjs --manifest ... --compare shots/old.png   # 左右 A/B 对比图
```

每个采样点产出 3 张图 + 1 份 JSON：`t<秒>_grid.jpg`（安全区 + 三分线网格）、
`t<秒>_sub.jpg`（字幕区放大 1.6x）、`t<秒>_data.jpg`（主体区放大 1.6x）、
`t<秒>_report.json`（像素指标 + 每个文字盒的重叠/越界/对比度），以及汇总 `review.json`。
`--compare <旧图>` 额外生成 `compare_t<秒>.jpg`（BEFORE | AFTER 并排）。

### agentcad-K1 OBJ 直通

`node tools/obj2asset.mjs --in <model.obj> --out codefilm/x/assets/model.json --part bracket --up z --scale 1`

agentcad 导出的 OBJ 是毫米、Z-up（Y 是高度轴的反向），用 `--up z --scale 1` 保持毫米即可，引擎的 mm→m 换算在 scene.js。
实测：`D:/projects/agentcad-K1/out/bracket/bracket.obj`（3156 顶点 / 1052 三角）→ 导入 → scene3d 渲染成功。

## 二之十一、参数化部件库 + 贴地/避让查询（P2）

`engine/modules/parts.js` 给场景一套有结构的部件（不再只有 8 顶点盒子 + 单锥树）：

- `makeHouse({w,d,h,eave,roof})` 台基 + 墙 + 挑檐四坡屋顶 + 门 + 窗 + 烟囱（每栋 76 三角面）
- `makeTree({h,r,layers})` 树干 + 3 层锥形树冠（每棵 50 三角面）
- `place(mesh,x,y,z,yaw)` 平移 + 绕 Z 旋转；`merge(meshes)` 合批

贴地与避让查询（放置物不悬空、不重叠）：

- `groundHeight(terraces, x, y, base)` 超椭圆台地叠层中该点最高面
- `snapToGround(bbox, surfaceZ)` 底部贴到地面
- `canPlace(placed, candidate, margin)` 平面占地重叠判定（`true` = 可放）

`tools/make_parts_scene.mjs --in codefilm/v5/assets/sandbox.json --out codefilm/v5/assets/sandbox_parts.json`
按同一套台地/村庄中心重建 village 与 forest（10 栋结构化房屋 + 47 棵三层树），
其余部件原样保留，成品 24 个 part / 8654 三角面；挂到 winter manifest 实测视觉门禁 6/6 PASS。

### GLB 导入（P2）

`engine/modules/glb.js`：**不依赖 three.js** 的 glTF 2.0 二进制读入器，把 `.glb`
翻成引擎的扁平资产（`{ parts: { name: { positions, normals, indices } }, bbox }`）。

- 只收三角形网格；材质/贴图/骨骼/变形目标/Draco 一概忽略（引擎自己从几何算 UV）
- 节点层级：沿 `scenes[].nodes` 递归累积 4×4 矩阵（支持 TRS 与 matrix），逐个 mesh 合并
- 坐标：glTF 是 **Y-up 米**，资产是 **Z-up 毫米** → `(x, y, z) → (x, −z, y) × 1000`
- 法线按节点矩阵变换后重新归一化

```powershell
node tools/obj2asset.mjs --in model.glb --out codefilm/x/assets/model.json
```

`tools/obj2asset.mjs` 现在同时收 `.obj` 与 `.glb`（按扩展名分派）；实测把一个 240 三角的
GLB 经 CLI 导入 → `scene3d` 成功渲染（见 `tools/test_pipeline.mjs` 的 glb 四项）。

### 三平面 UV（无 UV 模型的贴图）

导入的 GLB/OBJ 没有 UV。此前一律用平面 XZ 投影，垂直墙面整个高度压成一行 → 贴图变竖条。
现在 `manifest.imported` 的资源走 **box（triplanar）映射**：每个顶点按法线主分量选投影面
（朝上/下用 XZ，朝左/右用 ZY，朝前/后用 XY），按世界米平铺。

- `engine/modules/uv.js`：纯函数 `computePlanarUV` / `computeBoxUV`（不依赖 three，可单测）
- `engine/modules/look.js`：`addPlanarUV` / `addBoxUV` 两个 THREE 包装
- `engine/modules/scene.js`：`manifest.imported` 走 box，自生沙盘保持 planar

### 离线 AO 进实时场景（P2 收尾）

实时场景只有方向光阴影贴图，没有缝里的暗部。现在把路径追踪器当 AO 烘焙器用：

```powershell
node tools/bake_ao.mjs --manifest codefilm/v5/film.manifest.json --out codefilm/v5/assets/sandbox_parts_ao.json --rays 12
```

- `engine/modules/pathtrace.js` 的 `bakeVertexAO(geometry, { rays, maxDistance, seed })`：
  每个顶点沿余弦加权半球打 `rays` 条射线，命中 BVH 即算遮挡，输出 0..1 的逃逸比例
- `tools/bake_ao.mjs` 写成 `assets.ao`（`{ rays, maxDistance, parts: { part: number[] } }`）
- `scene3d` 读到 `assets.ao` 时把 AO 乘进 `color` 顶点色（与已有 `bakeContactShade` 相乘不冲突）
- `stages` 新增 `ao`（烘焙）与 `rigid`（Rapier 预模拟）两个阶段；manifest 的 `stages` 里加 `ao`
  并写 `assets.ao` 路径即生效
- 实测：v5/dawn/dunhuang/winter 四片挂 AO 后重渲，六片 `ff check` 全 PASS

### 预模拟回放：Rapier 刚体 + 流体 flipbook（P3 收尾）

「预烘焙 + 查表」让浏览器不做物理：

| 工具 | 产物 | 回放图元 | 说明 |
|---|---|---|---|
| `tools/bake_rigid.mjs` | `rigid.json` | `field` 的 `kind: 'rigid'` | Rapier WASM 固定步长跑完，每帧每体 `[x, y, rotZ, rotW, size]` |
| `tools/bake_fluid.mjs` | `fluid_flipbook.json` | `field` 的 `kind: 'fluidbook'` | 每帧 base64 alpha 网格（44×44），放大时双线性平滑 |

```powershell
node tools/bake_rigid.mjs --out codefilm/v5/assets/rigid.json --count 24 --duration 6
node tools/bake_fluid.mjs --out codefilm/v5/assets/fluid_flipbook.json --grid 44 --seconds 6
```

`rigid` 的 `[x,y,rz,rw,size]` 里四元数按 `theta = 2*atan2(rz, rw)` 还原成 2D 旋转角，
方块真的会翻滚落地；落地线 `floor = height * floorRatio` 与 Rapier 地板顶面对齐。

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
| `window.__ready` | 首帧成功绘制完成后才置为 `true`（首帧抛错不会误标就绪） |
| `window.__auditFrame(t, opts)` | **像素 + 文字门禁**：把 `body 背景 → #gl → #c` 合成到降采样画布，量死黑/过曝/高饱和/明度层次，并对本帧每个文字盒量重叠、越界、WCAG 对比度（背景取盒外一圈像素中位数）。返回 `{ok,t,pixels,text,problems}`。`opts.scale` 降采样倍数（默认 4），`opts.limits` 覆盖 manifest 的 `visualGate` |
| `window.__withGlyphRun(text,x,y,color,alpha,draw)` | 字幕逐字绘制时把整句合成**一个**文字盒（不包的话每字一盒、彼此轻叠 → 假报文字重叠） |
| `window.__auditReady` | 门禁函数就绪（`__ready` 之前置位） |

画布约定：`#gl` 是 WebGL 画布（DOM 第一个），`#c` 是 2D 覆盖层（带 `data-capture="1"`）。
`--capture screenshot` 直接截整页（浏览器已合成两层）；
`--capture fast` 在页内创建持久合成画布，先画全部 DOM `<canvas>`（含 `#gl` 与 `#c`），再对**合成画布**执行 `toBlob`。
因此纯 2D 片（无 `scene` 图层、`#gl` 未渲染）与多层叠加片都会拿到完整画面，不会再抓到空白 `#gl`。

## 五、扩展点

| 想加什么 | 改哪里 |
|---|---|
| 一种新的画面元素 | `engine/layers.js` 加一个图层工厂 + manifest 里加一行 |
| 一个新的生产步骤 | `tools/stages.mjs` 加一个阶段 + manifest 的 `stages` 里加一行 |
| 一套新配色 | `skills/code-frame-video/scripts/tokens.js` 加色板与场景角色色 |
| 一种新动效 | `skills/code-frame-video/scripts/motion.js` 加一张卡 |
| 一个新模板 | `codefilm/<name>/film.manifest.json` + 素材 |
