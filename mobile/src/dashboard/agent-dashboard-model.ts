import { chatPaneKeySessionId } from '#shared/agent-session/view/chat-pane-address'
import type { ExecutionHostId } from '#shared/execution-host/execution-host'
import type { RuntimeWorktreeAgentRow } from '#shared/worktree/catalog/runtime-worktree-contracts'
import { agentStatusGroup } from '../agents/agent-list-rows'
import type { Translate } from '../i18n/mobile-i18n'
import {
  agentDisplayLabel,
  agentDotState,
  agentRowTimeAt,
  agentStateLabel,
  formatTimeAgo,
  type AgentDotState
} from '../worktree/agent-lineage/agent-row-display'
import {
  buildBotNeedsYouCards,
  type DashboardBotNeedsYouFallback,
  type DashboardBotNeedsYouItem
} from './bot-needs-you-dashboard'

export {
  extractBotDashboardMetaFromPayload,
  extractBotNamesByWorktreeId,
  extractBotNeedsYouItemsFromPayload,
  type DashboardBotMeta,
  type DashboardBotNeedsYouFallback,
  type DashboardBotNeedsYouItem
} from './bot-needs-you-dashboard'

export type AgentDashboardBucket = 'needs-you' | 'working' | 'done' | 'idle'

export const AGENT_DASHBOARD_BUCKETS: readonly AgentDashboardBucket[] = [
  'needs-you',
  'working',
  'done',
  'idle'
]

export type AgentDashboardIndicator = 'needs-you' | 'working' | 'none'

export type AgentDashboardCard = Readonly<{
  id: string
  hostId: string
  worktreeId: string
  paneKey: string
  botItem?: string | null
  executionHost?: ExecutionHostId | null
  sessionId: string | null
  workspaceName: string
  title: string
  statusText: string
  bucket: AgentDashboardBucket
  dotState: AgentDotState
  isFailed: boolean
  unread: boolean
  timeAt: number
  ageLabel: string
  agentType: string | null
  isBot: boolean
  itemKind?: 'agent' | 'bot-item'
}>

export type AgentDashboardColumn = Readonly<{
  bucket: AgentDashboardBucket
  cards: readonly AgentDashboardCard[]
}>

export type AgentDashboardSummary = Readonly<{
  updatedAt: number
  totalCount: number
  counts: Readonly<Record<AgentDashboardBucket, number>>
  indicator: AgentDashboardIndicator
  columns: readonly AgentDashboardColumn[]
}>

export type DashboardWorktreeSource = Readonly<{
  hostId?: string
  executionHost?: ExecutionHostId
  worktreeId: string
  workspaceKind?: 'git' | 'folder-workspace'
  workspaceStatus?: string
  displayName?: string
  repo?: string
  branch?: string
  isArchived?: boolean
  idleCompanion?: boolean
  unread?: boolean
  botHome?: boolean
  lastActivityAt?: number
  sidebarStatus?: string
  agents?: readonly RuntimeWorktreeAgentRow[]
}>

const FALLBACK_T: Translate = (_key, fallback, params) =>
  params ? fallback.replace(/\{\{(\w+)\}\}/g, (_, k: string) => String(params[k] ?? '')) : fallback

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

function extractSessionId(paneKey: string): string | null {
  const canonical = chatPaneKeySessionId(paneKey)
  if (canonical) {
    return canonical
  }
  if (paneKey.startsWith('agent-session:')) {
    const id = paneKey.slice('agent-session:'.length).trim()
    return id.length > 0 ? id : null
  }
  const structuredMatch = /^structured-agent-session-([^:]+)/.exec(paneKey)
  if (structuredMatch?.[1]) {
    return structuredMatch[1].trim() || null
  }
  return null
}

function classifyBucket(dotState: AgentDotState): {
  readonly bucket: AgentDashboardBucket
  readonly isFailed: boolean
} {
  const group = agentStatusGroup(dotState)
  if (group === 'needs-you') {
    return { bucket: 'needs-you', isFailed: false }
  }
  if (group === 'working') {
    return { bucket: 'working', isFailed: false }
  }
  if (group === 'failed' || dotState === 'failed' || dotState === 'interrupted') {
    return { bucket: 'done', isFailed: true }
  }
  if (group === 'idle') {
    return { bucket: 'idle', isFailed: false }
  }
  return { bucket: 'done', isFailed: false }
}

