// Deterministic offline build: only static sources inside this repository are read.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.dirname(fileURLToPath(import.meta.url))
const destination = path.join(root, 'client.js')

function readSource(name) {
  return fs.readFileSync(path.join(root, name), 'utf8').replace(/\r\n?/g, '\n')
}

function replaceOnce(source, marker, value) {
  const at = source.indexOf(marker)
  if (at < 0 || source.indexOf(marker, at + marker.length) >= 0) throw new Error('Build marker must occur exactly once: ' + marker)
  return source.slice(0, at) + value + source.slice(at + marker.length)
}

/** Return the browser module generated from panel.js, panel.css and register.mjs. */
export function buildClientSource() {
  const panel = readSource('panel.js')
  const css = readSource('panel.css')
  const registration = readSource('register.mjs').replace(/^export /gm, '').trimEnd()
  if (!registration.includes('function register(')) throw new Error('register.mjs must export register()')
  if (!registration.includes('function parseRelayImport(')) throw new Error('register.mjs must export parseRelayImport()')
  if (!registration.includes('function createRelayExport(')) throw new Error('register.mjs must export createRelayExport()')
  if (/^export /m.test(registration)) throw new Error('register.mjs contains an unsupported export form')
  let output = replaceOnce(panel, '/*REGISTER*/', registration)
  output = replaceOnce(output, '/*PANEL_CSS*/null', JSON.stringify(css))
  if (!output.endsWith('\n')) output += '\n'
  if (output.includes('\r')) throw new Error('Generated client must use LF line endings')
  return output
}

/** Compare the committed client.js with a fresh in-memory build without touching files. */
export function checkClient() {
  const expected = buildClientSource()
  const actual = fs.existsSync(destination) ? fs.readFileSync(destination, 'utf8') : null
  return { ok: actual === expected, expected, actual }
}

/** Rebuild client.js from this repository's static sources. */
export function writeClient() {
  const output = buildClientSource()
  fs.writeFileSync(destination, output, 'utf8')
  return output
}

function runCli(args) {
  if (args.length === 0) {
    const output = writeClient()
    process.stdout.write('Built client.js (' + Buffer.byteLength(output, 'utf8') + ' bytes, LF).\n')
    return 0
  }
  if (args.length === 1 && args[0] === '--check') {
    const result = checkClient()
    if (!result.ok) {
      process.stderr.write('client.js is missing or differs from the static sources. Run node build.mjs.\n')
      return 1
    }
    process.stdout.write('client.js matches a fresh deterministic build.\n')
    return 0
  }
  process.stderr.write('Usage: node build.mjs [--check]\n')
  return 2
}

const invoked = process.argv[1] ? path.resolve(process.argv[1]) : ''
if (invoked === fileURLToPath(import.meta.url)) {
  process.exitCode = runCli(process.argv.slice(2))
}
