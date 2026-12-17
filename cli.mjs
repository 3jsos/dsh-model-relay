#!/usr/bin/env node
/**
 * dsh-model-relay offline JSON CLI.
 *
 * Handles only the JSON used for import/export between the relay center and a
 * user. It never touches a DSH profile, installs or imports plugin code, reads
 * credentials, or uses the network. Zero third-party dependencies; Node 22+ ESM.
 */
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { compile, RelayConfigError } from './lib/compile.mjs'
import { defaults } from './lib/defaults.js'

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url))
const DEFAULT_EXAMPLE = path.join(SCRIPT_DIR, 'examples', 'relay.json')
const DEFAULT_LOCAL_FILE = 'relay.json'
const BACKUP_DIRECTORY = '.relay-backups'
const SLOT_NAMES = Object.freeze(['primary', 'executor', 'helper', 'reviewer'])
const SLOT_TOOLS = Object.freeze([
  ['executor', 'relay_execute'],
  ['helper', 'relay_quick'],
  ['reviewer', 'relay_review'],
])
const SLOTS = new Set(SLOT_NAMES)

// Static descriptions only: compiler messages can contain user values, so they
// are never printed. Callers see the stable error code plus the config path.
const ERROR_HINTS = Object.freeze({
  INVALID_JSON: 'JSON 语法无效',
  FILE_READ_FAILED: '文件无法读取',
  FILE_WRITE_FAILED: '文件无法写入',
  INVALID_TYPE: '字段类型无效',
  INVALID_OBJECT: '配置结构无效（仅允许普通 JSON 对象）',
  UNKNOWN_KEY: '存在不允许的字段',
  MISSING_KEY: '缺少必填字段',
  INVALID_ENUM: '枚举值无效',
  INVALID_STRING: '字符串格式或长度无效',
  INVALID_ALIAS: '模型别名格式无效',
  INVALID_MODE_ID: '模式 ID 格式无效',
  DANGLING_REFERENCE: '引用了不存在的模型别名',
  REVIEW_CANNOT_DELEGATE: '只读 review 模式不能绑定委派角色',
  INVALID_CANDIDATE: '模型候选配置无效（候选顺序、路由去重、档位与价格范围）',
  INVALID_COST_SCHEDULER: '分时成本调度配置无效（档位、倍率、时段、时区与日期）',
  RESERVED_NAME: '使用了保留名称',
  LIMIT_EXCEEDED: '超出数量或长度上限',
  CREDENTIALS_NOT_ALLOWED: '不接受凭据或疑似凭据；请只在 DSH 凭据存储中管理密钥',
})

const HELP = [
  'dsh-model-relay — 零依赖 Node ESM 离线配置工具（Node.js 22+）',
  '',
  '用法：',
  '  node cli.mjs init [file]',
  '  node cli.mjs check [file]',
  '  node cli.mjs bind <mode> <primary|executor|helper|reviewer> <alias> [file]',
  '  node cli.mjs undo [file]',
  '  node cli.mjs help',
  '',
  '默认与路径：',
  '  init/bind/undo 的 [file] 默认是当前目录的 relay.json。',
  '  check 不带 [file] 时读取脚本同目录的 examples/relay.json。',
  '  相对路径以当前工作目录为基准。',
  '',
  '命令：',
  '  init   创建公开默认 v1 配置（3 个模型别名、3 个模式）；目标已有文件时拒绝覆盖。',
  '  check  只读离线校验 JSON 并输出简明路由预览与错误码；不打印 instruction 或疑似凭据。',
  '  bind   把已有模式的角色绑定到已有模型别名；仅当配置实际变化时先备份原文件。',
  '         备份位于目标文件同目录的 .relay-backups/，可用 undo 撤销。',
  '  undo   仅当当前文件仍是某次 bind 的结果时，恢复该次 bind 前的版本；手动改过则不覆盖。',
  '  help   显示本帮助。',
  '',
  '安全边界：',
  '  - 仅处理本地 JSON；不修改 DSH Profile、不安装或导入插件、不联网、不上传。',
  '  - 不读取、写入或输出 API 密钥；不要把密钥放进 JSON，凭据由 DSH 凭据存储管理。',
  '  - 生效流程：在模型协作中心手动导入 JSON → 查看预览 → 明确确认应用。',
  '  - 退出码：0 成功；1 读取、校验、写入或回滚失败；2 命令用法错误。',
  '',
].join('\n')

class CliError extends Error {
  constructor(code, message, exitCode = 1, errorPath = undefined) {
    super(message)
    this.name = 'CliError'
    this.code = code
    this.exitCode = exitCode
    this.errorPath = errorPath
  }
}

function usageError(message) {
  return new CliError('USAGE', message, 2)
}

function cleanText(value) {
  return String(value).replace(/[\u0000-\u001f\u007f]/g, ' ').slice(0, 400)
}

