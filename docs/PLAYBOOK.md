# 一条命令出片（零模型调用）· PLAYBOOK

整理：2026-12-30 ｜ 起因：cad-demo 成片花了整段对话积分，把「试错」固化成规则后，下一条片只需改 spec。

## 怎么用

```bash
# 只验证（写 manifest + manifest 契约检查，不渲染）
node tools/remix_film.mjs --from codefilm/cad-demo/film.manifest.json --spec codefilm/cad-demo/remix.spec.example.json

# 全流程（validate → terminal → ao → render → encode → check），一条命令出片
node tools/remix_film.mjs --from codefilm/cad-demo/film.manifest.json --spec codefilm/cad-demo/remix.spec.example.json --build
```

产物：`codefilm/<id>/film.manifest.json`、`codefilm/<id>/<title>_<N>秒.mp4`、`reports/<id>/report.md`。
spec 里只写你要改的字段（其余继承模板）：`id / title / outDir / shots / camera / geometry / terminal / scene / video`。
`shots` 给 `[{name,intent,caption,dur,chapter}]`，脚本自动生成：镜头卡、`timeline.cues`、`timeline.chapters`、
总时长、摄像机关键帧按比例缩放。

## 已经固化成代码的规则（不用再靠人记）

| 规则 | 出处（踩过的坑） | 现在谁做 |
|---|---|---|
| `composition.whitespace` 声明值必须 ≥0.40 | 15s cad-demo 写 0.36 直接 FAIL | 脚本强制 `max(0.40, …)` |
| 字幕/旁白文本 ≤18 字、intent ≤20 字、时长=镜头之和、cues 与 captions 一一对应 | 契约校验 | 脚本自动生成 + 超长直接报错 |
| `terminal` 画面起点不能落在体检采样帧的淡入窗（0~0.3s） | 8s remix 在 t=5.8 被采样到淡入中的终端，对比度 3.99:1 FAIL | 脚本按采样格 `1+k*(dur-2)/5` 自动吸附 startAt |
| 冷蓝补光会把 highSat 顶爆（上限 12%） | 钢蓝灯光一版 highSat 20% | 见 §灯光（人改 spec 时不踩） |
| 生成的 terminal/ao 资产路径按片自动路由 | 防止覆盖别片资产 | 脚本自动 |

## 灯光/材质红线（改 scene 时照抄 cad-demo）

- 主光 `keyLight` 暖（默认），补光/半球光用 `snow` 中性白；`fill` 若用 `fillLight` 蓝色强度 ≤0.55
- 材质 `metalness 0.28–0.35 / roughness 0.46–0.5`；`roles` 用 `stakes / outpost / stakes`
- 机位起点：竖屏 fov 42，距 5–7.5，看 `y≈0.4`，相机 `y≈2.2–2.9`（高一点的俯角才看得见台面）

## 什么时候还得叫 WB（模型不可替代）

1. 新母版/新美术风格（要新的画面语言，不是改字段）→ **先去 `cases/` 挑现成案例**（39 个可商用案例 + 163 条风格目录，见 `docs/CASES.md`），照配方抽 token 比从零想便宜
2. 门禁 FAIL 且原因不在上表（要排查）
3. 新素材进来（新模型导入、排版、拆件）
