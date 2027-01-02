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
import { getProviderDisplayName } from '#shared/agent-usage/display/usage-provider-windows'
import type { Translate } from '../i18n/mobile-i18n'

export type CompactQuotaWindow = {
  readonly key: string
  readonly label: string
  readonly remainingPercent: number
  readonly resetLabel: string | null
}

export type CompactQuotaProvider = {
  readonly id: string
  readonly shortName: string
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
  if (trimmed.length <= 8) {
    return trimmed
  }
  return `${trimmed.slice(0, 7)}…`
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
  const windows: CompactQuotaWindow[] = []
  const seenLabels = new Set<string>()
  for (const row of rows) {
    if (!row.window) {
      continue
    }
    const shortLabel = shortWindowLabel(row.label)
    if (seenLabels.has(shortLabel)) {
      continue
    }
    seenLabels.add(shortLabel)
    const remainingPercent = Math.max(0, Math.min(100, Math.round(100 - row.window.usedPercent)))
    windows.push({
      key: row.key,
      label: shortLabel,
      remainingPercent,
      resetLabel: formatCompactResetCountdown(row.window.resetsAt, now)
    })
    if (windows.length >= 2) {
      break
    }
  }
  if (windows.length === 0) {
    return null
  }
  return {
    id: providerId,
    shortName: shortProviderLabel(providerId),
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

/** Build a compact, privacy-safe token/quota summary from the host's read-only accounts snapshot. */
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

  return { providers, updatedAt: newestUpdatedAt }
}
