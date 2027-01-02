# 《FunctionForge-Video 电影感工艺手册（融合 Nano Code2Video 工艺心法 · 本土参数适配版）》

> 本手册把 NVIDIA Nano Code2Video 工艺卡（`ref_nano_code2video/harness/kit/cards/` 的 compose、light、motion、lensfilm、frame、fitout、paving、wet、medium、lens、density、real、blackhole 十三篇）与评审卡（COLDREAD、CAMJ、CHECK、FLOOR、LOOK、TELLS 六篇）里"教 AI 把画面做像电影"的工艺心法，逐条翻译成咱们 FunctionForge-Video（下称 FF）原生图层能直接写进 `film.manifest.json` 的真实参数配方。所有引用的图层名与参数名均已在 `engine/layers.js`、`engine/modules/story.js`、`engine/modules/look.js`、`engine/modules/mist.js`、`engine/modules/camera.js`、`engine/modules/data.js`、`engine/modules/genart/factory.js` 与 `skills/code-frame-video/scripts/tokens.js` 源码中逐一核对存在。便宜模型（DeepSeek）写分镜时查这本手册即可，不必重读英文原版工艺卡。

**总纲一句话**（Nano frame.md 心法）：先用五个字说出这一帧在讲什么，说不出来就是还没有主体；主体是画面里最亮、最饱和、最锐利的东西（至少占其二），其余一切要么解释它、要么给它让路。FF 的落地口径：画面 = f(t)，一切效果都是 manifest 里可查表写死的参数。

---

## 第一章：Nano 心法 → FF 参数速查映射表

