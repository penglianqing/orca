import { memo, useEffect, useRef, useState } from 'react'
import { ActivityIndicator, Alert, Pressable, StyleSheet, Text, View } from 'react-native'
import { ChevronDown } from 'lucide-react-native'
import Svg, { Circle } from 'react-native-svg'
import {
  contextUsageRingReadout,
  type NativeChatContextUsageSummary
} from '#shared/native-chat/native-chat-context-usage-summary'
import { ListGroup, ListRow } from '../../../../components/list/ListGroup'
import type { Translate } from '../../../../i18n/mobile-i18n'
import { useMobileTranslation } from '../../../../i18n/use-mobile-translation'
import {
  pressedStyle,
  radii,
  spacing,
  typography,
  type MobilePalette
} from '../../../../theme/mobile-theme'
import { themedStyleSheet, useThemedStyles } from '../../../../theme/themed-styles'
import { useMobileColors } from '../../../../theme/use-mobile-color-scheme'

/** Threshold where the ring and readout shift into warning amber/red tones. */
const NEAR_LIMIT_PERCENTAGE = 80
const RING_SIZE = 16
const RING_STROKE = 2
const RING_RADIUS = (RING_SIZE - RING_STROKE) / 2
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS
const COMPACT_PENDING_TIMEOUT_MS = 90_000

export type MobileNativeChatContext = {
  usage: NativeChatContextUsageSummary | null
  /** Sends the agent's /compact; absent where the agent has none. */
  onCompact?: () => void
  /** True while the session is actively compacting context. */
  compacting?: boolean
  /** Human-readable current session model (+ effort), aligned with desktop composer. */
  modelLabel?: string | null
  /** Opens the native model/options picker when tapping the model badge. */
  onPressModel?: () => void
}

/** Format context usage compactly as "183k / 1M · 18%" when token counts exist, else "18% used". */
export function formatCompactContextReadout(
  usage: NativeChatContextUsageSummary,
  t: Translate
): string {
  const { filled, tokens } = contextUsageRingReadout(usage)
  const percent = String(Math.round(filled))
  if (tokens) {
    return `${tokens.used} / ${tokens.window} · ${percent}%`
  }
  return t('chat.contextUsage.used', '{{percent}}% used', { percent })
}

/** True when context usage is near the window limit (used for amber/red styling). */
export function mobileNativeChatContextNearLimit(
  usage: NativeChatContextUsageSummary | null
): boolean {
  return usage !== null && usage.percentage >= NEAR_LIMIT_PERCENTAGE
}

function contextTint(percentage: number, colors: MobilePalette): string {
  return percentage >= NEAR_LIMIT_PERCENTAGE + 10
    ? colors.statusRed
    : percentage >= NEAR_LIMIT_PERCENTAGE
      ? colors.statusAmber
      : colors.textSecondary
}

function confirmCompactContext(t: Translate, onConfirmed: () => void): void {
  Alert.alert(
    t('chat.contextUsage.compactConfirmTitle', 'Compact context?'),
    t(
      'chat.contextUsage.compactConfirmMessage',
      'Summarize earlier messages to free context window space.'
    ),
    [
      {
        text: t('common.cancel', 'Cancel'),
        style: 'cancel'
      },
      {
        text: t('chat.contextUsage.compactConfirmAction', 'Compact now'),
        onPress: onConfirmed
      }
    ],
    { cancelable: true }
  )
}

/** A ring that fills with the share of the window used. */
function ContextRing({ filled, tint }: { filled: number; tint: string }): React.JSX.Element {
  return (
    <Svg
      width={RING_SIZE}
      height={RING_SIZE}
      viewBox={`0 0 ${RING_SIZE} ${RING_SIZE}`}
      style={ringStyles.ring}
      pointerEvents="none"
    >
      <Circle
        cx={RING_SIZE / 2}
        cy={RING_SIZE / 2}
        r={RING_RADIUS}
        fill="none"
        stroke={tint}
        strokeWidth={RING_STROKE}
        opacity={0.25}
      />
      <Circle
        cx={RING_SIZE / 2}
        cy={RING_SIZE / 2}
        r={RING_RADIUS}
        fill="none"
        stroke={tint}
        strokeWidth={RING_STROKE}
        strokeLinecap="round"
        strokeDasharray={RING_CIRCUMFERENCE}
        strokeDashoffset={RING_CIRCUMFERENCE * (1 - filled / 100)}
      />
    </Svg>
  )
}

