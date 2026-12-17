# 发行指南

适用于 `dsh-model-relay` 的 `v1.0.0-beta.1`：MIT、GitHub 个人公开仓库 `dsh-model-relay`。文档中的仓库地址写作 `https://github.com/<OWNER>/dsh-model-relay`，其中 `<OWNER>` 是通用占位符，复制时换成实际 GitHub 账号即可；实际发布账号由已认证的 `gh` 会话确定。本版本是预发布，**不发布 npm**。本指南描述可复现的发行流程，不代表仓库已创建、标签已推送、CI 已通过或 Release 资产已发布；这些以 GitHub 实际结果为准。

## 版本、标签与资产

- `package.json` 的 `version` 为 `1.0.0-beta.1`，`private: true` 阻止 npm 发布，许可证为 MIT。
- 发布标签固定为 `v1.0.0-beta.1`；打包预检要求标签等于 `v` 加包版本，`verify.mjs` 要求 `CHANGELOG.md` 包含对应版本条目。
- 标签 `v1.0.0-beta.1` 的工作流成功后，GitHub Release 应附上 `dsh-model-relay-1.0.0-beta.1.tgz` 与 `dsh-model-relay-1.0.0-beta.1.tgz.sha256`。标签含连字符，发布脚本自动把该 Release 标为预发布。
- 文档中的 `<OWNER>`、`<40位完整提交哈希>` 等尖括号内容是供复制时替换的占位符；发布脚本不要求先改写文档、追加提交或重新打标签，实际发布账号由 `gh` 认证结果确定。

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
node tools/package.mjs --out dist
npm pack --ignore-scripts --pack-destination dist
node tools/package.mjs --sha256 --out dist
```

- `node build.mjs --check` 与 `git diff --exit-code -- client.js` 确认提交的 `client.js` 与 `panel.js`、`panel.css`、`register.mjs` 的确定性构建一致。`verify.mjs` 包含清单、零依赖、隐私/路径扫描和 Node 内置测试；离线、不调用模型、不安装插件、不改 Profile。
- `tools/package.mjs --out dist` 只做包清单/许可/标签/输入预检；`npm pack --ignore-scripts` 只生成归档，不运行生命周期脚本、不发布；`--sha256` 检查 gzip 完整性并把校验和写入同目录 `.sha256`。归档应只含 `package.json` 的 `files` 所列入口与资源（`index.js`、`lib/`、`client.js`、`locale/`、`icon.svg`、cordis 补丁、README、LICENSE、示例、技能、CLI），不含 `tools/`、`dist/`、`.relay-backups/`、凭据或本机路径。
- `dist/`、`.relay-backups/` 和本地产物已被忽略，不要提交；不要用 `npm publish`。检查 `git status`/`git diff`，确认待发布提交只包含预期变更。
- 验证 `.sha256` 与归档一致：Linux 用 `sha256sum -c dsh-model-relay-1.0.0-beta.1.tgz.sha256`；Windows PowerShell 比较 `Get-FileHash .\dsh-model-relay-1.0.0-beta.1.tgz -Algorithm SHA256` 的小写十六进制与 `.sha256` 首列。

### 可选的离线本机环境检查

`tools/check-desktop.ps1` / `tools/check-desktop.cjs` 是可选的 **Windows 本机 DSH Desktop 离线检查**，不属于 CI，不是发布前置，也不进入 npm/Release 资产。它在 DSH 提供的 pwsh 环境运行（使用 `DSH_NODE_EXECUTABLE`、`DSH_INSTALL_DIR`，不回退到 PATH 中的普通 Node）：

```powershell
pwsh -NoProfile -File tools/check-desktop.ps1 [-Config <relay.json>] [-Json]
```

它通过 Desktop 的 Electron-as-Node 与安装包原生解析器，核对仓库的 cordis 补丁、编译后的接力预设和嵌套工具声明，并在隔离的临时存储根上验证 `lib/store.js` 的 `storageDomain` 打开/读写/关闭/重开契约；不联网、不访问真实 Profile、不请求模型、不激活 Host、不启动服务，临时目录用后清理。它只在已准备好的桌面环境提供额外本机证据，不能替代上面的可复现检查、CI 或真实调用验证；缺少该环境时跳过，不写成“已通过”。
### DSH 内手工验收（建议在一次性测试 Profile 中做）

自动检查之外，发布前应由维护者在受支持的 DSH 测试 Profile 中确认关键路径；未实测的项目在发布说明中标注未验证，不写成成功。

1. 本地目录安装并启用后，侧栏出现“模型协作中心”；首次打开没有已应用的接力预设，默认示例只是草稿。
2. 未修正示例提供商/模型前校验会报问题；改为实际可用的提供商、模型 ID 与受支持推理强度后通过校验。“保存草稿”在刷新后保留但不注册预设；“保存并应用”后新会话才可选接力预设，已有会话保留原绑定。
3. 导入旧 v1 JSON 只生成草稿预览，凭据被拒绝；仅通过校验且未再改动的草稿可导出；历史撤销、运行诊断和 `/relay_status` 与界面结果一致。
4. 只读角色拒绝写入/执行/派工；`execute` 在沙箱与审批内运行；首次请求的主模型绑定与阻止行为符合提示。实际工具/模型可用性以当前 DSH 注册和权限为准。
5. 停用/卸载释放本插件注册，但同 Profile 的 `storageDomain` 草稿、已应用和历史保留；重新启用/安装会恢复最后明确应用过的版本。若发生外部 `relay-*` 或 `relay_status` 冲突，插件不覆盖对方。
6. 只有测试预算明确允许时才点“测试连接”或真实模型请求：测试会发 `Reply OK.`（最多 32 个输出令牌），会计费且不包含会话内容；未执行真实调用时明确写“未做真实模型调用验证”。

## 建仓与执行发布

`tools/publish.ps1` 是 Windows 上的 PowerShell 发布助手，下面的命令均用 `pwsh`（PowerShell 7）调用。它默认仅做本地只读预检；`-Publish` 才可能修改远程：仅当目标仓库尚不存在时，才在当前 `gh` 登录的个人账号下创建公开仓库，并推送 `main` 与标签；若已存在，只读检查并仅按允许条件补推。它不替代上面的本地验证，也不使用 npm 发布。

**前置条件**：脚本**不**执行 `git init`、提交、打标签，也不调用 `gh repo create`。脚本从自身位置定位仓库根，要求：它是独立 Git 仓库根（不是父仓库子目录）；当前分支为 `main`，且 `main` 指向 HEAD；本地标签 `v1.0.0-beta.1` 已存在、解引用后指向 HEAD；工作区与索引干净（含未跟踪文件）；`package.json` 为 `dsh-model-relay@1.0.0-beta.1`、MIT、`private: true`；`LICENSE` 为 MIT；`release.yml` 在 `v*` 标签推送时触发；`node verify.mjs` 退出码 0 且验证后工作区、HEAD、标签未变。标签推送（而非本地打标签本身）才会触发 Release 工作流。

| 参数 | 实际行为 |
| --- | --- |
| 默认（无参数） | 仅本地只读预检与依赖诊断：不联网、不调用 `gh` 登录/API、不改 Git 或远端；执行仓库/分支/标签/干净度/`node verify.mjs` 等检查。 |
| `-DryRun` | 严格离线：同一本地只读预检并打印完整发布计划；不调用 `gh` 认证/API、不访问网络、不改 Git 或远端。 |
| `-InspectRemote` | 先做本地只读预检，再经 `gh` 自身认证只读查询当前登录名、目标仓库状态与远程计划；不创建、不推送、不改本地或远端。 |
| `-Publish` | 交互确认后发布。先只读预检并显示登录名、公开目标与计划，再要求输入大写 `PUBLISH`；确认后再次只读复核本地仓库、登录账号与远端，通过后才执行。需要 `gh` 在 PATH 中、已登录且 `git` 可用。 |
| `-Publish -Yes` | 仅与 `-Publish` 联用：表示用户已由调用入口明确确认，跳过脚本内确认；单独 `-Yes` 报错且不发布。 |
| `-SelfTest` / `-SyntaxCheck` / `-Help` | 分别为临时目录离线夹具自检（真实 git/node，不访问真实 GitHub 或真实仓库）、PowerShell AST 语法检查（不访问仓库/网络）、帮助。 |

发布模式开关 `-DryRun`、`-InspectRemote`、`-Publish`、`-SelfTest`、`-SyntaxCheck` 互斥，一次只能指定一个。

默认预检和 `-DryRun` 不要求 `gh` 已安装或登录；缺少 `gh` 只提示，不算本地预检失败。成功退出码 0 只表示本地前置、Git/Node（以及 `verify.mjs`）通过，不代表远程可发布。`-InspectRemote`/`-Publish` 则要求 PATH 中有已登录的 `gh.exe`，缺失时以退出码 3 停止并给出安装指引，未登录时提示由本人登录。

1. 离线预检：`pwsh -NoProfile -File ./tools/publish.ps1`（或加 `-DryRun` 查看计划）；按输出修正到通过。预检不要求先设置 GitHub 账号或改文档占位符。准备远程操作时，确认 PATH 中有已登录的 `gh.exe`（可用 `gh auth status -h github.com` 核对）；登录只由本人完成，凭据留在 `gh` 的安全存储，不写进仓库或参数。
2. 需要确认远端现状时运行 `pwsh -NoProfile -File ./tools/publish.ps1 -InspectRemote`；它只读，不创建、不推送，也不修改本地仓库或远端。
3. 明确要发布时运行 `pwsh -NoProfile -File ./tools/publish.ps1 -Publish`，核对显示的登录名与公开目标并输入大写 `PUBLISH` 确认。若目标尚不存在，助手以当前已认证的个人账号调用 GitHub API 创建**公开**仓库 `dsh-model-relay`（`POST user/repos`，`private=false`），不初始化 README；若已存在，仅按下一段允许条件继续。它用显式规范 HTTPS URL 仅推送 `refs/heads/main` 与 `refs/tags/v1.0.0-beta.1`，不推送其他引用，不使用强推，不设置 upstream。若原有 `origin` 存在，它必须唯一且 fetch/push 都是当前登录名的规范 HTTPS 地址，否则在任何创建或推送前拒绝；仅在最终核对成功后（原本没有 `origin` 时）添加规范 `origin`。
4. 在 GitHub Actions 查看 Release 工作流成功，确认 Release 为预发布且 `.tgz`、`.sha256` 两个资产齐全并匹配；确认仓库可见性和 MIT 许可证。已运行命令的实际输出与 Release 状态才算发布证据。

**已有远程与失败处理（不覆盖）**：已有同名仓库必须是当前已验证登录名所有、公开、非 fork/归档/禁用/镜像，且当前账号有推送权限；引用状态只允许空仓库，或只含 `main` 与指定标签且都指向本地 HEAD（只缺标签时可补推；两者均已存在时不再推送）。其他分支或标签、不同提交、私有仓库、错误或非唯一的 `origin`、本地 Git URL 重写规则等一律拒绝；不能确认时也会拒绝。脚本不删除、不改名、不改可见性、不修改已有 remote、不覆盖远程引用、不提供强推路径；确认后若登录账号或远端状态变化也会再次拒绝。若标签已推送但工作流失败，优先提升版本并发布新的 beta 标签（同步更新版本、CHANGELOG 与资产名），而不是移动旧标签；重跑前先用 `-InspectRemote` 核对状态。已有 `main` 和标签、无需推送时不会产生新的标签推送事件，因此不会重新触发 Release 工作流。删除或改写错误的 GitHub Release/标签只能由维护者人工在 GitHub 处理，不是脚本或重试的自动行为。

## 严格 TLS 校验

建仓、推送、抓取依赖和上传资产全程必须验证 HTTPS 证书与主机名：

- 不得设置 `NODE_TLS_REJECT_UNAUTHORIZED=0`、`GIT_SSL_NO_VERIFY=true`，不得对 `npm`/`pnpm` 设 `strict-ssl=false` 或使用跳过证书校验的参数；也不要通过忽略 `gh` 的 TLS 错误来继续。
- CI 与常规本机使用系统信任库。必须在企业代理或自签 CA 后工作时，只把已验证的 CA 证书安装到系统信任库，或通过工具支持的显式 CA 配置（如 `NODE_EXTRA_CA_CERTS` 指向 CA 证书、`npm_config_cafile`、Git 的 `http.sslCAInfo`）信任它；保留主机名和有效期校验，不把私钥或客户端证书提交到仓库。
- 任一步报告证书、主机名或代理 TLS 错误时应停止发布，修复信任链或网络后再试；不要关闭校验，也不要在失败后用另一套跳过校验的命令重试。`publish.ps1` 不关闭 TLS、不修改系统或全局 Git 配置；检测到本地 URL 重写规则即停止，TLS 失败只给修复建议，不提供跳过参数。

## 发布后核验与失败处理

```sh
gh run list --workflow release.yml
gh release view v1.0.0-beta.1 --json isPrerelease,assets,url
```

确认 Release 标为 prerelease，资产为 `dsh-model-relay-1.0.0-beta.1.tgz` 与 `.sha256`；下载后按上面的方法核对 SHA-256，再在 DSH 中按 README 的压缩包路径安装验证。SHA-256 只用于完整性与该资产一致性的核对，不是独立签名或来源证明。

若仓库已建立但工作流失败，不要在 GitHub 上强行覆盖：查看失败步骤，修复本地后按“远程失败不覆盖”处理。需要新版本时先修改 `package.json` 版本、`CHANGELOG.md`、重跑本地验证与预检，再用新的标签发布；不要复用或改写已推送标签对应的资产。若维护者判断需要删除错误的 GitHub Release/标签，那属于带审计的人工 GitHub 操作，不是本发布脚本或失败重试的自动行为。
