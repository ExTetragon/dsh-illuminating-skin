// Host-side Antigravity quota adapter running the official local `agy` CLI.
// Preserves sanitized environment stripping, executable path validation,
// Windows .cmd safe launching, process-tree cancellation, and dual-pool parsing.
import { spawn } from 'node:child_process'
import { closeSync, openSync, readSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { delimiter, join } from 'node:path'
import { ubAsRecord } from '../shared/usage-core.js'
import { SourceError, clampPercent, normalizeResetAt, toFiniteNumber } from './usage-sources.js'

const AGY_DEFAULT_BASE_URL = 'https://antigravity.google'
const AGY_DEFAULT_TIMEOUT_MS = 15000
const AGY_MAX_OUTPUT_BYTES = 1024 * 1024

const AGY_DROP_EXACT_ENV = new Set([
  'CLOUD_CODE_URL',
  'GEMINI_API_KEY',
  'GOOGLE_API_KEY',
  'OPENAI_API_KEY',
  'ANTHROPIC_API_KEY',
  'ANTHROPIC_AUTH_TOKEN',
  'ANTHROPIC_BASE_URL',
  'CLAUDE_CODE_OAUTH_TOKEN',
  'XAI_API_KEY',
  'ACP_BACKEND',
  'ELECTRON_RUN_AS_NODE',
])

const AGY_DROP_PREFIX_ENV = ['DS_BOT_', 'DSH_', 'DEEPSEEK_', 'ANTIGRAVITY_', 'AGY_']

const AGY_WINDOW_RANK = {
  'gemini-5h': 0,
  'gemini-7d': 1,
  '3p-5h': 2,
  '3p-7d': 3,
  '5h': 4,
  '1d': 5,
  '7d': 6,
  '30d': 7,
}

function agyHasControlChars(value) {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i)
    if (code <= 0x1f || code === 0x7f) return true
  }
  return false
}

function agyDefaultIsFile(filePath) {
  try {
    return statSync(filePath).isFile()
  } catch {
    return false
  }
}

function agyIsPosixShebangScript(filePath) {
  let fd
  try {
    fd = openSync(filePath, 'r')
    const head = Buffer.alloc(2)
    const bytes = readSync(fd, head, 0, 2, 0)
    return bytes === 2 && head[0] === 0x23 && head[1] === 0x21
  } catch {
    return false
  } finally {
    if (fd !== undefined) {
      try { closeSync(fd) } catch {}
    }
  }
}

export function isAllowedAgyExecutablePath(filePath, platform = process.platform) {
  if (typeof filePath !== 'string' || agyHasControlChars(filePath)) return false
  const trimmed = filePath.trim()
  if (trimmed === '') return false
  if (/^(?:\\\\|\/\/)/.test(trimmed)) return false
  const base = trimmed.split(/[\\/]/).pop() ?? ''
  return platform === 'win32' || /^[A-Za-z]:[\\/]/.test(trimmed)
    ? /^agy(?:\.(?:exe|cmd))?$/i.test(base)
    : base === 'agy'
}

function agyEnvValue(env, name) {
  const upper = name.toUpperCase()
  for (const [key, value] of Object.entries(env)) {
    if (key.toUpperCase() === upper && typeof value === 'string' && value.trim() !== '') {
      return value.trim()
    }
  }
  return undefined
}

export function buildAgyEnv(baseEnv = process.env) {
  const clean = {}
  for (const [key, value] of Object.entries(baseEnv)) {
    if (value === undefined) continue
    const upper = key.toUpperCase()
    if (AGY_DROP_EXACT_ENV.has(upper)) continue
    if (AGY_DROP_PREFIX_ENV.some((prefix) => upper.startsWith(prefix))) continue
    clean[key] = value
  }
  return clean
}

