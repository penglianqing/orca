import { botItemPaneKey } from '#shared/bots/chats/bot-notification-pane-keys'
import { isBotItemSnoozed } from '#shared/bots/items/bot-items'
import {
  LOCAL_EXECUTION_HOST_ID,
  type ExecutionHostId
} from '#shared/execution-host/execution-host'
import { folderWorkspaceKey } from '#shared/workspace/identity/workspace-scope'
import type { Translate } from '../i18n/mobile-i18n'
import { formatTimeAgo } from '../worktree/agent-lineage/agent-row-display'
import type { AgentDashboardCard } from './agent-dashboard-model'

export type DashboardBotMeta = Readonly<{
  id: string
  name: string
  folderWorkspaceId: string
  chatSessionId?: string | null
  executionHost?: ExecutionHostId | null
}>

export type DashboardBotNeedsYouItem = Readonly<{
  uid: string
  number?: number | null
  botId: string
  botName: string
  folderWorkspaceId: string
  title: string
  questionText?: string | null
  timeAt: number
  snoozedUntil?: number | null
  executionHost?: ExecutionHostId | null
}>

export type DashboardBotNeedsYouFallback = Readonly<{
  bot: DashboardBotMeta
  count: number
}>

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null
}

function asNonEmptyString(value: unknown): string | null {
  if (typeof value !== 'string') {
    return null
  }
  const trimmed = value.trim()
  return trimmed.length > 0 ? trimmed : null
}

export function asExecutionHostId(value: unknown): ExecutionHostId | null {
  const s = asNonEmptyString(value)
  if (!s) {
    return null
  }
  if (s === LOCAL_EXECUTION_HOST_ID || s.startsWith('ssh:') || s.startsWith('runtime:')) {
    return s as ExecutionHostId
  }
  return null
}

export function botScopedWorktreeId(folderWorkspaceId: string): string {
  return folderWorkspaceId.startsWith('folder:')
    ? folderWorkspaceId
    : folderWorkspaceKey(folderWorkspaceId)
}

/** Extract `folderWorkspaceId -> bot.name` (both raw & `folder:` keys) from a `bots.list` payload. */
export function extractBotNamesByWorktreeId(payload: unknown): Record<string, string> {
  const root = asRecord(payload)
  const nested = asRecord(root?.result) ?? root
  const rawBots = Array.isArray(nested?.bots) ? nested.bots : Array.isArray(payload) ? payload : []
  const map: Record<string, string> = {}
  for (const item of rawBots) {
    const rec = asRecord(item)
    const folderWorkspaceId = asNonEmptyString(rec?.folderWorkspaceId)
    const name = asNonEmptyString(rec?.name)
    if (folderWorkspaceId && name) {
      map[folderWorkspaceId] = name
      map[botScopedWorktreeId(folderWorkspaceId)] = name
    }
  }
  return map
}

/** Extract bot metadata and `needsYou` counts (`botId -> count`) from a raw `bots.list` payload. */
export function extractBotDashboardMetaFromPayload(payload: unknown): {
  readonly bots: readonly DashboardBotMeta[]
  readonly needsYouCounts: Readonly<Record<string, number>>
} {
  const root = asRecord(payload)
  const nested = asRecord(root?.result) ?? root
  const rawBots = Array.isArray(nested?.bots) ? nested.bots : Array.isArray(payload) ? payload : []
  const bots: DashboardBotMeta[] = []
  for (const item of rawBots) {
    const rec = asRecord(item)
    const id = asNonEmptyString(rec?.id)
    const folderWorkspaceId = asNonEmptyString(rec?.folderWorkspaceId)
    const name = asNonEmptyString(rec?.name)
    if (id && folderWorkspaceId && name) {
      bots.push({
        id,
        name,
        folderWorkspaceId,
        chatSessionId: asNonEmptyString(rec?.chatSessionId),
        executionHost: asExecutionHostId(rec?.executionHost)
      })
    }
  }
  const rawNeedsYou = asRecord(nested?.needsYou)
  const needsYouCounts: Record<string, number> = {}
  if (rawNeedsYou) {
    for (const [botId, count] of Object.entries(rawNeedsYou)) {
      if (typeof count === 'number' && Number.isFinite(count) && count > 0) {
        needsYouCounts[botId] = Math.floor(count)
      }
    }
  }
  return { bots, needsYouCounts }
}