function presentPath(file, cwd) {
  const relative = path.relative(cwd, file)
  if (relative !== '' && relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative)) {
    return relative.split(path.sep).join('/')
  }
  return file
}

function requirePathArg(value, label) {
  if (value !== undefined && value.length === 0) throw usageError(label + '不能为空。')
  return value
}

function readRaw(target, display) {
  try {
    return fs.readFileSync(target, 'utf8')
  } catch {
    throw new CliError('FILE_READ_FAILED', '无法读取文件：' + display)
  }
}

function parseRaw(raw, display) {
  try {
    const text = raw.charCodeAt(0) === 0xFEFF ? raw.slice(1) : raw
    return JSON.parse(text)
  } catch {
    throw new CliError('INVALID_JSON', 'JSON 语法无效：' + display)
  }
}

function toConfigCliError(error) {
  if (!(error instanceof RelayConfigError)) {
    return new CliError('CONFIG_CHECK_FAILED', '配置校验失败；未输出内部异常详情。')
  }
  const code = typeof error.code === 'string' && /^[A-Z][A-Z0-9_]*$/.test(error.code) ? error.code : 'CONFIG_CHECK_FAILED'
  const hint = ERROR_HINTS[code] || '配置校验失败'
  const where = typeof error.path === 'string' && error.path.length > 0 ? cleanText(error.path) : undefined
  return new CliError(code, hint, 1, where)
}

function compileOrFail(config) {
  try {
    return compile(config)
  } catch (error) {
    throw toConfigCliError(error)
  }
}

function readValidated(target, display) {
  const raw = readRaw(target, display)
  const config = parseRaw(raw, display)
  const compiled = compileOrFail(config)
  return { raw, config, compiled }
}

function sha256Hex(text) {
  return crypto.createHash('sha256').update(text, 'utf8').digest('hex')
}

function writeAtomic(target, text) {
  const temporary = path.join(
    path.dirname(target),
    '.' + path.basename(target) + '.' + process.pid + '.' + crypto.randomBytes(6).toString('hex') + '.tmp',
  )
  try {
    fs.writeFileSync(temporary, text, { encoding: 'utf8', flag: 'wx' })
    fs.renameSync(temporary, target)
  } catch (error) {
    try { fs.unlinkSync(temporary) } catch { /* best-effort cleanup */ }
    throw error
  }
}

function formatRoute(route) {
  const effort = route.reasoningEffort === undefined ? '' : ' (' + route.reasoningEffort + ')'
  return route.provider + '/' + route.model + effort
}

function backupDirectory(target) {
  return path.join(path.dirname(target), BACKUP_DIRECTORY)
}

function listBackups(target) {
  const directory = backupDirectory(target)
  let names
  try {
    names = fs.readdirSync(directory)
  } catch (error) {
    if (error && error.code === 'ENOENT') return []
    throw new CliError('BACKUP_READ_FAILED', '无法读取回滚备份目录。')
  }
  const prefix = path.basename(target) + '.bind-'
  const entries = []
  for (const name of names) {
    if (!name.startsWith(prefix) || !name.endsWith('.json')) continue
    const match = /^(\d{4,})-([a-f0-9]{12})$/.exec(name.slice(prefix.length, -5))
    if (!match) continue
    entries.push({ seq: Number(match[1]), postHash: match[2], file: path.join(directory, name), name })
  }
  return entries.sort((left, right) => left.seq - right.seq)
}

function commandInit(args, context) {
  if (args.length > 1) throw usageError('init 最多接受一个文件路径。用法：node cli.mjs init [file]')
  const raw = requirePathArg(args[0], '文件路径')
  const display = cleanText(raw === undefined ? DEFAULT_LOCAL_FILE : raw)
  const target = path.resolve(context.cwd, raw === undefined ? DEFAULT_LOCAL_FILE : raw)
  if (fs.existsSync(target)) throw new CliError('FILE_EXISTS', '目标已存在，拒绝覆盖：' + display)
  try {
    fs.mkdirSync(path.dirname(target), { recursive: true })
  } catch {
    throw new CliError('FILE_WRITE_FAILED', '无法创建父目录：' + display)
  }
  const text = JSON.stringify(defaults(), null, 2) + '\n'
  try {
    fs.writeFileSync(target, text, { encoding: 'utf8', flag: 'wx' })
  } catch (error) {
    if (error && error.code === 'EEXIST') throw new CliError('FILE_EXISTS', '目标已存在，拒绝覆盖：' + display)
    throw new CliError('FILE_WRITE_FAILED', '无法写入文件：' + display)
  }
  context.out('已创建默认配置：' + display + '\n')
  context.out('仅创建本地 JSON；在模型协作中心手动导入、预览并确认应用。本工具不安装、不上传，也不修改 DSH Profile。\n')
  return 0
}

