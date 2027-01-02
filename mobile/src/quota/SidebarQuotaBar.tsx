import { useState } from 'react'
import { ActivityIndicator, Pressable, Text, View } from 'react-native'
import { Gauge, Kanban, RefreshCw, type LucideIcon } from 'lucide-react-native'
import { MobileAgentIcon } from '../components/icons/MobileAgentIcon'
import { AgentDashboardModal } from '../dashboard/AgentDashboardModal'
import type { AgentDashboardCard, AgentDashboardSummary } from '../dashboard/agent-dashboard-model'
import type { WorkspaceBoardCard, WorkspaceBoardSummary } from '../dashboard/workspace-board-model'
import { useMobileTranslation } from '../i18n/use-mobile-translation'
import { pressedStyle, radii, spacing, type MobilePalette } from '../theme/mobile-theme'
import { themedStyleSheet, useThemedStyles } from '../theme/themed-styles'
import { useMobileColors } from '../theme/use-mobile-color-scheme'
import type { CompactQuotaSummary } from './compact-host-quota'
import { SidebarQuotaDetailModal } from './SidebarQuotaDetailModal'

export type SidebarQuotaBarButton = {
  icon: LucideIcon
  accessibilityLabel: string
  onPress: () => void
  disabled?: boolean
  badge?: number
}

export type SidebarQuotaBarDashboard = {
  summary: AgentDashboardSummary
  workspaceBoard?: WorkspaceBoardSummary
  refreshing?: boolean
  onRefresh?: () => void
  onSelectCard: (card: AgentDashboardCard) => void
  onSelectWorkspace?: (card: WorkspaceBoardCard) => void
  onChangeWorkspaceStatus?: (card: WorkspaceBoardCard, nextStatusId: string) => void
}

const MAX_COLLAPSED_PROVIDERS = 2

function headlineNumberTone(remainingPercent: number, colors: MobilePalette): string {
  if (remainingPercent <= 10) {
    return colors.statusRed
  }
  if (remainingPercent <= 20) {
    return colors.statusAmber
  }
  return colors.textPrimary
}

/**
 * Desktop-aligned ultra-compact single-line bottom-left quota strip between Filter and `+`:
 * - Collapsed: `[ProviderIcon] 78% 周  [ProviderIcon] 80% 周  [Refresh]`
 * - Tap strip: opens `SidebarQuotaDetailModal` with full providers, 5h/weekly/sub-model windows, and reset countdowns.
 * - Tap refresh icon: refreshes quota independently without opening details.
 */
export function SidebarQuotaBar({
  summary,
  refreshing,
  connected,
  onRefresh,
  dashboard,
  leading,
  primary,
  bottomInset = 0,
  hidden = false,
  onCoveredHeightChange
}: {
  summary: CompactQuotaSummary
  refreshing: boolean
  connected: boolean
  onRefresh: () => void
  dashboard?: SidebarQuotaBarDashboard
  leading?: SidebarQuotaBarButton
  primary?: SidebarQuotaBarButton
  bottomInset?: number
  hidden?: boolean
  onCoveredHeightChange?: (height: number) => void
}): React.JSX.Element | null {
  const styles = useThemedStyles(stylesSheet)
  const colors = useMobileColors()
  const t = useMobileTranslation()
  const [detailOpen, setDetailOpen] = useState(false)
  const [dashboardOpen, setDashboardOpen] = useState(false)

  if (hidden) {
    return null
  }

  const collapsedProviders = summary.providers.slice(0, MAX_COLLAPSED_PROVIDERS)

  return (
    <>
      <View
        testID="sidebar-quota-bar-container"
        style={[styles.bar, { paddingBottom: Math.max(bottomInset, spacing.sm) }]}
        onLayout={(event) => onCoveredHeightChange?.(Math.ceil(event.nativeEvent.layout.height))}
      >
        {leading ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={leading.accessibilityLabel}
            disabled={leading.disabled}
            onPress={leading.onPress}
            style={({ pressed }) => [
              styles.roundButton,
              leading.disabled && styles.disabled,
              pressed && pressedStyle
            ]}
          >
            <leading.icon size={19} color={colors.textPrimary} strokeWidth={2} />
            {leading.badge && leading.badge > 0 ? (
              <View style={styles.badge}>
                <Text style={styles.badgeText}>{leading.badge}</Text>
              </View>
            ) : null}
          </Pressable>
        ) : null}

        <View style={styles.quotaPill} testID="sidebar-quota-bar">
          <Pressable
            testID="sidebar-quota-bar-trigger"
            accessibilityRole="button"
            accessibilityLabel={t('sidebarQuota.openDetails', 'View quota details')}
            onPress={() => setDetailOpen((open) => !open)}
            style={({ pressed }) => [styles.quotaTrigger, pressed && pressedStyle]}
          >
            {collapsedProviders.length === 0 ? (
              <View style={styles.emptyRow}>
                <Gauge size={14} color={colors.textMuted} strokeWidth={2} />
                <Text style={styles.emptyText} numberOfLines={1}>
                  {t('sidebarQuota.title', 'Quota')}
                </Text>
              </View>
            ) : (
              <View style={styles.metricsRow}>
                {collapsedProviders.map((provider) => {
                  const pctTone = headlineNumberTone(provider.headline.remainingPercent, colors)
                  return (
                    <View
                      key={provider.id}
                      testID={`sidebar-quota-provider:${provider.id}`}
                      style={styles.providerChip}
                    >
                      <MobileAgentIcon agentId={provider.id} size={14} />
                      <Text style={styles.metricText} numberOfLines={1}>
                        <Text style={[styles.pctNumber, { color: pctTone }]}>
                          {provider.headline.remainingPercent}
                        </Text>
                        <Text style={[styles.pctUnit, { color: pctTone }]}>%</Text>
                        {provider.headline.windowTag ? (
                          <Text style={styles.windowTag}> {provider.headline.windowTag}</Text>
                        ) : null}
                      </Text>
                    </View>
                  )
                })}
              </View>
            )}
          </Pressable>

          <Pressable
            testID="sidebar-quota-refresh-button"
            accessibilityRole="button"
            accessibilityLabel={t('sidebarQuota.refresh', 'Refresh quota')}
            disabled={!connected || refreshing}
            hitSlop={6}
            onPress={(event) => {
              event.stopPropagation?.()
              onRefresh()
            }}
            style={({ pressed }) => [
              styles.refreshButton,
              (!connected || refreshing) && styles.disabled,
              pressed && pressedStyle
            ]}
          >
            {refreshing ? (
              <ActivityIndicator size="small" color={colors.textMuted} />
            ) : (
              <RefreshCw size={12.5} color={colors.textMuted} strokeWidth={2} />
            )}
          </Pressable>
        </View>

        {dashboard ? (
          <Pressable
            testID="sidebar-agent-dashboard-button"
            accessibilityRole="button"
            accessibilityLabel={t('agentDashboard.openLabel', 'Agent Dashboard')}
            onPress={() => {
              setDetailOpen(false)
              setDashboardOpen((open) => !open)
            }}
            style={({ pressed }) => [styles.roundButton, pressed && pressedStyle]}
          >
            <Kanban size={17} color={colors.textPrimary} strokeWidth={1.9} />
            {dashboard.summary.indicator !== 'none' ? (
              <View
                testID={`sidebar-agent-dashboard-dot:${dashboard.summary.indicator}`}
                style={[
                  styles.statusDot,
                  {
                    backgroundColor:
                      dashboard.summary.indicator === 'needs-you'
                        ? colors.statusAmber
                        : colors.accentBlue
                  }
                ]}
              />
            ) : null}
          </Pressable>
        ) : null}

        {primary ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={primary.accessibilityLabel}
            disabled={primary.disabled}
            onPress={primary.onPress}
            style={({ pressed }) => [
              styles.roundButton,
              primary.disabled && styles.disabled,
              pressed && pressedStyle
            ]}
          >
            <primary.icon size={18} color={colors.textPrimary} strokeWidth={2} />
          </Pressable>
        ) : null}
      </View>

      <SidebarQuotaDetailModal
        visible={detailOpen}
        summary={summary}
        refreshing={refreshing}
        connected={connected}
        onRefresh={onRefresh}
        onClose={() => setDetailOpen(false)}
      />

      {dashboard ? (
        <AgentDashboardModal
          visible={dashboardOpen}
          summary={dashboard.summary}
          workspaceBoard={dashboard.workspaceBoard}
          refreshing={dashboard.refreshing === true}
          connected={connected}
          onRefresh={dashboard.onRefresh}
          onSelectCard={dashboard.onSelectCard}
          onSelectWorkspace={dashboard.onSelectWorkspace}
          onChangeWorkspaceStatus={dashboard.onChangeWorkspaceStatus}
          onClose={() => setDashboardOpen(false)}
        />
      ) : null}
    </>
  )
}

