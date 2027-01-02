import { ActivityIndicator, Pressable, ScrollView, Text, View } from 'react-native'
import { Gauge, type LucideIcon } from 'lucide-react-native'
import { useMobileTranslation } from '../i18n/use-mobile-translation'
import { pressedStyle, radii, spacing, type MobilePalette } from '../theme/mobile-theme'
import { themedStyleSheet, useThemedStyles } from '../theme/themed-styles'
import { useMobileColors } from '../theme/use-mobile-color-scheme'
import type { CompactQuotaSummary } from './compact-host-quota'

export type SidebarQuotaBarButton = {
  icon: LucideIcon
  accessibilityLabel: string
  onPress: () => void
  disabled?: boolean
  badge?: number
}

function remainingTone(percent: number, colors: MobilePalette): string {
  if (percent <= 10) {
    return colors.statusRed
  }
  if (percent <= 25) {
    return colors.statusAmber
  }
  return colors.statusGreen
}

export function SidebarQuotaBar({
  summary,
  refreshing,
  connected,
  onRefresh,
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
  leading?: SidebarQuotaBarButton
  primary?: SidebarQuotaBarButton
  bottomInset?: number
  hidden?: boolean
  onCoveredHeightChange?: (height: number) => void
}): React.JSX.Element | null {
  const styles = useThemedStyles(stylesSheet)
  const colors = useMobileColors()
  const t = useMobileTranslation()

  if (hidden) {
    return null
  }

  return (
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

      <Pressable
        testID="sidebar-quota-bar"
        accessibilityRole="button"
        accessibilityLabel={t('sidebarQuota.refresh', 'Refresh quota')}
        disabled={!connected || refreshing}
        onPress={onRefresh}
        style={({ pressed }) => [styles.quotaPill, pressed && pressedStyle]}
      >
        {summary.providers.length === 0 ? (
          <View style={styles.emptyRow}>
            {refreshing ? (
              <ActivityIndicator size="small" color={colors.textMuted} />
            ) : (
              <Gauge size={14} color={colors.textMuted} strokeWidth={2} />
            )}
            <Text style={styles.emptyText} numberOfLines={1}>
              {t('sidebarQuota.title', 'Quota')} · {t('sidebarQuota.empty', 'No quota data')}
            </Text>
          </View>
        ) : (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.scrollContent}
          >
            {summary.providers.map((provider) => (
              <View
                key={provider.id}
                testID={`sidebar-quota-provider:${provider.id}`}
                style={styles.providerChip}
              >
                <Text style={styles.providerName} numberOfLines={1}>
                  {provider.shortName}
                </Text>
                {provider.windows.map((win) => (
                  <View key={win.key} style={styles.windowMetric}>
                    <View
                      style={[
                        styles.dot,
                        { backgroundColor: remainingTone(win.remainingPercent, colors) }
                      ]}
                    />
                    <Text style={styles.windowLabel} numberOfLines={1}>
                      {win.label}
                    </Text>
                    <Text
                      style={[
                        styles.windowPct,
                        { color: remainingTone(win.remainingPercent, colors) }
                      ]}
                      numberOfLines={1}
                    >
                      {win.remainingPercent}%
                    </Text>
                    {win.resetLabel ? (
                      <Text style={styles.resetText} numberOfLines={1}>
                        {win.resetLabel}
                      </Text>
                    ) : null}
                  </View>
                ))}
              </View>
            ))}
          </ScrollView>
        )}
      </Pressable>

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
          <primary.icon size={19} color={colors.textPrimary} strokeWidth={2} />
        </Pressable>
      ) : null}
    </View>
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
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingTop: spacing.sm,
    backgroundColor: colors.bgBase,
    borderTopWidth: 0.5,
    borderTopColor: colors.borderSubtle
  },
  roundButton: {
    width: 40,
    height: 40,
    borderRadius: radii.pill,
    backgroundColor: colors.bgRaised,
    borderWidth: 0.5,
    borderColor: colors.borderSubtle,
    alignItems: 'center',
    justifyContent: 'center'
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
    minHeight: 40,
    borderRadius: radii.pill,
    backgroundColor: colors.bgRaised,
    borderWidth: 0.5,
    borderColor: colors.borderSubtle,
    justifyContent: 'center',
    paddingHorizontal: spacing.sm,
    overflow: 'hidden'
  },
  emptyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6
  },
  emptyText: {
    color: colors.textMuted,
    fontSize: 12,
    fontWeight: '500'
  },
  scrollContent: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 4
  },
  providerChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: radii.pill,
    backgroundColor: colors.bgBase
  },
  providerName: {
    color: colors.textPrimary,
    fontSize: 11,
    fontWeight: '600'
  },
  windowMetric: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3
  },
  dot: {
    width: 6,
    height: 6,
    borderRadius: 3
  },
  windowLabel: {
    color: colors.textSecondary,
    fontSize: 11,
    fontWeight: '500'
  },
  windowPct: {
    fontSize: 11,
    fontWeight: '700',
    fontVariant: ['tabular-nums']
  },
  resetText: {
    color: colors.textMuted,
    fontSize: 10,
    fontVariant: ['tabular-nums']
  }
}))
