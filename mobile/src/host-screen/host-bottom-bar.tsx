import { useCallback, useMemo, useState } from 'react'
import { Plus, ListFilter } from 'lucide-react-native'
import { botHomeWorktreeId } from '../bots/core/host-bots-read'
import {
  buildAgentDashboardFromWorktrees,
  type AgentDashboardCard
} from '../dashboard/agent-dashboard-model'
import {
  buildWorkspaceBoardFromWorktrees,
  type WorkspaceBoardCard
} from '../dashboard/workspace-board-model'
import { useNow } from '../hooks/use-now'
import { SidebarQuotaBar } from '../quota/SidebarQuotaBar'
import { useCompactHostQuota } from '../quota/use-compact-host-quota'
import type { Translate } from '../i18n/mobile-i18n'
import { useMobileTranslation } from '../i18n/use-mobile-translation'
import { useCalmConnectionState } from '../transport/connection/calm-connection-state'
import type { HostScreenController } from './use-host-screen-controller'

function workspaceOptionsAccessibilityLabel(t: Translate, count: number): string {
  if (count <= 0) {
    return t('hostScreen.hostBottomBar.workspaceOptions', 'Workspace options')
  }
  return count === 1
    ? t(
        'hostScreen.hostBottomBar.activeFilters_one',
        'Workspace options ({{count}} filter active)',
        {
          count
        }
      )
    : t(
        'hostScreen.hostBottomBar.activeFilters_other',
        'Workspace options ({{count}} filters active)',
        { count }
      )
}

// The host list's bottom-left bar: Workspace options, compact Quota strip, Agent Dashboard button, and New workspace.
export function HostBottomBar({
  controller,
  onCoveredHeightChange
}: {
  controller: HostScreenController
  onCoveredHeightChange: (height: number) => void
}) {
  const t = useMobileTranslation()
  const {
    actions,
    activeFilterCount,
    bots,
    catalog,
    client,
    connState,
    displayWorktrees,
    hidden,
    hostId,
    insets,
    lastConnectedAt,
    state
  } = controller
  // As the header says it: a drop that heals in a few seconds moves nothing under the thumb.
  const shownConnState = useCalmConnectionState(connState, lastConnectedAt, hostId)
  const quota = useCompactHostQuota({ hostId, client, connState, lastConnectedAt })
  const now = useNow(30_000)
  const [dashboardRefreshing, setDashboardRefreshing] = useState(false)

  const botNamesByWorktreeId = useMemo(() => {
    const map: Record<string, string> = {}
    for (const listing of bots) {
      if (listing.kind === 'listed') {
        for (const bot of listing.bots) {
          map[botHomeWorktreeId(bot)] = bot.name
        }
      }
    }
    return map
  }, [bots])

  const dashboardSummary = useMemo(
    () =>
      buildAgentDashboardFromWorktrees({
        defaultHostId: hostId ?? '',
        worktrees: displayWorktrees,
        botNamesByWorktreeId,
        now,
        t
      }),
    [botNamesByWorktreeId, displayWorktrees, hostId, now, t]
  )

  const workspaceBoardSummary = useMemo(
    () =>
      buildWorkspaceBoardFromWorktrees({
        defaultHostId: hostId ?? '',
        worktrees: displayWorktrees,
        workspaceStatuses: state.view.workspaceStatuses,
        botNamesByWorktreeId,
        now,
        t
      }),
    [botNamesByWorktreeId, displayWorktrees, hostId, now, state.view.workspaceStatuses, t]
  )

  const refreshDashboard = useCallback(() => {
    if (dashboardRefreshing) {
      return
    }
    setDashboardRefreshing(true)
    void catalog.fetchWorktrees().finally(() => setDashboardRefreshing(false))
  }, [catalog, dashboardRefreshing])

  const openDashboardCard = useCallback(
    (card: AgentDashboardCard) => {
      const matched = displayWorktrees.find((wt) => wt.worktreeId === card.worktreeId)
      actions.openWorktreeSession(
        matched ?? {
          worktreeId: card.worktreeId,
          displayName: card.workspaceName,
          repo: card.workspaceName
        },
        card.paneKey
      )
    },
    [actions, displayWorktrees]
  )

  const openWorkspaceCard = useCallback(
    (card: WorkspaceBoardCard) => {
      const matched = displayWorktrees.find((wt) => wt.worktreeId === card.worktreeId)
      actions.openWorktreeSession(
        matched ?? {
          worktreeId: card.worktreeId,
          displayName: card.displayName,
          repo: card.repo || card.displayName
        }
      )
    },
    [actions, displayWorktrees]
  )

  const changeWorkspaceStatus = useCallback(
    (card: WorkspaceBoardCard, nextStatusId: string) => {
      const matched = displayWorktrees.find((wt) => wt.worktreeId === card.worktreeId)
      if (matched) {
        actions.setWorktreeStatus(matched, nextStatusId)
      }
    },
    [actions, displayWorktrees]
  )

  return (
    <SidebarQuotaBar
      summary={quota.summary}
      refreshing={quota.refreshing}
      connected={quota.connected}
      onRefresh={quota.refresh}
      dashboard={{
        summary: dashboardSummary,
        workspaceBoard: workspaceBoardSummary,
        refreshing: dashboardRefreshing,
        onRefresh: refreshDashboard,
        onSelectCard: openDashboardCard,
        onSelectWorkspace: openWorkspaceCard,
        onChangeWorkspaceStatus: changeWorkspaceStatus
      }}
      bottomInset={insets.bottom}
      hidden={hidden}
      leading={{
        icon: ListFilter,
        accessibilityLabel: workspaceOptionsAccessibilityLabel(t, activeFilterCount),
        onPress: () => state.setShowWorkspaceOptions(true),
        badge: activeFilterCount
      }}
      // Hidden until it can work, rather than shown greyed.
      primary={
        connState === 'connected' || shownConnState === 'connected'
          ? {
              icon: Plus,
              accessibilityLabel: t('hostScreen.hostBottomBar.new', 'New'),
              onPress: actions.openNewWorktreeModal
            }
          : undefined
      }
      onCoveredHeightChange={onCoveredHeightChange}
    />
  )
}
