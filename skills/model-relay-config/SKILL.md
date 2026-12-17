---
name: model-relay-config
description: 仅当用户明确要求编辑、校验、绑定或回滚 Model Relay 的导入/导出 JSON 配置时使用。用于离线 JSON 操作和说明在模型协作中心手动导入、预览、应用的流程；不安装或自动应用插件，不修改 DSH Profile，不读取或写入 API 密钥，不联网、不上传。
---

# Model Relay 离线配置

这是 dsh-model-relay 的可选配套技能，独立于协作模式和模型路由使用。只在用户明确要求处理 Model Relay 的导入/导出 JSON 时遵循本技能；不要因为普通编程、部署插件或切换模型而自动加载或执行它。它只帮助编辑、校验、回滚本地 JSON，**不执行部署或自动应用**。

## 边界（必须遵守）

- 只操作用户指定或明确同意的本地 JSON 配置文件；不要扫描或改动真实 DSH Profile、`.dsh` 配置、已安装插件目录或无关文件。
- 不安装、更新、启用、停用或重载插件，不调用插件管理/部署/导入/应用工具，不重启应用，不执行仓库里的插件代码。
- 不联网、不上传、不发布、不提交 Git；不索要、读取、输出或保存 API 私钥、令牌、Cookie、Authorization、密码或其他凭据。
- **不允许把 API 私钥、密钥、令牌或带凭据的 URL 放进 JSON。** 凭据由 DSH 的凭据存储单独管理；只编辑 provider/model/effort、模式与角色绑定等公开配置字段。
- 不根据默认示例、模型名称或猜测编造用户实际可用的 provider、model 或权限；信息不足时先问。
- 加载技能本身不授权安装、应用或修改 Profile。无论当前工具有什么能力，本技能的生效步骤都停在“请用户在模型协作中心手动导入、预览并应用”。

## 定位 CLI

本技能随 dsh-model-relay 插件分发。技能加载结果会给出 `<本技能目录>`；从它向上两级通常是 `<插件根目录>`，应包含 `cli.mjs`、`lib/compile.mjs`、`lib/defaults.js` 和 `examples/relay.json`。只在确认这些文件存在时使用该根目录；否则停止并请用户提供 dsh-model-relay 的插件根目录或源码目录，不要猜测路径、不要自行复制或生成代码。

CLI 是零依赖 Node.js 22+ ESM，命令如下（相对路径以当前工作目录为基准）：

```text
node "<插件根目录>/cli.mjs" init [file]
node "<插件根目录>/cli.mjs" check [file]
node "<插件根目录>/cli.mjs" bind <mode> <primary|executor|helper|reviewer> <alias> [file]
node "<插件根目录>/cli.mjs" undo [file]
node "<插件根目录>/cli.mjs" help
```

- `init`、`bind`、`undo` 省略 `[file]` 时使用当前目录的 `relay.json`；操作用户文件时始终显式传入路径。`check` 故意不带参数时只校验随包提供的 `examples/relay.json`，**不会**校验当前目录或用户文件。
- `check` 只读、离线；成功时输出模型数量、模式数量、各模式的主模型和委派槽位路由；失败时给出稳定错误码和配置路径，不转储指令或疑似凭据。它不验证账号、凭据、网络、模型可用性，也不证明已在 DSH 中生效。
- `bind` 只修改一个已有模式中一个角色槽位到已有模型别名的引用，不新增或编辑模型别名、`candidates`、provider/model、档位/价格、模式或 `instruction`；需要增改候选或别名时按最小文本编辑处理并重新运行 `check`。只有 JSON 实际变化且候选配置通过校验时，才把原文件原样备份到目标文件同目录的 `.relay-backups/` 并写入新 JSON；无变化不建备份。
- `undo` 仅在当前文件字节仍等于某次 `bind` 的结果时，恢复该次 `bind` 前的版本并移除对应备份，可连续撤销。文件被手动改过时 `undo` 拒绝覆盖；此时先说明情况并征求用户意见，不要擅自恢复备份。
- 退出码：0 成功；1 读取、校验、写入或回滚失败；2 命令用法错误。`.relay-backups/` 只保存本地 JSON 备份，不包含任何密钥；不要上传或提交它。

## 标准流程：导出 → 编辑/校验 → 手动导入预览 → 应用