| 画面诉求 / 工艺原则 | 常见错误（显假 / PPT 感来源） | 咱们 FF 怎么写（真实图层名 + 真实参数名 + 推荐数值区间） |
|---|---|---|
| 破死背景黑幕：背景要有层次渐变，不能是一块纯黑幕布 | `museumBackdrop` 关了或背景色写死纯黑，器物像浮在黑纸上 | `story3d` 层开 `museumBackdrop: true`，给 `museumBgRGB: [0.105, 0.098, 0.090]` 这类带暖调的深灰（源码默认值附近），再加 `museumFogDensity: 0.05~0.10` 让远处自然衰减出空气感 |
| 主体与背景分离（lens.md：靠光或色分离） | 主体轮廓融进背景，一眼找不到焦点 | 器物给 `rimPos` 从后上方打勾边、`rimLevel: 1.4~2.2`；背景压暗靠 `museumBgRGB` 降亮度，拉开明度层次；或让 `grade` 的 `contrast: 1.04~1.08` 加强分离 |
| 侧逆光勾勒器物轮廓（古器物鉴赏的命根子） | 正面平光像证件照，釉面细节全平 | `story3d` 的 `keyPos` 写在侧后方轨迹（如 `[[0,[-2.2,3.4,1.6]],[9,[-2.8,2.6,0.8]]]`），`keyLevel: 1.8~2.6`（默认 2.2），`rimLevel` 略低于 `keyLevel` 一档 |
| 釉面高光不死白（light.md：白只留给灯芯与反光点） | `bloom` 开太大，青花瓷高光糊成一片白斑 | `grade` 层 `bloom: 0.05~0.12`（微距特写取上限 0.12）；FF 体检硬门禁 `visualGate: {blownWhite: 0.06}` 守住过曝面积，写进 manifest 兜底 |
| 镜头焦距感与景别（frame.md：高度和镜头说明态度） | 全片一个 `fov` 一个机位高，像监控 | 相机关键帧 `camera: [{t, pos, look, fov}]`（`cameraAt` 源码实读）：全景 `fov: 38~45`、中景 `fov: 30~38`、近景 `fov: 24~32`、微距 `fov: 16~24`；低机位显器物有分量 |
| 胶片微颗粒去塑料味（lensfilm.md：grain 归胶片不归场景） | 画面太干净，每面一样光滑 = "plastic" | `hud` 层的 `postOverlay` 自带暗角 + 颗粒（保持 `post: true` 别关）；颗粒不够可再叠一层 `field` 配 `kind: "halftone"`（`params: {spacing: 16~22, radius: 2~3}`，`opacity: 0.04~0.08`）作细纹理补丁 |
| 贴地薄雾层次（light.md：雾把远景分层拆开） | 地面与背景接缝生硬，景深断层 | `mist` 层：`layers: 3~5`、`height: 0.8~1.6`、`y: 0.05~0.2`、`opacity: 0.10~0.18`、`seed` 固定；它是 3~5 层漂移雾片，不是均匀全局雾，正对 Nano 的"分层气雾"心法 |
| 微尘落屑环境粒子（motion.md 菜单第 11/16 条：空气里要有东西在动） | 静止空气，画面像定格 PPT | `field` 层 `kind: "dust"`（`params: {density: 120~200, size: 1.2~2.0, speed: 0.25~0.5}`）做悬浮微尘；要"落屑"用 `kind: "debris"`（`params: {count: 60~160, gravity: 900~1400, wind: 0~200, life: 4~8}`） |
| 运镜缓入缓出（frame.md：30 厘米推五秒才叫一个镜头运动） | 匀速横移像幻灯片巡游 | 引擎自带：`cameraAt` 用 easeInOutCubic 缓动，两关键帧间隔 ≥4 秒、位移 ≤0.6 米、`fov` 变化 ≤30%（lens.md 素焦限制），就得到自然的缓入缓出推轨 |
| 前景遮挡纵深（frame.md：贴近镜头处要有东西） | 构图只有主体和背景两层，纸片感 | 在 `gltfActors` 或 `props` 里放一件近机位的遮挡物：`pos` 设在相机与主体之间，配 `windows: [[2,6]]` 只在部分镜头出现，`opacity`/`opacityKeys` 压到 0.3~0.6 作剪影 |
| 三层次构图：近景剪影 + 主体 + 环境背景 | 背景抢戏或空无一物 | `story3d` 分三层写：前景遮挡 actor、主体 `gltfActors`（`targetHeight: 0.6~1.2`）、背景 `museumBackdrop` + `mist` 层；三层明度各差一档（靠 `keyLevel`、`rimLevel`、`hemiLevel: 0.3~0.6` 分配） |
| 安静区：画面三分之一留近乎空但有质地的区域 | 每寸画面塞满元素 = 库存清单不是电影 | 布景时把主体压向三分线一侧，另一侧只留 `museumBgRGB` 渐变背景加 `field` 配 `kind: "wash"`（`params: {count: 2~3, radius: 0.4~0.6, opacity: 0.12~0.2}`）漂淡光池，有纹理无焦点 |
| 聚簇与留白：杂物按不等的组堆放 | 道具等距排成一排像货架 | `gltfActors`/`props` 各件 `pos` 手动分组（7 件一堆、3 件一堆、1 件孤零），`rot`/`rotKeys` 给每件不同朝向，间距不均；`seed` 不同避免同步 |
| 强调色只留一处（frame.md：一撮盐不是满盘菜） | 满屏高饱和矿物色，等于没有重点 | SKILL.md 红线：高饱和点缀面积 ≤5%~10%；配合 `visualGate: {highSat: 0.12}` 硬顶；调色板走 `grade` 的 `saturate: 0.95~1.05` 压灰底色 |
| 体积光柱（黑坑卡：光要有形） | 灯只照亮表面，光束本身看不见 | `volumetric` 层：`opacity: 0.10~0.20`、`height: 6~9`、`radius: 1.8~3`、`topRadius: 0.1~0.3`、`fadeIn: 0.6~1.2`、`fadeOut: 1.2~2`、`sway: 0.15~0.35` 让光柱轻摆；颜色 `color` 取色板角色 |
| 接触与投影：东西要"坐"在面上 | 器物悬浮或贴图感，脚下无影 | `story3d` 开 `shadowExtent: 16~24`（源码默认 20，控制阴影贴图范围），actor 写 `castShadow: true`、台面 `receiveShadow: true`；器物 `pos` 的 y 让它真正落地 |
| 材质防"一个粗糙度走天下"（real.md：一个 roughness 值 = "plastic" 的定义） | 所有面一样光滑，亮带均匀死板 | GLB 器物在 `gltfActors` 条目写 `matAdjust: {roughness: …, metalness: …, saturation: …}`（瓷器 roughness 0.15~0.35、青铜 0.4~0.7、木座 0.6~0.85；青铜 metalness 0.5~0.8、瓷器 ≤0.1）；`props` 陈设件则直接写 `roughness`/`metalness`/`colorRGB`；同族器物彼此差 0.1 以上，另配 `envMapIntensity: 0.5~1.0` 控制环境反射强弱 |
| 自发光物（density.md：远处窗用发光材质别塞灯） | 每个发光物件配一盏灯，渲染爆炸 | 用 actor 的 `emissiveRole` + `emissiveIntensity: 0.3~0.8` 做假光源；真灯只留 `keyPos/keyLevel`、`rimPos/rimLevel` 主辅两套 |
| 悬浮呼吸感：静物不要死停 | 器物纹丝不动像截图 | `gltfActors` 写 `hoverAmp: 0.004~0.02`（微距取小）、`hoverFreq: 1.6~2.8`，让器物有几乎察觉不到的浮动；配合 `rotKeys` 慢转 |
| 物证式出场：物件按剧情窗口出现 | 所有道具从第一帧站到最后一帧 | actor 的 `windows: [[t0, t1]]` 控制可见区间（空 = 常显），一件器物只在该讲话的镜头里在场 |
| 环境色温分层（lens.md：不同色温的灯说不同的话） | 全场一个白，没有"旧灯泡"和"黄昏天"的区别 | 冷背景用 `museumBgRGB` 偏蓝（如 [0.08, 0.09, 0.11]）配暖 `keyPos` 主光；`skyWarm` 参数给天光加暖；`grade` 的 `shadowTint: 0.06~0.18`、`highlightTint: 0.03~0.14` 分色染暗部亮部 |
| 光要缓慢变化（motion.md 菜单 18：一盏走过的光改变十分之一画面） | 灯死定不动 | `keyLevel`/`rimLevel` 支持关键帧轨迹（源码 `sampleTrack` 采样），写 `keyLevel: [[0,1.9],[4,2.5],[9,1.7]]` 让主光呼吸；或 `keyPos` 缓慢移动制造光扫 |
| 天气与介质：雨要挂在帘上不是白线（wet.md） | 雨是一条条均匀白线飘在画面上 | `genart` 层 `template: "rain"` 调 `params`（雨帘密度、速度、透明度不均），后面必须垫 `field` 的 `kind: "wash"` 暗光池或 `mist` 层，让雨有背景反差；忌全画面均匀 |
| 地面要有历史（paving.md：绝不一个色调） | 地面一块纯色塑料板 | `story3d` 的 `props`/台面 actor 分别配不同 `colorRGB` 与 `roughness`；叠 `field` 配 `kind: "bokeh"`（`params: {density: 6~14, radius: 40~90, speed: 0.15~0.3}`）模拟地面反光斑，打破整块纯色 |
| 雪/风暴要有起落（motion.md：一个动作要有开始、理由、结束） | 粒子从第 0 秒下到最后一秒 | `snow` 层写 `stormWindow: [t0, t1]`（如 `[6.0, 10.5]`），`count: 1800~2600`，风暴前后自然稀疏；粒子位置是 t 的闭式函数，符合"一帧一算" |
| 发光路线引导视线（frame.md：线条要把眼睛领进主体） | 没有引导线，视线在画面里迷路 | `route` 层 `reveal: [t0, t1]` 让路线沿时间生长，走向指向主体；宽度、颜色走色板 token，别自创高饱和色 |
| 字卡防 PPT（本任务定制）：文字必须坐在活画面上 | 纯字卡 + 纯色底 = 会议胶片 | `data`/`hud` 出现时，底下必须有 `field` 的 `wash`/`dust`/`bokeh` 或 `genart` 动态底衬在动，见第三章题材 4 的配比 |

