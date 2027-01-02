import { ActivityIndicator, Modal, Pressable, ScrollView, Text, View } from 'react-native'
import { Gauge, RefreshCw, X } from 'lucide-react-native'
import { MobileAgentIcon } from '../components/icons/MobileAgentIcon'
import { useMobileTranslation } from '../i18n/use-mobile-translation'
import { useHardwareKeyboardShortcut } from '../platform/keyboard/hardware-keyboard'
import { pressedStyle, radii, spacing, type MobilePalette } from '../theme/mobile-theme'
import { themedStyleSheet, useThemedStyles } from '../theme/themed-styles'
import { useMobileColors } from '../theme/use-mobile-color-scheme'
import type { CompactQuotaSummary } from './compact-host-quota'

function remainingBarColor(percent: number, colors: MobilePalette): string {
  if (percent <= 10) {
    return colors.statusRed
  }
  if (percent <= 20) {
    return colors.statusAmber
  }
  return colors.statusGreen
}

/**
 * Expanded quota detail popover card triggered by tapping the bottom-left quota strip.
 * Shows all providers (Antigravity, Codex, Claude, etc.) with 5h/weekly/sub-model windows,
 * progress bars, reset countdowns, manual refresh, tap-outside close, and Esc dismiss.
 * Strictly privacy-safe: never displays emails, account IDs, or tokens.
 */
export function SidebarQuotaDetailModal({
  visible,
  summary,
  refreshing,
  connected,
  onRefresh,
  onClose
}: {
  visible: boolean
  summary: CompactQuotaSummary
  refreshing: boolean
  connected: boolean
  onRefresh: () => void
  onClose: () => void
}): React.JSX.Element {
  const styles = useThemedStyles(stylesSheet)
  const colors = useMobileColors()
  const t = useMobileTranslation()

  useHardwareKeyboardShortcut('escape', () => onClose(), visible)

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      supportedOrientations={['portrait', 'landscape', 'landscape-left', 'landscape-right']}
      onRequestClose={onClose}
    >
      <View style={styles.backdropWrap} testID="sidebar-quota-detail-modal">
        <Pressable
          testID="sidebar-quota-detail-backdrop"
          accessibilityRole="button"
          accessibilityLabel={t('sidebarQuota.close', 'Close')}
          onPress={onClose}
          style={styles.backdrop}
        />
        <View style={styles.card}>
          <View style={styles.header}>
            <View style={styles.headerTitleGroup}>
              <Gauge size={16} color={colors.textPrimary} strokeWidth={2} />
              <Text style={styles.headerTitle} numberOfLines={1}>
                {t('sidebarQuota.detailTitle', 'Usage & Quota')}
              </Text>
            </View>
            <View style={styles.headerActions}>
              <Pressable
                testID="sidebar-quota-detail-refresh"
                accessibilityRole="button"
                accessibilityLabel={t('sidebarQuota.refresh', 'Refresh quota')}
                disabled={!connected || refreshing}
                onPress={onRefresh}
                style={({ pressed }) => [
                  styles.iconBtn,
                  (!connected || refreshing) && styles.disabled,
                  pressed && pressedStyle
                ]}
              >
                {refreshing ? (
                  <ActivityIndicator size="small" color={colors.textSecondary} />
                ) : (
                  <RefreshCw size={15} color={colors.textSecondary} strokeWidth={2} />
                )}
              </Pressable>
              <Pressable
                testID="sidebar-quota-detail-close"
                accessibilityRole="button"
                accessibilityLabel={t('sidebarQuota.close', 'Close')}
                onPress={onClose}
                style={({ pressed }) => [styles.iconBtn, pressed && pressedStyle]}
              >
                <X size={16} color={colors.textSecondary} strokeWidth={2} />
              </Pressable>
            </View>
          </View>

          {summary.providers.length === 0 ? (
            <View style={styles.emptyBox}>
              <Text style={styles.emptyText}>{t('sidebarQuota.empty', 'No quota data')}</Text>
            </View>
          ) : (
            <ScrollView
              style={styles.scroll}
              contentContainerStyle={styles.scrollContent}
              showsVerticalScrollIndicator={false}
            >
              {summary.providers.map((provider) => (
                <View
                  key={provider.id}
                  testID={`sidebar-quota-detail-provider:${provider.id}`}
                  style={styles.providerSection}
                >
                  <View style={styles.providerHeader}>
                    <MobileAgentIcon agentId={provider.id} size={16} />
                    <Text style={styles.providerTitle} numberOfLines={1}>
                      {provider.displayName}
                    </Text>
                  </View>
                  <View style={styles.windowList}>
                    {provider.windows.map((win) => {
                      const tone = remainingBarColor(win.remainingPercent, colors)
                      return (
                        <View key={win.key} style={styles.windowRow}>
                          <View style={styles.windowTop}>
                            <Text style={styles.windowLabel} numberOfLines={1}>
                              {win.fullLabel}
                            </Text>
                            <View style={styles.windowMeta}>
                              {win.resetLabel ? (
                                <Text style={styles.resetLabel} numberOfLines={1}>
                                  {t('sidebarQuota.resetsIn', 'resets {{time}}', {
                                    time: win.resetLabel
                                  })}
                                </Text>
                              ) : null}
                              <Text style={[styles.pctLabel, { color: tone }]} numberOfLines={1}>
                                {win.remainingPercent}%
                              </Text>
                            </View>
                          </View>
                          <View style={styles.track}>
                            <View
                              style={[
                                styles.fill,
                                { width: `${win.remainingPercent}%`, backgroundColor: tone }
                              ]}
                            />
                          </View>
                        </View>
                      )
                    })}
                  </View>
                </View>
              ))}
            </ScrollView>
          )}
        </View>
      </View>
    </Modal>
  )
}

