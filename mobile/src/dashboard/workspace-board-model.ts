import type { WorkspaceStatusDefinition } from '#shared/worktree/types'
import { DEFAULT_WORKSPACE_STATUSES } from '#shared/workspace/status/workspace-status-defaults'
import { withDefaultWorkspaceStatuses } from '#shared/workspace/status/workspace-statuses'
import { agentStatusGroup } from '../agents/agent-list-rows'
import type { Translate } from '../i18n/mobile-i18n'
import {
  agentDotState,
  agentRowTimeAt,
  formatTimeAgo
} from '../worktree/agent-lineage/agent-row-display'
import { translateWorkspaceStatusLabel } from '../worktree/workspace-list/workspace-status-label'
import type { DashboardWorktreeSource } from './agent-dashboard-model'

export type WorkspaceBoardStatus = Readonly<{
  id: string
  label: string
  color: string
}>

export type WorkspaceBoardCard = Readonly<{
  id: string
  hostId: string
  worktreeId: string
  displayName: string
  repo: string
  branch: string
  statusId: string
  statusLabel: string
  statusColor: string
  canEditStatus: boolean
  unread: boolean
  timeAt: number
  ageLabel: string
  activeSummary: string
  hasNeedsYou: boolean
  hasWorking: boolean
}>

export type WorkspaceBoardColumn = Readonly<{
  status: WorkspaceBoardStatus
  cards: readonly WorkspaceBoardCard[]
}>

