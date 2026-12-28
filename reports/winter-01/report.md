# 出片体检报告 · 函数锻造 · 雪原沙盘

- 片子：winter-01
- 色板/画幅：night / v
- 结论：**不通过，先修**
- 时间：2026-12-28T16:49:09.242Z

| 检查项 | 结果 | 说明 |
|---|---|---|
| manifest | ✅ | ok |
| style | ✅ | 风格合规：通过（0 条提示） |
| shots | ❌ | Node.js v24.15.0 |
| media | ⏭️ | 还没有成片（codefilm\winter\函数锻造_雪原_10秒.mp4），先跑 ff build |

## 失败详情

### shots

    SyntaxError: Unexpected identifier 'per'
        at compileSourceTextModule (node:internal/modules/esm/utils:318:16)
        at ModuleLoader.moduleStrategy (node:internal/modules/esm/translators:90:18)
        at #translate (node:internal/modules/esm/loader:451:20)
        at afterLoad (node:internal/modules/esm/loader:507:29)
        at ModuleLoader.loadAndTranslate (node:internal/modules/esm/loader:512:12)
        at #getOrCreateModuleJobAfterResolve (node:internal/modules/esm/loader:555:36)
        at afterResolve (node:internal/modules/esm/loader:603:52)
        at ModuleLoader.getOrCreateModuleJob (node:internal/modules/esm/loader:609:12)
        at node:internal/modules/esm/loader:628:32
        at TracingChannel.tracePromise (node:diagnostics_channel:362:14)
    Node.js v24.15.0