/** Extract active `needs_you` Bot items from a `bots.items.owner.list` RPC payload. */
export function extractBotNeedsYouItemsFromPayload(
  payload: unknown,
  bot: DashboardBotMeta,
  now = Date.now()
): readonly DashboardBotNeedsYouItem[] {
  const root = asRecord(payload)
  const nested = asRecord(root?.result) ?? root
  const rawItems = Array.isArray(nested?.items)
    ? nested.items
    : Array.isArray(payload)
      ? payload
      : []
  const out: DashboardBotNeedsYouItem[] = []
  for (const entry of rawItems) {
    const rec = asRecord(entry)
    if (!rec || rec.status !== 'needs_you') {
      continue
    }
    const uid = asNonEmptyString(rec.uid)
    const title = asNonEmptyString(rec.title)
    if (!uid || !title) {
      continue
    }
    const snoozedUntil = typeof rec.snoozedUntil === 'number' ? rec.snoozedUntil : null
    if (snoozedUntil !== null && isBotItemSnoozed({ status: 'needs_you', snoozedUntil }, now)) {
      continue
    }
    const question = asRecord(rec.question)
    const decisions = Array.isArray(question?.decisions) ? question.decisions : []
    const firstDecision = asRecord(decisions[0])
    const questionText =
      asNonEmptyString(question?.gist) ??
      asNonEmptyString(firstDecision?.question) ??
      asNonEmptyString(firstDecision?.text) ??
      asNonEmptyString(question?.text) ??
      null
    const timeAt = Math.max(
      typeof rec.lastActivityAt === 'number' ? rec.lastActivityAt : 0,
      typeof rec.updatedAt === 'number' ? rec.updatedAt : 0,
      typeof rec.createdAt === 'number' ? rec.createdAt : 0
    )
    out.push({
      uid,
      number: typeof rec.number === 'number' ? rec.number : null,
      botId: bot.id,
      botName: bot.name,
      folderWorkspaceId: bot.folderWorkspaceId,
      title,
      questionText,
      timeAt,
      snoozedUntil,
      executionHost: bot.executionHost ?? null
    })
  }
  return out
}

/** Build `Needs you` dashboard cards from live Bot `needs_you` items plus count fallbacks. */
export function buildBotNeedsYouCards(args: {
  readonly defaultHostId: string
  readonly botNeedsYouItems: readonly DashboardBotNeedsYouItem[]
  readonly botNeedsYouFallbacks: readonly DashboardBotNeedsYouFallback[]
  readonly seenKeys: Set<string>
  readonly now: number
  readonly t: Translate
}): AgentDashboardCard[] {
  const { defaultHostId, botNeedsYouItems, botNeedsYouFallbacks, seenKeys, now, t } = args
  const cards: AgentDashboardCard[] = []
  const loadedItemBots = new Set<string>()
  const fallbackLabel = t('agentDashboard.buckets.needsYou', 'Needs you')

  for (const item of botNeedsYouItems) {
    if (!item || !item.uid || !item.folderWorkspaceId) {
      continue
    }
    if (
      typeof item.snoozedUntil === 'number' &&
      isBotItemSnoozed({ status: 'needs_you', snoozedUntil: item.snoozedUntil }, now)
    ) {
      continue
    }
    const worktreeId = botScopedWorktreeId(item.folderWorkspaceId)
    const cardId = `${defaultHostId}:bot-item:${item.botId}:${item.uid}`
    if (seenKeys.has(cardId)) {
      continue
    }
    seenKeys.add(cardId)
    loadedItemBots.add(item.botId)

    const numberPrefix =
      typeof item.number === 'number' && Number.isFinite(item.number) ? `#${item.number} ` : ''
    const title = `${numberPrefix}${item.title}`.trim().slice(0, 120)
    const statusText = (asNonEmptyString(item.questionText) ?? fallbackLabel).slice(0, 140)
    const timeAt = typeof item.timeAt === 'number' && Number.isFinite(item.timeAt) ? item.timeAt : 0
    cards.push({
      id: cardId,
      hostId: defaultHostId,
      worktreeId,
      paneKey: botItemPaneKey(item.uid),
      botItem: null,
      executionHost: item.executionHost ?? null,
      sessionId: null,
      workspaceName: (asNonEmptyString(item.botName) ?? worktreeId).slice(0, 80),
      title: title || fallbackLabel,
      statusText,
      bucket: 'needs-you',
      dotState: 'waiting',
      isFailed: false,
      unread: true,
      timeAt,
      ageLabel: timeAt > 0 ? formatTimeAgo(timeAt, now, t) : '',
      agentType: null,
      isBot: true,
      itemKind: 'bot-item'
    })
  }

  for (const fallback of botNeedsYouFallbacks) {
    if (!fallback || fallback.count <= 0 || loadedItemBots.has(fallback.bot.id)) {
      continue
    }
    const worktreeId = botScopedWorktreeId(fallback.bot.folderWorkspaceId)
    const cardId = `${defaultHostId}:bot-needs-you-fallback:${fallback.bot.id}`
    if (seenKeys.has(cardId)) {
      continue
    }
    seenKeys.add(cardId)
    cards.push({
      id: cardId,
      hostId: defaultHostId,
      worktreeId,
      paneKey: '',
      botItem: 'list',
      executionHost: fallback.bot.executionHost ?? null,
      sessionId: null,
      workspaceName: (asNonEmptyString(fallback.bot.name) ?? worktreeId).slice(0, 80),
      title: `${fallback.count} ${fallbackLabel}`,
      statusText: fallbackLabel,
      bucket: 'needs-you',
      dotState: 'waiting',
      isFailed: false,
      unread: true,
      timeAt: now,
      ageLabel: '',
      agentType: null,
      isBot: true,
      itemKind: 'bot-item'
    })
  }

  return cards
}
