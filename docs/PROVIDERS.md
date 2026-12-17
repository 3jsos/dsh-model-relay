# 提供商接入、Magpie 协作与额度核对

本文是 [模型协作中心（dsh-model-relay）](../README.md) 的提供商指南。文中的“直连”指请求由 DSH 的模型适配器直接发往提供商、不经过 Magpie；无论哪种方式，模型请求都不是由 Model Relay 发出的。

## 1. 调用链与职责

```text
接力模式 / 模型别名 → DSH provider ID + 模型 ID + reasoningEffort
  → DSH 按 provider 原生设置解析适配器、端点、模型目录与凭据
  → provider 指向 Magpie 本地网关：Magpie 负责上游模型与账号路由
  → provider 指向厂商端点：DSH 直接发往该端点
```

- **DSH**：注册 provider、按协议发送请求、解析模型目录与能力并保管凭据。`dsh-llm` 负责模型调用与能力解析，不提供跨厂商余额/配额通用接口；`dsh-llm-pi-ai` 可通过原生模型设置或自定义 provider routes 声明 `api`、`baseURL`、`apiKeyEnv`、`models`，支持内置 pi-ai 目录提供商及 OpenAI-compatible / 自定义网关。
- **Model Relay**：管理别名、协作模式和本插件管理的接力预设，校验引用并绑定模型；不提供模型、不代理请求、不保存密钥或 URL、不安装或配置 Magpie。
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

Magpie reference 的 DSH 章节也说明 Magpie 可向 DSH 的 pi-ai 适配器提供 `magpie`、`magpie-responses` 等路由。具体协议、路由与模型 ID 是否可用，以 DSH 与 Magpie 当前版本为准。**配额守卫只识别 `magpie-responses` / `magpie` 这两个 provider ID，且模型 ID 必须以 `codex/` 开头**；其他 ID（例如 `magpie-anthropic`，若当前版本支持）可以用于 DSH 调用，但不触发守卫。

请求由 DSH 发往 Magpie 网关，再由 Magpie 决定上游模型或账号池账号；Model Relay 不参与上游选择。

## 3. Magpie Codex 配额守卫（默认 5%/5%）

### 3.1 配置

在模型协作中心窗口打开 **配额守卫** 页；若当前安装版本没有该页，以实际界面为准。

| 设置 | 默认 | 说明 |
| --- | --- | --- |
| 启用 | 是 | 关闭后完全不切换（包括配额错误回退） |
| 5 小时 / 7 天保留阈值 | 各 5% | 各为 0–100 的整数；窗口剩余不高于对应阈值即触发 |
| 配额文件路径 | `~/.config/magpie/quotas.json` | 只读本地 Magpie 配额快照；`~` 为用户主目录（Windows 下即用户目录）；可改为实际路径（仅接受本地文件路径） |

保存后立即生效，无需保存模型草稿或重启 DSH。设置按当前 DSH Profile 存储，与模型草稿、已应用配置和应用历史相互独立。

### 3.2 读取、触发与回退

