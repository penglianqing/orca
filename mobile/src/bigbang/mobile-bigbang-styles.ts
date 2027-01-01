import { StyleSheet } from 'react-native'

export type BigBangPalette = {
  readonly backdrop: string
  readonly surface: string
  readonly previewBg: string
  readonly border: string
  readonly title: string
  readonly text: string
  readonly muted: string
  readonly chipBg: string
  readonly chipBorder: string
  readonly chipText: string
  readonly chipSelectedBg: string
  readonly chipSelectedBorder: string
  readonly chipSelectedText: string
  readonly actionBg: string
  readonly actionText: string
  readonly copyBg: string
  readonly copyText: string
  readonly badgeBg: string
  readonly badgeText: string
  readonly toastBg: string
  readonly toastText: string
}

export function getBigBangPalette(colorScheme: 'light' | 'dark'): BigBangPalette {
  if (colorScheme === 'light') {
    return {
      backdrop: 'rgba(15, 23, 42, 0.45)',
      surface: '#FFFFFF',
      previewBg: '#F4F6F9',
      border: 'rgba(15, 23, 42, 0.12)',
      title: '#0F172A',
      text: '#1E293B',
      muted: '#64748B',
      chipBg: '#EEF2F6',
      chipBorder: '#D5DCE5',
      chipText: '#0F172A',
      chipSelectedBg: '#2F81F7',
      chipSelectedBorder: '#1D6CE0',
      chipSelectedText: '#FFFFFF',
      actionBg: '#EEF2F6',
      actionText: '#1E293B',
      copyBg: '#2F81F7',
      copyText: '#FFFFFF',
      badgeBg: 'rgba(47, 129, 247, 0.14)',
      badgeText: '#1D6CE0',
      toastBg: '#16A34A',
      toastText: '#FFFFFF'
    }
  }
  return {
    backdrop: 'rgba(0, 0, 0, 0.66)',
    surface: '#14171D',
    previewBg: '#1B1F27',
    border: 'rgba(255, 255, 255, 0.11)',
    title: '#F0F6FC',
    text: '#E6EDF3',
    muted: '#8B949E',
    chipBg: '#232730',
    chipBorder: '#343A46',
    chipText: '#E6EDF3',
    chipSelectedBg: '#2F81F7',
    chipSelectedBorder: '#58A6FF',
    chipSelectedText: '#FFFFFF',
    actionBg: '#232730',
    actionText: '#E6EDF3',
    copyBg: '#2F81F7',
    copyText: '#FFFFFF',
    badgeBg: 'rgba(47, 129, 247, 0.22)',
    badgeText: '#79C0FF',
    toastBg: '#238636',
    toastText: '#FFFFFF'
  }
}

export const bigBangModalStyles = StyleSheet.create({
  gestureRoot: { flex: 1 },
  overlay: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  card: {
    borderRadius: 20,
    borderWidth: 1,
    overflow: 'hidden',
    flexShrink: 1,
    shadowColor: '#000000',
    shadowOpacity: 0.35,
    shadowRadius: 24,
    shadowOffset: { width: 0, height: 10 },
    elevation: 16
  },
  headerSection: {
    paddingHorizontal: 18,
    paddingTop: 14,
    paddingBottom: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 10
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10
  },
  titleLeft: { flexDirection: 'row', alignItems: 'center', gap: 8, flexShrink: 1 },
  title: { fontSize: 17, fontWeight: '700' },
  countBadge: { paddingHorizontal: 9, paddingVertical: 3, borderRadius: 999 },
  countBadgeText: { fontSize: 12, fontWeight: '600' },
  closeButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center'
  },
  previewBox: {
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    minHeight: 54,
    maxHeight: 112
  },
  previewContent: { paddingHorizontal: 12, paddingVertical: 10 },
  previewText: { fontSize: 14, lineHeight: 20 },
  previewPlaceholder: { fontSize: 14, lineHeight: 20 },
  canvasScroll: { flexGrow: 0, flexShrink: 1 },
  canvasContent: { paddingHorizontal: 18, paddingVertical: 16 },
  canvasInner: { gap: 14 },
  paragraphRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    minHeight: 34,
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 9,
    borderWidth: 1,
    justifyContent: 'center',
    alignItems: 'center'
  },
  chipPressed: { opacity: 0.78 },
  chipText: { fontSize: 15, lineHeight: 20 },
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    paddingVertical: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
    gap: 10
  },
  footerSecondaryGroup: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  secondaryButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    minHeight: 40,
    paddingHorizontal: 14,
    borderRadius: 11,
    borderWidth: StyleSheet.hairlineWidth
  },
  secondaryButtonText: { fontSize: 14, fontWeight: '600' },
  copyButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    minHeight: 40,
    paddingHorizontal: 20,
    borderRadius: 11
  },
  copyButtonText: { fontSize: 14, fontWeight: '700' },
  disabledButton: { opacity: 0.42 },
  pressed: { opacity: 0.72 },
  toastBanner: {
    position: 'absolute',
    bottom: 68,
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 999,
    shadowColor: '#000000',
    shadowOpacity: 0.25,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 }
  },
  toastText: { fontSize: 13, fontWeight: '700' }
})
