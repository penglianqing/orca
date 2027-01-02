import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Alert,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View
} from 'react-native'
import * as Clipboard from 'expo-clipboard'
import { Gesture, GestureDetector, GestureHandlerRootView } from 'react-native-gesture-handler'
import { Check, CheckCheck, Copy, Sparkles, Trash2, X } from 'lucide-react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useMobileTranslation } from '../i18n/use-mobile-translation'
import { useBackClaim } from '../navigation/use-back-claim'
import { useClipboardWriter } from '../platform/clipboard/clipboard'
import { triggerError, triggerSelection } from '../platform/haptics/haptics'
import {
  dispatchHardwareKeyboardShortcut,
  useHardwareKeyboardShortcut
} from '../platform/keyboard/hardware-keyboard'
import { useMobileColorScheme } from '../theme/use-mobile-color-scheme'
import {
  applyBigBangDragSelection,
  assembleBigBangSelection,
  flattenBigBangTokenIds,
  hitTestBigBangChip,
  selectAllBigBangTokens,
  toggleBigBangToken,
  type ChipLayoutRect
} from './bigbang-selection'
import { tokenizeForBigBang } from './bigbang-tokenizer'
import { bigBangModalStyles as styles, getBigBangPalette } from './mobile-bigbang-styles'

export { hitTestBigBangChip, type ChipLayoutRect }

type DragSession = {
  readonly anchorId: string
  readonly mode: 'select' | 'deselect'
  readonly baseline: ReadonlySet<string>
  lastHitId: string
}

export type MobileBigBangModalProps = {
  readonly visible: boolean
  readonly text: string
  readonly onClose: () => void
  readonly onCopied?: (copiedText: string) => void
}

const COPY_DISMISS_DELAY_MS = 450