export function resolveAgyExecutable(options = {}) {
  const isFile = options.isFile ?? agyDefaultIsFile
  const env = options.env ?? process.env
  const platform = options.platform ?? process.platform
  const userHome = options.home ?? homedir()

  if (options.agyPath !== undefined) {
    if (!isAllowedAgyExecutablePath(options.agyPath, platform)) return undefined
    const trimmed = options.agyPath.trim()
    if (!isFile(trimmed)) return undefined
    if (platform === 'win32' && options.isFile === undefined && !/\.(?:exe|cmd)$/i.test(trimmed) && agyIsPosixShebangScript(trimmed)) {
      return undefined
    }
    return trimmed
  }

  const names = platform === 'win32' ? ['agy.exe', 'agy.cmd', 'agy'] : ['agy']
  const dirs = []
  const pathEnv = agyEnvValue(env, 'PATH')
  if (pathEnv !== undefined) {
    for (const part of pathEnv.split(platform === 'win32' ? ';' : delimiter)) {
      const cleaned = part.trim().replace(/^"(.*)"$/, '$1')
      if (cleaned !== '') dirs.push(cleaned)
    }
  }

  if (platform === 'win32') {
    const localAppData = agyEnvValue(env, 'LOCALAPPDATA') ?? join(userHome, 'AppData', 'Local')
    const appData = agyEnvValue(env, 'APPDATA') ?? join(userHome, 'AppData', 'Roaming')
    dirs.push(
      join(localAppData, 'agy', 'bin'),
      join(appData, 'Antigravity', 'bin'),
      join(userHome, '.gemini', 'antigravity', 'bin'),
      join(userHome, '.local', 'bin'),
    )
  } else {
    dirs.push(
      join(userHome, '.local', 'bin'),
      join(userHome, '.gemini', 'antigravity', 'bin'),
      '/usr/local/bin',
      '/opt/homebrew/bin',
    )
  }

  const seen = new Set()
  for (const dir of dirs) {
    const key = platform === 'win32' ? dir.toLowerCase() : dir
    if (seen.has(key)) continue
    seen.add(key)
    for (const name of names) {
      const candidate = join(dir, name)
      if (!isFile(candidate)) continue
      if (platform === 'win32' && name === 'agy' && options.isFile === undefined && agyIsPosixShebangScript(candidate)) {
        continue
      }
      return candidate
    }
  }
  return undefined
}