> 用法：DeepSeek 每写一镜，先对照本表把"这一镜想给什么电影感"找一行，照抄参数区间起步，再按题材微调。区间端点是安全边界，出界必显假。

---

## 第二章：镜头语言与防"伪切镜"铁律

### 2.1 景别定义（按"视场高度 ÷ 主体高度"分档）

FF 没有一个叫"景别"的开关，景别 = 相机距离 + `fov` 算出来的。换算口径（相机到主体的距离 d、垂直视场角 `fov`，视场高度 ≈ 2·d·tan(fov/2)）：

- **全景**：视场高度 / 主体高度 > 1.6。器物高 0.5 米，视场高度 >0.8 米才成立。写法：`pos` 退到 2.5~4 米，`fov: 38~45`。
- **中景**：比值 1.0~1.6。`pos` 距离 1.2~2.5 米，`fov: 30~38`。
- **近景**：比值 0.5~1.0。`pos` 距离 0.6~1.2 米，`fov: 24~32`。
- **微距特写**：比值 ≤ 0.5。`pos` 贴近至 0.3~0.6 米，`fov: 16~24`（长焦感，lens.md：长焦把层次压扁贴紧）。

### 2.2 切镜三变原则（防"伪切镜"）

Nano 评审卡 COLDREAD 专门判"两个镜头太像 = 跳帧感"。FF 落地为硬规矩：**相邻两镜必须至少满足一条**——

