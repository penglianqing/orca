import { useCallback, useMemo, useState } from 'react'
import { ListFilter } from 'lucide-react-native'
import { LOCAL_EXECUTION_HOST_ID } from '#shared/execution-host/execution-host'
import { botHomeWorktreeId } from '../bots/core/host-bots-read'
import {
  buildAgentDashboardFromWorktrees,
  type AgentDashboardCard
} from '../dashboard/agent-dashboard-model'
import {
  useNativeBotNeedsYouItems,
  type NativeAskingBotTarget
} from '../dashboard/use-native-bot-needs-you-items'
import {
  buildWorkspaceBoardFromWorktrees,
  type WorkspaceBoardCard
} from '../dashboard/workspace-board-model'
import { useNow } from '../hooks/use-now'
import { SidebarQuotaBar } from '../quota/SidebarQuotaBar'
import { useCompactHostQuota } from '../quota/use-compact-host-quota'
import { useOpenMobileSession } from '../session/use-open-mobile-session'
import type { Translate } from '../i18n/mobile-i18n'
import { useMobileTranslation } from '../i18n/use-mobile-translation'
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

// The host list's bottom-left bar: Workspace options, fixed-size weekly Quota pill, and Agent Dashboard button.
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
  const quota = useCompactHostQuota({ hostId, client, connState, lastConnectedAt })
  const openMobileSession = useOpenMobileSession()
  const now = useNow(30_000)
  const [dashboardRefreshing, setDashboardRefreshing] = useState(false)

  const { botNamesByWorktreeId, askingBotTargets } = useMemo(() => {
    const map: Record<string, string> = {}
    const targets: NativeAskingBotTarget[] = []
    for (const listing of bots) {
      if (listing.kind === 'listed') {
        for (const bot of listing.bots) {
          map[botHomeWorktreeId(bot)] = bot.name
          const count = listing.needsYou?.[bot.id] ?? 0
          if (count > 0) {
            targets.push({
              bot: {
                id: bot.id,
                name: bot.name,
                folderWorkspaceId: bot.folderWorkspaceId,
                chatSessionId: bot.chatSessionId,
                executionHost: listing.hostId === LOCAL_EXECUTION_HOST_ID ? null : listing.hostId
              },
              count,
              client: connState === 'connected' ? client : null
            })
          }
        }
      }
    }
    return { botNamesByWorktreeId: map, askingBotTargets: targets }
  }, [bots, client, connState])

  const botNeedsYou = useNativeBotNeedsYouItems(askingBotTargets)

  const dashboardSummary = useMemo(
    () =>
      buildAgentDashboardFromWorktrees({
        defaultHostId: hostId ?? '',
        worktrees: displayWorktrees,
        botNamesByWorktreeId,
        botNeedsYouItems: botNeedsYou.items,
        botNeedsYouFallbacks: botNeedsYou.fallbacks,
        now,
        t
      }),
    [
      botNamesByWorktreeId,
      botNeedsYou.fallbacks,
      botNeedsYou.items,
      displayWorktrees,
      hostId,
      now,
      t
    ]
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
    void Promise.all([catalog.fetchWorktrees(), botNeedsYou.refresh()]).finally(() =>
      setDashboardRefreshing(false)
    )
  }, [botNeedsYou, catalog, dashboardRefreshing])

  const openDashboardCard = useCallback(
    (card: AgentDashboardCard) => {
      if (card.botItem && hostId) {
        openMobileSession({
          hostId,
          worktreeId: card.worktreeId,
          name: card.workspaceName,
          botItem: card.botItem,
          ...(card.executionHost ? { executionHost: card.executionHost } : {})
        })
        return
      }
      const matched = displayWorktrees.find((wt) => wt.worktreeId === card.worktreeId)
      actions.openWorktreeSession(
        matched ?? {
          worktreeId: card.worktreeId,
          displayName: card.workspaceName,
          repo: card.workspaceName,
          ...(card.executionHost ? { hostId: card.executionHost } : {})
        },
        card.paneKey || undefined
      )
    },
    [actions, displayWorktrees, hostId, openMobileSession]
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
      onCoveredHeightChange={onCoveredHeightChange}
    />
  )
}
