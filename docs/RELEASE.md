# 发行指南

适用于 `dsh-model-relay` 的 `v1.0.0-beta.12`：MIT、GitHub 个人公开仓库 [3jsos/dsh-model-relay](https://github.com/3jsos/dsh-model-relay)。本版本是预发布，**不发布 npm**。本指南描述可复现的发行流程；具体版本的发布状态以仓库的 GitHub Actions 和 Releases 页面为准。

> **beta.12 本地候选说明（2026-12-21）：** 当前版本为 `v1.0.0-beta.12`，本指南正文中的当前标签、归档名与命令请使用 `v1.0.0-beta.12`、`dsh-model-relay-1.0.0-beta.12.tgz`、`dsh-model-relay-1.0.0-beta.12.tgz.sha256`，例如 `node tools/package.mjs --tag v1.0.0-beta.12 --out dist` 与 `--sha256` 同理。beta.12 已在当前 Desktop profile 本地安装并应用：默认 `quality` 模式写入 2026-12-21 Astra × DSF 谷价实测推荐的默认质量协作策略（`QUALITY_INSTRUCTION`），`reviewSection` 由强制每次复核改为按需复核。GitHub 发布由标签 `v1.0.0-beta.12` 的 Release 工作流生成（见下文推送步骤），状态以 Actions/Releases 页面为准；未发布 npm；真实模型 E2E 与安装后的新会话实跑未验证；beta.11 为上一本地候选，其历史与本地打包产物保留。
>
> **beta.11 本地候选说明（2026-12-18）：** 当前版本为 `v1.0.0-beta.11`，本指南正文中的当前标签、归档名与命令请使用 `v1.0.0-beta.11`、`dsh-model-relay-1.0.0-beta.11.tgz`、`dsh-model-relay-1.0.0-beta.11.tgz.sha256`，例如 `node tools/package.mjs --tag v1.0.0-beta.11 --out dist` 与 `--sha256` 同理。beta.11 已在当前 Desktop profile 本地安装并应用，但当前桌面页仍加载上一版客户端模块（boot 图中 `dsh-model-relay` revision 未刷新），真实 UI 核对尚未完成，需完整重启 DSH 后核对客户端 `@` 源 `relay-subagents` 经只读 RPC `referenceSubagents` 列出的“子对话”隐藏菜单（`InputTriggerController.toggleSource` 打开同一菜单的子对话视图，见 CHANGELOG 与 README）；尚未创建 GitHub 标签或发布，未发布 npm，真实模型 E2E 仍未验证。beta.10 为上一本地候选（本地安装验证于 2026-12-17），其历史与本地打包产物保留。

> **保留历史版本与已打包候选。** `v1.0.0-beta.1`、`v1.0.0-beta.2`、`v1.0.0-beta.3`、`v1.0.0-beta.4`、`v1.0.0-beta.5`、`v1.0.0-beta.6`、`v1.0.0-beta.7` 与 `v1.0.0-beta.8` 的标签、GitHub Release、资产与 CHANGELOG 条目按既有记录保留：不删除、不移动、不改写。上一本地候选 `v1.0.0-beta.9`（未安装、未发布）的 CHANGELOG 历史与 `dist/` 中既有本地打包产物（`.tgz`、`.sha256`、检查记录）同样保留、不覆盖；不要假定它已有标签或 Release。不要把历史资产名复用为 beta.10。本指南未特别标注为历史的版本号、标签、资产名与命令均对应 `v1.0.0-beta.10`。**验收状态（2026-12-17）：** beta.10 是本地候选，已在本机 Desktop profile 从本地 beta.10 tgz 安装并应用（`application: applied`）：`list_bundles` 显示 `dsh-model-relay` 1.0.0-beta.10 且 enabled/installed 均为 true，旧 `@local/dsh-ai-collab` 停用，`selectedDefault` 仍为 `relay-quality`，`dsh_relay_config read` 显示 `runtime.active`/`appliedActive` 为 true、`legacy.detected` 为 false。已完成一次真实 UI 的只读核对：新开会话的预设下拉只显示内置模式与新版接力预设；在空输入框仅键入 `@` 后，引用菜单分组为“文件与文件夹”“对话”“插件”，未出现“子智能体”会话分组，未出现 `origin=subagent` 的会话候选（菜单 50 条对话候选均对应非 subagent 根会话；磁盘上 241 个 `origin=subagent` 会话中有标题者无一出现），普通根会话与文件引用仍可见；“插件”分组仍列出已安装插件入口。验证后已清空输入并退出草稿，未发送消息、未发起模型请求。真实模型 E2E 尚未验证/未通过，其他手工核对项仍未验收；未发布到 npm。GitHub 发布由标签 `v1.0.0-beta.10` 的 Release 工作流生成，发布状态与资产以 [GitHub Releases](https://github.com/3jsos/dsh-model-relay/releases) 与 Actions 页面为准。下文是可复现的发行流程与验收清单。

## 版本、标签与资产

- `package.json` 的 `version` 为 `1.0.0-beta.12`，`private: true` 阻止 npm 发布，许可证为 MIT。
- 发布标签固定为 `v1.0.0-beta.12`；打包预检要求标签等于 `v` 加包版本，`verify.mjs` 要求 `CHANGELOG.md` 包含对应版本条目并保留历史版本条目。
- 标签 `v1.0.0-beta.12` 的工作流成功后，GitHub Release 应附上 `dsh-model-relay-1.0.0-beta.12.tgz` 与 `dsh-model-relay-1.0.0-beta.12.tgz.sha256`。标签含连字符，发布脚本自动把该 Release 标为预发布。
- 历史 `v1.0.0-beta.1`、`v1.0.0-beta.2`、`v1.0.0-beta.3`、`v1.0.0-beta.4`、`v1.0.0-beta.5`、`v1.0.0-beta.6`、`v1.0.0-beta.7`、`v1.0.0-beta.8`、`v1.0.0-beta.10` 与 `v1.0.0-beta.11` 的标签、Release、资产和 CHANGELOG 条目保留，供已有安装与回退使用；不要把新版本的资产写成旧版本名，也不要覆盖旧版本的发布。
- 上一本地候选 `v1.0.0-beta.11` 与 `v1.0.0-beta.10` 的 CHANGELOG 条目、README/SECURITY 验收说明与 `dist/` 中既有本地打包产物保留；beta.12 为当前本地候选，其标签与 Release 由本流程创建；beta.11 为上一本地候选，未打标签、未发布。
- 上一本地候选 `v1.0.0-beta.9` 的 CHANGELOG 条目与 `dist/` 中既有本地打包产物和检查记录保留，供本地核对与回退；因未发布，不把它们写成已有标签、Release 或可下载资产。
- README 安装地址中的 `<40位完整提交哈希>` 是供复制时替换的变量；仓库所有者和标签已写为本项目实际值。

## CI 与标签发布工作流

| 工作流 | 触发与权限 | 内容 |
| --- | --- | --- |
| [check.yml](../.github/workflows/check.yml) | `push`、`pull_request`、`workflow_dispatch`；`contents: read` | Ubuntu 与 Windows、Node 22 矩阵：重建 `client.js` 并检查无 diff，运行 `verify.mjs` 与默认示例 `cli check`，再预检、打包（`npm pack --ignore-scripts`）并核对归档、写入 SHA-256。不发布任何东西。 |
| [release.yml](../.github/workflows/release.yml) | 仅推送标签（`v*`），任务限定为 `refs/tags/v*`；默认只读，仅发布任务获 `contents: write` | 检出标签提交，执行同一套重建、无 diff、验证、预检、无脚本打包与 SHA-256 生成；最后用 `gh release create --verify-tag` 创建该标签的 GitHub Release，预发布标签带 `--prerelease`。没有 `npm publish`。 |

CI 不执行真实模型调用、不读取真实凭据，也不证明 UI 已手工验收。`release.yml` 的写入权限只属于发布任务；不要把 `contents: write` 提到工作流顶层，不要加入 npm 发布或长期 PAT。

## 发布前本地验证

在仓库根目录、干净的待发布提交上，用 Node.js 22+、npm 与 Git 运行：

```sh
node build.mjs
node build.mjs --check
git diff --exit-code -- client.js
node verify.mjs
node cli.mjs check
node tools/check-relay-e2e.mjs --help
node tools/package.mjs --tag v1.0.0-beta.10 --out dist
npm pack --ignore-scripts --pack-destination dist
node tools/package.mjs --sha256 --tag v1.0.0-beta.10 --out dist
```

> 如需只做预检，可只运行 `node verify.mjs` 与 `node tools/package.mjs --tag v1.0.0-beta.10 --out dist`；`npm pack` 会生成归档，`--sha256` 要求归档已存在且会写入校验文件，正式归档在准备发布时再生成。`tools/check-relay-e2e.mjs` 只在显式提供已保存记录时做离线核对，`--help` 不运行验证。

- `node build.mjs --check` 与 `git diff --exit-code -- client.js` 确认提交的 `client.js` 与 `panel.js`、`panel.css`、`register.mjs` 的确定性构建一致。`verify.mjs` 包含清单、零依赖、隐私/路径扫描和 Node 内置测试；它要求 `docs/PROVIDERS.md`、`docs/RELEASE.md`、`SECURITY.md`、`lib/quota-guard.js`、`lib/cost-guard.js`、`lib/cost-router.js`、`lib/usage-ledger.js`、`lib/reference-filter.js`、`test/quota-guard.test.mjs`、`test/cost-guard.test.mjs`、`test/cost-router.test.mjs`、`test/usage-ledger.test.mjs`、`test/relay-e2e.test.mjs`、`test/reference-filter.test.mjs` 与 `tools/check-relay-e2e.mjs` 存在，校验配额守卫与成本护栏运行时导出、默认阈值/回退与 `autoRestore: false`（及旧四字段兼容）、成本护栏固定上限、早压缩/裁剪参数、`models.<alias>.candidates` 的 1–3 项/唯一路由/元数据默认值与旧 `*Backups`/`costScheduler.candidates` 拒绝、`costScheduler` 编译与别名内峰时有效价选择契约、Token 账本导出/`_usage` 域/默认 `maxTokens: 0`/严格预算白名单/`MODEL_RELAY_TOKEN_BUDGET`/留存上限 100 root 与 32 会话/主机 `budgetSave` 与 `usageLedger` 接口、等待与唤醒提示、离线 E2E 脚本的导出与 CLI 用法、@ 引用候选过滤（`lib/reference-filter.js`）的托管主模式过滤/非接力与 worker/critic 委托/limit 重填/Remote 路径/来源查询失败 fail-open/恢复契约，以及 CHANGELOG、本指南、README、SECURITY、PROVIDERS、RETROSPECTIVE 的当前版本、beta.9 与 beta.10 能力与边界说明及 beta.1–beta.9 版本历史保留检查，并在同一进程加载全部 `test/*.test.mjs`（包括使用 `node:test` 的配额守卫、成本护栏、成本路由、用量账本、离线 E2E 与引用过滤夹具测试）。它还要求 README 中链接的本地 Markdown 文档存在并列入打包白名单。离线、不调用模型、不安装插件、不改 Profile。
- `tools/package.mjs --out dist` 只做包清单/许可/标签/输入预检；它要求 README 链接的本地 Markdown 文档均在 `files` 中，并确认 `lib/quota-guard.js`、`lib/cost-guard.js`、`lib/cost-router.js`、`lib/usage-ledger.js`、`lib/reference-filter.js` 等输入存在，同时拒绝把 `tools/`（含 `check-desktop`、`check-relay-e2e`）、`test/`、`verify.mjs`、`build.mjs`、`dist/` 或测试文件列入包文件。`npm pack --ignore-scripts` 只生成归档，不运行生命周期脚本、不发布；`--sha256` 检查 gzip 完整性并把校验和写入同目录 `.sha256`。归档应只含 `package.json` 的 `files` 所列入口与资源（`index.js`、`lib/`（含 `lib/quota-guard.js`、`lib/cost-guard.js`、`lib/cost-router.js`、`lib/usage-ledger.js`、`lib/reference-filter.js`）、`client.js`、`locale/`、`icon.svg`、cordis 补丁、`README.md`、`SECURITY.md`、`LICENSE`、`docs/PROVIDERS.md`、`docs/RELEASE.md`、`docs/RETROSPECTIVE.md`、示例、技能、CLI），不含 `tools/`（包括 `tools/check-relay-e2e.mjs`、`tools/check-desktop.*`）、`dist/`、`.relay-backups/`、测试、凭据或本机路径。
- `dist/`、`.relay-backups/` 和本地产物已被忽略，不要提交；不要用 `npm publish`。检查 `git status`/`git diff`，确认待发布提交只包含预期变更。隐私/路径扫描对新增的运行时、测试和文档同样生效，不要为通过检查而削弱规则或跳过文件。
- 验证 `.sha256` 与归档一致：Linux 用 `sha256sum -c dsh-model-relay-1.0.0-beta.10.tgz.sha256`；Windows PowerShell 比较 `Get-FileHash .\dsh-model-relay-1.0.0-beta.10.tgz -Algorithm SHA256` 的小写十六进制与 `.sha256` 首列。

### 可选的离线本机环境检查

`tools/check-desktop.ps1` / `tools/check-desktop.cjs` 是可选的 **Windows 本机 DSH Desktop 离线检查**，不属于 CI，不是发布前置，也不进入 npm/Release 资产。它在 DSH 提供的 pwsh 环境运行（使用 `DSH_NODE_EXECUTABLE`、`DSH_INSTALL_DIR`，不回退到 PATH 中的普通 Node）：

```powershell
pwsh -NoProfile -File tools/check-desktop.ps1 [-Config <relay.json>] [-Json]
```

它通过 Desktop 的 Electron-as-Node 与安装包原生解析器，核对仓库的 cordis 补丁、编译后的接力预设（含隔离的 compaction/pruner 组及全部子插件）和嵌套工具声明，导入 `lib/cost-guard.js`、`lib/cost-router.js` 并运行固定护栏上限与峰时/有效价/同价/未注册过滤/未定价排除的静态探针，还在隔离的临时存储根上验证 `lib/store.js` 的 `storageDomain` 打开/读写/关闭/重开契约，同时通过 `lib/quota-guard.js` 的 `openGuardStore` 真实打开配额守卫独立的 `_guard` 存储域，核对双域并存、守卫设置保存/重开及缺失存储时的只读降级；不联网、不访问真实 Profile、不请求模型、不激活 Host、不启动服务，临时目录用后清理。该可选检查验证原生双域存储契约，但不执行配额守卫的策略评估、监听、轮询或模型切换（这些由 `test/quota-guard.test.mjs` 的进程内测试覆盖），也不执行成本护栏的完整生命周期、早压缩触发或成本调度的实际模型切换（这些由 `test/cost-guard.test.mjs`、`test/cost-router.test.mjs` 与 `test/compile.test.mjs` 等进程内测试覆盖）；`check-desktop.ps1` 的调用方式无需改变。它只在已准备好的桌面环境提供额外本机证据，不能替代上面的可复现检查、CI 或真实调用验证；缺少该环境时跳过，不写成“已通过”。

### 离线会话记录检查（不随包、不会自动运行）

`tools/check-relay-e2e.mjs` 只读取显式传入的已保存 DSH v4 会话记录（`session.v4.jsonl`、`session.v4.jsonl.zstd` 多帧或会话目录），核对最小 `relay-quality → relay_quick → relay-worker` 链路。它不联网、不调用模型、不读凭据、不写 Profile、不安装；输出脱敏 JSON（不含提示、回复、路径或短语原文），全部通过才以 0 退出。实际用法：

```text
node tools/check-relay-e2e.mjs --root <根会话目录或文件> --child <子会话目录或文件> --phrase <随机短语>
node tools/check-relay-e2e.mjs <根会话记录> <子会话记录> <随机短语>
node tools/check-relay-e2e.mjs --help
```

`--json` 被接受但输出始终为 JSON；`--root` 的别名是 `--session`。根只允许 `relay_quick` 一次及 `wait_agent` / `list_agents` / `send_message`；`summary.wakePath` 区分 `wait_agent`、`native-auto-wake` 与 `in-turn-delivery`。该脚本**不随 npm 包分发**，不属于 CI 的必需步骤，`verify.mjs` 只加载其离线夹具测试 `test/relay-e2e.test.mjs`。夹具测试或 `--help` 通过只说明离线检查可用，不代表安装后的在线验证通过；beta.10 验收状态见文首。

### DSH 内手工验收（建议在一次性测试 Profile 中做）

自动检查之外，发布前应由维护者在受支持的 DSH 测试 Profile 中确认关键路径；未实测的项目在发布说明中标注未验证，不写成成功。

1. 本地目录安装并启用后，侧栏出现“模型协作中心”；首次打开没有已应用的接力预设，默认示例只是草稿。
2. 未修正示例提供商/模型前校验会报问题；改为实际可用的提供商、模型 ID 与受支持推理强度后通过校验。“保存草稿”在刷新后保留但不注册预设；“保存并应用”后新会话才可选接力预设，已有会话保留原绑定。
3. 导入旧 v1 JSON 只生成草稿预览，凭据被拒绝；**beta.3/beta.4 的模式 `*Backups` 与顶层 `costScheduler.candidates` 必须在导入前手工迁移，导入/校验会明确拒绝而不静默迁移**；仅通过校验且未再改动的草稿可导出；历史撤销、运行诊断和 `/relay_status` 与界面结果一致。
4. 如安装的构建包含配额守卫：打开“配额守卫”页，核对默认启用、5 小时与 7 天阈值均为 5%、`autoRestore` 默认关闭（`false`），保存设置后即时生效且刷新后保持，不改变模型草稿、已应用配置或应用历史。用本地测试快照核对阈值判断与 `held` 账号排除，确认当绑定别名没有额外候选（旧简写或仅 1 个候选）时，守卫只对由本插件托管、当前 provider 为 `magpie-responses` 或 `magpie` 且所选模型 ID 以 `codex/` 开头的接力会话生效；触发后回退到固定的 `deepseek-account / deepseek-flash / reasoningEffort high`。默认 `autoRestore: false` 时额度恢复也不自动升回；显式开启后按第 13 步的受限条件核对。快照缺失、不可读、无效或无法确认回退目标时 fail-open。手工验证时不要修改真实 Magpie 配额文件、不要使用真实密钥；它不读取、也不控制直接 API 或 Token Plan 的余额（候选链回退见下一步）。
5. 如安装的构建包含按别名的候选模型：
   - **候选编辑器与旧 schema 拒绝**：默认示例仍是旧简写单路由别名，不含 `candidates` 或模式 `*Backups`。在“模型与账号 → 模型别名”中把一个测试别名编辑为 `models.<alias>.candidates` 形式：确认界面支持 1–3 个候选、第一项标为主模型其余为备选、增删、上移/下移与逐项测试入口，以及每项的 provider、模型 ID、推理强度、档位 1–3（默认 3）、有效单价（可留空，填写时为有限非负的“有效成本单位/每百万 token”，不是真实货币或账单）和峰时计价开关。确认校验会拒绝 0 或超过 3 项、同别名内解析后的 provider/model/reasoningEffort 路由重复、`candidates` 与直接路由字段混写，以及 beta.3/beta.4 的模式 `primaryBackups`/`executorBackups`/`helperBackups`/`reviewerBackups` 和顶层 `costScheduler.candidates`（不迁移、不静默忽略）；核对界面/导入错误提示与路径。保留未定价候选时确认可保存；保存草稿/校验/导出导入往返保留候选顺序与缺失 `price`，模式角色只绑定一个别名，界面不提供跨别名备选。
   - **配额回退顺序**：为测试别名配置 2–3 个不同路由的候选并绑定到测试角色的主/执行/助手/审阅槽位，核对 `relay_status` 或界面摘要中的候选顺序（不输出凭据）。用本地测试快照达到 5 小时/7 天阈值，确认阈值路径从当前受保护 Magpie Codex 候选向后选择第一个已注册且不属于受保护 Magpie Codex 的候选；用明确的 `QUOTA` / `ACCOUNT_QUOTA` 错误确认按同一别名候选链向后轮转（未定价后续候选仍可用，不回头重试已过候选）。若别名配置多个候选，链耗尽时保持原模型，不隐式回落固定 DeepSeek；旧简写或仅 1 个候选时仍按上一步的固定 DeepSeek 兜底。`RATE_LIMIT`、已中止请求与旧提供商错误不触发；`relay-worker` / `relay-critic` 经父模式绑定的 executor/helper/reviewer 目标别名取得各自候选链，模式角色不能跨别名挑备选。关闭配额守卫或使守卫设置存储不可写时不自动切换；存储不可写时保存会被拒绝，仅保持只读诊断。以上使用本地测试快照/夹具验证，不改真实 Magpie 文件、不使用真实密钥。
6. 如安装的构建包含成本护栏与成本调度：
   - **固定护栏与早压缩默认**：核对受管子代理每个最多 200 个模型步（第 201 步在模型请求前被拒绝），同一父会话对同一 prompt 在 10 分钟内去重（仅归一化首尾/连续空白，保留大小写），同一父会话同时运行或提交的子代理最多 3 个；确认拒绝、失败或结果不明确的委派不写入去重记录。核对每个接力预设包含早压缩/裁剪固定值：`thresholdRatio 0.22`、`headroomTokens 32768`、`retainRatio 0.10`、`maxTokens 8192`，工具结果 `thresholdChars 4096`、`headChars 2048`、`tailChars 512`，并有成本纪律规则。上述固定默认不在 UI 或导入 JSON 中提供调整项。
   - **成本调度配置与预览**：确认“成本调度”页只编辑 `enabled`、时区、峰时工作日/窗口/倍率/跳过日期与 `roleTiers`，不再出现全局候选字段；首次启用生成默认设置（`enabled: true`、`Asia/Shanghai`、周一至周五 09:00–12:00 与 14:00–18:00、倍率 2、角色最低档位 executor 3 / helper 1，无全局候选）。候选的档位、有效单价、峰时计价与排序位于“模型别名”候选编辑器；核对静态预览聚合配置中各模式绑定别名的候选并展示各角色最低有效价（同价按候选声明顺序，缺少 `price` 的候选不参与），并明确实际新建代理/子代理只在自己绑定的别名内选择、不跨别名或跨角色，且不读取真实账单；检查非法时区、时间、跨午夜/逆序窗口、越界档位、负价、重复候选路由及旧 `costScheduler.candidates` 会被校验拒绝。保存草稿、校验、保存并应用及导入/导出往返保留策略与候选顺序；关闭调度、无定价可用候选或未配置策略时保持当前模型。
   - **调度边界**：只在 `execute` 模式主代理（使用其绑定 primary 别名的候选，`executor` 档）和可解析父会话的 `relay-worker`（按父模式绑定的 executor/helper 目标别名取候选，分别用 `executor` / `helper` 档）生效；`lead` / `review` 主代理与 `relay-critic` 不调度；不跨别名或跨角色选择候选。新 agent 首次创建选最低有效价候选；之后仅在当前选择仍等于调度器 `lastManaged` 记录时，才在所属别名内随峰谷或策略变化重选（可双向跨峰谷）；手工切换或配额守卫回退后不抢回；选中的候选与当前选择相同时不重复触发切换。调度只影响后续步骤/新调用的路由，不读取真实账单，也不发出额外模型请求。以上用离线夹具或测试 Profile 验证，不使用真实凭据或真实 Magpie 文件。
7. **界面易用性、滚动与引导（beta.6）**：
   - **滚动与底部操作区**：在较矮或较窄窗口、长候选列表或长错误/确认信息下，确认内容区可独立滚动到最后一项且底部留白足够，底部操作区处于正常文档流、不会覆盖最后一项控件；信息很多时操作区自身可滚动。页签与三步进度提示在滚动时保持可达且不遮挡内容；切换页签后内容回到顶部。核对提示文案为“1 校验草稿 / 2 保存并应用 / 3 新会话选择接力预设”。
   - **模型别名默认选择与候选操作**：“模型与账号 → 模型别名”默认选中第一个模式的 executor 绑定别名（默认示例打开 `worker`；首个模式没有 executor 时回退首个模型别名）。候选标题显示“主模型”“备选 1”“备选 2”；非主候选有“设为主模型”，点击后移到首位并成为主模型；“添加备选”不克隆主候选的模型路由，只沿用提供商并把模型 ID 留空、自动聚焦且高亮（可从目录选择），新增后为档位 3、未定价、不启用峰时倍率；达到 3 个后禁用添加，每个别名至少保留 1 个。
   - **折叠成本字段与成本页 CTA**：每个候选的档位、有效单价、峰时计价位于默认折叠的“分时成本设置（可选）”中，摘要显示未设置或当前设置；留空价格仍可保存并作为备选/回退。成本调度关闭时页面只显示精简说明、三步引导、启用按钮和“前往配置 {alias} 候选”按钮，不显示峰时/预览详细控件；启用后显示策略与预览，成本页标题也有同一跳转按钮，可跳到对应模型别名并定位候选。核对候选成本字段与调度策略的保存、校验、应用及导入/导出往返不回归。
   - **成功文案**：校验通过并点击“保存并应用”后，成功提示应明确“已保存并应用，新会话生效：请新建会话并选择接力预设；已有会话保留原绑定。”（英文对应 `Takes effect in new sessions: start a new session and choose a relay preset; existing sessions keep their bindings.`）；不把草稿保存、仅校验或守卫设置保存误写成已应用。以上在测试 Profile 中手工核对，不以静态检查代替真实界面滚动与聚焦体验。
8. 只读角色拒绝写入/执行/派工；`execute` 在沙箱与审批内运行；首次请求的主模型绑定与阻止行为符合提示。实际工具/模型可用性以当前 DSH 注册和权限为准。
9. 停用/卸载释放本插件注册，但同 Profile 的 `storageDomain` 草稿、已应用、历史、独立的配额守卫设置（`_guard`）与 Token 用量/预算（`_usage`）保留；重新启用/安装会恢复最后明确应用过的版本与账本。若发生外部 `relay-*` 或 `relay_status` 冲突，插件不覆盖对方。旧 `dsh-ai-collab` 的守卫保持独立，不由本插件停用；更新后的旧版本为 5/5，早期版本可能 15%。
10. 只有测试预算明确允许时才点“测试连接”或真实模型请求：测试会发 `Reply OK.`（最多 32 个输出令牌），会计费且不包含会话内容；未执行真实调用时明确写“未做真实模型调用验证”。
11. **打开空白回归与严格渲染回归测试（beta.7）**：安装并启用后首次打开“模型协作中心”必须正常显示标题、页签、三步进度提示与默认草稿，不能空白或出现把属性对象当作 React child 的错误；本地源码请运行 `node verify.mjs`，确认严格渲染回归测试以真实已注册 Panel 加载并拒绝 plain-object children，同时核对初始渲染包含全部三步提示。不要删除或放宽该测试；测试通过不等于已完成真实界面手工验收，仍须在测试 Profile 中实际打开确认。
12. **共存提示、只读运行观察与护栏回归（beta.8）**：
   - **旧新插件共存提示**：在测试 Profile 保留旧 `dsh-ai-collab` 或模拟旧 `collab-*` 预设时，概览/运行诊断应显示“检测到旧协作插件仍在启用”和旧预设列表（`runtime.legacy = {detected, presets}` 只读提示）；核对新版校验、保存草稿、保存并应用不被阻塞，且不会停用、卸载、修改旧插件、旧预设、旧守卫或旧配置；用户需按提示在 DSH 插件页自行停用旧插件。旧新同时启用可能有两套入口或两个守卫，这是存量共存风险；提示不是新路由规则，也不代表旧插件已停用。
   - **仅内存的只读运行观察**：打开运行诊断，查看“实际路由决策” `telemetry.router`（`evaluated`/`changed`/`kept`/`unresolvedWorkers` 计数与最近记录；内存保留最近 20 条、界面最多 8 条，含时间、`preset`、`role`、`alias`、`from → to`）与“子代理预算统计” `telemetry.guard`（`limits` 与 `trackedChildren`/`pendingDelegations`/`budgetDenied`/`concurrencyDenied`/`duplicateDenied`）。确认这些只是请求次数与路由计数，不是 token/USD 预算、账单或审计账本；只在当前进程内存，不写 Profile、不上传，重载、重新应用或 DSH 重启后清零；核对不显示完整 prompt/会话全文，未决 worker 只提示、不会自动改绑。
   - **候选稳定行状态与父会话归一化**：在候选编辑器新增、删除、上移/下移或“设为主模型”后，确认每行焦点、折叠成本设置等状态始终跟随原候选（稳定 key 仅存在界面内存，不写入导出 JSON 或候选 schema）。另用本地夹具确认成本护栏接受字符串或对象 `{id}`/`{sessionId}` 的 `parentSession`，并发/等待统计与运行时父会话关联一致，阈值仍为 200 步、并发 3、去重 600000ms、pending 15000ms，归一化不会放行额外子代理。提示词纪律应体现先确认术语/验收、按当前证据核验事实、按需协作不空转、收到交付先实际核对；它只能降低风险，不能当作强制行为或真实模型 E2E 证据；真实模型 E2E 仍未完成，公开复盘与验证缺口见 `docs/RETROSPECTIVE.md`。

13. **配额守卫自动回升（beta.9，默认关闭）**：
    - 核对默认 `autoRestore: false`；默认状态或因未提交该字段的旧四字段设置保存后均不应自动回升。旧四字段客户端不会把此前已显式开启的 `autoRestore` 关掉；`autoRestore` 只接受布尔值，其余未知字段仍被拒绝。
    - 用本地测试快照触发一次由守卫自己把受保护 Magpie Codex 切到别名备选或固定兜底的降级；显式开启 `autoRestore` 后，确认**同一个**非 held `codex/*` 账号的 5 小时与 7 天剩余都严格高于阈值才算健康（不同账号拼接健康不算），更新时间优先 `quota.readAt`（字段存在但无效时不回退 `entry.at`），否则用 `entry.at`，须为带时区的 ISO 时间且在降级后、不过期/不超前。
    - 确认同一更新时间反复观察不算第二个新鲜样本；同一账号必须有两次不同的更新时间观察，且首次与最后一次新鲜观察跨至少 60 秒。轮询/status/运行中状态只累计恢复健康、不主动回升（超过阈值时仍可能触发降级）；只有下一次 `agent/pre-step` 才同步复核并切回一次，`lastRestore`/`pendingRestores` 随之更新。
    - 验证保护：手动或其他外部选择（含改走后改回原路由）、预设切换、候选链或成本策略变化、原 provider 消失、agent 释放/从列表移除、存储只读/不可用、超阈值或快照无效时不会回升；实际改变守卫设置会清空待恢复；重载/重启不保留待恢复状态。以上为手工核对项；beta.9 尚未安装或发布，尚未做安装后的在线验证。
14. **Token 用量账本与每受管 root 预算（beta.9）**：
    - `read` 快照包含 `usageLedger`：默认 `settings.maxTokens = 0`、`budget.enabled = false`、`budget.remaining = null`，仅观测不拦截；`storage` 为 `profile`、`retention` 显示 `maxRoots: 100`/`maxSessionsPerRoot: 32`、`cost: null`。非受管会话、孤儿或外来父链不计入；同一受管 root 的 main/worker/critic 用量汇总到同一 `usage` 与 `byRole`，另一个受管 root 只看到自己的汇总。确认诊断不含原始会话 id、模型/提供商或提示文本，模型只读工具不返回 `usageLedger`。
    - 用本地测试事件或真实记录的离线夹具核对 `TokenUsage` 分桶与 `totalTokens` 优先（差额计入 `unattributedTokens`，reasoning 不重复加）、同会话同 `turn`/`step` 后到结算替换、`llm/retry-started` 后重试累加、重复/旧 `seq` 不重复计；缺样本/无效样本只增加 `usage.missing` 并置 `usage.incomplete`，不伪造。
    - 用旧 `revision`、负值/小数/字符串/额外字段调用 `budgetSave` 应被拒绝且无写入；有效保存不改变接力配置的 `revision`/已应用状态，重新应用配置或重载插件后用量、预算与 `MODEL_RELAY_TOKEN_BUDGET` 拦截仍保留。设 `maxTokens > 0` 且某 root 已报告合计达到/超过上限时，该 root 的主代理、worker、critic 在下一次 pre-step 请求前被拒（`MODEL_RELAY_TOKEN_BUDGET`），另一受管 root 与非受管会话不受影响；调高或设 `0` 立即解除并保留观测。
    - 核对边界：预算只在下一次请求前检查，在途、并发已通过检查或等待用量到达的请求仍可能使实际总量超额；它不是实时硬上限或金额上限。用本地测试核对 100 个 root、每 root 32 个会话条目的最久未触碰淘汰：root 淘汰后旧会话恢复从空账本开始（原预算可能被绕过），会话淘汰置 `trimmed: true` 且重放去重不保证。存储不可用时仅内存观测、不能保存预算、重启不保留；不记录费用、不按相对 `price` 折算金额。
15. **成本调度手动保护与换档回归（beta.9）**：
    - 核对新建受管 execute/executor/helper 首次按有效价选择后，峰谷或已应用策略变化仍可在绑定别名内重选；但手动改选其他模型、或外部改走后再改回旧路由，调度器都不再抢回。配额守卫写入的降级/回升不被调度器夺回；恢复（resume）、清理或压缩后加载的会话保留其持久选择，不因加载被重新调度。`price` 是相对权重而非金额，成本策略变化使待恢复的自动回升失效。
16. **等待与唤醒提示（beta.9）**：
    - 在测试 Profile 或编译结果中核对 `relay-quality` / `relay-fast` 的提示包含“等待与唤醒”：优先直接结束当前轮次等待运行时自动投递并唤醒空闲父代理（仅父代理在线）；不要用 `list_agents`、短 `wait_agent` 或 sleep 反复轮询；仅在必须同轮/同工具调用收齐结果时单次调用长 `wait_agent`（`timeout_ms` 10000–3600000 整数）；`{timedOut:false}` 后立即结束等待与代码执行；明确 `wait_agent` 只返回是否超时、不返回正文也不消费输入、不能据此宣称成功；超时或未自动递送时改用一次长阻塞并核对 `list_agents`、实际工具记录与交付物。review/worker/critic 提示不含 `wait_agent` 或等待子代理完成的教导。提示词约定不等于真实 E2E 或强制行为。
    - 只读运行诊断时 `telemetry` 仍仅内存且不含 Token 用量；`usageLedger` 是独立持久账本，二者不要混写为账单或审计日志。若确已获得经授权的保存记录，可用第“离线会话记录检查”节的 `tools/check-relay-e2e.mjs` 实际用法离线核对；离线核对不等同于安装后的在线验证，beta.10 验收状态见文首。
17. **接力主对话的 @ 引用候选过滤（beta.10，已完成本机只读安装验证，其余手工项待验收）**：
    - 在一次性测试 Profile 中安装并应用 beta.10 后，新建接力主模式会话（如 `relay-quality` / `relay-fast` / `relay-review` / 自定义受管主模式），打开 `@` 引用候选列表：直接子代理、嵌套子代理以及其他会话的子代理会话均应隐藏；普通用户会话（即使带 `parentSession`）仍可见，顺序、查询过滤、自身排除和候选上限不变。代码路径为 `lib/reference-filter.js` 的 process-local `sessionReferenceResolver.listCandidates` 包装，覆盖 `Remote('candidates')` → `remoteExportCandidates` 动态调用 `this.listCandidates` 的路径。
    - 核对范围与失败处理：普通非接力会话、内部 `relay-worker` / `relay-critic` 与未托管预设的候选列表保持原样；来源查询失败（服务缺失、抛错、拒绝、返回异常）应 fail-open 返回原候选，真实候选错误与取消不被吞掉。停用/卸载插件或服务被替换后，应恢复原 `listCandidates`；重复安装/释放幂等且不重复包装。
    - 核对边界：本功能仅改进程内候选列表，不删除或修改任何会话；手动输入 mention、拖拽引用、已有引用以及 `prepare` 内容不被本实现阻止或改写，**不是权限隔离**。它依赖 DSH `0.3.0-rc.3` 的 `sessionReferenceResolver`、`sessionQuery` 与 gateway 结构，DSH 升级后需重新验证。本地 `test/reference-filter.test.mjs`（10 个顶层测试、含子测试 27 个通过）+ `test/host.test.mjs`（19 段通过）与 `verify.mjs` 探针只是离线证据。2026-12-17 已在本机 Desktop profile 完成本地安装并应用 beta.10（官方插件管理返回 `application: applied`）与真实 UI 的只读核对：新建会话选择预设“接力 · 质量协作”，预设下拉只显示内置模式与新版接力预设；空输入框仅键入 `@` 后引用菜单分组为“文件与文件夹”“对话”“插件”，未出现“子智能体”会话分组，也未出现 `origin=subagent` 会话候选（菜单 50 条对话候选均对应非 subagent 根会话；磁盘上 241 个 `origin=subagent` 会话中有标题者无一出现），文件引用与普通根会话仍可见；“插件”分组仍列出已安装插件入口。验证后已清空输入并退出草稿，未发送消息、未发起模型请求。真实模型 E2E、其他预设（非接力/worker/critic）的原列表、fail-open 与恢复原方法等上述手工项仍未验证/未通过，不能写成已验收。

## 建仓、首次发布与后续同步

### 首次发布脚本（仅用于历史性的 beta.1）

`tools/publish.ps1` 是 Windows 上的 PowerShell 发布助手，需要时用 `pwsh`（PowerShell 7）调用。它保留的是首次建仓并发布 `1.0.0-beta.1` 时的流程与硬编码常量（`Version=1.0.0-beta.1`、`Tag=v1.0.0-beta.1`），**仅供首次发布 beta.1 使用，不适用于 beta.2、beta.3、beta.4、beta.5、beta.6、beta.7、beta.8、beta.9、beta.10 及后续版本；本次升级不修改该脚本。** 不要求为了 beta.2、beta.3、beta.4、beta.5、beta.6、beta.7、beta.8、beta.9、beta.10 绕过它或改写它的判定，后续版本使用下一节的显式 Git 步骤。

它默认仅做本地只读预检；`-Publish` 才可能修改远程：仅当目标仓库尚不存在时，才在当前 `gh` 登录的个人账号下创建公开仓库，并推送 `main` 与标签；若已存在，只读检查并仅按允许条件补推。它不替代本地验证，也不使用 npm 发布。脚本**不**执行 `git init`、提交或打标签；它要求独立 Git 仓库根（不是父仓库子目录）、当前分支为 `main` 且 `main` 指向 HEAD、本地标签 `v1.0.0-beta.1` 已存在且解引用后指向 HEAD、工作区与索引干净（含未跟踪文件）、`package.json` 为 `dsh-model-relay@1.0.0-beta.1` / MIT / `private: true`、`LICENSE` 为 MIT、`release.yml` 在 `v*` 标签推送时触发，以及 `node verify.mjs` 退出码 0 且验证后工作区、HEAD、标签未变。

| 参数 | 实际行为（仅首次 beta.1） |
| --- | --- |
| 默认（无参数） | 仅本地只读预检与依赖诊断：不联网、不调用 `gh` 登录/API、不改 Git 或远端；执行仓库/分支/标签/干净度/`node verify.mjs` 等检查。 |
| `-DryRun` | 严格离线：同一本地只读预检并打印完整发布计划；不调用 `gh` 认证/API、不访问网络、不改 Git 或远端。 |
| `-InspectRemote` | 先做本地只读预检，再经 `gh` 自身认证只读查询当前登录名、目标仓库状态与远程计划；不创建、不推送、不改本地或远端。 |
| `-Publish` | 交互确认后发布；确认后再次只读复核本地仓库、登录账号与远端。需要 `gh` 在 PATH 中、已登录且 `git` 可用。 |
| `-Publish -Yes` | 仅与 `-Publish` 联用：表示用户已由调用入口明确确认，跳过脚本内确认；单独 `-Yes` 报错且不发布。 |
| `-SelfTest` / `-SyntaxCheck` / `-Help` | 分别为临时目录离线夹具自检（不访问真实 GitHub 或真实仓库）、PowerShell AST 语法检查、帮助。 |

发布模式开关 `-DryRun`、`-InspectRemote`、`-Publish`、`-SelfTest`、`-SyntaxCheck` 互斥，一次只能指定一个。默认预检和 `-DryRun` 不要求 `gh` 已安装或登录；`-InspectRemote`/`-Publish` 则要求 PATH 中有已登录的 `gh.exe`，缺失时以退出码 3 停止，未登录时提示由本人登录。

**首次脚本的远程边界：不适用于 beta.2、beta.3、beta.4、beta.5、beta.6、beta.7、beta.8、beta.9、beta.10 更新。** 它只允许远程为空，或只含 `main` 与指定标签且都指向本地 HEAD；其他分支或标签、不同提交、私有仓库、错误或非唯一的 `origin`、本地 Git URL 重写规则等一律拒绝，也不会删除、改名、改可见性或强推。对已经发布 beta.1 的仓库，远程存在历史 `v1.0.0-beta.1` 等标签且 `main` 需要快进到新版本提交，因此该脚本会拒绝继续；这是其只读、不覆盖设计的边界。不要为使用它而删除历史标签、改写 beta.1 或强推 `main`。

### 后续版本（v1.0.0-beta.2 起）：先 main，再 tag

后续 beta 版本**不使用** `tools/publish.ps1`。在改动已由维护者审阅并提交到本地 `main`、本地验证全部通过后，按以下顺序显式同步到 GitHub；不要使用 `--force`、`--force-with-lease`、`--tags` 或 `--mirror`，不要删除、移动或覆盖已有的 `v1.0.0-beta.1`、`v1.0.0-beta.2`、`v1.0.0-beta.3`、`v1.0.0-beta.4`、`v1.0.0-beta.5`、`v1.0.0-beta.6`、`v1.0.0-beta.7`、`v1.0.0-beta.8` 标签、Release 或资产。所有命令在仓库根目录执行，只使用能验证 TLS 的规范 HTTPS `origin`。
后续 beta 版本**不使用** `tools/publish.ps1`。在改动已由维护者审阅并提交到本地 `main`、本地验证全部通过后，按以下顺序显式同步到 GitHub；不要使用 `--force`、`--force-with-lease`、`--tags` 或 `--mirror`，不要删除、移动或覆盖已有的 `v1.0.0-beta.1`、`v1.0.0-beta.2`、`v1.0.0-beta.3`、`v1.0.0-beta.4`、`v1.0.0-beta.5`、`v1.0.0-beta.6`、`v1.0.0-beta.7`、`v1.0.0-beta.8` 标签、Release 或资产。上一本地候选 `v1.0.0-beta.9` 未发布；只保留其本地记录与 `dist/` 产物，不要为它创建标签或 Release，也不要假定已有对应标签或下载资产。所有命令在仓库根目录执行，只使用能验证 TLS 的规范 HTTPS `origin`。

1. **确认本地提交、历史标签与远程地址。**

```sh
git status --short --branch
git log --oneline --decorate -5
git tag --list 'v1.0.0-beta.*'
git rev-parse HEAD
git rev-parse 'v1.0.0-beta.1^{commit}'
git rev-parse 'v1.0.0-beta.2^{commit}'
git rev-parse 'v1.0.0-beta.3^{commit}'
git rev-parse 'v1.0.0-beta.4^{commit}'
git rev-parse 'v1.0.0-beta.5^{commit}'
git rev-parse 'v1.0.0-beta.6^{commit}'
git rev-parse 'v1.0.0-beta.7^{commit}'
git rev-parse 'v1.0.0-beta.8^{commit}'
git remote get-url origin
git remote get-url --push origin
```

`main` 必须保留 `v1.0.0-beta.1`、`v1.0.0-beta.2`、`v1.0.0-beta.3`、`v1.0.0-beta.4`、`v1.0.0-beta.5`、`v1.0.0-beta.6`、`v1.0.0-beta.7`、`v1.0.0-beta.8` 的历史且是 `v1.0.0-beta.8` 的后续提交（不走强推）；`origin` 的 fetch/push 地址必须都是 `https://github.com/3jsos/dsh-model-relay.git`（可带 `.git` 后缀）。如需确认远端现状，可只读运行 `git ls-remote --heads --tags origin`，确认历史 `v1.0.0-beta.1`、`v1.0.0-beta.2`、`v1.0.0-beta.3`、`v1.0.0-beta.4`、`v1.0.0-beta.5`、`v1.0.0-beta.6`、`v1.0.0-beta.7`、`v1.0.0-beta.8` 仍在且 `main` 可快进；不要为了更新删除或移动旧标签。若本地任一历史标签不指向原发布提交、`main` 与远程分叉或 `origin` 不符合预期，停止并核对。

2. **先推送 `main`。**

```sh
git push origin refs/heads/main:refs/heads/main
```

用显式 refspec 仅推送 `main`，不要添加 `--tags` 或 `--follow-tags`。如果远程拒绝（例如 non-fast-forward）、认证失败或出现 TLS 错误，停止并修复原因；不要强推，不要关闭 TLS 校验，也不要改用跳过证书验证的方式重试。推送成功后，在 GitHub Actions 等待 `check.yml` 在该 `main` 提交上成功，再执行下一步；在 `check.yml` 成功前，不要创建或推送 `v1.0.0-beta.10` 标签。

3. **再创建并推送新标签（仅核对后）。**

```sh
git tag v1.0.0-beta.10
git rev-parse 'v1.0.0-beta.10^{commit}'
git rev-parse HEAD
git push origin refs/tags/v1.0.0-beta.10:refs/tags/v1.0.0-beta.10
```

上面的 `git tag v1.0.0-beta.10` 仅在本地尚不存在 `v1.0.0-beta.10` 时执行；若已存在，必须先确认它解引用后指向当前 `HEAD`，否则停止，绝不移动标签。只单独推送这一个新标签 `v1.0.0-beta.10`，不推送其他标签，不修改 `v1.0.0-beta.1`、`v1.0.0-beta.2`、`v1.0.0-beta.3`、`v1.0.0-beta.4`、`v1.0.0-beta.5`、`v1.0.0-beta.6`、`v1.0.0-beta.7`、`v1.0.0-beta.8`。先 `main` 后标签保证主分支检查先行通过；标签推送（而非本地打标签本身）才触发 `release.yml`。`v1.0.0-beta.9` 是前次未发布的本地候选，本流程不创建或推送它，也不把它写成已存在标签。

4. **成功后核对，并保留 beta.1、beta.2、beta.3、beta.4、beta.5、beta.6、beta.7、beta.8。** 按下一节确认 `v1.0.0-beta.10` 为预发布且 `.tgz`/`.sha256` 两个资产齐全、匹配，同时确认历史 `v1.0.0-beta.1`、`v1.0.0-beta.2`、`v1.0.0-beta.3`、`v1.0.0-beta.4`、`v1.0.0-beta.5`、`v1.0.0-beta.6`、`v1.0.0-beta.7`、`v1.0.0-beta.8` 的 Release、资产与标签仍在。`v1.0.0-beta.9` 是未发布的本地候选，不列为已发布 Release 核对项，保留其本地记录与 dist 产物即可。

## 严格 TLS 校验

建仓、推送、抓取依赖和上传资产全程必须验证 HTTPS 证书与主机名：

- 不得设置 `NODE_TLS_REJECT_UNAUTHORIZED=0`、`GIT_SSL_NO_VERIFY=true`，不得对 `npm`/`pnpm` 设 `strict-ssl=false` 或使用跳过证书校验的参数；也不要通过忽略 `gh` 的 TLS 错误来继续。
- CI 与常规本机使用系统信任库。必须在企业代理或自签 CA 后工作时，只把已验证的 CA 证书安装到系统信任库，或通过工具支持的显式 CA 配置（如 `NODE_EXTRA_CA_CERTS` 指向 CA 证书、`npm_config_cafile`、Git 的 `http.sslCAInfo`）信任它；保留主机名和有效期校验，不把私钥或客户端证书提交到仓库。
- 任一步报告证书、主机名或代理 TLS 错误时应停止发布，修复信任链或网络后再试；不要关闭校验，也不要在失败后用另一套跳过校验的命令重试。发布脚本不关闭 TLS、不修改系统或全局 Git 配置；检测到本地 URL 重写规则即停止，TLS 失败只给修复建议，不提供跳过参数。

## 发布后核验与失败处理

```sh
gh run list --workflow check.yml --branch main --limit 3
gh run list --workflow release.yml
gh release view v1.0.0-beta.10 --json isPrerelease,assets,url,tagName
gh release view v1.0.0-beta.8 --json isPrerelease,assets,url,tagName
gh release view v1.0.0-beta.7 --json isPrerelease,assets,url,tagName
gh release view v1.0.0-beta.6 --json isPrerelease,assets,url,tagName
gh release view v1.0.0-beta.5 --json isPrerelease,assets,url,tagName
gh release view v1.0.0-beta.4 --json isPrerelease,assets,url,tagName
gh release view v1.0.0-beta.3 --json isPrerelease,assets,url,tagName
gh release view v1.0.0-beta.2 --json isPrerelease,assets,url,tagName
gh release view v1.0.0-beta.1 --json isPrerelease,assets,url,tagName
```

发布后应确认 beta.10 的 Release 标为 prerelease，资产为 `dsh-model-relay-1.0.0-beta.10.tgz` 与 `dsh-model-relay-1.0.0-beta.10.tgz.sha256`；历史 beta.1、beta.2、beta.3、beta.4、beta.5、beta.6、beta.7、beta.8 的 Release、资产和标签仍保留。beta.9 是前次未发布的本地候选，仅保留其本地记录与 `dist/` 产物，不声称已有对应 Release；beta.10 的 GitHub 发布由标签 `v1.0.0-beta.10` 的 Release 工作流生成，发布状态与资产以 GitHub Releases 页面为准，未发布到 npm。下载 beta.10 资产后按上面的方法核对 SHA-256，再在 DSH 中按 README 的压缩包路径安装验证。SHA-256 只用于完整性与该资产一致性的核对，不是独立签名或来源证明。

若 `main` 已推送但新标签推送失败：先只读核对远程标签状态，不要移动、删除或覆盖任何已有标签；若新标签尚未到达远程，可在修复原因后重新只推送该新标签；若标签已存在但指向其他提交，停止并核对。若标签已推送而 Release 工作流失败：不要在 GitHub 上强行覆盖该标签、Release 或资产；查看失败步骤，修复本地后提升版本（例如新的 beta 标签），同步更新 `package.json`、`CHANGELOG.md` 与本指南，重跑本地验证后再按“先 main 再 tag”发布新版本。需要新版本时不要复用或改写已推送标签对应的资产；`v1.0.0-beta.1`、`v1.0.0-beta.2`、`v1.0.0-beta.3`、`v1.0.0-beta.4`、`v1.0.0-beta.5`、`v1.0.0-beta.6`、`v1.0.0-beta.7`、`v1.0.0-beta.8` 始终作为历史保留。若维护者判断需要删除错误的 GitHub Release/标签，那属于带审计的人工 GitHub 操作，不是发布脚本或失败重试的自动行为。
