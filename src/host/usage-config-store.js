// Atomic JSON configuration store under `$DSH_HOME/state/illuminating-skin/usage-config.json`.
// Zero schema-library coupling; malformed or missing files degrade cleanly to defaults.
import { randomBytes } from 'node:crypto'
import { mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { USAGE_DEFAULT_CONFIG, ubAsRecord, ubNormalizeUsageConfig } from '../shared/usage-core.js'

export function defaultUsageConfigPath(env = process.env, home = homedir()) {
  const dshHome = typeof env?.DSH_HOME === 'string' && env.DSH_HOME.trim() !== '' ? env.DSH_HOME.trim() : join(home, '.dsh')
  return join(dshHome, 'state', 'illuminating-skin', 'usage-config.json')
}

export function readUsageConfigFile(filePath) {
  try {
    const raw = readFileSync(filePath, 'utf8')
    return ubNormalizeUsageConfig(JSON.parse(raw))
  } catch {
    return ubNormalizeUsageConfig(USAGE_DEFAULT_CONFIG)
  }
}

export function writeUsageConfigFile(filePath, rawConfig) {
  const normalized = ubNormalizeUsageConfig(rawConfig)
  const dir = dirname(filePath)
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  const tmpPath = filePath + '.' + process.pid + '.' + randomBytes(4).toString('hex') + '.tmp'
  const payload = JSON.stringify(normalized, null, 2) + '\n'
  try {
    writeFileSync(tmpPath, payload, { encoding: 'utf8', mode: 0o600 })
    try {
      renameSync(tmpPath, filePath)
    } catch (error) {
      // On Windows, replacing an existing file can briefly throw EPERM/EACCES if scanned;
      // fall back to direct atomic overwrite and remove tmp.
      writeFileSync(filePath, payload, { encoding: 'utf8', mode: 0o600 })
      try { unlinkSync(tmpPath) } catch {}
    }
  } catch (error) {
    try { unlinkSync(tmpPath) } catch {}
    throw error
  }
  return normalized
}

function ucfgMergeSection(baseObj, patchObj) {
  const out = { ...(baseObj || {}) }
  for (const [key, val] of Object.entries(patchObj)) {
    if (val === null || val === undefined || val === '') {
      delete out[key]
    } else if (ubAsRecord(val) !== undefined) {
      const merged = ucfgMergeSection(ubAsRecord(out[key]), val)
      if (Object.keys(merged).length === 0) delete out[key]
      else out[key] = merged
    } else {
      out[key] = val
    }
  }
  return out
}

export function patchUsageConfig(current, patch) {
  const cur = ubNormalizeUsageConfig(current)
  const p = ubAsRecord(patch)
  if (p === undefined) return cur
  const next = {
    enabled: typeof p.enabled === 'boolean' ? p.enabled : cur.enabled,
    providers: p.providers === null
      ? {}
      : (ubAsRecord(p.providers) !== undefined ? ucfgMergeSection(cur.providers, p.providers) : cur.providers),
    sources: p.sources === null
      ? {}
      : (ubAsRecord(p.sources) !== undefined ? ucfgMergeSection(cur.sources, p.sources) : cur.sources),
    refresh: ubAsRecord(p.refresh) !== undefined ? { ...cur.refresh, ...p.refresh } : cur.refresh,
    display: ubAsRecord(p.display) !== undefined ? { ...cur.display, ...p.display } : cur.display,
  }
  return ubNormalizeUsageConfig(next)
}
