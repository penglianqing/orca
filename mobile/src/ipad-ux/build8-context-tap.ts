import { chatPaneKey, chatPaneKeySessionId } from '#shared/agent-session/view/chat-pane-address'

/**
 * Pure, read-only protocol extractors for Build 8 WebShell compat:
 * - Bot folderWorkspaceId -> chatSessionId mapping from `bots.list`
 * - Live session context usage & compacting state from `nativeChat` / `agentSession` frames
 * - Route href rewriting for Bot main row -> Home Chat
 */

export type TappedContextUsage = {
  readonly usedTokens: number | null
  readonly windowTokens: number | null
  readonly percentage: number
}

export type TappedSessionModel = {
  readonly modelLabel: string
  readonly effortLabel: string | null
  readonly displayLabel: string
  readonly canSwitch: boolean
}

export type TappedSessionTab = {
  readonly id: string
  readonly worktreeId: string
  readonly type?: string
  readonly sessionId?: string
  readonly isActive?: boolean
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null
}

function asNonEmptyString(value: unknown): string | null {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : null
}

function asFiniteNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

/**
 * Extract read-only `folderWorkspaceId -> chatSessionId` mapping from a `bots.list` result.
 * Skips Bot Groups and bots without an assigned Home Chat session ID.
 */
export function extractBotHomeChatMap(result: unknown): Record<string, string> {
  const root = asRecord(result)
  const bots = Array.isArray(root?.bots) ? root.bots : Array.isArray(result) ? result : []
  const map: Record<string, string> = {}
  for (const raw of bots) {
    const bot = asRecord(raw)
    if (!bot) {
      continue
    }
    const chatSessionId = asNonEmptyString(bot.chatSessionId)
    if (!chatSessionId) {
      continue
    }
    const candidates = [
      asNonEmptyString(bot.folderWorkspaceId),
      asNonEmptyString(bot.workspaceId),
      asNonEmptyString(bot.homeWorktreeId)
    ]
    for (const worktreeId of candidates) {
      if (worktreeId) {
        map[worktreeId] = chatSessionId
        if (!worktreeId.startsWith('folder:')) {
          map[`folder:${worktreeId}`] = chatSessionId
        }
      }
    }
  }
  return map
}

function sumEstimateTokens(usageRec: Record<string, unknown> | null): number | null {
  if (!usageRec) {
    return null
  }
  const fields = ['inputTokens', 'cacheReadTokens', 'cacheCreationTokens', 'outputTokens'] as const
  let sum = 0
  let any = false
  for (const field of fields) {
    const val = asFiniteNumber(usageRec[field])
    if (val !== null) {
      sum += val
      any = true
    }
  }
  if (any) {
    return sum
  }
  return asFiniteNumber(usageRec.totalTokens) ?? asFiniteNumber(usageRec.usedTokens)
}

function parseContextUsageObject(raw: unknown): TappedContextUsage | null {
  const usage = asRecord(raw)
  if (!usage) {
    return null
  }
  // Unwrap `agentSession.options` `{ current: AgentSessionContextUsage, contextFloor?: ... }`
  const inner = asRecord(usage.current) ?? usage
  // 1. Structured Orca AgentSessionContextUsage `{ used: { kind: ... }, window?: { tokens } }`
  const used = asRecord(inner.used)
  const windowObj = asRecord(inner.window)
  if (used) {
    const kind = asNonEmptyString(used.kind)
    if (kind === 'report') {
      const pct = asFiniteNumber(used.percentage)
      if (pct !== null) {
        return {
          usedTokens: asFiniteNumber(used.usedTokens),
          windowTokens: asFiniteNumber(used.windowTokens) ?? asFiniteNumber(windowObj?.tokens),
          percentage: pct
        }
      }
    }
    if (kind === 'percentage') {
      const pct = asFiniteNumber(used.percentage)
      if (pct !== null) {
        return { usedTokens: null, windowTokens: null, percentage: pct }
      }
    }
    if (kind === 'estimate') {
      const windowTokens = asFiniteNumber(windowObj?.tokens)
      const usedTokens = sumEstimateTokens(asRecord(used.usage))
      if (usedTokens !== null && windowTokens !== null && windowTokens > 0) {
        return {
          usedTokens,
          windowTokens,
          percentage: Math.round((usedTokens / windowTokens) * 100)
        }
      }
    }
  }
  // 2. Legacy / flat `{ percentage, usedTokens?, windowTokens? }`
  const percentage = asFiniteNumber(inner.percentage)
  if (percentage !== null) {
    return {
      usedTokens: asFiniteNumber(inner.usedTokens),
      windowTokens: asFiniteNumber(inner.windowTokens),
      percentage
    }
  }
  return null
}

/**
 * Extract normalized context usage (`usedTokens`, `windowTokens`, `percentage`) from a
 * `agentSession.options`, `agentSession.history`, `nativeChat.readSession`, or live subscription frame.
 */
