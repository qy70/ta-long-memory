<h1 align="center">「祂 / Ta」— 长记忆 AI 应用与核心开源引擎</h1>

<p align="center">
  <strong>独立设计并上线的跨端长记忆 AI 应用（Android <code>v2.1.4</code> + Web PWA）</strong><br>
  目录优先两阶段召回 · 四主语记忆隔离与人工编辑锁 · 世界观时代工具门控
</p>

<p align="center">
  <a href="README.md">English</a> &nbsp;·&nbsp; 简体中文
</p>

<p align="center">
  <a href="https://ssrqy.cn/ta/app/"><img src="https://img.shields.io/badge/在线体验_Web_PWA-ssrqy.cn%2Fta%2Fapp-2f6fed?style=flat-square" alt="Web PWA"></a>
  <a href="https://ssrqy.cn/projects/ta/"><img src="https://img.shields.io/badge/架构详述-ssrqy.cn%2Fprojects%2Fta-27272a?style=flat-square" alt="架构详述"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/核心源码协议-MIT-27272a?style=flat-square" alt="MIT 协议"></a>
  <img src="https://img.shields.io/badge/运行依赖-零依赖_Node_ESM-27272a?style=flat-square" alt="零依赖">
</p>

> **产品与开源边界说明：** **「祂 / Ta」** 是已公网交付运行的跨端长记忆产品（Android `v2.1.4` + Web PWA，在线体验地址：[**ssrqy.cn/ta/app/**](https://ssrqy.cn/ta/app/)）。本仓库遵循 MIT 协议公开其**零依赖核心工程模块**（目录优先两阶段召回、70% 预算强制裁剪与世界观时代工具门控）与系统架构文档；完整客户端 UI、Android Keystore 绑定及同源代理服务端不在此仓公开分发。

---

## 实机产品界面

<table>
  <tr>
    <td align="center" width="33%">
      <img src="assets/screenshots/ta-home.webp" alt="祂多角色与世界观管理首页" width="100%"><br>
      <sub><strong>多角色与世界观矩阵</strong><br>独立管理时代设定、性格档案与记忆作用域</sub>
    </td>
    <td align="center" width="33%">
      <img src="assets/screenshots/ta-chat.webp" alt="祂世界观工具门控对话界面" width="100%"><br>
      <sub><strong>按世界观裁剪可用工具</strong><br>古风/架空世界自动移除现代联网搜索能力</sub>
    </td>
    <td align="center" width="33%">
      <img src="assets/screenshots/ta-memory.webp" alt="祂四主语隔离记忆库与编辑锁" width="100%"><br>
      <sub><strong>四主语隔离与手写编辑锁</strong><br>用户手写纠正覆盖旧抽条并标 <code>superseded</code></sub>
    </td>
  </tr>
</table>

---

## 解决的核心工程问题

| 长记忆对话痛点 | 「祂 / Ta」的工程解法 | 关键约束机制 |
| --- | --- | --- |
| 记忆全量注入撑爆窗口；切片 RAG 易丢失主语与情景边界 | **3 类常驻 + 11 组情景目录召回** | 每轮直发 3 类常驻锚点（称呼/关系/表达）；其余 11 组按窗口余量走 **2 阶（全目录装入）** 或 **3 阶（先判组再选子目录）** 路径，严控在 **70% 配置预算**内，8 秒超时退回本地二元组检索。 |
| 用户手动改过的事实被后台抽取记录覆写冲突 | **四主语隔离 + `factKey` 纠正链** | 记忆显式划分 `user` / `character` / `shared` / `world` 四域；<code>applyCorrections()</code> 按归一化话题主干让手写锁覆盖只读抽取记录，旧条标 <code>superseded</code> 保留原文可核查。 |
| 古风/架空角色调用现代搜索或报电子时钟出戏 | **`worldviewGuard` 门控 + 尾部注入天色** | 在非现代时代下从 Tool Schema 中直接移除 <code>web_search</code> 并注入禁区词；实时时间或 8 档天色只追加在末尾 <code>user</code> 消息，保证系统前缀稳定不变以利缓存复用。 |
| 导入上百兆历史聊天 ZIP 归档导致端侧内存溢出 | **中央目录预检 + 滑窗分块归并** | 先用 <code>fflate</code> 读取中央目录与 <code>manifest v3</code>，沿 <code>current_message_id → parent_id</code> 还原主干分支，去重后按 6 万字窗口（重 500 字）有序整理。 |

---

## 开源核心模块（`src/`，零第三方依赖 · MIT）

| 模块文件 | 职责边界 | 核心导出 |
| --- | --- | --- |
| [`src/catalog.mjs`](src/catalog.mjs) | 确定性 Token 估算与 Pass-1 目录摘要格式化（原始正文零透传） | `buildCatalog`、`formatCatalogForPrompt`、`estimateTokens` |
| [`src/select.mjs`](src/select.mjs) | 中英文二元组匹配器与白名单约束的 LLM JSON 选组路由 | `createKeywordSelector`、`createLlmSelector`、`normalizeSelection` |
| [`src/fetch.mjs`](src/fetch.mjs) | 先确认所有常驻组能完整装入，再加入可选内容 | `fetchBudgetedGroups` |
| [`src/pipeline.mjs`](src/pipeline.mjs) | 两阶段检索完整编排与 Token 节省对比追踪输出 | `runRetrievalPipeline`、`formatTraceSummary` |
| [`src/worldview-guard.mjs`](src/worldview-guard.mjs) | 按世界观裁剪 OpenAI Tool 列表、年代禁区规则与 8 档尾部天色 | `defaultWorldviewFor`、`allowedToolsFor`、`buildTimeContext`、`buildWorldviewRules` |

完整交互轨迹演练与架构图谱见：[**ssrqy.cn/projects/ta/**](https://ssrqy.cn/projects/ta/)

---

## 预算不足时的行为

执行 `node examples/demo.mjs` 可复现咖啡店样例，使用本地关键词和模拟模型。第一组查询含目录估算为 1,448 个 token，全量文本为 2,164 个。样例仅说明这一组输入的差异，实际计费取决于服务商。

调用 `fetchBudgetedGroups` 或 `runRetrievalPipeline` 后先读 `result.status`。`ready` 表示常驻组完整，可选组仍可能被截断或丢弃。若扣除预留后常驻内容装不下，返回 `insufficient_resident_budget`、空上下文和空加载列表。此时应停止生成，缩减必需内容或提高预算后重试。

可从检索结果的 `budget.requiredResidentTokens` 和 `budget.residentShortfallTokens` 查看所需量与缺口。被阻止的请求不计算节省比例，相关指标为 `null`。默认计数使用估算器，若有指定模型的计数器，请在建目录和检索时提供相同的 `tokenEstimator`。[查看回归测试](test/resident-budget.test.mjs)

以上行为适用于公开 MIT 模块。完整 Web 应用将聊天记录存入 IndexedDB。体验模式使用本地模拟回复。在线模型会收到本轮消息及相关历史或记忆，受支持的服务商通过本站同源代理转发请求和用户提供的 API 密钥。部分接口会在填写密钥后、保存前查询模型列表。联网搜索和使用诊断默认开启，可在设置中关闭。

## 本地运行单元测试（`Node >= 18`，免 `npm install`）

```bash
git clone https://github.com/qy70/ta-long-memory.git
cd ta-long-memory
node --test test/*.test.mjs
node examples/demo.mjs
```

---

## 许可边界说明

- 本仓库公开的 `src/`、`test/` 与 `examples/` 核心工程模块采用 **[MIT License](LICENSE)** 开源。
- 完整的「祂 / Ta」Android v2.1.4 与 Web PWA 前端界面及同源代理服务端源码属于专有产品代码，不在本公开仓内分发。