const stylesSheet = themedStyleSheet((colors) => ({
  bar: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingTop: spacing.sm,
    backgroundColor: colors.bgBase,
    borderTopWidth: 0.5,
    borderTopColor: colors.borderSubtle
  },
  roundButton: {
    width: 36,
    height: 36,
    flexShrink: 0,
    borderRadius: radii.pill,
    backgroundColor: colors.bgRaised,
    borderWidth: 0.5,
    borderColor: colors.borderSubtle,
    alignItems: 'center',
    justifyContent: 'center'
  },
  statusDot: {
    position: 'absolute',
    top: 4,
    right: 4,
    width: 7,
    height: 7,
    borderRadius: 3.5,
    borderWidth: 1.5,
    borderColor: colors.bgRaised
  },
  disabled: {
    opacity: 0.45
  },
  badge: {
    position: 'absolute',
    top: -3,
    right: -3,
    minWidth: 16,
    height: 16,
    borderRadius: radii.pill,
    paddingHorizontal: 4,
    backgroundColor: colors.accentBlue,
    alignItems: 'center',
    justifyContent: 'center'
  },
  badgeText: {
    color: colors.onAccent,
    fontSize: 10,
    fontWeight: '700'
  },
  quotaPill: {
    flex: 1,
    minWidth: 0,
    height: 36,
    borderRadius: radii.pill,
    backgroundColor: colors.bgRaised,
    borderWidth: 0.5,
    borderColor: colors.borderSubtle,
    flexDirection: 'row',
    alignItems: 'center',
    paddingLeft: 8,
    paddingRight: 3,
    overflow: 'hidden'
  },
  quotaTrigger: {
    flex: 1,
    minWidth: 0,
    height: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center'
  },
  emptyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4
  },
  emptyText: {
    color: colors.textMuted,
    fontSize: 11.5,
    fontWeight: '500'
  },
  metricsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    minWidth: 0
  },
  providerChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    flexShrink: 0
  },
  metricText: {
    fontVariant: ['tabular-nums'],
    includeFontPadding: false
  },
  pctNumber: {
    fontSize: 12,
    fontWeight: '600',
    fontVariant: ['tabular-nums']
  },
  pctUnit: {
    fontSize: 10,
    fontWeight: '500',
    opacity: 0.72
  },
  windowTag: {
    color: colors.textMuted,
    fontSize: 11,
    fontWeight: '500'
  },
  refreshButton: {
    width: 24,
    height: 24,
    flexShrink: 0,
    borderRadius: radii.pill,
    alignItems: 'center',
    justifyContent: 'center'
  }
}))