function resolveCardTitleAndStatus(
  agent: RuntimeWorktreeAgentRow,
  dotState: AgentDotState,
  now: number,
  t: Translate
): { readonly title: string; readonly statusText: string } {
  const stateLabel = agentStateLabel(dotState, t)
  const conv = asNonEmptyString(agent.conversationName)
  const task = asNonEmptyString(agent.taskTitle)
  const display = asNonEmptyString(agent.displayName)
  const msg = asNonEmptyString(agent.lastAssistantMessage)
  const prompt = asNonEmptyString(agent.prompt)

  const title = conv ?? task ?? display ?? prompt ?? agentDisplayLabel(agent, now, t)
  const candidateStatus = msg && msg !== title ? msg : stateLabel
  return {
    title: title.slice(0, 120),
    statusText: candidateStatus.slice(0, 140)
  }
}

export function agentDashboardBucketLabel(bucket: AgentDashboardBucket, t: Translate): string {
  switch (bucket) {
    case 'needs-you':
      return t('agentDashboard.buckets.needsYou', 'Needs you')
    case 'working':
      return t('agentDashboard.buckets.working', 'Working')
    case 'done':
      return t('agentDashboard.buckets.done', 'Done')
    case 'idle':
      return t('agentDashboard.buckets.idle', 'Idle')
  }
}

export function createEmptyAgentDashboardSummary(now = Date.now()): AgentDashboardSummary {
  return {
    updatedAt: now,
    totalCount: 0,
    counts: { 'needs-you': 0, working: 0, done: 0, idle: 0 },
    indicator: 'none',
    columns: AGENT_DASHBOARD_BUCKETS.map((bucket) => ({ bucket, cards: [] }))
  }
}

/**
 * Project live worktree/bot agent rows into the desktop-aligned 4-column Agent Dashboard:
 * 1. Needs you (waiting / blocked / permission)
 * 2. Working (working / monitoring)
 * 3. Done (recent completed + failed items highlighted with isFailed badge)
 * 4. Idle
 * Strictly privacy-safe: never exposes emails, credentials, local paths, or hardcoded bot names.
 */