1. **景别跨一档**：上镜近景、这镜至少到中景或微距（用 2.1 的 `pos`/`fov` 数值验算，比值档位必须变）；
2. **机位方位变 ≥25°**：以主体为圆心，相机 `pos` 的方位角变化 ≥25°（`pos` 与主体 `pos` 的 atan2 差值）；
3. **信息主体切换**：这一镜的红叉换了东西——主体从器身换到款识、从釉面换到开片，`look` 目标点跟着换。

三变都不占的切镜就是"伪切镜"：画面尺寸、角度、内容全一样，只有时间跳了，观众看到的是卡顿不是剪辑。同一器物连拍超过三个镜头，必须有一次"侧→正"或"高→低"的机位高度翻转（frame.md：高度说明态度，低机位给分量、高机位给布局）。

### 2.3 微距特写不糊秘诀

微距最容易被"氛围参数"糊死。三条铁律：

- `grade` 层的 `bloom` **≤ 0.12**（特写镜头上限；中景可到 0.15，全景 0.2 封顶，SKILL.md 建议 ≤0.2、硬上限 0.35）。bloom 是全场泛光，微距下釉面高光本来就只有几十像素，0.15 以上青花发色直接化开。
- `museumFogDensity` **≤ 0.05**，微距镜头建议 0.02~0.04。相机离主体 0.4 米时雾再大也均匀糊主体（相机距离短，指数雾吃不掉层次只剩灰）。同理别在微距镜同帧叠 `mist` 层，或把 `opacity` 压到 ≤0.06。
- 微距镜的 `hoverAmp` 收到 0.004~0.008、`rotKeys` 角速度 ≤8°/秒：放大倍率越高，同样的位移在屏幕上抖得越凶（lens.md：相机尚且要防机位过稳的"渲染感"，但微距是反方向的约束——动多了必晕）。

---

## 第三章：5 大题材完整分镜配方表

### 题材 1：古器物微距鉴赏（瓷器 / 青铜器——核心赛道，写得最细）

**总配方**：色板 `studio`（grade 值：`saturate: 0.98, contrast: 1.06, bloomStrength: 0.24, aberration: 0`）；`story3d` 开 `museumBackdrop: true`、`museumBgRGB: [0.105, 0.098, 0.090]`、`museumFogDensity: 0.06`、`shadowExtent: 20`、`studioEnv: true`；主体 `gltfActors` 一条，`targetHeight: 0.5~0.8`。

**九镜序列示范**（总时长约 32 秒，快慢比 3:2:1——慢镜给足、快镜点缀）：