export type WorkspaceBoardSummary = Readonly<{
  updatedAt: number
  totalCount: number
  statuses: readonly WorkspaceBoardStatus[]
  columns: readonly WorkspaceBoardColumn[]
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

export function resolveWorkspaceBoardStatuses(
  statuses: readonly WorkspaceStatusDefinition[] | undefined,
  t: Translate = FALLBACK_T
): readonly WorkspaceBoardStatus[] {
  const effective = withDefaultWorkspaceStatuses(
    statuses && statuses.length > 0 ? statuses : DEFAULT_WORKSPACE_STATUSES
  )
  return effective.map((entry) => ({
    id: entry.id,
    label: translateWorkspaceStatusLabel(entry, t),
    color: entry.color || 'neutral'
  }))
}

export function createEmptyWorkspaceBoardSummary(
  statuses?: readonly WorkspaceStatusDefinition[],
  t: Translate = FALLBACK_T,
  now = Date.now()
): WorkspaceBoardSummary {
  const resolved = resolveWorkspaceBoardStatuses(statuses, t)
  return {
    updatedAt: now,
    totalCount: 0,
    statuses: resolved,
    columns: resolved.map((status) => ({ status, cards: [] }))
  }
}

/**
 * Project non-archived workspaces into desktop-aligned status columns (Todo / In progress /
 * In review / Done, or host-configured custom statuses).
 * - Unset or unknown workspace statuses fall into the default first column (`todo`).
 * - Folder workspaces / bot rows stay gracefully read-only (`canEditStatus: false`) because
 *   host `worktree.set` applies to git worktrees.
 */
export function buildWorkspaceBoardFromWorktrees(args: {
  readonly defaultHostId: string
  readonly worktrees: readonly DashboardWorktreeSource[]
  readonly workspaceStatuses?: readonly WorkspaceStatusDefinition[]
  readonly botNamesByWorktreeId?: Readonly<Record<string, string>>
  readonly now?: number
  readonly t?: Translate
}): WorkspaceBoardSummary {
  const {
    defaultHostId,
    worktrees,
    workspaceStatuses,
    botNamesByWorktreeId,
    now = Date.now(),
    t = FALLBACK_T
  } = args
  const statuses = resolveWorkspaceBoardStatuses(workspaceStatuses, t)
  const statusById = new Map(statuses.map((s) => [s.id, s]))
  const fallbackStatus = statusById.get('todo') ?? statuses[0]
  if (!fallbackStatus) {
    return createEmptyWorkspaceBoardSummary(workspaceStatuses, t, now)
  }

  const columnsMap = new Map<string, WorkspaceBoardCard[]>(statuses.map((s) => [s.id, []]))
  const seenIds = new Set<string>()

  for (const wt of worktrees) {
    if (
      !wt ||
      wt.isArchived === true ||
      wt.idleCompanion === true ||
      wt.botHome === true ||
      Boolean(botNamesByWorktreeId?.[wt.worktreeId])
    ) {
      continue
    }
    const hostId = wt.hostId || defaultHostId
    const cardId = `${hostId}:${wt.worktreeId}`
    if (seenIds.has(cardId)) {
      continue
    }
    seenIds.add(cardId)

    const rawStatusId = asNonEmptyString(wt.workspaceStatus)
    const status = (rawStatusId && statusById.get(rawStatusId)) || fallbackStatus

    let hasNeedsYou = false
    let hasWorking = false
    let latestAgentAt = 0
    for (const agent of wt.agents ?? []) {
      const dot = agentDotState(agent, now)
      const group = agentStatusGroup(dot)
      if (group === 'needs-you') {
        hasNeedsYou = true
      } else if (group === 'working') {
        hasWorking = true
      }
      const ts = Math.max(agentRowTimeAt(agent) || 0, agent.updatedAt || 0)
      if (ts > latestAgentAt) {
        latestAgentAt = ts
      }
    }

    const timeAt = Math.max(wt.lastActivityAt ?? 0, latestAgentAt)
    const ageLabel = timeAt > 0 ? formatTimeAgo(timeAt, now, t) : ''
    const displayName = (
      asNonEmptyString(wt.displayName) ||
      asNonEmptyString(wt.branch) ||
      asNonEmptyString(wt.repo) ||
      wt.worktreeId
    ).slice(0, 80)
    const repo = (asNonEmptyString(wt.repo) ?? '').slice(0, 60)
    const branch = (asNonEmptyString(wt.branch) ?? '').slice(0, 60)
    const activeSummary = hasNeedsYou
      ? t('agentDashboard.buckets.needsYou', 'Needs you')
      : hasWorking
        ? t('agentDashboard.buckets.working', 'Working')
        : (asNonEmptyString(wt.sidebarStatus) ?? '')

    const canEditStatus = wt.workspaceKind !== 'folder-workspace'

    columnsMap.get(status.id)?.push({
      id: cardId,
      hostId,
      worktreeId: wt.worktreeId,
      displayName,
      repo,
      branch,
      statusId: status.id,
      statusLabel: status.label,
      statusColor: status.color,
      canEditStatus,
      unread: wt.unread === true,
      timeAt,
      ageLabel,
      activeSummary,
      hasNeedsYou,
      hasWorking
    })
  }

  let totalCount = 0
  const columns: WorkspaceBoardColumn[] = statuses.map((status) => {
    const cards = columnsMap.get(status.id) ?? []
    cards.sort((a, b) => {
      if (a.hasNeedsYou !== b.hasNeedsYou) {
        return a.hasNeedsYou ? -1 : 1
      }
      if (a.unread !== b.unread) {
        return a.unread ? -1 : 1
      }
      return b.timeAt - a.timeAt || a.displayName.localeCompare(b.displayName)
    })
    totalCount += cards.length
    return { status, cards }
  })

  return {
    updatedAt: now,
    totalCount,
    statuses,
    columns
  }
}

/** Extract custom `workspaceStatuses` definitions from host `settings.get` / `uiChrome` replies. */
export function extractWorkspaceStatusesFromPayload(
  payload: unknown
): readonly WorkspaceStatusDefinition[] | null {
  const root = asRecord(payload)
  const nested = asRecord(root?.result) ?? root
  const raw = Array.isArray(nested?.workspaceStatuses)
    ? nested.workspaceStatuses
    : Array.isArray(asRecord(nested?.settings)?.workspaceStatuses)
      ? (asRecord(nested?.settings)?.workspaceStatuses as unknown[])
      : null
  if (!raw || raw.length === 0) {
    return null
  }
  const defs: WorkspaceStatusDefinition[] = []
  for (const item of raw) {
    const rec = asRecord(item)
    const id = asNonEmptyString(rec?.id)
    const label = asNonEmptyString(rec?.label)
    if (!id || !label) {
      continue
    }
    defs.push({
      id,
      label,
      color: asNonEmptyString(rec?.color) ?? 'neutral',
      icon: asNonEmptyString(rec?.icon) ?? 'circle'
    })
  }
  return defs.length > 0 ? defs : null
}