export function extractContextUsageFromPayload(payload: unknown): TappedContextUsage | null {
  const rec = asRecord(payload)
  if (!rec) {
    return null
  }
  const directCandidates = [
    rec.contextUsage,
    asRecord(rec.page)?.contextUsage,
    asRecord(rec.session)?.contextUsage,
    asRecord(rec.latestTurn)?.contextUsage,
    asRecord(rec.result)?.contextUsage
  ]
  for (const candidate of directCandidates) {
    const parsed = parseContextUsageObject(candidate)
    if (parsed) {
      return parsed
    }
  }
  // Scan latest turn inside items array (`agentSession.history` / `nativeChat.readSession` / `batch`).
  const batch = asRecord(rec.batch) ?? asRecord(rec.page) ?? rec
  const items = Array.isArray(batch?.items) ? batch.items : null
  if (items) {
    for (let i = items.length - 1; i >= 0; i -= 1) {
      const item = asRecord(items[i])
      const body = asRecord(item?.body) ?? item
      const parsed = parseContextUsageObject(body?.contextUsage)
      if (parsed) {
        return parsed
      }
    }
  }
  return null
}

/**
 * Detect whether a `nativeChat` / `agentSession` payload indicates active compaction.
 * Returns `true` when compacting, `false` when settled/cleared, or `null` if unspecified.
 */