1. **黑场入亮（2.5s，中景）**：相机 `pos: [0, 0.5, 2.6]`、`look` 器身中部、`fov: 34`；`keyLevel` 从 `[[0,0.4],[2.5,2.0]]` 亮起来——光本身就是这一个镜头的事件。同帧 `field` 开 `dust`（density 90）让丁达尔感有尘可打。
2. **绕身缓巡（5s，全景→中景）**：两关键帧 `pos: [-2.2,0.7,1.8] → [1.9,0.55,2.1]`（方位角变 ~60°）、`fov: 40→33`，缓动自带ease。`rotKeys` 给器物反向微转 `[[0,[0,-4,0]],[5,[0,6,0]]]`，露出另一面纹饰——这是"这镜在讲什么"的答案。
3. **肩部釉面微距（4s，微距）**：`pos` 贴至 0.42 米、`fov: 18`、`bloom: 0.10`、`museumFogDensity: 0.03`、`hoverAmp: 0.005`。这镜只讲釉面质感，`rimLevel: 1.8` 拉高让侧逆光扫过釉光——**三变原则：景别从全景跨到微距 + 信息主体切换到釉面**。
4. **款识近景（3s，近景）**：俯拍 `pos: [0.15, 0.9, 0.55]`、`look` 器底，`fov: 26`。`windows` 让上一镜的补光道具退场。
5. **开片 / 纹饰特写（4s，微距）**：与镜头 3 机位方位差 ≥40°（防伪切镜），`posKeys` 沿纹饰滑过，速度 0.05 米/秒。
6. **退远定格（4.5s，中景）**：`pos` 后拉 1.4 米，同时 `volumetric` 顶光柱入画（`opacity: 0.14, sway: 0.2`），器物第一次"站在光里"被看全。
7. **前景遮挡空镜（3s，全景）**：相机隔着另一件器物（`props` 里放一件失位剪影 `opacity: 0.45`）看主体——Nano frame.md 的"贴近镜头处要有东西"。
8. **侧逆光轮廓（3s，近景）**：`keyPos` 移到侧后、`keyLevel` 降到 1.2、`rimLevel` 拉到 2.4，器物只剩一道金边轮廓，讲"形"。
9. **收尾定格（2.5s，中景）**：回到近似镜头 2 收尾机位但高度降 0.2 米（低机位给分量），全场 `saturate` 微降，静置。

**音效类型**（对应 `hud` 节奏即可）：1-2 古琴单音留白；3-5 用极轻磬声点特写；6 鼓面低鸣进入；8 呼吸感弦乐；9 收干净。**氛围配比**：`mist` 只在 2、6、7 出现（`opacity: 0.10`）；`volumetric` 只在 6、9；`dust` 全片底层常开但 density ≤120。

### 题材 2：传统工艺过程（开窑 / 制瓷 / 研墨 / 铸铜）

工艺片的魂是"动作必须可见"（motion.md：一个动作要有开始、理由、结束；宽景 5 件在动、中景 4 件、特写 3 件）。配方：景别序列用 **全景交代工位 → 中景跟动作 → 特写看结果**，循环两轮，中:特写时长比 2:1。`gltfActors` 里工具件写 `posKeys`/`rotKeys` 完成真实工艺动作（研墨的 `rotKeys` 画圈、铸铜的倾倒用 `posKeys` 加 `rotKeys` 联动）；开窑的火光用 `story3d` 的 `fireLight` 参数 + `glowLights` 给窑口暖光源，`keyLevel` 同步压暗到 1.2 让火光当家。落屑与烟气：`field` 开 `debris`（count 80~160）配 `dust`（density 140~200）双层；窑内镜头叠 `mist`（`layers: 3, y: 0.3, opacity: 0.14`）。氛围配比原则：**每镜至少两样东西在动**，静止镜头不超过 2 秒。快慢比：过程动作 1.5~3 倍于结果展示，结果特写给足 4 秒。

### 题材 3：国风山水 / 雨景氛围片

