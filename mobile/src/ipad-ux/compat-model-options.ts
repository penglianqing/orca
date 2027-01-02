import { requestStructuredAgentSessionMutation } from '../session/native-chat/agent-session/mobile-structured-agent-session-rpc'
import type { RpcClient } from '../transport/rpc/rpc-client-contract'

export type CompatEffortChoice = {
  readonly id: string
  readonly label: string
}

export type CompatModelChoice = {
  readonly id: string
  readonly label: string
  readonly efforts: readonly CompatEffortChoice[]
}

export type CompatSessionModelCatalog = {
  readonly agentLabel: string
  readonly currentModelId: string
  readonly currentEffortId: string
  readonly models: readonly CompatModelChoice[]
}

const AGENT_DISPLAY_NAMES: Record<string, string> = {
  antigravity: 'Antigravity',
  codex: 'Codex',
  claude: 'Claude',
  gemini: 'Gemini',
  cursor: 'Cursor',
  opencode: 'OpenCode',
  droid: 'Droid'
}

const EFFORT_DISPLAY_LABELS: Record<string, string> = {
  minimal: 'Minimal',
  low: 'Low',
  medium: 'Medium',
  high: 'High',
  xhigh: 'XHigh',
  max: 'Max',
  ultracode: 'Ultracode'
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null
}

function asNonEmptyString(value: unknown): string | null {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : null
}

function stripProviderPrefix(label: string): string {
  const parts = label.split(' · ')
  return parts.length > 1 ? parts[parts.length - 1]?.trim() || label.trim() : label.trim()
}

function parseEfforts(raw: unknown): readonly CompatEffortChoice[] {
  if (!Array.isArray(raw)) {
    return []
  }
  const out: CompatEffortChoice[] = []
  const seen = new Set<string>()
  for (const item of raw) {
    let id: string | null = null
    let label: string | null = null
    if (typeof item === 'string') {
      id = item.trim()
      label = EFFORT_DISPLAY_LABELS[id.toLowerCase()] ?? id
    } else {
      const rec = asRecord(item)
      id = asNonEmptyString(rec?.value) ?? asNonEmptyString(rec?.id)
      label =
        asNonEmptyString(rec?.label) ??
        (id ? (EFFORT_DISPLAY_LABELS[id.toLowerCase()] ?? id) : null)
    }
    if (!id || !label || seen.has(id)) {
      continue
    }
    seen.add(id)
    out.push({ id, label })
  }
  return out
}

/**
 * Extract the live model & effort catalog from an `agentSession.options` response so the
 * WebShell compat bridge can render a native-styled model/effort sheet with zero `<textarea>` focus.
 */
export function extractSessionModelCatalogFromPayload(
  payload: unknown
): CompatSessionModelCatalog | null {
  const rec = asRecord(payload)
  if (!rec) {
    return null
  }
  const root = asRecord(rec.result) ?? rec
  const rawModels = Array.isArray(root.models) ? root.models : []
  if (rawModels.length === 0) {
    return null
  }
  const current = asRecord(root.current)
  const currentModelId =
    asNonEmptyString(current?.model) ??
    asNonEmptyString(current?.answeringModel) ??
    asNonEmptyString(current?.fallbackModel) ??
    ''
  const currentEffortId =
    asNonEmptyString(current?.effort) ??
    asNonEmptyString(current?.reportedEffort) ??
    (current?.ultracode === true ? 'ultracode' : '')

  const models: CompatModelChoice[] = []
  const seen = new Set<string>()
  for (const item of rawModels) {
    const entry = asRecord(item)
    if (!entry) {
      continue
    }
    const id = asNonEmptyString(entry.id) ?? asNonEmptyString(entry.value)
    const rawLabel = asNonEmptyString(entry.label)
    if (!id || !rawLabel || seen.has(id)) {
      continue
    }
    if (entry.hidden === true && id !== currentModelId) {
      continue
    }
    seen.add(id)
    const efforts = parseEfforts(entry.chatEfforts ?? entry.efforts)
    models.push({
      id,
      label: stripProviderPrefix(rawLabel),
      efforts
    })
  }
  if (models.length === 0) {
    return null
  }

  const rawAgent = asNonEmptyString(root.agent)
  const agentLabel = rawAgent ? (AGENT_DISPLAY_NAMES[rawAgent.toLowerCase()] ?? rawAgent) : ''

  return {
    agentLabel,
    currentModelId: currentModelId || models[0]!.id,
    currentEffortId,
    models
  }
}

/** Extract the latest numeric runtime fence from `agentSession.history` / `subscribe` / `options`. */
export function extractRuntimeFenceFromPayload(payload: unknown): number | null {
  const rec = asRecord(payload)
  if (!rec) {
    return null
  }
  const root = asRecord(rec.result) ?? rec
  const candidates: unknown[] = [
    root.runtimeFence,
    root.fence,
    root.currentFence,
    asRecord(root.lease)?.runtimeFence,
    asRecord(asRecord(root.record)?.lease)?.runtimeFence,
    asRecord(root.session)?.runtimeFence,
    asRecord(asRecord(root.session)?.lease)?.runtimeFence,
    asRecord(root.status)?.runtimeFence,
    root.providerSwitchedAtFence
  ]
  for (const val of candidates) {
    if (typeof val === 'number' && Number.isSafeInteger(val) && val >= 0) {
      return val
    }
  }
  return null
}

/** Re-read `agentSession.options` for a session without focusing any editor. */
export function refreshCompatModelOptions(
  client: RpcClient | null,
  sessionId: string,
  onOptionsRefresh: (payload: unknown) => void
): void {
  if (!client || !sessionId) {
    return
  }
  void client
    .sendRequest('agentSession.options', { sessionId })
    .then((reply) => {
      if (reply.ok) {
        onOptionsRefresh(reply.result)
      }
    })
    .catch(() => undefined)
}

/**
 * Write a `model` or `effort` option via the host's canonical `agentSession.setOption` RPC,
 * then re-read `agentSession.options` so both the compat bar and stock UI stay in sync.
 */
export async function applyCompatSessionOption(args: {
  readonly client: RpcClient
  readonly sessionId: string
  readonly key: 'model' | 'effort'
  readonly value: string
  readonly cachedFence: number | null
  readonly onOptionsRefresh: (payload: unknown) => void
  readonly onFenceObserved: (fence: number) => void
}): Promise<boolean> {
  const { client, sessionId, key, value, onOptionsRefresh, onFenceObserved } = args
  let fence = args.cachedFence
  if (fence === null) {
    const hist = await client
      .sendRequest('agentSession.history', { sessionId, limit: 1 })
      .catch(() => null)
    if (hist?.ok) {
      const parsedFence = extractRuntimeFenceFromPayload(hist.result)
      if (parsedFence !== null) {
        fence = parsedFence
        onFenceObserved(parsedFence)
      }
    }
  }
  const result = await requestStructuredAgentSessionMutation({
    client,
    method: 'agentSession.setOption',
    fingerprintMethod: 'agentSession.setOption',
    sessionId,
    expectedRuntimeFence: fence,
    fields: { key, value }
  })
  const fresh = await client.sendRequest('agentSession.options', { sessionId }).catch(() => null)
  if (fresh?.ok) {
    onOptionsRefresh(fresh.result)
  }
  return result.status === 'accepted'
}
