import {
  getActiveProviderRateLimits,
  getOtherUsageProviders,
  hasActiveProviderUsage
} from '../accounts/usage/usage-selectors'
import { resolveUsageWindowRows } from '../accounts/usage/usage-window-rows'
import {
  ProviderRateLimitsSchema,
  type AccountsSnapshot,
  type ProviderRateLimits
} from '../accounts/accounts-snapshot'
import {
  getProviderDisplayName,
  WEEKLY_WINDOW_MINUTES
} from '#shared/agent-usage/display/usage-provider-windows'
import { clampUsedPercent } from '#shared/agent-usage/display/usage-percentage-display'
import { isAntigravitySecondaryBucket } from '#shared/agent-usage/rate-limits/antigravity-usage-buckets'
import { formatWindowLabel as formatSharedWindowLabel } from '#shared/agent-usage/rate-limits/rate-limit-window-label'
import type { RateLimitWindow } from '#shared/agent-usage/rate-limits/rate-limit-types'
import type { Translate } from '../i18n/mobile-i18n'

export type CompactQuotaWindow = {
  readonly key: string
  readonly label: string
  readonly fullLabel: string
  readonly remainingPercent: number
  readonly usedPercent: number
  readonly resetLabel: string | null
  readonly windowTag: string
  readonly isPrimary: boolean
}

export type CompactQuotaHeadline = {
  readonly remainingPercent: number
  readonly usedPercent: number
  readonly windowTag: string
  readonly resetLabel: string | null
}

export type CompactQuotaProvider = {
  readonly id: string
  readonly displayName: string
  readonly shortName: string
  /** Desktop-aligned primary tightest window shown in the collapsed single-line pill (e.g. `78% 周`). */
  readonly headline: CompactQuotaHeadline
  /** Complete list of active windows & sub-model pools shown in the expanded detail popover. */
  readonly windows: readonly CompactQuotaWindow[]
}

export type CompactQuotaSummary = {
  readonly providers: readonly CompactQuotaProvider[]
  readonly updatedAt: number | null
}

const PROVIDER_SHORT_NAMES: Record<string, string> = {
  antigravity: 'AGY',
  claude: 'Claude',
  codex: 'Codex',
  gemini: 'Gemini',
  cursor: 'Cursor',
  copilot: 'Copilot'
}

const FIVE_HOUR_MINUTES = 300
const DAY_MINUTES = 1_440

export function formatCompactResetCountdown(resetsAt: number | null, now: number): string | null {
  if (resetsAt === null || !Number.isFinite(resetsAt)) {
    return null
  }
  const diffMs = resetsAt - now
  if (diffMs <= 0) {
    return null
  }
  const totalMinutes = Math.max(1, Math.ceil(diffMs / 60_000))
  const days = Math.floor(totalMinutes / (60 * 24))
  const hours = Math.floor((totalMinutes % (60 * 24)) / 60)
  const minutes = totalMinutes % 60
  if (days > 0) {
    return hours > 0 ? `${days}d${hours}h` : `${days}d`
  }
  if (hours > 0) {
    return minutes > 0 ? `${hours}h${minutes}m` : `${hours}h`
  }
  return `${minutes}m`
}

function shortProviderLabel(provider: string): string {
  const key = provider.toLowerCase()
  return PROVIDER_SHORT_NAMES[key] ?? getProviderDisplayName(provider)
}

/** Ultra-short window unit matching desktop status bar (`5h`, `周`/`wk`, `1d`). */
export function formatDesktopShortWindowTag(windowMinutes: number, t: Translate): string {
  if (!Number.isFinite(windowMinutes) || windowMinutes <= 0) {
    return ''
  }
  if (windowMinutes === WEEKLY_WINDOW_MINUTES) {
    return t('sidebarQuota.weekShort', 'wk')
  }
  if (windowMinutes === FIVE_HOUR_MINUTES) {
    return '5h'
  }
  if (windowMinutes === DAY_MINUTES) {
    return '1d'
  }
  if (windowMinutes > WEEKLY_WINDOW_MINUTES && windowMinutes % WEEKLY_WINDOW_MINUTES === 0) {
    return `${windowMinutes / WEEKLY_WINDOW_MINUTES}${t('sidebarQuota.weekShort', 'wk')}`
  }
  return formatSharedWindowLabel(windowMinutes)
}

function shortWindowLabel(label: string): string {
  const trimmed = label.trim()
  const lower = trimmed.toLowerCase()
  if (/^5[\s-]*(h|hr|hour|小时)/i.test(trimmed)) {
    return '5h'
  }
  if (/^(7[\s-]*(d|day|天)|week|weekly|每周|每週)/i.test(trimmed)) {
    return '7d'
  }
  if (/^(daily|1[\s-]*d|每日)/i.test(trimmed)) {
    return '1d'
  }
  if (lower.includes('gemini') && lower.includes('flash')) {
    return 'Flash'
  }
  if (lower.includes('gemini') && lower.includes('pro')) {
    return 'Pro'
  }
  if (lower.includes('gemini')) {
    return 'Gemini'
  }
  if (lower.includes('opus')) {
    return 'Opus'
  }
  if (lower.includes('sonnet')) {
    return 'Sonnet'
  }
  if (lower.includes('claude')) {
    return 'Claude'
  }
  if (trimmed.length <= 12) {
    return trimmed
  }
  return `${trimmed.slice(0, 11)}…`
}

function isScopedWindow(limits: ProviderRateLimits, window: RateLimitWindow): boolean {
  return (
    window === limits.fableWeekly ||
    (limits.provider === 'zcode' && window === limits.monthly) ||
    (limits.provider === 'antigravity' && isAntigravitySecondaryBucket(limits.buckets, window))
  )
}