const stylesSheet = themedStyleSheet((colors) => ({
  backdropWrap: {
    flex: 1,
    justifyContent: 'flex-end',
    alignItems: 'flex-start',
    paddingHorizontal: spacing.md,
    paddingBottom: 68
  },
  backdrop: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(0,0,0,0.28)'
  },
  card: {
    width: '100%',
    maxWidth: 360,
    maxHeight: '72%',
    borderRadius: 16,
    backgroundColor: colors.bgPanel,
    borderWidth: 0.5,
    borderColor: colors.borderSubtle,
    overflow: 'hidden',
    shadowColor: '#000',
    shadowOpacity: 0.18,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 6 },
    elevation: 10
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.md,
    paddingVertical: 11,
    borderBottomWidth: 0.5,
    borderBottomColor: colors.borderSubtle
  },
  headerTitleGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    minWidth: 0,
    flex: 1
  },
  headerTitle: {
    color: colors.textPrimary,
    fontSize: 14,
    fontWeight: '600'
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4
  },
  iconBtn: {
    width: 30,
    height: 30,
    borderRadius: radii.pill,
    alignItems: 'center',
    justifyContent: 'center'
  },
  disabled: {
    opacity: 0.45
  },
  emptyBox: {
    paddingVertical: 28,
    paddingHorizontal: spacing.md,
    alignItems: 'center'
  },
  emptyText: {
    color: colors.textMuted,
    fontSize: 13
  },
  scroll: {
    flexGrow: 0
  },
  scrollContent: {
    padding: spacing.md,
    gap: 14
  },
  providerSection: {
    gap: 8
  },
  providerHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7
  },
  providerTitle: {
    color: colors.textPrimary,
    fontSize: 13,
    fontWeight: '600'
  },
  windowList: {
    gap: 8,
    paddingLeft: 23
  },
  windowRow: {
    gap: 4
  },
  windowTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8
  },
  windowLabel: {
    color: colors.textSecondary,
    fontSize: 12,
    fontWeight: '500',
    flex: 1,
    minWidth: 0
  },
  windowMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    flexShrink: 0
  },
  resetLabel: {
    color: colors.textMuted,
    fontSize: 11,
    fontVariant: ['tabular-nums']
  },
  pctLabel: {
    fontSize: 12,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
    minWidth: 34,
    textAlign: 'right'
  },
  track: {
    height: 5,
    borderRadius: radii.pill,
    backgroundColor: colors.translucentFill,
    overflow: 'hidden'
  },
  fill: {
    height: '100%',
    borderRadius: radii.pill
  }
}))