雨景忌"PPT 蓝底加白线"。图层栈：`story3d`（山石用 `rocks` 参数族）+ `genart` 的 `template: "rain"`（远景雨帘）+ `field` 的 `kind: "wash"`（水墨晕光池，count 3、opacity 0.16）+ `mist` 层（`layers: 4~5, width: 26, depth: 18`，山间云气本质就是贴地层）+ `snow` 可借用做飞絮/雪（`stormWindow` 控制雨势起落）。雨要"不均"：`genart` 的 `params` 里密度与速度做两档，近疏远密；湿感靠 `grade` 压饱和（`saturate: 0.92~0.98`）加 `shadowTint: 0.08~0.12` 让暗部泛青。`hud` 必须用 `mode: "minimal"` 且 `topBar: false`（SKILL.md 点名：不要给雨景加假里程和 FRAME 仪表）。镜头语言：慢推为主，`fov` 30~38 定住，靠 `pos` 每 6 秒移 0.4 米；一镜里给"山、雨、一人/一舟"三层（`props` 放孤舟剪影 `opacity: 0.5`）。

### 题材 4：数据对比 / 知识讲解片（防字卡 PPT 是本题材生死线）

**铁律：`data` / `hud` 文字层出现的那几秒，底下必须有且只允许两种活画面兜底**——`field` 动态底衬（`wash` / `orbit` / `pulse` / `waveform` / `dust` / `grid` 任选其一，`opacity: 0.25~0.5`）或 `genart` 层在动。配比写死：**每个含 `data` 的镜头，动态底衬必须 100% 在场，全片纯文字静帧时长 ≤ 8 秒且不得连续超过 2 镜**。`data` 层 `spec.kind: "bars"` 时 `rect` 底边留足呼吸区（引擎有安全钳制，但母版自己别贴死字幕区）；`"figure"` 大数字用 `decimals`、`unit` 说清量纲。知识卡配 `story3d` 实物时，字卡 `windows` 与相机特写镜头错开 0.5 秒进场，字先到画先到各拍一拍。`grade` 用 `paper` 或 `cinema` 色板值；`scanlines` 只给"纪录感"题材、别混进国风。字幕守 SKILL.md：单行 ≤18 字、每镜最多两行。

### 题材 5：极简生成艺术片

主角就是 `field` + `genart`。推荐三族轮转：`fluid`（`params: {grid: 40~56, sources: 3~5, dissipation: 0.2~0.3}` 流体染料）打头，`orbit` + `pulse` 做几何节律，`wash` 收尾晕染。全片色板压到两色一族（SKILL.md 三色以内），`grade` 的 `aberration: 0.06~0.10` 给色边一种"镜头存在"感，`bloom: 0.12~0.18` 让发光团有辉光。即便最抽象也要有"景别"：`field` 的 `params` 里 size/radius 分大中小三档轮换出场，等效于全景/中景/特写；每 4~6 秒换一次主导族，否则观众 10 秒划走。`debris` + `gravity` 参数可做"万物落定"式物理收尾——它是闭式可复现的，放心用。

---

## 第四章："一眼假"冷读自查 20 条清单

拿单帧截图逐条打勾，任何一条打叉就按括号里改参数（融合 FLOOR.md / CHECK.md / TELL 评审思想）：