export function buildAgentDashboardFromWorktrees(args: {
  readonly defaultHostId: string
  readonly worktrees: readonly DashboardWorktreeSource[]
  readonly botNamesByWorktreeId?: Readonly<Record<string, string>>
  readonly botNeedsYouItems?: readonly DashboardBotNeedsYouItem[]
  readonly botNeedsYouFallbacks?: readonly DashboardBotNeedsYouFallback[]
  readonly now?: number
  readonly t?: Translate
}): AgentDashboardSummary {
  const {
    defaultHostId,
    worktrees,
    botNamesByWorktreeId,
    botNeedsYouItems = [],
    botNeedsYouFallbacks = [],
    now = Date.now(),
    t = FALLBACK_T
  } = args
  const buckets: Record<AgentDashboardBucket, AgentDashboardCard[]> = {
    'needs-you': [],
    working: [],
    done: [],
    idle: []
  }
  const seenKeys = new Set<string>()

  buckets['needs-you'].push(
    ...buildBotNeedsYouCards({
      defaultHostId,
      botNeedsYouItems,
      botNeedsYouFallbacks,
      seenKeys,
      now,
      t
    })
  )

  for (const wt of worktrees) {
    if (!wt || wt.isArchived === true || !Array.isArray(wt.agents) || wt.agents.length === 0) {
      continue
    }
    const hostId = wt.hostId || defaultHostId
    const botName = botNamesByWorktreeId?.[wt.worktreeId]
    const workspaceName = (
      botName ||
      asNonEmptyString(wt.displayName) ||
      asNonEmptyString(wt.repo) ||
      wt.worktreeId
    ).slice(0, 80)
    const isBot = Boolean(botName || wt.botHome === true)

    for (const agent of wt.agents) {
      if (!agent || typeof agent.paneKey !== 'string' || !agent.paneKey.trim()) {
        continue
      }
      const cardId = `${hostId}:${wt.worktreeId}:${agent.paneKey}`
      if (seenKeys.has(cardId)) {
        continue
      }
      seenKeys.add(cardId)

      const dotState = agentDotState(agent, now)
      const { bucket, isFailed } = classifyBucket(dotState)
      const timeAt = Math.max(
        agentRowTimeAt(agent) || 0,
        typeof agent.updatedAt === 'number' ? agent.updatedAt : 0
      )
      const ageLabel = timeAt > 0 ? formatTimeAgo(timeAt, now, t) : ''
      const { title, statusText } = resolveCardTitleAndStatus(agent, dotState, now, t)
      const unread =
        agent.activity?.listed === true
          ? agent.activity.unread === true
          : Boolean(wt.unread && (bucket === 'needs-you' || bucket === 'done'))

      buckets[bucket].push({
        id: cardId,
        hostId,
        worktreeId: wt.worktreeId,
        paneKey: agent.paneKey,
        botItem: null,
        executionHost: wt.executionHost ?? null,
        sessionId: extractSessionId(agent.paneKey),
        workspaceName,
        title,
        statusText,
        bucket,
        dotState,
        isFailed,
        unread,
        timeAt,
        ageLabel,
        agentType: asNonEmptyString(agent.agentType),
        isBot,
        itemKind: 'agent'
      })
    }
  }

  for (const bucket of AGENT_DASHBOARD_BUCKETS) {
    buckets[bucket].sort((a, b) => {
      if (bucket === 'done' && a.isFailed !== b.isFailed) {
        return a.isFailed ? -1 : 1
      }
      if (a.unread !== b.unread) {
        return a.unread ? -1 : 1
      }
      return b.timeAt - a.timeAt || a.workspaceName.localeCompare(b.workspaceName)
    })
  }

  const counts: Record<AgentDashboardBucket, number> = {
    'needs-you': buckets['needs-you'].length,
    working: buckets.working.length,
    done: buckets.done.length,
    idle: buckets.idle.length
  }
  const totalCount = counts['needs-you'] + counts.working + counts.done + counts.idle
  const indicator: AgentDashboardIndicator =
    counts['needs-you'] > 0 ? 'needs-you' : counts.working > 0 ? 'working' : 'none'

  return {
    updatedAt: now,
    totalCount,
    counts,
    indicator,
    columns: AGENT_DASHBOARD_BUCKETS.map((bucket) => ({
      bucket,
      cards: buckets[bucket]
    }))
  }
}

/** Extract DashboardWorktreeSource rows from a raw `worktree.ps` or sidebar-feed payload. */
export function extractDashboardWorktreesFromPayload(
  payload: unknown
): readonly DashboardWorktreeSource[] | null {
  const root = asRecord(payload)
  const nested = asRecord(root?.result) ?? root
  const rawList = Array.isArray(nested?.worktrees)
    ? nested.worktrees
    : Array.isArray(nested?.rows)
      ? nested.rows
      : Array.isArray(payload)
        ? payload
        : null
  if (!rawList) {
    return null
  }
  const out: DashboardWorktreeSource[] = []
  for (const item of rawList) {
    const rec = asRecord(item)
    const worktreeId = asNonEmptyString(rec?.worktreeId)
    if (!worktreeId) {
      continue
    }
    const agents = Array.isArray(rec?.agents)
      ? (rec.agents.filter((entry) => asRecord(entry) !== null) as RuntimeWorktreeAgentRow[])
      : undefined
    out.push({
      worktreeId,
      workspaceKind:
        rec?.workspaceKind === 'folder-workspace'
          ? 'folder-workspace'
          : rec?.workspaceKind === 'git'
            ? 'git'
            : undefined,
      workspaceStatus: asNonEmptyString(rec?.workspaceStatus) ?? undefined,
      displayName: asNonEmptyString(rec?.displayName) ?? undefined,
      repo: asNonEmptyString(rec?.repo) ?? undefined,
      branch: asNonEmptyString(rec?.branch) ?? undefined,
      isArchived: rec?.isArchived === true,
      idleCompanion: rec?.idleCompanion === true,
      unread: rec?.unread === true,
      botHome: rec?.botHome === true,
      lastActivityAt: typeof rec?.lastActivityAt === 'number' ? rec.lastActivityAt : undefined,
      sidebarStatus: asNonEmptyString(rec?.sidebarStatus) ?? undefined,
      agents
    })
  }
  return out
}
