import { radii, spacing } from '../theme/mobile-theme'
import { themedStyleSheet } from '../theme/themed-styles'

export const boardModalStylesSheet = themedStyleSheet((colors) => ({
  backdropWrap: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: spacing.md,
    paddingVertical: 28
  },
  backdrop: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(0,0,0,0.34)'
  },
  sheet: {
    borderRadius: 16,
    backgroundColor: colors.bgPanel,
    borderWidth: 0.5,
    borderColor: colors.borderSubtle,
    overflow: 'hidden',
    shadowColor: '#000',
    shadowOpacity: 0.22,
    shadowRadius: 20,
    shadowOffset: { width: 0, height: 8 },
    elevation: 12
  },
  sheetWide: {
    width: '96%',
    maxWidth: 1020,
    height: '78%',
    maxHeight: 660
  },
  sheetNarrow: {
    width: '100%',
    maxWidth: 520,
    height: '80%',
    maxHeight: 620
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
    gap: 8,
    minWidth: 0,
    flex: 1
  },
  boardTabsWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    padding: 3,
    borderRadius: 10,
    backgroundColor: colors.translucentFill,
    flexShrink: 1
  },
  boardTab: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 8
  },
  boardTabActive: {
    backgroundColor: colors.bgRaised
  },
  boardTabText: {
    color: colors.textSecondary,
    fontSize: 13,
    fontWeight: '500'
  },
  boardTabTextActive: {
    color: colors.textPrimary,
    fontWeight: '600'
  },
  headerTitle: {
    color: colors.textPrimary,
    fontSize: 15,
    fontWeight: '600'
  },
  totalPill: {
    paddingHorizontal: 7,
    paddingVertical: 1,
    borderRadius: radii.pill,
    backgroundColor: colors.translucentFill
  },
  totalText: {
    color: colors.textSecondary,
    fontSize: 11.5,
    fontWeight: '600',
    fontVariant: ['tabular-nums']
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4
  },
  iconBtn: {
    width: 32,
    height: 32,
    borderRadius: radii.pill,
    alignItems: 'center',
    justifyContent: 'center'
  },
  disabled: {
    opacity: 0.45
  },
  narrowWrap: {
    flex: 1
  },
  segmentScroll: {
    flexGrow: 0,
    borderBottomWidth: 0.5,
    borderBottomColor: colors.borderSubtle
  },
  segmentRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: spacing.sm,
    paddingVertical: 8
  },
  segmentRowBordered: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: spacing.sm,
    paddingVertical: 8,
    borderBottomWidth: 0.5,
    borderBottomColor: colors.borderSubtle
  },
  segmentTab: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingVertical: 6,
    paddingHorizontal: 8,
    borderRadius: 10,
    backgroundColor: colors.translucentFill
  },
  segmentTabFlex: {
    flex: 1,
    minWidth: 0
  },
  segmentTabActive: {
    backgroundColor: colors.bgRaised,
    borderWidth: 0.5,
    borderColor: colors.borderSubtle
  },
  segmentDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    flexShrink: 0
  },
  segmentLabel: {
    color: colors.textSecondary,
    fontSize: 11.5,
    fontWeight: '500',
    flexShrink: 1
  },
  segmentLabelActive: {
    color: colors.textPrimary,
    fontWeight: '600'
  },
  segmentCount: {
    color: colors.textMuted,
    fontSize: 11,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
    flexShrink: 0
  },
  wideBoardScroll: {
    flex: 1
  },
  wideBoardContent: {
    flexGrow: 1,
    flexDirection: 'row',
    padding: spacing.sm,
    gap: spacing.sm
  },
  narrowBody: {
    flex: 1,
    padding: spacing.sm
  },
  column: {
    borderRadius: 12,
    backgroundColor: colors.bgBase,
    borderWidth: 0.5,
    borderColor: colors.borderSubtle,
    overflow: 'hidden'
  },
  columnWide: {
    flex: 1,
    minWidth: 215
  },
  columnNarrow: {
    flex: 1
  },
  columnHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderBottomWidth: 0.5,
    borderBottomColor: colors.borderSubtle
  },
  columnDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
    flexShrink: 0
  },
  columnTitle: {
    color: colors.textSecondary,
    fontSize: 12,
    fontWeight: '600',
    flex: 1
  },
  countPill: {
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: radii.pill,
    backgroundColor: colors.translucentFill
  },
  countText: {
    color: colors.textMuted,
    fontSize: 11,
    fontWeight: '600',
    fontVariant: ['tabular-nums']
  },
  columnScroll: {
    flex: 1
  },
  columnScrollContent: {
    padding: 8,
    gap: 7
  },
  bucketEmptyText: {
    color: colors.textMuted,
    fontSize: 12,
    paddingVertical: 12,
    textAlign: 'center'
  },
  cardItem: {
    borderRadius: 10,
    padding: 9,
    gap: 5,
    backgroundColor: colors.bgRaised,
    borderWidth: 0.5,
    borderColor: colors.borderSubtle
  },
  cardItemFailed: {
    borderColor: colors.statusRed
  },
  cardItemAttention: {
    borderColor: colors.statusAmber
  },
  cardBodyPressable: {
    gap: 4
  },
  cardTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6
  },
  workspaceName: {
    color: colors.textPrimary,
    fontSize: 12.5,
    fontWeight: '600',
    flex: 1,
    minWidth: 0
  },
  cardMetaRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    flexShrink: 0
  },
  unreadDot: {
    width: 6,
    height: 6,
    borderRadius: 3
  },
  ageLabel: {
    color: colors.textMuted,
    fontSize: 11,
    fontVariant: ['tabular-nums']
  },
  cardTitle: {
    color: colors.textSecondary,
    fontSize: 12,
    lineHeight: 16
  },
  cardStatus: {
    color: colors.textMuted,
    fontSize: 11
  },
  badgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 2
  },
  failedBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: radii.pill,
    backgroundColor: 'rgba(255,59,48,0.14)'
  },
  failedBadgeText: {
    color: colors.statusRed,
    fontSize: 10.5,
    fontWeight: '700'
  },
  needsYouBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: radii.pill,
    backgroundColor: 'rgba(255,159,10,0.16)'
  },
  needsYouBadgeText: {
    color: colors.statusAmber,
    fontSize: 10.5,
    fontWeight: '700'
  },
  subtitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4
  },
  subtitleText: {
    color: colors.textMuted,
    fontSize: 11,
    flex: 1,
    minWidth: 0
  },
  activeSummary: {
    color: colors.textSecondary,
    fontSize: 11,
    fontWeight: '500'
  },
  cardFooter: {
    flexDirection: 'row',
    alignItems: 'center'
  },
  statusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: radii.pill,
    backgroundColor: colors.translucentFill
  },
  statusPillReadOnly: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: radii.pill,
    opacity: 0.72
  },
  statusDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    flexShrink: 0
  },
  statusPillText: {
    color: colors.textSecondary,
    fontSize: 11,
    fontWeight: '500'
  },
  statusMenuRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 5,
    paddingTop: 4,
    borderTopWidth: 0.5,
    borderTopColor: colors.borderSubtle
  },
  statusOptionChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 7,
    paddingVertical: 4,
    borderRadius: radii.pill,
    backgroundColor: colors.bgBase,
    borderWidth: 0.5,
    borderColor: colors.borderSubtle
  },
  statusOptionChipActive: {
    borderColor: colors.accentBlue,
    backgroundColor: colors.translucentFill
  },
  statusOptionText: {
    color: colors.textSecondary,
    fontSize: 11,
    fontWeight: '500'
  },
  statusOptionTextActive: {
    color: colors.textPrimary,
    fontWeight: '600'
  }
}))
