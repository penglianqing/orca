import { useEffect, useState } from 'react'
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  Text,
  View,
  useWindowDimensions
} from 'react-native'
import { AlertTriangle, Kanban, LayoutDashboard, RefreshCw, X } from 'lucide-react-native'
import { useMobileTranslation } from '../i18n/use-mobile-translation'
import { useHardwareKeyboardShortcut } from '../platform/keyboard/hardware-keyboard'
import { pressedStyle, type MobilePalette } from '../theme/mobile-theme'
import { useThemedStyles } from '../theme/themed-styles'
import { useMobileColors } from '../theme/use-mobile-color-scheme'
import {
  AGENT_DASHBOARD_BUCKETS,
  agentDashboardBucketLabel,
  type AgentDashboardBucket,
  type AgentDashboardCard,
  type AgentDashboardSummary
} from './agent-dashboard-model'
import { boardModalStylesSheet } from './board-modal-styles'
import type { WorkspaceBoardCard, WorkspaceBoardSummary } from './workspace-board-model'
import { WorkspaceBoardColumns } from './WorkspaceBoardColumns'

export type BoardModalTab = 'agents' | 'workspaces'

function bucketDotColor(bucket: AgentDashboardBucket, colors: MobilePalette): string {
  switch (bucket) {
    case 'needs-you':
      return colors.statusAmber
    case 'working':
      return colors.accentBlue
    case 'done':
      return colors.statusGreen
    case 'idle':
      return colors.textMuted
  }
}

function defaultActiveBucket(summary: AgentDashboardSummary): AgentDashboardBucket {
  for (const bucket of AGENT_DASHBOARD_BUCKETS) {
    if (summary.counts[bucket] > 0) {
      return bucket
    }
  }
  return 'needs-you'
}

/**
 * Unified dual-tab Board modal (`Agents | Workspace board`):
 * - Tab 1 (Agents): 4 real-time columns (`Needs you / Working / Done / Idle`).
 * - Tab 2 (Workspace board): status columns (`Todo / In progress / In review / Done` or host custom)
 *   with inline `worktree.set` status switcher & card jump.
 */