- **读取快照**：只读本地配额快照，只查看 `codex/*` 条目的 `quota.windows`（5 小时 / 7 天窗口的已用、剩余、重置时间等）与可选 `held`。它是本地快照，不是对 Magpie 的实时查询；需要刷新时用 Magpie 自己的界面/CLI（如 `magpie quota refresh codex`）。
- **`held`**：`held: true` 的账号被排除，不计入可用账号或最大剩余；这只是不计入可用余额，不是被本插件或 Magpie 禁用。若快照识别到 `codex/*` 账号且它们全部明确为 `held: true`，可回退。Magpie 上游 main 分支的 [`internal/provider/subscription_usage.go`](https://github.com/yetone/magpie/blob/main/internal/provider/subscription_usage.go) 中，`codexHeld` 会依据 ChatGPT 用量后端的 `rate_limit.allowed=false` 且无 credits 等条件标记 held，刷新或重置后可能自动消失；上游实现可能变化。
- **阈值触发**：5 小时和 7 天窗口各自在所有可用 `codex/*` 账号中取最大剩余（best remaining），任一窗口 `≤` 自己的阈值即触发。默认 5%/5% 时，按 5 小时 / 7 天顺序，剩余 `15% / 81%` 不切，`5% / 81%` 切（5≤5）。
- **不按阈值回退**：快照为空、没有 `codex/*` 账号或没有可识别的窗口数据，或快照缺失、无效、不可读时，不按阈值回退。**配额错误回退独立于快照**：当前请求属于适用范围并遇到明确的 `QUOTA` 或 `ACCOUNT_QUOTA` 错误时，即使快照缺失或无效，也可强制回退。**守卫关闭或设置存储不可用时完全不切换**（包括错误回退）。
- **适用范围与固定目标**：只对本插件管理的接力预设生效；当前 provider 必须为 `magpie-responses` 或 `magpie`，当前模型 ID 必须以 `codex/` 开头。回退目标固定为 `deepseek-account / deepseek-flash / reasoningEffort high`，该 provider/模型/强度必须已在 DSH 注册并可用。
- **不自动升回**：回退后不会自动切回 GPT/Codex；需要手动切回原 provider/model，或新建会话（配额仍低时可能再次回退）。
- **上下文去向**：回退后的后续模型请求及正常上下文（提示、工具结果、必要文件内容等）会发往 DeepSeek，不再发给原 GPT/Codex 上游。**不希望跨提供商发送上下文时，请先关闭守卫。**
- **边界**：不调用 Magpie HTTP API、不修改 Magpie 的账号或配额、不消耗 reset credits、不读取密钥；不读取也不控制直接 API / Token Plan 的余额。它只改变适用会话的模型选择，不改变 Magpie 路由规则。

### 3.3 旧 `dsh-ai-collab` 守卫

旧 `dsh-ai-collab` 的守卫是独立实现，更新后的旧守卫也已采用 5%/5%；早期版本可能仍是 15%，以实际安装版本为准。安装或启用 `dsh-model-relay` **不会自动停用**旧插件、旧守卫或旧预设。迁移前先备份、等现有任务结束，手动停用旧守卫/旧预设，再在新入口校验并应用新预设，避免两个守卫同时切换模型。

## 4. 只使用 API / Token Plan 直连

### 4.1 接入与 Token Plan 两种情况

1. 在 **设置 → 模型** 或模型协作中心的内嵌原生设置中，按 DSH 与厂商文档选择兼容协议，填写端点、模型目录与凭据。`dsh-llm-pi-ai` 支持 `api`、`baseURL`、`apiKeyEnv`、`models` 等字段及内置 pi-ai 目录提供商 / OpenAI-compatible 自定义网关。API key 只在 DSH 凭据/原生设置中，不放进 `relay.json`、`instruction` 或提示。
2. 在模型协作中心将别名绑定到已注册的 provider ID、目录中的精确模型 ID 和受支持的 `reasoningEffort`；强模型和经济模型可来自不同 provider。
3. 校验草稿，按需确认测试连接，保存并应用，新建会话并选择接力预设。`dsh_relay_config` 只读/静态校验；`/relay_status` 可核对预期与实际模型。
4. **Token Plan** 分两种情况：
   - **提供兼容接口**：厂商提供兼容的 API key、endpoint、协议和模型目录时，按上述直连流程配置。
   - **仅官方客户端 / OAuth / 专有协议**：不能直接作为 DSH 自定义 provider 使用。不要用非官方逆向或提取 Cookie 接入；如 DSH 已为该服务提供原生登录/账号集成（以 DSH 实际界面为准），可直接走原生；否则使用厂商官方客户端，或确认 Magpie 等受支持的桥接是否支持该计划（**不保证支持所有计划**）。

### 4.2 怎样知道额度

以提供商的官方控制台、账单或额度页为准；如厂商提供官方 usage/billing API，按相应权限与文档查询。不要将推理用 API key 复用到未知或第三方端点。

| 路径 | 核对方式 | 说明 / 5% 守卫是否覆盖 |
| --- | --- | --- |
| Magpie 管理的账号（如 Codex） | Magpie 界面/CLI：`magpie quota codex --json`、`magpie accounts codex`；需要时 `magpie quota refresh codex`。配置网关时，Magpie 提供 `GET /v1/magpie/quotas`（地址、认证与权限按 Magpie 文档；只读网关 key 按其说明可读） | 账号窗口的配额快照与重置信息；`held` 影响是否计入可用余额；快照可能不是实时。CLI 与接口属于 Magpie。守卫仅按第 3 节适用范围生效 |
| 直接 API | 厂商官方控制台、账单、额度页或官方 usage/billing API | DSH/Model Relay 不查询余额、不解析所有厂商的账单响应头。HTTP 429 / `insufficient_quota` 只说明触达某种限制；部分限流响应头可给出短期 remaining/reset，字段和范围由厂商决定，不等于完整账户余额。**不覆盖** |
| Token Plan：兼容接口 | 同直接 API，以厂商官方账单/额度页为准 | **不覆盖** |
| Token Plan：仅官方客户端/OAuth | 厂商官方客户端/订阅页/额度页；DSH 若已支持原生登录则看 DSH 账号页 | 不经本插件自定义 provider 直连或守卫；接入 DSH 按第 4.1 节使用受支持路径 |
| DSH / Model Relay 诊断 | 运行诊断、`/relay_status`、只读 `dsh_relay_config` | 只能确认配置、预期/实际模型与注册状态，**不是额度查询**；会话 Token 统计不等于账户余额或订阅配额 |

### 4.3 有效协作、省额度

- 强模型负责分析、方案拆解、独立审阅与验收；经济模型负责执行、编辑、测试与整理。范围明确的简单任务用 `fast`，需要多角色协作时用 `quality`，只读审阅用 `review`。
- 写清目标、范围与验收条件，减少返工；琐碎任务不必派给多个角色。不频繁点测试连接；每个别名、子代理、审阅与助手调用都可能计费。
- 直接 API / Token Plan 用厂商官方预算、告警并手动切换模型；使用 Magpie 时可在 Magpie 界面/CLI 中观察（见上表）。守卫只是一层可停用的保护，不替你购买额度或控制厂商账户。

## 5. 安全与隐私

- 凭据只由 DSH 保管；草稿、历史、导出、`instruction` 与提示都不要写 API key、Cookie 或令牌。格式检查不是完整脱敏。
- 配额快照通常含账号标识、窗口用量与重置时间；守卫只在本地读取它，不联网、不上传。请保护该文件，不要把原始内容、邮箱或网关密钥贴到公开问题中。
- 回退到 `deepseek-account` 后，后续提示、工具结果、必要文件内容等上下文会发往 DeepSeek；不希望跨提供商时先关闭守卫。实际任务可能调用多个模型，第三方数据处理适用各自条款。
- Magpie 是独立项目（MIT 许可），不由本插件分发或官方背书；其网关、账号、配额数据、更新与许可以 Magpie 自身为准。

## 6. 故障排查

| 现象 | 检查 |
| --- | --- |
| 窗口没有**配额守卫**页 | 确认当前安装版本包含该功能，并从模型协作中心窗口查看；以实际界面为准 |
| 改了阈值但没回退 | 守卫是否启用、设置存储是否可用；是否为插件管理的接力预设；provider 是否为 `magpie-responses`/`magpie` 且模型 ID 以 `codex/` 开头；阈值与快照数据是否正确；账号是否被 `held` 排除；账号全部 held 或阈值条件是否满足 |
| 快照缺失/无效时仍回退 | 当前请求若出现明确的 `QUOTA` / `ACCOUNT_QUOTA`，错误回退不依赖快照有效性；检查是否为配额错误 |
| 找不到 `deepseek-account / deepseek-flash`，或想切回原模型 | 目标固定为 `deepseek-account / deepseek-flash / reasoningEffort high`，须已在 DSH 注册并可用。回退后需手动切回原模型或新建会话；配额仍低会再次回退 |
| 配额数字很久没变 | 守卫只读本地快照；用 Magpie 界面/CLI 刷新（如 `magpie quota refresh codex`），并核对页内路径 |
| 某账号显示 `held` | 来自 Magpie 快照，表示暂不计入可用余额，不是本插件禁用；刷新或重置后可能消失 |
| 直接 API 返回 HTTP 429 / `insufficient_quota` | 查厂商官方额度、账单和限流说明；不要把限流响应头当完整余额，5% 守卫不处理直连额度 |
| 刚装新版后行为不同 | 是否仍启用旧 `dsh-ai-collab` 守卫/预设；更新后的旧守卫阈值为 5%/5%，早期版本可能仍为 15%，统一到更新版 |
| 测试连接失败，或 provider 未注册/模型不在目录 | 回到 DSH 原生设置核对协议、地址、模型 ID、网关运行状态与凭据；刷新后重试 |

## 7. 示例（仅示意）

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

只用直连时，把 `analyst` 也换成直连 provider/模型。若使用 Magpie，配额守卫只会对 provider 为 `magpie-responses` 或 `magpie` 且模型 ID 以 `codex/` 开头的模型生效。

Magpie 自身的核对命令示例（非 Model Relay 命令）：`magpie quota codex --json`、`magpie accounts codex`、`magpie quota refresh codex`。参数、输出与权限以实际 Magpie 帮助和 [reference](https://github.com/yetone/magpie/blob/main/docs/reference.md) 为准。