function isWeeklyWindow(window: RateLimitWindow, key: string): boolean {
  if (typeof window.windowMinutes === 'number' && Number.isFinite(window.windowMinutes)) {
    return window.windowMinutes >= 6 * 24 * 60 && window.windowMinutes <= 8 * 24 * 60
  }
  return /week|7d|7天/i.test(key)
}

function extractProviderQuota(
  providerId: string,
  limits: ProviderRateLimits | null,
  now: number,
  t: Translate
): CompactQuotaProvider | null {
  if (!limits || !hasActiveProviderUsage(limits)) {
    return null
  }
  const rows = resolveUsageWindowRows(limits, t, { showEmptyWindows: false })
  const windows: (CompactQuotaWindow & { readonly isWeekly: boolean })[] = []
  for (const row of rows) {
    if (!row.window) {
      continue
    }
    const usedPercent = Math.round(clampUsedPercent(row.window.usedPercent))
    const remainingPercent = Math.max(0, Math.min(100, 100 - usedPercent))
    const windowTag = formatDesktopShortWindowTag(row.window.windowMinutes, t)
    const isPrimary = !isScopedWindow(limits, row.window)
    windows.push({
      key: row.key,
      label: shortWindowLabel(row.label),
      fullLabel: row.label.trim() || windowTag || row.key,
      remainingPercent,
      usedPercent,
      resetLabel: formatCompactResetCountdown(row.window.resetsAt, now),
      windowTag,
      isPrimary,
      isWeekly: isWeeklyWindow(row.window, row.key)
    })
  }
  if (windows.length === 0) {
    return null
  }
  // Build 10: Collapsed bottom-left pill always prefers each provider's tightest primary weekly
  // (7d) window; falls back to primary non-weekly (e.g. 5h) only when no weekly window exists.
  const primaryPool = windows.filter((w) => w.isPrimary)
  const primaryWeekly = primaryPool.filter((w) => w.isWeekly)
  const anyWeekly = windows.filter((w) => w.isWeekly)
  const candidates =
    primaryWeekly.length > 0
      ? primaryWeekly
      : primaryPool.length > 0
        ? primaryPool
        : anyWeekly.length > 0
          ? anyWeekly
          : windows
  const tightest = candidates.reduce((best, candidate) =>
    candidate.usedPercent > best.usedPercent ? candidate : best
  )
  return {
    id: providerId,
    displayName: getProviderDisplayName(providerId),
    shortName: shortProviderLabel(providerId),
    headline: {
      remainingPercent: tightest.remainingPercent,
      usedPercent: tightest.usedPercent,
      windowTag: tightest.windowTag,
      resetLabel: tightest.resetLabel
    },
    windows
  }
}

function resolveAntigravityRateLimits(snapshot: AccountsSnapshot): ProviderRateLimits | null {
  const parsedLive = ProviderRateLimitsSchema.safeParse(snapshot.rateLimits['antigravity'])
  if (
    parsedLive.success &&
    parsedLive.data.provider === 'antigravity' &&
    hasActiveProviderUsage(parsedLive.data)
  ) {
    return parsedLive.data
  }
  const accounts = snapshot.rateLimits.antigravityAccounts ?? []
  const preferred =
    accounts.find(
      (entry) => entry.active && entry.rateLimits && hasActiveProviderUsage(entry.rateLimits)
    ) ??
    accounts.find(
      (entry) => entry.selected && entry.rateLimits && hasActiveProviderUsage(entry.rateLimits)
    ) ??
    accounts.find((entry) => entry.rateLimits && hasActiveProviderUsage(entry.rateLimits))
  return preferred?.rateLimits ?? null
}

/**
 * Build a desktop-aligned, privacy-safe token/quota summary from the host's read-only accounts snapshot.
 * - Collapsed bar displays each provider's tightest primary window (`headline`: e.g. `78% 周`).
 * - Expanded detail popover shows all providers and full sub-windows/model pools (`windows`).
 * - Ordered worst-first (most consumed primary window first), matching desktop `sortUsageRosterProviders`.
 */
export function selectCompactHostQuota(
  snapshot: AccountsSnapshot | null,
  now: number,
  t: Translate
): CompactQuotaSummary {
  if (!snapshot) {
    return { providers: [], updatedAt: null }
  }
  const providers: CompactQuotaProvider[] = []
  const seen = new Set<string>()
  let newestUpdatedAt: number | null = null

  const consider = (providerId: string, limits: ProviderRateLimits | null) => {
    const normalized = providerId.toLowerCase()
    if (seen.has(normalized) || !limits) {
      return
    }
    const entry = extractProviderQuota(normalized, limits, now, t)
    if (!entry) {
      return
    }
    seen.add(normalized)
    providers.push(entry)
    if (limits.updatedAt > 0 && (newestUpdatedAt === null || limits.updatedAt > newestUpdatedAt)) {
      newestUpdatedAt = limits.updatedAt
    }
  }

  consider('antigravity', resolveAntigravityRateLimits(snapshot))
  consider('claude', getActiveProviderRateLimits(snapshot, 'claude'))
  consider('codex', getActiveProviderRateLimits(snapshot, 'codex'))

  for (const other of getOtherUsageProviders(snapshot)) {
    consider(other.provider, other)
  }

  // Match desktop worst-first sorting (most consumed primary window first; ties keep stable order).
  providers.sort((a, b) => b.headline.usedPercent - a.headline.usedPercent)

  return { providers, updatedAt: newestUpdatedAt }
}
