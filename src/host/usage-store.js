// Host-side usage snapshot store & refresh scheduler.
// Handles min-interval throttling, in-flight deduplication, generation-based
// invalidation on target/credential changes, stale-on-failure preservation,
// secret redaction, and true zero-overhead pause when disabled or manual-only.
import { createHash } from 'node:crypto'
import { SourceError } from './usage-sources.js'

const USTORE_MAX_GENERATION_RETRIES = 2

function ustoreToSnapshotError(error, secret) {
  const kind = error instanceof SourceError ? error.kind : 'unknown'
  if (!(error instanceof Error)) return { kind }
  let message = error.message
  if (secret !== undefined && secret !== '') {
    message = message.replaceAll(secret, '[redacted]')
    const encoded = encodeURIComponent(secret)
    if (encoded !== secret && encoded !== '') message = message.replaceAll(encoded, '[redacted]')
  }
  return message === '' ? { kind } : { kind, detail: message }
}

function ustoreModeFromKey(key) {
  const part = String(key || '').split(':')[1]
  if (part === 'account' || part === 'coding-plan' || part === 'oauth') return part
  return 'api'
}

function ustoreTargetSignature(target) {
  return JSON.stringify(target === undefined ? null : [
    target.key,
    target.sourceId,
    target.provider,
    target.mode,
    target.baseUrl,
    target.baseUrlPinned === true,
    target.apiKeyRef,
    target.ccswitchProviderId,
    target.preferredRefs,
  ])
}

export class UsageStateStore {
  constructor(deps) {
    this.deps = deps
    this.readings = new Map()
    this.succeededAt = new Map()
    this.identities = new Map()
    this.generations = new Map()
    this.targetSignatures = new Map()
    this.inflight = new Map()
    this.requests = new Map()
    this.owner = new AbortController()
    this.turnEndCancel = undefined
    this.idleCancel = undefined
    this.idleIntervalMs = undefined
    this.stopped = false
  }

  isEnabled() {
    return this.deps.isEnabled ? this.deps.isEnabled() !== false : true
  }

  clear(key) {
    this.invalidate(key)
  }

  invalidate(key) {
    this.generations.set(key, (this.generations.get(key) ?? 0) + 1)
    this.requests.get(key)?.abort()
    this.requests.delete(key)
    this.identities.delete(key)
    this.readings.delete(key)
    this.succeededAt.delete(key)
    this.inflight.delete(key)
  }

  invalidateAll() {
    for (const key of new Set([...this.targetSignatures.keys(), ...this.readings.keys(), ...this.requests.keys()])) {
      this.invalidate(key)
    }
    this.targetSignatures.clear()
  }

  currentTargets() {
    const targets = this.deps.targets().map((t) => ({ ...t }))
    const active = new Set(targets.map((t) => t.key))
    for (const key of [...this.targetSignatures.keys()]) {
      if (active.has(key)) continue
      this.invalidate(key)
      this.targetSignatures.delete(key)
    }
    for (const target of targets) {
      const signature = ustoreTargetSignature(target)
      const previous = this.targetSignatures.get(target.key)
      if (previous !== undefined && previous !== signature) this.invalidate(target.key)
      this.targetSignatures.set(target.key, signature)
    }
    return targets
  }

  snapshots() {
    if (this.stopped || !this.isEnabled()) return {}
    this.currentTargets()
    const result = {}
    for (const [key, snapshot] of this.readings) result[key] = snapshot
    return result
  }

  snapshot(key) {
    if (this.stopped || !this.isEnabled()) return undefined
    this.currentTargets()
    return this.readings.get(key)
  }

  async refreshAll() {
    if (this.stopped || !this.isEnabled()) return
    await Promise.all(this.deps.targets().map((target) => this.refresh(target.key)))
  }

