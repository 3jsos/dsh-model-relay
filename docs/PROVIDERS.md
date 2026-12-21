# 提供商接入、Magpie 协作与额度核对

本文是 [模型协作中心（dsh-model-relay）](../README.md) 的提供商指南，对应本地候选版本 `v1.0.0-beta.12`（发布状态以 [GitHub Releases](https://github.com/3jsos/dsh-model-relay/releases) 为准）。beta.12 将 2026-12-21 Astra × DSF 谷价实测推荐设为默认 `quality` 质量协作策略（任务分类与风险识别、Astra 规划/清单复用、DSF Low/High 分工、自动验收优先、按需 `relay_review` 证据驱动升级与提前终止；详见 10.2 节）。beta.11 在 beta.10 的 @ 引用候选过滤之上，把接力主对话的子对话放进可点击展开的“子对话”隐藏菜单（详见第 10 节；普通会话与内部 worker/critic 的 @ 菜单不变）。**验收状态（2026-12-17）：** beta.10 是本地候选，已在本机 Desktop profile 从本地 beta.10 tgz 安装并应用（`application: applied`）：`list_bundles` 显示 `dsh-model-relay` 1.0.0-beta.10 且 enabled/installed 均为 true，旧 `@local/dsh-ai-collab` 停用，`selectedDefault` 仍为 `relay-quality`，`dsh_relay_config read` 显示 `runtime.active`/`appliedActive` 为 true、`legacy.detected` 为 false。已完成一次真实 UI 的只读核对：新开会话的预设下拉只显示内置模式与新版接力预设；在空输入框仅键入 `@` 后，引用菜单分组为“文件与文件夹”“对话”“插件”，未出现“子智能体”会话分组，未出现 `origin=subagent` 的会话候选（菜单 50 条对话候选均对应非 subagent 根会话；磁盘上 241 个 `origin=subagent` 会话中有标题者无一出现），普通根会话与文件引用仍可见；“插件”分组仍列出已安装插件入口。验证后已清空输入并退出草稿，未发送消息、未发起模型请求。真实模型 E2E 尚未验证/未通过，其他手工核对项仍未验收；未发布到 npm。GitHub 发布由标签 `v1.0.0-beta.10` 的 Release 工作流生成，发布状态与资产以 [GitHub Releases](https://github.com/3jsos/dsh-model-relay/releases) 为准，发布流程见 [docs/RELEASE.md](RELEASE.md)。文中的“直连”指请求由 DSH 的模型适配器直接发往提供商、不经过 Magpie；无论哪种方式，模型请求都不是由 Model Relay 发出的。已知问题与验证缺口见 [docs/RETROSPECTIVE.md](RETROSPECTIVE.md)。

## 1. 调用链与职责

```text
接力模式 / 模型别名 → DSH provider ID + 模型 ID + reasoningEffort
  → DSH 按 provider 原生设置解析适配器、端点、模型目录与凭据
  → provider 指向 Magpie 本地网关：Magpie 负责上游模型与账号路由
  → provider 指向厂商端点：DSH 直接发往该端点
```

- **DSH**：注册 provider、按协议发送请求、解析模型目录与能力并保管凭据。`dsh-llm` 负责模型调用与能力解析，不提供跨厂商余额/配额通用接口；`dsh-llm-pi-ai` 可通过原生模型设置或自定义 provider routes 声明 `api`、`baseURL`、`apiKeyEnv`、`models`，支持内置 pi-ai 目录提供商及 OpenAI-compatible / 自定义网关。
- **Model Relay**：管理别名、协作模式和本插件管理的接力预设，校验引用并绑定模型；提供固定的子代理成本护栏、可选的 `costScheduler` 启发式调度，以及可选的 Token 用量账本与每受管 root 预算（读取 DSH 报告的 `TokenUsage`，不查询真实价目或金额）；不提供模型、不代理请求、不保存密钥或 URL、不安装或配置 Magpie。
- **Magpie（如使用）**：可单独安装运行，提供本地网关、上游模型与账号路由、账号池及自己的 CLI/配额数据；不由本插件分发，也不受其官方背书。

## 2. 用 Magpie 作为本地网关

1. 自行安装并运行 Magpie，在 Magpie 中配置上游账号与模型；网关、协议与路由以 [Magpie reference](https://github.com/yetone/magpie/blob/main/docs/reference.md) 和实际界面为准。
2. 打开 DSH **设置 → 模型**，或模型协作中心 **模型与账号 → 提供商与账号** 的内嵌原生设置，添加或编辑 provider：填写 Magpie 网关地址、DSH 支持的协议、模型目录和所需网关凭据。典型地址为 `http://127.0.0.1:3425/v1`；是否带 `/v1`、路径如何拼接、需要哪些密钥，以 DSH 与 Magpie 的实际说明为准。凭据只放 DSH 原生设置/凭据或环境变量，不写进 `relay.json`、`instruction` 或提示。
3. 在模型协作中心确认 provider 已注册，把别名绑定到精确模型 ID；校验草稿、按需测试连接、**保存并应用**，然后新建会话并选择接力预设。测试连接会发送一次真实 `Reply OK.`（最多 32 个输出 token，可能计费）。

**配置示例（仅示意，按实际支持选择）**：

| DSH provider ID | DSH 协议（`api`） | 模型 ID 示例 |
| --- | --- | --- |
| `magpie-responses` | `openai-responses` | `codex/<模型名>` |
| `magpie` | `openai-completions` | `codex/<模型名>` |

Magpie reference 的 DSH 章节也说明 Magpie 可向 DSH 的 pi-ai 适配器提供 `magpie`、`magpie-responses` 等路由。具体协议、路由与模型 ID 是否可用，以 DSH 与 Magpie 当前版本为准。**配额守卫的 5%/5% 阈值切换只识别 `magpie-responses` / `magpie` 这两个 provider ID，且当前模型 ID 必须以 `codex/` 开头**；其他 ID（例如 `magpie-anthropic`，若当前版本支持）可以用于 DSH 调用，不触发阈值切换，但明确的 `QUOTA` / `ACCOUNT_QUOTA` 错误仍可能按绑定别名的候选轮转（见 3.3）。

请求由 DSH 发往 Magpie 网关，再由 Magpie 决定上游模型或账号池账号；Model Relay 不参与上游选择。

## 3. Magpie Codex 配额守卫（默认 5%/5%）

### 3.1 配置

在模型协作中心窗口打开 **配额守卫** 页；若当前安装版本没有该页，以实际界面为准。

| 设置 | 默认 | 说明 |
| --- | --- | --- |
| 启用 | 是 | 关闭后完全不切换（包括配额错误回退） |
| 5 小时 / 7 天保留阈值 | 各 5% | 各为 0–100 的整数；窗口剩余不高于对应阈值即触发 |
| 配额文件路径 | `~/.config/magpie/quotas.json` | 只读本地 Magpie 配额快照；`~` 为用户主目录（Windows 下即用户目录）；可改为实际路径（仅接受本地文件路径） |
| 自动回升 `autoRestore` | `false`（关闭） | 仅显式 `true` 才可能按 3.5 的受限条件自动切回本守卫自己降级的原路由；缺省/旧四字段客户端为 `false`，旧客户端保存四字段不会关掉已显式开启的状态 |

保存后立即生效，无需保存模型草稿或重启 DSH。设置按当前 DSH Profile 存于独立 `_guard` 存储域，与模型草稿、已应用配置、应用历史及 Token 账本的 `_usage` 域相互独立。

配额守卫只管理 Magpie Codex 的配额保护；固定成本护栏自动生效且没有单独设置页，可选成本调度属于模型草稿（见第 4 节），二者均不在配额守卫页配置。

### 3.2 读取、触发与切换

- **读取快照**：只读本地配额快照，只查看 `codex/*` 条目的 `quota.windows`（5 小时 / 7 天窗口的已用、剩余、重置时间等）与可选 `held`。它是本地快照，不是对 Magpie 的实时查询；需要刷新时用 Magpie 自己的界面/CLI（如 `magpie quota refresh codex`）。
- **`held`**：`held: true` 的账号被排除，不计入可用账号或最大剩余；这只是不计入可用余额，不是被本插件或 Magpie 禁用。若快照识别到 `codex/*` 账号且它们全部明确为 `held: true`，可触发切换。Magpie 上游 main 分支的 [`internal/provider/subscription_usage.go`](https://github.com/yetone/magpie/blob/main/internal/provider/subscription_usage.go) 中，`codexHeld` 会依据 ChatGPT 用量后端的 `rate_limit.allowed=false` 且无 credits 等条件标记 held，刷新或重置后可能自动消失；上游实现可能变化。
- **阈值触发**：5 小时和 7 天窗口各自在所有可用 `codex/*` 账号中取最大剩余（best remaining），任一窗口 `≤` 自己的阈值即触发。默认 5%/5% 时，按 5 小时 / 7 天顺序，剩余 `15% / 81%` 不切，`5% / 81%` 切（5≤5）。
- **不按阈值回退**：快照为空、没有 `codex/*` 账号或没有可识别的窗口数据，或快照缺失、无效、不可读时，不按阈值回退。**配额错误切换独立于快照**：本插件管理的接力会话遇到明确的 `QUOTA` 或 `ACCOUNT_QUOTA` 错误时，即使直连、快照缺失/无效或当前模型不在受保护 Magpie Codex 上，也可按绑定别名的候选链切换（见 3.3）；`RATE_LIMIT` 不触发。**守卫关闭、设置存储只读或不可用时完全不切换**（包括错误轮转）。
- **阈值对象与默认兜底**：只对本插件管理的接力预设生效；阈值切换要求当前 provider 为 `magpie-responses` 或 `magpie`，且当前模型 ID 以 `codex/` 开头（受保护 Magpie Codex）。别名有多个候选时，阈值触发后按该别名候选顺序选择第一个已注册且不是受保护 Magpie Codex 的候选；其他 provider 或 Magpie 非 `codex/*` 模型可接替，**不会追加旧的固定 DeepSeek 默认**，候选全部不可用或耗尽时就不切。只有单候选别名（旧单路由简写或 `candidates` 长度 1）才保留旧行为：当前仍为受保护 Magpie Codex 时（阈值或明确配额错误触发）回退到固定 `deepseek-account / deepseek-flash / reasoningEffort high`（须已在 DSH 注册并可用）。守卫页将该固定目标标注为“默认兜底（别名未配置额外候选时）”。
- **默认不自动升回**：`autoRestore` 默认为 `false`，切换后不会自动切回原模型（包括 GPT/Codex）；手动选择后按绑定别名的候选链重新判断，需要时手动切回原 provider/model 或新建会话（配额仍低时可能再次切换）。只有显式开启 `autoRestore: true` 才可能按 3.5 受限回升；任何手动/外部 `model/selection` 变更（即使改走再改回）、策略/链/provider/agent 变化都会使其放弃，待恢复状态只在内存。
- **上下文去向**：切换后的后续模型请求及正常上下文（提示、工具结果、必要文件内容等）会发往实际接替的模型提供商（可能是别名内备选提供商，单候选时才是固定 DeepSeek），不再发给原上游。**不希望跨提供商发送上下文时，请先关闭守卫。**
- **边界**：不调用 Magpie HTTP API、不修改 Magpie 的账号或配额、不消耗 reset credits、不读取密钥；不读取也不控制直接 API / Token Plan 的余额，只在收到明确 `QUOTA` / `ACCOUNT_QUOTA` 后可轮转绑定别名的候选。它只改变适用会话的模型选择，不改变 Magpie 路由规则。

### 3.3 模型别名的候选链

- **配置与校验**：`models.<alias>` 兼容旧单路由简写，或使用 `candidates` 数组（1–3 项，第一项主候选、其余按顺序备选）；不能混用两种形态。每项为 `{provider, model, reasoningEffort?, tier?, price?, peakAware?}`：`tier` 默认 3，`price` 省略表示不参与成本调度，`peakAware` 默认 `false`；同别名内候选的 `provider` / `model` / `reasoningEffort` 路由必须互不相同。校验和导入会拒绝空数组、超过 3 项、重复路由、混用字段，以及已弃用的 `primaryBackups`、`executorBackups`、`helperBackups`、`reviewerBackups` 和 `costScheduler.candidates`；这些是 beta.3 / beta.4 的预发布破坏性变更，**不自动迁移**。
- **界面与引导**：模型别名页默认优先选中 executor 绑定的别名（默认草稿为 `worker`）；候选以“主模型 / 备选 1、2”标识，备选可“设为主模型”。候选编辑器可增删（1–3 项）、上移/下移排序并按候选测试连接；点“添加候选”会沿用主候选的 provider，但 `model` 留空并自动聚焦，可手输或从目录选择，不克隆主路由。档位、有效单价与峰时计价折叠在“分时成本设置（可选）”中。协作模式页只绑定一个别名、显示候选摘要并提供“编辑候选”入口；成本调度页未启用时显示精简引导、启用按钮及前往 executor 别名（默认 `worker`）候选的入口。导航栏下显示“1 校验草稿 → 2 保存并应用 → 3 新会话选择接力预设”三步进度，底部操作栏为内容预留空间避免遮挡，应用成功后提示新会话生效。旧单路由简写视为单候选，因无 `price` 而不参与成本调度。
- **阈值接替**：守卫启用且设置存储可写时，受保护 Magpie Codex 的当前角色在快照阈值触发后，按所绑定别名的候选顺序选择第一个已注册且不是受保护 Magpie Codex 的候选；其他 provider 或 Magpie 非 `codex/*` 模型可接替。阈值检查可在新步骤前主动执行，不需等待当前模型请求结束。多候选别名全部不可用或耗尽就不切换，**不会落到默认 DeepSeek**；只有单候选别名才保留 3.2 的固定兜底。
- **错误轮转**：任何本插件管理的接力会话遇到明确的 `QUOTA` 或 `ACCOUNT_QUOTA` 时，都可按绑定别名的候选链轮流尝试下一个已注册候选，即使直连、快照缺失/无效或当前模型不在受保护 Magpie Codex 上；错误轮转不按同池压力跳过候选，不要求先有阈值结果。单候选的受保护 Magpie Codex 仍只回退固定目标，其他情况无候选链可切。`RATE_LIMIT` 不触发；守卫关闭或设置存储只读/不可用时不切换。
- **时机与记忆**：直连 API / Token Plan 无法在请求前读取余额，只能在明确配额错误后选备选。失败的那一步不会用旧模型重试，也不会原地用备选重发；切换只影响后续步骤、下一轮或新调用；若本次 turn 因错误结束，继续或重试后使用备选。每个 agent 只在内存记住所属别名的候选链和已试候选，不持久化；已试候选再失败继续下一项，新 worker 或新会话从主候选重新判断。
- **子代理与作用域**：派生的执行/助手子代理共享执行子代理预设，审阅子代理使用只读复核预设；它们按父会话与父模式匹配当前模型到父角色绑定的别名候选链。父关系找不到或匹配不唯一时不按候选链切换，若当前符合旧规则则仅保留固定 Magpie 兜底。保存并应用后对新会话生效，已有会话保留原绑定。候选模型属于新版 `dsh-model-relay`；旧 `dsh-ai-collab`、旧窗口及旧守卫不受此配置控制（旧守卫早期可能为 15%，更新后为 5%/5%，以实际安装版本为准）。

### 3.4 旧 `dsh-ai-collab` 守卫

旧 `dsh-ai-collab` 的守卫是独立实现，更新后的旧守卫也已采用 5%/5%；早期版本可能仍是 15%，以实际安装版本为准。安装或启用 `dsh-model-relay` **不会自动停用**旧插件、旧守卫或旧预设。迁移前先备份、等现有任务结束，手动停用旧守卫/旧预设，再在新入口校验并应用新预设，避免两个守卫同时切换模型。

**共存检测（beta.8）**：新版只读检测旧 `dsh-ai-collab` 与仍在运行的旧 `collab-*` 预设，使用 `runtime.legacy = {detected, presets}`；概览与运行诊断会提示旧插件尚未停用及可能并存的两套入口/守卫。检测**不阻塞**新版保存与应用，也不会停用、卸载或改写旧插件、旧预设、旧守卫或旧配置。确认新版接力预设可用后，请自行到 DSH 插件页停用旧 `dsh-ai-collab`，再验证不会有重复入口或两个守卫同时动作。

### 3.5 自动回升（`autoRestore`，可选，默认关闭）

`autoRestore` 默认为 `false`，默认不会因额度恢复而切回原模型。旧版四字段设置仍可读取/校验，`autoRestore` 缺省为 `false`；若此前已显式开启，旧客户端只提交其余四字段时保留开启状态。只有 `enabled: true` 且 `autoRestore: true` 时才可能回升，并且只针对**本守卫自己**从受保护 Magpie Codex 降级到所绑定别名备选或固定兜底的原路由，在 `agent/pre-step` 安全边界切回一次。必须同时满足：

1. 当前选择仍是该次降级写入的 fallback，且未检测到该 agent 额外的 `model/selection` 事件——手动选择、外部切换、成本调度或其它来源的改写（即使之后又改回原路由）会作废；托管预设、原 provider 注册、角色候选链、守卫的启用/阈值/路径/`autoRestore` 策略与成本调度策略均未变化，agent 仍存活且在运行列表中。
2. 快照为 `ok` 且未超任一阈值；**同一个**非 `held` 的 `codex/*` 账号的 5 小时与 7 天剩余都**严格高于**各自保留阈值，不能从不同账号各取最好值拼接。
3. 该账号的可信更新时间：`quota.readAt` 字段存在时只认它（无效则不回退），否则按规则使用 `entry.at`；须为带时区的 ISO 时间，不早于本次降级（允许 5 秒时钟偏差）、不超前当前观察 5 秒以上，且距当前观察不超过 120 秒。
4. 同一账号必须观测到**两次不同的更新时间，且首次与最后一次新鲜观察跨至少 60 秒**（同一时间反复出现不重复计数）。定时/状态轮询只累计恢复健康、不主动回升（超过阈值时轮询/状态仍可能触发降级）；切换前还会同步复核。

超阈值、快照缺失/无效、健康账号或时间源变化、时间倒退/过期、策略/链变化、agent 被释放或从列表移除都会清零稳定进度；实际改变守卫设置会清空所有待恢复状态。`pendingRestores` 与 `lastRestore` 只在当前进程内存，插件重载/重启即丢失，不持久化。当前实现中，手动或外部选择优先；检测到额外选择事件即取消待恢复，成本调度据此放弃接管。恢复后额度仍可能不足以完成下一次请求并再次触发降级。

## 4. 成本调度（可选）

成本调度是用户配置的**有效成本启发式路由**，不是真实账单或精确费用预测。它只在顶层 `costScheduler` 存在、`enabled` 不为 `false`、配置已校验且**保存并应用**时工作；不查询网络价目、账单或 Token 用量（不读取 Token 账本），也不跟踪实际花费。`price` 与 `price × multiplier` 只是用户自定义的**相对权重**，不是货币金额、官方价目或账单。`costScheduler` 只保留 `enabled`、`timezone`、`peak`、`roleTiers`；旧的全局 `candidates` 已移除并会被拒绝。候选、档位、有效单价与峰时计价配置在 `models.<alias>.candidates`，随模型草稿、已应用配置、历史和导入/导出保存；没有额外存储域。运行期 `lastManaged` 等调度记忆仅在内存。

### 4.1 全局配置与字段

在模型协作中心窗口打开 **成本调度** 页；该页只配置全局分时规则、角色最低档位并显示当前预览，候选在 **模型与账号 → 模型别名** 配置。未启用时页面显示精简引导和启用入口，并可跳转编辑 executor 绑定别名（默认 `worker`）的候选。若当前安装版本没有该页，以实际界面为准。未配置时可以保持没有 `costScheduler`；首次在页内启用会生成一份草稿默认值：`enabled: true`、`timezone: "Asia/Shanghai"`、峰时工作日 1–5、窗口 `09:00–12:00` 与 `14:00–18:00`、`multiplier: 2`、`skipDates: []`、`roleTiers: {"executor":3,"helper":1}`，不含候选。**关闭、未应用或绑定别名没有合格且已定价候选时都不会调度**；页内修改属于模型草稿，需校验并保存或应用才生效。

| 字段 | 取值与默认 | 说明 |
| --- | --- | --- |
| `enabled` | 布尔，默认 `true` | `false` 保留配置但不调度。 |
| `timezone` | IANA 时区，默认 `Asia/Shanghai` | 用于计算本地星期、日期和时间。 |
| `peak` | 可选，默认不配置 | 不配置即无峰时；配置含 `weekdays`、`windows`、`multiplier`，可选 `skipDates`。 |
| `roleTiers` | `{executor, helper}`，默认 `{3, 1}` | 各角色最低候选档位，整数 1–3。 |

- **峰时**：`weekdays` 为 `1=周一…7=周日`；`windows` 每项 `{start,end}` 是所选时区的同日 `HH:MM`，左闭右开 `[start,end)` 且 `start < end`，**不支持跨午夜**；`multiplier` 是大于 0 的有限数；`skipDates` 可空，每项为真实 `YYYY-MM-DD` 日期。仅当本地星期命中、日期不在 `skipDates` 且在某个窗口内，才算峰时。
- **候选字段属于模型别名**：每个 `candidates` 项为 `{provider, model, reasoningEffort?, tier?, price?, peakAware?}`；`tier` 默认 3（1 轻量 / 2 标准 / 3 高能力）；`price` 可选，是“有效成本单位 / 每百万 token”的相对权重，完全由你自定义，**不是真实货币、官方价或账单**；`peakAware` 默认 `false`。缺 `price` 的候选不参与成本调度，但仍可作为显式备选或回退。

### 4.2 选择规则与生效时机

- **只从绑定别名的候选里选**：只考虑当前角色所绑定别名 `candidates` 内 `provider` 已注册或可确认、`tier >=` 该角色 `roleTiers` 最低档、且 `price` 为有限非负数的候选。峰时下仅 `peakAware: true` 的候选按 `price × multiplier` 计算；非峰时或 `peakAware: false` 保持 `price`。取最低有效价，**同价按候选顺序**（先列者优先）；没有合格且已定价的候选时不改动当前模型。worker 与 helper 各自只在自己的绑定别名内选，**不跨别名混选**。
- **角色范围**：`mode.role === "execute"` 的主代理和 `relay_execute` 的 executor 目标按 `executor` 档调度；`relay_quick` 的 helper 目标按 `helper` 档调度。`lead` / `review` 主代理及 `relay_review` 的 reviewer / critic 从不调度。调度不改变模式权限、工具或角色绑定的别名。
- **时机与优先级（换档规则）**：保存并应用后，仅在真实宿主 `startup` 新建受管 execute / executor / helper 时首次选择其绑定别名内的最低有效成本候选（可能不是主候选）；该 agent 之后只有当前模型仍等于调度器上次选择，**且该 agent 的会话 `model/selection` 日志自调度器写入后没有额外事件**（事件锚点）时，才会在运行或新步骤检查中随峰谷和已应用策略变化重选。**任何手工选择或外部改写（包括改走后改回原路由）都会让调度器放弃对该 agent 的接管**；配额守卫写入的降级/回升同样不会被抢回；恢复（resume）、清理或压缩后加载的会话保留持久选择，不会仅因加载被重新调度；已存在会话在首次应用时不动，未应用草稿不生效；未配置调度、时区无效、候选 provider 未注册、缺 `price` 或无满足档位候选时不改动当前模型。调度器不跟踪实际花费，也不读取 Token 账本或账单来学习价格；成本策略变化会使相关自动回升失效。页内预览只汇总当前表单与时刻，不代表账单预测；实际新 agent 只在自身绑定别名内按候选顺序选择。

### 4.3 模型、价格与联合示例（仅示意）

**目录与价格事实。** 本机实际可用模型以 DSH 与 Magpie 的显示为准。目前相关目录中存在的是 **GPT-6.2 Sol（不是 6.3 Sol）**；截至文档编写时，它虽出现在 Magpie gateway，但 **DSH 侧未见注册**。使用前须先在 Magpie 授予 DSH 访问，并在 DSH 模型设置中把它登记为 provider/model。`worker`、`deepseek-account`、`deepseek-flash`、`magpie-responses`、`codex/gpt-6.2-sol` 等在此只作结构示例，须按本机目录核对，**不能直接导入或应用**。

DeepSeek 峰时官方价仍低于 Codex 参考价；下面的切换**只来自用户自定义的有效单价/机会成本**，不是官方价格结论，也不是自动认为 Sol 更便宜。演示把 DeepSeek Flash 设为 `peakAware: true`、自定义价 0.15，把 Sol 设为自定义价 0.20 且 `peakAware: false`，倍率 2 下：峰时 DeepSeek 的有效价 0.30 高于 Sol 的 0.20，选 Sol 低思考；谷时 DeepSeek 为 0.15、低于 Sol 的 0.20，选 DeepSeek Flash 高思考。请替换为你自己的授权价格与机会成本。

```json
{
  "models": {
    "worker": {
      "candidates": [
        { "provider": "deepseek-account", "model": "deepseek-flash", "reasoningEffort": "high", "tier": 3, "price": 0.15, "peakAware": true },
        { "provider": "magpie-responses", "model": "codex/gpt-6.2-sol", "reasoningEffort": "low", "tier": 3, "price": 0.20, "peakAware": false }
      ]
    }
  },
  "costScheduler": {
    "enabled": true,
    "timezone": "Asia/Shanghai",
    "peak": {
      "weekdays": [1, 2, 3, 4, 5],
      "windows": [{ "start": "09:00", "end": "12:00" }, { "start": "14:00", "end": "18:00" }],
      "multiplier": 2,
      "skipDates": ["2026-10-01"]
    },
    "roleTiers": { "executor": 3, "helper": 1 }
  }
}
```

以上仅为 `models.worker` 与 `costScheduler` 片段，省略 `version`、`modes` 与其他必填项。两个候选都是 `tier: 3`，所以只要模式把 executor 或 helper 的某一角色绑定到 `worker`，该角色在合格已定价候选中都按同一最低有效价规则选择：峰时选 `codex/gpt-6.2-sol` 低思考，谷时选 `deepseek-flash` 高思考；helper 若绑定另一个别名，则只从那个别名内选，不借用 `worker` 的候选。`skipDates` 中的日期仅为格式示例。

**峰时日历限制**：`skipDates` 不会自动识别法定节假日、调休或补班；它只按星期与显式列出的日期判断，必须手动维护（跨年度需自行更新）。调度没有自动假日数据源或真实价目读取；页内预览只基于当前表单与当前时刻，不会自动计时，也不构成账单预测。

## 5. 只使用 API / Token Plan 直连

### 5.1 接入与 Token Plan 两种情况

1. 在 **设置 → 模型** 或模型协作中心的内嵌原生设置中，按 DSH 与厂商文档选择兼容协议，填写端点、模型目录与凭据。`dsh-llm-pi-ai` 支持 `api`、`baseURL`、`apiKeyEnv`、`models` 等字段及内置 pi-ai 目录提供商 / OpenAI-compatible 自定义网关。API key 只在 DSH 凭据/原生设置中，不放进 `relay.json`、`instruction` 或提示。
2. 在模型协作中心将别名绑定到已注册的 provider ID、目录中的精确模型 ID 和受支持的 `reasoningEffort`；强模型和经济模型可来自不同 provider。
3. 校验草稿，按需确认测试连接，保存并应用，新建会话并选择接力预设。`dsh_relay_config` 只读/静态校验；`/relay_status` 可核对预期与实际模型。
4. **Token Plan** 分两种情况：
   - **提供兼容接口**：厂商提供兼容的 API key、endpoint、协议和模型目录时，按上述直连流程配置。
   - **仅官方客户端 / OAuth / 专有协议**：不能直接作为 DSH 自定义 provider 使用。不要用非官方逆向或提取 Cookie 接入；如 DSH 已为该服务提供原生登录/账号集成（以 DSH 实际界面为准），可直接走原生；否则使用厂商官方客户端，或确认 Magpie 等受支持的桥接是否支持该计划（**不保证支持所有计划**）。

### 5.2 怎样知道额度

以提供商的官方控制台、账单或额度页为准；如厂商提供官方 usage/billing API，按相应权限与文档查询。不要将推理用 API key 复用到未知或第三方端点。

下表“覆盖”指 Magpie Codex 配额守卫；成本调度只使用你配置的有效单价，不读取这些余额或账单。

| 路径 | 核对方式 | 说明 / 5% 守卫是否覆盖 |
| --- | --- | --- |
| Magpie 管理的账号（如 Codex） | Magpie 界面/CLI：`magpie quota codex --json`、`magpie accounts codex`；需要时 `magpie quota refresh codex`。配置网关时，Magpie 提供 `GET /v1/magpie/quotas`（地址、认证与权限按 Magpie 文档；只读网关 key 按其说明可读） | 账号窗口的配额快照与重置信息；`held` 影响是否计入可用余额；快照可能不是实时。CLI 与接口属于 Magpie。守卫仅按第 3 节适用范围生效 |
| 直接 API | 厂商官方控制台、账单、额度页或官方 usage/billing API | DSH/Model Relay 不查询余额、不解析所有厂商的账单响应头。HTTP 429 / `insufficient_quota` 只说明触达某种限制；部分限流响应头可给出短期 remaining/reset，字段和范围由厂商决定，不等于完整账户余额。**不按阈值或余额覆盖**；启用守卫且设置存储可写时，明确的 `QUOTA` / `ACCOUNT_QUOTA` 错误可按绑定别名的候选轮转，`RATE_LIMIT` / 普通 429 不触发 |
| Token Plan：兼容接口 | 同直接 API，以厂商官方账单/额度页为准 | **不按阈值或余额覆盖**；仅明确的 `QUOTA` / `ACCOUNT_QUOTA` 错误可在守卫启用且存储可写时按绑定别名的候选轮转 |
| Token Plan：仅官方客户端/OAuth | 厂商官方客户端/订阅页/额度页；DSH 若已支持原生登录则看 DSH 账号页 | 不经本插件自定义 provider 直连或守卫；接入 DSH 按第 5.1 节使用受支持路径 |
| DSH / Model Relay 诊断 | 运行诊断、`/relay_status`、只读 `dsh_relay_config` | 只能确认配置、预期/实际模型与注册状态，**不是额度查询**；`usageLedger` 只是 DSH 报告 token 的受管会话汇总（每 root 预算默认关闭观测），不等于账户余额、订阅配额或金额账单 |

### 5.3 有效协作、省额度

- 强模型负责分析、方案拆解、独立审阅与验收；经济模型负责执行、编辑、测试与整理。范围明确的简单任务用 `fast`，需要多角色协作时用 `quality`，只读审阅用 `review`。
- 写清目标、范围与验收条件，减少返工；琐碎任务不必派给多个角色。不频繁点测试连接；每个别名、子代理、审阅与助手调用都可能计费。
- 直接 API / Token Plan 用厂商官方预算、告警，并按需在模型别名内配置候选、使用成本调度或手动切换；明确配额错误后的轮转见 3.3。成本调度只用自定义相对权重，不是额度或账单预测。Token 账本/预算只统计受管会话的 DSH 报告 token，并在达到每受管 root 上限后拦截下一步，不查询余额，也不是实时硬上限或金额上限（见第 9 节）。使用 Magpie 时可在 Magpie 界面/CLI 中观察（见上表）。守卫只是一层可停用的保护，不替你购买额度或控制厂商账户。

## 6. 安全与隐私

- 凭据只由 DSH 保管；草稿、历史、导出、`instruction` 与提示都不要写 API key、Cookie 或令牌。格式检查不是完整脱敏。
- 配额快照通常含账号标识、窗口用量与重置时间；守卫只在本地读取它，不联网、不上传。请保护该文件，不要把原始内容、邮箱或网关密钥贴到公开问题中。
- 绑定别名有多个候选且配额守卫触发切换后，后续提示、工具结果、必要文件内容等上下文会发往实际接替的候选提供商；只有单候选并保留旧兜底时才是固定 `deepseek-account`；不希望跨提供商时先关闭守卫。每个 agent 的轮转记忆仅在内存中，不持久化；实际任务可能调用多个模型，第三方数据处理适用各自条款。
- 固定成本护栏在插件启动后自动生效，没有单独的 UI 开关或存储域；受管子代理的 200 次请求步计数、委派去重与并发状态只在内存中，插件重载或 DSH 重启后清零。拒绝文案不复述 `prompt` 全文；去重只保留内存中的必要摘要与清理截断的任务描述。它不能识别语义重复、不能作为真实费用上限；超限会让子代理失败或委派被拒，由父代理验收或重试。
- 成本调度只读取已应用的 `costScheduler`、当前角色绑定别名的 `candidates`、当前时间/时区与已注册 provider；不联网查询价目、不读账单、不读 Token 账本、不跟踪实际花费。`price` 与倍率只是用户自定义相对权重，不是货币金额；调度只为新建或仍受调度的执行角色在其**绑定别名内**选择候选，候选可能属于另一家提供商，其后续上下文会发往该提供商。运行期上次调度选择与事件锚点记忆只在内存；手工选择、外部事件（含改走再改回）与配额守卫写入优先，已存在会话在首次应用时不动，恢复/清理/压缩后的会话不因加载被重选。
- **Token 用量账本与预算**（第 9 节）：只读受管接力树会话事件里 DSH/提供商报告的 `TokenUsage`，不读提示/回复正文、凭据、余额或金额；`_usage` 只保存哈希化 root/会话标签、数值桶、缺失计数、`lastSeq`、时间与全局 `maxTokens`，不上传，RPC 仅返回当前 root 汇总且模型只读工具不返回 `usageLedger`。默认 `maxTokens: 0` 仅观测；大于 0 时同一全局上限独立适用于每个受管 root，在下一步前拦截，已报告 `totalTokens` 达到上限后主代理/worker/critic 的下一次请求抛 `MODEL_RELAY_TOKEN_BUDGET`，但在途、并发、等待用量到达或重试请求仍可能使实际总量超额，且不记录或推算金额。留存仅 100 个 root、每 root 32 个会话条目，按最久未触碰淘汰：root 淘汰会丢失其合计与已消耗预算（旧会话恢复从空账本开始，可能绕过原预算），会话淘汰置 `trimmed` 且重放去重不保证；存储不可用时为只读内存观测且不能保存新预算。
- Magpie 是独立项目（MIT 许可），不由本插件分发或官方背书；其网关、账号、配额数据、更新与许可以 Magpie 自身为准。

## 7. 故障排查

| 现象 | 检查 |
| --- | --- |
| 窗口没有**配额守卫**页 | 确认当前安装版本包含该功能，并从模型协作中心窗口查看；以实际界面为准 |
| 改了阈值但没切换 | 守卫是否启用且设置存储可写；是否为插件管理的接力预设；当前模型是否为受保护 Magpie Codex；阈值与快照数据是否正确；账号是否被 `held` 排除；多候选别名检查其余候选是否已注册且不是受保护 Magpie Codex，全部不可用时不会落到固定默认 |
| 快照缺失/无效时仍切换 | 明确（非中止）的 `QUOTA` / `ACCOUNT_QUOTA` 错误不依赖快照有效性，任意受管接力会话均可按绑定别名的候选链轮转；`RATE_LIMIT` 不触发 |
| 找不到 `deepseek-account / deepseek-flash`，或未按预期切换 | 该固定目标只用于**单候选**别名的受保护 Magpie Codex，须已注册；多候选别名不会落到此默认，应检查绑定别名内其余候选。手动选择后按绑定别名的候选链重新判断；配额仍低可能再次切换 |
| 配额数字很久没变 | 守卫只读本地快照；用 Magpie 界面/CLI 刷新（如 `magpie quota refresh codex`），并核对页内路径 |
| 开启 `autoRestore` 后额度恢复仍不回升 | 确认设置确实为 `autoRestore: true` 且守卫启用、存储可写；快照状态为 `ok` 且未超阈值；必须是本守卫自己降级到别名备选或固定兜底的同一原路由，期间没有手动/外部/成本调度改写或改走再改回；同一非 held `codex/*` 账号的 5h/7d 都严格高于阈值，更新时间来自 `quota.readAt`（存在时只认它）或 `entry.at` 且新鲜、在降级后且不超前；需两个**不同**更新时间并稳定至少 60 秒，只在 pre-step 切回；预设/链/策略/原 provider/agent 状态变化或设置变更都会清零，重载丢失待恢复状态 |
| 某账号显示 `held` | 来自 Magpie 快照，表示暂不计入可用余额，不是本插件禁用；刷新或重置后可能消失 |
| 直接 API 返回 HTTP 429 / `insufficient_quota` | 查厂商官方额度、账单和限流说明；不要把限流响应头当完整余额，守卫不查询直连余额。仅明确 `QUOTA` / `ACCOUNT_QUOTA` 且守卫启用、存储可写时按绑定别名的候选链轮转；普通 429 / `RATE_LIMIT` 不触发 |
| 刚装新版后行为不同 | 是否仍启用旧 `dsh-ai-collab` 守卫/预设；旧插件/旧窗口不受新版别名候选或成本调度控制，更新后的旧守卫阈值为 5%/5%，早期版本可能仍为 15%，统一到更新版。若概览或运行诊断出现“检测到旧协作插件仍在启用”，确认新版预设可用后手动停用旧插件 |
| 诊断出现“未决 worker”，成本调度没有接管 | 该 `relay-worker` 无法辨认 executor/helper 或共享主路由；检查父会话/父模式与目标绑定、候选路由是否唯一。观察仅显示原因和当前路由，不会自行修复绑定 |
| 改了成本调度但没切换 | 是否已校验并保存并应用、`costScheduler.enabled` 是否为 `true`；当前角色绑定的模型别名是否有已定价（有有限非负 `price`）且已注册、`tier` 达到 `roleTiers` 最低档的候选；旧全局 `costScheduler.candidates` 已移除且会被拒绝；角色是否为 execute 主代理、executor 或 helper；已存在会话在首次应用时不动；手工/外部选择（含改走再改回）或配额写入后不会被抢回；恢复/清理/压缩后的会话不在加载时重选 |
| 峰时没生效，或节假日仍按峰时计算 | 检查 IANA 时区、`weekdays`（1=周一…7=周日）、同日左闭右开窗口 `[start,end)` 与是否误设跨午夜、倍率是否大于 0，以及当天是否手动加入 `skipDates`；不会自动识别法定节假日或调休 |
| 成本数字与官方账单不一致 | 单价是你自定义的“有效成本单位 / 每百万 token”相对权重，不是真实货币、官方价或账单；成本调度不读取 Token 用量、价目或账单，预览也不是费用预测；`usageLedger.cost` 恒为 `null`，不按权重折算金额；以厂商账单为准 |
| Token 预算没有拦住/仍超额 | 预算默认 `maxTokens: 0` 仅观测；大于 0 时只在下一次 `agent/pre-step` 检查，已报告 `totalTokens >= maxTokens` 才以 `MODEL_RELAY_TOKEN_BUDGET` 拦截该受管 root 的主代理/worker/critic 下一步；已在途、并发通过检查、等待用量事件或重试请求仍可能超额；缺失/无效用量只标记 `incomplete` 不伪造；调高或设 `0` 立即解除；非受管会话不拦截 |
| 用量或预算在重载/重启后不见了，或旧会话预算从零开始 | 确认 Profile 存储可写（不可用时为只读内存观测且不能保存新预算）；用量/预算保存在独立 `_usage` 域，重新应用配置不清零；留存上限 100 个 root、每 root 32 个会话条目，按最久未触碰淘汰——root 淘汰后旧会话恢复从空账本开始，会话淘汰置 `trimmed` 且重放去重不保证；`maxTokens` 默认 `0` |
| 子代理突然失败，或重复/并发委派被拒绝 | 固定成本护栏：受管子代理第 201 次 pre-step 抛错不发请求，顶层不限；同父相同归一化 prompt 在 10 分钟内重复，或同一父会话 running 加 pending 达到 3 会被拒绝。没有单独关闭项；由父代理核对已有结果、验收、合并或重试；重启清零计数与去重状态 |
| 测试连接失败，或 provider 未注册/模型不在目录 | 回到 DSH 原生设置核对协议、地址、模型 ID、网关运行状态与凭据；刷新后重试 |

## 8. 运行观察 `telemetry`（仅内存，只读展示）

**运行诊断**中的 `telemetry` 运行观察只针对当前插件运行实例，不持久化、不上传，不是账单，也不含 Token 用量；插件重载、重新应用或 DSH 重启后清零。Token 用量只来自独立、持久化的 `usageLedger`（第 9 节，读取 DSH 报告的 token 数，仍不读金额/账单）。`telemetry` 是排查辅助，不是计费或审计账本。完整公开复盘见 [RETROSPECTIVE.md](RETROSPECTIVE.md)。

- **实际路由决策 `telemetry.router`**：`counts` 含 `evaluated`、`changed`、`kept`、`unresolvedWorkers`；`recent` 仅在内存保留最近 20 条 `selected` / `kept` / `unresolved` 记录（界面显示最近 8 条），每条含时间（`at`）、`preset`、`role`、`alias`、`from → to` 与可选原因。`unresolvedWorkers` 表示 `relay-worker` 共享主路由，或无法辨认 executor/helper 角色；此时成本调度不会接管，应先核对父会话和父模式绑定及候选路由唯一性。未决 worker 每个 agent 只记一次，不重复刷屏。
- **子代理预算统计 `telemetry.guard`**：`limits` 给出 `subagentMaxSteps`（默认 200）、`maxActiveChildrenPerParent`（默认 3）、`duplicateWindowMs`（默认 600000）与 `pendingTtlMs`（默认 15000）；`counts` 含 `trackedChildren`、`pendingDelegations`、`budgetDenied`、`concurrencyDenied`、`duplicateDenied`。这些是请求步数、并发/去重与拒绝次数，不是 token 或 USD 预算，也不是实际花费。
- **边界**：路由决策只记角色、别名、预设与路由元数据，不保存完整提示或会话全文；调度/配额选择优先级、固定护栏的 200 步与并发/去重规则不变。观察数据随插件重载、重新应用或重启清零，不能用它恢复旧计数或核对账单。

## 9. Token 用量账本与每受管 root 预算（beta.9）

Token 账本只统计本插件管理的接力树，不改变路由、不查询余额、不读取金额。数据源是 DSH `session/event` 中由提供商报告并经宿主持久化的 `TokenUsage`：`assistant/message` 的 `data.usage`（缺失时取最后一个内嵌 `usage` 流式块）与 `assistant/attempt` 的最后一个 `usage` 流式块。只观察当前会话能解析到受管 root 的事件；非受管会话、孤儿或外来父链不计入。

- **范围与口径**：受管 root 指顶层由本插件管理的接力预设（`relay-worker` / `relay-critic` 子代理不当作 root），汇总自身（main）与后代 `relay-worker`（worker）/ `relay-critic`（critic）的用量。`inputTokens` 是未缓存输入，`outputTokens`、`cacheReadTokens`、`cacheWriteTokens` 分列；`reasoningTokens` 是输出子集，不重复相加。报告了 `totalTokens` 时以它为准，大于分项和的部分记 `unattributedTokens`，避免少计；未报告时按已知分项合计，缺缓存字段计入 `usage.missing.cacheRead` / `usage.missing.cacheWrite`。视图 `usage` 返回分项、`totalTokens`、`requests`、`byRole`（main/worker/critic）、`missing`（usage/cacheRead/cacheWrite/invalid）与 `incomplete`；`incomplete: true` 表示观测到缺失或无效报告，合计只是下界，**不会伪造缺失用量**。
- **去重、替换与重试**：按会话哈希标签与事件 `seq` 去重并持久化 `lastSeq`；同一会话同一 `turn`/`step` 的后到用量结算**替换**上一份贡献（各桶、total、unattributed、requests 与缺失标记），不叠加。持久化的 `llm/retry-started` 关闭该槽位的替换，使重试尝试重新累加；之后再次报告同槽位仍按替换处理。无用量样本的结算不抹掉已计入样本；持续无样本或样本无效记入 `missing`。
- **预算（默认关闭）**：全局只有一项持久化设置 `maxTokens`（大于等于 0 的安全整数，**默认 `0` 表示仅观测、不拦截**）。同一全局上限**独立适用于每一个受管 root**：每个 root 从自己的已报告 `totalTokens` 起算，不是所有 root 共享额度。`maxTokens > 0` 且某 root 的 `totalTokens >= maxTokens` 时，该 root 的主代理、worker 与 critic 在 `agent/pre-step` 抛出错误码 `MODEL_RELAY_TOKEN_BUDGET`，本次模型请求不发送；调高上限或设为 `0` 立即解除并保留已观测用量。**它不是硬性实时上限**：只在下一次模型请求前检查，已在途或并发通过检查的请求、以及等待用量事件到达的请求仍可能使实际总量超过 `maxTokens`，重试也可能继续超出；也不是 USD/账单上限，非受管会话不受影响。
- **保存、接口与持久化**：用量与预算保存在当前 DSH Profile 的独立 `_usage` 存储域（与草稿/已应用/历史及 `_guard` 分开）；事件先同步更新内存，再按单一队列串行写整份状态；重新应用接力配置不清零。RPC `read` 返回 `usageLedger`（`scope` 为 `managed` / `unmanaged` / `none`、`role`、`settings`、`revision`、`canSave`、`storageAvailable`、`storage`、`issue`、`usage`、`budget`、`retention`、`cost: null`、`costNote`）；保存预算用 `budgetSave` 动作，载荷含 `settings: { maxTokens }`、当前 `revision` 与可选 `session` 字符串，有修订号冲突检查，不改变模型草稿/应用状态；模型只读工具 `dsh_relay_config` 不返回 `usageLedger`。存储缺失、打开失败或写入失败时降级为只读内存观测：本进程内继续统计但不持久化，新的预算设置不能保存；未检测到存储或读取失败时预算保持关闭。
- **留存与淘汰**：最多 **100 个 root**、每 root **32 个会话去重条目**，超出按最久未触碰（`lastAt`）先淘汰；`retention` 暴露两个上限。**root 被淘汰后其合计与已消耗预算一并消失**：旧的受管会话之后恢复从空账本开始，因此触碰超过 100 个其它受管 root 后旧会话可能绕过原预算上限。会话条目被淘汰时该 root 标记 `trimmed: true`，被淘汰会话的重放去重不再保证。它是有界观测/预算辅助，不是完整历史或审计账本。
- **金额边界**：DSH `TokenUsage` 没有可靠的宿主机计费字段；`usageLedger.cost` 恒为 `null`，不记录或推算金额，也不使用成本调度的 `price` 相对权重折算费用。

## 10. 接力主对话的 @ 引用候选过滤（beta.10）

`lib/reference-filter.js` 是面向 DSH `0.3.0-rc.3` 的 Host 侧 **process-local** 适配，通过 `ctx.inject(['sessionReferenceResolver'], ...)` 跟随服务生命周期，仅包装解析器实例的 `listCandidates`，不修改 DSH 安装文件。它不改变模型路由、提供商选择或 `telemetry`/`usageLedger`。

- **只对托管接力主模式生效**：当 `runtime.managedPresetFor(agent)` 返回本插件托管且非 `relay-worker` / `relay-critic` 的接力主预设时，过滤 `header.origin === 'subagent'` 的候选，覆盖直接、嵌套与其他会话的子代理；普通用户会话（即使带 `parentSession`）仍保留。保持排序、查询、自身排除、`limit` 重填与取消语义；`Remote('candidates')` 经 `remoteExportCandidates` 动态调用 `this.listCandidates`，同样经过包装。
- **其他情况保持原方法行为**：普通非接力会话、内部 `relay-worker` / `relay-critic` 与未托管预设直接委托原方法，不额外查询来源。来源查询服务缺失、同步抛错、异步拒绝、返回非数组或结构无效时 fail-open 返回原候选；真实候选错误与取消继续传播。`dispose` 或服务替换恢复原方法，重复安装/释放以引用计数共享同一包装且幂等。
- **安全边界与依赖**：只改进程内候选列表，不删除或修改任何会话，不阻止手动输入 mention、拖拽引用、已有引用或 `prepare` 内容（本实现未处理这些路径），**不是权限隔离**。依赖 DSH `0.3.0-rc.3` 的 `sessionReferenceResolver`、`sessionQuery` 与 gateway 结构，DSH 升级后需重新验证。离线验证见 `test/reference-filter.test.mjs`（10 个顶层测试、含子测试 27 个通过）与 `test/host.test.mjs`（19 段通过）。2026-12-17 已在本机 Desktop profile 本地安装并完成真实 UI 的只读核对：新开会话（预设“接力 · 质量协作”）的预设下拉只显示内置模式与新版接力预设；空输入仅键入 `@` 后菜单分组为“文件与文件夹”“对话”“插件”，未出现“子智能体”会话分组或 `origin=subagent` 会话候选，文件引用与普通根会话可见；未发送消息、未发起模型请求。真实模型 E2E 仍未验证/未通过，其余手工项仍未验收。

### 10.1 子对话可点击隐藏菜单（beta.11）

- **菜单表现**：beta.11 继续用上面的过滤让内置 `reference` 源只显示文件与主对话；同时新增客户端 `@` 源 `relay-subagents` 与只读 RPC `referenceSubagents`。在托管接力主对话中，`@` 菜单在“对话”之后增加“子对话”分组，未展开时只有“展开 N 个”一行；点击/回车后重开同一个菜单，只列出本源子对话和一个“返回主对话”行；选中子对话后按内置 `reference` codec 插入普通 session mention。普通会话、`relay-worker`、`relay-critic` 中该 RPC 返回空，不显示此分组。
- **数据与限制**：`listSubagentReferenceCandidates` 取解析器原始 `listCandidates` 的未过滤结果，再以 `header.origin === 'subagent'` 过滤并生成规范 mention，最多 500 条（由 Host 固定上限；超出时按解析器排序截断）。来源查询失败、服务缺失、异常或取消时返回空或中止；菜单中不写会话、不读凭据、不改变路由与配额。`toggleSource` 仅重开候选菜单，不改写草稿；关闭菜单时清除展开状态。该能力依赖 DSH `0.3.0-rc.4` 的 `inputTriggers`、`InputTriggerController.toggleSource`、`sessionReferenceResolver`、`sessionQuery`、`ui-input-trigger` 与 `ui-reference`，**不是权限隔离**，也不改变手动 mention、拖拽引用、已有引用或 `prepare` 路径；DSH 升级后需重新验证。
- **验证**：`test/reference-filter.test.mjs` 覆盖原始列表绕过包装、仅子代理过滤、query/limit、mention 转义与失败/取消；`test/client.test.mjs` 覆盖折叠/展开/返回/选择/关闭复位和 RPC 失败静默；`verify.mjs` 静态与运行时探针覆盖导出与接线。2026-12-18 已在本机 Desktop profile 安装并应用 beta.11；但当前桌面页仍加载上一版客户端模块，真实 UI 只读核对尚未完成（需完整重启 DSH 后在接力主对话中核对，详见 README 与 CHANGELOG 的验收状态）；真实模型 E2E 仍未验证。

### 10.2 默认质量协作策略（beta.12）

- **策略内容**：`lib/defaults.js` 新增 `QUALITY_INSTRUCTION` 并写入 `modes.quality.instruction`（`examples/relay.json` 同步；实际 Profile 的已应用配置也已写入同一文本）。它把推荐协作逻辑落为默认 `quality` 模式：①先做任务分类与风险识别；②简单低风险且验收客观明确交 `relay_quick`（helper 首选 DSF Low）；③重复/批量任务由主代理（Astra）先制定一次可复用的验收清单，再交 `relay_execute`（executor 首选 DSF High）按清单执行、同类复用；④复杂/高价值/关键决策由主代理（Astra High）分析并决策、实现交 `relay_execute` 分模块完成；⑤自动验收优先（单测、独立复算、事件重放/对账、边界/反例、SQL 对照、可行性/最优性验证），必须核对实际输出；⑥只有自动验收失败、已出现异常证据、高风险歧义或关键结论需要独立证据时才调用 `relay_review`（Astra High）做针对性复核；验收通过即交付并停止，不无条件全量复核、不循环互审；同一问题一次修订仍失败即保留失败样例与假设并停止返工；⑦控制代理启动成本（每次独立代理约 1.9 万 token 固定上下文）。
- **复核提示的配套变化**：`lib/compile.mjs` 的 `reviewSection` 将原先“每次实质变更完成后、声称完成或最终交付前，必须调用 `relay_review`”的强制要求改为按需独立复核（默认先确定性验收；按异常证据/高风险歧义/关键结论触发）。`relay_review` 目标、角色绑定与工具权限不变；只读主代理仍不能写文件或运行命令。该策略只是提示与流程约束，不放宽沙箱、审批或配额，不改变预算/账本/路由/模型选择，也不保证模型一定遵循。
- **生效范围与验证**：策略只附加在 `relay-quality` 的 lead 提示词（`quality.instruction`）；`fast`、`review`、`relay-worker`、`relay-critic` 不继承。保存并应用后新建的接力质量会话采用新提示；已有会话保留原绑定/旧提示。`test/compile.test.mjs` 断言默认配置包含策略、旧的无条件复核文案消失、策略不泄漏到其它模式；`verify.mjs` 同步版本和文档断言。2026-12-21 已在本机 Desktop profile 安装并应用 beta.12（`application: applied`，`runtime.active=true`）；真实模型 E2E 与安装后的新会话实跑未验证。

## 11. 示例（仅示意）

以下仅是 `models` 片段，省略 `version` 与 `modes` 等必填部分；尖括号为占位符，**不能直接导入或应用**。provider ID、模型 ID 与 `reasoningEffort` 以你环境中已注册且目录/适配器确认可用的值为准。

```json
{
  "models": {
    "analyst": { "provider": "magpie-responses", "model": "<codex/模型名>", "reasoningEffort": "high" },
    "worker": { "provider": "<直连 provider ID>", "model": "<目录中的精确模型 ID>", "reasoningEffort": "high" },
    "helper": { "provider": "<直连 provider ID>", "model": "<目录中的精确模型 ID>", "reasoningEffort": "low" }
  }
}
```

只用直连时，把 `analyst` 也换成直连 provider/模型。若使用 Magpie，阈值切换只针对 provider 为 `magpie-responses` 或 `magpie` 且模型 ID 以 `codex/` 开头的当前模型；候选配置、配额错误后的别名候选轮转见 3.3 与 [README](../README.md) 的“为模型别名配置候选模型（1–3 个）”。候选模板可在旧单路由简写上扩展为 `candidates` 数组；`costScheduler` 示例与模型/价格限制见 4.3，其中 `worker` 候选与自定义价格需按本机 DSH/Magpie 实际目录核对，不是现成可用配置。旧新插件共存、自动回升与运行观察见 3.4、3.5 与 8，Token 账本/预算与成本调度见 9 与 4，@ 引用候选过滤见 10，复盘与未完成验证见 [RETROSPECTIVE.md](RETROSPECTIVE.md)。

Magpie 自身的核对命令示例（非 Model Relay 命令）：`magpie quota codex --json`、`magpie accounts codex`、`magpie quota refresh codex`。参数、输出与权限以实际 Magpie 帮助和 [reference](https://github.com/yetone/magpie/blob/main/docs/reference.md) 为准。
