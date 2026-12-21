# Changelog

本项目的版本号和变更记录遵循 [Semantic Versioning](https://semver.org/) 与 [Keep a Changelog](https://keepachangelog.com/) 的约定。

## [1.0.0-beta.12] - 2026-12-21

> **验收状态（2026-12-21）：** beta.12 是本地候选，已在当前 Desktop profile 从本地 beta.12 tgz 安装并应用（`application: applied`）；`dsh-model-relay` 1.0.0-beta.12 的 enabled/installed 为 true，`selectedDefault` 仍为 `relay-quality`。默认 `quality` 模式已带上 `QUALITY_INSTRUCTION`（依据 2026-12-21 Astra × DSF 谷价实测推荐）：先做任务分类与风险识别；简单低风险交 `relay_quick`（DSF Low）；重复/批量先由 Astra 制定可复用验收清单、再交 `relay_execute`（DSF High）执行；复杂/高价值由 Astra High 分析决策；自动验收优先；只有自动验收失败、异常证据、高风险歧义或关键结论需要独立证据时才按需调用 `relay_review`（Astra High）；验收通过即停止，不无条件全量复核、不循环互审。`reviewSection` 中原先“每次实质变更完成后必须复核”的固定要求改为按需复核。新策略对新会话生效（已有会话保留原绑定）；离线测试通过；真实模型 E2E 与安装后的真实新会话验证尚未完成；未发布到 npm；GitHub 发布由标签 `v1.0.0-beta.12` 的 Release 工作流生成，发布状态与资产以 [GitHub Releases](https://github.com/3jsos/dsh-model-relay/releases) 为准。
>
> beta.12 基于本地候选 beta.11，只调整默认 `quality` 模式的补充要求与共享的复核/升级提示；配置 schema（`version: 1`、角色固定、字段集合）不变；beta.1–beta.11 历史条目与本地打包产物保留。

### Added

- **默认质量协作策略（`QUALITY_INSTRUCTION`）**：`lib/defaults.js` 导出 `QUALITY_INSTRUCTION` 并写入 `modes.quality.instruction`；`examples/relay.json` 同步。策略覆盖：①任务分类与风险识别；②简单低风险且验收客观明确的任务交 `relay_quick`（helper 别名首选 DSF Low），但金额/单位/数值/约束/SQL/代码/关键结论出错代价高，不得只凭 DSF Low 自述通过；③重复或批量任务由主代理（Astra）制定一次可复用的验收清单（输入字段、高风险边界、可执行检查、停止条件、需人判断项），再交 `relay_execute`（DSF High）按清单执行；④复杂、高价值、关键决策或紧急任务由 Astra High 分析并决策，实现交 `relay_execute` 分模块完成；⑤自动验收优先（单测、独立复算、事件重放/对账、边界/反例、SQL 对照、可行性/最优性验证），必须读取实际输出核对；⑥证据驱动升级与提前终止——验收通过即交付并停止，不做无条件全量复核、不循环互审，只有失败证据/高风险异常/关键结论需要独立证据时才调用 `relay_review`（Astra High），并只提供失败位置、最小输入、实际结果、预期结果、复现命令与要质疑的风险；复核可驳回误报，同一问题一次修订仍失败就保留失败样例与假设停止返工；⑦控制代理启动成本（每次独立代理约 1.9 万 token 固定上下文）。
- **按需独立复核**：`lib/compile.mjs` 的 `reviewSection` 不再要求配置了 `relay_review` 的模式在每次实质变更后强制复核；改为默认以确定性验收和当前模式补充要求为准，按异常证据/高风险歧义/关键结论按需发起针对性复核，并明确同一问题修订一次仍失败即停止返工。`relay_review` 目标与角色绑定保持不变，质量模式仍由 Astra High 承担审计升级。
- **测试**：`test/compile.test.mjs` 更新默认配置断言，新增默认质量策略覆盖率与“无无条件复核/无策略泄漏到其他模式”测试；`verify.mjs` 版本历史与文档断言同步。

### Changed

- **版本与文档**：版本升级至 `1.0.0-beta.12`；同步 README、SECURITY、docs/PROVIDERS.md、docs/RELEASE.md、docs/RETROSPECTIVE.md。默认配置的 `models`、角色绑定、`costScheduler` 与 schema 不变；仅 `quality.instruction` 与复核提示变化。

## [1.0.0-beta.11] - 2026-12-18

> **验收状态（2026-12-18）：** beta.11 是本地候选，已在本机 Desktop profile 从本地 beta.11 tgz 安装并应用（`application: applied`）：`dsh-model-relay` 1.0.0-beta.11 的 enabled/installed 为 true，`selectedDefault` 仍为 `relay-quality`，旧 `@local/dsh-ai-collab` 停用。**真实 UI 核对尚未完成**：安装返回 `application: applied`，但当前桌面窗口仍加载上一版客户端模块（页面 boot 图中 `dsh-model-relay` 的 revision 未随安装、启停或页面刷新变化），实际 `@` 菜单没有出现“子对话”分组；已验证的是 Host RPC/模块与客户端源逻辑的离线测试。需要完整重启 DSH（或使客户端模块图重建）后，在接力主对话输入 `@` 再核对“子对话”分组、点击展开、选择与“返回主对话”；在完成前不能写成已通过真实 UI 验收。真实模型 E2E 尚未验证/未通过，其他手工项仍未验收；未发布到 npm。GitHub 发布状态与资产以 [GitHub Releases](https://github.com/3jsos/dsh-model-relay/releases) 为准，发布流程见 [docs/RELEASE.md](docs/RELEASE.md)。
>
> beta.11 基于本地候选 beta.10，只调整接力主对话的 `@` 引用菜单呈现；配置 schema、模型路由、守卫、成本调度、Token 账本与预算契约不变；beta.1–beta.10 历史条目与本地打包产物保留。

### Added

- **接力主对话的 `@` 子对话可点击隐藏菜单（`relay-subagents` 源 + `referenceSubagents` RPC）**：beta.10 的 process-local `reference-filter` 继续让内置 `reference` 源隐藏 `header.origin === 'subagent'` 的候选（`fail-open` 语义不变）；新增客户端 `@` 源 `relay-subagents`（`order: 0.5`、`showGroupTitle: false`）与 Host RPC `referenceSubagents`。仅当 `runtime.managedPresetFor(agent)` 为托管接力主预设（排除 `relay-worker` / `relay-critic`）时，Host 用 `listSubagentReferenceCandidates` 调用解析器原始的 `listCandidates`（绕过过滤包装）、再用 `sessionQuery.listSessions` 的持久 `header.origin === 'subagent'` 过滤，返回带规范 `@[label](dsh-session:…)` mention 的子对话候选（上限 500）；agent 不可用、来源查询失败、异常或取消时返回空或中止，不改变内置主候选列表。客户端未展开时只渲染“子对话”分组下的“展开 N 个”行；用户点击/回车后通过 `InputTriggerController.toggleSource('relay-subagents', hit)` 重新打开同一 `@` 菜单，但只显示本源子对话（带“返回主对话”行），不改写草稿；选择后经内置 `reference` codec 插入普通 session mention。关闭菜单后恢复折叠；输入新查询时沿用原生菜单重查并在展开状态下列出匹配子对话。该分组只在托管接力主对话中出现；普通会话与 `relay-worker` / `relay-critic` 的 `@` 菜单保持 DSH 原生行为。只改变候选展示并执行一次只读查询，不删除或修改会话，不阻止手输 mention、拖拽引用、已有引用或 `prepare` 内容，**不是权限隔离**；依赖 DSH `0.3.0-rc.4` 的 `inputTriggers`、`InputTriggerController.toggleSource`、`sessionReferenceResolver`、`sessionQuery`，DSH 升级后需重新验证。
- **离线测试**：`test/reference-filter.test.mjs` 新增 `listSubagentReferenceCandidates` 的仅子代理过滤、原始 `limit`/`query`、规范 mention 转义、缺少服务/来源失败/取消行为；`test/client.test.mjs` 新增 `relay-subagents` 源的折叠、展开、返回、选择、关闭复位与 RPC 失败静默；`verify.mjs` 新增对应静态/运行时探针与版本、文档断言。

### Changed

- **版本与文档**：版本升级至 `1.0.0-beta.11`；同步 README、SECURITY、docs/PROVIDERS.md、docs/RELEASE.md、docs/RETROSPECTIVE.md，并保留 beta.1–beta.10 历史与既有本地打包产物。`docs/RELEASE.md` 的 `tools/package.mjs` 预检命令与打包示例改用 `v1.0.0-beta.11`；旧版本标签与资产不移动、不覆盖。

## [1.0.0-beta.10] - 2026-12-17

> **验收状态（2026-12-17）：** beta.10 是本地候选，已在本机 Desktop profile 从本地 beta.10 tgz 安装并应用（`application: applied`）：`list_bundles` 显示 `dsh-model-relay` 1.0.0-beta.10 且 enabled/installed 均为 true，旧 `@local/dsh-ai-collab` 停用，`selectedDefault` 仍为 `relay-quality`，`dsh_relay_config read` 显示 `runtime.active`/`appliedActive` 为 true、`legacy.detected` 为 false。已完成一次真实 UI 的只读核对：新开会话的预设下拉只显示内置模式与新版接力预设；在空输入框仅键入 `@` 后，引用菜单分组为“文件与文件夹”“对话”“插件”，未出现“子智能体”会话分组，未出现 `origin=subagent` 的会话候选（菜单 50 条对话候选均对应非 subagent 根会话；磁盘上 241 个 `origin=subagent` 会话中有标题者无一出现），普通根会话与文件引用仍可见；“插件”分组仍列出已安装插件入口。验证后已清空输入并退出草稿，未发送消息、未发起模型请求。真实模型 E2E 尚未验证/未通过，其他手工核对项仍未验收；未发布到 npm。GitHub 发布由标签 `v1.0.0-beta.10` 的 Release 工作流生成，发布状态与资产以 [GitHub Releases](https://github.com/3jsos/dsh-model-relay/releases) 为准，发布流程见 [docs/RELEASE.md](docs/RELEASE.md)。
>
> beta.10 基于上一本地候选 beta.9（未安装、未发布，本地打包产物仅作历史保留），沿用 beta.9 的变更与离线回放说明（见下）；下文“已实现”只指代码与离线测试覆盖的机制，真实模型 E2E 与其余手工验收仍未通过。

### Added

- **接力主对话的 @ 引用候选隐藏子代理会话（`lib/reference-filter.js`）**：新增 DSH `0.3.0-rc.3` 的 Host 侧 process-local 适配，通过 `ctx.inject(['sessionReferenceResolver'], ...)` 跟随服务生命周期并包装该实例的 `listCandidates`。仅当 `runtime.managedPresetFor(agent)` 返回本插件托管的接力主预设（排除 `relay-worker`、`relay-critic`）时，过滤 `header.origin === 'subagent'` 的候选，覆盖直接、嵌套及其他会话的子代理；保留排序、查询、自身排除、`limit` 重填与取消。普通非接力会话、内部 `relay-worker` / `relay-critic` 与未托管预设直接委托原方法，不额外查询来源。来源查询不可用、同步抛错、异步拒绝、返回非数组或结构无效时 fail-open 返回原候选；真实候选错误与取消继续传播。`Remote('candidates')` → `remoteExportCandidates` 动态调用 `this.listCandidates`，同样经过包装。`dispose` 或服务替换恢复原方法；重复安装/释放以引用计数共享同一包装，释放是幂等的。
- **范围与安全边界**：只改变本插件进程内的 @ 引用候选列表，不删除或修改任何会话，不阻止手动输入 mention、拖拽引用、已有引用或 `prepare` 内容（本实现未处理这些路径），**不是权限隔离**。依赖 DSH `0.3.0-rc.3` 的 `sessionReferenceResolver`、`sessionQuery` 与 gateway 结构，属于插件进程内适配，DSH 升级后需重新验证。
- **离线测试**：新增 `test/reference-filter.test.mjs`（10 个顶层测试、含子测试共 27 个通过），覆盖托管主模式隐藏直接/嵌套/其他会话子代理、普通会话与 worker/critic 原方法委托、排序/查询/自身排除/limit 重填、Remote 候选调用链、来源查询失败 fail-open、候选错误传播、取消、幂等安装与释放恢复；`test/host.test.mjs` 19 段通过。

### Changed

- **文档与版本**：版本升级至 `1.0.0-beta.10`，保留 beta.1–beta.9 的 CHANGELOG 历史与既有 beta.8/beta.9 本地打包产物；更新 README、SECURITY、docs/RELEASE.md、docs/PROVIDERS.md 与 docs/RETROSPECTIVE.md（以 beta.10 补充说明标注，不改写历史条目），说明新过滤的适用范围、fail-open 行为、非权限隔离边界及 DSH 升级重验要求。beta.10 是本地候选，已在本机 Desktop profile 本地安装验证，真实 UI 仅完成只读核对，真实模型 E2E 与其余手工验收仍未通过；未发布到 npm，GitHub 发布由标签 `v1.0.0-beta.10` 的 Release 工作流生成，发布状态与资产以 GitHub Releases 为准；beta.9 的前次本地候选产物仅作历史保留，不代表已发布标签或 Release。
- **验证与打包检查**：`verify.mjs` 的必需文件、运行时检查、测试白名单、版本历史与文档断言加入 `lib/reference-filter.js`、`test/reference-filter.test.mjs`、beta.9 历史保留及 beta.10 过滤契约与边界；新运行时探针校验托管主模式过滤、limit 重填、Remote 路径、非接力/worker/critic 委托、来源查询失败 fail-open、原方法恢复及 Host 接线。`tools/package.mjs` 将 `lib/reference-filter.js` 加入必需输入，并确认 `test/`、`verify.mjs`、`build.mjs`、`dist/` 与 `tools/` 不进入包文件；`package.json` 保留 `files` 规则，`lib` 自动包含新模块，版本为 `1.0.0-beta.10`。

## [1.0.0-beta.9] - 2026-12-17

> **验收状态：** beta.9 为本地候选，尚未安装或发布，未做安装后的在线验证。已安装 beta.8 的一次真实测试验证了委派、子回复和通知入队；详见本地验收报告，以父会话最终完成为通过条件。beta.9 已用此前的两条真实用量离线回放，非在线验收。下文“已实现”指代码、离线测试与上述离线回放覆盖的机制。

### Added

- **Token 用量账本与每受管 root 预算（默认关闭拦截）**：新增 `lib/usage-ledger.js` 与独立的 Profile `_usage` 存储域。账本只汇总受管接力树（顶层受管 root 及其 `relay-worker` / `relay-critic` 后代）的 DSH 报告 `TokenUsage`（`assistant/message` 的 `data.usage` 或最后一个 `usage` 流式块、`assistant/attempt` 的最后一个 `usage` 流式块），按 main/worker/critic 与 input/output/cacheRead/cacheWrite 分桶；reasoning 是输出子集不重复相加，`totalTokens` 优先且超出分项部分记 `unattributedTokens`；同会话同 `turn`/`step` 的后到用量结算替换旧贡献，`llm/retry-started` 开启新尝试累加，按 `seq` 去重并持久化。缺失/无效报告只记 `missing`/`incomplete`，不伪造用量。全局 `maxTokens` 默认 `0`（仅观测）；大于 0 时同一上限独立适用于每个受管 root，达到后该 root 的主代理、worker、critic 在下一次 `agent/pre-step` 以 `MODEL_RELAY_TOKEN_BUDGET` 拒绝请求。只在下一次请求前检查，在途、并发、重试仍可能超额；非受管会话不受影响，不记录或推算金额（`cost: null`），不按相对权重折算。`read` 快照新增 `usageLedger`，`budgetSave` 以修订号 CAS 保存且不改变接力配置；重新应用配置不清零、重载保留。留存上限 **100 个 root、每 root 32 个会话条目**，按最久未触碰淘汰；root 淘汰后旧会话恢复从空账本开始（可绕过原预算），会话淘汰置 `trimmed: true` 且重放去重不再保证。存储不可用时为只读内存观测且不能保存新预算。
- **配额守卫可选自动回升（`autoRestore` 默认 `false`）**：新增设置字段 `autoRestore`；缺省为 `false`，兼容旧四字段客户端，且旧客户端保存四字段时不会关闭已显式开启的状态。仅当本守卫自己把受保护 Magpie Codex 降级到别名备选或固定兜底时，才可能回升同一原路由：当前选择与 `model/selection` 锚点未检测到手动、外部或成本调度事件改写（改走再改回也作废），预设、原 provider、角色候选链、守卫/成本策略未变；同一个非 `held` 的 `codex/*` 账号的 5 小时与 7 天剩余都严格高于各自阈值，带时区的可信更新时间（`quota.readAt` 存在时只认它，否则用 `entry.at`）在允许 5 秒偏差、不超前 5 秒且不超 120 秒范围内，同一账号有**两次不同的更新时间观察且首次与最后一次新鲜观察跨至少 60 秒**。轮询/状态只累计恢复健康、不主动回升（超阈值时仍可能触发降级），仅 `agent/pre-step` 同步复核后切回一次；超阈值、快照缺失/无效、账号/时间源/链/策略变化、agent 释放等会清零稳定进度，实际改变守卫设置会清空待恢复状态。待恢复状态、`pendingRestores` 与 `lastRestore` 只在当前进程内存；`view` 补充 `lastRestore` 与 `pendingRestores`。
- **离线接力 E2E 记录检查工具与夹具测试**：新增 `tools/check-relay-e2e.mjs` 与 `test/relay-e2e.test.mjs`。该脚本仅用于开发/验收，**不随 npm 包分发**，只读显式传入的已保存 DSH v4 记录（JSONL、多帧 zstd 或会话目录），不联网、不调用模型、不读凭据、不写 Profile、不安装；输出脱敏 JSON 并核对最小 `relay-quality → relay_quick → relay-worker` 链、真实工具调用/激活/目录与结算通知、worker 无工具且精确回复短语、根最终回复及等待路径（`wait_agent` / `native-auto-wake` / `in-turn-delivery`）。它只对显式传入的已保存记录做离线核对，不替代安装后的在线验证；beta.9 状态见上。
- **离线测试覆盖**：新增 `test/usage-ledger.test.mjs`，并扩充配额守卫 `autoRestore`、成本路由与配额守卫协作、等待提示等测试；全部由 `verify.mjs` 在同一进程加载。

### Changed

- **成本调度换档与手动选择保护**：调度器记录自身写入后的 `model/selection` 事件锚点；检测到额外事件（包括手动改走后改回原路由）时放弃对该 agent 的接管。恢复（resume）、清理或压缩后加载的会话保留持久选择，不会仅因加载被重新调度；真实宿主仅 `startup` 新建事件可首次接管。`price` 明确为相对权重而非金额，成本策略变化会使相关自动回升失效；成本调度仍不读取 Token 账本或真实账单。
- **等待与唤醒提示**：`relay-quality` / `relay-fast` 提示词改为遵循 DSH `0.3.0-rc.3` 宿主语义：优先直接结束当前轮次等待运行时自动投递完成通知并唤醒空闲父代理（仅父代理在线时）；只有必须在同一轮次/同一次工具调用收齐结果时，才单次调用带足量 `timeout_ms`（10000–3600000 的整数）的 `wait_agent`；收到 `{timedOut:false}` 后立即结束等待与代码执行；明确 `wait_agent` 只返回是否超时、不返回正文也不消费输入，不能据此宣称成功；超时或未自动递送时改用一次长阻塞并核对 `list_agents`、实际工具记录与交付物。只读审阅、worker、critic 不教导 `wait_agent`。
- **文档与版本**：版本升级至 `1.0.0-beta.9`，保留 beta.1–beta.8 的 CHANGELOG、标签与 Release 历史说明；README、SECURITY、docs/RELEASE.md、docs/PROVIDERS.md 与 docs/RETROSPECTIVE.md（以 beta.9 补充标注历史条目）同步说明 `autoRestore` 默认关闭与限制、Token 账本/预算的每 root 语义与留存/超额/缺用法边界、相对权重非金额、成本调度手动保护、等待策略及 `tools/check-relay-e2e.mjs` 实际用法，并统一记录 beta.9 的本地候选/离线回放验收状态与 beta.8 已安装真实测试的适用范围。
- **验证与打包检查**：`verify.mjs` 的必需文件、运行时检查、文档/历史断言加入 `lib/usage-ledger.js`、`test/usage-ledger.test.mjs`、`test/relay-e2e.test.mjs`、`tools/check-relay-e2e.mjs`，校验默认 `autoRestore: false` 与旧四字段兼容、默认 `maxTokens: 0`、`_usage` 域、100/32 留存、严格预算白名单、`MODEL_RELAY_TOKEN_BUDGET`、`budgetSave`/`usageLedger` 接口、等待提示和离线脚本 CLI 用法；保留原有 beta.1–beta.8 及运行时/打包断言。`tools/package.mjs` 将 `lib/usage-ledger.js` 加入必需输入，并确认 `tools/`（含 `check-desktop`、`check-relay-e2e`）不进入 npm 包。

### Security

- **账本数据最小化与边界**：`_usage` 只保存哈希化 root/会话标签、数值桶、缺失计数、`lastSeq`、时间与全局 `maxTokens` 设置，不保存提示、回复、模型、提供商、凭据或原始会话 id，不上传；RPC 诊断只返回当前会话所属 root，模型只读工具不返回 `usageLedger`。留存有界且 root 淘汰可导致旧会话预算从零开始；Token 预算是下一步前拦截而非实时硬上限，不能替代提供商账单额度。
- **自动回升的保守边界**：默认关闭，只在守卫能证明 fallback、事件锚点、策略/链/provider 与同一账号新鲜度均满足时于 pre-step 触发；不抢回手动或外部选择，待恢复状态不持久化。所有新增检查只读本地状态/存储，不增加网络、模型调用或凭据访问。

## [1.0.0-beta.8] - 2026-12-17

### Added

- **旧新插件共存提示（只读可见性，不是新路由规则）**：`runtime.legacy = {detected, presets}` 只读检测旧 `dsh-ai-collab` 与仍在运行的旧 `collab-*` 预设，并在模型协作中心概览/运行诊断提示可能存在两套入口或两个配额守卫（存量共存风险）；它只展示已知风险，不阻塞新版校验、保存草稿或保存并应用，不会停用、卸载、修改或删除旧插件、旧预设、旧守卫或旧配置。确认新版接力预设可用后，仍需用户自行到 DSH 插件页停用旧 `dsh-ai-collab`；本版本不会自动接管或迁移旧插件。
- **只读运行观察 `telemetry`（仅内存，不是账单）**：运行诊断新增当前运行实例的观察数据。`telemetry.router` 含 `counts`（`evaluated`、`changed`、`kept`、`unresolvedWorkers`）与 `recent`（内存保留最近 20 条 `selected`/`kept`/`unresolved` 记录，界面显示最近 8 条；含时间、`preset`、`role`、`alias`、`from → to` 路由及可选原因）；`telemetry.guard` 含 `limits`（每子代理 200 步、并发 3、去重 600000ms、pending 15000ms）与 `counts`（`trackedChildren`、`pendingDelegations`、`budgetDenied`、`concurrencyDenied`、`duplicateDenied`）。未决 worker 仅标记为未被成本调度接管，不会自动改绑。所有观察只在内存，不持久化、不写入 Profile、不上传，插件重载、重新应用或 DSH 重启后清零；不读取真实账单、实际 token 或费用，不是 token/USD 预算、账单或审计账本，也不保存完整提示或会话全文。

### Changed

- **候选编辑器稳定行状态**：候选行改用仅存在于编辑器组件内存中的稳定 key 关联焦点、成本设置折叠等行内状态；在新增、删除、上移/下移或“设为主模型”后，状态跟随原候选而不是按当前下标错位。key 不写入配置 schema、导出 JSON 或候选回退顺序。
- **提示词纪律强化**：共享预设规则补充“先锁定术语与验收标准、歧义先确认”“结论/路由/测试按当前实际记录核验，单测通过不等于 UI 或集成通过，发布前验证受影响的真实用户路径并如实报告未验证项”“协作按需、不空转轮询，收到完成通知先核对交付再继续、补做优先复用现有子代理”等要求；委派规则改为先做独立可做的工作，确实需要结果再调用 `wait_agent`，并强调实际读取文件/diff/测试输出后再验收。提示词只能降低风险，不能强制模型遵守或替代真实测试/E2E。

### Fixed

- **成本护栏父会话归一化**：`parentSession` 现在同时接受字符串 id 与带 `id` 或 `sessionId` 的对象形式，与运行时的父会话关联方式保持一致；修复对象形态导致的并发/等待统计偏差。护栏阈值与行为不变（受管子代理 200 请求步、同父并发 3、去重 600000ms、pending 15000ms），归一化不会放行额外子代理。

### Changed

- **无 schema 变更**：v1 JSON schema 与 beta.5 契约不变——候选仍位于 `models.<alias>.candidates`（1–3 项，主候选加最多两个备选），`costScheduler` 仍只有 `enabled`/`timezone`/`peak`/`roleTiers`，模式 `*Backups` 与全局 `costScheduler.candidates` 仍被拒绝。本版本仅增加可见性（共存提示、只读运行观察）、状态修复与提示/护栏归一化，不新增路由规则、不自动切换或抢回、不改变配额/成本调度语义。
- 版本升级到 `1.0.0-beta.8`，保留 `1.0.0-beta.1`、`1.0.0-beta.2`、`1.0.0-beta.3`、`1.0.0-beta.4`、`1.0.0-beta.5`、`1.0.0-beta.6`、`1.0.0-beta.7` 的 CHANGELOG 历史、标签、Release 与资产；发行资产名与示例命令更新为 beta.8。`docs/RELEASE.md` 的手工验收新增旧新插件共存提示、仅内存 telemetry、稳定行状态与父会话归一化核对，并继续要求先单独推送 `main`、等待 `check.yml` 成功，再单独推送 `v1.0.0-beta.8` 标签，不移动旧标签、Release 或资产；首次发布脚本 `tools/publish.ps1` 仍仅用于历史 beta.1。
- `verify.mjs` 的 CHANGELOG/RELEASE 历史保留检查加入 beta.7，并补充 beta.8 共存/telemetry/提示纪律/稳定行状态/父会话归一化与 README/SECURITY/docs 同步断言；同时保留并合并后端契约检查（提示词纪律标记、router/guard stats 初始与释放形状、runtime legacy/telemetry 来源）。`docs/RETROSPECTIVE.md` 纳入 npm 包文件清单；`tools/package.mjs` 动态核对 README 链接文档，无需硬编码版本。

## [1.0.0-beta.7] - 2026-12-17

### Fixed

- **修复模型协作中心打开空白（beta.6 紧急回归）**：beta.6 新增的三步进度条把属性对象误放到了 `h(...)` 的 children 位置（`dmr-steps` 的 `className` / `aria-label` props 被当作 React child）。React 不会把普通对象渲染为子节点，导致模型协作中心初始渲染失败并显示空白。现在改为 `h('div', { className: 'dmr-steps', 'aria-label': ... }, ...children)`，属性对象只作为 props；打开中心恢复显示页签、三步提示与默认草稿。
- **补充严格渲染回归测试**：`test/client.test.mjs` 增加静态 child-shape 扫描与严格 React 渲染夹具，加载真实已注册的 Panel 组件并拒绝 plain-object children（旧的宽松渲染辅助会静默忽略对象），同时断言初始渲染文本包含全部三步提示。该测试覆盖“aria/props 对象误作 React child”造成的空白问题，防止同类回归被宽松测试放过。

### Changed

- 版本升级到 `1.0.0-beta.7`，保留 `1.0.0-beta.1`、`1.0.0-beta.2`、`1.0.0-beta.3`、`1.0.0-beta.4`、`1.0.0-beta.5`、`1.0.0-beta.6` 的 CHANGELOG 历史、标签、Release 与资产；发行资产名与示例命令更新为 beta.7。`docs/RELEASE.md` 的手工验收增加打开模型协作中心的空白回归检查，并继续要求先单独推送 `main`、等待 `check.yml` 成功，再单独推送 `v1.0.0-beta.7` 标签，不移动旧标签、Release 或资产；首次发布脚本 `tools/publish.ps1` 仍仅用于历史 beta.1。
- `verify.mjs` 的 CHANGELOG/发行指南历史保留检查加入 beta.6，并补充 beta.7 空白回归与严格渲染回归测试的文档断言；`tools/package.mjs` 按包版本与动态文件清单预检，无硬编码 beta.6 常量，无需改动。本版本除修复该渲染回归和补充回归测试外，不改变 v1 JSON schema、候选/成本调度/配额回退或成本护栏语义。

## [1.0.0-beta.6] - 2026-12-17

### Changed

- **布局与滚动**：模型协作中心外层容器严格限制在可用高度内（最大 100%、隐藏溢出），内容区成为独立的纵向滚动区域并保留底部滚动留白；底部操作区保持正常文档流，以固定弹性基准占位且最高占容器 45%，内容过高时自身滚动，并通过相对定位/层级与内容隔离。页签与三步提示共用粘性导航，滚动时保持可达；切换页签会回到内容顶部。长候选列表、长错误/确认信息或较矮窗口下，最后一项控件不再被底部操作区遮挡。
- **模型别名默认选择与候选编辑**：打开“模型与账号 → 模型别名”默认选中第一个模式的 executor 绑定别名（默认示例中为 `worker`；首个模式没有 executor 或该别名不在模型列表中时回退到首个模型别名）。候选标题改为“主模型”/“备选 1”/“备选 2”；非主候选提供“设为主模型”，把该候选移到第一位并作为主模型；别名标题旁新增主要操作“添加备选”，每个别名最多 3 个候选。添加备选不再克隆主候选的模型 ID 或推理强度，只沿用其提供商（无主候选提供商时取首个已注册提供商）；新行模型 ID 留空、自动聚焦并高亮，默认档位 3、未定价、不启用峰时倍率，推理强度使用适配器默认值。验证、保存、导出与候选回退顺序继续使用同一候选链语义。
- **候选成本字段与成本调度页**：每项候选的档位、有效单价与峰时计价收纳到默认折叠的“分时成本设置（可选）”区域，摘要显示“未设置”或当前价格/档位/峰时设置；有效单价留空仍可保存并作为顺序备选/配额回退，只是不参与成本调度。成本调度关闭时页面精简为说明、三步引导、启用按钮和“前往配置 {alias} 候选”跳转按钮（不展示峰时/预览详细控件）；启用后编辑分时策略与静态预览，并在成本页标题提供同一跳转按钮。成本页仍只编辑 `enabled`、时区、峰时与 `roleTiers`，候选元数据仍在模型别名页配置。
- **每页步骤提示与成功反馈**：每个页面的内容区上方显示三步提示“1 校验草稿 / 2 保存并应用 / 3 新会话选择接力预设”；保存并应用成功文案明确“已保存并应用，新会话生效：请新建会话并选择接力预设；已有会话保留原绑定。”（英文对应 `Takes effect in new sessions: start a new session and choose a relay preset; existing sessions keep their bindings.`），避免让用户误以为已有会话立即切换。校验、保存草稿、保存并应用、撤销等操作边界不变。
- **兼容性**：本版本只调整模型协作中心的界面、易用性与文案；v1 JSON schema、`models.<alias>.candidates` 的 1–3 候选契约、`costScheduler` 分时调度、别名内配额回退与受管子代理成本护栏均保持 beta.5 语义，既有 beta.5 配置继续有效。
- 版本升级到 `1.0.0-beta.6`，保留 `1.0.0-beta.1`、`1.0.0-beta.2`、`1.0.0-beta.3`、`1.0.0-beta.4`、`1.0.0-beta.5` 的 CHANGELOG 历史、标签、Release 与资产；发行资产名与示例命令更新为 beta.6。`docs/RELEASE.md` 手工验收增加界面易用性、滚动/页脚、候选编辑、折叠成本字段、成本页精简与 CTA、三步提示及成功文案核对，并继续要求先单独推送 `main`、等待 `check.yml` 成功，再单独推送 `v1.0.0-beta.6` 标签，不移动旧标签、Release 或资产；首次发布脚本 `tools/publish.ps1` 仍仅用于历史 beta.1。
- `verify.mjs` 的 CHANGELOG/发行指南历史保留检查加入 beta.5，并补充 beta.6 易用性手工验收说明的文档断言。`tools/package.mjs` 按包版本与动态文件清单预检，无硬编码 beta.5 常量，无需改动。

## [1.0.0-beta.5] - 2026-12-17

### Breaking Changes

- **候选与成本调度 schema 重构（beta.5 替代 beta.3/beta.4 的预发布字段，不自动迁移）**：移除模式上的 `primaryBackups`、`executorBackups`、`helperBackups`、`reviewerBackups`，并移除顶层 `costScheduler.candidates`；这些旧字段在编译校验与导入时都会被明确拒绝（导入路径分别报 `modeBackupsRemoved`、`costCandidatesMoved`），不会静默忽略或迁移。候选现在位于 `models.<alias>.candidates`：每个别名 1–3 项，第一项为主模型、其余为按序备选；每项为 `{ provider, model, reasoningEffort?, tier?, price?, peakAware? }`（`tier` 默认 3 且范围 1–3，`price` 为可省略的有限非负有效成本单位，`peakAware` 默认 false）。模型别名只能是旧简写 `{ provider, model, reasoningEffort? }` 或 `{ candidates: [...] }` 两者之一；同一别名内解析后的 provider/model/reasoningEffort 路由不可重复。需要从 beta.3/beta.4 手工改写配置。

### Added

- **模型别名候选编辑器**：在“模型与账号 → 模型别名”中可为每个别名维护 1–3 个候选，支持增删、上移/下移、主模型/备选标识、逐项测试入口，以及每项的 provider、模型 ID、推理强度、档位（1–3）、有效单价（可留空）与峰时计价开关。模式角色只绑定一个别名，界面提示候选不跨别名选择；校验、导入、导出与 `relay_status` 摘要同步使用候选链。旧简写别名继续有效并保持单路由编译形态、不产生候选元数据；未定价候选不参与成本调度，但仍可作显式备选与配额回退。
- **别名内配额回退顺序**：配额守卫按当前绑定别名的候选链向后轮转（优先当前候选之后的声明顺序）：阈值路径跳过同池受保护的 Magpie Codex 与未注册候选，明确的 `QUOTA` / `ACCOUNT_QUOTA` 错误路径可沿同一候选链继续；`RATE_LIMIT`、已中止请求与旧提供商错误不触发。别名配置多个候选时不再隐式追加固定 `deepseek-account / deepseek-flash / reasoningEffort high`，链耗尽时保持原模型；旧简写或仅一个候选时，受保护 Magpie Codex 仍保持旧固定兜底。`relay-worker` / `relay-critic` 通过父模式绑定的 executor/helper/reviewer 目标别名解析各自候选链，模式角色不会在多个别名间挑备选。
- **按别名内的分时成本调度**：调度只在当前角色所绑定别名自己的 `candidates` 中选择。`execute` 角色主代理使用其 primary 别名候选（`executor` 档），`relay-worker` 按父模式绑定的 executor/helper 目标别名取对应候选链（分别用 `executor`/`helper` 档），`lead` / `review` 主代理与 `relay-critic` 不调度；绝不跨别名或跨角色读取候选。只有已注册 provider 且档位不低于 `roleTiers[role]`、带有限非负 `price` 的候选参与；有效价 = `price × (peakAware && 峰时 ? multiplier : 1)`，最低有效价胜出，同价保留候选声明顺序。新 agent 首次创建可选最低有效价候选；后续仅在当前选择仍等于调度器 `lastManaged` 记录时才随峰谷或策略变化在所属别名内重选；手工选择或配额守卫回退后不抢回。未定价候选、未配置或关闭调度、无符合条件候选时保持当前模型；旧简写因没有定价候选不参与成本调度。

### Changed

- 顶层 `costScheduler` 现在只保留 `enabled`、`timezone`、`peak`、`roleTiers` 策略（部分字段省略时默认 `enabled: true`、`Asia/Shanghai`、`roleTiers.executor=3`/`helper=1`；`peak` 可选，包含 ISO weekdays 1–7、左闭右开且不支持跨午夜的 HH:MM windows、`multiplier>0`、可选 `skipDates`）。成本调度页只编辑这些分时规则与角色最低档位；候选的档位、有效单价、峰时计价与排序改在模型别名编辑器。静态预览会聚合配置中各模式绑定的别名候选以展示各角色最低有效价，但实际新建代理与子代理只在自身绑定别名的候选内选择；提示明确有效成本单位不是真实货币或账单，不读取真实账单。
- 版本升级到 `1.0.0-beta.5`，保留 `1.0.0-beta.1`、`1.0.0-beta.2`、`1.0.0-beta.3`、`1.0.0-beta.4` 的 CHANGELOG 历史、标签、Release 与资产；发行资产名与示例命令更新为 beta.5。`docs/RELEASE.md` 手工验收更新为候选编辑器与成本调度联合步骤，并继续要求先单独推送 `main`、等待 `check.yml` 成功，再单独推送 `v1.0.0-beta.5` 标签，不移动旧标签、Release 或资产；首次发布脚本 `tools/publish.ps1` 仍仅用于历史 beta.1。
- `verify.mjs` 移除 beta.3/beta.4 的旧模式备选与全局 `costScheduler.candidates` 断言，改为校验 `models.<alias>.candidates`（1–3、唯一路由、元数据默认值/边界、旧字段拒绝）、别名内成本选择与配额回退契约，并保留配额/成本护栏、隐私/打包等原检查。`tools/package.mjs` 仍按动态清单确认运行时输入，无需新增或硬编码文件名。可选本机检查 `tools/check-desktop.cjs` 的成本路由静态探针同步改为每别名候选列表契约，并补充缺少 `price` 的候选不参与成本选择的验证。

### Fixed

- 成本调度选出的候选与当前选择相同时不再重复调用 `model.select`，仍会刷新该代理的 `lastManaged` 与 worker 调度槽位记忆；避免同值重复选择产生多余通知或状态抖动。

### Security

- 候选新增的 `tier` / `price` / `peakAware` 只是非敏感路由元数据；候选对象仍仅允许路由字段与这三个字段（旧简写仍仅允许 provider/model/reasoningEffort），凭据或疑似凭据继续被编译与导入拒绝。有效单价由用户自行填写，成本调度不读取真实账单、余额、API 密钥或模型价格，也不发起额外网络请求；`lastManaged` 与候选切换记忆仅保存在进程内。

## [1.0.0-beta.4] - 2026-12-17

### Added

- **受管子代理成本护栏（固定默认，不在 UI 或配置中开放调整）**：本插件托管的子代理每个最多执行 200 个模型步，第 201 步在发送模型请求前以错误码 `MODEL_RELAY_SUBAGENT_STEP_BUDGET` 拒绝；仅统计受管子代理，被下游拒绝的步骤会回滚计数，会话释放时清理。同一父会话对同一 prompt（去除首尾并折叠连续空白，保留大小写）在成功委派后 600000 毫秒（10 分钟）内去重；同一父会话最多同时运行或提交 3 个子代理，覆盖 `relay_execute` / `relay_quick` / `relay_review` 及 PTC 嵌套调用，并同时统计运行中子代理与提交中预留。拒绝、失败或结果不明确的委派不写去重记录；护栏只在进程内保存状态、不改写参数，内部异常 fail-open。
- **提前压缩、工具结果裁剪与成本纪律（固定默认）**：每个接力预设挂载隔离的 `compaction-basic`、`command-compact` 与 `tool-result-pruner`，不硬编码摘要模型：`thresholdRatio: 0.22`、`headroomTokens: 32768`、`retainRatio: 0.10`、`maxTokens: 8192`、`compactionRetries: 1`、`maxOverflowRetries: 1`；工具结果裁剪 `thresholdChars: 4096`、`headChars: 2048`、`tailChars: 512`。所有接力预设的系统规则加入成本纪律：交办只给自包含简报、不粘贴完整历史或大文件、复用或合并同一路径/同一验证任务、完成后停止且不无目的地重跑。
- **可选的 `costScheduler` 分时成本调度**：v1 JSON 新增可选顶层 `costScheduler`（未配置的旧配置保持原样），可配置 `enabled`、IANA `timezone`、`roleTiers.executor/helper`（1–3，省略时为 3/1）、候选 `{alias, tier, price, peakAware?}`（最多 32 个，别名须存在且不重复，`tier` 为 1–3，`price` 为有限非负的“有效成本单位/每百万 token”）以及 `peak { weekdays(ISO 1–7), windows([{start, end}], HH:MM 左闭右开、不支持跨午夜), multiplier>0, skipDates? }`。峰时内仅对 `peakAware: true` 的候选乘以倍率；在已注册且档位不低于角色最低档位的候选中取最低有效价，同价按候选声明顺序。配置了 `costScheduler` 但省略部分字段时，默认 `enabled: true`、`Asia/Shanghai`、`roleTiers 3/1`；完全未配置时不调度且保持旧配置形态，没有候选也不调度。
- 调度范围与生命周期：仅调度本插件托管且 `execute` 角色的主脑（按 `executor` 档）以及可解析父会话的 `relay-worker` 按父模式映射到 `executor` 或 `helper` 的槽位；`lead` / `review` 主代理与 `relay-critic` 不调度。新 agent 首次创建选取最低有效价候选；后续只在当前选择仍等于调度器 `lastManaged` 记录时，才随峰谷或策略变化重选（可跨峰谷双向重选）；手工选择或配额守卫回退使当前模型偏离后不抢回。关闭调度、没有候选或没有可用候选时保持当前模型；调度配置属于模型草稿，需校验、保存并应用。
- 模型协作中心新增**成本调度**页：可启用/停用并编辑时区、峰时工作日/窗口/倍率/跳过日期、角色最低档位、候选别名/档位/有效单价/是否峰时计价，支持候选上下移动与静态预览（当前本地时间、峰时状态、各角色将选择的有效价最低候选），附中英文校验与“有效成本不是真实货币、不读取真实账单”的说明。首次启用生成默认设置（`Asia/Shanghai`、周一至周五 `09:00–12:00` 与 `14:00–18:00`、倍率 2、无候选、角色最低档位 3/1）。导入、导出、草稿校验、保存应用与脱敏错误诊断同步支持 `costScheduler`（新错误码 `INVALID_COST_SCHEDULER`）。角色备选在界面与导入归一化时也同步剔除与主模型或更早备选解析路由相同的别名，与编译校验保持一致。

### Changed

- 受管子代理的 200 步上限、10 分钟去重窗口、并发 3，以及提前压缩/裁剪参数为固定默认值，不在 UI 或导入 JSON 中提供调整项。
- 版本升级到 `1.0.0-beta.4`，保留 `1.0.0-beta.1`、`1.0.0-beta.2`、`1.0.0-beta.3` 的 CHANGELOG 历史、标签、Release 与资产；发行资产名与示例命令更新为 beta.4。`docs/RELEASE.md` 增加成本护栏默认与成本调度配置/预览的手工验收，并继续要求先单独推送 `main`、等待 `check.yml` 成功，再单独推送 `v1.0.0-beta.4` 标签，不移动旧标签、Release 或资产；首次发布脚本 `tools/publish.ps1` 仍仅用于历史 beta.1。
- `verify.mjs` 将 `lib/cost-guard.js`、`lib/cost-router.js`、`test/cost-guard.test.mjs`、`test/cost-router.test.mjs` 列入必需文件，并补充成本护栏固定默认、早压缩/裁剪参数、`costScheduler` 编译/峰时选择契约以及 CHANGELOG、发行指南中的相关说明和 beta.1–beta.3 历史保留检查；原有必需文件、零依赖、无生命周期脚本、标签/权限、隐私/路径扫描和进程内测试检查保留。`tools/package.mjs` 额外确认两个成本运行时输入存在，仍按 `package.json` 版本与动态文件清单预检，不硬编码新文件名。
- 可选本机检查 `tools/check-desktop.cjs` 现在递归验证新注入的隔离 `cordis:group` 压缩组及其 3 个原生子插件（允许对应原生包并逐个做兼容性/Config 校验），并导入 `lib/cost-guard.js`、`lib/cost-router.js` 校验固定护栏上限与峰时/有效价/同价/未注册过滤探针；`check-desktop.ps1` 调用方式不变，仍不进入 CI/npm/Release，也不执行真实模型调用。

### Security

- 成本护栏与成本调度不读取真实账单、余额、凭据或模型价格，不发起额外网络/模型请求，也不写入 Magpie、Profile 或外部存储；护栏状态、`lastManaged` 与调度槽位记忆仅保存在进程内并在释放时清理，不记录 prompt 正文。有效单价由用户自行填写，只用于本地候选排序。
- `costScheduler` 只保存策略与已有模型别名引用，不新增凭据字段；表单校验与导入继续拒绝凭据及疑似凭据，错误信息不回显敏感值。

## [1.0.0-beta.3] - 2026-12-17

### Added

- **有序的角色备选模型位**：协作模式可为已配置的主模型、主执行、助手和审阅角色分别设置最多 2 个备选别名（`primaryBackups`、`executorBackups`、`helperBackups`、`reviewerBackups`）；编译后的接力预设按声明顺序携带备选路由，运行时按当前角色选用对应备选链，`relay-worker` / `relay-critic` 子角色在可解析父会话时映射到父模式的对应角色链。
- 配额守卫支持按备选顺序接替：Magpie 5 小时/7 天保留阈值（默认均为 5%，达到或低于阈值触发）或明确的 `QUOTA` / `ACCOUNT_QUOTA` 错误可触发；阈值路径只从受保护的 Magpie Codex 当前路由进入备选链，跳过未注册或本身仍属受保护 Magpie Codex 的候选，明确错误路径可从已注册的直接 API 当前路由进入备选链，跳过未注册候选。`RATE_LIMIT`、已中止的请求以及与当前提供商不匹配的旧错误不会触发。直接 API 无法在请求前读取余额，其备选只在明确配额失败后用于后续步骤或下一轮；失败的步骤不会原地重试，也不会自动升回原模型。
- 模型协作中心增加角色备选配置与校验：模式编辑区可为每个备选位选择别名、查看只读顺序汇总，并提供触发、默认兜底与边界说明；导入、导出、草稿校验、保存应用与 `relay_status` 诊断同步支持备选字段（状态诊断只显示解析后的路由，不输出别名）。备选只能使用已有别名，每槽最多两个且不能与该槽主模型相同；同一槽内别名和解析后的路由不得重复；只能为已配置的角色槽设置；只读 `review` 模式只允许 `primaryBackups`，委派备选字段一律拒绝；`executor` 与 `helper` 主路由相同时，两者的备选列表必须完全一致。

### Changed

- 已配置备选的槽位只按自己的备选链接替，不再隐式追加或回落到默认 `deepseek-account / deepseek-flash / reasoningEffort high` 兜底；候选不可用或链耗尽时保持原模型。未配置备选的槽位（包括旧配置）继续保持 beta.2 的固定兜底行为。
- 备选接替仅在配额守卫启用且其设置存储可写时生效；守卫停用、设置存储不可用/只读或无法确认切换条件时保持原模型，不自动切换；存储不可用时也不保存设置，仅保持只读诊断。守卫仍只处理上述配额保护和明确错误，不读取或控制直接 API / Token Plan 的余额，不做账单监控，也不自动切回原模型。
- 版本升级到 `1.0.0-beta.3`，保留 `1.0.0-beta.1` 与 `1.0.0-beta.2` 的 CHANGELOG 历史、标签、Release 与资产；发行资产名与示例命令更新为 beta.3。`docs/RELEASE.md` 增加角色备选手工验收（默认空、两个备选及执行边界），并继续要求先单独推送 `main`、等待 `check.yml` 成功，再单独推送 `v1.0.0-beta.3` 标签，不移动旧标签、Release 或资产；首次发布脚本 `tools/publish.ps1` 仍仅用于历史 beta.1。
- `verify.mjs` 补充角色备选字段的编译/校验契约以及 CHANGELOG、发行指南的版本与历史保留检查；原有必需文件、零依赖、无生命周期脚本、标签/权限、隐私/路径扫描和进程内测试检查保持。`tools/package.mjs` 继续按 `package.json` 版本与文件清单作动态预检，无需硬编码新文件名。配置技能说明同步补充可选备选字段及其与 `cli.mjs bind` 的边界（`bind` 仍只改单个角色主绑定，不支持编辑备选位）。

### Security

- 备选仅保存模型路由别名，不新增凭据字段；导入仍拒绝凭据或疑似凭据。运行诊断只展示解析后的路由，不输出模型别名；备选链的切换记忆只存在于运行时，不持久化，并在会话释放时清除。守卫仍不写入 Magpie 文件、不调用 Magpie HTTP API、不消耗 reset credits，也不读取或保存 API 密钥。

## [1.0.0-beta.2] - 2026-12-17

### Added

- **Magpie Codex 配额守卫**（默认启用）：只读本机配额快照（默认 `~/.config/magpie/quotas.json`，`~` 为用户主目录；只接受本地普通文件路径，读取上限 2 MB），读取 `codex/*` 账号的 5 小时与 7 天窗口已用百分比；`held: true` 账号不计入可用余额，所有可识别的 `codex/*` 账号均显式 held 时视为无可用账号。5 小时与 7 天阈值可分别配置为 0–100 的整数，默认均为 **5%**，按最佳剩余“不高于阈值”触发；快照缺失、不可读、无效或没有可识别窗口数据时 fail-open，不按耗尽处理。
- 守卫只对本插件托管的接力预设、当前 provider 为 `magpie-responses` 或 `magpie` 且所选模型 ID 以 `codex/` 开头的会话生效（同为 Magpie 的其他模型不会因此回退）；达到阈值或遇到 `QUOTA` / `ACCOUNT_QUOTA` 错误时回退到固定的 `deepseek-account / deepseek-flash / reasoningEffort high`，该目标必须已由 DSH 注册且可用；不会自动把回退会话升回，也不会修改 Magpie 的文件、账号或配额。
- 模型协作中心新增**配额守卫**页：可启用/停用守卫、设置两个保留阈值与快照路径并查看状态；设置按当前 DSH Profile 存于独立的 `_guard` 存储域，与模型草稿、已应用配置和应用历史分离，保存即生效、刷新后保留。页面与运行诊断只接收汇总与脱敏字段，不返回账号标识、邮箱或原始配额文件内容。
- 新增 [docs/PROVIDERS.md](docs/PROVIDERS.md) 提供商指南，覆盖 Magpie 本地网关协作、直接 API 接入、受支持时的 Token Plan 直连边界、额度核对、故障排查与安全隐私；README 同步补充与 Magpie 的协作关系、直连说明及**致谢**（感谢 Magpie 及其作者与贡献者；Magpie 以 MIT 发布，与本插件相互独立且不受其官方背书）。
- 新增 `lib/quota-guard.js` 与 `test/quota-guard.test.mjs`（`node:test`，由 `verify.mjs` 进程内加载）；打包与发行校验覆盖新运行时、指南及 README 链接的文档。

### Changed

- 版本升级到 `1.0.0-beta.2`，保留 `1.0.0-beta.1` 的 CHANGELOG 历史、标签与 Release；发行资产名与示例命令更新为 beta.2。`docs/RELEASE.md` 说明旧 `tools/publish.ps1` 仅供首次发布 beta.1，后续版本改用显式的“先 main 再 tag”Git 同步步骤，不移动历史标签。
- 打包白名单加入 `docs/PROVIDERS.md`、`docs/RELEASE.md` 与 `SECURITY.md`（README 引用的本地 Markdown 文档随包提供）；`verify.mjs` 和 `tools/package.mjs` 检查这些文档存在且被包含，并校验 `lib/quota-guard.js` 可加载、默认阈值/守卫 provider/固定回退契约以及 `test/quota-guard.test.mjs` 使用 `node:test`。原有清单、零依赖、无生命周期脚本、标签/权限、隐私与进程内测试检查保留，隐私/路径扫描继续覆盖运行时、测试与新增文档。
- 可选的 Windows 本机离线检查 `tools/check-desktop.cjs` 新增配额守卫独立 `_guard` 存储域的原生双域打开、设置保存/重开、主域不变与缺失存储只读降级校验（不激活 Host、不访问真实 Profile）；`check-desktop.ps1` 调用方式不变。

### Security

- 配额守卫只读本机快照，不调用 Magpie HTTP API、不写入 Magpie 文件或配额、不消耗 reset credits、不读取或保存 API 密钥/令牌，不上传配额快照，也不读取或控制直接 API / Token Plan 余额；快照路径拒绝 UNC、设备与命名空间路径，生产读取只打开本地普通文件并限制为 2 MB。
- 守卫设置写入带修订号冲突检查；存储不可用或读写失败时退化为只读诊断，不保存设置，也不会自动切换模型。守卫失败不向 agent 管道抛出异常。
- 旧 `dsh-ai-collab` 的配额守卫保持独立，安装或启用本插件不会停用旧守卫或旧预设；更新后的旧版本为 5/5，早期版本可能 15%。避免同时启用，迁移方式见指南。

## [1.0.0-beta.1] - 2026-12-17

### Added

- 首个公开 beta：模型协作中心，用于管理模型协作路由并核对当前会话。
- 以 MIT 许可证在公开 GitHub 仓库发布。
- 可直接从 GitHub 仓库根目录安装为 DSH bundle；无需安装脚本或运行时依赖。
- Host 入口 `dsh-model-relay:center`、Client 模块 `dsh-model-relay` 和连接端点 `dsh-model-relay-v1`。
- 随包提供 README、默认示例配置、`skills/model-relay-config` 配置技能与根目录 CLI。
- Windows/Linux、Node.js 22 的 CI，以及基于 `v*` 标签的 GitHub Release 打包与 SHA256 校验资产。

### Security

- 包标记为 `private`，不发布到 npm；发布流程只创建 GitHub Release 资产。