/** The options sheet's header button: the ring, which opens the Context page. */
export function MobileNativeChatContextRingButton({
  usage,
  onPress
}: {
  usage: NativeChatContextUsageSummary
  onPress: () => void
}): React.JSX.Element {
  const styles = useThemedStyles(stylesSheet)
  const colors = useMobileColors()
  const t = useMobileTranslation()
  const { filled } = contextUsageRingReadout(usage)
  const used = formatCompactContextReadout(usage, t)
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${t('chat.contextUsage.title', 'Context')}, ${used}`}
      onPress={onPress}
      style={({ pressed }) => [styles.ringButton, pressed && pressedStyle]}
    >
      <ContextRing filled={filled} tint={contextTint(usage.percentage, colors)} />
    </Pressable>
  )
}

/** Always-visible compact context usage line with one-tap /compact (with confirmation and in-flight state). */
export const MobileNativeChatContextLimitLine = memo(function MobileNativeChatContextLimitLine({
  usage,
  onCompact,
  compacting = false,
  modelLabel = null,
  onPressModel
}: MobileNativeChatContext): React.JSX.Element | null {
  const styles = useThemedStyles(stylesSheet)
  const colors = useMobileColors()
  const t = useMobileTranslation()
  const [localCompacting, setLocalCompacting] = useState(false)
  const snapshotBeforeCompactRef = useRef<string | null>(null)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const usageSignature = usage
    ? `${usage.usedTokens ?? 'n'}:${usage.windowTokens ?? 'n'}:${Math.round(usage.percentage)}`
    : null

  useEffect(() => {
    if (!localCompacting) {
      return
    }
    if (
      usageSignature !== null &&
      snapshotBeforeCompactRef.current !== null &&
      usageSignature !== snapshotBeforeCompactRef.current
    ) {
      setLocalCompacting(false)
      snapshotBeforeCompactRef.current = null
      if (timerRef.current) {
        clearTimeout(timerRef.current)
        timerRef.current = null
      }
    }
  }, [localCompacting, usageSignature])

  useEffect(
    () => () => {
      if (timerRef.current) {
        clearTimeout(timerRef.current)
        timerRef.current = null
      }
    },
    []
  )

  const cleanModel = modelLabel?.trim() || null
  if (!usage && !onCompact && !cleanModel) {
    return null
  }
  const filled = usage ? contextUsageRingReadout(usage).filled : 0
  const tint = usage ? contextTint(usage.percentage, colors) : colors.textSecondary
  const readout = usage
    ? formatCompactContextReadout(usage, t)
    : t('chat.contextUsage.title', 'Context')
  const busy = compacting || localCompacting

  const handlePressCompact = () => {
    if (!onCompact || busy) {
      return
    }
    confirmCompactContext(t, () => {
      snapshotBeforeCompactRef.current = usageSignature
      setLocalCompacting(true)
      if (timerRef.current) {
        clearTimeout(timerRef.current)
      }
      timerRef.current = setTimeout(() => {
        setLocalCompacting(false)
        snapshotBeforeCompactRef.current = null
        timerRef.current = null
      }, COMPACT_PENDING_TIMEOUT_MS)
      onCompact()
    })
  }

  return (
    <View style={styles.line} testID="native-chat-context-usage">
      <View style={styles.leftGroup}>
        <ContextRing filled={filled} tint={tint} />
        <Text style={[styles.lineText, { color: tint }]} numberOfLines={1}>
          {readout}
        </Text>
        {cleanModel ? (
          <>
            <Text style={styles.sep} numberOfLines={1}>
              ·
            </Text>
            {onPressModel ? (
              <Pressable
                testID="native-chat-context-model"
                accessibilityRole="button"
                accessibilityLabel={`${t('chat.contextUsage.switchModel', 'Switch model')}: ${cleanModel}`}
                hitSlop={HIT_SLOP}
                onPress={(event) => {
                  event?.stopPropagation?.()
                  onPressModel()
                }}
                style={({ pressed }) => [styles.modelTrigger, pressed && pressedStyle]}
              >
                <Text style={styles.modelText} numberOfLines={1} ellipsizeMode="tail">
                  {cleanModel}
                </Text>
                <ChevronDown size={11} color={colors.textMuted} strokeWidth={2.2} />
              </Pressable>
            ) : (
              <Text
                testID="native-chat-context-model"
                style={styles.modelText}
                numberOfLines={1}
                ellipsizeMode="tail"
              >
                {cleanModel}
              </Text>
            )}
          </>
        ) : null}
      </View>
      {onCompact ? (
        <Pressable
          testID="native-chat-compact-button"
          accessibilityRole="button"
          accessibilityState={{ disabled: busy, busy }}
          disabled={busy}
          hitSlop={HIT_SLOP}
          onPress={handlePressCompact}
          style={({ pressed }) => [
            styles.compactPill,
            busy && styles.compactPillDisabled,
            pressed && !busy && pressedStyle
          ]}
        >
          {busy ? <ActivityIndicator size="small" color={colors.accentBlue} /> : null}
          <Text style={styles.compact} numberOfLines={1}>
            {busy
              ? t('chat.contextUsage.compacting', 'Compacting…')
              : `/compact · ${t('chat.contextUsage.compact', 'Compact')}`}
          </Text>
        </Pressable>
      ) : null}
    </View>
  )
})

// The line is 22 pt tall; the slop grows Compact to a 44 pt target.
const HIT_SLOP = { top: 11, bottom: 11, left: spacing.sm, right: spacing.sm }

/** The options sheet's Context page: the share used with its bar, and Compact at the row's end. */
export function MobileNativeChatContextSection({
  usage,
  onCompact,
  compacting = false,
  onClose
}: MobileNativeChatContext & { onClose: () => void }): React.JSX.Element | null {
  const styles = useThemedStyles(stylesSheet)
  const colors = useMobileColors()
  const t = useMobileTranslation()
  if (!usage) {
    return null
  }
  const { filled } = contextUsageRingReadout(usage)
  return (
    <ListGroup>
      <ListRow
        title={formatCompactContextReadout(usage, t)}
        detail={
          <View style={styles.track}>
            <View
              style={[
                styles.fill,
                { width: `${filled}%`, backgroundColor: contextTint(usage.percentage, colors) }
              ]}
            />
          </View>
        }
        accessory={
          onCompact ? (
            <Pressable
              accessibilityRole="button"
              disabled={compacting}
              hitSlop={HIT_SLOP}
              onPress={() => {
                confirmCompactContext(t, () => {
                  onClose()
                  onCompact()
                })
              }}
              style={({ pressed }) => pressed && pressedStyle}
            >
              <Text style={styles.compact}>
                {compacting
                  ? t('chat.contextUsage.compacting', 'Compacting…')
                  : t('chat.contextUsage.compact', 'Compact')}
              </Text>
            </Pressable>
          ) : undefined
        }
      />
    </ListGroup>
  )
}

const ringStyles = StyleSheet.create({
  ring: { transform: [{ rotate: '-90deg' }] }
})

const stylesSheet = themedStyleSheet((colors) => ({
  line: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
    minHeight: 24,
    paddingHorizontal: 6,
    marginBottom: spacing.xs
  },
  leftGroup: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5
  },
  lineText: {
    flexShrink: 0,
    fontSize: typography.metaSize,
    fontWeight: '500',
    fontVariant: ['tabular-nums']
  },
  sep: {
    flexShrink: 0,
    color: colors.textMuted,
    fontSize: typography.metaSize
  },
  modelTrigger: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    flexShrink: 1,
    minWidth: 0
  },
  modelText: {
    flexShrink: 1,
    minWidth: 0,
    color: colors.textPrimary,
    fontSize: typography.metaSize,
    fontWeight: '500'
  },
  compactPill: {
    flexShrink: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: radii.pill,
    backgroundColor: colors.translucentFill
  },
  compactPillDisabled: {
    opacity: 0.65
  },
  compact: {
    color: colors.accentBlue,
    fontSize: typography.metaSize,
    fontWeight: '600'
  },
  // A 44 pt target around the 16 pt ring.
  ringButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  track: {
    height: 4,
    marginTop: spacing.sm,
    borderRadius: radii.pill,
    backgroundColor: colors.translucentFill,
    overflow: 'hidden'
  },
  fill: {
    height: '100%',
    borderRadius: radii.pill
  }
}))