export function extractCompactingStateFromPayload(payload: unknown): boolean | null {
  const rec = asRecord(payload)
  if (!rec) {
    return null
  }
  if (typeof rec.compacting === 'boolean') {
    return rec.compacting
  }
  const activity =
    asNonEmptyString(rec.activity) ?? asNonEmptyString(asRecord(rec.status)?.activity)
  if (activity === 'Compacting the conversation') {
    return true
  }
  if (rec.type === 'compaction' || asRecord(rec.notice)?.kind === 'compaction') {
    return false
  }
  return null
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

function stripProviderPrefix(label: string): string {
  const parts = label.split(' · ')
  return parts.length > 1 ? parts[parts.length - 1]?.trim() || label.trim() : label.trim()
}

function formatEffortDisplay(
  effortId: string | null,
  modelRecord: Record<string, unknown> | null
): string | null {
  if (!effortId) {
    return null
  }
  const efforts = Array.isArray(modelRecord?.efforts) ? modelRecord.efforts : []
  for (const raw of efforts) {
    if (typeof raw === 'string' && raw.toLowerCase() === effortId.toLowerCase()) {
      return EFFORT_DISPLAY_LABELS[effortId.toLowerCase()] ?? raw
    }
    const rec = asRecord(raw)
    const val = asNonEmptyString(rec?.value) ?? asNonEmptyString(rec?.id)
    if (val && val.toLowerCase() === effortId.toLowerCase()) {
      return asNonEmptyString(rec?.label) ?? EFFORT_DISPLAY_LABELS[effortId.toLowerCase()] ?? val
    }
  }
  return EFFORT_DISPLAY_LABELS[effortId.toLowerCase()] ?? null
}

/**
 * Extract human-readable current model (+ optional effort) from an `agentSession.options` reply.
 * Strictly resolves against the human-readable `models[].label` catalog so raw internal model IDs
 * are never surfaced directly.
 */
export function extractSessionModelFromPayload(payload: unknown): TappedSessionModel | null {
  const rec = asRecord(payload)
  if (!rec) {
    return null
  }
  const root = asRecord(rec.result) ?? rec
  const current = asRecord(root.current)
  const models = Array.isArray(root.models) ? root.models : []
  if (!current || models.length === 0) {
    return null
  }
  const activeId =
    asNonEmptyString(current.answeringModel) ??
    asNonEmptyString(current.fallbackModel) ??
    asNonEmptyString(current.model)
  if (!activeId) {
    return null
  }
  let matchedModel: Record<string, unknown> | null = null
  for (const raw of models) {
    const entry = asRecord(raw)
    if (!entry) {
      continue
    }
    const id = asNonEmptyString(entry.id) ?? asNonEmptyString(entry.value)
    if (id === activeId) {
      matchedModel = entry
      break
    }
  }
  const rawLabel = asNonEmptyString(matchedModel?.label)
  if (!rawLabel) {
    return null
  }
  const modelLabel = stripProviderPrefix(rawLabel)
  const rawEffort =
    asNonEmptyString(current.reportedEffort) ??
    asNonEmptyString(current.effort) ??
    (current.ultracode === true ? 'ultracode' : null)
  const effortLabel = formatEffortDisplay(rawEffort, matchedModel)
  const alreadyIncludesEffort =
    effortLabel !== null &&
    (modelLabel.toLowerCase().includes(`(${effortLabel.toLowerCase()})`) ||
      modelLabel.toLowerCase().endsWith(` ${effortLabel.toLowerCase()}`))
  const displayLabel =
    effortLabel && !alreadyIncludesEffort ? `${modelLabel} (${effortLabel})` : modelLabel
  return {
    modelLabel,
    effortLabel: alreadyIncludesEffort ? null : effortLabel,
    displayLabel,
    canSwitch: models.length > 1
  }
}

/** Extract whether `compact` is in `conversationCommands` from session options replies. */
export function extractCompactSupportFromPayload(payload: unknown): boolean | null {
  const rec = asRecord(payload)
  if (!rec) {
    return null
  }
  const commands = Array.isArray(rec.conversationCommands)
    ? rec.conversationCommands
    : Array.isArray(asRecord(rec.result)?.conversationCommands)
      ? (asRecord(rec.result)?.conversationCommands as unknown[])
      : null
  if (!commands) {
    return null
  }
  return commands.includes('compact')
}

/** Extract session tabs list from a `session.tabs.list` RPC response for keyboard tab cycling. */
export function extractSessionTabsFromList(
  worktreeId: string,
  result: unknown
): readonly TappedSessionTab[] {
  const rec = asRecord(result)
  const rawTabs = Array.isArray(rec?.tabs) ? rec.tabs : Array.isArray(result) ? result : []
  const tabs: TappedSessionTab[] = []
  for (const item of rawTabs) {
    const tab = asRecord(item)
    const id = asNonEmptyString(tab?.id)
    if (!id) {
      continue
    }
    tabs.push({
      id,
      worktreeId,
      type: asNonEmptyString(tab?.type) ?? undefined,
      sessionId: asNonEmptyString(tab?.sessionId) ?? undefined,
      isActive: tab?.isActive === true
    })
  }
  return tabs
}

/** Extract agent session ID from either `structured-agent-session-<id>:<leaf>` or `agent-session:<id>`. */
export function extractAgentSessionIdFromPaneKey(
  paneKey: string | null | undefined
): string | null {
  if (!paneKey) {
    return null
  }
  const canonical = chatPaneKeySessionId(paneKey)
  if (canonical) {
    return canonical
  }
  if (paneKey.startsWith('agent-session:')) {
    const id = paneKey.slice('agent-session:'.length).trim()
    return id.length > 0 ? id : null
  }
  return null
}

/** Extract worktreeId from `/h/<hostId>/session/<worktreeId>` pathname or query param. */
export function extractWorktreeIdFromPathname(pathname: string | null | undefined): string | null {
  if (!pathname) {
    return null
  }
  const cleanPath = pathname.split('?')[0] ?? pathname
  const match = /\/session\/([^/?#]+)/.exec(cleanPath)
  if (!match?.[1]) {
    return null
  }
  try {
    return decodeURIComponent(match[1])
  } catch {
    return match[1]
  }
}

/**
 * Rewrite a `/session?...` or `/h/<hostId>/session/<worktreeId>?...` route href so clicking a
 * Bot main row opens its Home Chat (`chatPaneKey(chatSessionId)`) instead of a side-chat preview pane.
 * Leaves non-bot workspaces, child chat rows, and missing chatSessionIds untouched.
 */
export function rewriteBotMainRowRouteHref(
  href: string,
  botHomeChats: Readonly<Record<string, string>>,
  lastClickWasMainRow: boolean
): string {
  if (!lastClickWasMainRow || !href.includes('/session')) {
    return href
  }
  const qIndex = href.indexOf('?')
  const base = qIndex === -1 ? href : href.slice(0, qIndex)
  const params = new URLSearchParams(qIndex === -1 ? '' : href.slice(qIndex + 1))
  const worktreeId = params.get('worktreeId') ?? extractWorktreeIdFromPathname(base)
  if (!worktreeId) {
    return href
  }
  const homeChatSessionId = botHomeChats[worktreeId]
  if (!homeChatSessionId) {
    return href
  }
  const homePaneKey = chatPaneKey(homeChatSessionId)
  if (params.get('paneKey') === homePaneKey) {
    return href
  }
  params.set('paneKey', homePaneKey)
  return `${base}?${params.toString()}`
}

/** Parse worktreeId and agent sessionId from a `/session?...` or `/h/<hostId>/session/<worktreeId>` href. */
export function parseSessionHref(href: string): {
  worktreeId: string | null
  paneKey: string | null
  agentSessionId: string | null
} {
  const qIndex = href.indexOf('?')
  const base = qIndex === -1 ? href : href.slice(0, qIndex)
  const params = new URLSearchParams(qIndex === -1 ? '' : href.slice(qIndex + 1))
  const worktreeId = params.get('worktreeId') ?? extractWorktreeIdFromPathname(base)
  const paneKey = params.get('paneKey')
  const agentSessionId = extractAgentSessionIdFromPaneKey(paneKey)
  return { worktreeId, paneKey, agentSessionId }
}