1. **从中心导出**：请用户在 Model Relay 的模型协作中心使用导出配置功能，把当前配置保存为本地 JSON，并告诉你准确路径。使用这份导出文件；不要从 Profile、日志或猜测重建配置。只有用户明确要新建空白模板时才运行 `init`（已有文件会被拒绝覆盖；默认示例中的 provider/model 可能尚未在用户环境配置，不能声称可用）。
2. **按意图编辑**：
   - 若只是“把某模式的某角色改绑到已有别名”，先读取导出 JSON，确认模式 ID、槽位和别名都存在且用户意图明确，再运行
     `node "<插件根目录>/cli.mjs" bind <mode> <slot> <alias> "<导出文件>"`。
   - 若用户要改 provider/model/effort、模型别名内 `candidates`（候选、档位 `tier`、有效单价 `price`、峰时计价 `peakAware`）、`costScheduler`、增加别名、增加模式或编辑 `instruction`，`bind` 无法完成。先读取实际 JSON 和验收要求，再对导出文件做最小、针对性的文本编辑；不要改动无关配置或格式之外的内容。
   - 配置是 v1 JSON：`version` 必须为 `1`；`models` 的每个别名只能是快捷路由 `{ provider, model, reasoningEffort? }`，或只含 `candidates` 的候选形式 `{ candidates: [{ provider, model, reasoningEffort?, tier?, price?, peakAware? }, ...] }`（1–3 项；第一项是主模型，其余按顺序作备选；`tier` 默认 3 且为 1–3 的整数；`price` 可省略，提供时为有限非负的“有效成本单位/每百万 token”，不是真实货币或账单；`peakAware` 默认 false；同一别名内解析后的 provider/model/reasoningEffort 路由不得重复，不能把 `candidates` 与直接路由字段混写）。`modes` 是模式 ID 到 `{ name, role, primary, executor?, helper?, reviewer?, instruction? }` 的映射；`role` 只能是 `lead`、`execute`、`review`；`lead` 必须有 `executor`；`review` 不允许任何委派槽位；模式 ID 不要用保留的 `worker`、`critic` 或原型相关名称；`instruction` 是可选文本，除非用户明确要求，否则不要添加。模式角色只绑定一个别名，不在多个别名间跨选备选或做成本调度；旧简写等价于没有候选元数据的单路由，未定价候选不参与成本调度但仍可作显式备选/配额回退。**已移除的字段：模式上的 `primaryBackups`/`executorBackups`/`helperBackups`/`reviewerBackups` 与顶层 `costScheduler.candidates` 不再合法，校验/导入会拒绝（分别报 `modeBackupsRemoved` / `costCandidatesMoved`），不要写入或自动迁移。** 可选的顶层 `costScheduler` 只允许 `{ enabled?, timezone?, peak?, roleTiers? }`（默认 `enabled: true`、`Asia/Shanghai`、`roleTiers.executor=3`/`helper=1`；`peak` 含 ISO 1–7 `weekdays`、左闭右开且不跨午夜的 `HH:MM` `windows`、`multiplier>0` 和可选 `skipDates`；不包含 `candidates`）。配额守卫按绑定别名的候选顺序回退（阈值或明确 `QUOTA`/`ACCOUNT_QUOTA`，`RATE_LIMIT` 不触发），多候选耗尽时不追加默认兜底；成本调度只在当前角色绑定别名内按有效价选已注册且档位达标的定价候选，同价按候选顺序，不读取真实账单，也不由 CLI 或本技能实际启用、切换或应用。
   - 不添加未知字段、凭据字段、带 token 的 URL 或密钥文本；遇到编译器凭据拒绝时，停止并说明只在 DSH 凭据存储中配置密钥，不要尝试变形绕过校验。
3. **离线校验**：运行
   `node "<插件根目录>/cli.mjs" check "<导出文件>"`。
   检查路由预览是否符合用户意图。若失败，按错误码与配置路径修复后重新校验；向用户报告错误码和路径即可，不输出完整配置、`instruction` 或任何疑似敏感值。不要用不带参数的 `check` 代替校验用户文件。
4. **手动导入并预览**：校验通过后，请用户回到 Model Relay 中心，通过“导入配置”选择这份本地 JSON，查看导入预览与差异/警告。**由用户完成导入和对预览的确认；助手不调用任何导入/应用/部署接口，也不修改 Profile。** 仅导入或预览不等于已经应用。
5. **由用户明确应用**：只有在用户于中心界面明确点击确认应用（或等价明确操作）后，配置才可能在 DSH 中生效。应用结果以中心返回的状态为准；离线 `check` 通过不等于已安装、已应用或模型真实可用。若需核实运行效果，请用户按中心提示操作，并在新会话或实际请求中确认；未获得证据时如实说明“未应用/未验证”。