function commandCheck(args, context) {
  if (args.length > 1) throw usageError('check 最多接受一个文件路径。用法：node cli.mjs check [file]')
  requirePathArg(args[0], '文件路径')
  const useDefault = args.length === 0
  const display = cleanText(useDefault ? 'examples/relay.json' : args[0])
  const target = useDefault ? DEFAULT_EXAMPLE : path.resolve(context.cwd, args[0])
  const { config, compiled } = readValidated(target, display)
  const routes = compiled[0] && compiled[0].insert && compiled[0].insert[0]
    ? compiled[0].insert[0].config.routes
    : {}
  const modeIds = Object.keys(config.modes)
  context.out('配置有效：' + display + '（v1，' + Object.keys(config.models).length + ' 个模型别名，' + modeIds.length + ' 个模式）\n')
  context.out('路由预览：\n')
  for (const modeId of modeIds) {
    const mode = config.modes[modeId]
    const route = routes['relay-' + modeId]
    context.out('  ' + modeId + ' [' + route.role + '] 主模型 ' + mode.primary + ' -> ' + formatRoute(route.primary) + '\n')
    for (const [slot, tool] of SLOT_TOOLS) {
      if (!Object.hasOwn(route.targets, tool)) continue
      context.out('    ' + tool + ' -> ' + mode[slot] + ' -> ' + formatRoute(route.targets[tool]) + '\n')
    }
  }
  context.out('仅离线校验与预览：未写入文件、未安装或导入任何代码、未修改 DSH Profile，也不验证凭据、账号或模型可用性。\n')
  context.out('下一步：在模型协作中心手动导入 JSON，查看预览并明确确认应用。\n')
  return 0
}

function commandBind(args, context) {
  if (args.length < 3 || args.length > 4) {
    throw usageError('bind 需要 <mode> <slot> <alias> [file]。用法：node cli.mjs bind <mode> <primary|executor|helper|reviewer> <alias> [file]')
  }
  const [modeId, slot, alias, fileArg] = args
  if (modeId.length === 0) throw usageError('模式 ID 不能为空。')
  if (!SLOTS.has(slot)) throw usageError('角色无效：只能是 primary、executor、helper 或 reviewer。')
  if (alias.length === 0) throw usageError('模型别名不能为空。')
  requirePathArg(fileArg, '文件路径')
  const rawFile = fileArg === undefined ? DEFAULT_LOCAL_FILE : fileArg
  const display = cleanText(rawFile)
  const target = path.resolve(context.cwd, rawFile)
  const { raw: originalRaw, config: original } = readValidated(target, display)
  if (!Object.hasOwn(original.modes, modeId)) {
    throw new CliError('MODE_NOT_FOUND', '未找到指定模式；未修改文件。')
  }
  if (!Object.hasOwn(original.models, alias)) {
    throw new CliError('ALIAS_NOT_FOUND', '未找到指定模型别名；请先在 JSON 中定义该别名，未修改文件。')
  }
  const mode = original.modes[modeId]
  if (mode.role === 'review' && slot !== 'primary') {
    throw new CliError('REVIEW_CANNOT_DELEGATE', ERROR_HINTS.REVIEW_CANNOT_DELEGATE + '；未修改文件。', 1, '$.modes.' + modeId + '.' + slot)
  }
  const previous = Object.hasOwn(mode, slot) ? mode[slot] : null
  if (previous === alias) {
    context.out('未变化：' + display + ' 中 ' + modeId + '.' + slot + ' 已是 ' + alias + '。\n')
    context.out('未写入文件，也未新增备份。\n')
    return 0
  }
  const next = structuredClone(original)
  next.modes[modeId][slot] = alias
  compileOrFail(next)
  const nextRaw = JSON.stringify(next, null, 2) + '\n'
  const postHash = sha256Hex(nextRaw).slice(0, 12)
  const directory = backupDirectory(target)
  let backupPath
  try {
    const existing = listBackups(target)
    const nextSequence = existing.reduce((largest, entry) => Math.max(largest, entry.seq), 0) + 1
    fs.mkdirSync(directory, { recursive: true })
    const name = path.basename(target) + '.bind-' + String(nextSequence).padStart(4, '0') + '-' + postHash + '.json'
    backupPath = path.join(directory, name)
    fs.writeFileSync(backupPath, originalRaw, { encoding: 'utf8', flag: 'wx' })
  } catch (error) {
    if (error instanceof CliError) throw error
    throw new CliError('BACKUP_FAILED', '无法保存回滚备份；未修改配置文件。')
  }
  try {
    writeAtomic(target, nextRaw)
  } catch {
    try { fs.unlinkSync(backupPath) } catch { /* best-effort cleanup */ }
    throw new CliError('FILE_WRITE_FAILED', '无法写入文件；原配置未变：' + display)
  }
  context.out('已更新配置：' + display + '\n')
  context.out('  ' + modeId + '.' + slot + ': ' + (previous === null ? '（未设置）' : previous) + ' -> ' + alias + '\n')
  context.out('已保存回滚备份：' + cleanText(presentPath(backupPath, context.cwd)) + '\n')
  context.out('仅处理本地 JSON；请在模型协作中心手动导入、预览并确认应用。本工具不安装、不上传，也不修改 DSH Profile。\n')
  return 0
}