  async refresh(key, options = {}, retryDepth = 0) {
    if (this.stopped || !this.isEnabled()) return this.stoppedSnapshot(key)
    const signal = this.owner.signal
    const target = this.currentTargets().find((c) => c.key === key)
    if (target === undefined) {
      return {
        sourceId: String(key).split(':')[0] ?? '',
        mode: ustoreModeFromKey(key),
        balances: [],
        windows: [],
        fetchedAt: this.deps.clock.now(),
        error: { kind: 'config', detail: 'unknown target ' + key },
      }
    }

    const signature = ustoreTargetSignature(target)
    const generationAtLookup = this.generations.get(key) ?? 0
    const source = this.deps.findSource(target.sourceId)
    if (source === undefined) {
      return this.fail(target, { kind: 'config', detail: 'unknown source ' + target.sourceId }, this.readings.get(key))
    }

    let credential
    try {
      credential = await this.deps.credentials.resolve(target)
    } catch (error) {
      if (signal.aborted || !this.isEnabled()) return this.stoppedSnapshot(key)
      const current = this.currentTargets().find((c) => c.key === key)
      if (
        retryDepth < USTORE_MAX_GENERATION_RETRIES &&
        (signature !== ustoreTargetSignature(current) || (this.generations.get(key) ?? 0) !== generationAtLookup)
      ) {
        return this.refresh(key, options, retryDepth + 1)
      }
      return this.fail(target, ustoreToSnapshotError(error), this.readings.get(key))
    }

    if (signal.aborted || !this.isEnabled()) return this.stoppedSnapshot(key)
    const current = this.currentTargets().find((c) => c.key === key)
    if (signature !== ustoreTargetSignature(current)) {
      if (retryDepth < USTORE_MAX_GENERATION_RETRIES) return this.refresh(key, options, retryDepth + 1)
      return this.fail(target, { kind: 'unknown', detail: 'target changed repeatedly during refresh' }, this.readings.get(key))
    }

    const identity = createHash('sha256').update(JSON.stringify([
      target.sourceId,
      target.mode,
      credential?.baseUrl ?? target.baseUrl ?? source.defaultBaseUrl(target.mode),
      credential?.baseUrlPinned === true || target.baseUrlPinned === true,
      credential?.ref ?? target.apiKeyRef,
      credential?.apiKey,
      credential?.identity,
    ])).digest('hex')

    if ((this.generations.get(key) ?? 0) !== generationAtLookup && this.identities.get(key) !== identity) {
      if (retryDepth < USTORE_MAX_GENERATION_RETRIES) return this.refresh(key, options, retryDepth + 1)
      return this.fail(target, { kind: 'unknown', detail: 'credential identity changed repeatedly during refresh' }, this.readings.get(key))
    }
    if (this.identities.get(key) !== identity) {
      this.invalidate(key)
      this.identities.set(key, identity)
    }
    if (credential === undefined) {
      return this.fail(
        target,
        { kind: 'config', detail: target.mode === 'account' ? 'Sign in through Harness account settings' : 'no credential configured' },
        this.readings.get(key),
      )
    }

    const cached = this.readings.get(key)
    const lastSuccess = this.succeededAt.get(key)
    const policy = this.deps.policy()
    const minIntervalMs = policy.intervalMinutes > 0
      ? Math.min(policy.minIntervalSeconds * 1000, Math.max(15000, policy.intervalMinutes * 60000 - 15000))
      : policy.minIntervalSeconds * 1000
    if (
      options.force !== true &&
      cached !== undefined &&
      (options.onlyIfMissing === true || (
        cached.error === undefined &&
        lastSuccess !== undefined &&
        this.deps.clock.now() - lastSuccess < minIntervalMs
      ))
    ) {
      return cached
    }

    const running = this.inflight.get(key)
    if (running !== undefined) return running

    const generation = this.generations.get(key) ?? 0
    const request = new AbortController()
    this.requests.set(key, request)
    const promise = this.run(target, credential, source, generation, request.signal, signal, options, retryDepth).finally(() => {
      if (this.inflight.get(key) === promise) this.inflight.delete(key)
      if (this.requests.get(key) === request) this.requests.delete(key)
    })
    this.inflight.set(key, promise)
    return promise
  }

