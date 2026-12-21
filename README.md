# 模型协作中心 · dsh-model-relay

`v1.0.0-beta.12` · MIT · DSH `0.3.0-rc.3`（`engines.dsh: ^0.3.0-rc.3`，已在 `0.3.0-rc.4` 上验证） · 暂不发布 npm

> beta.12 把 2026-12-21 Astra × DSF 谷价实测中推荐的协作逻辑设为默认 `quality` 模式（“接力 · 质量协作”）：先做任务分类与风险识别；简单低风险交 `relay_quick`（DSF Low）；重复/批量任务由 Astra 制定一次可复用的验收清单，再交 `relay_execute`（DSF High）执行；复杂、高价值、关键决策由 Astra High 分析决策；自动验收优先；只有失败证据、高风险异常或关键结论需要独立证据时，才按需调用 `relay_review`（Astra High）；验收通过即停止，不无条件全量复核、不循环互审。同时把原先“每次实质变更后必须复核”的固定提示改为按需复核。配置 schema、模型别名、角色绑定、成本调度与权限不变；新策略对新会话生效，已有会话保留原绑定。
>
> **验收状态（2026-12-21）：** beta.12 是本地候选，已在当前 Desktop profile 从本地 beta.12 tgz 安装并应用（`application: applied`）：`dsh-model-relay` 1.0.0-beta.12 的 enabled/installed 为 true，`selectedDefault` 仍为 `relay-quality`；默认 `quality` 配置已写入推荐策略并通过离线编译/校验与测试。真实模型 E2E 与安装后的新会话实跑尚未完成；未发布到 npm。GitHub 发布由标签 `v1.0.0-beta.12` 的 Release 工作流生成，发布状态与资产以 [GitHub Releases](https://github.com/3jsos/dsh-model-relay/releases) 为准，发布流程见 [docs/RELEASE.md](docs/RELEASE.md)。
>
> beta.11 在 beta.10 基础上，把接力主对话 `@` 菜单中原本完全隐藏的子对话放进一个**可点击展开的“子对话”隐藏菜单**：主菜单仍只显示文件、主对话与插件；未展开时只显示“子对话”分组下的“展开 N 个”行，点击/回车后进入只列出子对话的菜单（含“返回主对话”），选择后仍按普通 session 引用插入。只改候选呈现，不删除或修改会话，不阻止手输 mention、拖拽引用、已有引用或 prepare 内容，不是权限隔离；普通会话与内部 worker/critic 的 `@` 菜单保持 DSH 原生行为。其余沿用 beta.10 的过滤与 beta.9 的账本、预算、`autoRestore`、等待提示及成本调度保护；配置 schema 与 beta.5 契约不变。
>
> **验收状态（2026-12-18）：** beta.11 是本地候选，已在本机 Desktop profile 从本地 beta.11 tgz 安装并应用（`application: applied`）：`dsh-model-relay` 1.0.0-beta.11 的 enabled/installed 为 true，`selectedDefault` 仍为 `relay-quality`，旧 `@local/dsh-ai-collab` 停用。**真实 UI 核对尚未完成**：安装返回 `application: applied`，但当前桌面窗口仍加载上一版客户端模块（页面 boot 图中 `dsh-model-relay` 的 revision 未随安装、启停或页面刷新变化），实际 `@` 菜单没有出现“子对话”分组；需要完整重启 DSH（或使客户端模块图重建）后，在接力主对话输入 `@` 再核对“子对话”分组、点击展开、选择与“返回主对话”。离线测试见下文；真实模型 E2E 尚未验证/未通过，其他手工项仍未验收；未发布到 npm。GitHub 发布状态与资产以 [GitHub Releases](https://github.com/3jsos/dsh-model-relay/releases) 为准，发布流程见 [docs/RELEASE.md](docs/RELEASE.md)。
>
> beta.10 在 beta.9 候选基础上，为接力主对话的 @ 引用候选隐藏所有子代理会话（直接、嵌套、其他会话）；仅影响候选列表，不删除或修改会话，不阻止手输 mention、拖拽引用、已有引用或 prepare 内容，不是权限隔离。其余沿用 beta.9 的 Token 用量账本与默认关闭的每受管 root 预算、默认关闭的配额守卫自动回升（`autoRestore`）、子代理等待与唤醒提示及更严格的成本调度手动选择保护；配置 schema 与 beta.5 契约不变。完整复盘、已验证范围与仍待改进见 [docs/RETROSPECTIVE.md](docs/RETROSPECTIVE.md)（beta.8 历史条目与 beta.9/beta.10 补充说明均保留）。
>
> **验收状态（2026-12-17）：** beta.10 是本地候选，已在本机 Desktop profile 从本地 beta.10 tgz 安装并应用（`application: applied`）：`list_bundles` 显示 `dsh-model-relay` 1.0.0-beta.10 且 enabled/installed 均为 true，旧 `@local/dsh-ai-collab` 停用，`selectedDefault` 仍为 `relay-quality`，`dsh_relay_config read` 显示 `runtime.active`/`appliedActive` 为 true、`legacy.detected` 为 false。已完成一次真实 UI 的只读核对：新开会话的预设下拉只显示内置模式与新版接力预设；在空输入框仅键入 `@` 后，引用菜单分组为“文件与文件夹”“对话”“插件”，未出现“子智能体”会话分组，未出现 `origin=subagent` 的会话候选（菜单 50 条对话候选均对应非 subagent 根会话；磁盘上 241 个 `origin=subagent` 会话中有标题者无一出现），普通根会话与文件引用仍可见；“插件”分组仍列出已安装插件入口。验证后已清空输入并退出草稿，未发送消息、未发起模型请求。真实模型 E2E 尚未验证/未通过，其他手工核对项仍未验收；未发布到 npm。GitHub 发布由标签 `v1.0.0-beta.10` 的 Release 工作流生成，发布状态与资产以 [GitHub Releases](https://github.com/3jsos/dsh-model-relay/releases) 为准，发布流程见 [docs/RELEASE.md](docs/RELEASE.md)。

模型协作中心是 DeepSeek Harness（DSH）的本地插件：把不同模型按角色组织成“接力”协作模式，在界面里管理模型别名、角色绑定与运行诊断，并核对当前会话实际使用的模型。它不提供模型，也不代理模型请求；模型接入、协议、凭据、沙箱与计费仍由 DSH 和你配置的提供商负责。

**GitHub 仓库**：[3jsos/dsh-model-relay](https://github.com/3jsos/dsh-model-relay)。Releases、标签、各版本 `.tgz` 与 SHA-256 均以该仓库页面为准。当前版本不发布 npm，也没有已声明的插件市场条目。

> **首次安装后没有可用的接力路由。** 初始只有草稿（内置示例），已应用配置为空。必须校验并点击**保存并应用**；随后请**新建会话**并选择“接力 · …”预设。安装、启用、导入、校验或“保存草稿”都不会激活路由，已有会话保留原绑定。

## 与 Magpie 如何协作

Model Relay 是独立的 DSH 原生插件，**不提供模型、不代理模型请求，也不安装、启动或配置 Magpie**。DSH 按所选 provider/model 把请求发送到配置的端点或适配器；只有你自行把某个 DSH provider 配置为 Magpie 的本地网关（典型地址 `http://127.0.0.1:3425/v1`，实际以 Magpie 与 DSH 设置界面为准）时，才由 Magpie 负责上游模型与账号路由。Model Relay 只通过 DSH 的 provider ID 引用模型，只保存 provider ID、模型 ID 与 `reasoningEffort`，不保存密钥和 URL，也不硬编码网关。

Magpie 的网关协议、路由和 CLI 由 Magpie 自己提供，说明见 [Magpie reference](https://github.com/yetone/magpie/blob/main/docs/reference.md)。例如 DSH 中的 `magpie-responses` 可使用 `openai-responses` 协议，`magpie` 可使用 `openai-completions` 协议，模型 ID 形如 `codex/...`；实际协议、路由与模型以 DSH/Magpie 当前支持为准（见 [docs/PROVIDERS.md](docs/PROVIDERS.md) 的示例）。

包含配额守卫的版本只读本机 `~/.config/magpie/quotas.json`（`~` 为用户主目录，路径可在“配额守卫”页修改）中的 **Magpie 本地配额快照**，不调用 Magpie HTTP API、不修改其账号或配额、不消耗 reset credits、不读取密钥。该读取属于对 Magpie 公开本地状态格式的互操作，**不是 Magpie 官方提供或背书的集成**。

## 致谢

衷心感谢 [Magpie](https://github.com/yetone/magpie) 及其作者与贡献者（主页：[usemagpie.ai](https://usemagpie.ai)）：Magpie 提供的本地多模型路由、账号池、配额快照等能力与启发，对 Model Relay 的协作接力与本地配额感知设计帮助很大。Magpie 以 MIT 许可发布。Model Relay 与 Magpie 是相互独立的项目，不隶属、不受其官方背书；本仓库不包含或分发 Magpie 的代码与安装包，也不代为运行其服务。若你使用 Magpie，请遵循其自身的许可、文档与条款。

## 旧版迁移（安装前先读）

- **旧 Creator 页面“模型协作中心”和新版“模型协作中心 · Relay”是两个不同入口。** 新版是独立安装的 `dsh-model-relay`；安装或启用它**不会自动安装、停用、卸载或覆盖**旧页面、旧独立插件或旧预设，也不会自动读取或改写旧配置。
- 旧工作区配置可从 `<工作区>/.dsh/skills/model-relay/relay.json` **复制**一份。打开新版，在首次打开时用**导入旧版 JSON** 选择该副本，只会进入**草稿预览**（未保存、未测试、未应用）；之后手动校验并按需保存/应用。全新配置的内置草稿支持仅一个自定义模式；非全新配置仍保留模式身份限制（不能移除已有模式或改变其角色）。
- 当前任务仍在使用旧预设时，可以**暂留旧插件**：先在另一个 DSH Profile 中安装并验证新版。等现有任务完成、并保留备份后，再手动停用旧页面或旧独立插件，最后在新入口校验并应用。
- **候选模型与成本调度只属于新版 `dsh-model-relay`。** 旧 `dsh-ai-collab`、旧窗口与旧预设不读取、不受 `models.<alias>.candidates` 或 `costScheduler` 控制；旧守卫仍是独立实现（早期版本可能为 15%，更新后为 5%/5%，以实际安装版本为准）。
- **旧新插件共存只提示、不阻塞。** 插件检测旧 `dsh-ai-collab` 与仍在运行的旧 `collab-*` 预设（`runtime.legacy = {detected, presets}`），在概览与运行诊断提示可能并存两套入口或配额守卫。它不会自动停用、卸载或改写旧插件与旧预设，也不阻止新版保存、应用；**请先确认新版接力预设可用，再到 DSH 插件页手动停用旧 `dsh-ai-collab`**。
- **beta.3 / beta.4 的预发布备选字段已被替换，不迁移。** 模式上的 `primaryBackups`、`executorBackups`、`helperBackups`、`reviewerBackups` 与成本调度的全局 `candidates` 均已弃用并被拒绝；请删除旧字段，把候选和有效成本配置到对应 `models.<alias>.candidates`。

## 安装

前提：已在 Web UI 中运行 DSH `0.3.0-rc.3`（或满足插件兼容范围且通过 DSH 检查的版本）。仅运行仓库 CLI、构建和测试时需要 Node.js 22+。

1. 打开侧栏 **插件 → 添加插件**。
2. 在 DSH 的“添加插件”中填写固定到完整提交的 Git 地址。请把 `<40位完整提交哈希>` 换成仓库某次提交的完整 40 位 SHA（可在 [GitHub 提交记录](https://github.com/3jsos/dsh-model-relay/commits/main) 复制；也可先选下面的 Release 压缩包）：

   ```text
   git+https://github.com/3jsos/dsh-model-relay.git#<40位完整提交哈希>
   ```

3. 完成安装；出现**立即启用**时选择它，并确认 `dsh-model-relay` 组合包开关已开启。
4. 打开侧栏的新版入口 **模型协作中心 · Relay**（对应组合包 `dsh-model-relay`）。若页面提示存储不可用，请先按 DSH 的存储提示处理。

其他来源：

- **GitHub Release 压缩包**：从 [Releases](https://github.com/3jsos/dsh-model-relay/releases) 列表查看并下载与本版本对应的 `dsh-model-relay-1.0.0-beta.12.tgz` 与 `dsh-model-relay-1.0.0-beta.12.tgz.sha256`（beta.12 是本地候选，已在本机 Desktop profile 本地安装验证；GitHub 发布由标签 `v1.0.0-beta.12` 的 Release 工作流生成，是否已有该版本资产以 Releases 页面为准）。核对 SHA-256 后，在**添加插件**里填入 `.tgz` 路径或 HTTPS 地址。
- **本地源码目录**（开发者）：把仓库的**绝对目录路径**填入**添加插件**。DSH 以链接方式使用目录；修改 `panel.js`、`panel.css` 或 `register.mjs` 后要运行 `node build.mjs`，并按需重新启用或重启 DSH。
- **不要从 npm 安装**：包标记为 `private`，本版本不发布到 npm，也没有插件市场条目。

使用完整 40 位提交是推荐方式：DSH 只会把固定到完整提交的 Git 组合包识别为可更新的 Git 来源；分支、短哈希和标签可能漂移。当前 beta 不自带更新器；更新时从当前仓库取新的完整提交（或从 Releases 下载经校验的新 `.tgz`），在插件页卸载旧版后重新安装。

## 配置第一条有效模型

内置 `examples/relay.json` 只是结构示例：`magpie-responses`、`deepseek-account` 等提供商和示例模型 ID 在你的环境里可能未注册或无权限；本机实际可用的模型目录以 DSH/Magpie 的界面为准。插件不附带密钥、账号或模型。默认草稿有三个别名 `analyst`、`worker`、`helper`；校验会检查草稿中的**全部**模型别名。若目前只有一个可用模型，请把三个别名都指向它，不要留下未配置的示例。

1. **先在 DSH 配好提供商。** 打开 **设置 → 模型**，保存 API 密钥/账号登录，或按 DSH 当前版本添加自定义模型 API（Provider ID、Base URL、API 协议、模型 ID、凭据）。也可在中心 **模型与账号 → 提供商与账号** 中使用内嵌的原生设置；登录按钮、自定义 API 表单和可用协议以当前 DSH 实际注册为准。密钥与账号授权只由 DSH 保管，演示文件、导出的 JSON 和本插件的指令都不接受凭据。
2. **在中心填写别名。** 打开 **模型与账号 → 模型别名**，选择 `analyst` 或任一别名，然后填写下表作为主候选；每个别名还可在下方候选编辑器增加最多两个备选（见下节）。改完提供商后界面会清空推理强度，请重新选择。

| 字段 | 填什么 |
| --- | --- |
| **提供商** | DSH 的 provider **ID**（不是显示名称），应标为**已注册**。未注册时先完成上一步并刷新。 |
| **模型 ID** | 端点接受的精确模型 ID；可从**从提供商目录选择**填入。探测不到目录时手动输入，并核对凭据。 |
| **推理强度** | 可选。选当前目录/适配器确认的档位，或留空使用**适配器默认**。带“未确认”的档位不保证可用。v1 JSON 还允许 `off`、`none`、`minimal`、`low`、`medium`、`high`、`xhigh`、`max`，运行时仍以模型实际声明为准。 |

3. **绑定角色。** 在 **协作模式** 中为每个角色槽选择一个模型别名；模式不再设置跨别名备选，候选都在被绑定的别名内。`lead` 必须绑定主执行；`review` 不能绑定任何派工角色。
4. **校验草稿。** 点击**校验草稿**；它会检查结构、引用、提供商是否注册、模型是否在可用目录中、模型/推理强度能否按原配置解析，以及每个别名的 1–3 个候选路由；包含可选 `costScheduler` 时还会校验时区、峰时与角色档位。有问题先修正；校验通过不等于已经应用。
5. **应用并新建会话。** 可选：点**测试连接**/候选行上的测试并确认（每个候选会发一次真实请求，见下文费用）。最后点**保存并应用**并确认。看到“当前配置已应用”后，**新建会话**并选择“接力 · …”预设；已有会话不会自动切换。

新会话第一次请求前，插件会尝试把主模型绑定为配置的 `primary` 别名的主候选；若主提供商未注册或绑定失败，会阻止本轮首次请求，而不是静默改用无关默认模型。若已应用并启用成本调度，受调度的新执行角色只会在**所绑定别名的候选内**改选符合档位且已定价的最低有效成本候选（可能不是主候选）；已有会话、手动选择、旧会话或配额守卫的选择不会被成本调度抢回；`/relay_status` 可查看原因。

## 在窗口中配置配额守卫（5%默认规则）

在模型协作中心窗口打开**配额守卫**页；若当前安装版本没有该页，以实际界面为准。守卫默认启用，读取**本地 Magpie 配额快照**（默认 `~/.config/magpie/quotas.json`，`~` 为用户主目录，可在页内修改路径），只查看 `codex/*` 条目中 `quota.windows` 的 5 小时 / 7 天窗口数据和可选 `held` 标记；它不向 Magpie 发起实时查询。

1. 确认启用；按需设置 5 小时和 7 天窗口各自的保留阈值（0–100 的整数，默认都是 **5%**）、本地配额文件路径，以及是否开启**配额恢复后自动回升**（`autoRestore`，默认**关闭**）。
2. 保存设置。设置按当前 DSH Profile 存储于独立的 `_guard` 存储域，与模型草稿、已应用配置、应用历史及 Token 账本的 `_usage` 域相互独立；**保存即生效，无需保存模型草稿或重启 DSH**。兼容旧版四字段设置：`autoRestore` 缺省为 `false`；若之前已显式开启，旧客户端只提交其余四字段时会保留开启状态。

配额守卫只处理 Magpie Codex 的 5%/5% 阈值与明确配额错误切换；它与固定成本护栏、可选成本调度相互独立。成本护栏自动生效且没有单独设置页；成本调度的配置随模型草稿校验、保存并应用，不在配额守卫页保存。

规则：

- **适用对象**：只对本插件管理的接力会话生效；阈值切换要求当前 provider 为 `magpie-responses` 或 `magpie`，且当前模型 ID 以 `codex/` 开头（下称“受保护的 Magpie Codex”）。其他 provider，或 Magpie 的非 `codex/*` 模型，不属于阈值对象，但可作为所绑定别名内的候选接替。
- **阈值**：5 小时和 7 天窗口分别取可用账号中的最大剩余，任一窗口不高于自己的阈值即触发。例如默认 5%/5% 时，按 5 小时 / 7 天顺序，剩余 15% / 81% 不切，5% / 81% 切（5≤5）。`held: true` 的账号被排除，不计入可用余额或最大剩余；若已识别到 `codex/*` 账号且全部明确为 `held: true`，可回退。
- **别名候选链与默认兜底**：别名有多个候选（`candidates` 长度 >1）即显式备选；阈值触发后按绑定别名的主候选→备选顺序选择第一个已注册且不是受保护 Magpie Codex 的候选，**不会追加旧的固定 DeepSeek 默认**，全部候选不可用或耗尽时就不切。只有单候选别名（旧单路由简写或 `candidates` 长度 1）才保留原行为：仅当前受保护 Magpie Codex 回退到固定 `deepseek-account / deepseek-flash / reasoningEffort high`（须已注册）。守卫页的“fallback”标注为“默认兜底（别名未配置额外候选时）”。
- **阈值不触发时与明确配额错误**：快照为空、没有 `codex/*` 账号、无可识别数据，或快照缺失、无效、不可读时，不按阈值回退。任何本插件管理的接力会话遇到明确的 `QUOTA` 或 `ACCOUNT_QUOTA` 错误时，即使直连、快照缺失/无效或当前不在受保护 Magpie Codex 上，也可在守卫启用且设置存储可写时按**绑定别名的候选链**轮流尝试下一个已注册候选；错误轮转不按同池压力跳过，`RATE_LIMIT` 不触发。**守卫关闭、设置存储只读或不可用时完全不切换**（包括错误轮转）。
- **切换时机与后续去向**：阈值检查可在新步骤前主动切换，不需等当前模型请求结束；直连 API / Token Plan 无法预读余额，只在明确的配额错误后选备选。失败的那一步不会用旧模型重试，也不会原地用备选重发；切换只影响后续步骤、下一轮或新调用，若本次 turn 因错误结束，继续或重试后使用备选。**默认不会自动升回原模型（包括 GPT/Codex）**；手动选择后按绑定别名的候选链重新判断，需要时也可手动切回或新建会话（配额仍低时可能再次切换）。**切换后的后续请求及上下文会发往实际接替的模型提供商**（可能是别名内备选提供商，单候选时才是固定 DeepSeek），不再发给原上游；不希望跨提供商发送上下文时，请先关闭守卫。
- **可选自动回升（`autoRestore`，默认关闭）**：默认 `false` 时额度恢复也不切回；仅显式开启且守卫仍启用时，才可能从本守卫自己写入的降级 fallback 回到原路由（在 `agent/pre-step` 边界，切换前同步复核）。
  - **启用**：需 `autoRestore: true` 且 `enabled: true`。旧四字段设置缺省为 `false`；旧客户端只提交四字段时保留已开启状态。只回升本守卫自己从受保护 Magpie Codex 降级到别名备选或固定兜底前的同一原路由。
  - **何时恢复**（需同时满足）：
    - 当前选择仍是该次降级写入的 fallback，且未检测到额外 `model/selection` 事件（手动、外部、成本调度或其它改写，改走再改回也作废）；托管预设、原 provider 注册、角色候选链、守卫策略与成本调度策略未变，agent 仍存活且在列表中。
    - 快照为 `ok` 且未超任一阈值；**同一个**非 `held` 的 `codex/*` 账号的 5 小时与 7 天剩余均严格高于各自阈值（不可拼接账号）。可信更新时间（`quota.readAt` 存在时只认它且无效不回退，否则 `entry.at`）须带时区、不早于降级超过 5 秒、不超前观察 5 秒以上、距观察不超过 120 秒。
    - 同一账号须有**两次不同的更新时间观察，且首次与最后一次新鲜观察跨至少 60 秒**（同一时间重复不算）。轮询/状态/定时器仅累计恢复健康、不主动回升（超过阈值时仍可能触发降级）；实际回升只在下一次 `agent/pre-step`。
  - **取消与边界**：超阈值、快照缺失/无效、健康账号或时间源变化、时间倒退/过期、预设/链/provider/策略变化、agent 释放或移出列表会清零稳定进度；实际改变守卫设置会清空待恢复。待恢复状态、`pendingRestores` 与 `lastRestore` 仅在当前进程内存，重载/重启丢失。当前实现中手动或外部选择优先；成本调度检测到额外选择事件后放弃接管。恢复后额度仍可能不足并再次降级；以上由离线测试覆盖，不代表安装后的在线验证结果。
- **边界与旧守卫**：不调用 Magpie HTTP API、不修改 Magpie 的账号或配额、不消耗 reset credits、不读取密钥，也**不读取、不控制直接 API 或 Token Plan 的余额**。旧 `dsh-ai-collab` 的守卫是独立实现，更新后的旧守卫也已采用 5%/5%，早期版本可能仍是 15%，以实际安装版本为准；安装或启用本插件**不会同时停用**旧插件、旧守卫或旧预设。迁移时先备份、等现有任务结束，手动停用旧守卫/旧预设，再在模型协作中心校验并应用新预设。

完整规则、额度核对与排查见 [docs/PROVIDERS.md](docs/PROVIDERS.md)。

## 三种角色与默认模式

默认草稿自带以下示例模式，名称、别名和绑定都可以在草稿中调整；角色是权限类型：

| 默认模式 ID / 名称 | `role`（主代理） | 分工 | 默认绑定（示例） |
| --- | --- | --- | --- |
| `quality` · 接力 · 质量协作 | `lead` 只读分析 | 只读主代理负责分类、拆解、读取证据、交办与验收；默认按 beta.12 质量协作策略分工：简单低风险→`relay_quick`（DSF Low），重复/批量→Astra 清单+`relay_execute`（DSF High），复杂/高价值→Astra High 分析决策；自动验收优先，按需 `relay_review` 异常升级，通过即停止。 | 主 `analyst`；执行 `worker`；助手 `helper`；审阅 `analyst` |
| `fast` · 接力 · 快省协作 | `execute` 主执行 | 主代理直接读写文件、运行命令和测试，受 DSH 沙箱、审批和配额约束；可委派已配置的审阅等角色。 | 主 `worker`；审阅 `analyst` |
| `review` · 接力 · 只读审阅 | `review` 只读审阅 | 只允许读取、检索与读取图片；不能写文件、执行、运行测试或派工。 | 主 `analyst`；无派工角色 |

角色映射到内部工具：主执行 `relay_execute`、轻量执行 `relay_quick`、独立审阅 `relay_review`。这些工具和内部 `relay-worker`/`relay-critic` 子代理由插件在应用后注册，不需要手动选择。角色创建后固定；非全新配置中，保存或应用不能移除已有模式或改变其角色（内置 `quality`/`fast`/`review` 的角色固定；全新配置首次的内置草稿可只保留一个自定义模式）。实际可用工具、子代理和图片能力以当前 DSH 注册、模型能力及权限为准；模式提示不会放宽沙箱或审批。

### 默认 `quality` 质量协作策略（beta.12）

`modes.quality.instruction` 默认写入 `lib/defaults.js` 的 `QUALITY_INSTRUCTION`（`examples/relay.json` 同步），内容来自 2026-12-21 的 Astra × DSF 谷价实测推荐：

1. **先分类任务与风险**：看复杂度、可验证性、交付时限和出错代价；不对所有任务套同一流程。
2. **简单低风险**（机械批处理、低风险提取/信息草稿）→ `relay_quick`（helper 别名首选 DSF Low）；金额、单位、数值、约束排程、SQL、代码、关键结论出错代价高，不得只凭 DSF Low 自述通过。
3. **重复/批量任务**（同类清洗、报表、批量编程、系列文档/格式统一）→ 先由主代理（Astra）制定一次可复用的验收清单（输入字段、高风险边界、可执行检查、停止条件、需人判断项），再交 `relay_execute`（executor 别名首选 DSF High）执行；同类任务复用清单，不重复规划。
4. **复杂、高价值、关键决策或紧急任务** → 由主代理（Astra High）负责分析、方案与关键决策，实现交 `relay_execute` 分模块执行。
5. **自动验收优先** → 要求执行者运行单元测试、独立复算、事件重放/对账、边界/反例、SQL 对照、可行性/最优性验证等并带回命令、实际输出与改动路径；主代理读取实际结果核对；验收覆盖金额/单位、合计、边界、空值、重复键、排程约束与最优性等真实错误类型。
6. **证据驱动升级与提前终止** → 验收通过且无实质未决风险即交付并停止，不做无条件全量复核、不循环互审；只有自动验收失败、已有异常证据、风险高且无法自动验证，或关键结论需要独立证据时才调用 `relay_review`（Astra High）做针对性复核，提供失败位置、最小输入、实际结果、预期结果、复现命令与要质疑的风险。复核可驳回误报，同一问题一次修订仍失败就保留失败样例、当前结果与待确认假设，停止返工并交用户决定。
7. **控制代理启动成本** → 每次独立代理约 1.9 万 token 固定上下文；优先合并同类任务、复用规划与既有代理，不无条件同时启动多个审阅者。

为此 `lib/compile.mjs` 的 `reviewSection` 把原先“配置了 `relay_review` 就必须在每次实质变更后复核”的固定义务改为按需独立复核；`relay_review` 目标与角色绑定保持不变。策略作为 `quality.instruction` 追加在 lead 提示词末尾；`fast`、`review`、`relay-worker`、`relay-critic` 不继承该策略。保存并应用后**新建**的接力质量会话使用新策略；已有会话保留原绑定与旧提示。

## 为模型别名配置候选模型（1–3 个）

候选属于模型别名，不再是模式里的跨别名备选。在 **模型与账号 → 模型别名** 编辑每个别名：兼容旧单路由简写（别名直接写 `provider` / `model` / `reasoningEffort?`），或使用 `models.<alias>.candidates` 数组（**1–3 项**）。数组第一项为主候选（primary），其余按顺序为备选；两种写法不能混用，含 `candidates` 时别名对象只能有该字段。同一别名内各候选的 `provider` / `model` / `reasoningEffort` 路由必须互不相同。候选属于模型草稿，随校验、保存并应用、历史及导入/导出保留；已有会话保留原绑定。

- **候选项字段**：`{provider, model, reasoningEffort?, tier?, price?, peakAware?}`。`provider`、`model` 必填；`reasoningEffort` 可选（使用适配器默认）；`tier` 默认 `3`（1 轻量 / 2 标准 / 3 高能力）；`price` 可选，留空表示不参与成本调度但**仍可作为备选或回退**；`peakAware` 默认 `false`。旧单路由简写视为单候选，因未定价而不参与成本调度。
- **更易配置的候选界面**：默认优先选中 executor 绑定的别名（默认草稿为 `worker`）；候选显示“主模型”“备选 1/2”标签，备选可点“设为主模型”移到第一位。候选编辑器支持最多 3 项，可增删、上移/下移排序，并对单个候选测试连接。点“添加候选”时沿用主候选的 provider，但模型 ID 留空并自动聚焦，可手动填写或从目录选择，**不会克隆主路由**（新备选默认 tier 3、未定价、不启用峰时计价）。档位、有效单价与峰时计价折叠在各候选的“分时成本设置（可选）”中，留空仍可作备选或回退。协作模式页只绑定一个别名、显示候选摘要，并提供“编辑候选”入口。
- **引导与反馈**：导航栏下显示“1 校验草稿 → 2 保存并应用 → 3 新会话选择接力预设”三步进度；底部操作栏为内容预留空间，避免遮挡末尾字段。成本调度页未启用时只显示精简引导、启用按钮与前往配置 executor 别名（默认 `worker`）候选的入口。保存并应用成功后提示新会话生效；已有会话保留原绑定。
- **旧字段会被拒绝**：`primaryBackups`、`executorBackups`、`helperBackups`、`reviewerBackups` 已弃用；`costScheduler.candidates` 也已移除。它们是 beta.3 / beta.4 的预发布契约，属于破坏性变更，**不自动迁移，校验与导入会拒绝**；请删除旧字段并将候选与成本字段配置到对应模型别名的 `candidates`。`review` 模式仍不能配置派工角色。
- **配额与分时共用别名候选链**：配额守卫按绑定别名的主→备顺序接替；成本调度也只在该角色绑定别名的候选内选择有效价最低者，**绝不跨别名混选**。详见下节与 [docs/PROVIDERS.md](docs/PROVIDERS.md)。

下面用 `worker` 别名演示“谷时 DeepSeek Flash 高思考、峰时切到 Sol 低思考”的联合配置；模型与数值仅作结构示例，实际目录以 DSH/Magpie 显示为准，`price` 是自定义有效成本单位而非官方价，不能直接导入应用：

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
    "peak": { "weekdays": [1, 2, 3, 4, 5], "windows": [{ "start": "09:00", "end": "18:00" }], "multiplier": 2 },
    "roleTiers": { "executor": 3, "helper": 1 }
  }
}
```

峰时倍率 2 下 DeepSeek Flash 有效价为 0.30，高于 Sol 的 0.20，因此选 Sol；谷时 DeepSeek Flash 为 0.15，低于 Sol 的 0.20，因此选 DeepSeek Flash。worker 被当作 executor 或 helper 时都只从它自己的候选内选择；helper 若绑定另一别名，也只从那个别名内选。**这不是默认配置或推荐价格**：以上仅展示当前支持的写法，`price` 是用户自定义的有效成本单位，请按自身授权价格与机会成本替换。**模型目录与自定义价的限制：**目前相关目录中存在的是 GPT-6.2 Sol（不是 6.3 Sol）；截至文档编写时它出现在 Magpie gateway、DSH 侧未见注册，需先在 Magpie 授予 DSH 并在 DSH 模型设置登记为 provider/model。DeepSeek 峰时官方价仍低于 Codex 参考价，示例的峰时切换只来自你设置的有效单价/机会成本，不代表 Sol 自动更便宜。

## 成本护栏与上下文压缩（固定默认）

以下保护由插件在启动后自动启用，**是固定默认值，不是当前 UI 可调设置，也不需要单独开启**；只作用于本插件已应用并管理的接力会话。它们减少无效调用，但不是费用上限，也不替代权限与父代理验收。

- **子代理请求步预算**：受管的 `relay-worker` / `relay-critic` 子代理每个最多 200 次模型请求；第 201 次尝试前的 pre-step 会抛出明确错误，该次请求不会发送。DSH 会结束该子代理并通知父代理；父代理应核对已有结果并验收，必要时收束、合并或重试。顶层主代理不限制。**200 是请求次数，不是 token 或 USD 费用**，不能保证实际花费不超过某个金额。
- **委派去重与并发上限**：只追踪受管接力会话发出的 `relay_execute`、`relay_quick`、`relay_review`。同一父会话在 600000 ms（10 分钟）内重复提交相同 `prompt` 会被拒绝：比较前会去掉首尾空白并把连续空白折叠为单个空格，**保留大小写**。同一父会话当前 `running` 的子代理数与提交中（pending）的委派数相加达到 3 时，再次委派会被拒绝。拒绝提示建议使用 `wait_agent` 等待、`send_message` 追加要求或合并任务，不包含 `prompt` 全文。它只识别这种精确归一化后的重复，**不能判断语义等价**，也不能阻止其他工具或外部路径的调用。
- **上下文压缩**：所有接力预设（包括执行与只读复核子代理）自动挂载较早的上下文压缩。基础参数为 `thresholdRatio: 0.22`、`headroomTokens: 32768`、`retainRatio: 0.10`、`maxTokens: 8192`；工具结果裁剪参数为 `thresholdChars: 4096`、`headChars: 2048`、`tailChars: 512`。**不指定摘要模型**，使用当前模型或部署默认。共享规则还建议交办只给小而自包含的简报、不粘贴完整历史或大文件，同一文件/验证任务合并，完成即停。
- **状态边界**：步数计数、去重记录、pending 预留和并发计数都只在内存中，不持久化；插件重载或 DSH 重启后清零。超限会让当前子代理失败或拒绝本次委派，需要父代理处理；并发与去重仅覆盖上述三种委派工具。

## 成本调度（可选）

成本调度是可选的**有效成本启发式路由**：只在角色所绑定别名内，按其候选的 `tier`、`price`、`peakAware` 与全局分时规则选择；`price` 只是用户自定义的**相对权重**（有效成本单位），不是货币金额、官方价目或账单，调度不读取真实账单、Token 用量、实际花费或官方价目，也不是精确费用预测。顶层 `costScheduler` 只保留 `enabled`、`timezone`、`peak`、`roleTiers`；旧的全局 `candidates` 已移除并被拒绝。在 **成本调度** 页编辑全局规则、角色最低档位并查看当前预览，候选则在 **模型与账号 → 模型别名** 配置；它们随模型草稿校验、保存并应用、历史与导入/导出保留，未应用不生效。

- **初次启用**：页内首次启用会生成 `enabled: true`、`timezone: "Asia/Shanghai"`、默认峰时（周一至周五、09:00–12:00 与 14:00–18:00、倍率 2）、`skipDates: []`、`roleTiers: {"executor":3,"helper":1}` 的草稿；不包含候选。未配置或关闭 `costScheduler`（`enabled: false`）时不调度。
- **全局字段**：`timezone` 为有效 IANA 时区（默认 `Asia/Shanghai`）。可选 `peak` 含 `weekdays`（1=周一…7=周日）、`windows`（每项 `{start,end}`，本地 `HH:MM`，同日左闭右开 `[start,end)` 且 `start < end`，不支持跨午夜）、`multiplier`（大于 0 的有限数）与可空 `skipDates`（`YYYY-MM-DD`）。`skipDates` 必须手动维护法定节假日，不会自动判断。`roleTiers` 可设 `executor` / `helper` 最低档位，默认 3 与 1。
- **候选选择**：只看当前角色所绑定别名的候选。仅 `price` 为有限非负数且 `tier >=` 对应角色最低档的候选参与；缺少 `price` 的候选不参与成本调度（但仍可作为显式备选或回退）。峰时（本地星期命中、日期不在 `skipDates`、本地时间落入某窗口）仅 `peakAware: true` 候选按 `price × multiplier` 计算，其余始终为 `price`；取最低有效价，**同价按候选顺序**。`price × multiplier` 始终只是相对权重，不代表金额或实际支出。候选 `provider` 未注册或无法确认时跳过；没有合格且已定价的候选时不改动当前模型。
- **角色范围**：`mode.role === "execute"` 的主代理与 `relay_execute` 的 executor 目标使用 `executor` 档；`relay_quick` 的 helper 目标使用 `helper` 档。`lead` / `review` 主代理及 `relay_review` 的 reviewer / critic 不调度。worker 与 helper 各自只在绑定别名内选择，不跨别名混选。
- **生效与优先级（换档规则）**：需校验并保存并应用。**新建**受管 execute / executor / helper 在真实宿主 `startup` 创建时按当前有效成本选择别名内候选（可能不是主候选）；之后仅当当前模型仍等于上次调度选择，**且该 agent 的会话 `model/selection` 日志自调度器写入后没有额外事件**时，才随峰谷或已应用策略变化重选。任何手工选择或外部变更都会让调度器放弃对该 agent 的接管，即使之后又选回原路由也不会抢回；配额守卫写入的降级/回升同样不会被抢回，且成本策略变化会使相关自动回升失效。恢复（resume）、清理或压缩后加载的会话保留其持久选择，不会仅因加载被重新调度。已存在会话在首次应用时不会被改动，未应用草稿不生效。调度器不跟踪实际花费，也不读取 Token 账本。

## 子代理等待与唤醒（提示词约定）

`relay-quality` 与 `relay-fast` 的预设提示词已按 DSH `0.3.0-rc.3` 的宿主语义改写；这是**提示词层面的行为约定**，不是本插件新增的等待工具或强制调度，也不改变 DSH 工具本身。要点：

- 委派后先做独立可做的工作；若只剩等待，优先**直接结束当前轮次**，由运行时在子代理结算后把完成通知投递到下一步输入并唤醒空闲父代理（仅父代理在线时递送）。不要用 `list_agents`、短 `wait_agent` 或 sleep 反复轮询。
- 只有必须在同一轮次或同一次工具调用内收齐结果时，才调用 `wait_agent`；一次给足 `timeout_ms`（`10000`–`3600000` 的整数，按任务规模设长）。收到 `{timedOut:false}` 后立即结束等待与本次代码执行，让待处理通知交给模型。`wait_agent` **只返回是否超时，不返回正文也不消费输入**，不能据此宣称子代理成功。
- 若超时或宿主未自动递送完成通知，改用一次长阻塞；返回后核对 `list_agents`、实际工具记录与交付物，收齐全部结果，不丢结果。收到报告后仍要实际读取文件/diff/日志并核对命令与测试输出。只读审阅、worker、critic 没有委派工具，其提示词不教导 `wait_agent`。
- 固定成本护栏拒绝重复/并发委派时仍会建议用 `wait_agent` 等待或 `send_message` 追加要求；两者不矛盾：拒绝提示只是可选处理方式，协作提示词才规定上面的优先等待策略。

## 接力主对话的 @ 引用候选（beta.10）

`lib/reference-filter.js` 是面向 DSH `0.3.0-rc.3` 的 Host 侧 **process-local** 适配：通过 `ctx.inject(['sessionReferenceResolver'], ...)` 跟随服务生命周期，只包装该解析器实例的 `listCandidates`，不修改 DSH 安装文件。

- **生效范围**：仅当 `runtime.managedPresetFor(agent)` 返回本插件托管的接力主预设（排除内部 `relay-worker`、`relay-critic`）时，按会话 `header.origin === 'subagent'` 过滤候选，隐藏直接、嵌套与其他会话的子代理会话；普通用户会话（即使有 `parentSession`）保留。保持原排序、查询、自身排除、`limit` 重填及取消语义；`Remote('candidates')` 经 `remoteExportCandidates` 动态调用 `this.listCandidates`，同样经过包装。
- **不改动的路径与失败处理**：普通非接力会话、内部 `relay-worker` / `relay-critic` 与未托管预设直接委托原方法，不额外查询来源。来源查询服务缺失、同步抛错、异步拒绝、返回非数组或结构无效时 fail-open，返回原候选；真实候选错误与取消继续传播。`dispose` 或服务替换恢复原方法，重复安装/释放以引用计数共享同一包装。
- **边界**：只改变本插件进程内的候选列表，**不删除或修改会话**，不阻止手动输入 mention、拖拽引用、已有引用或 `prepare` 内容（本实现未处理这些路径），**不是权限隔离**。它依赖 DSH `0.3.0-rc.3` 的 `sessionReferenceResolver`、`sessionQuery` 与 gateway 结构，DSH 升级后需重新验证。以上为本地源码与进程内测试说明。2026-12-17 已在本机 Desktop profile 安装并应用 beta.10，并完成真实 UI 的只读核对：新建会话（预设“接力 · 质量协作”）仅键入 `@` 后，引用菜单分组为“文件与文件夹”“对话”“插件”，未出现“子智能体”会话分组或 `origin=subagent` 会话候选，文件引用可见；验证后已清空输入并退出草稿，未发送消息或发起模型请求。真实模型 E2E 仍未验证/未通过，其他手工项见 docs/RELEASE.md。

## 接力主对话的子对话隐藏菜单（beta.11）

beta.11 保留上面的 process-local 过滤：内置 `reference` 源仍只列出主对话与文件。为了不把子对话彻底变成不可选，插件另外注册一个同 trigger 的客户端 `@` 源 `relay-subagents`（`order: 0.5`、`showGroupTitle: false`），并新增只读 Host RPC `referenceSubagents`：

- **主菜单保持“仅主对话”**：`reference-filter.js` 的包装对托管接力主预设继续过滤 `origin === 'subagent'`；非接力会话、`relay-worker`、`relay-critic` 仍然委托原方法（原样 fail-open）。`relay-subagents` 在这些会话的 `referenceSubagents` 返回空，因此不出现“子对话”分组。
- **未展开的隐藏入口**：在托管接力主对话中，`relay-subagents` 的候选在菜单里只显示为“子对话”分组下的“展开 N 个”一行（N 为当前查询匹配、由 Host 返回的子对话数，最多 500）。`N` 为 0 或 RPC 失败时该分组自动隐藏，不影响其余菜单。
- **点击展开、选择与返回**：来源候选在 `@` 菜单中始终只读；用户点击或回车“展开 N 个”行后，客户端通过 `InputTriggerController.toggleSource('relay-subagents', hit)` 重新打开同一 `@` 菜单，只显示本源候选：顶部“返回主对话”行，随后“子对话”分组内的子对话条目（沿用创建标签/显示标题、工作区位置；跨工作区条目显示 cwd 说明）。点击/回车“返回主对话”会打开内置 `reference` 分组（文件与主对话）。`toggleSource` 的动作不改写草稿文本，`onPick` 只返回 `'handled'`，由下一微任务重开菜单。
- **选择仍是普通 session 引用**：选中子对话后 `onPick` 返回 `{ insert: { source: 'reference', ref: mention, label, appearance: 'session', clipboardText: mention } }`，由 DSH 内置 `ui-reference` 的 codec 序列化并插入既有 mention，不改变引用/快照/权限语义。
- **数据来源**：Host 的 `listSubagentReferenceCandidates(ctx, agent, query, limit, signal)` 取 `sessionReferenceResolver` 的原始 `listCandidates`（绕过 beta.10 的包装；包装未安装时使用当前方法），再以 `sessionQuery.listSessions` 的 `header.origin === 'subagent'` 过滤，并用与 DSH 相同的规则生成规范 `@[label](dsh-session:…)` mention；排序/查询/自身排除/limit 由原解析器决定。不写入任何会话历史；只读的服务缺失、来源失败、取消或异常返回空或中止，不抛出到菜单外。
- **状态与清理**：展开状态、查询文本、控制器订阅都只存在当前页面客户端闭包中；菜单关闭（选择、Escape、点击外部、全部候选为空）时清除该会话的展开与查询状态；插件停用时注销该 source、退订并清理，主面板与其它入口不受影响。
- **边界**：只改变本源在 `@` 菜单中的展示与一次只读候选查询，**不删除或修改会话**，不阻止手动输入 mention、拖拽引用、已有引用或 `prepare` 内容，**不是权限隔离**；不覆盖 `reference` 源的 `onPick`/`codec`，也不改变 DSH 安装文件。依赖 DSH `0.3.0-rc.4` 的 `inputTriggers`、`InputTriggerController.toggleSource`、`sessionReferenceResolver`、`sessionQuery`、`ui-input-trigger` 菜单 reducer 与 `ui-reference` codec；DSH 升级后需重新验证。`referenceSubagents` 的请求经本插件已有 `/api/dsh-model-relay-v1` 认证 RPC 通道发出，不接受任意路径或凭据。

## Token 用量账本与每受管 root 预算（beta.9）

Token 账本只统计本插件管理的接力树，不改变路由、不查询余额、不计算金额。数据源是 DSH 会话事件中由提供商报告并持久化的 `TokenUsage`：`assistant/message` 的 `data.usage`（缺失时取最后一个内嵌 `usage` 流式块）与 `assistant/attempt` 的最后一个 `usage` 流式块。只观察当前会话能解析到受管 root 的事件；非受管会话、孤儿或外来父链不计入。

- **范围与口径**：一个受管 root（顶层由本插件管理的接力预设；`relay-worker` / `relay-critic` 子代理不当作 root）汇总自身（main）与后代 `relay-worker`（worker）/ `relay-critic`（critic）的用量。`inputTokens` 是未缓存输入，`outputTokens`、`cacheReadTokens`、`cacheWriteTokens` 分列；`reasoningTokens` 是输出子集，不重复相加。报告了 `totalTokens` 时以它为准，大于分项和的部分记为 `unattributedTokens`，避免少计；未报告时按已知分项合计，缺少缓存字段时计入 `usage.missing.cacheRead` / `usage.missing.cacheWrite`。`usage` 返回各分项、`totalTokens`、`requests`、`byRole`（main/worker/critic）、`missing`（usage/cacheRead/cacheWrite/invalid）与 `incomplete`；`incomplete: true` 表示存在缺失或无效报告，合计只是已观测到的下界，**不会伪造缺失用量**。
- **去重、替换与重试**：按会话哈希标签与事件 `seq` 去重并持久化 `lastSeq`；同一会话同一 `turn`/`step` 的后到用量结算**替换**上一份贡献（各桶、total、unattributed、requests 与缺失标记），而不是叠加。持久化的 `llm/retry-started` 会关闭该槽位的替换，使重试尝试重新累加；之后再次报告同槽位用量仍按替换处理。没有用量样本的结算不会抹掉已计入的样本；持续无样本或样本无效会记入 `missing`。
- **预算（默认关闭）**：全局只有一项持久化设置 `maxTokens`（大于等于 0 的安全整数，**默认 `0` 表示仅观测、不拦截**）。同一个全局上限**独立适用于每一个受管 root**：每个 root 从自己的已报告 `totalTokens` 起算，不是所有 root 共享额度。`maxTokens > 0` 且某 root 的 `totalTokens >= maxTokens` 时，该 root 的主代理、worker 与 critic 在 `agent/pre-step` 抛出错误码 `MODEL_RELAY_TOKEN_BUDGET`，本次模型请求不会发送；调高上限或设为 `0` 立即解除拦截并保留已观测用量。**它不是硬性实时上限**：只在下一次模型请求前检查，已在途或并发通过检查的请求、以及等待用量事件到达的请求仍可让实际总量超过 `maxTokens`；重试同样可能继续超出。它也不是 USD/账单上限，非受管会话不受影响。
- **保存与持久化**：用量与预算保存在当前 DSH Profile 的独立 `_usage` 存储域（与草稿/已应用/历史及配额守卫的 `_guard` 域分开）；事件先同步更新内存，再按单一队列串行写整份状态；重新应用接力配置不会重置账本。RPC `read` 快照返回 `usageLedger`（`scope` 为 `managed` / `unmanaged` / `none`、`role`、`settings`、`revision`、`canSave`、`storageAvailable`、`storage`、`issue`、`usage`、`budget`、`retention`、`cost: null`、`costNote`）；保存预算使用 `budgetSave` 动作，载荷含 `settings: { maxTokens }`、当前 `revision` 与可选 `session` 字符串，有修订号冲突检查，且不改变模型草稿/应用状态。存储缺失、打开失败或写入失败时降级为只读的内存观测：本进程内继续统计但不持久化，新的预算设置不能保存；未检测到存储或读取失败时预算保持关闭。模型只读工具 `dsh_relay_config` 不返回 `usageLedger`。
- **留存与淘汰**：账本最多保留 **100 个 root**，每个 root 最多 **32 个会话去重条目**，超出按最久未触碰（`lastAt`）先淘汰；`retention` 暴露这两个上限。**root 被淘汰后其合计与已消耗预算一并消失**：旧的受管会话之后恢复时从空账本开始，因此触碰超过 100 个其它受管 root 后旧会话可能绕过原预算上限。会话条目被淘汰时该 root 标记 `trimmed: true`，被淘汰会话的重放去重不再有保证。这是有界的观测/预算辅助，不是完整历史或审计账本。
- **金额边界**：DSH `TokenUsage` 没有可靠的宿主机计费字段；`usageLedger.cost` 恒为 `null`，不记录或推算任何金额，也不使用成本调度的 `price` 相对权重折算费用。

## 草稿、应用、历史与备份

| 状态 | 存在哪里 | 效果 |
| --- | --- | --- |
| 页内未保存草稿 | 仅当前页面 | 不会写入存储。页内刷新或返回会话会要求确认；通过侧栏切到其他全局页面时本页可能直接卸载，草稿会丢失，请先保存草稿。 |
| 保存草稿 | 当前 DSH Profile 的 `storageDomain`（`draft`） | 跨重启保留，但**不改变**已应用配置或运行中路由；新会话也不会使用未应用草稿。 |
| 保存并应用 | 当前 Profile 的 `storageDomain`（`applied`） | 校验通过并确认后，发布本插件管理的路由与预设。**新会话**选择接力预设后才使用；已有会话保留原绑定。 |
| 历史与撤销 | 当前 Profile 的 `storageDomain`（`history`，最多 20 个快照） | **撤销上次更改**恢复上一版本并尝试重新应用；只影响本插件，已有会话仍保留原绑定，结果以提示和运行诊断为准。 |

持久化通过 DSH 原生 `ctx.storageDomain` 完成，并按 Profile 身份隔离；本插件不把手写记录写进 Profile 的 `package.json` 或 `cordis.patch.yml`。存储不可用时页面为只读，不会自动应用默认配置。若同一 DSH 运行实例中的另一个页面已先改动状态，会提示配置冲突而不会静默覆盖；请保存所需草稿或放弃修改后刷新。

可选的 `costScheduler` 随模型草稿一起校验、保存、应用和回退历史，也随 JSON 导入/导出；固定成本护栏不写入配置，其计数与去重状态只在内存。配额守卫设置与 Token 账本/预算分别使用独立的 `_guard` 与 `_usage` 存储域（见上文），不写入模型草稿，也不随其历史回退。

### 导入旧 v1、导出与撤销

- **导入**：在 **概览 → 导入旧版 JSON** 选择 `version: 1` 的旧 `relay.json`（上限 512 KB，只接受普通 JSON 对象）。它会成为新的**仅预览草稿**，不保存、不测试、不应用；有未保存修改时先确认替换。未知字段、凭据字段和疑似密钥文本会被拒绝。先**校验草稿**，再保存或应用。v1 结构见 [examples/relay.json](examples/relay.json)。
- **导出**：只有已校验且此后未改动的草稿可下载为 `dsh-model-relay.json`。导出不包含 API 密钥、账号授权或提供商状态，可作为手动备份。
- **中心撤销**：**撤销上次更改**使用本 Profile 的持久化历史，按上表恢复并尝试重新应用。它不会读取 CLI 的 `.relay-backups/`。
- **CLI 备份与撤销**：`bind` 只在实际修改文件时把原文件原样备份到目标所在目录的 `.relay-backups/`。`undo` 仅在当前文件字节仍等于某次 `bind` 的结果时恢复上一版本；手工改过则拒绝覆盖。CLI 只改本地 JSON，回滚后仍需回中心手动导入、校验并应用。

### 冲突、停用与卸载

- **注册冲突**：本插件只管理自己编译出的 `relay-*` 预设和 `/relay_status` 命令。若检测到外部 `relay-*` 预设、外部 `relay_status` 或其他 `@local/dsh-model-relay` 提供方，它**不会替换**冲突注册：诊断会显示“外部注册”或冲突提示，新路由可能未加载，保存也可能只停在草稿。请先停用或移除冲突的来源，再刷新并重新校验、应用。不要为此手改或删除整个 DSH Profile 配置。
- **卸载或停用**：在 **插件** 页面关闭 `dsh-model-relay` 组合包，或按插件管理器提示卸载。停用/卸载会释放本插件注册的路由、预设、工具守卫和命令；不删除 DSH 的提供商、密钥、模型设置或其他插件，也不改写其他插件的条目。**当前 Profile 的 `storageDomain` 中草稿、已应用配置、历史与 Token 账本/预算（`_usage`）会保留**（配额守卫设置 `_guard` 同样保留）：同一 Profile 重新启用或重装时，插件会尝试恢复最后一次明确应用过的版本与账本，但不会自动应用未保存草稿或默认示例。已有会话可能继续保留原绑定，新会话不再提供接力预设；旧页面仍显示入口时请刷新或重启 DSH。当前没有单独的“清除接力持久化记录”按钮；如需清除，请按 DSH 的 Profile 存储管理方式自行处理。
- **卸载失败或提示仍需生效**：先确认没有其他插件正在占用同名预设/命令，关闭其他插件操作后重试。若提示需要重启或配置被更高层覆盖，按提示重启或使用插件页处理你自己的冲突覆盖；不要直接改 Profile 文件来强制删除。

## 如何验证生效

1. **中心状态**：概览显示“当前配置已应用”；**运行诊断 → 应用与注册状态**中，本插件预设应显示为“中心托管”，绑定的提供商为“已注册”。
2. **离线检查**：`node cli.mjs check <导出文件>` 只验证 JSON 结构并打印路由预览；它不验证凭据、账号、可用性或是否已应用。
3. **小请求**：对某个别名点**测试连接**并确认。它只发送 `Reply OK.`，最多 32 个输出令牌（会产生真实调用与费用）；成功不证明其他模式、工具或权限都可用。
4. **真实会话**：新建会话，选择要验证的接力预设并发起任务。**运行诊断**会比较已保存主模型、会话绑定目标、当前选择与最近请求头；其中请求头反映最近准备的调用，手动选择、配额约束和旧会话都可能改变实际路由。
5. **会话内诊断**：在会话中使用 `/relay_status`。它会显示当前预设、配置主模型与子路由、提供商注册状态、实际模型和绑定状态；这是本地只读诊断，不发模型请求、不改路由。具体命令是否可用取决于 DSH 命令服务与注册结果。

安装成功、离线校验通过或界面显示已应用，都不等于模型调用一定成功；以真实请求结果和当前会话证据为准。

## 运行观察（仅内存，只读展示）

**运行诊断**中的 `telemetry` 观察数据只属于当前运行实例；它们不持久化、不上传，也不读取真实账单或官方价目，`telemetry` 本身只统计路由与护栏计数，不含 Token 用量。Token 用量来自独立的 `usageLedger` 账本（读取 DSH 报告并持久化的 `TokenUsage`，见上文；仍不读取金额或账单）。`telemetry` 在插件重载、重新应用或 DSH 重启后清零，仅用于排查路由与护栏行为。

- **实际路由决策**：`telemetry.router.counts` 统计 `evaluated`（已评估）、`changed`（已切换）、`kept`（保持原路由）、`unresolvedWorkers`（未决 worker）。内存保留最近 20 条 `selected` / `kept` / `unresolved` 记录（界面显示最近 8 条），含时间、`preset`、`role`、`alias` 与 `from → to` 路由。未决 worker 指共享主路由或无法辨认 executor/helper 的 `relay-worker`，成本调度不会接管；修复模式绑定或区分角色路由后重新验证。
- **子代理预算统计**：`telemetry.guard.limits` 显示步数、并发、去重与 pending 等限制，`counts` 统计 `trackedChildren`（已跟踪子代理）、`pendingDelegations`（等待中委派）、`budgetDenied`（预算拒绝）、`concurrencyDenied`（并发拒绝）、`duplicateDenied`（重复拒绝）。这些是**请求次数与护栏计数**，不是 token 或 USD 预算，也不是账单。

观察只展示计数与路由元数据，不保存完整提示或会话内容；`usageLedger` 只保存哈希标签、数字分桶、时间与预算设置（上限 100 root / 32 会话每 root，root 淘汰会使旧会话预算从零开始），不保存原始会话 id、模型、提供商或提示。调度与配额切换的优先级、状态仅内存和限制见下节与 [SECURITY.md](SECURITY.md)。

## 费用与隐私

- **费用**：所有模型调用都计入你所配置提供商的额度与账单，包括子代理使用的模型。“测试连接”会发送真实请求，可能消耗额度或产生最低计费；推理令牌和请求开销以提供商为准。固定成本护栏的 200 请求步、成本调度的相对权重/峰时倍率和预览、Token 预算都不是 USD 账单或费用上限，不能替代提供商的额度与账单；Token 预算只能按已报告的 DSH `TokenUsage` 在下一步前拦截后续请求，无法阻止在途/并发/重试请求带来的超额，也不按金额计费。
- **会话内容**：实际任务会把 DSH 正常发送的提示、上下文、工具结果与必要文件内容发往所选提供商；接力模式可能调用多个模型。若绑定别名有多个候选且配额守卫触发切换，后续请求及上下文会发往实际接替的候选提供商；只有单候选并保留旧兜底时才是固定 DeepSeek（见上文）。成本调度也可能为新建或仍受调度的 agent 选择绑定别名内的其他候选（可能更换提供商）并发送后续上下文；手工选择与配额守卫回退优先，调度器不会抢回。不要把密钥写进补充要求、`instruction` 或 JSON；疑似凭据会被拒绝，但这只是防护而非完整脱敏。
- **调度与护栏状态**：`costScheduler` 与候选保存在模型草稿、已应用配置与历史（复用现有配置 `storageDomain`）；运行期上次调度选择、目标槽位记忆、步数计数与去重/并发状态只在内存，不持久化，插件重载或 DSH 重启后清零。成本调度不联网查询价目、不读取账单或 Token 用量，`price` 只是相对权重而非金额；去重记录不保存 prompt 全文。
- **Token 用量与预算**：账本只读取受管接力树会话事件中由提供商报告并经 DSH 持久化的 `TokenUsage`（不含提示/回复文本），把哈希化 root/会话标签、分桶数字、时间、`lastSeq` 与全局 `maxTokens` 设置保存在当前 Profile 独立的 `_usage` 存储域；不上传、不读凭据、不查余额、不记录或推算金额（`cost` 为 `null`）。它跨插件重载/重启保留、重新应用配置不清零；最多 100 个 root、每 root 32 个会话条目，按最久未触碰淘汰，root 淘汰后旧会话从空账本开始（可能绕过原预算），会话淘汰后重放去重不保证（`trimmed: true`）。待恢复/自动回升状态、调度记忆与护栏计数均不在这个域中。详见 [SECURITY.md](SECURITY.md)。
- **配额快照**：包含配额守卫的版本只读本机的 Magpie 配额快照（默认 `~/.config/magpie/quotas.json`，可在“配额守卫”页改路径）；它不联网查询 Magpie、不上传该文件。快照通常含账号标识与用量，请按敏感本地数据保护；见 [SECURITY.md](SECURITY.md)。
- **本插件**：没有外部后端、遥测或上传服务；CLI 只读写本地 JSON，不联网。提供商、协议、密钥和账号授权由 DSH 原生设置/凭据管理；中心的账号授权、模型目录/能力查询由 DSH 服务处理，仅用于界面状态、校验和连接测试，不会发给插件自设服务器。第三方提供商如何处理数据适用其自身条款。

## 只使用 API / Token Plan 直连

这里的“直连”指不经过 Magpie，请求仍由 DSH 的模型适配器按所选 provider 发出。Model Relay 不提供模型；是否可用、支持哪些模型、怎样限流与计费，由所选提供商决定。

1. **在 DSH 原生设置中接入。** 打开 **设置 → 模型**，或在模型协作中心的**模型与账号 → 提供商与账号**中使用内嵌原生设置，按 DSH 与厂商文档选择兼容协议，填写端点、模型目录与凭据。`dsh-llm-pi-ai` 可通过原生模型设置或自定义 provider routes 声明 `api`、`baseURL`、`apiKeyEnv`、`models` 等字段，支持其内置 pi-ai 目录提供商以及 OpenAI-compatible / 自定义网关。API key 只放在 DSH 凭据/原生设置中，不写进 `relay.json`、`instruction` 或提示。
2. **在中心配置候选别名。** 在 **模型与账号 → 模型别名** 为 `analyst`、`worker`、`helper` 等填写已注册的 provider ID、精确模型 ID 和受支持的 `reasoningEffort`，或配置 `candidates`；再在 **协作模式** 把各角色槽绑定到一个别名。强模型与经济模型可来自不同 provider，也可放在同一别名的不同候选中。
3. **校验、按需测试、应用并新建会话。** 点击**校验草稿**；**测试连接**或候选行上的测试需确认，每个被测试候选会发送一次真实 `Reply OK.` 请求（最多 32 个输出 token，可能计费）。之后**保存并应用**，新建会话并选择接力预设。`dsh_relay_config` 只能读取草稿或做静态校验；`/relay_status` 可核对预期与实际模型。
4. **怎样知道额度。** 以提供商的官方控制台、账单或额度页为准；若厂商提供官方 usage/billing API，按相应权限与文档查询。不要把推理用 API key 复用到未知或第三方端点；HTTP 429、`insufficient_quota` 等只说明触达某种限制，不能替代账户余额。部分 API 的限流响应头可能给出短期 remaining/reset，但字段与覆盖范围由厂商决定，DSH 与 Model Relay 不会解析所有厂商的账单响应头，也没有跨厂商余额查询接口。
5. **Token Plan 分两种。** 若厂商提供兼容的 API key/endpoint/协议/模型目录，可按上述方式直接配置；若只支持官方客户端、OAuth 或专有协议，则不能直接作为 DSH provider：不要用非官方逆向或提取 Cookie，可改用厂商官方客户端、DSH 已支持的原生登录，或确认支持该计划的 Magpie 等桥接（**不保证覆盖所有计划**）；若 DSH 尚未提供对应原生支持，请等待后续集成。
6. **省额度地协作。** 让强模型负责分析、审阅与验收，经济模型负责执行与测试，简单任务优先用 `fast` 模式，不要频繁点测试连接。每个别名、子代理、审阅或助手调用都可能计入相应模型的额度或账单。

**配额守卫不读取直连 API / Token Plan 的余额，也不能在请求前按额度切换**；请用厂商的预算、告警，并按需在模型别名内配置候选或成本调度。若收到明确的 `QUOTA` / `ACCOUNT_QUOTA`，启用守卫且设置存储可写的受管接力会话可在失败后按绑定别名的候选链轮转（见《为模型别名配置候选模型》）。成本调度与固定成本护栏同样不查询余额或账单；Token 账本/预算只统计 DSH 报告的 token 数并在达到每受管 root 上限后于下一步前拦截，不查询账户余额，也不能替代厂商账单上限。完整步骤、核对表与排查见 [docs/PROVIDERS.md](docs/PROVIDERS.md)。

## CLI 与可选 skill

`cli.mjs` 是随仓库/插件分发的**离线 JSON 辅助工具**（Node.js 22+、零第三方依赖），不是安装器、更新器或激活器：它不修改 DSH Profile，不安装或导入插件，不联网、不上传、不读取密钥。运行位置为仓库或插件根目录，以下命令中的 `[file]` 相对当前目录解析：

```text
node cli.mjs init [file]
node cli.mjs check [file]
node cli.mjs bind <mode> <primary|executor|helper|reviewer> <alias> [file]
node cli.mjs undo [file]
node cli.mjs help
```

- `init`、`bind`、`undo` 省略 `[file]` 时使用当前目录的 `relay.json`；`init` 不会覆盖已有文件。`check` 省略 `[file]` 时检查随包的 `examples/relay.json`，**不是**当前目录文件；检查自己的文件时始终传入路径。
- `check` 只读、离线；成功输出别名/模式数量与路由预览，失败输出稳定错误码和位置，不打印 `instruction` 或疑似凭据。不检查账号、网络、模型可用性。
- `bind` 只把已有模式的一个角色槽位改绑到已有别名；仅在配置实际变化且通过校验时备份原文件并写入；无变化不建备份。`review` 模式只能改 `primary`。
- `undo` 可连续撤销匹配的 `bind`，只回滚本地 JSON；若文件被手工改过会以 `UNDO_UNAVAILABLE` 拒绝且不改文件。退出码：`0` 成功，`1` 读取/校验/写入/回滚失败，`2` 用法错误。
- 可选技能位于 `skills/model-relay-config/SKILL.md`，随插件分发。只有你明确要求编辑、校验、绑定或回滚 Model Relay 的导入/导出 JSON 时，助手才按它操作；技能从自身目录定位插件根与 CLI，不自动安装、应用、切换模式或读取密钥。它和运行时协作模式无关。
- 插件还提供只读模型工具 `dsh_relay_config`：仅支持 `read` 和静态 `check`；`read` 返回当前草稿配置（省略 `instruction` 内容）、修订与状态摘要，`check` 只做静态校验。它不能保存、应用、撤销、登录、测试模型或读取凭据；是否可用取决于当前会话的实际工具注册与权限。

推荐流程：在中心导出已验证草稿 → 用 CLI 或文本编辑修改并 `check` → 回到中心手动**导入**预览 → 校验 → **保存并应用**。

### 离线会话记录检查（`tools/check-relay-e2e.mjs`，不随包分发）

仓库另带一个只读的离线验收脚本 `tools/check-relay-e2e.mjs`，用于核对**已经保存**的 DSH v4 会话记录是否符合最小 `relay-quality → relay_quick → relay-worker` 接力链。它属于仓库测试工具，**不在 npm 包/Release 资产内**，不会由 `verify.mjs` 自动对真实记录运行（`verify.mjs` 只加载其离线夹具测试 `test/relay-e2e.test.mjs`）。实际用法：

```text
node tools/check-relay-e2e.mjs --root <根会话目录或文件> --child <子会话目录或文件> --phrase <本次随机短语>
node tools/check-relay-e2e.mjs <根会话记录> <子会话记录> <随机短语>
node tools/check-relay-e2e.mjs --help
```

- `--root`（别名 `--session`）、`--child`、`--phrase` 各自带值，也可用上述三个位置参数；`--json` 被接受但输出始终是 JSON，`--help`/`-h` 只打印帮助。记录可以是 `session.v4.jsonl`、`session.v4.jsonl.zstd`（含多帧 zstd）或包含它们的会话目录（优先 `.zstd`）。
- 它只读传入的本地记录，不联系模型、不读取凭据、不写 Profile、不安装任何东西、不联网。成功输出脱敏 JSON 报告（`ok: true`、`schema`、`chain`、`summary`，不包含提示、回复、路径或短语原文）并以 `0` 退出；任何缺失、不匹配、伪造或模拟链路都以 `1` 退出并给出失败码。
- 检查内容：根会话为顶层、有效预设与唯一真实 `relay_quick` 工具调用（根只允许 `relay_quick` 一次及 `wait_agent` / `list_agents` / `send_message` 协作控制）；激活回执、子代理目录/描述符与父子关系一致；worker 为 `relay-worker`、收到含短语的 relay 任务、不使用任何工具、最终回复等于短语并以 `completed` 结束；根记录收到关联的 `subagent-settled` 通知与对应 inbox 注入，通知后的最终回复包含短语且 turn 完成。`summary.wakePath` 会区分 `wait_agent`、`native-auto-wake` 与 `in-turn-delivery`，只是对已保存记录的描述，不是对真实运行的证明。
- **验收状态（2026-12-17）**：beta.10 是本地候选，已在本机 Desktop profile 从本地 beta.10 tgz 安装并应用（`application: applied`）：`list_bundles` 显示 `dsh-model-relay` 1.0.0-beta.10 且 enabled/installed 均为 true，旧 `@local/dsh-ai-collab` 停用，`selectedDefault` 仍为 `relay-quality`，`dsh_relay_config read` 显示 `runtime.active`/`appliedActive` 为 true、`legacy.detected` 为 false。已完成一次真实 UI 的只读核对：新开会话的预设下拉只显示内置模式与新版接力预设；在空输入框仅键入 `@` 后，引用菜单分组为“文件与文件夹”“对话”“插件”，未出现“子智能体”会话分组，未出现 `origin=subagent` 的会话候选（菜单 50 条对话候选均对应非 subagent 根会话；磁盘上 241 个 `origin=subagent` 会话中有标题者无一出现），普通根会话与文件引用仍可见；“插件”分组仍列出已安装插件入口。验证后已清空输入并退出草稿，未发送消息、未发起模型请求。真实模型 E2E 尚未验证/未通过，其他手工核对项仍未验收；未发布到 npm。GitHub 发布由标签 `v1.0.0-beta.10` 的 Release 工作流生成，发布状态与资产以 [GitHub Releases](https://github.com/3jsos/dsh-model-relay/releases) 为准，发布流程见 [docs/RELEASE.md](docs/RELEASE.md)。 该脚本存在、夹具测试通过或帮助信息正确只说明离线检查可用，不等于安装后的在线验证通过。

## 开发者验证

在仓库根目录用 Node.js 22+ 运行（本地、无需真实模型，不会安装插件或改 Profile）：

```sh
node build.mjs           # 从 panel.js、panel.css、register.mjs 生成 client.js
node build.mjs --check   # 只检查 client.js 是否与确定性构建一致，不写入
node verify.mjs          # 清单/隐私扫描/确定性构建/零依赖/CLI 与编译测试
node cli.mjs check       # 校验默认 examples/relay.json
node tools/package.mjs --tag v1.0.0-beta.12 --out dist  # 仅打包预检，不生成归档
node tools/check-relay-e2e.mjs --help                   # 查看离线记录检查脚本用法
```

`npm test` 等价于 `node verify.mjs`，`npm run build` 等价于 `node build.mjs`。`verify.mjs` 在同一进程加载全部 `test/*.test.mjs`（包括 `reference-filter.test.mjs`、`usage-ledger.test.mjs`、`quota-guard.test.mjs`、`cost-router.test.mjs`、`relay-e2e.test.mjs` 等离线夹具）；`tools/check-relay-e2e.mjs` 与 `tools/check-desktop.*` 等测试工具不随 npm 包分发。GitHub Actions 在 Ubuntu 和 Windows 的 Node 22 上做同样检查；发布前打包预检、`.tgz` 与 SHA-256 生成、标签发布、可选的 Windows 本机 Desktop 离线检查（`tools/check-desktop.ps1`，不属于 CI）以及本地测试流程见 [docs/RELEASE.md](docs/RELEASE.md)。安全边界与漏洞报告见 [SECURITY.md](SECURITY.md)，公开复盘与待验证项见 [docs/RETROSPECTIVE.md](docs/RETROSPECTIVE.md)（beta.8 历史条目与 beta.9/beta.10 补充说明均保留），许可证为 [MIT](LICENSE)。
