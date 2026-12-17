window.__ModuleLoader__.load({
  id: 'dsh-model-relay',
  factory(require) {
    const React = require('react')
    const { createElement: h, useState, useEffect, useRef, Fragment } = React
    const key = 'dsh-model-relay:center'
    /*REGISTER*/
    const endpoint = 'dsh-model-relay-v1'
    const css = /*PANEL_CSS*/null
    const icons = {
      cluster: 'M9 4a3 3 0 1 0 6 0a3 3 0 1 0-6 0M2 19a3 3 0 1 0 6 0a3 3 0 1 0-6 0M16 19a3 3 0 1 0 6 0a3 3 0 1 0-6 0M12 7v2q0 3-3 3H7q-2 0-2 2v2m7-7q0 3 3 3h2q2 0 2 2v2',
      back: 'M20 12H4m7-7-7 7 7 7',
      refresh: 'M20 9a8.4 8.4 0 1 0 0 6M20 3v6h-6',
      next: 'm9 5 7 7-7 7',
      check: 'm5 12 5 5L20 6',
      plus: 'M5 12h14M12 5v14',
      shield: 'M12 2 4 5v6c0 5 4 9 8 11 4-2 8-6 8-11V5zM8 11l3 3 5-5',
      layers: 'm2 7 10-5 10 5-10 5zM2 12l10 5 10-5M2 17l10 5 10-5',
      pulse: 'M2 12h5l3-8 4 16 3-8h5',
      run: 'm6 4 13 8-13 8z',
      edit: 'm4 16 12-12q2-2 4 0t0 4L8 20l-5 1zM14 6l4 4',
      undo: 'M4 11h10a6 6 0 0 1 0 12M10 5l-6 6 6 6',
      external: 'M14 4h6v6m0-6L9 15M9 5H4v15h15v-5',
      download: 'M12 3v12m0 0 4-4m-4 4-4-4M4 20h16',
      upload: 'M12 16V4m0 0 4 4m-4-4-4 4M4 20h16',
      alert: 'M12 3 2.5 20h19zM12 9v5m0 3v.5',
      save: 'M5 3h11l3 3v15H5zM8 3v6h8V3M8 21v-7h8v7',
    }
    const glyph = (name, size = 16, stroke = 1.7) => h('svg', { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: stroke, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true }, h('path', { d: icons[name] }))
    const box = (cls, ...items) => h('div', { className: cls }, ...items)
    const row = (...items) => box('dmr-row', ...items)
    const wrap = (...items) => box('dmr-wrap', ...items)
    const sub = (...items) => h('span', { className: 'dmr-sub' }, ...items)
    const strong = (...items) => h('strong', null, ...items)
    const badge = (s, tone = '') => h('span', { className: 'dmr-badge' + (tone ? ' ' + tone : '') }, s)
    const btn = (s, onClick, opts = {}) => h('button', { type: 'button', onClick, className: 'dmr-btn' + (opts.kind ? ' ' + opts.kind : ''), disabled: !!opts.disabled, title: opts.title, 'aria-label': opts.ariaLabel, autoFocus: !!opts.autoFocus }, opts.icon && glyph(opts.icon, 15), h('span', null, s))
    const heading = (title, right) => box('dmr-heading', h('h2', null, title), right)
    const field = (label, control, hint) => h('label', { className: 'dmr-field' }, h('span', { className: 'dmr-field-label' }, label), control, hint && h('span', { className: 'dmr-sub' }, hint))
    const input = (value, change, extra = {}) => h('input', { className: 'dmr-input', autoComplete: 'off', spellCheck: false, value: value || '', onChange: e => change(e.target.value), ...extra })
    const select = (value, list, change, extra = {}) => h('select', { className: 'dmr-input', value: value || '', onChange: e => change(e.target.value), ...extra }, list.map(([v, s]) => h('option', { key: v, value: v }, s)))
    const segments = (choices, value, change, label) => h('div', { className: 'dmr-segments', role: 'group', 'aria-label': label }, ...choices.map(([id, text]) => h('button', { type: 'button', key: id, 'aria-pressed': id === value, onClick: () => change(id) }, text)))
    const nonempty = (o, k, v) => { if (v) o[k] = v; else delete o[k] }
    const effortKeys = { off: 'effort.off', none: 'effort.none', minimal: 'effort.minimal', low: 'effort.low', medium: 'effort.medium', high: 'effort.high', xhigh: 'effort.xhigh', max: 'effort.max' }
    const effortName = (id, t) => effortKeys[id] ? t(effortKeys[id]) : id
    const effortsLabel = (id, t) => id ? effortName(id, t) + ' · ' + id : t('flow.adapterDefault')
    const guardReasonKeys = { '5h-reserve': 'guard.reason.5h-reserve', '7d-reserve': 'guard.reason.7d-reserve', 'ok': 'guard.reason.ok', 'no-usable-codex-account': 'guard.reason.no-usable-codex-account', 'quota-error': 'guard.reason.quota-error' }
    const guardReasonText = (reason, t) => { const key = guardReasonKeys[reason]; return key ? t(key) : (typeof reason === 'string' ? reason : '') }
    const routeText = (r, t) => r ? [r.provider, r.model, r.reasoningEffort ? effortName(r.reasoningEffort, t) + ' · ' + r.reasoningEffort : t('flow.adapterDefault')].join(' / ') : t('route.empty')
    const sameRoute = (a, b) => !!a && !!b && a.provider === b.provider && a.model === b.model && (!a.reasoningEffort || a.reasoningEffort === b.reasoningEffort)
    const warningText = item => typeof item === 'string' ? item : item && item.message ? String(item.message) : JSON.stringify(item)
    const UI = {
      zh: {
        title: '模型协作中心 · Relay',
        subtitle: '管理当前 DSH Profile 的模型别名、协作模式与运行状态。',
        'nav.overview': '概览', 'nav.models': '模型与账号', 'nav.modes': '协作模式', 'nav.guard': '配额守卫', 'nav.cost': '成本调度', 'nav.diagnostics': '运行诊断',
        'storage.profile': 'DSH Profile 独立存储', 'storage.unknown': '存储位置未确认', 'storage.readOnly': '当前存储只读',
        'action.refresh': '刷新', 'action.back': '返回会话', 'action.retry': '重试', 'action.close': '关闭', 'action.cancel': '取消',
        'action.undo': '撤销上次更改', 'action.discard': '放弃修改', 'action.validate': '校验草稿', 'action.saveDraft': '保存草稿', 'action.apply': '保存并应用',
        'action.import': '导入旧版 JSON', 'action.export': '导出已验证 JSON', 'action.addAlias': '新增别名', 'action.addMode': '新建模式',
        'action.manageModels': '模型管理', 'action.openDiagnostics': '运行诊断', 'action.editBindings': '编辑绑定', 'action.manageProviders': '管理 API、密钥与账号',
        'action.test': '测试连接', 'action.confirmTest': '确认测试', 'action.submitAuth': '提交授权信息', 'action.openAuth': '打开提供商授权页 ↗',
        'action.login': '登录 {name}', 'action.cancelLogin': '取消登录', 'action.refreshStatus': '刷新状态', 'action.copyAlias': '从当前别名复制', 'action.createMode': '创建模式',
        'summary.dirty.title': '草稿有未保存修改',
        'summary.dirty.body': '以下修改仅存在于当前页面。先校验草稿，再选择保存草稿或保存并应用。未保存草稿只保留在此页面。',
        'summary.dirty.validated': '当前草稿已通过校验。保存草稿只会暂存；保存并应用后，请新建会话并选择接力预设。',
        'summary.active.title': '已应用正在运行', 'summary.active.body': '当前已应用版本正在运行。新建会话并选择接力预设即可使用；已有会话保留原绑定。',
        'summary.startupFailed.title': '已保存，但启动失败', 'summary.startupFailed.body': '当前配置已记录为已应用，但运行中的接力预设没有启动。请查看运行诊断；修复后重新校验并保存并应用。已有会话保留原绑定。',
        'summary.oldRunning.title': '旧版仍在运行', 'summary.oldRunning.body': '当前草稿尚未应用，正在运行的是上一份已应用版本。校验并保存并应用后，请新建会话并选择接力预设；已有会话保留原绑定。',
        'summary.draftRunning.title': '草稿版本正在运行，但尚未记录为已应用', 'summary.draftRunning.body': '请查看运行诊断，并重新校验、保存并应用以记录此版本；已有会话保留原绑定。',
        'summary.pending.title': '当前配置尚未应用', 'summary.pending.body': '保存并应用后，新建会话并选择接力预设；已有会话保留原绑定。',
        'summary.readOnly': '当前 DSH Profile 存储不可写。仍可查看配置和运行诊断，但无法保存、应用或撤销。',
        'runtime.foreign': '检测到外部接力注册。现有外部预设会保留，本插件不会自动接管；你仍可编辑并保存草稿。请等待现有任务结束，由你本人停用旧插件后，再回到这里校验并保存并应用。',
        'summary.stat.providers': '绑定提供商已注册', 'summary.stat.models': '模型别名', 'summary.stat.modes': '协作模式',
        'status.dirty': '草稿未保存', 'status.validated': '草稿已校验', 'status.applied': '已应用正在运行', 'status.startupFailed': '已保存但启动失败', 'status.oldRunning': '旧版运行', 'status.draftRunning': '草稿版本运行中', 'status.foreign': '外部注册保留', 'status.savedPending': '草稿已保存，尚未应用', 'status.readOnly': '只读',
        'tabs.aliases': '模型别名', 'tabs.providers': '提供商与账号', 'heading.chooseModel': '选择模型',
        'section.flow': '角色分工', 'section.aliases': '模型别名', 'section.migration': '导入与导出',
        'overview.modeAria': '选择协作模式', 'overview.noModes': '当前没有可预览的协作模式。', 'overview.noModels': '当前没有模型别名。', 'overview.unregistered': '有 {count} 个绑定提供商尚未注册。无需先处理默认示例：请打开模型管理，选择已注册的提供商与可用模型，或在“提供商与账号”中完成原生接入后再校验草稿。', 'overview.configureModels': '配置模型',
        'migration.importTitle': '导入旧版 relay.json', 'migration.importDesc': '仅作为草稿预览，不会写入、测试或应用。文件中的凭据字段会被拒绝。',
        'migration.exportTitle': '导出已验证草稿', 'migration.exportDesc': '只导出通过校验且未再修改的当前草稿；不包含 API 密钥、账号授权或提供商状态。',
        'import.previewTitle': '已导入为草稿预览', 'import.previewText': '来自 {name} 的草稿尚未保存、尚未应用：{models} 个模型别名，{modes} 个模式。请先校验草稿。',
        'import.fileAria': '选择旧版 relay.json 文件', 'import.reading': '正在读取所选文件…',
        'export.needValidate': '请先校验当前草稿，校验通过后才能导出。', 'export.stale': '草稿或版本已变化，请重新校验后再导出。', 'export.done': '已生成已验证草稿的 JSON 下载。', 'export.failed': '无法生成下载，请检查浏览器是否允许本地文件下载。',
        'primary.lead': '只读分析', 'primary.execute': '主执行', 'primary.review': '只读审阅',
        'slot.executor': '主执行', 'slot.helper': '轻量执行', 'slot.reviewer': '独立审阅',
        'primaryBadge': '主代理', 'flow.off': '不启用', 'flow.optional': '可选角色', 'flow.aliasLabel': '{title}的模型别名',
        'flow.reviewOnly': '只读审阅禁止派工、写入和运行命令。', 'flow.direct': '此模式由主代理直接完成任务。', 'flow.adapterDefault': '适配器默认',
        'flow.backupLabel': '备选 {index}', 'flow.backupNone': '不使用', 'flow.backupAria': '{title} · 备选 {index}', 'flow.backupPickFirst': '先选择备选 1', 'flow.backupsLabel': '备选',
        'flow.backupsHelpTitle': '备选模型如何接替',
        'flow.backupsHelpGuard': '仅当配额守卫启用时，当前模型达到保留阈值或收到明确的 QUOTA / ACCOUNT_QUOTA 错误，才会按备选 1、备选 2 的顺序接替；直接 API 无法在请求前读取余额，只会在明确错误后标记下一轮或后续步骤。',
        'flow.backupsHelpFallback': '角色配置备选后，守卫按备选链接替，不再自动追加默认 DeepSeek 兜底；未配置备选时维持原来的默认兜底。',
        'flow.backupsHelpLimits': '每个角色最多两个备选，不能与主模型相同或互相重复，且只能为已配置的角色槽设置；备选的路由（provider/model/reasoningEffort）不能与该槽主模型或更早的备选相同，即使别名不同也不行；主执行与助手的主路由相同时，两者的备选链必须一致。关闭配额守卫后不会自动切换，也不会自动切回原模型。',
        'effort.off': '关闭', 'effort.none': '无', 'effort.minimal': '最低', 'effort.low': '低', 'effort.medium': '中', 'effort.high': '高', 'effort.xhigh': '超高', 'effort.max': '最高',
        'route.empty': '暂无记录',
        'mode.role.lead': '主代理只读，必须绑定主执行。只允许向已配置的角色派工。',
        'mode.role.execute': '主代理可执行任务，仍受当前沙箱、审批和配额策略约束。',
        'mode.role.review': '只允许读取和检索，禁用所有执行及派工工具。',
        'mode.nameLabel': '预设名称', 'mode.extra': '补充要求', 'mode.currentInstruction': '当前模式补充要求', 'mode.allInstruction': '所有模式补充要求', 'mode.instructionHint': '补充要求不会放宽工具权限。请勿输入密钥或令牌。',
        'mode.roleLabel': '主代理权限 · 创建后固定', 'mode.note': '调整角色绑定后先校验草稿。独立审阅始终只读；保存并应用后，新建会话使用新绑定，已有会话保留原来的预设版本。',
        'add.aliasLabel': '新别名', 'add.aliasPlaceholder': '字母开头，可用数字、下划线和短横线', 'add.modeLabel': '模式 ID', 'add.modePlaceholder': '小写字母或数字，可用短横线连接', 'add.reserved': '这个名称已保留。', 'add.exists': '名称已存在。', 'add.invalid': '名称格式无效，请按输入框提示填写。',
        'aliases.usedByModes': '使用此别名的模式', 'aliases.notBound': '尚未绑定，前往协作模式选择角色。', 'aliases.needProvider': '找不到模型或需要新地址？', 'aliases.empty': '当前没有模型别名。请新增别名，或从旧版 JSON 导入草稿。',
        'field.provider': '提供商', 'field.modelId': '模型 ID', 'field.effort': '推理强度', 'field.catalog': '从提供商目录选择', 'field.currentMode': '当前模式', 'field.allModes': '所有模式',
        'provider.registered': '已注册', 'provider.unregistered': '未注册', 'provider.configError': '配置异常',
        'provider.effortUnconfirmed': '未确认',
        'model.catalogPlaceholder': '选择模型以填入 ID', 'model.confirmTitle': '发送一次模型请求？', 'model.confirmBody': '仅发送“Reply OK.”，最多生成 32 个令牌。会消耗额度，不发送会话内容。', 'model.testBadge': '连接成功 · {ms} ms', 'model.testSuccess': '{name} 的模型已响应，耗时 {ms} 毫秒。', 'model.testDisabled': '需要模型 ID 和已注册的提供商。', 'model.providerUnregistered': '此提供商尚未注册，模型目录与连接测试暂不可用。请切换到已注册的提供商，或从下方进入“提供商与账号”完成 DSH 原生接入；修改后再校验草稿。',
        'accounts.heading': '账号与提供商', 'accounts.statusLabel': '查看接入状态',
        'accounts.note': '下方使用 DSH 原生设置，修改会影响共用该提供商的所有会话。添加自定义模型 API 时选择协议并填写 Base URL、模型 ID 与密钥。凭据由 DSH 保管。完成后刷新状态，再绑定别名。',
        'accounts.loginDeepSeek': '登录 DeepSeek 账号', 'accounts.loginHelp': '登录完成后刷新状态。账号路由由 DSH 管理，不支持自定义地址。', 'accounts.loginUnavailable': '当前 DSH 没有可用的账号登录入口。', 'accounts.noSignIn': '当前 DSH 未提供账号登录服务，可直接使用下方原生设置。', 'accounts.none': '当前没有可读取的提供商状态。', 'native.missing': '当前 DSH 未加载模型设置，无法在这里编辑提供商。',
        'oauth.notAvailable': '此提供商未开放账号登录。可用的 API 接入方式见下方原生设置。', 'oauth.override': '该路由优先使用 API 密钥。账号授权不会覆盖现有密钥。', 'oauth.waiting': '等待授权', 'oauth.progressAria': '等待授权', 'oauth.open': '打开提供商授权页 ↗', 'oauth.submit': '提交授权信息', 'oauth.saved': '授权已保存。请检查提供商注册和密钥覆盖状态。', 'oauth.cancelled': '已取消登录。', 'oauth.incomplete': '授权未完成，请重新登录。',
        'diag.currentSession': '当前会话', 'diag.localBadge': '本地读取', 'diag.noSession': '当前没有可读取的活动会话。打开一个会话后刷新。', 'diag.noPreset': '未选择预设', 'diag.retained': '沿用旧版本', 'diag.matches': '请求与保存配置一致', 'diag.differs': '请求与保存配置不同',
        'diag.savedPrimary': '已保存草稿的主模型', 'diag.expected': '会话绑定目标', 'diag.actual': '当前选择', 'diag.header': '最近请求头', 'diag.headerNote': '请求头反映最近一次准备的调用。手动选择、独立配额守卫和旧会话可能让实际路由发生变化。',
        'diag.viewDetails': '查看运行详情', 'diag.noDetails': '当前没有可用的运行详情。',
        'diag.application': '应用与注册状态', 'diag.storage': '配置存储', 'diag.storageProfile': '当前 DSH Profile（独立存储）', 'diag.storageUnknown': '未确认（需要更新后端）', 'diag.runtime': '运行中的版本', 'diag.runtime.applied': '已应用版本正在运行', 'diag.runtime.draft': '草稿版本正在运行（尚未记录为已应用）', 'diag.runtime.oldApplied': '上一份已应用版本仍在运行；当前草稿尚未应用', 'diag.runtime.none': '当前没有运行中的接力预设', 'diag.runtime.startupFailed': '已保存但启动失败；已应用版本未在运行', 'diag.noPresets': '尚未注册接力预设。保存并应用后，新建会话可选择协作模式。', 'diag.cleanupNote': '应用只注册此插件管理的接力预设。停用或卸载只释放本插件自己的运行时注册；当前 Profile 中保存的草稿、已应用配置与历史仍保留，同一 Profile 再次启用时恢复上次已应用的版本。', 'diag.boundProviders': '绑定提供商',
        'save.needDirty': '没有需要保存的草稿修改。', 'save.readOnly': '当前 DSH Profile 存储不可写。', 'apply.needValidate': '请先校验当前草稿，再保存并应用。', 'apply.readOnly': '当前 DSH Profile 存储不可写。',  'apply.noChanges': '当前配置已应用，没有需要应用的更改。', 'undo.none': '没有可撤销的历史。', 'undo.readOnly': '当前 DSH Profile 存储不可写。',
        'footer.persistNote': '保存草稿只写入当前 Profile，不改变运行中的路由。保存并应用不会自动测试模型或开始授权。', 'footer.applyHint': '保存并应用会更新此插件管理的接力预设，并使新会话可选择它们。',
        'busy.read': '正在读取配置', 'busy.validate': '正在校验配置、模型目录与推理强度', 'busy.saveDraft': '正在保存草稿', 'busy.apply': '正在保存并应用', 'busy.undo': '正在撤销并重新应用', 'busy.test': '正在测试连接', 'busy.import': '正在读取所选文件',
        'msg.validationPassed': '校验通过。现在可以导出已验证草稿；确认后可保存并应用。', 'msg.validationFailed': '校验发现 {count} 个问题：', 'msg.draftSaved': '草稿已保存到当前 Profile，尚未应用。新会话不会使用未应用的草稿。', 'msg.appliedWithNewSession': '已保存并应用。请新建会话并选择接力预设；已有会话保留原绑定。', 'msg.undoneWithNewSession': '已撤销并应用上一版本。请新建会话并选择接力预设；已有会话保留原绑定。', 'msg.savedNotApplied': '配置已保存，但尚未应用。请查看运行诊断。', 'msg.draftSavedApplied': '草稿已保存；当前已应用版本正在运行。', 'msg.startupFailed': '配置已保存，但接力预设启动失败或未在运行。请查看运行诊断，修复后重新校验并保存并应用。',
        'msg.externalChanged': '配置已被其他页面或操作更新。请先保存草稿，或放弃修改后刷新。', 'msg.sessionChanged': '活动会话已变化；未保存的草稿仍然保留。需要最新诊断时请先保存或放弃草稿后刷新。', 'msg.imported': '已载入为草稿预览，尚未保存或应用。请校验草稿。', 'msg.discarded': '已放弃未保存的修改。',
        'confirm.apply.title': '保存并应用当前配置？', 'confirm.apply.body': '将保存草稿并更新本插件管理的接力预设。已在运行的会话保留原绑定；请新建会话选择接力预设。此操作不会发送测试请求。', 'confirm.apply.button': '确认保存并应用',
        'confirm.undo.title': '撤销最近一次配置变更？', 'confirm.undo.body': '将恢复上一版本并尝试重新应用。仅影响本插件的配置与注册；现有会话保留原绑定。', 'confirm.undo.button': '确认撤销',
        'confirm.discard.title': '放弃未保存的修改？', 'confirm.discard.body': '草稿将恢复为当前 Profile 中已保存的配置。', 'confirm.discard.button': '放弃修改',
        'confirm.refresh.title': '刷新并放弃未保存的修改？', 'confirm.refresh.body': '将重新读取当前 Profile，并丢弃页面里的草稿。', 'confirm.refresh.button': '刷新并放弃',
        'confirm.exit.title': '离开并放弃未保存的修改？', 'confirm.exit.body': '保存草稿后才能保留这些修改。返回会话会丢弃当前草稿。', 'confirm.exit.button': '离开并放弃',
        'confirm.import.title': '导入会替换当前草稿，是否继续？', 'confirm.import.body': '所选旧版 JSON 只作为新的草稿预览，不会自动保存、测试或应用。', 'confirm.import.button': '选择文件',
        'error.connect': '无法连接模型协作中心。请检查当前 DSH 页面与插件状态。', 'error.unknown': '操作失败，请稍后重试。', 'error.loadTitle': '无法读取配置', 'error.loadBody': '请检查插件状态和当前页面权限，然后重试。', 'error.importRead': '无法读取所选文件。',
        'import.error.tooLarge': '文件超过 {max} KB 的导入上限。', 'import.error.invalidJson': '文件不是有效的 JSON。', 'import.error.invalidShape': '文件不是可识别的接力配置草稿。', 'import.error.invalidVersion': '仅支持 version 为 1 的旧版 relay.json。', 'import.error.invalidType': '配置项类型无效：{path}。', 'import.error.missingKey': '缺少必填配置项：{path}。', 'import.error.missingModels': '配置至少需要一个模型别名。', 'import.error.missingModes': '配置至少需要一个协作模式。', 'import.error.limitExceeded': '内容超过允许的长度或数量上限（最多 {max}）。', 'import.error.invalidAlias': '模型别名格式无效：{path}。', 'import.error.invalidModeId': '模式 ID 格式无效或使用了保留名称：{path}。', 'import.error.invalidValue': '配置值无效：{path}。', 'import.error.danglingReference': '存在指向未知模型别名的绑定：{path}。', 'import.error.missingExecutor': '主代理为 lead 的模式必须绑定主执行。', 'import.error.reviewDelegation': '只读审阅模式不能配置派工对象。', 'import.error.credentials': '文件中包含疑似凭据或凭据字段，已拒绝导入。请在 DSH 的模型设置中管理密钥和账号授权。', 'import.error.unknownKey': '包含不支持的字段：{field}。', 'import.error.unverified': '只有通过校验且未再修改的当前草稿可以导出，请重新校验。',
        'import.error.invalidBackup': '备选模型配置无效：{path}。每槽最多 2 个已存在且互不重复的模型别名，不能与该槽主模型相同，且只能用于已配置的角色槽；备选路由不能与该槽主模型或更早的备选相同（即使别名不同），主执行与助手主路由相同时两者备选顺序必须一致。',
        'action.saveGuard': '保存守卫设置',
        'action.reloadGuard': '重新载入已保存设置',
        'action.discardGuard': '放弃守卫修改',
        'busy.guardSave': '正在保存配额守卫设置',
        'guard.heading': 'Magpie Codex 配额守卫',
        'guard.optionalBadge': '可选功能',
        'guard.intro': '这是可选的 Magpie Codex 配额守卫，默认启用，5 小时与 7 天窗口的剩余阈值均为 5%。它只读取本机 Magpie 配额快照（只读），不读取凭据、不修改 Magpie，也不会自动升级回 GPT。',
        'guard.scope': '仅对此插件管理的 relay 预设生效，且当前提供商必须属于 guardedProviders、模型 ID 以 codex/ 开头（例如 magpie-responses、magpie）。角色配置了备选位时，守卫优先按备选链接替；未配置备选的受保护 Magpie Codex 角色仍使用默认兜底 deepseek-account / deepseek-flash / high。',
        'guard.immediate': '保存守卫设置后立即生效，不需要“保存草稿”或“保存并应用”，也不会改动模型草稿。',
        'guard.afterFallback': '回退后需要你手动切回 GPT，或新建会话，才有机会再次使用 GPT；新会话自身的主模型仍会接受守卫检查。',
        'guard.edges': '所有 Codex 账号均为 held 时会回退；配额数据为空或无法识别时不按阈值回退。文件缺失或无效时也不按阈值回退，但明确的 QUOTA 或 ACCOUNT_QUOTA 错误仍可触发回退。备选接替仅在配额守卫启用时生效；关闭守卫不会自动切换，也不会自动切回原模型。',
        'guard.reason.no-usable-codex-account': '没有可用或未被 held 的 Codex 账号',
        'guard.settingsTitle': '守卫设置',
        'guard.formBadge': '独立于模型配置草稿',
        'guard.saveHint': '这里只编辑配额守卫设置；“保存草稿”和“保存并应用”仍然只作用于模型配置草稿。',
        'guard.enabled': '启用配额守卫',
        'guard.enabledOn': '已启用',
        'guard.enabledOff': '已关闭',
        'guard.enabledHint': '关闭后不检查配额，也不会自动回退。保存后立即生效。',
        'guard.reserve5h': '5 小时窗口 · 剩余阈值 %',
        'guard.reserve7d': '7 天窗口 · 剩余阈值 %',
        'guard.reserveHint': '整数 0–100，默认 5。当最佳账号该窗口的剩余百分比不高于此阈值时触发回退；0 和 100 也是合法值。',
        'guard.pathLabel': 'Magpie 配额文件路径',
        'guard.pathHint': '默认 ~/.config/magpie/quotas.json；~ 代表你的用户主目录，支持自定义路径。守卫只读 Magpie 生成的 quotas.json 配额快照，不读取凭据、不修改 Magpie；仅支持本机本地路径（不接受 UNC、设备或命名空间路径）。路径不可用或文件异常时只显示警告，不会自动回退。',
        'guard.pathPlaceholder': '~/.config/magpie/quotas.json',
        'guard.error.integer': '请输入 0–100 的整数。',
        'guard.error.range': '请输入 0 到 100 之间的整数。',
        'guard.error.required': '请填写 Magpie 配额文件路径。',
        'guard.error.control': '路径不能包含换行或控制字符。',
        'guard.error.unsafe': '只支持本机本地路径，不能使用 UNC、设备或命名空间路径。',
        'guard.error.limit': '路径过长，请缩短后重试。',
        'guard.error.invalid': '守卫设置无效，请修正后再保存。',
        'guard.unsaved': '守卫设置未保存',
        'guard.savedState': '守卫设置已保存',
        'guard.saveDisabled.invalid': '请先修正表单中的错误。',
        'guard.saveDisabled.unchanged': '守卫设置没有修改。',
        'guard.saveDisabled.readOnly': '当前无法保存守卫设置。',
        'guard.saveDisabled.conflict': '守卫设置已在别处更新，请先重新载入已保存设置。',
        'guard.conflictTitle': '守卫设置已在别处更新',
        'guard.conflictBody': '你在本页未保存的修改基于旧版本，已保留但不会覆盖外部更新；保存已停用。请重新载入已保存设置，或刷新后再编辑。',
        'guard.statusTitle': '当前 Magpie 状态',
        'guard.status.ok': '正常',
        'guard.status.disabled': '已停用',
        'guard.status.missing': '配额文件未找到',
        'guard.status.invalid': '配额文件无效',
        'guard.status.unreadable': '配额文件不可读',
        'guard.status.storage-unavailable': '守卫设置存储不可用',
        'guard.status.unavailable': '没有守卫数据',
        'guard.disabledNote': '配额守卫已停用，不会自动回退。',
        'guard.unavailableTitle': '无法读取 Magpie 配额快照',
        'guard.unavailableNote': '状态异常时不会按阈值自动回退；不会把缺失数据当作 0% 或默认阈值来伪造触发。明确的 QUOTA 或 ACCOUNT_QUOTA 错误仍可触发强制回退。',
        'guard.storageUnavailableNote': '守卫设置存储当前不可用，不能保存修改，也不会自动回退。',
        'guard.unavailableBackend': '当前后端没有返回 quotaGuard 数据，无法显示或保存守卫设置。请确认后端已更新后刷新。',
        'guard.issueTitle': '提示',
        'guard.ruleTitle': '当前规则',
        'guard.ruleClear': '未触发',
        'guard.ruleTrigger': '将触发回退',
        'guard.ruleDisabled': '已停用，不触发',
        'guard.ruleUnavailable': '数据不可用，不会按阈值回退',
        'guard.ruleUnknown': '暂无压力数据，未判断是否触发',
        'guard.ruleReason': '原因：{reason}',
        'guard.accounts': '可用账号',
        'guard.accountsValue': '{count} 个',
        'guard.unknown': '—',
        'guard.best5h': '5 小时最佳剩余',
        'guard.best7d': '7 天最佳剩余',
        'guard.percentValue': '{value}%',
        'guard.heldNote': 'held 账号已由 Magpie 排除，不计入可用账号或最佳剩余。',
        'guard.currentPath': '当前生效路径',
        'guard.fallbackTitle': '默认兜底（未配置备选时）',
        'guard.scopeTitle': '生效范围',
        'guard.guardedProviders': '守卫生效的提供商',
        'guard.noGuardedProviders': '后端未提供 guardedProviders。',
        'guard.lastSwitchTitle': '最近一次回退切换',
        'guard.lastSwitchNone': '尚未发生回退切换。',
        'guard.lastSwitchAt': '时间',
        'guard.lastSwitchRoute': '切换',
        'guard.lastSwitchReason': '原因',
        'guard.lastSwitchMode': '方式',
        'guard.lastSwitchForced': 'QUOTA 强制',
        'guard.lastSwitchAuto': '自动',
        'guard.lastSwitchNote': '仅显示后端记录的最近一次切换；本页不会模拟模型调用。',
        'guard.reason.5h-reserve': '5 小时窗口剩余达到或低于保留阈值',
        'guard.reason.7d-reserve': '7 天窗口剩余达到或低于保留阈值',
        'guard.reason.ok': '在保留阈值范围内',

        'guard.reason.quota-error': '配额错误触发的强制回退',
        'msg.guardSaved': '配额守卫设置已保存，立即生效；模型草稿保持不变。',
        'msg.guardSavedWarn': '配额守卫设置已保存，但后端返回了警告，请检查当前状态。',
        'msg.guardDiscarded': '已放弃未保存的守卫修改。',
        'error.guardSave': '保存配额守卫设置失败。',
        'confirm.guardRefresh.title': '刷新并放弃未保存的守卫修改？',
        'confirm.guardRefresh.body': '将重新读取当前状态，并重置守卫页里尚未保存的修改。模型配置草稿保持不变。',
        'confirm.guardRefresh.button': '刷新并放弃',
        'confirm.refreshBoth.title': '刷新并放弃未保存的修改？',
        'confirm.refreshBoth.body': '将重新读取当前状态，并丢弃模型配置草稿与尚未保存的守卫修改。',
        'confirm.refreshBoth.button': '刷新并放弃',
        'confirm.guardExit.title': '离开并放弃未保存的守卫修改？',
        'confirm.guardExit.body': '尚未保存的守卫设置会恢复为当前已保存的值。模型配置草稿保持不变。',
        'confirm.guardExit.button': '离开并放弃',
        'confirm.exitBoth.title': '离开并放弃未保存的修改？',
        'confirm.exitBoth.body': '返回会话会丢弃当前模型配置草稿与尚未保存的守卫修改。',
        'confirm.exitBoth.button': '离开并放弃',
        'nav.cost': '成本调度',
        'cost.heading': '成本调度',
        'cost.badgeEnabled': '已开启',
        'cost.badgeDisabled': '已关闭',
        'cost.emptyTitle': '尚未配置成本调度',
        'cost.emptyBody': '当前不会调度。启用后会生成一份默认设置（时区 Asia/Shanghai、周一至周五 09:00–12:00 与 14:00–18:00、倍率 2、无候选），作为模型草稿的一部分；请随后校验并保存或应用。',
        'cost.enable': '启用成本调度',
        'cost.intro': '可选的成本调度：仅在已配置并开启时，根据有效成本为执行角色选择更合适的模型。它不读取真实账单；单价是你自定义的“有效成本单位 / 每百万 token”。',
        'cost.roleScope': '仅调度执行角色：execute 模式主代理与 executor 目标使用 executor 档，helper 目标使用 helper 档；lead/review 主代理、reviewer 与 critic 不调度。helper 通常较轻量，executor 承担更重任务。',
        'cost.costExplanation': '候选档位必须不低于该角色的最低档位。处于峰时窗口内（按所选时区、工作日且不在跳过日期中）时，勾选峰时计价的候选乘以峰时倍率，否则按基础单价；取有效成本最低者，同价按候选顺序。',
        'cost.runtimeNote': '只在新 agent 创建、或该 agent 仍由调度器管理且时段变化时切换；手工选择模型或配额守卫回退后不会抢回。修改属于模型草稿，需校验并保存或应用；关闭时保留配置但不调度。',
        'cost.settingsTitle': '调度设置',
        'cost.enabled': '启用成本调度',
        'cost.enabledOn': '已启用',
        'cost.enabledOff': '已关闭',
        'cost.enabledHint': '关闭后保留全部配置，但不会调度。',
        'cost.timezone': '时区',
        'cost.timezoneAria': '成本调度时区',
        'cost.timezoneHint': 'IANA 时区，例如 Asia/Shanghai。',
        'cost.roleTiers.executor': '执行角色最低档位',
        'cost.roleTiers.helper': '助手角色最低档位',
        'cost.roleTierHint': '低于该档位的候选不会用于此角色。',
        'cost.tier1': '1 · 轻量',
        'cost.tier2': '2 · 标准',
        'cost.tier3': '3 · 高能力',
        'cost.peakTitle': '峰时与倍率',
        'cost.peakMissing': '未配置峰时设置：所有候选都按基础单价计算，不应用峰时倍率。',
        'cost.addPeak': '添加峰时设置',
        'cost.weekdays': '峰值工作日',
        'cost.weekdaysHint': 'ISO 星期：周一=1 … 周日=7；全部不选表示无峰时。',
        'cost.weekday.1': '周一',
        'cost.weekday.2': '周二',
        'cost.weekday.3': '周三',
        'cost.weekday.4': '周四',
        'cost.weekday.5': '周五',
        'cost.weekday.6': '周六',
        'cost.weekday.7': '周日',
        'cost.windows': '峰时窗口',
        'cost.windowsHint': '左闭右开 [start, end)，start 必须早于 end；不支持跨午夜。空列表表示无峰时。',
        'cost.windowStart': '开始',
        'cost.windowEnd': '结束',
        'cost.windowAriaStart': '峰时窗口 {index} 开始时间',
        'cost.windowAriaEnd': '峰时窗口 {index} 结束时间',
        'cost.addWindow': '添加窗口',
        'cost.removeWindow': '移除此窗口',
        'cost.remove': '移除',
        'cost.multiplier': '峰时倍率',
        'cost.multiplierHint': '有限数且大于 0；仅对勾选峰时计价的候选生效。',
        'cost.skipDates': '跳过日期',
        'cost.skipDatesPlaceholder': 'YYYY-MM-DD, YYYY-MM-DD',
        'cost.skipDatesHint': '可选；用逗号分隔有效 YYYY-MM-DD 日期，这些日期不按峰时计费。',
        'cost.candidatesTitle': '候选模型',
        'cost.candidateCount': '{count} / 32',
        'cost.candidatesHint': '顺序即同价时的优先顺序；开启但没有候选时不会调度。',
        'cost.candidatesEmpty': '尚未添加候选。',
        'cost.candidateLabel': '候选 {index}',
        'cost.candidateAlias': '模型别名',
        'cost.candidateAliasAria': '候选 {index} 的模型别名',
        'cost.candidateTier': '档位',
        'cost.candidateTierAria': '候选 {index} 的档位',
        'cost.candidatePrice': '有效单价（成本单位 / 每百万 token）',
        'cost.candidatePriceAria': '候选 {index} 的有效单价',
        'cost.peakAware': '峰时按倍率计价',
        'cost.peakAwareOn': '是',
        'cost.peakAwareOff': '否',
        'cost.peakAwareHint': '仅当启用峰时设置且当前处于峰时时，有效成本 = 单价 × 倍率。',
        'cost.chooseAlias': '选择模型别名',
        'cost.invalidAliasOption': '无效别名：{alias}',
        'cost.aliasMissingHint': '该别名已不在模型草稿中。请选择其他别名或移除此候选。',
        'cost.addCandidate': '添加候选',
        'cost.addLimit': '最多 32 个候选。',
        'cost.addNoAlias': '没有可添加的模型别名（每个别名只能使用一次）。',
        'cost.moveUp': '上移',
        'cost.moveDown': '下移',
        'cost.previewTitle': '实时预览',
        'cost.previewNow': '当前：{date}（{weekday}）{time}，时区 {timezone}',
        'cost.previewPeakActive': '当前处于峰时（倍率 ×{multiplier}）',
        'cost.previewPeakInactive': '当前不处于峰时（按基础单价）',
        'cost.peakReason.peak': '峰时窗口内',
        'cost.peakReason.no-peak': '未配置峰时设置',
        'cost.peakReason.non-peak-weekday': '当前工作日不在峰时列表',
        'cost.peakReason.skip-date': '当前日期在跳过日期中',
        'cost.peakReason.outside-window': '当前不在峰时窗口内',
        'cost.peakReason.invalid-timezone': '时区无效',
        'cost.previewDisabled': '成本调度已关闭，不调度任何角色。',
        'cost.previewRoleExecutor': '执行角色（executor）',
        'cost.previewRoleHelper': '助手角色（helper）',
        'cost.previewRoleTier': '最低档位 {tier}',
        'cost.previewChoice': '将选择 {alias}',
        'cost.previewEffective': '有效成本 {cost}',
        'cost.previewDetail': '档位 {tier} · 基础单价 {basePrice} · 倍率 ×{multiplier}',
        'cost.previewNoCandidate': '没有满足档位要求的候选，不调度。',
        'cost.previewUnavailable': '修正下方字段错误后显示预览。',
        'cost.previewDisclaimer': '预览仅基于当前表单与当前时刻，不会自动计时；有效成本单位不是真实货币，也不代表真实账单。',
        'cost.invalidBeforeSubmit': '成本调度设置存在错误，请先在“成本调度”页修正后再校验、保存或应用。',
        'cost.fixBeforeSubmit': '请先修正“成本调度”页中的错误。',
        'cost.error.object': '必须是一个对象。',
        'cost.error.unknownField': '包含不支持的字段。',
        'cost.error.boolean': '必须是布尔值。',
        'cost.error.required': '此项为必填项。',
        'cost.error.array': '必须是数组。',
        'cost.error.limit': '最多允许 32 个候选。',
        'cost.error.alias': '请选择草稿中已有的模型别名。',
        'cost.error.duplicateAlias': '同一别名不能在候选列表中重复。',
        'cost.error.tier': '档位必须是 1、2 或 3。',
        'cost.error.number': '请输入有效数字。',
        'cost.error.price': '单价必须大于或等于 0。',
        'cost.error.timezone': '请输入有效的 IANA 时区，例如 Asia/Shanghai。',
        'cost.error.weekday': '工作日必须是 1 到 7 的整数（周一=1）。',
        'cost.error.time': '时间格式必须为 HH:MM。',
        'cost.error.windowOrder': '开始时间必须早于结束时间（不支持跨午夜）。',
        'cost.error.multiplier': '倍率必须是大于 0 的有限数。',
        'cost.error.date': '跳过日期必须是有效的 YYYY-MM-DD 日期。',
        'import.error.invalidCostScheduler': '成本调度配置无效：{path}。请检查时区、峰时工作日/窗口/倍率、跳过日期、角色最低档位与候选（别名、档位、单价）。',
      },
      en: {
        title: 'Model Relay',
        subtitle: 'Manage model aliases, collaboration modes, and runtime status for the current DSH profile.',
        'nav.overview': 'Overview', 'nav.models': 'Models & accounts', 'nav.modes': 'Modes', 'nav.guard': 'Quota guard', 'nav.cost': 'Cost routing', 'nav.diagnostics': 'Diagnostics',
        'storage.profile': 'Stored in the DSH profile', 'storage.unknown': 'Storage location not confirmed', 'storage.readOnly': 'Current storage is read-only',
        'action.refresh': 'Refresh', 'action.back': 'Back to chat', 'action.retry': 'Retry', 'action.close': 'Close', 'action.cancel': 'Cancel',
        'action.undo': 'Undo last change', 'action.discard': 'Discard changes', 'action.validate': 'Validate draft', 'action.saveDraft': 'Save draft', 'action.apply': 'Save & apply',
        'action.import': 'Import legacy JSON', 'action.export': 'Export validated JSON', 'action.addAlias': 'Add alias', 'action.addMode': 'New mode',
        'action.manageModels': 'Manage models', 'action.openDiagnostics': 'View diagnostics', 'action.editBindings': 'Edit bindings', 'action.manageProviders': 'Manage APIs, keys & accounts',
        'action.test': 'Test connection', 'action.confirmTest': 'Confirm test', 'action.submitAuth': 'Submit authorization', 'action.openAuth': 'Open provider authorization page ↗',
        'action.login': 'Sign in to {name}', 'action.cancelLogin': 'Cancel sign-in', 'action.refreshStatus': 'Refresh status', 'action.copyAlias': 'Copy from current alias', 'action.createMode': 'Create mode',
        'summary.dirty.title': 'Draft has unsaved changes',
        'summary.dirty.body': 'These changes exist only on this page. Validate the draft, then choose Save draft or Save & apply. An unsaved draft stays only on this page.',
        'summary.dirty.validated': 'The current draft passed validation. Save draft only stages it; after Save & apply, start a new session and choose a relay preset.',
        'summary.active.title': 'Applied and running', 'summary.active.body': 'The applied version is running. Start a new session and choose a relay preset to use it; existing sessions keep their bindings.',
        'summary.startupFailed.title': 'Saved, but failed to start', 'summary.startupFailed.body': 'The current configuration is recorded as applied, but its relay presets are not running. Check diagnostics, then validate and Save & apply again after fixing the issue. Existing sessions keep their bindings.',
        'summary.oldRunning.title': 'The previous version is still running', 'summary.oldRunning.body': 'The current draft is not applied; the previous applied version is still running. Validate and Save & apply, then start a new session and choose a relay preset; existing sessions keep their bindings.',
        'summary.draftRunning.title': 'The draft version is running, but not recorded as applied', 'summary.draftRunning.body': 'Check diagnostics and validate and Save & apply again to record this version; existing sessions keep their bindings.',
        'summary.pending.title': 'Current configuration is not applied', 'summary.pending.body': 'After Save & apply, start a new session and choose a relay preset; existing sessions keep their bindings.',
        'summary.readOnly': 'The current DSH profile storage is not writable. You can inspect configuration and diagnostics, but cannot save, apply, or undo.',
        'runtime.foreign': 'An external relay registration was detected. Existing external presets are preserved and this plugin will not take over automatically; you can still edit and save drafts. Wait for current tasks to finish, then disable the old plugin yourself before returning here to validate and Save & apply.',
        'summary.stat.providers': 'Registered bound providers', 'summary.stat.models': 'Model aliases', 'summary.stat.modes': 'Collaboration modes',
        'status.dirty': 'Draft unsaved', 'status.validated': 'Draft validated', 'status.applied': 'Applied and running', 'status.startupFailed': 'Saved but failed to start', 'status.oldRunning': 'Previous version running', 'status.draftRunning': 'Draft version running', 'status.foreign': 'External registration preserved', 'status.savedPending': 'Draft saved, not applied', 'status.readOnly': 'Read-only',
        'tabs.aliases': 'Model aliases', 'tabs.providers': 'Providers & accounts', 'heading.chooseModel': 'Choose a model',
        'section.flow': 'Role assignments', 'section.aliases': 'Model aliases', 'section.migration': 'Import and export',
        'overview.modeAria': 'Choose a collaboration mode', 'overview.noModes': 'There is no collaboration mode to preview.', 'overview.noModels': 'There are no model aliases yet.', 'overview.unregistered': '{count} bound provider(s) are not registered. You do not need to validate the default example first: open model management, choose a registered provider and available model, or finish native setup in Providers & accounts, then validate the draft.', 'overview.configureModels': 'Configure models',
        'migration.importTitle': 'Import a legacy relay.json', 'migration.importDesc': 'Previewed as a draft only; it is never saved, tested, or applied automatically. Credential fields are rejected.',
        'migration.exportTitle': 'Export a validated draft', 'migration.exportDesc': 'Only the current validated and unchanged draft is exported. API keys, account grants, and provider status are excluded.',
        'import.previewTitle': 'Imported as a draft preview', 'import.previewText': 'The draft from {name} is neither saved nor applied: {models} model aliases and {modes} modes. Validate the draft first.',
        'import.fileAria': 'Choose a legacy relay.json file', 'import.reading': 'Reading the selected file…',
        'export.needValidate': 'Validate the current draft before exporting it.', 'export.stale': 'The draft or revision changed. Validate again before exporting.', 'export.done': 'Downloaded JSON for the validated draft.', 'export.failed': 'Could not create the download. Check whether the browser allows local file downloads.',
        'primary.lead': 'Read-only planner', 'primary.execute': 'Primary executor', 'primary.review': 'Read-only reviewer',
        'slot.executor': 'Executor', 'slot.helper': 'Helper', 'slot.reviewer': 'Reviewer',
        'primaryBadge': 'Primary agent', 'flow.off': 'Disabled', 'flow.optional': 'Optional role', 'flow.aliasLabel': '{title} model alias',
        'flow.reviewOnly': 'Read-only review cannot delegate, write, or run commands.', 'flow.direct': 'The primary agent completes work directly in this mode.', 'flow.adapterDefault': 'Adapter default',
        'flow.backupLabel': 'Backup {index}', 'flow.backupNone': 'None', 'flow.backupAria': '{title} · backup {index}', 'flow.backupPickFirst': 'Choose Backup 1 first', 'flow.backupsLabel': 'Backups',
        'flow.backupsHelpTitle': 'How backups take over',
        'flow.backupsHelpGuard': 'Only while the quota guard is enabled does a role fall back in Backup 1, then Backup 2 order, when its current model reaches the reserve threshold or receives an explicit QUOTA / ACCOUNT_QUOTA error. Direct APIs cannot read balances before a request, so takeover is marked only for the next turn or later steps after that error.',
        'flow.backupsHelpFallback': 'Once a role has backups configured, the guard follows that backup chain instead of appending the default DeepSeek fallback; without backups, the previous default fallback remains.',
        'flow.backupsHelpLimits': 'Each role allows up to two backups; they must differ from the primary and from each other and require a configured role slot. A backup’s route (provider/model/reasoningEffort) must differ from its slot primary and from earlier backups in that slot, even when the alias differs. When executor and helper share the same primary route, their backup lists must match. Turning the quota guard off stops automatic switching, and the original model is never restored automatically.',
        'effort.off': 'Off', 'effort.none': 'None', 'effort.minimal': 'Minimal', 'effort.low': 'Low', 'effort.medium': 'Medium', 'effort.high': 'High', 'effort.xhigh': 'Extra high', 'effort.max': 'Max',
        'route.empty': 'No record yet',
        'mode.role.lead': 'The lead is read-only and requires an executor. It can delegate only to configured roles.',
        'mode.role.execute': 'The primary agent can execute work within the current sandbox, approval, and quota policies.',
        'mode.role.review': 'Read and search only; all execution and delegation tools are disabled.',
        'mode.nameLabel': 'Preset name', 'mode.extra': 'Additional instructions', 'mode.currentInstruction': 'Instructions for this mode', 'mode.allInstruction': 'Instructions for all modes', 'mode.instructionHint': 'Additional instructions never relax tool permissions. Do not enter keys or tokens.',
        'mode.roleLabel': 'Primary agent permissions · fixed after creation', 'mode.note': 'Validate the draft after changing role bindings. Independent review stays read-only. After Save & apply, new sessions use the new bindings while existing sessions keep their earlier preset version.',
        'add.aliasLabel': 'New alias', 'add.aliasPlaceholder': 'Start with a letter; use letters, numbers, underscores, or hyphens', 'add.modeLabel': 'Mode ID', 'add.modePlaceholder': 'Lowercase letters or digits, joined by single hyphens', 'add.reserved': 'This name is reserved.', 'add.exists': 'That name already exists.', 'add.invalid': 'That name has an invalid format. Follow the hint in the field.',
        'aliases.usedByModes': 'Modes using this alias', 'aliases.notBound': 'Not bound yet. Choose a role in Modes.', 'aliases.needProvider': 'Cannot find a model or need a new endpoint?', 'aliases.empty': 'There are no model aliases. Add one or import a legacy JSON draft.',
        'field.provider': 'Provider', 'field.modelId': 'Model ID', 'field.effort': 'Reasoning effort', 'field.catalog': 'Choose from provider catalog', 'field.currentMode': 'Current mode', 'field.allModes': 'All modes',
        'provider.registered': 'Registered', 'provider.unregistered': 'Not registered', 'provider.configError': 'Configuration error',
        'provider.effortUnconfirmed': 'not confirmed',
        'model.catalogPlaceholder': 'Choose a model to fill the ID', 'model.confirmTitle': 'Send one model request?', 'model.confirmBody': 'Sends only “Reply OK.” with at most 32 tokens. This consumes quota and sends no conversation content.', 'model.testBadge': 'Connected · {ms} ms', 'model.testSuccess': 'The model for {name} responded in {ms} ms.', 'model.testDisabled': 'A model ID and a registered provider are required.', 'model.providerUnregistered': 'This provider is not registered, so its model catalog and connection test are unavailable. Choose a registered provider, or open Providers & accounts below to finish native DSH setup; validate the draft after editing.',
        'accounts.heading': 'Accounts & providers', 'accounts.statusLabel': 'View connection status',
        'accounts.note': 'The native DSH settings below affect every session sharing this provider. To add a custom model API, choose its protocol and fill in Base URL, model ID, and key. DSH stores credentials. Refresh status when done, then bind an alias.',
        'accounts.loginDeepSeek': 'Sign in to DeepSeek account', 'accounts.loginHelp': 'Refresh status after signing in. DSH manages account routing and does not support a custom endpoint for it.', 'accounts.loginUnavailable': 'This DSH has no account sign-in entry available.', 'accounts.noSignIn': 'This DSH does not provide account sign-in here. Use the native settings below.', 'accounts.none': 'No provider status is available.', 'native.missing': 'Model settings are not loaded in this DSH, so providers cannot be edited here.',
        'oauth.notAvailable': 'This provider does not offer account sign-in. Use the native settings below for available API options.', 'oauth.override': 'This route prefers its API key. Account authorization will not override the existing key.', 'oauth.waiting': 'Waiting for authorization', 'oauth.progressAria': 'Waiting for authorization', 'oauth.open': 'Open provider authorization page ↗', 'oauth.submit': 'Submit authorization', 'oauth.saved': 'Authorization saved. Check provider registration and key override status.', 'oauth.cancelled': 'Sign-in cancelled.', 'oauth.incomplete': 'Authorization did not complete. Please sign in again.',
        'diag.currentSession': 'Current session', 'diag.localBadge': 'Read locally', 'diag.noSession': 'There is no active session to read. Open a session and refresh.', 'diag.noPreset': 'No preset selected', 'diag.retained': 'Earlier version retained', 'diag.matches': 'Request matches saved configuration', 'diag.differs': 'Request differs from saved configuration',
        'diag.savedPrimary': 'Saved draft primary model', 'diag.expected': 'Bound session target', 'diag.actual': 'Current selection', 'diag.header': 'Latest request header', 'diag.headerNote': 'The header reflects the most recently prepared call. Manual selection, independent quota guards, and older sessions can change the effective route.',
        'diag.viewDetails': 'View runtime details', 'diag.noDetails': 'No runtime details are available.',
        'diag.application': 'Application and registration status', 'diag.storage': 'Configuration storage', 'diag.storageProfile': 'Current DSH profile (independent storage)', 'diag.storageUnknown': 'Not confirmed (backend update required)', 'diag.runtime': 'Running version', 'diag.runtime.applied': 'Applied version is running', 'diag.runtime.draft': 'Draft version is running (not recorded as applied)', 'diag.runtime.oldApplied': 'The previous applied version is still running; the current draft is not applied', 'diag.runtime.none': 'No relay presets are currently running', 'diag.runtime.startupFailed': 'Saved but failed to start; the applied version is not running', 'diag.noPresets': 'No relay presets are registered. After Save & apply, new sessions can choose collaboration modes.', 'diag.cleanupNote': 'Applying registers only relay presets managed by this plugin. Disabling or uninstalling releases only this plugin’s own runtime registrations; drafts, the applied configuration, and history in the current profile remain, and re-enabling in the same profile restores the last applied version.', 'diag.boundProviders': 'Bound providers',
        'save.needDirty': 'There are no draft changes to save.', 'save.readOnly': 'The current DSH profile storage is not writable.', 'apply.needValidate': 'Validate the current draft before saving and applying.', 'apply.readOnly': 'The current DSH profile storage is not writable.', 'apply.noChanges': 'The current configuration is applied; there are no changes to apply.', 'undo.none': 'There is no history to undo.', 'undo.readOnly': 'The current DSH profile storage is not writable.',
        'footer.persistNote': 'Save draft writes only to the current profile and leaves active routing unchanged. Save & apply never tests models or starts authorization automatically.', 'footer.applyHint': 'Save & apply updates the relay presets managed by this plugin and makes them available to new sessions.',
        'busy.read': 'Reading configuration', 'busy.validate': 'Validating configuration, model catalog, and reasoning effort', 'busy.saveDraft': 'Saving draft', 'busy.apply': 'Saving and applying', 'busy.undo': 'Undoing and applying again', 'busy.test': 'Testing connection', 'busy.import': 'Reading the selected file',
        'msg.validationPassed': 'Validation passed. You can now export the validated draft, or confirm Save & apply.', 'msg.validationFailed': 'Validation found {count} issue(s):', 'msg.draftSaved': 'Draft saved to the current profile; it is not applied yet. New sessions will not use an unapplied draft.', 'msg.appliedWithNewSession': 'Saved and applied. Start a new session and choose a relay preset; existing sessions keep their bindings.', 'msg.undoneWithNewSession': 'Undid and applied the previous version. Start a new session and choose a relay preset; existing sessions keep their bindings.', 'msg.savedNotApplied': 'Configuration saved, but not applied yet. Check runtime diagnostics.', 'msg.draftSavedApplied': 'Draft saved; the applied version is currently running.', 'msg.startupFailed': 'Configuration saved, but its relay presets failed to start or are not running. Check diagnostics, fix the issue, then validate and Save & apply again.',
        'msg.externalChanged': 'Another page or operation changed the configuration. Save your draft first, or discard changes and refresh.', 'msg.sessionChanged': 'The active session changed; your unsaved draft is still here. Save or discard it, then refresh for the latest diagnostics.', 'msg.imported': 'Loaded as a draft preview; not saved or applied yet. Validate the draft.', 'msg.discarded': 'Discarded the unsaved changes.',
        'confirm.apply.title': 'Save and apply the current configuration?', 'confirm.apply.body': 'This saves the draft and updates the relay presets managed by this plugin. Running sessions keep their bindings; start a new session and choose a relay preset. It sends no test requests.', 'confirm.apply.button': 'Confirm save & apply',
        'confirm.undo.title': 'Undo the most recent configuration change?', 'confirm.undo.body': 'This restores the previous version and tries to apply it again. It affects only this plugin’s configuration and registrations; existing sessions keep their bindings.', 'confirm.undo.button': 'Confirm undo',
        'confirm.discard.title': 'Discard unsaved changes?', 'confirm.discard.body': 'The draft will return to the configuration saved in the current profile.', 'confirm.discard.button': 'Discard changes',
        'confirm.refresh.title': 'Refresh and discard unsaved changes?', 'confirm.refresh.body': 'This rereads the current profile and discards the draft on this page.', 'confirm.refresh.button': 'Refresh and discard',
        'confirm.exit.title': 'Leave and discard unsaved changes?', 'confirm.exit.body': 'Save the draft to keep these changes. Returning to chat discards the current draft.', 'confirm.exit.button': 'Leave and discard',
        'confirm.import.title': 'Importing replaces the current draft. Continue?', 'confirm.import.body': 'The selected legacy JSON becomes a new draft preview only; it is not saved, tested, or applied automatically.', 'confirm.import.button': 'Choose file',
        'error.connect': 'Cannot connect to the model relay center. Check the current DSH page and plugin status.', 'error.unknown': 'The operation failed. Please try again.', 'error.loadTitle': 'Cannot read configuration', 'error.loadBody': 'Check the plugin status and page permissions, then retry.', 'error.importRead': 'The selected file could not be read.',
        'import.error.tooLarge': 'The file exceeds the {max} KB import limit.', 'import.error.invalidJson': 'The file is not valid JSON.', 'import.error.invalidShape': 'The file is not a recognizable relay configuration draft.', 'import.error.invalidVersion': 'Only legacy relay.json files with version 1 are supported.', 'import.error.invalidType': 'A setting has the wrong type: {path}.', 'import.error.missingKey': 'A required setting is missing: {path}.', 'import.error.missingModels': 'Configuration needs at least one model alias.', 'import.error.missingModes': 'Configuration needs at least one collaboration mode.', 'import.error.limitExceeded': 'Content exceeds the allowed limit (at most {max}).', 'import.error.invalidAlias': 'Invalid model alias name: {path}.', 'import.error.invalidModeId': 'Invalid or reserved mode ID: {path}.', 'import.error.invalidValue': 'Invalid configuration value: {path}.', 'import.error.danglingReference': 'A binding points to an unknown model alias: {path}.', 'import.error.missingExecutor': 'A mode with the lead role requires an executor.', 'import.error.reviewDelegation': 'Read-only review modes cannot configure delegation targets.', 'import.error.credentials': 'The file contains a credential or credential-like field and was rejected. Manage keys and account authorization in DSH model settings.', 'import.error.unknownKey': 'Unsupported field: {field}.', 'import.error.unverified': 'Only the current validated and unchanged draft can be exported. Validate it again.',
        'import.error.invalidBackup': 'Invalid backup model configuration: {path}. Each slot allows at most two existing, distinct aliases that differ from the slot primary and only for configured role slots; a backup route must differ from its slot primary and earlier backups in that slot even with a different alias, and when executor and helper share the same route their backup lists must match in order.',
        'action.saveGuard': 'Save guard settings',
        'action.reloadGuard': 'Reload saved settings',
        'action.discardGuard': 'Discard guard edits',
        'busy.guardSave': 'Saving quota guard settings',
        'guard.heading': 'Magpie Codex quota guard',
        'guard.optionalBadge': 'Optional',
        'guard.intro': 'This is the optional Magpie Codex quota guard. It is enabled by default with a 5% remaining threshold for both the 5-hour and 7-day windows. It only reads the local Magpie quota snapshot (read-only); it does not read credentials, modify Magpie, or automatically upgrade back to GPT.',
        'guard.scope': 'It applies only to relay presets managed by this plugin, and only when the current provider is listed in guardedProviders and the model ID starts with codex/ (for example magpie-responses or magpie). When a role has backup models configured, the guard prefers that backup chain; protected Magpie Codex roles without backups still use the default fallback deepseek-account / deepseek-flash / high.',
        'guard.immediate': 'Saving guard settings takes effect immediately. It does not require Save draft or Save & apply, and it never changes the model draft.',
        'guard.afterFallback': 'After a fallback, you must manually switch back to GPT or start a new session to have a chance to use GPT again; a new session’s own primary model is still checked by the guard.',
        'guard.edges': 'Fallback triggers when all Codex accounts are held. Empty or unrecognized quota data does not trigger threshold fallback. A missing or invalid file also does not trigger threshold fallback, but explicit QUOTA or ACCOUNT_QUOTA errors can still trigger fallback. Backups apply only while the quota guard is enabled; turning the guard off stops automatic switching, and it never automatically switches back to the original model.',
        'guard.reason.no-usable-codex-account': 'No usable, non-held Codex account',
        'guard.settingsTitle': 'Guard settings',
        'guard.formBadge': 'Separate from model config drafts',
        'guard.saveHint': 'This form edits only quota guard settings. Save draft and Save & apply still apply only to the model configuration draft.',
        'guard.enabled': 'Enable the quota guard',
        'guard.enabledOn': 'Enabled',
        'guard.enabledOff': 'Off',
        'guard.enabledHint': 'When off, quota is not checked and no automatic fallback occurs. Saving takes effect immediately.',
        'guard.reserve5h': '5-hour window · remaining threshold %',
        'guard.reserve7d': '7-day window · remaining threshold %',
        'guard.reserveHint': 'Integer 0–100, default 5. Fallback triggers when the best account’s remaining percentage in the window is at or below this threshold; 0 and 100 are valid.',
        'guard.pathLabel': 'Magpie quota file path',
        'guard.pathHint': 'Default ~/.config/magpie/quotas.json; ~ means your home directory, and custom paths are supported. The guard only reads the Magpie quotas.json quota snapshot as read-only — it does not read credentials or modify Magpie. A missing or invalid path/file shows a warning and never triggers automatic fallback. Only local filesystem paths are accepted (UNC, device, and namespace paths are rejected).',
        'guard.pathPlaceholder': '~/.config/magpie/quotas.json',
        'guard.error.integer': 'Enter an integer from 0 to 100.',
        'guard.error.range': 'Enter an integer between 0 and 100.',
        'guard.error.required': 'Enter the Magpie quota file path.',
        'guard.error.control': 'The path cannot contain line breaks or control characters.',
        'guard.error.unsafe': 'Only local filesystem paths are supported; UNC, device, and namespace paths are not allowed.',
        'guard.error.limit': 'The path is too long. Shorten it and try again.',
        'guard.error.invalid': 'The guard settings are invalid. Fix the form before saving.',
        'guard.unsaved': 'Guard settings have unsaved edits',
        'guard.savedState': 'Guard settings saved',
        'guard.saveDisabled.invalid': 'Fix the errors in the form first.',
        'guard.saveDisabled.unchanged': 'There are no guard changes to save.',
        'guard.saveDisabled.readOnly': 'Guard settings cannot be saved right now.',
        'guard.saveDisabled.conflict': 'Guard settings changed elsewhere. Reload the saved settings first.',
        'guard.conflictTitle': 'Guard settings changed elsewhere',
        'guard.conflictBody': 'Your unsaved edits here are based on an older version. They are kept, but saving is disabled so they cannot overwrite the external update. Reload the saved settings or refresh the page before editing again.',
        'guard.statusTitle': 'Current Magpie status',
        'guard.status.ok': 'Healthy',
        'guard.status.disabled': 'Disabled',
        'guard.status.missing': 'Quota file not found',
        'guard.status.invalid': 'Quota file invalid',
        'guard.status.unreadable': 'Quota file unreadable',
        'guard.status.storage-unavailable': 'Guard storage unavailable',
        'guard.status.unavailable': 'No guard data',
        'guard.disabledNote': 'The quota guard is disabled and will not trigger a fallback.',
        'guard.unavailableTitle': 'Cannot read the Magpie quota snapshot',
        'guard.unavailableNote': 'When the snapshot is unavailable, no threshold-based fallback occurs. Missing data is never treated as 0% or a default threshold to fabricate a trigger. Explicit QUOTA or ACCOUNT_QUOTA errors can still force a fallback.',
        'guard.storageUnavailableNote': 'Quota guard storage is currently unavailable. Settings cannot be saved, and no automatic fallback occurs.',
        'guard.unavailableBackend': 'The current backend did not return quotaGuard data, so guard settings cannot be shown or saved. Confirm the backend is updated, then refresh.',
        'guard.issueTitle': 'Notice',
        'guard.ruleTitle': 'Current rule',
        'guard.ruleClear': 'Not triggered',
        'guard.ruleTrigger': 'Fallback will trigger',
        'guard.ruleDisabled': 'Disabled — not triggered',
        'guard.ruleUnavailable': 'Data unavailable — no threshold fallback',
        'guard.ruleUnknown': 'No pressure data yet; trigger state unknown',
        'guard.ruleReason': 'Reason: {reason}',
        'guard.accounts': 'Usable accounts',
        'guard.accountsValue': '{count}',
        'guard.unknown': '—',
        'guard.best5h': 'Best 5-hour remaining',
        'guard.best7d': 'Best 7-day remaining',
        'guard.percentValue': '{value}%',
        'guard.heldNote': 'Held accounts are already excluded by Magpie and are not counted in usable accounts or best remaining percentages.',
        'guard.currentPath': 'Active path',
        'guard.fallbackTitle': 'Default fallback (when no backups are configured)',
        'guard.scopeTitle': 'Scope',
        'guard.guardedProviders': 'Providers covered by the guard',
        'guard.noGuardedProviders': 'The backend did not provide guardedProviders.',
        'guard.lastSwitchTitle': 'Most recent fallback switch',
        'guard.lastSwitchNone': 'No fallback switch has occurred yet.',
        'guard.lastSwitchAt': 'Time',
        'guard.lastSwitchRoute': 'Switch',
        'guard.lastSwitchReason': 'Reason',
        'guard.lastSwitchMode': 'Mode',
        'guard.lastSwitchForced': 'QUOTA forced',
        'guard.lastSwitchAuto': 'Automatic',
        'guard.lastSwitchNote': 'This shows only the most recent switch recorded by the backend; this page never simulates model calls.',
        'guard.reason.5h-reserve': '5-hour remaining reached or fell below the reserve threshold',
        'guard.reason.7d-reserve': '7-day remaining reached or fell below the reserve threshold',
        'guard.reason.ok': 'Within reserve thresholds',

        'guard.reason.quota-error': 'Forced fallback after a quota error',
        'msg.guardSaved': 'Quota guard settings saved and now in effect; the model draft is unchanged.',
        'msg.guardSavedWarn': 'Quota guard settings saved, but the backend returned a warning. Check the current status.',
        'msg.guardDiscarded': 'Discarded unsaved guard edits.',
        'error.guardSave': 'Could not save quota guard settings.',
        'confirm.guardRefresh.title': 'Refresh and discard unsaved guard edits?',
        'confirm.guardRefresh.body': 'This rereads the current status and resets unsaved edits on the guard page. The model configuration draft is unchanged.',
        'confirm.guardRefresh.button': 'Refresh and discard',
        'confirm.refreshBoth.title': 'Refresh and discard unsaved changes?',
        'confirm.refreshBoth.body': 'This rereads the current status and discards both the model configuration draft and unsaved guard edits.',
        'confirm.refreshBoth.button': 'Refresh and discard',
        'confirm.guardExit.title': 'Leave and discard unsaved guard edits?',
        'confirm.guardExit.body': 'Unsaved guard settings return to their currently saved values. The model configuration draft is unchanged.',
        'confirm.guardExit.button': 'Leave and discard',
        'confirm.exitBoth.title': 'Leave and discard unsaved changes?',
        'confirm.exitBoth.body': 'Returning to chat discards the current model configuration draft and unsaved guard edits.',
        'confirm.exitBoth.button': 'Leave and discard',
        'nav.cost': 'Cost routing',
        'cost.heading': 'Cost routing',
        'cost.badgeEnabled': 'On',
        'cost.badgeDisabled': 'Off',
        'cost.emptyTitle': 'Cost routing is not configured',
        'cost.emptyBody': 'Nothing is scheduled yet. Enabling creates default settings (Asia/Shanghai, weekdays 1–5, 09:00–12:00 and 14:00–18:00, multiplier 2, no candidates) as part of the model draft; validate and save or apply afterwards.',
        'cost.enable': 'Enable cost routing',
        'cost.intro': 'Optional cost routing: only when configured and enabled, it picks a more suitable model for executor roles by effective cost. It does not read actual billing; prices are configurable effective cost units per million tokens.',
        'cost.roleScope': 'Only execution roles are scheduled: the primary agent in execute modes and executor targets use the executor tier, while helper targets use the helper tier; lead/review primaries, reviewer, and critic are not scheduled. Helper is typically lighter while executor takes heavier work.',
        'cost.costExplanation': 'Candidates must meet the role minimum tier. During a peak window (per the chosen timezone, weekday, and not a skip date), peak-aware candidates are multiplied by the peak multiplier; otherwise the base price applies. The lowest effective cost wins, with candidate order breaking ties.',
        'cost.runtimeNote': 'Switching happens only when a new agent is created or while a scheduler-managed agent crosses a period change; manual model choices and quota guard fallbacks are not taken back. Changes are part of the model draft and require validation and save or apply; turning it off keeps the configuration but schedules nothing.',
        'cost.settingsTitle': 'Scheduling settings',
        'cost.enabled': 'Enable cost routing',
        'cost.enabledOn': 'Enabled',
        'cost.enabledOff': 'Off',
        'cost.enabledHint': 'When off, all settings are kept but nothing is scheduled.',
        'cost.timezone': 'Timezone',
        'cost.timezoneAria': 'Cost routing timezone',
        'cost.timezoneHint': 'IANA timezone, for example Asia/Shanghai.',
        'cost.roleTiers.executor': 'Executor minimum tier',
        'cost.roleTiers.helper': 'Helper minimum tier',
        'cost.roleTierHint': 'Candidates below this tier are not used for this role.',
        'cost.tier1': '1 · Light',
        'cost.tier2': '2 · Standard',
        'cost.tier3': '3 · High capability',
        'cost.peakTitle': 'Peak periods and multiplier',
        'cost.peakMissing': 'No peak policy: every candidate uses its base price and no peak multiplier applies.',
        'cost.addPeak': 'Add peak policy',
        'cost.weekdays': 'Peak weekdays',
        'cost.weekdaysHint': 'ISO weekdays: Monday=1 … Sunday=7; clearing all means no peak days.',
        'cost.weekday.1': 'Monday',
        'cost.weekday.2': 'Tuesday',
        'cost.weekday.3': 'Wednesday',
        'cost.weekday.4': 'Thursday',
        'cost.weekday.5': 'Friday',
        'cost.weekday.6': 'Saturday',
        'cost.weekday.7': 'Sunday',
        'cost.windows': 'Peak windows',
        'cost.windowsHint': 'Start inclusive, end exclusive [start, end); start must be earlier than end. Overnight windows are not supported. An empty list means no peak windows.',
        'cost.windowStart': 'Start',
        'cost.windowEnd': 'End',
        'cost.windowAriaStart': 'Peak window {index} start time',
        'cost.windowAriaEnd': 'Peak window {index} end time',
        'cost.addWindow': 'Add window',
        'cost.removeWindow': 'Remove this window',
        'cost.remove': 'Remove',
        'cost.multiplier': 'Peak multiplier',
        'cost.multiplierHint': 'A finite number greater than 0; applies only to peak-aware candidates during peak.',
        'cost.skipDates': 'Skip dates',
        'cost.skipDatesPlaceholder': 'YYYY-MM-DD, YYYY-MM-DD',
        'cost.skipDatesHint': 'Optional; comma-separated valid YYYY-MM-DD dates that never use peak pricing.',
        'cost.candidatesTitle': 'Candidate models',
        'cost.candidateCount': '{count} / 32',
        'cost.candidatesHint': 'Order breaks equal-cost ties; an enabled scheduler with no candidates schedules nothing.',
        'cost.candidatesEmpty': 'No candidates yet.',
        'cost.candidateLabel': 'Candidate {index}',
        'cost.candidateAlias': 'Model alias',
        'cost.candidateAliasAria': 'Model alias for candidate {index}',
        'cost.candidateTier': 'Tier',
        'cost.candidateTierAria': 'Tier for candidate {index}',
        'cost.candidatePrice': 'Effective price (cost units / million tokens)',
        'cost.candidatePriceAria': 'Effective price for candidate {index}',
        'cost.peakAware': 'Apply peak multiplier',
        'cost.peakAwareOn': 'Yes',
        'cost.peakAwareOff': 'No',
        'cost.peakAwareHint': 'Effective cost = price × multiplier only when a peak policy is enabled and the current time is in peak.',
        'cost.chooseAlias': 'Choose a model alias',
        'cost.invalidAliasOption': 'Missing alias: {alias}',
        'cost.aliasMissingHint': 'This alias is no longer in the model draft. Choose another alias or remove this candidate.',
        'cost.addCandidate': 'Add candidate',
        'cost.addLimit': 'At most 32 candidates.',
        'cost.addNoAlias': 'No model alias is available to add (each alias can be used once).',
        'cost.moveUp': 'Move up',
        'cost.moveDown': 'Move down',
        'cost.previewTitle': 'Live preview',
        'cost.previewNow': 'Now: {time} on {date} ({weekday}), timezone {timezone}',
        'cost.previewPeakActive': 'Currently in peak (×{multiplier} multiplier)',
        'cost.previewPeakInactive': 'Currently outside peak (base price)',
        'cost.peakReason.peak': 'Inside a peak window',
        'cost.peakReason.no-peak': 'No peak policy configured',
        'cost.peakReason.non-peak-weekday': 'Weekday is not a peak weekday',
        'cost.peakReason.skip-date': 'Today is a skipped date',
        'cost.peakReason.outside-window': 'Outside the peak windows',
        'cost.peakReason.invalid-timezone': 'Invalid timezone',
        'cost.previewDisabled': 'Cost routing is off; no role is scheduled.',
        'cost.previewRoleExecutor': 'Executor role',
        'cost.previewRoleHelper': 'Helper role',
        'cost.previewRoleTier': 'Minimum tier {tier}',
        'cost.previewChoice': 'Would choose {alias}',
        'cost.previewEffective': 'Effective cost {cost}',
        'cost.previewDetail': 'Tier {tier} · base price {basePrice} · multiplier ×{multiplier}',
        'cost.previewNoCandidate': 'No candidate meets the tier requirement; not scheduled.',
        'cost.previewUnavailable': 'Fix the field errors below to show the preview.',
        'cost.previewDisclaimer': 'The preview reflects the current form at this instant and does not tick automatically; effective cost units are not real currency or actual billing.',
        'cost.invalidBeforeSubmit': 'Cost routing has invalid settings. Fix them on the Cost routing tab before validating, saving, or applying.',
        'cost.fixBeforeSubmit': 'Fix the errors on the Cost routing tab first.',
        'cost.error.object': 'Must be an object.',
        'cost.error.unknownField': 'This field is not supported.',
        'cost.error.boolean': 'Must be true or false.',
        'cost.error.required': 'This field is required.',
        'cost.error.array': 'Must be a list.',
        'cost.error.limit': 'At most 32 candidates are allowed.',
        'cost.error.alias': 'Choose an alias that exists in this draft.',
        'cost.error.duplicateAlias': 'The same alias cannot appear twice.',
        'cost.error.tier': 'Tier must be 1, 2, or 3.',
        'cost.error.number': 'Enter a valid number.',
        'cost.error.price': 'Price must be greater than or equal to 0.',
        'cost.error.timezone': 'Enter a valid IANA timezone, such as Asia/Shanghai.',
        'cost.error.weekday': 'Weekdays must be integers from 1 to 7 (Monday=1).',
        'cost.error.time': 'Time must use HH:MM.',
        'cost.error.windowOrder': 'Start must be earlier than end (overnight windows are not supported).',
        'cost.error.multiplier': 'Multiplier must be a finite number greater than 0.',
        'cost.error.date': 'Skip dates must be valid YYYY-MM-DD dates.',
        'import.error.invalidCostScheduler': 'Invalid cost routing configuration: {path}. Check the timezone, peak weekdays/windows/multiplier, skip dates, role minimum tiers, and candidates (alias, tier, price).',
      },
    }
    function relayErrorText(error, t) {
      if (!error || !error.code) return t('error.importRead')
      const message = t('import.error.' + error.code, error.params || {})
      return message === 'import.error.' + error.code ? (error.message || t('error.unknown')) : message
    }
    function Flow({ config, mode, t, change, changeBackup }) {
      const m = config.modes[mode]
      if (!m) return null
      const primaryNames = { lead: t('primary.lead'), execute: t('primary.execute'), review: t('primary.review') }
      const slotNames = { executor: t('slot.executor'), helper: t('slot.helper'), reviewer: t('slot.reviewer') }
      const children = m.role === 'review' ? [] : Object.keys(slotNames).filter(id => change || m[id])
      const models = Object.keys(config.models)
      const modelMeta = alias => {
        const model = config.models[alias]
        return model ? [model.model, model.provider, effortsLabel(model.reasoningEffort, t)].filter(Boolean).join(' · ') : ''
      }
      function backupSummary(slot) {
        const backupField = backupFieldOf(slot)
        const backups = backupField && Array.isArray(m[backupField]) ? m[backupField] : []
        if (backups.length === 0) return null
        return box('dmr-backups-readonly',
          sub(t('flow.backupsLabel')),
          ...backups.map((alias, index) => h('div', { key: slot + '-backup-' + index, className: 'dmr-backup-summary' },
            wrap(badge(t('flow.backupLabel', { index: index + 1 }), 'blue'), strong(alias)),
            modelMeta(alias) ? sub(modelMeta(alias)) : null)))
      }
      function node(slot) {
        const primary = slot === 'primary'
        const required = primary || (m.role === 'lead' && slot === 'executor')
        const title = primary ? primaryNames[m.role] : slotNames[slot]
        const alias = primary ? m.primary : m[slot]
        const model = config.models[alias]
        const options = models.map(k => [k, k])
        if (!required) options.unshift(['', t('flow.off')])
        const backupField = backupFieldOf(slot)
        const backups = backupField && Array.isArray(m[backupField]) ? m[backupField] : []
        const backupEditors = change && changeBackup && alias && backupField ? box('dmr-backups',
          ...[0, 1].map(index => {
            const value = backups[index] || ''
            const choices = [['', t('flow.backupNone')], ...backupAliasOptions(m, slot, index, models, config.models).map(k => [k, k])]
            const selected = value ? config.models[value] : null
            const pickFirst = index === 1 && !backups[0]
            return h('div', { key: slot + '-backup-editor-' + index, className: 'dmr-backup', title: pickFirst ? t('flow.backupPickFirst') : undefined },
              field(t('flow.backupLabel', { index: index + 1 }),
                select(value, choices, v => changeBackup(slot, index, v), { 'aria-label': t('flow.backupAria', { title, index: index + 1 }), disabled: pickFirst, title: pickFirst ? t('flow.backupPickFirst') : undefined }),
                selected ? modelMeta(value) : null))
          })) : null
        return h('div', { className: 'dmr-node' + (primary ? ' primary' : '') + (!alias ? ' optional' : ''), key: slot },
          row(glyph(primary ? 'cluster' : slot === 'reviewer' ? 'shield' : 'layers'), strong(title), primary && badge(t('primaryBadge'), 'blue')),
          change ? select(alias, options, v => change(slot, v), { 'aria-label': t('flow.aliasLabel', { title }) }) : strong(alias),
          model ? box('dmr-description', model.model, sub(model.provider + ' · ' + effortsLabel(model.reasoningEffort, t))) : sub(t('flow.optional')),
          backupEditors,
          !changeBackup ? backupSummary(slot) : null)
      }
      return box('dmr-flow' + (children.length ? '' : ' single'), node('primary'), children.length > 0 && box('dmr-branches', ...children.map(node)),
        children.length === 0 && sub(m.role === 'review' ? t('flow.reviewOnly') : t('flow.direct')))
    }
    function Authorization({ provider, call, done, report, t }) {
      const [attempt, setAttempt] = useState(null)
      const answer = useRef(null)
      const id = attempt && attempt.id
      async function begin() {
        try { setAttempt({ state: 'starting' }); setAttempt(await call({ action: 'login', provider: provider.id })) }
        catch (e) { setAttempt(null); report(e.message, true) }
      }
      useEffect(() => {
        if (!id) return
        let alive = true, timer, finished = false
        async function follow() {
          try {
            const part = await call({ action: 'authorization', id })
            if (!alive) return
            if (part.state !== 'waiting') {
              finished = true; setAttempt(null)
              if (part.state === 'authorized') done(t('oauth.saved'))
              else report(part.state === 'cancelled' ? t('oauth.cancelled') : t('oauth.incomplete'), true)
            } else { setAttempt({ ...part, id }); timer = setTimeout(follow, 1200) }
          } catch (e) { if (alive) { setAttempt(null); report(e.message, true) } }
        }
        follow()
        return () => { alive = false; clearTimeout(timer); if (!finished) call({ action: 'authorization', id, stop: true }).catch(() => {}) }
      }, [id])
      async function submit(e) {
        e.preventDefault()
        if (!answer.current) return
        const value = answer.current.value
        answer.current.value = ''
        try { await call({ action: 'authorization', id, prompt: attempt.prompt.id, answer: value }) }
        catch (e) { report(e.message, true) }
      }
      const q = attempt && attempt.prompt
      if (!provider.oauth) return sub(t('oauth.notAvailable'))
      return box('dmr-stack', provider.override && sub(t('oauth.override')),
        !attempt ? wrap(btn(t('action.login', { name: provider.name }), begin, { icon: 'external' })) : box('dmr-callout info dmr-stack',
          h('progress', { 'aria-label': t('oauth.progressAria') }), wrap(strong(t('oauth.waiting')), btn(t('action.cancelLogin'), () => setAttempt(null), { kind: 'quiet' })),
          attempt.message, attempt.url && h('a', { href: attempt.url, target: '_blank', rel: 'noopener noreferrer' }, t('action.openAuth')), attempt.code && strong(attempt.code),
          q && h('form', { key: q.id, onSubmit: submit }, field(q.message, q.options ? h('select', { ref: answer, className: 'dmr-input', defaultValue: '' }, q.options.map(o => h('option', { key: o.id, value: o.id }, o.label))) : h('input', { ref: answer, className: 'dmr-input', type: 'password', autoComplete: 'new-password', required: true })), h('button', { className: 'dmr-btn', type: 'submit' }, t('action.submitAuth')))))
    }
    function Providers({ data, call, ctx, t, render, report, refresh }) {
      const [pid, choose] = useState('deepseek-account')
      const list = Array.isArray(data.providers) ? data.providers : []
      const selected = list.find(p => p.id === pid) || list[0]
      let login, native = false
      try { login = ctx.get && ctx.get('accountSignIn') } catch { login = undefined }
      try { native = !!ctx.slots.entries && ctx.slots.entries('settings.section').some(e => e.options && e.options.id === 'models') } catch { native = false }
      return box('dmr-stack', heading(t('accounts.heading'), btn(t('action.refreshStatus'), () => refresh(), { icon: 'refresh' })),
        selected ? box('dmr-card dmr-stack', field(t('accounts.statusLabel'), select(selected.id, list.map(p => [p.id, p.id + (p.registered ? '' : ' · ' + t('provider.unregistered'))]), choose)),
          wrap(strong(selected.name), badge(selected.registered ? t('provider.registered') : t('provider.unregistered'), selected.registered ? 'good' : 'warn'), selected.auth && badge(selected.auth), selected.protocol && badge(selected.protocol), selected.error && badge(t('provider.configError'), 'warn')),
          selected.id === 'deepseek-account' ? wrap(btn(t('accounts.loginDeepSeek'), () => { try { login.open() } catch (e) { report(e.message || t('error.unknown'), true) } }, { disabled: !login, icon: 'external' }), sub(login ? t('accounts.loginHelp') : t('accounts.loginUnavailable'))) :
            h(Authorization, { key: selected.id, provider: selected, call, report, t, done: text => refresh(text) }),
          login === undefined && selected.id === 'deepseek-account' && sub(t('accounts.noSignIn'))) : box('dmr-card', sub(t('accounts.none'))),
        box('dmr-callout', t('accounts.note')),
        native && typeof render === 'function' ? h('div', { className: 'dmr-native' }, render('settings.section.view', { id: 'models', close: () => refresh() })) : badge(t('native.missing'), 'warn'))
    }
    function ModelEditor({ name, model, providers, change, call, report, busy, run, t }) {
      const [meta, setMeta] = useState(null), [confirm, setConfirm] = useState(false), [tested, setTested] = useState('')
      const signature = JSON.stringify(model)
      const provider = providers.find(p => p.id === model.provider)
      const providerOptions = providers.map(p => [p.id, (p.name && p.name !== p.id ? p.name + ' · ' + p.id : p.id) + (p.registered ? '' : ' · ' + t('provider.unregistered'))])
      if (!providers.some(p => p.id === model.provider)) providerOptions.unshift([model.provider, model.provider + ' · ' + t('provider.unregistered')])
      useEffect(() => {
        let alive = true
        setMeta(null)
        const timer = setTimeout(async () => {
          if (!model.model) return
          try { const data = await call({ action: 'model', model }); if (alive) setMeta(data) }
          catch (e) { if (alive) setMeta({ error: e.message, models: [], efforts: [] }) }
        }, 200)
        return () => { alive = false; clearTimeout(timer) }
      }, [model.provider, model.model, providers])
      useEffect(() => { setConfirm(false); setTested('') }, [signature, providers])
      const levels = Array.from(new Set([...(meta && meta.efforts ? meta.efforts : []), ...(model.reasoningEffort ? [model.reasoningEffort] : [])]))
      function test() {
        setConfirm(false); setTested('')
        run('busy.test', async () => {
          const { ms } = await call({ action: 'test', model })
          setTested(t('model.testBadge', { ms }))
          report(t('model.testSuccess', { name, ms }))
        })
      }
      return box('dmr-card dmr-stack', wrap(strong(name), badge(provider && provider.registered ? t('provider.registered') : t('provider.unregistered'), provider && provider.registered ? 'good' : 'warn'), provider && sub(provider.auth)),
        box('dmr-fields', field(t('field.provider'), select(model.provider, providerOptions, id => change(m => { m.provider = id; delete m.reasoningEffort }))),
          field(t('field.modelId'), h(Fragment, null, input(model.model, v => change(m => { m.model = v }), { list: 'dmr-model-ids', maxLength: 128, spellCheck: false }), h('datalist', { id: 'dmr-model-ids' }, (meta && meta.models || []).map(id => h('option', { key: id, value: id }))))),
          field(t('field.effort'), select(model.reasoningEffort, [['', t('flow.adapterDefault')], ...levels.map(id => [id, effortName(id, t) + ' · ' + id + (meta && !(meta.efforts || []).includes(id) ? ' · ' + t('provider.effortUnconfirmed') : '')])], v => change(m => nonempty(m, 'reasoningEffort', v))))),
        meta && meta.models && meta.models.length > 0 && field(t('field.catalog'), select('', [['', t('model.catalogPlaceholder')], ...meta.models.map(id => [id, id])], v => { if (v) change(m => { m.model = v; delete m.reasoningEffort }) })),
        !(provider && provider.registered) && box('dmr-callout warn', t('model.providerUnregistered')),
        meta && meta.error && box('dmr-callout warn', meta.error),
        wrap(btn(t('action.test'), () => setConfirm(true), { disabled: busy || !model.model || !(provider && provider.registered), icon: 'pulse', title: (!model.model || !(provider && provider.registered)) ? t('model.testDisabled') : undefined }), tested && badge(tested, 'good')),
        confirm && box('dmr-callout info dmr-stack', strong(t('model.confirmTitle')), sub(routeText(model, t)), sub(t('model.confirmBody')), wrap(btn(t('action.cancel'), () => setConfirm(false), { autoFocus: true }), btn(t('action.confirmTest'), test, { kind: 'primary' }))))
    }
    function Add({ kind, t, create }) {
      const [id, setId] = useState(''), [role, setRole] = useState('lead'), [error, show] = useState('')
      const isModel = kind === 'model'
      const roleChoices = [['lead', t('primary.lead')], ['execute', t('primary.execute')], ['review', t('primary.review')]]
      return h('form', { className: 'dmr-card dmr-stack', onSubmit: e => {
        e.preventDefault()
        const value = id.trim()
        const valid = isModel ? /^[A-Za-z][A-Za-z0-9_-]*$/.test(value) : /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value)
        if (!valid) { show(t('add.invalid')); return }
        if (['constructor', 'prototype', '__proto__', 'worker', 'critic'].includes(value) && (!isModel || !['worker', 'critic'].includes(value))) { show(t('add.reserved')); return }
        if (!create(value, role)) show(t('add.exists'))
      } },
        field(isModel ? t('add.aliasLabel') : t('add.modeLabel'), input(id, setId, { autoFocus: true, required: true, maxLength: 32, pattern: isModel ? '[A-Za-z][A-Za-z0-9_-]*' : '[a-z0-9]+(-[a-z0-9]+)*', placeholder: isModel ? t('add.aliasPlaceholder') : t('add.modePlaceholder') })),
        !isModel && field(t('mode.roleLabel'), select(role, roleChoices, setRole)), error && box('dmr-callout warn', error), wrap(h('button', { className: 'dmr-btn primary', type: 'submit' }, isModel ? t('action.copyAlias') : t('action.createMode'))))
    }
    function Diagnostics({ data, t }) {
      const d = data.diagnostic, rt = data.runtime || {}
      const item = (label, value) => box('dmr-fact', sub(label), h('span', null, value))
      const plan = d && typeof d.preset === 'string' && d.preset.startsWith('relay-') && data.config.modes[d.preset.slice(6)]
      const planned = plan && data.config.models[plan.primary]
      const presets = Array.isArray(rt.presets) ? rt.presets : []
      const used = Object.values(data.config.models).map(m => m.provider)
      const runState = relayRunState(data)
      const runtimeText = runState.kind === 'applied' ? t('diag.runtime.applied')
        : runState.kind === 'startup-failed' ? t('diag.runtime.startupFailed')
        : runState.kind === 'old-running' ? t('diag.runtime.oldApplied')
        : runState.kind === 'draft-running' ? t('diag.runtime.draft')
        : t('diag.runtime.none')
      const runtimeTone = runState.kind === 'applied' ? 'good' : ['startup-failed', 'old-running', 'draft-running'].includes(runState.kind) ? 'warn' : ''
      return box('dmr-stack', heading(t('diag.currentSession'), badge(t('diag.localBadge'))),
        d ? box('dmr-card dmr-stack', wrap(strong(d.preset || t('diag.noPreset')), d.retained && badge(t('diag.retained'), 'warn'), planned && d.header && badge(sameRoute(planned, d.header) ? t('diag.matches') : t('diag.differs'), sameRoute(planned, d.header) ? 'good' : 'warn')),
          item(t('diag.savedPrimary'), routeText(planned, t)), item(t('diag.expected'), routeText(d.expected, t)), item(t('diag.actual'), routeText(d.actual, t)), item(t('diag.header'), routeText(d.header, t)),
          sub(t('diag.headerNote')),
          d.status ? h('details', null, h('summary', null, t('diag.viewDetails')), h('pre', null, d.status)) : sub(t('diag.noDetails'))) :
          box('dmr-callout', t('diag.noSession')),
        heading(t('diag.application')), box('dmr-card dmr-stack',
          item(t('diag.storage'), data.storage === 'profile' ? t('diag.storageProfile') : t('diag.storageUnknown')),
          item(t('diag.runtime'), badge(runtimeText, runtimeTone)),
          ...presets.map(p => item(p.id, badge(p.state, p.state === '中心托管' || p.state === 'managed' ? 'good' : p.state === '加载失败' || p.state === 'failed' ? 'warn' : ''))),
          presets.length === 0 && sub(t('diag.noPresets')), runState.foreign ? box('dmr-callout warn', t('runtime.foreign')) : rt.issue && box('dmr-callout warn', rt.issue), sub(t('diag.cleanupNote'))),
        heading(t('diag.boundProviders')), box('dmr-card dmr-stack', ...data.providers.filter(p => used.includes(p.id)).map(p => item(p.id, (p.registered ? t('provider.registered') : t('provider.unregistered')) + ' · ' + p.auth))))
    }
    function Guard({ data, t, form, dirty, conflict, check, busy, canSave, change, save, discard }) {
      const snapshot = guardSnapshotView(data && data.quotaGuard)
      const rule = guardRuleView(snapshot)
      const statusKey = snapshot ? snapshot.status : 'unavailable'
      const statusLabel = t('guard.status.' + statusKey)
      const statusTone = !snapshot ? 'warn' : snapshot.status === 'ok' ? (rule.rule === 'trigger' ? 'warn' : 'good') : snapshot.status === 'disabled' ? '' : 'warn'
      const formReady = !!snapshot && !!form
      const locked = !snapshot || snapshot.canSave !== true
      const result = check || (formReady ? validateGuardForm(form) : { ok: false, errors: {} })
      const errorOf = name => result.errors && result.errors[name] ? t('guard.error.' + result.errors[name]) : ''
      const errorsFor = name => errorOf(name) ? h('span', { className: 'dmr-field-error', role: 'alert' }, errorOf(name)) : null
      const ruleLabel = rule.rule === 'clear' ? t('guard.ruleClear') : rule.rule === 'trigger' ? t('guard.ruleTrigger') : rule.rule === 'disabled' ? t('guard.ruleDisabled') : rule.rule === 'unknown' ? t('guard.ruleUnknown') : t('guard.ruleUnavailable')
      const ruleTone = rule.rule === 'clear' ? 'good' : rule.rule === 'trigger' ? 'warn' : rule.rule === 'unavailable' ? 'warn' : ''
      const pressure = snapshot && snapshot.pressure ? snapshot.pressure : null
      const triggerReason = pressure && pressure.over === true ? guardReasonText(pressure.reason, t) : ''
      const fallback = snapshot ? snapshot.fallback : GUARD_DEFAULTS.fallback
      const fallbackText = [fallback.provider, fallback.model, fallback.reasoningEffort].filter(Boolean).join(' / ')
      const routeShort = route => route ? [route.provider, route.model, route.reasoningEffort].filter(Boolean).join(' / ') : t('guard.unknown')
      const metric = (label, value) => box('dmr-guard-metric', sub(label), strong(value))
      const saveTitle = locked ? t('guard.saveDisabled.readOnly') : conflict ? t('guard.saveDisabled.conflict') : !result.ok ? t('guard.saveDisabled.invalid') : !dirty ? t('guard.saveDisabled.unchanged') : t('guard.saveHint')
      const statusFacts = snapshot ? box('dmr-stack dmr-guard-section',
        box('dmr-fact', sub(t('guard.currentPath')), h('code', { className: 'dmr-guard-path' }, snapshot.settings.quotasPath)),
        box('dmr-fact', sub(t('guard.fallbackTitle')), h('span', { className: 'dmr-guard-route' }, fallbackText)),
        box('dmr-fact', sub(t('guard.guardedProviders')), snapshot.guardedProviders.length > 0 ? wrap(...snapshot.guardedProviders.map(id => badge(id, 'blue'))) : sub(t('guard.noGuardedProviders')))) : null
      const lastSwitch = snapshot ? box('dmr-stack dmr-guard-section',
        box('dmr-heading', strong(t('guard.lastSwitchTitle'))),
        snapshot.lastSwitch ? box('dmr-stack',
          box('dmr-fact', sub(t('guard.lastSwitchAt')), h('span', null, snapshot.lastSwitch.at || t('guard.unknown'))),
          box('dmr-fact', sub(t('guard.lastSwitchRoute')), wrap(h('span', null, routeShort(snapshot.lastSwitch.from)), glyph('next', 13), h('span', null, routeShort(snapshot.lastSwitch.to)))),
          box('dmr-fact', sub(t('guard.lastSwitchReason')), h('span', null, guardReasonText(snapshot.lastSwitch.reason, t) || t('guard.unknown'))),
          box('dmr-fact', sub(t('guard.lastSwitchMode')), badge(snapshot.lastSwitch.forced ? t('guard.lastSwitchForced') : t('guard.lastSwitchAuto'), snapshot.lastSwitch.forced ? 'warn' : 'blue')),
          sub(t('guard.lastSwitchNote'))) : box('dmr-stack', sub(t('guard.lastSwitchNone')), sub(t('guard.lastSwitchNote')))) : null
      return box('dmr-stack',
        heading(t('guard.heading'), wrap(badge(t('guard.optionalBadge'), 'blue'), badge(statusLabel, statusTone))),
        box('dmr-card dmr-stack dmr-guard-intro',
          h('p', null, t('guard.intro')), h('p', null, t('guard.scope')), h('p', null, t('guard.immediate')), h('p', null, t('guard.afterFallback')), h('p', null, t('guard.edges'))),
        box('dmr-card dmr-stack',
          box('dmr-heading', wrap(strong(t('guard.settingsTitle')), badge(t('guard.formBadge'), 'blue'), dirty && badge(t('guard.unsaved'), 'warn')), !dirty && formReady && !locked && result.ok ? badge(t('guard.savedState'), 'good') : null),
          sub(t('guard.saveHint')),
          conflict ? box('dmr-callout warn dmr-stack', strong(t('guard.conflictTitle')), sub(t('guard.conflictBody')), wrap(btn(t('action.reloadGuard'), discard, { icon: 'refresh', disabled: busy }))) : null,
          !snapshot ? box('dmr-callout warn', t('guard.unavailableBackend')) : null,
          formReady ? box('dmr-stack',
            field(t('guard.enabled'), h('span', { className: 'dmr-guard-check' }, h('input', { type: 'checkbox', checked: !!form.enabled, disabled: locked || busy, onChange: e => change(f => { f.enabled = e.target.checked }) }), h('span', null, form.enabled ? t('guard.enabledOn') : t('guard.enabledOff'))), t('guard.enabledHint')),
            box('dmr-guard-grid',
              field(t('guard.reserve5h'), h(Fragment, null, input(form.reserve5hPercent, v => change(f => { f.reserve5hPercent = v }), { type: 'number', inputMode: 'numeric', min: 0, max: 100, step: 1, disabled: locked || busy, 'aria-invalid': errorOf('reserve5hPercent') ? 'true' : undefined }), errorsFor('reserve5hPercent')), t('guard.reserveHint')),
              field(t('guard.reserve7d'), h(Fragment, null, input(form.reserve7dPercent, v => change(f => { f.reserve7dPercent = v }), { type: 'number', inputMode: 'numeric', min: 0, max: 100, step: 1, disabled: locked || busy, 'aria-invalid': errorOf('reserve7dPercent') ? 'true' : undefined }), errorsFor('reserve7dPercent')), t('guard.reserveHint'))),
            field(t('guard.pathLabel'), h(Fragment, null, input(form.quotasPath, v => change(f => { f.quotasPath = v }), { placeholder: t('guard.pathPlaceholder'), maxLength: 4096, disabled: locked || busy, 'aria-invalid': errorOf('quotasPath') ? 'true' : undefined }), errorsFor('quotasPath')), t('guard.pathHint')),
            result.errors && result.errors.form ? box('dmr-callout warn', t('guard.error.' + result.errors.form)) : null) : snapshot ? box('dmr-callout warn', t('guard.error.invalid')) : null,
          locked && snapshot ? box('dmr-callout warn', t('guard.saveDisabled.readOnly')) : null,
          wrap(btn(t('action.saveGuard'), save, { kind: 'primary', icon: 'save', disabled: !canSave || busy, title: saveTitle }), btn(t('action.discardGuard'), discard, { kind: 'quiet', disabled: !dirty || busy }))),
        box('dmr-card dmr-stack',
          box('dmr-heading', strong(t('guard.statusTitle')), badge(statusLabel, statusTone)),
          snapshot ? box('dmr-stack',
            snapshot.status === 'ok'
              ? box('dmr-stack',
                  pressure ? box('dmr-guard-metrics',
                    metric(t('guard.accounts'), pressure.accounts === null ? t('guard.unknown') : t('guard.accountsValue', { count: pressure.accounts })),
                    metric(t('guard.best5h'), pressure.best5hRemaining === null ? t('guard.unknown') : t('guard.percentValue', { value: pressure.best5hRemaining })),
                    metric(t('guard.best7d'), pressure.best7dRemaining === null ? t('guard.unknown') : t('guard.percentValue', { value: pressure.best7dRemaining }))) : null,
                  box('dmr-wrap', sub(t('guard.ruleTitle')), badge(ruleLabel, ruleTone), triggerReason ? sub(t('guard.ruleReason', { reason: triggerReason })) : null),
                  sub(t('guard.heldNote')))
              : box('dmr-stack',
                  snapshot.status === 'disabled' ? box('dmr-callout', t('guard.disabledNote')) : snapshot.status === 'storage-unavailable' ? box('dmr-callout warn', t('guard.storageUnavailableNote')) : box('dmr-callout warn dmr-stack', strong(t('guard.unavailableTitle')), sub(t('guard.unavailableNote'))),
                  box('dmr-wrap', sub(t('guard.ruleTitle')), badge(ruleLabel, ruleTone))),
            snapshot.issue ? box('dmr-callout warn dmr-stack', strong(t('guard.issueTitle')), sub(snapshot.issue)) : null,
            statusFacts) : box('dmr-callout warn', t('guard.unavailableBackend')),
          lastSwitch
        )
      )
    }
    function Cost({ draft, t, change, check }) {
      const cs = draft && draft.costScheduler
      const checkResult = check || (cs ? validateCostScheduler(cs, draft.models, { allowNumericText: true }) : { ok: false, settings: null, errors: [] })
      const errors = checkResult && Array.isArray(checkResult.errors) ? checkResult.errors : []
      const errorFor = path => { const item = errors.find(entry => entry.path === path); return item ? t('cost.error.' + item.code) : '' }
      const errorForPrefix = prefix => { const item = errors.find(entry => entry.path === prefix || entry.path.startsWith(prefix + '.') || entry.path.startsWith(prefix + '[')); return item ? t('cost.error.' + item.code) : '' }
      const errorNode = path => errorFor(path) ? h('span', { className: 'dmr-field-error', role: 'alert' }, errorFor(path)) : null
      const prefixErrorNode = prefix => errorForPrefix(prefix) ? h('span', { className: 'dmr-field-error', role: 'alert' }, errorForPrefix(prefix)) : null
      const models = Object.keys((draft && draft.models) || {})
      const tierOptions = [['1', t('cost.tier1')], ['2', t('cost.tier2')], ['3', t('cost.tier3')]]
      const fmt = value => typeof value === 'number' && Number.isFinite(value) ? String(Math.round(value * 10000) / 10000) : '—'
      const intro = box('dmr-card dmr-stack dmr-guard-intro',
        h('p', null, t('cost.intro')), h('p', null, t('cost.roleScope')), h('p', null, t('cost.costExplanation')), h('p', null, t('cost.runtimeNote')))
      if (!cs) {
        return box('dmr-stack',
          heading(t('cost.heading')),
          intro,
          box('dmr-card dmr-stack', strong(t('cost.emptyTitle')), sub(t('cost.emptyBody')),
            wrap(btn(t('cost.enable'), () => change(c => { c.costScheduler = defaultCostScheduler() }), { icon: 'plus' }))))
      }
      const edit = fn => change(c => { if (c.costScheduler && typeof c.costScheduler === 'object') fn(c.costScheduler, c) })
      const editCandidate = (index, fn) => edit(cost => { if (Array.isArray(cost.candidates) && cost.candidates[index] && typeof cost.candidates[index] === 'object') fn(cost.candidates[index], cost.candidates) })
      const setRoleTier = (role, value) => edit(cost => { const next = { executor: costRoleTier(cost, 'executor'), helper: costRoleTier(cost, 'helper') }; next[role] = Number(value); cost.roleTiers = next })
      const enabled = cs.enabled !== false
      const settingsCard = box('dmr-card dmr-stack',
        box('dmr-heading', strong(t('cost.settingsTitle'))),
        field(t('cost.enabled'), h(Fragment, null, h('span', { className: 'dmr-guard-check' }, h('input', { type: 'checkbox', checked: enabled, onChange: e => edit(cost => { cost.enabled = e.target.checked }) }), h('span', null, enabled ? t('cost.enabledOn') : t('cost.enabledOff'))), errorNode('enabled')), t('cost.enabledHint')),
        box('dmr-cost-grid',
          field(t('cost.timezone'), h(Fragment, null, input(cs.timezone ?? '', v => edit(cost => { cost.timezone = v }), { placeholder: 'Asia/Shanghai', maxLength: 80, spellCheck: false, 'aria-label': t('cost.timezoneAria') }), errorNode('timezone')), t('cost.timezoneHint')),
          field(t('cost.roleTiers.executor'), h(Fragment, null, select(String(costRoleTier(cs, 'executor')), tierOptions, v => setRoleTier('executor', v), { 'aria-label': t('cost.roleTiers.executor') }), errorNode('roleTiers.executor')), t('cost.roleTierHint')),
          field(t('cost.roleTiers.helper'), h(Fragment, null, select(String(costRoleTier(cs, 'helper')), tierOptions, v => setRoleTier('helper', v), { 'aria-label': t('cost.roleTiers.helper') }), errorNode('roleTiers.helper')), t('cost.roleTierHint'))))
      let peakCard
      if (!cs.peak || typeof cs.peak !== 'object' || Array.isArray(cs.peak)) {
        peakCard = box('dmr-card dmr-stack', box('dmr-heading', strong(t('cost.peakTitle'))), box('dmr-callout', t('cost.peakMissing')), wrap(btn(t('cost.addPeak'), () => edit(cost => { cost.peak = defaultCostPeak() }), { icon: 'plus' })))
      } else {
        const peak = cs.peak
        const weekdays = Array.isArray(peak.weekdays) ? peak.weekdays : []
        const windows = Array.isArray(peak.windows) ? peak.windows : []
        const weekdayChecks = [1, 2, 3, 4, 5, 6, 7].map(day => h('label', { key: 'cost-weekday-' + day, className: 'dmr-cost-day' },
          h('input', { type: 'checkbox', checked: weekdays.includes(day), onChange: e => edit(cost => { const current = Array.isArray(cost.peak.weekdays) ? cost.peak.weekdays : []; const next = e.target.checked ? [...new Set([...current, day])] : current.filter(item => item !== day); cost.peak.weekdays = next.sort((a, b) => a - b) }) }),
          h('span', null, t('cost.weekday.' + day))))
        const windowRows = windows.map((window, index) => h('div', { key: 'cost-window-' + index, className: 'dmr-cost-window' },
          field(t('cost.windowStart'), h(Fragment, null, input((window && window.start) || '', v => edit(cost => { cost.peak.windows[index].start = v }), { placeholder: '09:00', maxLength: 5, 'aria-label': t('cost.windowAriaStart', { index: index + 1 }) }), errorNode('peak.windows[' + index + '].start'))),
          field(t('cost.windowEnd'), h(Fragment, null, input((window && window.end) || '', v => edit(cost => { cost.peak.windows[index].end = v }), { placeholder: '12:00', maxLength: 5, 'aria-label': t('cost.windowAriaEnd', { index: index + 1 }) }), errorNode('peak.windows[' + index + '].end'))),
          btn(t('cost.remove'), () => edit(cost => { cost.peak.windows.splice(index, 1) }), { kind: 'quiet', title: t('cost.removeWindow') })))
        const skipDatesValue = Array.isArray(peak.skipDates) ? peak.skipDates.join(', ') : ''
        peakCard = box('dmr-card dmr-stack',
          box('dmr-heading', strong(t('cost.peakTitle'))),
          field(t('cost.weekdays'), h(Fragment, null, box('dmr-cost-weekdays', ...weekdayChecks), prefixErrorNode('peak.weekdays')), t('cost.weekdaysHint')),
          box('dmr-field', h('span', { className: 'dmr-field-label' }, t('cost.windows')), box('dmr-cost-windows', ...windowRows), wrap(btn(t('cost.addWindow'), () => edit(cost => { if (!Array.isArray(cost.peak.windows)) cost.peak.windows = []; cost.peak.windows.push({ start: '09:00', end: '10:00' }) }), { icon: 'plus' })), prefixErrorNode('peak.windows'), sub(t('cost.windowsHint'))),
          box('dmr-cost-grid dmr-cost-two',
            field(t('cost.multiplier'), h(Fragment, null, input(String(peak.multiplier ?? ''), v => edit(cost => { cost.peak.multiplier = v }), { type: 'number', min: 0, step: 'any', inputMode: 'decimal', 'aria-label': t('cost.multiplier') }), errorNode('peak.multiplier')), t('cost.multiplierHint')),
            field(t('cost.skipDates'), h(Fragment, null, input(skipDatesValue, v => edit(cost => { cost.peak.skipDates = v.split(/[,，\s]+/).map(item => item.trim()).filter(Boolean) }), { placeholder: t('cost.skipDatesPlaceholder'), spellCheck: false, 'aria-label': t('cost.skipDates') }), prefixErrorNode('peak.skipDates')), t('cost.skipDatesHint'))))
      }
      const candidatesValid = Array.isArray(cs.candidates)
      const candidates = candidatesValid ? cs.candidates : []
      const usedAliases = new Set(candidates.map(item => item && typeof item === 'object' && typeof item.alias === 'string' ? item.alias : '').filter(Boolean))
      const canAdd = candidatesValid && candidates.length < 32 && models.some(alias => !usedAliases.has(alias))
      const addTitle = candidates.length >= 32 ? t('cost.addLimit') : !canAdd ? t('cost.addNoAlias') : undefined
      const addCandidate = () => {
        const alias = models.find(modelAlias => !candidates.some(item => item && typeof item === 'object' && item.alias === modelAlias))
        if (!alias || candidates.length >= 32) return
        edit(cost => { if (!Array.isArray(cost.candidates)) cost.candidates = []; cost.candidates.push({ alias, tier: 1, price: 0, peakAware: false }) })
      }
      const candidateCards = candidates.map((rawCandidate, index) => {
        const candidate = rawCandidate && typeof rawCandidate === 'object' && !Array.isArray(rawCandidate) ? rawCandidate : {}
        const base = 'candidates[' + index + ']'
        const alias = typeof candidate.alias === 'string' ? candidate.alias : ''
        const usedByOthers = new Set(candidates.map((other, at) => at !== index && other && typeof other === 'object' && typeof other.alias === 'string' ? other.alias : '').filter(Boolean))
        const aliasChoices = []
        if (!alias) aliasChoices.push(['', t('cost.chooseAlias')])
        if (alias && !models.includes(alias)) aliasChoices.push([alias, t('cost.invalidAliasOption', { alias })])
        for (const modelAlias of models) {
          if (modelAlias === alias || !usedByOthers.has(modelAlias)) aliasChoices.push([modelAlias, modelAlias])
        }
        const selectedModel = alias && draft.models ? draft.models[alias] : null
        const modelHint = selectedModel ? [selectedModel.provider, selectedModel.model, effortsLabel(selectedModel.reasoningEffort, t)].filter(Boolean).join(' · ') : (alias ? t('cost.aliasMissingHint') : undefined)
        const tier = Number.isInteger(candidate.tier) ? candidate.tier : 1
        const priceText = candidate.price === undefined || candidate.price === null ? '' : String(candidate.price)
        const peakAware = candidate.peakAware === true
        return h('div', { key: 'cost-candidate-' + index, className: 'dmr-cost-candidate dmr-stack' },
          h('div', { className: 'dmr-cost-candidate-head' },
            strong(t('cost.candidateLabel', { index: index + 1 })),
            wrap(
              btn(t('cost.moveUp'), () => edit(cost => { if (Array.isArray(cost.candidates) && index > 0) { const list = cost.candidates; [list[index - 1], list[index]] = [list[index], list[index - 1]] } }), { kind: 'quiet', disabled: index === 0 }),
              btn(t('cost.moveDown'), () => edit(cost => { if (Array.isArray(cost.candidates) && index < cost.candidates.length - 1) { const list = cost.candidates; [list[index + 1], list[index]] = [list[index], list[index + 1]] } }), { kind: 'quiet', disabled: index === candidates.length - 1 }),
              btn(t('cost.remove'), () => edit(cost => { if (Array.isArray(cost.candidates)) cost.candidates.splice(index, 1) }), { kind: 'quiet' }))),
          box('dmr-cost-candidate-grid',
            field(t('cost.candidateAlias'), h(Fragment, null, select(alias, aliasChoices, v => editCandidate(index, item => { item.alias = v }), { 'aria-label': t('cost.candidateAliasAria', { index: index + 1 }) }), errorNode(base + '.alias')), modelHint),
            field(t('cost.candidateTier'), h(Fragment, null, select(String(tier), tierOptions, v => editCandidate(index, item => { item.tier = Number(v) }), { 'aria-label': t('cost.candidateTierAria', { index: index + 1 }) }), errorNode(base + '.tier'))),
            field(t('cost.candidatePrice'), h(Fragment, null, input(priceText, v => editCandidate(index, item => { item.price = v }), { type: 'number', min: 0, step: 'any', inputMode: 'decimal', 'aria-label': t('cost.candidatePriceAria', { index: index + 1 }) }), errorNode(base + '.price'))),
            field(t('cost.peakAware'), h(Fragment, null, h('span', { className: 'dmr-guard-check' }, h('input', { type: 'checkbox', checked: peakAware, onChange: e => editCandidate(index, item => { item.peakAware = e.target.checked }) }), h('span', null, peakAware ? t('cost.peakAwareOn') : t('cost.peakAwareOff'))), errorNode(base + '.peakAware')), t('cost.peakAwareHint'))))
      })
      const candidatesCard = box('dmr-card dmr-stack',
        box('dmr-heading', wrap(strong(t('cost.candidatesTitle')), badge(t('cost.candidateCount', { count: candidates.length }), 'blue'))),
        sub(t('cost.candidatesHint')),
        !candidatesValid ? box('dmr-callout warn', errorForPrefix('candidates') || t('cost.error.array')) : null,
        candidateCards.length === 0 && candidatesValid ? box('dmr-callout', t('cost.candidatesEmpty')) : null,
        ...candidateCards,
        wrap(btn(t('cost.addCandidate'), addCandidate, { icon: 'plus', disabled: !canAdd, title: addTitle })))
      let previewCard
      if (!checkResult || !checkResult.ok) {
        previewCard = box('dmr-card dmr-stack', box('dmr-heading', strong(t('cost.previewTitle'))), box('dmr-callout warn', t('cost.previewUnavailable')))
      } else {
        const settings = checkResult.settings
        const preview = costPreview(settings, Date.now())
        previewCard = box('dmr-card dmr-stack',
          box('dmr-heading', strong(t('cost.previewTitle'))),
          h('div', { className: 'dmr-cost-preview-now' },
            preview.local ? h('span', null, t('cost.previewNow', { date: preview.local.date, weekday: t('cost.weekday.' + preview.local.weekday), time: preview.local.time, timezone: settings.timezone })) : null,
            h('span', { className: 'dmr-wrap' }, badge(preview.peak.inPeak ? t('cost.previewPeakActive', { multiplier: fmt(preview.peak.multiplier) }) : t('cost.previewPeakInactive'), preview.peak.inPeak ? 'warn' : ''), sub(t('cost.peakReason.' + preview.peak.reason)))),
          !preview.enabled ? box('dmr-callout', t('cost.previewDisabled')) : null,
          ...['executor', 'helper'].map(role => {
            const pick = preview.roles[role]
            const roleLabel = t(role === 'executor' ? 'cost.previewRoleExecutor' : 'cost.previewRoleHelper')
            return box('dmr-cost-preview-role',
              h('div', { className: 'dmr-cost-preview-role-head' }, wrap(strong(roleLabel), badge(t('cost.previewRoleTier', { tier: costRoleTier(settings, role) }), 'blue'))),
              pick ? wrap(strong(t('cost.previewChoice', { alias: pick.alias })), badge(t('cost.previewEffective', { cost: fmt(pick.effectiveCost) }), pick.inPeak ? 'warn' : 'good'), sub(t('cost.previewDetail', { tier: pick.tier, basePrice: fmt(pick.basePrice), multiplier: fmt(pick.appliedMultiplier) }))) : sub(t('cost.previewNoCandidate')))
          }),
          sub(t('cost.previewDisclaimer')))
      }
      return box('dmr-stack',
        heading(t('cost.heading'), badge(enabled ? t('cost.badgeEnabled') : t('cost.badgeDisabled'), enabled ? 'good' : '')),
        intro, settingsCard, peakCard, candidatesCard, previewCard)
    }
    function Center({ ctx, t, props, call }) {
      const selectSession = props.useSessions
      const session = typeof selectSession === 'function' ? selectSession(s => Object.values((s && s.byId) || {}).find(v => v && v.retainedBy && v.retainedBy.mainView > 0)?.id) : undefined
      const [data, setData] = useState(null)
      const [draft, setDraft] = useState(null)
      const [busyKey, setBusyKey] = useState('busy.read')
      const [page, setPage] = useState('overview')
      const [section, setSection] = useState('alias')
      const [alias, setAlias] = useState('')
      const [mode, setMode] = useState('')
      const [message, setMessage] = useState(null)
      const [confirm, setConfirm] = useState(null)
      const [adding, setAdding] = useState(false)
      const [validation, setValidation] = useState(null)
      const [importPreview, setImportPreview] = useState(null)
      const [guardForm, setGuardForm] = useState(null)
      const [guardBaseRevision, setGuardBaseRevision] = useState(null)
      const bodyRef = useRef(null)
      const lock = useRef(false)
      const dataRef = useRef(null)
      const draftRef = useRef(null)
      const dirtyRef = useRef(false)
      const validationRef = useRef(null)
      const guardRef = useRef(null)
      const guardDirtyRef = useRef(false)
      const guardBaseRevisionRef = useRef(null)
      const fileRef = useRef(null)
      const downloadRef = useRef(null)
      const mountedRef = useRef(true)
      const initializedRef = useRef(false)
      const dataConfigSignature = data ? stableStringify(data.config) : ''
      const draftSignature = draft ? stableStringify(draft) : ''
      const dirty = !!draft && !!data && dataConfigSignature !== draftSignature
      const validated = !!validation && validation.ok === true && validation.signature === draftSignature && validation.revision === data?.revision
      const canSave = !!data && data.canSave === true
      const canUndo = canSave && !!data && (data.canUndo === true || (typeof data.count === 'number' && data.count > 0))
      const canExport = !!draft && validated
      const costCheckResult = draft && draft.costScheduler ? validateCostScheduler(draft.costScheduler, draft.models, { allowNumericText: true }) : null
      const costInvalid = !!(costCheckResult && !costCheckResult.ok)
      const canSaveDraft = canSave && dirty && !busyKey && !costInvalid
      const runState = relayRunState(data)
      const runtimeForeign = runState.foreign
      const canApply = canSave && validated && !runtimeForeign && !busyKey && (dirty || runState.kind !== 'applied') && !costInvalid
      const guardSnapshot = data ? guardSnapshotView(data.quotaGuard) : null
      const guardDraftState = reconcileGuardForm({ localForm: guardForm, baseRevision: guardBaseRevision, snapshot: guardSnapshot })
      const guardDirty = guardDraftState.dirty
      const guardConflict = guardDraftState.conflict
      const guardCheck = guardForm && guardSnapshot ? validateGuardForm(guardForm) : { ok: false, settings: null, errors: {} }
      const canSaveGuard = !!guardSnapshot && guardSnapshot.canSave === true && guardCheck.ok === true && guardDirty && !guardConflict && !busyKey
      const runBadge = runState.kind === 'applied' ? { text: t('status.applied'), tone: 'good' }
        : runState.kind === 'startup-failed' ? { text: t('status.startupFailed'), tone: 'warn' }
        : runState.kind === 'old-running' ? { text: t('status.oldRunning'), tone: 'warn' }
        : runState.kind === 'draft-running' ? { text: t('status.draftRunning'), tone: 'warn' }
        : null
      const statusBadges = [
        runtimeForeign && badge(t('status.foreign'), 'warn'),
        !canSave && badge(t('status.readOnly'), 'warn'),
        runBadge && badge(runBadge.text, runBadge.tone),
        dirty && badge(t('status.dirty'), 'warn'),
        validated && badge(t('status.validated'), 'good'),
        !runBadge && !dirty && !validated && canSave && badge(t('status.savedPending')),
      ].filter(Boolean)
      const busy = busyKey ? t(busyKey) : ''
      dataRef.current = data
      draftRef.current = draft
      dirtyRef.current = dirty
      validationRef.current = validation
      guardRef.current = guardForm
      guardDirtyRef.current = guardDirty
      guardBaseRevisionRef.current = guardBaseRevision
      const report = (text, warn = false) => setMessage({ text, warn })
      const applyValidation = next => { validationRef.current = next; setValidation(next) }
      const errorText = error => error && error.message ? error.message : t('error.unknown')

      async function run(labelKey, fn) {
        if (lock.current) return undefined
        lock.current = true
        setBusyKey(labelKey); setMessage(null); setConfirm(null)
        try { return await fn() }
        catch (error) { report(errorText(error), true); return undefined }
        finally { lock.current = false; if (mountedRef.current) setBusyKey(null) }
      }

      function applyGuardDraft(next) {
        guardRef.current = next.form
        guardDirtyRef.current = next.dirty
        guardBaseRevisionRef.current = next.baseRevision
        setGuardForm(next.form)
        setGuardBaseRevision(next.baseRevision)
      }

      function normalizeCostDraftForSubmit() {
        const current = draftRef.current
        if (!current || !current.costScheduler) return { ok: true }
        const checked = validateCostScheduler(current.costScheduler, current.models, { allowNumericText: true })
        if (!checked.ok) return { ok: false, errors: checked.errors }
        if (stableStringify(current.costScheduler) !== stableStringify(checked.settings)) {
          const next = structuredClone(current)
          next.costScheduler = checked.settings
          draftRef.current = next
          dirtyRef.current = stableStringify(next) !== (dataRef.current ? stableStringify(dataRef.current.config) : '')
          setDraft(next)
          applyValidation(null)
        }
        return { ok: true }
      }

      async function snapshot(reset = false, discardGuard = false) {
        const raw = await call({ action: 'read', session })
        if (!raw || typeof raw.config !== 'object') throw new Error(t('error.loadTitle'))
        const result = { ...raw, quotaGuard: guardSnapshotView(raw.quotaGuard) }
        const hadData = !!dataRef.current
        if (!reset && dirtyRef.current && hadData && result.revision !== dataRef.current.revision) throw new Error(t('msg.externalChanged'))
        dataRef.current = result
        setData(result)
        if (reset || !dirtyRef.current || !hadData) {
          const next = structuredClone(result.config)
          draftRef.current = next
          dirtyRef.current = false
          setDraft(next)
          applyValidation(null)
          setAdding(false)
          if (reset) setImportPreview(null)
        }
        applyGuardDraft(reconcileGuardForm({
          localForm: guardDirtyRef.current && !discardGuard ? guardRef.current : null,
          baseRevision: guardBaseRevisionRef.current,
          snapshot: result.quotaGuard,
          discard: discardGuard,
        }))
        return result
      }

      function refreshFromServer(reset = false, noticeKey = null) {
        return run('busy.read', async () => {
          await snapshot(reset, reset)
          if (noticeKey) report(t(noticeKey), false)
        })
      }

      function refreshProviders(notice) {
        if (typeof notice === 'string') return run('busy.read', async () => { await snapshot(false); report(notice, false) })
        return refreshFromServer(false)
      }

      function change(fn) {
        if (lock.current || !draftRef.current) return
        const next = structuredClone(draftRef.current)
        fn(next)
        if (next && next.modes && typeof next.modes === 'object') {
          for (const modeId of Object.keys(next.modes)) {
            if (next.modes[modeId] && typeof next.modes[modeId] === 'object') reconcileModeBackups(next.modes[modeId], next.models)
          }
        }
        draftRef.current = next
        dirtyRef.current = stableStringify(next) !== (dataRef.current ? stableStringify(dataRef.current.config) : '')
        setDraft(next)
        applyValidation(null)
        setMessage(null)
        setConfirm(null)
        setImportPreview(null)
      }

      function changeGuard(fn) {
        if (lock.current || !guardRef.current || !dataRef.current) return
        const next = { ...guardRef.current }
        fn(next)
        const wasDirty = guardDirtyRef.current
        const baseRevision = wasDirty ? guardBaseRevisionRef.current : (dataRef.current.quotaGuard ? dataRef.current.quotaGuard.revision : null)
        applyGuardDraft(reconcileGuardForm({ localForm: next, baseRevision, snapshot: dataRef.current.quotaGuard }))
        setMessage(null)
        setConfirm(null)
      }

      function discardGuard() {
        if (lock.current || !dataRef.current) return
        applyGuardDraft(reconcileGuardForm({ snapshot: dataRef.current.quotaGuard, discard: true }))
        report(t('msg.guardDiscarded'), false)
      }

      function saveGuard() {
        if (lock.current || !dataRef.current || !dataRef.current.quotaGuard) return
        const state = reconcileGuardForm({ localForm: guardRef.current, baseRevision: guardBaseRevisionRef.current, snapshot: dataRef.current.quotaGuard })
        if (state.conflict) { report(t('guard.saveDisabled.conflict'), true); return }
        const payload = guardSavePayload(guardRef.current, { revision: guardBaseRevisionRef.current })
        if (!payload) { report(t('guard.error.invalid'), true); return }
        if (dataRef.current.quotaGuard.canSave !== true) { report(t('guard.saveDisabled.readOnly'), true); return }
        return run('busy.guardSave', async () => {
          const outcome = (await call(payload)) || {}
          const latest = guardSnapshotView(outcome.quotaGuard)
          if (!latest) throw new Error(t('error.guardSave'))
          const merged = mergeGuardSnapshot(dataRef.current, latest)
          dataRef.current = merged
          setData(merged)
          applyGuardDraft(reconcileGuardForm({ snapshot: latest }))
          if (outcome.warn === true) report(outcome.message || t('msg.guardSavedWarn'), true)
          else report(t('msg.guardSaved'), false)
        })
      }

      function go(id, part) {
        if (lock.current) return
        if (part) setSection(part)
        setPage(id); setAdding(false); setConfirm(null)
        if (bodyRef.current) bodyRef.current.scrollTop = 0
      }

      function exitCenter() {
        if (ctx.layout && typeof ctx.layout.selectPanel === 'function') ctx.layout.selectPanel(null)
      }

      function requestExit() {
        if (lock.current) return
        const draftEdited = dirtyRef.current, guardEdited = guardDirtyRef.current
        if (draftEdited && guardEdited) setConfirm({ kind: 'exitBoth' })
        else if (draftEdited) setConfirm({ kind: 'exit' })
        else if (guardEdited) setConfirm({ kind: 'guardExit' })
        else exitCenter()
      }

      function requestRefresh() {
        if (lock.current) return
        const draftEdited = dirtyRef.current, guardEdited = guardDirtyRef.current
        if (draftEdited && guardEdited) setConfirm({ kind: 'refreshBoth' })
        else if (draftEdited) setConfirm({ kind: 'refresh' })
        else if (guardEdited) setConfirm({ kind: 'guardRefresh' })
        else refreshFromServer(false)
      }

      function discardDraft() {
        if (!dataRef.current) return
        const next = structuredClone(dataRef.current.config)
        draftRef.current = next
        dirtyRef.current = false
        setDraft(next)
        applyValidation(null)
        setImportPreview(null)
        setAdding(false)
        report(t('msg.discarded'), false)
      }

      function checkDraft() {
        if (!draftRef.current || !dataRef.current) return
        const costState = normalizeCostDraftForSubmit()
        if (!costState.ok) { report(t('cost.invalidBeforeSubmit'), true); return }
        return run('busy.validate', async () => {
          const signature = stableStringify(draftRef.current)
          const revision = dataRef.current.revision
          const result = (await call({ action: 'check', config: draftRef.current, revision })) || {}
          const warnings = Array.isArray(result.warnings) ? result.warnings.map(warningText) : []
          const next = { ok: warnings.length === 0, warnings, signature, revision }
          applyValidation(next)
          if (!next.ok) report(t('msg.validationFailed', { count: warnings.length }) + '\n' + warnings.join('\n'), true)
          else report(t('msg.validationPassed'), false)
        })
      }

      function saveDraft() {
        if (!canSave || lock.current || !draftRef.current || !dataRef.current) return
        const costState = normalizeCostDraftForSubmit()
        if (!costState.ok) { report(t('cost.invalidBeforeSubmit'), true); return }
        return run('busy.saveDraft', async () => {
          const outcome = (await call({ action: 'save', saveOnly: true, config: draftRef.current, revision: dataRef.current.revision })) || {}
          const fresh = await snapshot(true, false)
          const freshKind = relayRunState(fresh).kind
          if (outcome.warn === true) report(outcome.message || (freshKind === 'startup-failed' ? t('msg.startupFailed') : t('msg.savedNotApplied')), true)
          else if (freshKind === 'applied') report(t('msg.draftSavedApplied'), false)
          else if (freshKind === 'startup-failed') report(t('msg.startupFailed'), true)
          else report(t('msg.draftSaved'), false)
        })
      }

      function applyDraft() {
        if (!canSave || lock.current || !draftRef.current || !dataRef.current) return
        const costState = normalizeCostDraftForSubmit()
        if (!costState.ok) { report(t('cost.invalidBeforeSubmit'), true); return }
        return run('busy.apply', async () => {
          const signature = stableStringify(draftRef.current)
          const ok = validationRef.current && validationRef.current.ok === true && validationRef.current.signature === signature && validationRef.current.revision === dataRef.current.revision
          if (!ok) { report(t('apply.needValidate'), true); return }
          const outcome = (await call({ action: 'save', saveOnly: false, config: draftRef.current, revision: dataRef.current.revision })) || {}
          const fresh = await snapshot(true, false)
          const freshKind = relayRunState(fresh).kind
          if (outcome.warn === true) report(outcome.message || (freshKind === 'startup-failed' ? t('msg.startupFailed') : t('msg.savedNotApplied')), true)
          else if (freshKind !== 'applied') report(freshKind === 'startup-failed' ? t('msg.startupFailed') : t('msg.savedNotApplied'), true)
          else report(t('msg.appliedWithNewSession'), false)
        })
      }

      function undoChange() {
        if (!canUndo || lock.current || !dataRef.current) return
        return run('busy.undo', async () => {
          const outcome = (await call({ action: 'undo', revision: dataRef.current.revision })) || {}
          const fresh = await snapshot(true, false)
          const freshKind = relayRunState(fresh).kind
          if (outcome.warn === true) report(outcome.message || (freshKind === 'startup-failed' ? t('msg.startupFailed') : t('msg.savedNotApplied')), true)
          else if (freshKind !== 'applied') report(freshKind === 'startup-failed' ? t('msg.startupFailed') : t('msg.savedNotApplied'), true)
          else report(t('msg.undoneWithNewSession'), false)
        })
      }

      function requestUndo() { if (canUndo) setConfirm({ kind: 'undo' }) }
      function requestDiscard() { if (dirty) setConfirm({ kind: 'discard' }) }
      function requestApply() { if (canApply) setConfirm({ kind: 'apply' }) }

      function acceptConfirm() {
        const kind = confirm && confirm.kind
        setConfirm(null)
        if (kind === 'apply') applyDraft()
        else if (kind === 'undo') undoChange()
        else if (kind === 'discard') discardDraft()
        else if (kind === 'refresh' || kind === 'refreshBoth' || kind === 'guardRefresh') refreshFromServer(true)
        else if (kind === 'exit' || kind === 'exitBoth' || kind === 'guardExit') exitCenter()
        else if (kind === 'import' && fileRef.current) fileRef.current.click()
      }

      function requestImport() {
        if (lock.current) return
        if (dirtyRef.current) { setConfirm({ kind: 'import' }); return }
        if (fileRef.current) fileRef.current.click()
      }

      function onFileChange(event) {
        const file = event.target.files && event.target.files[0]
        event.target.value = ''
        if (!file) return undefined
        return run('busy.import', async () => {
          try {
            if (file.size > RELAY_IMPORT_LIMIT) throw new RelayFormatError('tooLarge', { max: 512 })
            const parsed = parseRelayImport(await file.text())
            if (!dataRef.current) throw new Error(t('error.loadTitle'))
            const next = structuredClone(parsed.config)
            draftRef.current = next
            dirtyRef.current = stableStringify(next) !== stableStringify(dataRef.current.config)
            setDraft(next)
            applyValidation(null)
            setImportPreview({ name: file.name, summary: parsed.summary })
            setAdding(false)
            report(t('msg.imported'), false)
          } catch (error) {
            report(error instanceof RelayFormatError ? relayErrorText(error, t) : t('error.importRead'), true)
          }
        })
      }

      function downloadJson() {
        if (lock.current) return
        try {
          const current = draftRef.current
          const revision = dataRef.current ? dataRef.current.revision : undefined
          const payload = createRelayExport(current, validationRef.current, stableStringify(current), revision)
          const blob = new Blob([payload.text], { type: 'application/json;charset=utf-8' })
          const url = URL.createObjectURL(blob)
          const anchor = downloadRef.current
          if (!anchor) throw new Error('download anchor unavailable')
          anchor.href = url
          anchor.download = payload.filename
          anchor.click()
          setTimeout(() => URL.revokeObjectURL(url), 1000)
          report(t('export.done'), false)
        } catch (error) {
          report(error instanceof RelayFormatError ? relayErrorText(error, t) : t('export.failed'), true)
        }
      }

      useEffect(() => {
        mountedRef.current = true
        return () => { mountedRef.current = false }
      }, [])

      useEffect(() => {
        if (initializedRef.current && dirtyRef.current) { report(t('msg.sessionChanged'), true); return }
        initializedRef.current = true
        refreshFromServer(false)
      }, [session])

      useEffect(() => {
        if (!dirty && !guardDirty) return undefined
        const handler = event => { event.preventDefault(); event.returnValue = '' }
        window.addEventListener('beforeunload', handler)
        return () => window.removeEventListener('beforeunload', handler)
      }, [dirty, guardDirty])

      useEffect(() => {
        if (!confirm) return undefined
        const handler = event => { if (event.key === 'Escape') { event.preventDefault(); setConfirm(null) } }
        window.addEventListener('keydown', handler)
        return () => window.removeEventListener('keydown', handler)
      }, [confirm])

      function pageContent() {
        if (!draft) return null
        const dataProviders = Array.isArray(data.providers) ? data.providers : []
        const models = Object.keys(draft.models || {})
        const modes = Object.keys(draft.modes || {})
        const id = modes.includes(mode) ? mode : modes[0]
        const name = models.includes(alias) ? alias : models[0]
        const m = id ? draft.modes[id] : null
        const rt = data.runtime || {}
        const primaryNames = { lead: t('primary.lead'), execute: t('primary.execute'), review: t('primary.review') }
        const slotNames = { executor: t('slot.executor'), helper: t('slot.helper'), reviewer: t('slot.reviewer') }
        const modePick = id ? select(id, modes.map(k => [k, draft.modes[k].name]), v => { setMode(v); setAdding(false) }, { 'aria-label': t('overview.modeAria') }) : null
        const setModeField = (k, v) => change(c => {
          nonempty(c.modes[id], k, v)
          reconcileModeBackups(c.modes[id], c.models)
        })
        const setModeBackup = (slot, index, value) => change(c => { assignModeBackup(c.modes[id], slot, index, value, models, c.models) })

        if (page === 'overview') {
          const used = new Set(Object.values(draft.models || {}).map(a => a.provider))
          const ready = dataProviders.filter(p => used.has(p.id) && p.registered).length
          const summaryKeys = runState.kind === 'applied' ? ['summary.active.title', 'summary.active.body']
            : runState.kind === 'startup-failed' ? ['summary.startupFailed.title', 'summary.startupFailed.body']
            : runState.kind === 'old-running' ? ['summary.oldRunning.title', 'summary.oldRunning.body']
            : runState.kind === 'draft-running' ? ['summary.draftRunning.title', 'summary.draftRunning.body']
            : ['summary.pending.title', 'summary.pending.body']
          const summaryTitle = dirty ? t('summary.dirty.title') : t(summaryKeys[0])
          const summaryBody = dirty ? t(validated ? 'summary.dirty.validated' : 'summary.dirty.body') : t(summaryKeys[1])
          const stat = (label, value, target, part) => h('button', { type: 'button', className: 'dmr-stat', onClick: () => go(target, part) }, sub(label), row(strong(value), glyph('next', 14)))
          const exportTitle = canExport ? t('migration.exportDesc') : validation && validation.ok ? t('export.stale') : t('export.needValidate')
          return box('dmr-stack',
            box('dmr-card dmr-summary dmr-stack',
              box('dmr-summary-main',
                box('dmr-stack dmr-summary-copy',
                  box('dmr-heading', wrap(strong(summaryTitle), badge(data.storage === 'profile' ? t('storage.profile') : t('storage.unknown'), data.storage === 'profile' ? 'blue' : 'warn'), ...statusBadges),
                  sub(summaryBody))),
                wrap(btn(t('action.openDiagnostics'), () => go('diagnostics'), { icon: 'pulse', kind: 'quiet' }))),
              !canSave && box('dmr-callout warn', t('summary.readOnly')),
              runtimeForeign ? box('dmr-callout warn', t('runtime.foreign')) : rt.issue && box('dmr-callout warn', rt.issue),
              used.size > ready && box('dmr-callout warn dmr-wrap', h('span', null, t('overview.unregistered', { count: used.size - ready })), btn(t('overview.configureModels'), () => go('models', 'alias'), { icon: 'layers' })),
              box('dmr-stats', stat(t('summary.stat.providers'), ready + ' / ' + used.size, 'models', 'provider'), stat(t('summary.stat.models'), models.length, 'models'), stat(t('summary.stat.modes'), modes.length, 'modes'))),
            heading(t('section.flow'), modePick),
            id ? box('dmr-card dmr-stack',
              box('dmr-heading', wrap(strong(m.name), badge('relay-' + id), badge(primaryNames[m.role] || m.role, 'blue')), btn(t('action.editBindings'), () => { setMode(id); go('modes') }, { icon: 'edit' })),
              h(Flow, { config: draft, mode: id, t })) : box('dmr-card dmr-stack', sub(t('overview.noModes')), wrap(btn(t('action.addMode'), () => go('modes'), { icon: 'plus' }))),
            heading(t('section.aliases'), btn(t('action.manageModels'), () => go('models'), { kind: 'quiet' })),
            box('dmr-list', ...models.map(k => {
              const model = draft.models[k]
              const provider = dataProviders.find(p => p.id === model.provider)
              return h('button', { key: k, className: 'dmr-line', type: 'button', onClick: () => { setAlias(k); go('models', 'alias') } }, glyph('layers'), box('dmr-description', strong(k), sub(model.provider)), box('dmr-description', model.model, sub(effortsLabel(model.reasoningEffort, t))), badge(provider && provider.registered ? t('provider.registered') : t('provider.unregistered'), provider && provider.registered ? 'good' : 'warn'), glyph('next', 15))
            })),
            models.length === 0 && box('dmr-card', sub(t('overview.noModels'))),
            box('dmr-card dmr-stack dmr-migration',
              heading(t('section.migration')),
              box('dmr-migration-row', box('dmr-description', strong(t('migration.importTitle')), sub(t('migration.importDesc'))), btn(t('action.import'), requestImport, { icon: 'upload', disabled: !!busyKey })),
              box('dmr-migration-row', box('dmr-description', strong(t('migration.exportTitle')), sub(t('migration.exportDesc'))), btn(t('action.export'), downloadJson, { icon: 'download', disabled: !canExport || !!busyKey, title: exportTitle })),
              importPreview && box('dmr-callout good dmr-stack', strong(t('import.previewTitle')), sub(t('import.previewText', { name: importPreview.name, models: importPreview.summary.models, modes: importPreview.summary.modes }))))
          )
        }

        if (page === 'guard') return h(Guard, { data, t, form: guardForm, dirty: guardDirty, conflict: guardConflict, check: guardCheck, busy: !!busyKey, canSave: canSaveGuard, change: changeGuard, save: saveGuard, discard: discardGuard })

        if (page === 'cost') return h(Cost, { draft, t, change, check: costCheckResult })

        if (page === 'diagnostics') return h(Diagnostics, { data, t })

        if (page === 'models') {
          return box('dmr-stack',
            segments([['alias', t('tabs.aliases')], ['provider', t('tabs.providers')]], section, v => { setSection(v); setAdding(false) }, t('nav.models')),
            section === 'provider' ? h(Providers, { ctx, t, call, report, refresh: refreshProviders, render: props.renderFactorySlot, data }) :
            box('dmr-stack',
              heading(t('heading.chooseModel'), btn(adding ? t('action.cancel') : t('action.addAlias'), () => setAdding(!adding), { icon: adding ? null : 'plus', disabled: models.length >= 32 })),
              models.length > 0 ? segments(models.map(k => [k, k]), name, k => { setAlias(k); setAdding(false) }, t('tabs.aliases')) : sub(t('aliases.empty')),
              adding && h(Add, { key: 'add-model', kind: 'model', t, create: k => {
                if (models.includes(k)) return false
                const base = name ? draft.models[name] : { provider: dataProviders[0] ? dataProviders[0].id : '', model: '' }
                const copy = structuredClone(base)
                change(c => { c.models[k] = copy })
                setAlias(k); setAdding(false); return true
              } }),
              name ? h(ModelEditor, { key: name, name, model: draft.models[name], providers: dataProviders, change: fn => change(c => fn(c.models[name])), call, report, busy: !!busyKey, run, t }) : box('dmr-card', sub(t('aliases.empty'))),
              wrap(sub(t('aliases.needProvider')), btn(t('action.manageProviders'), () => go('models', 'provider'), { kind: 'link' })),
              heading(t('aliases.usedByModes')),
              box('dmr-list', ...modes.filter(k => ['primary', 'executor', 'helper', 'reviewer'].some(field => draft.modes[k][field] === name)).map(k => {
                const entry = draft.modes[k]
                const boundNames = Object.entries({ primary: primaryNames[entry.role], ...slotNames }).filter(([field]) => entry[field] === name).map(pair => pair[1])
                return h('button', { className: 'dmr-line', type: 'button', key: k, onClick: () => { setMode(k); go('modes') } }, strong(entry.name), sub(boundNames.join(' / ')), glyph('next'))
              })),
              !modes.some(k => ['primary', 'executor', 'helper', 'reviewer'].some(field => draft.modes[k][field] === name)) && sub(t('aliases.notBound'))
            )
          )
        }

        return box('dmr-stack',
          heading(t('nav.modes'), wrap(modePick, btn(adding ? t('action.cancel') : t('action.addMode'), () => setAdding(!adding), { icon: adding ? null : 'plus', disabled: modes.length >= 24 || models.length === 0 }))),
          adding && h(Add, { key: 'add-mode', kind: 'mode', t, create: (k, role) => {
            if (modes.includes(k)) return false
            const base = m || draft.modes[modes[0]] || { primary: models[0] }
            if (!base) return false
            change(c => {
              const next = { name: k, role, primary: base.primary || models[0] }
              if (role === 'lead') next.executor = base.executor || base.primary || models[0]
              c.modes[k] = next
            })
            setMode(k); setAdding(false); return true
          } }),
          m ? box('dmr-card dmr-stack',
            box('dmr-heading', strong('relay-' + id), badge(primaryNames[m.role] || m.role, 'blue')),
            field(t('mode.nameLabel'), input(m.name, v => setModeField('name', v), { maxLength: 64 })),
            row(glyph('shield'), sub(t('mode.role.' + m.role))),
            h(Flow, { config: draft, mode: id, t, change: setModeField, changeBackup: setModeBackup }),
            h('details', null, h('summary', null, t('flow.backupsHelpTitle')), box('dmr-stack dmr-details-body dmr-backup-help',
              sub(t('flow.backupsHelpGuard')), sub(t('flow.backupsHelpFallback')), sub(t('flow.backupsHelpLimits')))),
            h('details', null, h('summary', null, t('mode.extra')), box('dmr-stack dmr-details-body',
              field(t('mode.currentInstruction'), h('textarea', { className: 'dmr-input', maxLength: 4000, value: m.instruction || '', onChange: e => setModeField('instruction', e.target.value) })),
              field(t('mode.allInstruction'), h('textarea', { className: 'dmr-input', maxLength: 4000, value: draft.instruction || '', onChange: e => change(c => nonempty(c, 'instruction', e.target.value)) })),
              sub(t('mode.instructionHint'))))) : box('dmr-card', sub(t('overview.noModes'))),
          box('dmr-callout', t('mode.note'))
        )
      }

      const tabs = [['overview', t('nav.overview')], ['models', t('nav.models')], ['modes', t('nav.modes')], ['guard', t('nav.guard')], ['cost', t('nav.cost')], ['diagnostics', t('nav.diagnostics')]]
      let content = null
      if (!draft) content = box('dmr-card dmr-empty dmr-stack', strong(busyKey ? t('busy.read') : t('error.loadTitle')), sub(t('error.loadBody')), busyKey && h('progress', { 'aria-label': busy }), !busyKey && wrap(btn(t('action.retry'), () => refreshFromServer(false), { icon: 'refresh' })))
      else content = pageContent()
      const footerVisible = !!busyKey || !!message || !!confirm || (!!draft && page !== 'guard')
      const label = t('action.close')
      return h('section', { className: 'dmr-center', 'aria-label': t('title') },
        h('style', null, css),
        h('input', { ref: fileRef, type: 'file', accept: '.json,application/json', className: 'dmr-hidden', tabIndex: -1, 'aria-label': t('import.fileAria'), onChange: onFileChange }),
        h('a', { ref: downloadRef, className: 'dmr-hidden', hidden: true, tabIndex: -1, 'aria-hidden': true, download: RELAY_EXPORT_NAME }, RELAY_EXPORT_NAME),
        h('div', { className: 'dmr-body', ref: bodyRef }, box('dmr-width',
          h('header', { className: 'dmr-header' },
            box('dmr-brand', box('dmr-brand-mark', glyph('cluster', 23)), box('dmr-brand-copy', h('h1', null, t('title')), sub(t('subtitle')))),
            wrap(btn(t('action.refresh'), requestRefresh, { icon: 'refresh', kind: 'quiet', disabled: !!busyKey }), btn(t('action.back'), requestExit, { icon: 'back', kind: 'quiet', disabled: !!busyKey }))),
          h('nav', { className: 'dmr-tabs', 'aria-label': t('title') }, ...tabs.map(([id, title]) => h('button', { type: 'button', key: id, disabled: !!busyKey, onClick: () => go(id), 'aria-current': id === page ? 'page' : undefined }, title))),
          h('fieldset', { className: 'dmr-content', disabled: !!busyKey }, content))),
        footerVisible && h('footer', { className: 'dmr-footer' }, box('dmr-width',
          busyKey && box('dmr-busy', h('progress', { 'aria-label': busy }), h('span', null, busy)),
          message && h('div', { className: 'dmr-feedback ' + (message.warn ? 'warn' : 'good'), role: message.warn ? 'alert' : 'status' }, h('span', null, message.text), btn(t('action.close'), () => setMessage(null), { kind: 'quiet', ariaLabel: label })),
          confirm && !busyKey ? h('div', { className: 'dmr-confirm', role: 'alertdialog', 'aria-label': t('confirm.' + confirm.kind + '.title') },
            box('dmr-description', strong(t('confirm.' + confirm.kind + '.title')), sub(t('confirm.' + confirm.kind + '.body'))),
            wrap(btn(t('action.cancel'), () => setConfirm(null), { autoFocus: true }), btn(t('confirm.' + confirm.kind + '.button'), acceptConfirm, { kind: confirm.kind === 'discard' ? '' : 'primary' }))) :
          (draft && data && page !== 'guard' && box('dmr-actions',
            box('dmr-actions-status', wrap(
              ...statusBadges,
              dirty && btn(t('action.discard'), requestDiscard, { kind: 'quiet', disabled: !!busyKey })
            ), sub(runtimeForeign ? t('runtime.foreign') : t('footer.persistNote'))),
            wrap(
              btn(t('action.undo'), requestUndo, { icon: 'undo', kind: 'quiet', disabled: !canUndo || !!busyKey, title: !canSave ? t('undo.readOnly') : !canUndo ? t('undo.none') : t('confirm.undo.body') }),
              btn(t('action.validate'), checkDraft, { icon: 'check', disabled: !!busyKey || costInvalid, title: costInvalid ? t('cost.fixBeforeSubmit') : undefined }),
              btn(t('action.saveDraft'), saveDraft, { icon: 'save', disabled: !canSaveDraft, title: costInvalid ? t('cost.fixBeforeSubmit') : !canSave ? t('save.readOnly') : !dirty ? t('save.needDirty') : t('footer.persistNote') }),
              btn(t('action.apply'), requestApply, { kind: 'primary', icon: 'check', disabled: !canApply, title: costInvalid ? t('cost.fixBeforeSubmit') : !canSave ? t('apply.readOnly') : runtimeForeign ? t('runtime.foreign') : !validated ? t('apply.needValidate') : runState.kind === 'applied' && !dirty ? t('apply.noChanges') : t('footer.applyHint') })
            )
          ))
        ))
      )
    }

    return {
      inject: ['slots', 'locale', 'connection', 'layout'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(key, { zh: UI.zh, en: UI.en }), 'model relay center locale')
        const t = ctx.locale.bind(key)
        const abort = new AbortController()
        async function call(payload) {
          let result
          try { result = await ctx.connection.rpc.call('/api', endpoint, payload, abort.signal) }
          catch { throw new Error(t('error.connect')) }
          if (!result || !result.ok) throw new Error(result && result.error && result.error.message ? result.error.message : t('error.unknown'))
          return result.value
        }
        const Panel = props => h(Center, { ctx, t, props, call })
        const Icon = ({ size, active }) => glyph('cluster', size || 20, active ? 2 : 1.65)
        register(ctx, key, t, Panel, Icon)
        ctx.effect(() => () => abort.abort(), 'model relay center lifetime')
      },
    }
  },
})
