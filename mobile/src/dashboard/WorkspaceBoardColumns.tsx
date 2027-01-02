import { useEffect, useState } from 'react'
import { Pressable, ScrollView, Text, View } from 'react-native'
import { ChevronDown, GitBranch } from 'lucide-react-native'
import { useMobileTranslation } from '../i18n/use-mobile-translation'
import { pressedStyle, type MobilePalette } from '../theme/mobile-theme'
import { useThemedStyles } from '../theme/themed-styles'
import { useMobileColors } from '../theme/use-mobile-color-scheme'
import { boardModalStylesSheet } from './board-modal-styles'
import type {
  WorkspaceBoardCard,
  WorkspaceBoardColumn,
  WorkspaceBoardSummary
} from './workspace-board-model'

export function workspaceStatusDotColor(color: string, colors: MobilePalette): string {
  switch (color) {
    case 'conductor-progress':
    case 'blue':
    case 'amber':
    case 'yellow':
      return colors.statusAmber
    case 'conductor-review':
    case 'purple':
    case 'violet':
      return colors.accentBlue
    case 'conductor-done':
    case 'green':
    case 'emerald':
      return colors.statusGreen
    case 'red':
      return colors.statusRed
    default:
      return colors.textMuted
  }
}

function defaultStatusId(board: WorkspaceBoardSummary): string {
  for (const col of board.columns) {
    if (col.cards.length > 0) {
      return col.status.id
    }
  }
  return board.statuses[0]?.id ?? 'todo'
}

/**
 * Workspace board tab content inside the unified dual-tab Board modal:
 * - Wide iPad: side-by-side status columns (Todo / In progress / In review / Done or host custom).
 * - Narrow Split View: segmented status tabs + active column list.
 * - Tap card -> open workspace & close modal; tap status pill -> inline status switcher via `worktree.set`.
 */