export function AgentDashboardModal({
  visible,
  summary,
  workspaceBoard,
  refreshing,
  connected,
  onRefresh,
  onSelectCard,
  onSelectWorkspace,
  onChangeWorkspaceStatus,
  onClose
}: {
  visible: boolean
  summary: AgentDashboardSummary
  workspaceBoard?: WorkspaceBoardSummary
  refreshing: boolean
  connected: boolean
  onRefresh?: () => void
  onSelectCard: (card: AgentDashboardCard) => void
  onSelectWorkspace?: (card: WorkspaceBoardCard) => void
  onChangeWorkspaceStatus?: (card: WorkspaceBoardCard, nextStatusId: string) => void
  onClose: () => void
}): React.JSX.Element {
  const styles = useThemedStyles(boardModalStylesSheet)
  const colors = useMobileColors()
  const t = useMobileTranslation()
  const { width } = useWindowDimensions()
  const isWide = width >= 700
  const [activeTab, setActiveTab] = useState<BoardModalTab>('agents')
  const [selectedBucket, setSelectedBucket] = useState<AgentDashboardBucket>(() =>
    defaultActiveBucket(summary)
  )

  useEffect(() => {
    if (visible) {
      setSelectedBucket(defaultActiveBucket(summary))
    }
  }, [visible])

  useHardwareKeyboardShortcut('escape', () => onClose(), visible)
  const hasWorkspaceBoard = Boolean(workspaceBoard && onSelectWorkspace)

  const renderCard = (card: AgentDashboardCard) => (
    <Pressable
      key={card.id}
      testID={`agent-dashboard-card:${card.id}`}
      accessibilityRole="button"
      accessibilityLabel={`${card.workspaceName}, ${card.title}`}
      onPress={() => {
        onClose()
        onSelectCard(card)
      }}
      style={({ pressed }) => [
        styles.cardItem,
        card.isFailed && styles.cardItemFailed,
        card.itemKind === 'bot-item' && styles.cardItemAttention,
        pressed && pressedStyle
      ]}
    >
      <View style={styles.cardTopRow}>
        <Text style={styles.workspaceName} numberOfLines={1}>
          {card.workspaceName}
        </Text>
        <View style={styles.cardMetaRight}>
          {card.unread ? (
            <View
              testID={`agent-dashboard-unread:${card.id}`}
              style={[styles.unreadDot, { backgroundColor: colors.accentBlue }]}
            />
          ) : null}
          {card.ageLabel ? (
            <Text style={styles.ageLabel} numberOfLines={1}>
              {card.ageLabel}
            </Text>
          ) : null}
        </View>
      </View>

      <Text style={styles.cardTitle} numberOfLines={2}>
        {card.title}
      </Text>

      {card.statusText && card.statusText !== card.title ? (
        <Text style={styles.cardStatus} numberOfLines={1}>
          {card.statusText}
        </Text>
      ) : null}

      {card.isFailed ? (
        <View style={styles.badgeRow}>
          <View testID={`agent-dashboard-failed:${card.id}`} style={styles.failedBadge}>
            <AlertTriangle size={11} color={colors.statusRed} strokeWidth={2.2} />
            <Text style={styles.failedBadgeText}>{t('agentDashboard.failedBadge', 'Failed')}</Text>
          </View>
        </View>
      ) : card.itemKind === 'bot-item' ? (
        <View style={styles.badgeRow}>
          <View testID={`agent-dashboard-bot-item:${card.id}`} style={styles.needsYouBadge}>
            <Text style={styles.needsYouBadgeText}>
              {t('agentDashboard.buckets.needsYou', 'Needs you')}
            </Text>
          </View>
        </View>
      ) : null}
    </Pressable>
  )

  const renderColumn = (bucket: AgentDashboardBucket, cards: readonly AgentDashboardCard[]) => (
    <View
      key={bucket}
      testID={`agent-dashboard-column:${bucket}`}
      style={[styles.column, isWide ? styles.columnWide : styles.columnNarrow]}
    >
      <View style={styles.columnHeader}>
        <View style={[styles.columnDot, { backgroundColor: bucketDotColor(bucket, colors) }]} />
        <Text style={styles.columnTitle} numberOfLines={1}>
          {agentDashboardBucketLabel(bucket, t)}
        </Text>
        <View style={styles.countPill}>
          <Text testID={`agent-dashboard-count:${bucket}`} style={styles.countText}>
            {cards.length}
          </Text>
        </View>
      </View>
      <ScrollView
        style={styles.columnScroll}
        contentContainerStyle={styles.columnScrollContent}
        showsVerticalScrollIndicator={false}
      >
        {cards.length === 0 ? (
          <Text style={styles.bucketEmptyText}>{t('agentDashboard.bucketEmpty', 'None')}</Text>
        ) : (
          cards.map(renderCard)
        )}
      </ScrollView>
    </View>
  )

  const activeColumn =
    summary.columns.find((col) => col.bucket === selectedBucket) ?? summary.columns[0]

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      supportedOrientations={['portrait', 'landscape', 'landscape-left', 'landscape-right']}
      onRequestClose={onClose}
    >
      <View style={styles.backdropWrap} testID="agent-dashboard-modal">
        <Pressable
          testID="agent-dashboard-backdrop"
          accessibilityRole="button"
          accessibilityLabel={t('agentDashboard.close', 'Close')}
          onPress={onClose}
          style={styles.backdrop}
        />
        <View style={[styles.sheet, isWide ? styles.sheetWide : styles.sheetNarrow]}>
          <View style={styles.header}>
            {hasWorkspaceBoard && workspaceBoard ? (
              <View style={styles.boardTabsWrap} testID="board-modal-segmented-tabs">
                <Pressable
                  testID="board-modal-tab:agents"
                  accessibilityRole="tab"
                  accessibilityState={{ selected: activeTab === 'agents' }}
                  onPress={() => setActiveTab('agents')}
                  style={[styles.boardTab, activeTab === 'agents' && styles.boardTabActive]}
                >
                  <LayoutDashboard
                    size={14}
                    color={activeTab === 'agents' ? colors.textPrimary : colors.textSecondary}
                    strokeWidth={2}
                  />
                  <Text
                    style={[
                      styles.boardTabText,
                      activeTab === 'agents' && styles.boardTabTextActive
                    ]}
                    numberOfLines={1}
                  >
                    {t('agentDashboard.tabs.agents', 'Agents')}
                  </Text>
                  <View style={styles.totalPill}>
                    <Text style={styles.totalText}>{summary.totalCount}</Text>
                  </View>
                </Pressable>
                <Pressable
                  testID="board-modal-tab:workspaces"
                  accessibilityRole="tab"
                  accessibilityState={{ selected: activeTab === 'workspaces' }}
                  onPress={() => setActiveTab('workspaces')}
                  style={[styles.boardTab, activeTab === 'workspaces' && styles.boardTabActive]}
                >
                  <Kanban
                    size={14}
                    color={activeTab === 'workspaces' ? colors.textPrimary : colors.textSecondary}
                    strokeWidth={2}
                  />
                  <Text
                    style={[
                      styles.boardTabText,
                      activeTab === 'workspaces' && styles.boardTabTextActive
                    ]}
                    numberOfLines={1}
                  >
                    {t('agentDashboard.tabs.workspaces', 'Workspace board')}
                  </Text>
                  <View style={styles.totalPill}>
                    <Text style={styles.totalText}>{workspaceBoard.totalCount}</Text>
                  </View>
                </Pressable>
              </View>
            ) : (
              <View style={styles.headerTitleGroup}>
                <LayoutDashboard size={17} color={colors.textPrimary} strokeWidth={2} />
                <Text style={styles.headerTitle} numberOfLines={1}>
                  {t('agentDashboard.title', 'Agent Dashboard')}
                </Text>
                <View style={styles.totalPill}>
                  <Text style={styles.totalText}>{summary.totalCount}</Text>
                </View>
              </View>
            )}
            <View style={styles.headerActions}>
              {onRefresh ? (
                <Pressable
                  testID="agent-dashboard-refresh"
                  accessibilityRole="button"
                  accessibilityLabel={t('agentDashboard.refresh', 'Refresh')}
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
              ) : null}
              <Pressable
                testID="agent-dashboard-close"
                accessibilityRole="button"
                accessibilityLabel={t('agentDashboard.close', 'Close')}
                onPress={onClose}
                style={({ pressed }) => [styles.iconBtn, pressed && pressedStyle]}
              >
                <X size={16} color={colors.textSecondary} strokeWidth={2} />
              </Pressable>
            </View>
          </View>

          {activeTab === 'workspaces' && workspaceBoard && onSelectWorkspace ? (
            <WorkspaceBoardColumns
              board={workspaceBoard}
              isWide={isWide}
              onSelectWorkspace={onSelectWorkspace}
              onChangeWorkspaceStatus={onChangeWorkspaceStatus}
              onClose={onClose}
            />
          ) : (
            <>
              {!isWide ? (
                <View style={styles.segmentRowBordered}>
                  {summary.columns.map((col) => {
                    const active = col.bucket === selectedBucket
                    return (
                      <Pressable
                        key={col.bucket}
                        testID={`agent-dashboard-tab:${col.bucket}`}
                        accessibilityRole="tab"
                        accessibilityState={{ selected: active }}
                        onPress={() => setSelectedBucket(col.bucket)}
                        style={[
                          styles.segmentTab,
                          styles.segmentTabFlex,
                          active && styles.segmentTabActive
                        ]}
                      >
                        <View
                          style={[
                            styles.segmentDot,
                            { backgroundColor: bucketDotColor(col.bucket, colors) }
                          ]}
                        />
                        <Text
                          style={[styles.segmentLabel, active && styles.segmentLabelActive]}
                          numberOfLines={1}
                        >
                          {agentDashboardBucketLabel(col.bucket, t)}
                        </Text>
                        <Text style={styles.segmentCount}>{col.cards.length}</Text>
                      </Pressable>
                    )
                  })}
                </View>
              ) : null}

              {isWide ? (
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.wideBoardContent}
                  style={styles.wideBoardScroll}
                >
                  {summary.columns.map((col) => renderColumn(col.bucket, col.cards))}
                </ScrollView>
              ) : activeColumn ? (
                <View style={styles.narrowBody}>
                  {renderColumn(activeColumn.bucket, activeColumn.cards)}
                </View>
              ) : null}
            </>
          )}
        </View>
      </View>
    </Modal>
  )
}
