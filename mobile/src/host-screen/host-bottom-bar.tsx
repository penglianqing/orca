import { Plus, ListFilter } from 'lucide-react-native'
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

// The host list's bottom-left bar: Workspace options, live Token/Quota remaining (replacing search), and New workspace.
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
    client,
    connState,
    hidden,
    hostId,
    insets,
    lastConnectedAt,
    state
  } = controller
  // As the header says it: a drop that heals in a few seconds moves nothing under the thumb.
  const shownConnState = useCalmConnectionState(connState, lastConnectedAt, hostId)
  const quota = useCompactHostQuota({ hostId, client, connState, lastConnectedAt })
  return (
    <SidebarQuotaBar
      summary={quota.summary}
      refreshing={quota.refreshing}
      connected={quota.connected}
      onRefresh={quota.refresh}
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