## 配置 schema 与最小示例

以下仅示合法 JSON 结构与字段位置；模型/提供商名称是占位示例，必须替换为用户实际可用的值，不写入凭据：

```json
{
  "version": 1,
  "models": {
    "primary": {
      "candidates": [
        { "provider": "magpie-responses", "model": "codex/gpt-6.3-astra", "reasoningEffort": "high", "tier": 3, "price": 0.4, "peakAware": true },
        { "provider": "deepseek-account", "model": "deepseek-flash", "reasoningEffort": "high", "tier": 3, "price": 0.2 }
      ]
    },
    "worker": { "provider": "deepseek-account", "model": "deepseek-flash", "reasoningEffort": "high" }
  },
  "modes": {
    "fast": { "name": "接力 · 快省协作", "role": "execute", "primary": "primary", "reviewer": "worker" }
  },
  "costScheduler": {
    "enabled": true,
    "timezone": "Asia/Shanghai",
    "roleTiers": { "executor": 3, "helper": 1 },
    "peak": {
      "weekdays": [1, 2, 3, 4, 5],
      "windows": [{ "start": "09:00", "end": "12:00" }, { "start": "14:00", "end": "18:00" }],
      "multiplier": 2,
      "skipDates": []
    }
  }
}
```

- `models.<alias>.candidates[0]` 是主模型，后续项按声明顺序作备选；每个别名 1–3 个候选，`candidates` 为空或在同一别名内重复解析路由会被拒绝。
- 候选的 `tier`、`price`、`peakAware` 与排序位于 `models.<alias>.candidates`；顶层 `costScheduler` 只放分时规则与角色最低档位，不能再放 `candidates`。成本调度和配额回退都只使用当前角色绑定的那个别名的候选，不跨别名选择。
- 旧 beta.3/beta.4 配置里的模式 `*Backups` 与顶层 `costScheduler.candidates` 不合法；必须手工改写到上述结构后重新运行 `check`，CLI 不自动迁移。
## 常见自然语言请求

- **“把 fast 的 reviewer 改成 helper，并只校验配置”**：读取导出 JSON，确认 `fast.reviewer` 与模型别名 `helper` 存在；运行 `bind fast reviewer helper "<导出文件>"`，再运行 `check "<导出文件>"`。报告改动的文件、绑定变化和备份位置，并说明还需用户在中心手动导入预览并应用。
- **“把 helper 的模型/思考强度换成我确认的 provider/model/effort”**：不要猜值。确认用户给出的 provider、model 和可选 effort 后，仅在导出 JSON 的对应模型条目中修改这些字段；运行 `check`。不要顺手改其他别名。
- **“给 worker 增加一个更便宜的候选或调整成本档位”**：先确认用户给出的 provider/model/effort、档位 `tier`、有效单价 `price` 与 `peakAware`（不确定时不要猜）；编辑导出 JSON 的 `models.worker.candidates`（第一项保持主模型，候选最多 3 项且路由不得重复），不要写模式 `*Backups` 或 `costScheduler.candidates`；运行 `check` 后提示用户手动导入预览、应用。
- **“新增一个模式”**：在确认模式 ID、名称、角色、主模型及允许的委派槽位后，编辑导出 JSON 并在 `models` 中引用已有别名；运行 `check`，再提示用户手动导入预览、应用。
- **“撤回刚才的 bind”**：运行 `undo "<导出文件>"`，再运行 `check "<导出文件>"`。这只回滚本地 JSON；若之前的版本已导入/应用，仍需用户在中心重新导入该 JSON、预览并明确应用。若 `undo` 返回 `UNDO_UNAVAILABLE`（例如文件被手动修改），不要覆盖当前文件，向用户说明并询问如何处理。
- **“检查这份导出是否有效”**：仅运行 `check "<导出文件>"`，报告成功摘要或错误码与路径；不修改文件、不应用到中心。

## 汇报与失败处理

- 汇报具体路径、执行的命令、成功/失败错误码、实际修改的字段或槽位、备份位置（如有），以及仍未完成的“手动导入 → 预览 → 明确应用”步骤。
- CLI 失败、路径不存在、无权限、配置不明确或当前工具受限时，停下来如实报告；不要绕过守卫、改 Profile、安装插件、调用替代部署方式或声称已生效。
- 不要把 `check` 的离线结果描述为部署成功、已上传或模型可用。应用与真实调用验证只能依据之后获得的真实操作结果。
- 本技能不会自动启用 Model Relay、切换当前会话模式、调用外部模型、部署、上传或发布。