export function MobileBigBangModal({
  visible,
  text,
  onClose,
  onCopied
}: MobileBigBangModalProps): React.JSX.Element | null {
  const t = useMobileTranslation()
  const clipboard = useClipboardWriter()
  const colorScheme = useMobileColorScheme()
  const insets = useSafeAreaInsets()
  const windowDimensions = useWindowDimensions()

  const palette = useMemo(() => getBigBangPalette(colorScheme), [colorScheme])
  const paragraphs = useMemo(() => (visible ? tokenizeForBigBang(text) : []), [visible, text])
  const orderedIds = useMemo(() => flattenBigBangTokenIds(paragraphs), [paragraphs])

  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set())
  const [dragging, setDragging] = useState(false)
  const [copiedToast, setCopiedToast] = useState(false)

  useHardwareKeyboardShortcut(
    'escape',
    () => {
      onClose()
      // Restore focus to the chat composer right after dismissing Big Bang.
      setTimeout(() => dispatchHardwareKeyboardShortcut('focusComposer'), 60)
    },
    visible
  )

  const selectedIdsRef = useRef(selectedIds)
  selectedIdsRef.current = selectedIds
  const paragraphOriginsRef = useRef(new Map<string, { x: number; y: number }>())
  const localChipRectsRef = useRef(new Map<string, { paragraphId: string; rect: ChipLayoutRect }>())
  const absoluteChipRectsRef = useRef(new Map<string, ChipLayoutRect>())
  const dragSessionRef = useRef<DragSession | null>(null)
  const dismissTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const clearDismissTimer = useCallback(() => {
    if (dismissTimerRef.current !== null) {
      clearTimeout(dismissTimerRef.current)
      dismissTimerRef.current = null
    }
  }, [])

  useEffect(() => {
    clearDismissTimer()
    setSelectedIds(new Set())
    setDragging(false)
    setCopiedToast(false)
    dragSessionRef.current = null
    paragraphOriginsRef.current.clear()
    localChipRectsRef.current.clear()
    absoluteChipRectsRef.current.clear()
    return clearDismissTimer
  }, [visible, text, clearDismissTimer])

  useBackClaim(() => {
    if (!visible) {
      return false
    }
    onClose()
    return true
  })

  const syncAbsoluteRectsForParagraph = useCallback((paragraphId: string) => {
    const origin = paragraphOriginsRef.current.get(paragraphId)
    if (!origin) {
      return
    }
    for (const [tokenId, entry] of localChipRectsRef.current) {
      if (entry.paragraphId === paragraphId) {
        absoluteChipRectsRef.current.set(tokenId, {
          x: origin.x + entry.rect.x,
          y: origin.y + entry.rect.y,
          width: entry.rect.width,
          height: entry.rect.height
        })
      }
    }
  }, [])

  const handleParagraphLayout = useCallback(
    (paragraphId: string, x: number, y: number) => {
      paragraphOriginsRef.current.set(paragraphId, { x, y })
      syncAbsoluteRectsForParagraph(paragraphId)
    },
    [syncAbsoluteRectsForParagraph]
  )

  const handleChipLayout = useCallback(
    (paragraphId: string, tokenId: string, rect: ChipLayoutRect) => {
      localChipRectsRef.current.set(tokenId, { paragraphId, rect })
      const origin = paragraphOriginsRef.current.get(paragraphId)
      if (origin) {
        absoluteChipRectsRef.current.set(tokenId, {
          x: origin.x + rect.x,
          y: origin.y + rect.y,
          width: rect.width,
          height: rect.height
        })
      }
    },
    []
  )

  const handleToggleChip = useCallback((tokenId: string) => {
    triggerSelection()
    setSelectedIds((prev) => toggleBigBangToken(prev, tokenId))
  }, [])

  const beginDragAt = useCallback(
    (x: number, y: number) => {
      const hitId = hitTestBigBangChip(absoluteChipRectsRef.current, x, y)
      if (!hitId) {
        return
      }
      const baseline = new Set(selectedIdsRef.current)
      const mode: 'select' | 'deselect' = baseline.has(hitId) ? 'deselect' : 'select'
      dragSessionRef.current = { anchorId: hitId, mode, baseline, lastHitId: hitId }
      setDragging(true)
      triggerSelection()
      setSelectedIds(applyBigBangDragSelection(orderedIds, baseline, hitId, hitId, mode))
    },
    [orderedIds]
  )

  const updateDragAt = useCallback(
    (x: number, y: number) => {
      const session = dragSessionRef.current
      if (!session) {
        beginDragAt(x, y)
        return
      }
      const hitId = hitTestBigBangChip(absoluteChipRectsRef.current, x, y)
      if (!hitId || hitId === session.lastHitId) {
        return
      }
      session.lastHitId = hitId
      setSelectedIds(
        applyBigBangDragSelection(
          orderedIds,
          session.baseline,
          session.anchorId,
          hitId,
          session.mode
        )
      )
    },
    [beginDragAt, orderedIds]
  )

  const endDrag = useCallback(() => {
    dragSessionRef.current = null
    setDragging(false)
  }, [])

  // Support both immediate horizontal sweep across words AND short-hold (120ms) multi-row drag,
  // while leaving fast vertical flicks free for ScrollView scrolling.
  const sweepGesture = useMemo(() => {
    const horizontalSweep = Gesture.Pan()
      .runOnJS(true)
      .activeOffsetX([-8, 8])
      .failOffsetY([-18, 18])
      .onStart((e) => beginDragAt(e.x, e.y))
      .onUpdate((e) => updateDragAt(e.x, e.y))
      .onFinalize(endDrag)

    const holdDragSweep = Gesture.Pan()
      .runOnJS(true)
      .activateAfterLongPress(120)
      .onStart((e) => beginDragAt(e.x, e.y))
      .onUpdate((e) => updateDragAt(e.x, e.y))
      .onFinalize(endDrag)

    return Gesture.Race(horizontalSweep, holdDragSweep)
  }, [beginDragAt, endDrag, updateDragAt])

  const selectedText = useMemo(
    () => assembleBigBangSelection(paragraphs, selectedIds),
    [paragraphs, selectedIds]
  )
  const selectedCount = selectedIds.size
  const totalCount = orderedIds.length

  const handleSelectAll = useCallback(() => {
    triggerSelection()
    setSelectedIds(selectAllBigBangTokens(paragraphs))
  }, [paragraphs])

  const handleClear = useCallback(() => {
    triggerSelection()
    setSelectedIds(new Set())
  }, [])

  const handleCopy = useCallback(async () => {
    if (!selectedText) {
      return
    }
    try {
      const ok = await Clipboard.setStringAsync(selectedText)
      if (!ok) {
        await clipboard.writeText(selectedText)
      }
      triggerSelection()
      setCopiedToast(true)
      onCopied?.(selectedText)
      clearDismissTimer()
      dismissTimerRef.current = setTimeout(() => {
        dismissTimerRef.current = null
        setCopiedToast(false)
        onClose()
      }, COPY_DISMISS_DELAY_MS)
    } catch (error) {
      triggerError()
      Alert.alert(
        t('chat.messageActionsSheet.copyFailed', 'Copy failed'),
        error instanceof Error
          ? error.message
          : t('chat.messageActionsSheet.clipboardRejected', 'The clipboard rejected the text.')
      )
    }
  }, [clearDismissTimer, clipboard, onClose, onCopied, selectedText, t])

  if (!visible) {
    return null
  }

  const isCompactWidth = windowDimensions.width < 520
  const maxCardWidth = Math.min(
    720,
    Math.max(300, windowDimensions.width - insets.left - insets.right - (isCompactWidth ? 20 : 48))
  )
  const maxCardHeight = Math.min(
    760,
    Math.max(360, Math.round((windowDimensions.height - insets.top - insets.bottom) * 0.86))
  )

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      statusBarTranslucent
      supportedOrientations={['portrait', 'landscape', 'landscape-left', 'landscape-right']}
      onRequestClose={onClose}
    >
      <GestureHandlerRootView style={styles.gestureRoot}>
        <View
          style={[
            styles.overlay,
            {
              backgroundColor: palette.backdrop,
              paddingTop: Math.max(insets.top, 16),
              paddingBottom: Math.max(insets.bottom, 16),
              paddingLeft: Math.max(insets.left, 12),
              paddingRight: Math.max(insets.right, 12)
            }
          ]}
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('common.close', 'Close')}
            style={StyleSheet.absoluteFill}
            onPress={onClose}
          />
          <View
            testID="bigbang-modal"
            style={[
              styles.card,
              {
                width: maxCardWidth,
                maxHeight: maxCardHeight,
                backgroundColor: palette.surface,
                borderColor: palette.border
              }
            ]}
          >
            <View style={[styles.headerSection, { borderBottomColor: palette.border }]}>
              <View style={styles.titleRow}>
                <View style={styles.titleLeft}>
                  <Sparkles size={18} color={palette.chipSelectedBg} strokeWidth={2.2} />
                  <Text style={[styles.title, { color: palette.title }]} numberOfLines={1}>
                    {t('chat.bigBang.title', 'Big Bang')}
                  </Text>
                  {selectedCount > 0 ? (
                    <View
                      testID="bigbang-selected-badge"
                      style={[styles.countBadge, { backgroundColor: palette.badgeBg }]}
                    >
                      <Text style={[styles.countBadgeText, { color: palette.badgeText }]}>
                        {t('chat.bigBang.selectedCount', '{{count}} selected', {
                          count: selectedCount
                        })}
                      </Text>
                    </View>
                  ) : null}
                </View>
                <Pressable
                  testID="bigbang-close"
                  accessibilityRole="button"
                  accessibilityLabel={t('common.close', 'Close')}
                  onPress={onClose}
                  style={({ pressed }) => [styles.closeButton, pressed && styles.pressed]}
                >
                  <X size={20} color={palette.muted} />
                </Pressable>
              </View>

              <View
                style={[
                  styles.previewBox,
                  { backgroundColor: palette.previewBg, borderColor: palette.border }
                ]}
              >
                <ScrollView
                  nestedScrollEnabled
                  showsVerticalScrollIndicator
                  contentContainerStyle={styles.previewContent}
                >
                  {selectedText ? (
                    <Text
                      testID="bigbang-preview-text"
                      selectable
                      style={[styles.previewText, { color: palette.text }]}
                    >
                      {selectedText}
                    </Text>
                  ) : (
                    <Text
                      testID="bigbang-preview-placeholder"
                      style={[styles.previewPlaceholder, { color: palette.muted }]}
                    >
                      {t('chat.bigBang.placeholder', 'Tap or drag across words to select')}
                    </Text>
                  )}
                </ScrollView>
              </View>
            </View>

            <ScrollView
              testID="bigbang-chip-scroll"
              style={styles.canvasScroll}
              contentContainerStyle={styles.canvasContent}
              scrollEnabled={!dragging}
              keyboardShouldPersistTaps="handled"
            >
              <GestureDetector gesture={sweepGesture}>
                <View style={styles.canvasInner}>
                  {paragraphs.map((paragraph) => (
                    <View
                      key={paragraph.id}
                      testID={`bigbang-paragraph-${paragraph.id}`}
                      style={styles.paragraphRow}
                      onLayout={(event) => {
                        const { x, y } = event.nativeEvent.layout
                        handleParagraphLayout(paragraph.id, x, y)
                      }}
                    >
                      {paragraph.tokens.map((token) => {
                        const selected = selectedIds.has(token.id)
                        return (
                          <Pressable
                            key={token.id}
                            testID={`bigbang-chip-${token.id}`}
                            accessibilityRole="button"
                            accessibilityState={{ selected }}
                            accessibilityLabel={token.text}
                            onPress={() => handleToggleChip(token.id)}
                            onLayout={(event) => {
                              handleChipLayout(paragraph.id, token.id, event.nativeEvent.layout)
                            }}
                            style={({ pressed }) => [
                              styles.chip,
                              {
                                backgroundColor: selected ? palette.chipSelectedBg : palette.chipBg,
                                borderColor: selected
                                  ? palette.chipSelectedBorder
                                  : palette.chipBorder
                              },
                              pressed && styles.chipPressed
                            ]}
                          >
                            <Text
                              style={[
                                styles.chipText,
                                {
                                  color: selected ? palette.chipSelectedText : palette.chipText,
                                  fontWeight: selected ? '600' : '400'
                                }
                              ]}
                            >
                              {token.text}
                            </Text>
                          </Pressable>
                        )
                      })}
                    </View>
                  ))}
                </View>
              </GestureDetector>
            </ScrollView>

            <View style={[styles.footer, { borderTopColor: palette.border }]}>
              <View style={styles.footerSecondaryGroup}>
                <Pressable
                  testID="bigbang-select-all"
                  accessibilityRole="button"
                  accessibilityLabel={t('chat.bigBang.selectAll', 'Select All')}
                  disabled={totalCount === 0}
                  onPress={handleSelectAll}
                  style={({ pressed }) => [
                    styles.secondaryButton,
                    { backgroundColor: palette.actionBg, borderColor: palette.border },
                    totalCount === 0 && styles.disabledButton,
                    pressed && styles.pressed
                  ]}
                >
                  <CheckCheck size={16} color={palette.actionText} />
                  <Text style={[styles.secondaryButtonText, { color: palette.actionText }]}>
                    {t('chat.bigBang.selectAll', 'Select All')}
                  </Text>
                </Pressable>

                <Pressable
                  testID="bigbang-clear"
                  accessibilityRole="button"
                  accessibilityLabel={t('chat.bigBang.clear', 'Clear')}
                  disabled={selectedCount === 0}
                  onPress={handleClear}
                  style={({ pressed }) => [
                    styles.secondaryButton,
                    { backgroundColor: palette.actionBg, borderColor: palette.border },
                    selectedCount === 0 && styles.disabledButton,
                    pressed && styles.pressed
                  ]}
                >
                  <Trash2 size={16} color={palette.actionText} />
                  <Text style={[styles.secondaryButtonText, { color: palette.actionText }]}>
                    {t('chat.bigBang.clear', 'Clear')}
                  </Text>
                </Pressable>
              </View>

              <Pressable
                testID="bigbang-copy"
                accessibilityRole="button"
                accessibilityLabel={
                  copiedToast ? t('chat.bigBang.copied', 'Copied') : t('chat.bigBang.copy', 'Copy')
                }
                disabled={selectedCount === 0}
                onPress={() => void handleCopy()}
                style={({ pressed }) => [
                  styles.copyButton,
                  { backgroundColor: copiedToast ? palette.toastBg : palette.copyBg },
                  selectedCount === 0 && styles.disabledButton,
                  pressed && styles.pressed
                ]}
              >
                {copiedToast ? (
                  <Check size={17} color={palette.toastText} strokeWidth={2.4} />
                ) : (
                  <Copy size={16} color={palette.copyText} strokeWidth={2.2} />
                )}
                <Text style={[styles.copyButtonText, { color: palette.copyText }]}>
                  {copiedToast
                    ? t('chat.bigBang.copied', 'Copied')
                    : t('chat.bigBang.copy', 'Copy')}
                </Text>
              </Pressable>
            </View>

            {copiedToast ? (
              <View
                testID="bigbang-copied-toast"
                pointerEvents="none"
                style={[styles.toastBanner, { backgroundColor: palette.toastBg }]}
              >
                <Check size={15} color={palette.toastText} strokeWidth={2.4} />
                <Text style={[styles.toastText, { color: palette.toastText }]}>
                  {t('chat.bigBang.copied', 'Copied')}
                </Text>
              </View>
            ) : null}
          </View>
        </View>
      </GestureHandlerRootView>
    </Modal>
  )
}
