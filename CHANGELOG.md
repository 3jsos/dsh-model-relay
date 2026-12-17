# Changelog

本项目的版本号和变更记录遵循 [Semantic Versioning](https://semver.org/) 与 [Keep a Changelog](https://keepachangelog.com/) 的约定。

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
