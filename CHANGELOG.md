# Changelog

本项目的版本号和变更记录遵循 [Semantic Versioning](https://semver.org/) 与 [Keep a Changelog](https://keepachangelog.com/) 的约定。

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
