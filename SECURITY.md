# 安全说明

`dsh-model-relay`（模型协作中心）是一个在 DeepSeek Harness（DSH）里运行的本地插件，并附带离线 CLI、可选配置技能和发布脚本。本文说明如何报告漏洞、哪些边界由本插件负责，以及部署者需要自行承担的安全责任。

## 支持范围

| 版本 | 状态 |
| --- | --- |
| `v1.0.0-beta.12` | 本安全说明对应的本地候选版本；已在本机 Desktop profile 本地安装验证（2026-12-21），真实模型 E2E 尚未验证/未通过。GitHub 发布状态以 [GitHub Releases](https://github.com/3jsos/dsh-model-relay/releases) 为准；未发布到 npm，安全修复以维护者后续发布的 beta/正式标签为准。 |
| `v1.0.0-beta.11` | 本安全说明对应的本地候选版本；已在本机 Desktop profile 本地安装验证（2026-12-18），真实模型 E2E 尚未验证/未通过。GitHub 发布状态以 [GitHub Releases](https://github.com/3jsos/dsh-model-relay/releases) 为准；未发布到 npm，安全修复以维护者后续发布的 beta/正式标签为准。 |
| `v1.0.0-beta.10` | 本安全说明对应的本地候选版本；已在本机 Desktop profile 本地安装验证（2026-12-17），真实模型 E2E 尚未验证/未通过。GitHub 发布由标签 `v1.0.0-beta.10` 的 Release 工作流生成，发布状态以 [GitHub Releases](https://github.com/3jsos/dsh-model-relay/releases) 为准；未发布到 npm，安全修复以维护者后续发布的 beta/正式标签为准。 |

beta 阶段不承诺固定响应时限、长期维护或向后兼容。旧提交、本地修改版和第三方再打包版本不在支持范围内。公开复盘、已验证范围与仍待改进见 [docs/RETROSPECTIVE.md](docs/RETROSPECTIVE.md)（beta.8 时点条目保留为历史，文首有 beta.9 与 beta.10 补充说明）。

**验收状态（2026-12-17）：** beta.10 是本地候选，已在本机 Desktop profile 从本地 beta.10 tgz 安装并应用（`application: applied`）：`list_bundles` 显示 `dsh-model-relay` 1.0.0-beta.10 且 enabled/installed 均为 true，旧 `@local/dsh-ai-collab` 停用，`selectedDefault` 仍为 `relay-quality`，`dsh_relay_config read` 显示 `runtime.active`/`appliedActive` 为 true、`legacy.detected` 为 false。已完成一次真实 UI 的只读核对：新开会话的预设下拉只显示内置模式与新版接力预设；在空输入框仅键入 `@` 后，引用菜单分组为“文件与文件夹”“对话”“插件”，未出现“子智能体”会话分组，未出现 `origin=subagent` 的会话候选（菜单 50 条对话候选均对应非 subagent 根会话；磁盘上 241 个 `origin=subagent` 会话中有标题者无一出现），普通根会话与文件引用仍可见；“插件”分组仍列出已安装插件入口。验证后已清空输入并退出草稿，未发送消息、未发起模型请求。真实模型 E2E 尚未验证/未通过，其他手工核对项仍未验收；未发布到 npm。GitHub 发布由标签 `v1.0.0-beta.10` 的 Release 工作流生成，发布状态与资产以 [GitHub Releases](https://github.com/3jsos/dsh-model-relay/releases) 为准，发布流程见 [docs/RELEASE.md](docs/RELEASE.md)。

**验收状态（2026-12-18）：** beta.11 是本地候选，已在本机 Desktop profile 从本地 beta.11 tgz 安装并应用（`application: applied`）：`dsh-model-relay` 1.0.0-beta.11 的 enabled/installed 为 true，`selectedDefault` 仍为 `relay-quality`，旧 `@local/dsh-ai-collab` 停用。**真实 UI 核对尚未完成**：安装返回 `application: applied`，但当前桌面窗口仍加载上一版客户端模块（页面 boot 图中 `dsh-model-relay` 的 revision 未随安装、启停或页面刷新变化），实际 `@` 菜单没有出现“子对话”分组；需要完整重启 DSH（或使客户端模块图重建）后，在接力主对话输入 `@` 再核对“子对话”分组、点击展开、选择与“返回主对话”。离线测试见 CHANGELOG；真实模型 E2E 尚未验证/未通过，其他手工项仍未验收；未发布到 npm。GitHub 发布状态与资产以 [GitHub Releases](https://github.com/3jsos/dsh-model-relay/releases) 为准。

**验收状态（2026-12-21）：** beta.12 是本地候选，已在当前 Desktop profile 从本地 beta.12 tgz 安装并应用（`application: applied`）：`dsh-model-relay` 1.0.0-beta.12 的 enabled/installed 为 true，`selectedDefault` 仍为 `relay-quality`；默认 `quality` 模式已写入推荐的协作策略（任务分类、DSF Low/High 与 Astra 的分工、自动验收优先、按需 `relay_review` 异常升级、通过即停止），并把强制的“每次实质变更后必须复核”改为按需复核。该策略只是提示词/流程约束，**不放宽工具权限、沙箱、审批或配额**，也不修改 `relay_review` 目标或内置角色映射。离线测试通过；安装后的新会话真实运行与真实模型 E2E 尚未验证；未发布到 npm；GitHub 发布由标签 `v1.0.0-beta.12` 的 Release 工作流生成，发布状态与资产以 [GitHub Releases](https://github.com/3jsos/dsh-model-relay/releases) 为准。

## 私密报告漏洞

请优先使用 GitHub 的私密漏洞报告，不要把利用细节、凭据或个人数据发到公开 issue：

```text
https://github.com/3jsos/dsh-model-relay/security/advisories/new
```

若该入口尚未启用，请先通过[维护者的 GitHub 主页](https://github.com/3jsos)联系维护者开启 GitHub 私密漏洞报告；本文件不虚构邮箱或已启用的报告渠道。请附：受影响版本与 DSH 版本、操作系统、最小复现、影响和已尝试的缓解；日志与配置须先移除 API 密钥、令牌、Cookie、账号信息和私有路径。请只在你自己的测试配置与本地环境验证，不访问他人的数据或公开线上服务。

## 安全边界与设计

- **DSH 之内，而不是独立安全服务。** 界面通过 DSH 已认证的 owner 连接访问本插件端点；插件只通过 DSH 提供的连接、模型、工具、命令、授权和存储等服务工作。DSH 本身的漏洞应向 DSH 上游报告。模型提供商的可用性、内容与数据处理不在本插件控制范围内。
- **密钥与账号授权归 DSH。** 提供商、协议、模型 ID、密钥、账号登录与凭据由 DSH 原生设置/凭据服务管理；本插件的 JSON、草稿、历史、导出和模型指令都不接受凭据字段或高置信度密钥文本。OAuth 登录仅在当前 DSH 提供商实际声明的流程下开放，由 DSH 授权服务处理；浏览器侧只收到登录状态、授权地址或必要的提示，不返回令牌或凭据记录。**不要**把密钥写进 `instruction`、提示或配置；格式检查只是启发式防护，不是完整脱敏。
- **配额守卫只读本地配额快照。** 包含该功能的版本会在用户启用守卫时只读用户配置的本地 Magpie 配额快照（默认 `~/.config/magpie/quotas.json`），提取 `codex/*` 的 5 小时 / 7 天窗口用量与可选 `held` 状态。它不调用 Magpie HTTP API、不修改 Magpie 的账号或配额、不消耗 reset credits，也不读取 API key/令牌；配额文件路径是用户配置的本地只读输入。该文件通常含账号标识与用量，应按敏感本地数据保护。阈值判断在快照为空、无可识别数据或缺失/无效/不可读时不切换；阈值切换只对受管接力会话中当前 provider 为 `magpie-responses` 或 `magpie` 且模型 ID 以 `codex/` 开头的选择生效。配额守卫与固定成本护栏、可选成本调度及 Token 预算相互独立；守卫不读取、也不控制直接 API 或 Token Plan 的余额，也不查询真实价目或账单。
- **Token 用量账本与每受管 root 预算（默认关闭拦截）。** 账本只读取受管接力树（顶层受管 root 及其 `relay-worker` / `relay-critic` 后代）在 DSH `session/event` 中由提供商报告并经宿主持久化的 `TokenUsage`（`assistant/message` 的 `data.usage` 或最后一个 `usage` 流式块、`assistant/attempt` 的最后一个 `usage` 流式块），不读取提示/回复正文、凭据或账户余额。它只保存哈希化的 root/会话标签、`lastSeq`、按 main/worker/critic 汇总的数值桶（input/output/cacheRead/cacheWrite/unattributed/total/requests）、缺失计数、时间与设置 `maxTokens`，不保存原始会话 id、模型、提供商或提示；RPC 诊断只返回当前会话所属 root 的汇总，不含其他 root 或标识。`maxTokens` 默认 `0`（仅观测）；其值大于 0 时同一全局上限独立适用于每个受管 root，在该 root 的已报告 token 合计达到上限后，主代理、worker、critic 的下一次 `agent/pre-step` 抛出 `MODEL_RELAY_TOKEN_BUDGET` 且不发送该次请求。它**不是实时硬上限或金额上限**：只在下一次请求前检查，已在途、并发通过检查、等待用量到达及重试的请求仍可能超出；`totalTokens` 以提供商报告总量为准、差额计入 `unattributedTokens`，缺失或无效报告只标记 `missing`/`incomplete`（合计是下界）而不伪造。非受管会话不计入也不被拦截；不记录或推算 USD/费用（`cost: null`），不使用成本调度的相对权重折算金额。用量与设置保存在独立的 Profile `_usage` 存储域，事件写入按队列串行持久化，保存预算使用带修订号冲突检查的 `budgetSave`，不改变接力配置；存储缺失/打开或写入失败时降级为只读内存观测，不持久化且不能保存新预算（未检测到存储或读取失败时预算保持关闭）。留存上限 **100 个 root、每 root 32 个会话条目**，按最久未触碰淘汰：root 淘汰会丢失其合计与已消耗预算，旧会话恢复后从空账本开始（因此超过 100 个其它受管 root 后可能绕过原预算），会话淘汰会置 `trimmed: true` 且重放去重不再保证。重新应用配置不清零，停用/卸载不删除已有 `_usage` 数据。
- **模型别名的候选链与切换边界。** 每个 `models.<alias>` 可保留旧单路由简写，或使用 `candidates` 数组（1–3 项；第一项主候选，其余按顺序备选，两种形态不能混用、同别名路由不得重复，`tier` 默认 3、`peakAware` 默认 `false`、`price` 可省略）。模式只绑定一个别名；beta.3 / beta.4 的 `primaryBackups`、`executorBackups`、`helperBackups`、`reviewerBackups` 及全局 `costScheduler.candidates` 已被移除并被校验/导入拒绝，不自动迁移。**仅在守卫已启用且设置存储可写时**才会自动切换；关闭、只读或不可用时均不切换。多候选别名在受保护 Magpie Codex 达到阈值时，按绑定别名的候选顺序选第一个已注册且不是受保护 Magpie Codex 的候选；其他 provider 或 Magpie 非 `codex/*` 模型可接替，全部候选未注册/不可用/耗尽时不追加默认 DeepSeek。明确（非中止）的 `QUOTA` 或 `ACCOUNT_QUOTA` 错误则可在任意受管接力会话中触发绑定别名的候选轮转，即使直连或快照缺失/无效；`RATE_LIMIT` 不触发。只有**单候选别名**（旧单路由简写或 `candidates` 长度 1）才保留旧行为：仅受保护 Magpie Codex 回退到须已注册的固定 `deepseek-account / deepseek-flash / reasoningEffort high`。
- **切换会改变数据接收方与时机。** 绑定别名的多候选链或单候选旧固定兜底触发后，后续请求及其正常上下文（提示、工具结果、必要文件内容等）会发往实际接替的模型提供商（可能是别名内备选提供商，单候选时才是固定 DeepSeek），不再发往原上游。失败的那一步不会用旧模型重试，也不会原地用备选重发；切换只影响后续步骤、下一轮或新调用，若本次 turn 因错误结束，继续或重试后使用备选。**默认不会自动升回原模型**；只有显式开启 `autoRestore: true` 才可能受限回升：仅针对本守卫自己从受保护 Magpie Codex 写入的 fallback，当前选择与 `model/selection` 事件锚点未检测到手动/外部/成本调度改写（改走再改回也作废），预设、原 provider、角色候选链、守卫阈值/路径/启用/`autoRestore` 与成本策略未变，同一个非 held `codex/*` 账号的两个窗口都严格高于保留阈值，且该账号带时区的可信更新时间（`quota.readAt` 优先，字段存在时只认它，否则用 `entry.at`）不早于降级（允许 5 秒偏差）、不超前当前观察 5 秒以上、距观察不超过 120 秒，并在同一账号上出现两次不同的更新时间观察、首次与最后一次新鲜观察跨至少 60 秒；轮询/状态只累计恢复健康、不主动回升（超过阈值时轮询/状态仍可能触发降级），真正切回只在 `agent/pre-step` 同步复核后进行。当前实现中，手动或外部选择优先，检测到额外选择事件即取消待恢复；`pendingRestores`、`lastRestore` 与待恢复记录只在内存，重载/重启丢失，实际改变守卫设置会清空。每个 agent 的所属别名候选链和已试候选仅在内存中保存、不持久化；已试候选再失败继续下一项，新 worker 或新会话从主候选重新判断。派生子代理按父会话和父模式匹配当前模型到父角色绑定的别名候选链；父关系找不到或匹配不唯一时不按候选链切换，若当前符合旧规则则仅保留固定 Magpie 兜底。若不希望上下文跨提供商发送，请先关闭守卫。
- **固定成本护栏自动生效，状态只在内存。** 插件启动后即对受管接力会话生效，没有单独 UI 配置项，也不依赖配额守卫或成本调度开启：受管的 `relay-worker` / `relay-critic` 子代理每个最多 200 次模型请求，第 201 次在 pre-step 抛错且不发送该次请求，顶层主代理不限制；仅对受管父会话的 `relay_execute`、`relay_quick`、`relay_review` 做委派去重与并发上限（同父同归一化 prompt 在 600000 ms 内重复，或同父 running 加 pending 达到 3 时拒绝）。去重只去掉首尾空白、折叠连续空白并保留大小写，不能识别语义重复；计数、内存中的 SHA-256 摘要、pending（含最多 40 字符清理后的任务描述与过期时间）及并发状态不写入磁盘或额外存储域；拒绝提示不含 prompt 全文，会话释放、插件重载或重启后清除。200 步是请求次数，不是 token 或 USD 预算，也不是实际费用上限；Token 预算/账本归上面的独立 `_usage` 域，与此护栏计数互不替代。所有 relay 预设自动挂载上下文压缩与工具结果裁剪，不指定摘要模型（使用当前模型或部署默认），由 DSH 压缩插件处理。
- **运行观察只读展示且仅在内存，不是账单或审计日志。** **运行诊断**展示当前进程的 `telemetry.router` 与 `telemetry.guard`：路由计数 `evaluated`/`changed`/`kept`/`unresolvedWorkers`，最近 20 条 `selected`/`kept`/`unresolved` 记录（时间、`preset`、`role`、`alias`、`from → to`，界面显示最近 8 条）；护栏 `limits`（步数、并发、去重与 pending 期限）及 `counts`（`trackedChildren`、`pendingDelegations`、`budgetDenied`、`concurrencyDenied`、`duplicateDenied`）。这些 `telemetry` 数据只在当前 DSH 运行实例内存中，不持久化、不上传、不是账单，也不含 Token 用量；Token 用量只来自上面独立、持久化的 `usageLedger`（读取 DSH 报告的 token 数，仍不读金额/账单）。插件重载、重新应用或重启后 `telemetry` 清零。记录不含完整提示或会话内容；未决 worker 仅由成本调度标记为未接管，不会自动改绑。
- **旧新插件共存检测只提示，不阻塞也不代管旧插件。** `runtime.legacy = {detected, presets}` 只读报告检测到的旧 `dsh-ai-collab` 与仍在运行的旧 `collab-*` 预设，用于概览/运行诊断提示。它不断言旧插件已停用，不阻止新版校验、保存或应用，也不会停用、卸载、修改或删除旧插件、旧预设、旧守卫或其配置。新版与旧插件可能并存两套入口和配额守卫；用户确认新版接力预设可用后，应自行到 DSH 插件页手动停用旧 `dsh-ai-collab`。
- **@ 引用候选过滤只减少列表展示，不是权限隔离（beta.10）。** `lib/reference-filter.js` 是 DSH `0.3.0-rc.3` 的进程内适配：通过 `ctx.inject(['sessionReferenceResolver'], ...)` 包装解析器实例的 `listCandidates`，仅对 `runtime.managedPresetFor(agent)` 返回的托管接力主预设（排除 `relay-worker`、`relay-critic`）过滤 `header.origin === 'subagent'` 的候选（直接、嵌套及其他会话的子代理）。普通非接力会话、内部 `relay-worker` / `relay-critic` 与未托管预设仍委托原方法；来源查询失败 fail-open，真实候选错误与取消仍传播；释放或服务替换时恢复原方法。它只改变进程内候选列表，不删除或修改任何会话，不阻止手动输入 mention、拖拽引用、已有引用或 `prepare` 内容，**不是权限隔离**或访问控制。实现依赖 DSH `0.3.0-rc.3` 的 `sessionReferenceResolver`、`sessionQuery` 与 gateway 结构，DSH 升级后需重新验证。
- **子对话可点击隐藏菜单仍是同一候选展示，不是权限隔离（beta.11）。** 新增客户端 `@` 源 `relay-subagents` 只为托管接力主对话展示“子对话”隐藏菜单，并通过认证的 `/api/dsh-model-relay-v1` 只读 RPC `referenceSubagents` 调用 `listSubagentReferenceCandidates`。该函数读取解析器未包装的 `listCandidates`，再用 `sessionQuery.listSessions` 的 `header.origin === 'subagent'` 过滤并生成规范 mention；不写会话、不读写凭据、不改路由或权限、不接受任意路径。普通会话与内部 `relay-worker` / `relay-critic` 返回空候选，DSH 原生 `@` 菜单不变。隐藏/展开只是一种候选展示与一次只读查询：手动输入 mention、拖拽引用、已有引用与 `prepare` 内容仍可使用，**不是权限隔离或访问控制**；依赖 DSH `0.3.0-rc.4` 的 `inputTriggers` / `InputTriggerController.toggleSource` 与 `ui-input-trigger` / `ui-reference` 结构，升级后需重新验证。
- **成本调度只按本机配置作启发式选择，并可能改变数据接收方。** `costScheduler` 仅保留全局 `enabled`/`timezone`/`peak`/`roleTiers`，旧全局 `candidates` 已移除并被拒绝；候选成本位于 `models.<alias>.candidates`，随现有模型 `draft`/`applied`/`history` 与导入/导出存储，不新增存储域。它不访问网络价目、账单或 Token 用量，`price` 只是用户自定义的**相对权重**（“有效成本单位 / 每百万 token”），不是货币金额、官方价目、实际费用或费用预测。峰时日历只按 IANA 时区、显式 `weekdays`/`windows` 与 `skipDates` 判断，不自动维护节假日。只在该角色所绑定别名的候选内选择：仅使用 `provider` 已注册、`tier >= roleTiers` 且 `price` 有限非负的候选，缺 `price` 的候选不参与但可作显式备选/回退，绝不跨别名混选；仅调度 execute 模式主代理及 executor/helper 目标，`lead`/`review` 主代理与 reviewer/critic 不调度。手工选择、外部 `model/selection` 变更（包括改走后再改回原路由）与配额守卫写入的选择优先：检测到额外事件后调度器放弃接管，仅在当前模型仍等于上次调度选择且该 agent 的会话 `model/selection` 事件锚点未被额外事件改变时，才会随峰谷或已应用策略重选；恢复/清理/压缩后加载的会话保留持久选择，不会仅因加载被重新调度；已存在会话在首次应用时不动。运行期 `lastManaged` 与目标槽位记忆仅在内存，随会话释放或插件重载清除。若选中其他 provider 的候选，该 agent 后续请求和上下文会发往该提供商；无合格已定价候选、候选未注册等不切换。
- **导入是数据，不是代码。** 中心只接受不超过 512 KB 的 `version: 1` 普通 JSON 配置作为草稿；未知字段、凭据类字段和疑似密钥会被拒绝。导入、校验和保存草稿不会自动应用或执行配置中的文本。只有明确确认的**保存并应用**才会发布本插件编译出的预设。仍请审阅来源不明的配置再应用，尤其是 `instruction` 的内容。
- **只读角色的约束。** `lead` 与 `review` 由预设工具集和工具守卫限制为只读；`review` 不能派工，`lead` 只能使用已配置的接力工具和协作控制，`execute` 的执行受当前 DSH 沙箱、审批和配额约束。角色提示、模型输出和审阅意见都不是授权来源，不能放宽权限。实际工具、子代理与模型能力以当前 DSH 实际注册和策略为准；模式或独立审阅不构成额外的安全认证。
- **首次请求保护原则。** 新接力会话在首次请求前会尝试绑定配置的主模型；主提供商未注册或绑定失败时，插件会阻止该轮首次请求，而不是改用无关默认模型。若已应用并启用成本调度，受调度的新 execute/executor/helper 在创建时可能在其绑定别名的候选内改选更低有效成本者（可能不是主候选）；已有会话、手工选择及配额守卫回退不会被调度器抢回。因此“当前配置”不保证每个旧会话、手动选择或受调度新会话使用同一模型；以运行诊断与实际证据为准。
- **Profile 隔离与并发写入。** 草稿、已应用配置和最多 20 个历史快照通过 DSH `ctx.storageDomain` 存在当前 Profile 的存储后端，域名使用 Profile 身份的哈希前缀。插件不把状态写进 Profile 的 `package.json` 或 `cordis.patch.yml`。写入按队列串行，并用修订号在同一 DSH 运行实例内拒绝基于过期快照的页面写入；没有跨进程锁，不要在另一个 DSH 进程或手工编辑时并发修改同一 Profile 的持久化存储。发布失败会尽量恢复原运行配置，绝不声称仅写磁盘就等于已生效。配额守卫的启用、5 小时 / 7 天阈值（各为 0–100 的整数，默认 5%）、配额文件路径与 `autoRestore`（默认 `false`）按当前 DSH Profile 存于独立 `_guard` 域，与模型草稿、已应用配置、历史及 `_usage` 域相互独立；保存后立即生效，不需要保存或应用模型草稿（旧四字段客户端缺省 `autoRestore` 为 `false`，若已开启则保留）。Token 用量与预算存于独立 `_usage` 域：事件写入串行整份持久化，`budgetSave` 以修订号冲突检查只改预算设置，重新应用配置不清零；无跨进程锁，且 `_usage` 的留存有界（100 root/32 会话）。可选的 `costScheduler` 与 `models.<alias>.candidates` 属于模型草稿/已应用配置/历史的一部分，不另建存储域；固定成本护栏、运行期调度状态与自动回升待恢复状态不写入 Profile 存储。
- **注册冲突不覆盖。** 插件只释放和替换自己管理的 `relay-*` 预设、`/relay_status` 和路由；发现外部 `relay-*`、外部命令或其他同名提供方时不会抢占或强改其他插件。请按运行诊断处理冲突。
- **离线 CLI 与备份。** `cli.mjs` 无第三方依赖，只处理你指定的本地 JSON，不联网、不安装、不修改 DSH Profile、不读写密钥。`.relay-backups/` 是本地原始 JSON 的副本，可能包含你的补充要求；请与配置同等保护，不要提交或上传。`undo` 仅在当前文件字节匹配某次 `bind` 的结果时恢复，不覆盖手工修改。
- **安装与发行供应链。** 包标记为 `private` 且不声明安装脚本或运行时第三方依赖，但这些事实不等于代码已经过审计。优先使用固定到完整 40 位提交的 Git 来源，或核对 SHA-256 后的 Release `.tgz`。SHA-256 只能验证下载内容与对应校验和一致，**不是**独立签名或来源证明；当前未声明代码签名、可复现构建或独立安全审计。
- **发布凭据与 TLS。** `tools/publish.ps1` 使用当前用户的 `gh`/Git 登录态，不需要把令牌写进仓库；Release 工作流仅在其发布步骤使用最小化的内置令牌权限，不发布 npm。维护和发布流程必须保持证书校验开启，不得通过关闭 TLS 校验、禁用 Git SSL 校验或跳过主机验证来解决网络失败。

## 运行与数据留存须知

- 安装、启用、更新或运行插件会在本机执行其代码并影响当前 DSH Profile；只从可信来源安装，并先查看变更。
- 模型任务会把 DSH 请求所需的提示、上下文、工具结果和文件内容发送给你配置的提供商，可能涉及多个模型并产生费用；隐私与保留规则以相应提供商为准。启用配额守卫并触发绑定别名的多候选切换或单候选固定兜底后，后续上下文会发往实际接替的提供商（别名内备选提供商，或单候选时的固定 DeepSeek），见“安全边界与设计”。成本调度也可能为新建或仍受调度的 agent 在其绑定别名内选择其他提供商的候选，后续上下文会发往该提供商；手工选择与配额守卫回退优先。应用的 `costScheduler` 与候选模型配置随模型草稿/历史存放在 Profile 现有存储中；Token 用量账本与 `maxTokens` 预算存于独立 `_usage` 域并在重载/重启后保留（上限 100 root、每 root 32 会话条目；淘汰/会话 `trimmed` 的后果见“安全边界与设计”）。别名候选轮转、成本调度 `lastManaged`、槽位记忆、步数/去重/并发计数、自动回升待恢复状态 `pendingRestores`/`lastRestore`、运行观察 `telemetry` 的路由计数/最近记录与护栏计数等运行状态仅在内存，不写入 Profile 存储，重载或重启后清除。
- “测试连接”及“按候选测试”会为每个被测试的候选项各发送一次真实模型请求（最多 32 个输出令牌），会计入提供商配额，可能产生最低消费或推理令牌费用；它不发送会话内容，但会使用当前提供商凭据。
- 本插件没有自建的遥测或上传服务。启用配额守卫时，插件还会只读本机配置的 Magpie 配额快照（默认 `~/.config/magpie/quotas.json`，可在“配额守卫”页修改）；它不调用 Magpie HTTP API，也不上传该快照。该文件通常含账号标识与用量，请按敏感本地数据保护，不要把原始内容贴进公开 issue。停用或卸载会释放本插件注册的路由、预设、工具守卫和命令，但**不会**删除当前 Profile 的 `storageDomain` 中已有的草稿、已应用配置、历史、配额守卫设置（`_guard`）与 Token 用量/预算（`_usage`）；同一 Profile 重新安装/重新启用时，插件会尝试恢复最后一次明确应用过的版本与账本。若这些记录含有敏感的项目说明或用量的元数据，请按 DSH 的 Profile 管理方式处理相应的本地存储。
- `dsh_relay_config` 模型工具在注册后只支持 `read` 与静态 `check`，不能保存、应用、撤销、测试模型、登录或修改权限；是否可用取决于实际工具注册和当前权限。

## 不在范围内

- DSH 核心、内置工具、沙箱或模型适配器自身的漏洞（请向对应上游报告）。
- 模型提供商、账号平台、GitHub、npm、pnpm、Git 或 `gh` 的行为、计费与数据政策。
- 用户自行安装的 Magpie 及其网关、账号授权、配额状态、reset credits 与更新（请向 Magpie 上游报告）；本插件与 Magpie 是独立项目，不隶属也不受其官方背书。
- 用户主动把密钥写入 JSON、提示、日志或提交到 Git，或向不可信配置授予权限造成的风险。
- 已被公开且没有合理利用场景的社会工程、拒绝服务猜测或仅影响过时非支持版本的问题。

如果你不确定某个问题是否属于本插件，请先私下报告并只提供最小信息；不要在公开 issue 中粘贴密钥、令牌、Cookie、个人路径或完整会话内容。
