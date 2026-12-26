// Minimal bridge over DSH's official ctx.modelDirectories.directoryFor(sessionId)
// plus per-model reasoning-effort LRU memory.
import { MODEL_EFFORT_MAP_KEY } from './prefs.js'
import { esIsAutoLevel, esModelKey } from './effort-engine.js'

export const MODEL_DIR_MAX_MEMORY_ENTRIES = 64

export const MODEL_DIR_EMPTY_SNAPSHOT = Object.freeze({
  current: null,
  retainedEffort: undefined,
  routable: null,
  groups: Object.freeze([]),
  failures: Object.freeze([]),
  status: 'idle',
  pending: null,
  error: null,
})

export function findCatalogModel(state, providerId, modelId) {
  const cur = state && state.current
  const p = providerId !== undefined ? providerId : (cur && cur.provider)
  const m = modelId !== undefined ? modelId : (cur && cur.model)
  if (typeof p !== 'string' || typeof m !== 'string') return null
  const groups = state && Array.isArray(state.groups) ? state.groups : []
  for (const group of groups) {
    if (!group || group.id !== p || !Array.isArray(group.models)) continue
    for (const model of group.models) {
      if (model && model.id === m) return { group, model }
    }
  }
  return null
}

export function resolveEffectiveEffortId(state) {
  const cur = state && state.current
  if (cur && typeof cur.reasoningEffort === 'string' && cur.reasoningEffort.length > 0) {
    return cur.reasoningEffort
  }
  const hit = findCatalogModel(state)
  const def = hit && hit.model && hit.model.reasoning && hit.model.reasoning.defaultEffort
  return typeof def === 'string' && def.length > 0 ? def : undefined
}

export function sameModelSelection(snap, target) {
  if (!target || !snap || !snap.current) return false
  const cur = snap.current
  const curEff = resolveEffectiveEffortId(snap)
  return (
    cur.provider === target.provider &&
    cur.model === target.model &&
    (curEff === target.reasoningEffort ||
      (target.reasoningEffort !== undefined && esIsAutoLevel(curEff) && esIsAutoLevel(target.reasoningEffort)))
  )
}

export function formatModelSelectError(error, lang = 'zh') {
  const isEn = typeof lang === 'string' && /^en(?:\b|-|_)/i.test(lang.trim())
  const code = error && typeof error === 'object' ? error.code : ''
  const msg = error && typeof error === 'object' ? (error.message || '') : String(error || '')
  if (code === 'session/writer-held') {
    return isEn
      ? 'This session is held by another DSH window. Close the other window and retry.'
      : '当前会话正被其他运行中的 DSH 占用，请退出后重试。'
  }
  if (code && msg) return code + ': ' + msg
  if (msg) return msg
  return isEn ? 'Failed to switch model or effort.' : '切换模型或思考强度失败。'
}

export function createPerModelEffortMemory(prefStore, maxEntries = MODEL_DIR_MAX_MEMORY_ENTRIES) {
  const map = new Map()
  if (prefStore && typeof prefStore.readJson === 'function') {
    const raw = prefStore.readJson(MODEL_EFFORT_MAP_KEY)
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
      for (const [k, v] of Object.entries(raw)) {
        if (typeof k === 'string' && typeof v === 'string') map.set(k, v)
      }
    }
  }

  function persist() {
    if (!prefStore || typeof prefStore.writeJson !== 'function') return
    const obj = {}
    for (const [k, v] of map) obj[k] = v
    prefStore.writeJson(MODEL_EFFORT_MAP_KEY, obj)
  }

  return {
    get(key) {
      return map.get(key)
    },
    set(providerId, modelId, effortValue) {
      if (typeof providerId !== 'string' || typeof modelId !== 'string') return
      const key = esModelKey(providerId, modelId)
      const val = effortValue === undefined || effortValue === null ? '' : String(effortValue)
      if (map.has(key)) map.delete(key)
      map.set(key, val)
      while (map.size > maxEntries) {
        const oldest = map.keys().next().value
        if (oldest === undefined) break
        map.delete(oldest)
      }
      persist()
    },
    has(providerId, modelId) {
      return map.has(esModelKey(providerId, modelId))
    },
    size() {
      return map.size
    },
    clear() {
      map.clear()
      persist()
    },
  }
}

export function resolveModelDirectory(ctx, sessionId) {
  if (!ctx || !sessionId) return null
  let resolver = null
  try {
    resolver = typeof ctx.get === 'function' ? ctx.get('modelDirectories') : ctx.modelDirectories
  } catch (error) {
    resolver = null
  }
  if (!resolver || typeof resolver.directoryFor !== 'function') return null
  try {
    const dir = resolver.directoryFor(sessionId)
    return dir && dir.store && typeof dir.store.getSnapshot === 'function' ? dir : null
  } catch (error) {
    return null
  }
}