function commandUndo(args, context) {
  if (args.length > 1) throw usageError('undo 最多接受一个文件路径。用法：node cli.mjs undo [file]')
  requirePathArg(args[0], '文件路径')
  const display = cleanText(args[0] === undefined ? DEFAULT_LOCAL_FILE : args[0])
  const target = path.resolve(context.cwd, args[0] === undefined ? DEFAULT_LOCAL_FILE : args[0])
  const currentRaw = readRaw(target, display)
  const currentHash = sha256Hex(currentRaw).slice(0, 12)
  const matches = listBackups(target).filter((entry) => entry.postHash === currentHash)
  if (matches.length === 0) {
    throw new CliError('UNDO_UNAVAILABLE', '没有与当前文件匹配的 bind 备份；文件可能已被手动修改，未做任何改动。')
  }
  const chosen = matches[matches.length - 1]
  const backupRaw = readRaw(chosen.file, cleanText(presentPath(chosen.file, context.cwd)))
  const backupConfig = parseRaw(backupRaw, cleanText(presentPath(chosen.file, context.cwd)))
  compileOrFail(backupConfig)
  try {
    writeAtomic(target, backupRaw)
  } catch {
    throw new CliError('FILE_WRITE_FAILED', '无法写入回滚结果：' + display)
  }
  let cleanupWarning = false
  try { fs.unlinkSync(chosen.file) } catch { cleanupWarning = true }
  context.out('已回滚配置：' + display + '\n')
  context.out('已恢复 bind 前版本并重新校验通过。\n')
  context.out('仅处理本地 JSON；请在模型协作中心手动导入、预览并确认应用。本工具不安装、不上传，也不修改 DSH Profile。\n')
  if (cleanupWarning) context.err('警告 [BACKUP_CLEANUP_FAILED]：配置已回滚，但旧备份未能移除。\n')
  return 0
}

function printError(error, context) {
  if (error instanceof CliError) {
    const where = error.errorPath === undefined ? '' : '（' + error.errorPath + '）'
    context.err('错误 [' + error.code + ']：' + error.message + where + '\n')
    if (error.exitCode === 2) context.err('用法：运行 node cli.mjs help 查看帮助。\n')
    return error.exitCode
  }
  context.err('错误 [INTERNAL_ERROR]：命令执行失败；为避免泄露配置，未输出内部异常详情。\n')
  return 1
}

/**
 * Run the CLI in-process without touching process.argv, cwd or exitCode.
 * @param {string[]} [argv] CLI arguments without the node/script prefix.
 * @param {{cwd?: string, stdout?: {write(value: string): unknown}, stderr?: {write(value: string): unknown}}} [io]
 * @returns {number} 0 success, 1 file/config/bind/undo error, 2 usage error.
 */
export function runCli(argv = [], io = {}) {
  const cwd = path.resolve(typeof io.cwd === 'string' && io.cwd.length > 0 ? io.cwd : process.cwd())
  const stdout = io.stdout || process.stdout
  const stderr = io.stderr || process.stderr
  const context = {
    cwd,
    out: (text) => stdout.write(text),
    err: (text) => stderr.write(text),
  }
  try {
    const args = Array.from(argv, (value) => String(value))
    const command = args.length === 0 ? 'help' : args[0]
    const rest = args.slice(1)
    switch (command) {
      case 'help':
      case '--help':
      case '-h':
        if (rest.length !== 0) throw usageError('help 不接受参数。')
        context.out(HELP)
        return 0
      case 'init':
        return commandInit(rest, context)
      case 'check':
        return commandCheck(rest, context)
      case 'bind':
        return commandBind(rest, context)
      case 'undo':
        return commandUndo(rest, context)
      default:
        throw usageError('未知命令。')
    }
  } catch (error) {
    return printError(error, context)
  }
}

function isEntryPoint() {
  const invoked = process.argv[1]
  if (!invoked) return false
  const own = fileURLToPath(import.meta.url)
  const same = (left, right) => process.platform === 'win32'
    ? left.toLowerCase() === right.toLowerCase()
    : left === right
  try {
    return same(fs.realpathSync(path.resolve(invoked)), fs.realpathSync(own))
  } catch {
    return same(path.resolve(invoked), path.resolve(own))
  }
}

if (isEntryPoint()) {
  process.exitCode = runCli(process.argv.slice(2))
}