export function WorkspaceBoardColumns({
  board,
  isWide,
  onSelectWorkspace,
  onChangeWorkspaceStatus,
  onClose
}: {
  board: WorkspaceBoardSummary
  isWide: boolean
  onSelectWorkspace: (card: WorkspaceBoardCard) => void
  onChangeWorkspaceStatus?: (card: WorkspaceBoardCard, nextStatusId: string) => void
  onClose: () => void
}): React.JSX.Element {
  const styles = useThemedStyles(boardModalStylesSheet)
  const colors = useMobileColors()
  const t = useMobileTranslation()
  const [selectedStatusId, setSelectedStatusId] = useState<string>(() => defaultStatusId(board))
  const [editingCardId, setEditingCardId] = useState<string | null>(null)

  useEffect(() => {
    if (!board.statuses.some((s) => s.id === selectedStatusId)) {
      setSelectedStatusId(defaultStatusId(board))
    }
  }, [board, selectedStatusId])

  const renderCard = (card: WorkspaceBoardCard) => {
    const canEdit = Boolean(card.canEditStatus && onChangeWorkspaceStatus)
    const isEditing = canEdit && editingCardId === card.id
    const dotColor = workspaceStatusDotColor(card.statusColor, colors)
    const subtitleParts = [card.repo, card.branch].filter((v) => v && v !== card.displayName)
    const subtitle = subtitleParts.join(' · ')

    return (
      <View key={card.id} style={[styles.cardItem, card.hasNeedsYou && styles.cardItemAttention]}>
        <Pressable
          testID={`workspace-board-card:${card.worktreeId}`}
          accessibilityRole="button"
          accessibilityLabel={card.displayName}
          onPress={() => {
            onClose()
            onSelectWorkspace(card)
          }}
          style={({ pressed }) => [styles.cardBodyPressable, pressed && pressedStyle]}
        >
          <View style={styles.cardTopRow}>
            <Text style={styles.workspaceName} numberOfLines={1}>
              {card.displayName}
            </Text>
            <View style={styles.cardMetaRight}>
              {card.unread ? (
                <View style={[styles.unreadDot, { backgroundColor: colors.accentBlue }]} />
              ) : null}
              {card.ageLabel ? (
                <Text style={styles.ageLabel} numberOfLines={1}>
                  {card.ageLabel}
                </Text>
              ) : null}
            </View>
          </View>

          {subtitle ? (
            <View style={styles.subtitleRow}>
              <GitBranch size={11} color={colors.textMuted} strokeWidth={2} />
              <Text style={styles.subtitleText} numberOfLines={1}>
                {subtitle}
              </Text>
            </View>
          ) : null}

          {card.activeSummary ? (
            <Text
              style={[
                styles.activeSummary,
                card.hasNeedsYou && { color: colors.statusAmber },
                !card.hasNeedsYou && card.hasWorking && { color: colors.accentBlue }
              ]}
              numberOfLines={1}
            >
              {card.activeSummary}
            </Text>
          ) : null}
        </Pressable>

        <View style={styles.cardFooter}>
          {canEdit ? (
            <Pressable
              testID={`workspace-board-status-trigger:${card.worktreeId}`}
              accessibilityRole="button"
              accessibilityLabel={`${t('agentDashboard.changeStatus', 'Change status')}: ${card.statusLabel}`}
              onPress={(event) => {
                event.stopPropagation?.()
                setEditingCardId((prev) => (prev === card.id ? null : card.id))
              }}
              style={({ pressed }) => [styles.statusPill, pressed && pressedStyle]}
            >
              <View style={[styles.statusDot, { backgroundColor: dotColor }]} />
              <Text style={styles.statusPillText} numberOfLines={1}>
                {card.statusLabel}
              </Text>
              <ChevronDown size={11} color={colors.textMuted} strokeWidth={2} />
            </Pressable>
          ) : (
            <View style={styles.statusPillReadOnly}>
              <View style={[styles.statusDot, { backgroundColor: dotColor }]} />
              <Text style={styles.statusPillText} numberOfLines={1}>
                {card.statusLabel}
              </Text>
            </View>
          )}
        </View>

        {isEditing ? (
          <View
            testID={`workspace-board-status-menu:${card.worktreeId}`}
            style={styles.statusMenuRow}
          >
            {board.statuses.map((opt) => {
              const selected = opt.id === card.statusId
              return (
                <Pressable
                  key={opt.id}
                  testID={`workspace-board-status-option:${card.worktreeId}:${opt.id}`}
                  accessibilityRole="button"
                  onPress={(event) => {
                    event.stopPropagation?.()
                    setEditingCardId(null)
                    if (!selected) {
                      onChangeWorkspaceStatus?.(card, opt.id)
                    }
                  }}
                  style={({ pressed }) => [
                    styles.statusOptionChip,
                    selected && styles.statusOptionChipActive,
                    pressed && pressedStyle
                  ]}
                >
                  <View
                    style={[
                      styles.statusDot,
                      { backgroundColor: workspaceStatusDotColor(opt.color, colors) }
                    ]}
                  />
                  <Text
                    style={[styles.statusOptionText, selected && styles.statusOptionTextActive]}
                    numberOfLines={1}
                  >
                    {opt.label}
                  </Text>
                </Pressable>
              )
            })}
          </View>
        ) : null}
      </View>
    )
  }

  const renderColumn = (col: WorkspaceBoardColumn) => (
    <View
      key={col.status.id}
      testID={`workspace-board-column:${col.status.id}`}
      style={[styles.column, isWide ? styles.columnWide : styles.columnNarrow]}
    >
      <View style={styles.columnHeader}>
        <View
          style={[
            styles.columnDot,
            { backgroundColor: workspaceStatusDotColor(col.status.color, colors) }
          ]}
        />
        <Text style={styles.columnTitle} numberOfLines={1}>
          {col.status.label}
        </Text>
        <View style={styles.countPill}>
          <Text testID={`workspace-board-count:${col.status.id}`} style={styles.countText}>
            {col.cards.length}
          </Text>
        </View>
      </View>
      <ScrollView
        style={styles.columnScroll}
        contentContainerStyle={styles.columnScrollContent}
        showsVerticalScrollIndicator={false}
      >
        {col.cards.length === 0 ? (
          <Text style={styles.bucketEmptyText}>{t('agentDashboard.bucketEmpty', 'None')}</Text>
        ) : (
          col.cards.map(renderCard)
        )}
      </ScrollView>
    </View>
  )

  if (isWide) {
    return (
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.wideBoardContent}
        style={styles.wideBoardScroll}
      >
        {board.columns.map(renderColumn)}
      </ScrollView>
    )
  }

  const activeCol =
    board.columns.find((col) => col.status.id === selectedStatusId) ?? board.columns[0]

  return (
    <View style={styles.narrowWrap}>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.segmentRow}
        style={styles.segmentScroll}
      >
        {board.columns.map((col) => {
          const active = col.status.id === activeCol?.status.id
          return (
            <Pressable
              key={col.status.id}
              testID={`workspace-board-tab:${col.status.id}`}
              accessibilityRole="tab"
              accessibilityState={{ selected: active }}
              onPress={() => setSelectedStatusId(col.status.id)}
              style={[styles.segmentTab, active && styles.segmentTabActive]}
            >
              <View
                style={[
                  styles.statusDot,
                  { backgroundColor: workspaceStatusDotColor(col.status.color, colors) }
                ]}
              />
              <Text
                style={[styles.segmentLabel, active && styles.segmentLabelActive]}
                numberOfLines={1}
              >
                {col.status.label}
              </Text>
              <Text style={styles.segmentCount}>{col.cards.length}</Text>
            </Pressable>
          )
        })}
      </ScrollView>
      <View style={styles.narrowBody}>{activeCol ? renderColumn(activeCol) : null}</View>
    </View>
  )
}