1. 一秒内眼睛找到主体了吗？（没有就砍装饰、`keyLevel` 加 0.4、背景 `museumBgRGB` 降一档亮度）
2. 主体是否被光或色从背景里分离出来？（`rimPos`/`rimLevel: ≥1.5` 勾边）
3. 有大片死黑吗？（FF 硬门禁：`visualGate.deadBlack: 0.18`；软调 `hemiLevel: 0.3~0.5` 垫底）
4. 有大片过曝吗？（`visualGate.blownWhite: 0.06`；`grade.bloom` 回落到 ≤0.12）
5. 高饱和面积超 12% 了吗？（`visualGate.highSat: 0.12` 守门，点缀色收进 `colorRGB` 单件）
6. 背景是纯黑幕布还是带渐变的空气？（开 `museumBackdrop` + `museumFogDensity: 0.04~0.08`）
7. 暗部还能认出东西吗？（Nano LOOK 卡原话：藏在黑暗里的 look 再 mood 也是弱稿——`shadowTint` ≤0.15，别拿雾当遮羞布）
8. 所有表面是一个 `roughness` 值吗？（瓷器 ≤0.35、木座 ≥0.6，逐件拉开）
9. 器物边缘有厚度感吗？（检查 `shadowExtent` 是否开着、`receiveShadow: true` 是否给了台面）
10. 物件是不是等距排成一排？（改 `pos` 间距 ±30%、`rot` 各差 5~25°）
11. 画面里有在动的东西吗？（`dust`/`hoverAmp`/`volumetric.sway`/`mist` 漂移，任选 ≥2 项）
12. 动得可见吗？（Nano motion.md：位移要占画面宽度约 1% 才看得见——`posKeys` 幅度翻倍或 `rotKeys` 转速加档）
13. 空气是死的吗？（加 `mist` 或 `field.dust`，微距镜除外）
14. 有安静的负空间吗？（`field.wash` 淡光池补呼吸区，别拿文字填）
15. 色调是一色统一全场还是几束光各有色温？（`skyWarm` 与 `keyPos` 暖、`museumBgRGB` 冷，冷暖对打）
16. 文字与形体 / 字幕与底板有没有重叠？（`data.spec.rect` 上移、`hud.titleAt` 错时）
17. 有没有假数据假里程 HUD？（雨景/数据/色卡片一律 `mode: "minimal"`、`topBar: false`）
18. 每帧亮度和上一镜接得上吗？（Nano lens.md：同场光差 ≤半档——相邻镜 `keyLevel` 差 ≤15%）
19. 运镜有没有起止理由？（`camera` 关键帧间隔内位移 ≤0.6 米；每 6 秒镜头 ≤1 次主导运动）
20. 缩小到 240 像素宽还认得出焦点吗？（CAMJ 卡原法：缩略图仍第一眼见主体才算构图成立）

---

## 第五章：低轮次改稿工作流（Contact-Sheet 拼图联看 + 冷读）

**第一步 · 抽帧拼 8 格联看**。用 `tools/preview_shots.mjs` 对每镜首帧、中点、尾帧抽图（SKILL.md 第五节命令），每镜取 2~3 个时间点、全片拼成一张 8 格大图一次看完——这对应 Nano 评审卡的 STRIPS 联看思想：**问题只在并排时才现形**（相邻两镜太像、亮度漂移、道具失踪）。禁止逐张单看，单看你只会逐帧原谅。

**第二步 · 对着 8 格读一遍 COLDREAD**：只问三个观众问题——①每一格一秒内找到主体了吗？②相邻格之间"切镜三变"占了吗？③整排看下来有没有连续三格是同一景别同一机位？把不合格格子的镜号列成一张问题清单，**每轮最多圈 5 个定点**。

**第三步 · 每轮只改这几类定点参数**（Nano TAKEFIX 心法 + SKILL.md 修改纪律）：
- 构图问题 → 只动 `camera` 关键帧的 `pos`/`look`/`fov`；
- 亮度与气氛 → 只动 `keyLevel`/`rimLevel`/`hemiLevel`（以及 `museumFogDensity`，一次 ±0.02）；
- 颜色与质感 → 只动 `grade` 的 `bloom`/`saturate` 或色板档位；
- 层次单薄 → 加/减一层 `mist`、`field`、`volumetric`，一次只加一层。

**第四步 · 定点复渲**：改完只重渲出问题的那几个时间点（不是全片 540 帧重跑），对着原 8 格图比"改前改后同帧"，确认该格问题消失且其他格没被连带改坏。

**第五步 · 收敛判据**：1~2 轮内必须收敛。**严禁为修一处文字重叠而重写整份 manifest**（SKILL.md 原文纪律）——manifest 是账本不是草稿纸。两轮后仍不满意的问题，若属于图层能力边界（比如要真实景深虚化），记进片子的 LIMITS 说明而不是无限调参；全量出片前跑 `ff check`（含 `visual` 像素门禁）绿灯才算交付。

---

*版本：v1 · 依据 Nano 工艺卡 13 篇 + 评审卡 6 篇 + FF 引擎源码实测参数撰写。参数名如与后续源码演进不符，以源码为准并更新本表。*