function agyKillProcessTree(pid, fallback) {
  if (process.platform === 'win32' && pid !== undefined && Number.isSafeInteger(pid) && pid > 0) {
    try {
      const killer = spawn('taskkill', ['/pid', String(pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true })
      killer.once('error', fallback)
      killer.unref()
      return
    } catch {
      // fall through
    }
  }
  fallback()
}

function agyQuoteWinCmdArg(arg) {
  if (/^[A-Za-z0-9_./:-]+$/.test(arg)) return arg
  return '"' + arg.replace(/"/g, '""') + '"'
}

function agyDefaultExec(executable, args, options) {
  return new Promise((resolve, reject) => {
    if (options.signal?.aborted === true) {
      resolve({ code: null, stdout: '', stderr: '', aborted: true })
      return
    }
    const isWinCmdShim = process.platform === 'win32' && /\.cmd$/i.test(executable)
    if (isWinCmdShim && /["%\r\n&|<>^]/.test(executable)) {
      reject(new Error('Refusing unsafe characters in Windows .cmd executable path'))
      return
    }
    const spawnFile = isWinCmdShim
      ? (agyEnvValue(options.env, 'ComSpec') ?? 'C:\\Windows\\System32\\cmd.exe')
      : executable
    const spawnArgs = isWinCmdShim
      ? ['/d', '/s', '/c', '""' + executable + '" ' + args.map(agyQuoteWinCmdArg).join(' ') + '"']
      : [...args]
    const child = spawn(spawnFile, spawnArgs, {
      stdio: ['ignore', 'pipe', 'pipe'],
      env: options.env,
      shell: false,
      windowsHide: true,
      ...(isWinCmdShim ? { windowsVerbatimArguments: true } : {}),
    })

    let stdout = ''
    let stderr = ''
    let stdoutBytes = 0
    let stderrBytes = 0
    let settled = false
    let timedOut = false
    let aborted = false

    const stopChild = () => {
      agyKillProcessTree(child.pid, () => {
        try { child.kill('SIGTERM') } catch {}
      })
    }

    const timer = setTimeout(() => {
      timedOut = true
      stopChild()
    }, options.timeoutMs)

    const onAbort = () => {
      aborted = true
      stopChild()
    }
    options.signal?.addEventListener('abort', onAbort, { once: true })

    const cleanup = () => {
      clearTimeout(timer)
      options.signal?.removeEventListener('abort', onAbort)
    }

    child.stdout?.on('data', (chunk) => {
      if (stdoutBytes >= AGY_MAX_OUTPUT_BYTES) return
      const remaining = AGY_MAX_OUTPUT_BYTES - stdoutBytes
      const slice = chunk.length > remaining ? chunk.subarray(0, remaining) : chunk
      stdoutBytes += slice.length
      stdout += slice.toString('utf8')
    })

    child.stderr?.on('data', (chunk) => {
      if (stderrBytes >= AGY_MAX_OUTPUT_BYTES) return
      const remaining = AGY_MAX_OUTPUT_BYTES - stderrBytes
      const slice = chunk.length > remaining ? chunk.subarray(0, remaining) : chunk
      stderrBytes += slice.length
      stderr += slice.toString('utf8')
    })

    child.once('error', (error) => {
      if (settled) return
      settled = true
      cleanup()
      reject(error)
    })

    child.once('close', (code) => {
      if (settled) return
      settled = true
      cleanup()
      resolve({ code, stdout, stderr, timedOut, aborted })
    })
  })
}

function agyInferGroupPrefix(groupName, bucketId) {
  const id = (bucketId ?? '').trim().toLowerCase()
  if (id.startsWith('gemini-')) return 'gemini'
  if (id.startsWith('3p-')) return '3p'
  const name = (groupName ?? '').trim().toLowerCase()
  if (name.includes('gemini')) return 'gemini'
  if (name.includes('claude') || name.includes('gpt') || name.includes('third')) return '3p'
  return ''
}

function agyInferWindowSpan(windowField, bucketId, bucketName) {
  const raw = typeof windowField === 'string' ? windowField.trim().toLowerCase() : ''
  if (raw === '5h' || raw === 'five_hour' || raw === 'five-hour') return '5h'
  if (raw === 'weekly' || raw === 'week' || raw === '7d') return '7d'
  if (raw === 'daily' || raw === 'day' || raw === '1d') return '1d'
  if (raw === 'monthly' || raw === 'month' || raw === '30d') return '30d'

  const combined = ((typeof bucketId === 'string' ? bucketId : '') + ' ' + (typeof bucketName === 'string' ? bucketName : '')).toLowerCase()
  if (/(?:^|[-_\s])(5h|five[\s_-]?hour)(?:$|[-_\s])/.test(combined)) return '5h'
  if (/(?:^|[-_\s])(7d|week(?:ly)?)(?:$|[-_\s])/.test(combined)) return '7d'
  if (/(?:^|[-_\s])(1d|daily)(?:$|[-_\s])/.test(combined)) return '1d'
  if (/(?:^|[-_\s])(30d|month(?:ly)?)(?:$|[-_\s])/.test(combined)) return '30d'
  return undefined
}

function agyClassifyFailure(message, exitCode) {
  const clean = String(message || '').trim().slice(0, 240)
  if (/not signed in|sign in|log(?:ged)?\s*(?:in|out)|authentication|unauthenticated|expired|credentials?/i.test(clean)) {
    return new SourceError('auth', clean === '' ? 'Antigravity CLI is not signed in' : clean)
  }
  if (exitCode === 2 || /GEMINI_API_KEY|no account quota/i.test(clean)) {
    return new SourceError('config', clean === '' ? 'Antigravity account quota is unavailable' : clean)
  }
  return new SourceError('http', clean === '' ? 'agy exited with code ' + (exitCode ?? 'unknown') : clean)
}

export function parseAntigravityUsage(payload) {
  const root = ubAsRecord(payload)
  if (root === undefined) throw new SourceError('parse', 'agy usage output is not a JSON object')

  const status = typeof root.status === 'string' ? root.status.trim().toUpperCase() : undefined
  if (status === 'ERROR' || status === 'FAILED' || root.is_error === true) {
    const errText =
      (typeof root.error === 'string' ? root.error : undefined) ??
      (typeof ubAsRecord(root.error)?.message === 'string' ? ubAsRecord(root.error).message : undefined) ??
      (typeof root.response === 'string' ? root.response : undefined) ??
      'agy usage reported an error'
    throw agyClassifyFailure(errText)
  }

  const command = ubAsRecord(root.command)
  const data = ubAsRecord(command?.data) ?? ubAsRecord(root.data) ?? root
  const groups = Array.isArray(data.groups) ? data.groups : []

  const windowsMap = new Map()
  for (const rawGroup of groups) {
    const group = ubAsRecord(rawGroup)
    if (group === undefined) continue
    const groupName = typeof group.name === 'string' ? group.name : undefined
    const buckets = Array.isArray(group.buckets) ? group.buckets : []

    for (const rawBucket of buckets) {
      const bucket = ubAsRecord(rawBucket)
      if (bucket === undefined) continue
      const remaining = toFiniteNumber(bucket.remaining_fraction ?? bucket.remainingFraction)
      if (remaining === undefined) continue
      const span = agyInferWindowSpan(bucket.window, bucket.id, bucket.name)
      if (span === undefined) continue
      const prefix = agyInferGroupPrefix(groupName, typeof bucket.id === 'string' ? bucket.id : undefined)
      const id = prefix === '' ? span : prefix + '-' + span
      if (windowsMap.has(id)) continue
      const clampedRemaining = Math.min(1, Math.max(0, remaining))
      const usedPercent = clampPercent((1 - clampedRemaining) * 100)
      const parsedReset = normalizeResetAt(bucket.reset_time ?? bucket.resetTime)
      const resetsAt = parsedReset !== undefined && parsedReset > 0 ? parsedReset : undefined
      windowsMap.set(id, resetsAt === undefined ? { id, usedPercent } : { id, usedPercent, resetsAt })
    }
  }

  const balances = []
  const credits = ubAsRecord(data.credits)
  const creditBalance = toFiniteNumber(credits?.balance ?? credits?.remaining)
  if (creditBalance !== undefined && creditBalance > 0) {
    const unit = typeof credits?.currency === 'string' && credits.currency.trim() !== '' ? credits.currency.trim().toUpperCase() : 'USD'
    balances.push({ amount: creditBalance, currency: unit, label: 'AI Credits' })
  }

  const windows = [...windowsMap.values()].sort((a, b) => (AGY_WINDOW_RANK[a.id] ?? 99) - (AGY_WINDOW_RANK[b.id] ?? 99))
  if (windows.length === 0 && balances.length === 0) {
    throw new SourceError('parse', 'agy usage output contains no usable quota windows')
  }
  return { balances, windows }
}

function agyParseJsonStdout(stdout) {
  const trimmed = String(stdout || '').trim()
  if (trimmed === '') throw new SourceError('parse', 'agy usage returned empty stdout')
  try {
    return JSON.parse(trimmed)
  } catch {
    const lines = trimmed.split(/\r?\n/).map((l) => l.trim()).filter((l) => l.startsWith('{'))
    for (let i = lines.length - 1; i >= 0; i -= 1) {
      try { return JSON.parse(lines[i]) } catch {}
    }
    throw new SourceError('parse', 'agy usage output is not valid JSON')
  }
}

export async function readAntigravityUsage(options = {}) {
  const executable = resolveAgyExecutable(options)
  if (executable === undefined) {
    throw new SourceError('config', 'agy CLI not found; install Antigravity CLI or configure agy path')
  }

  const exec = options.exec ?? agyDefaultExec
  const env = buildAgyEnv(options.env ?? process.env)
  const timeoutMs = options.timeoutMs ?? AGY_DEFAULT_TIMEOUT_MS

  const runOnce = async (args) => {
    try {
      return await exec(executable, args, { env, timeoutMs, ...(options.signal === undefined ? {} : { signal: options.signal }) })
    } catch (error) {
      if (error && error.code === 'ENOENT') throw new SourceError('config', 'agy CLI executable not found')
      throw new SourceError('network', error instanceof Error ? error.message : String(error))
    }
  }

  let result = await runOnce(['usage', '--json'])
  if (result.aborted === true) throw new SourceError('network', 'agy usage request aborted')
  if (result.timedOut === true) throw new SourceError('network', 'agy usage timed out')

  if (
    result.code !== 0 &&
    /unknown (?:command|subcommand|flag)|unrecognized|usage of agy/i.test((result.stderr || '') + '\n' + (result.stdout || ''))
  ) {
    result = await runOnce(['-p', '/usage', '--output-format', 'json'])
    if (result.aborted === true) throw new SourceError('network', 'agy usage request aborted')
    if (result.timedOut === true) throw new SourceError('network', 'agy usage timed out')
  }

  if (result.code !== 0) {
    const trimmedStdout = String(result.stdout || '').trim()
    if (trimmedStdout.startsWith('{')) {
      try {
        return parseAntigravityUsage(JSON.parse(trimmedStdout))
      } catch (error) {
        if (error instanceof SourceError) throw error
      }
    }
    throw agyClassifyFailure(result.stderr || result.stdout, result.code)
  }

  return parseAntigravityUsage(agyParseJsonStdout(result.stdout))
}

export const sourceAntigravity = {
  id: 'antigravity',
  displayName: 'Antigravity',
  modes: ['account'],
  requiresApiKey: false,
  credentialRefs: () => [],
  defaultBaseUrl: () => AGY_DEFAULT_BASE_URL,
  request() {
    throw new SourceError('config', 'Antigravity quota queries run through the official local agy CLI')
  },
  parse(payload) {
    return parseAntigravityUsage(payload)
  },
}