  async run(target, credential, source, generation, signal, lifetimeSignal, options, retryDepth) {
    const previous = this.readings.get(target.key)
    try {
      const reading = await this.deps.read(target, credential, source, signal)
      if (lifetimeSignal.aborted || !this.isEnabled()) return this.stoppedSnapshot(target.key)
      this.currentTargets()
      if (this.generations.get(target.key) !== generation) {
        if (retryDepth < USTORE_MAX_GENERATION_RETRIES) return this.refresh(target.key, options, retryDepth + 1)
        return this.fail(target, { kind: 'unknown', detail: 'reading invalidated repeatedly during refresh' }, previous)
      }
      const fetchedAt = this.deps.clock.now()
      const snapshot = {
        sourceId: target.sourceId,
        mode: target.mode,
        balances: reading.balances,
        windows: reading.windows,
        ...(reading.note === undefined ? {} : { note: reading.note }),
        ...(reading.accountLabel === undefined ? {} : { accountLabel: reading.accountLabel }),
        fetchedAt,
      }
      this.readings.set(target.key, snapshot)
      this.succeededAt.set(target.key, fetchedAt)
      return snapshot
    } catch (error) {
      if (lifetimeSignal.aborted || !this.isEnabled()) return this.stoppedSnapshot(target.key)
      this.currentTargets()
      if (this.generations.get(target.key) !== generation && retryDepth < USTORE_MAX_GENERATION_RETRIES) {
        return this.refresh(target.key, options, retryDepth + 1)
      }
      return this.fail(target, ustoreToSnapshotError(error, credential.apiKey), previous)
    }
  }

  stoppedSnapshot(key) {
    return {
      sourceId: String(key).split(':')[0] ?? '',
      mode: ustoreModeFromKey(key),
      balances: [],
      windows: [],
      fetchedAt: this.deps.clock.now(),
      error: { kind: 'config', detail: 'refresh stopped' },
    }
  }

  fail(target, error, previous) {
    const snapshot = previous === undefined
      ? {
          sourceId: target.sourceId,
          mode: target.mode,
          balances: [],
          windows: [],
          fetchedAt: this.deps.clock.now(),
          error,
        }
      : { ...previous, stale: true, error }
    this.readings.set(target.key, snapshot)
    return snapshot
  }

  onTurnEnd() {
    if (this.stopped || !this.isEnabled()) return
    // intervalMinutes === 0 means manual-only: skip background turn-end refreshes too.
    if (this.deps.policy().intervalMinutes <= 0) return
    if (this.turnEndCancel !== undefined) return
    const cancel = this.deps.clock.after(this.deps.policy().turnEndDelayMs, () => {
      this.turnEndCancel = undefined
      void this.refreshAll()
    })
    this.turnEndCancel = cancel
  }

  stopTimers() {
    this.turnEndCancel?.()
    this.turnEndCancel = undefined
    this.idleCancel?.()
    this.idleCancel = undefined
    this.idleIntervalMs = undefined
  }

  reconfigure() {
    if (this.stopped) return
    if (!this.isEnabled()) {
      this.stopTimers()
      this.invalidateAll()
      return
    }
    this.currentTargets()
    const minutes = this.deps.policy().intervalMinutes
    if (minutes <= 0) {
      this.stopTimers()
      return
    }
    const nextMs = minutes * 60000
    if (this.idleCancel !== undefined && this.idleIntervalMs === nextMs) return
    this.idleCancel?.()
    this.idleCancel = undefined
    this.idleIntervalMs = nextMs
    this.idleCancel = this.deps.clock.every(nextMs, () => {
      void this.refreshAll()
    })
  }

  start() {
    this.stopped = false
    if (this.owner.signal.aborted) this.owner = new AbortController()
    this.reconfigure()
    return () => this.stop()
  }

  stop() {
    this.stopped = true
    this.owner.abort()
    this.invalidateAll()
    this.stopTimers()
  }
}
