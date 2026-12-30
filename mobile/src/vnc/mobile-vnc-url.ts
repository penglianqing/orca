const EXPLICIT_HTTP_SCHEME_RE = /^https?:\/\//i
const ANY_SCHEME_WITH_SLASHES_RE = /^[a-z][a-z0-9+.-]*:\/\//i
const SCHEME_PREFIX_RE = /^([a-z][a-z0-9+.-]*):(.*)$/i
const BARE_HOST_PORT_REST_RE = /^\d+(?:[/?#]|$)/
const BLOCKED_SCHEMES = new Set([
  'javascript',
  'file',
  'data',
  'blob',
  'about',
  'vbscript',
  'mailto',
  'tel',
  'sms',
  'ftp',
  'ws',
  'wss'
])

export type MobileVncUrlValidationFailureReason = 'empty' | 'unsafe_scheme' | 'invalid'

export type MobileVncUrlValidationResult =
  | { readonly ok: true; readonly url: string; readonly host: string }
  | { readonly ok: false; readonly reason: MobileVncUrlValidationFailureReason }

function looksLikeBareHost(candidate: string): boolean {
  if (!candidate || /\s/.test(candidate)) {
    return false
  }
  if (candidate.startsWith('/') || candidate.startsWith('?') || candidate.startsWith('#')) {
    return false
  }
  // Extract authority segment before path/query/hash.
  const authority = candidate.split(/[/?#]/, 1)[0] ?? ''
  if (!authority) {
    return false
  }
  if (authority.startsWith('[')) {
    return authority.includes(']')
  }
  const hostname = authority.split(':', 1)[0]?.toLowerCase() ?? ''
  if (!hostname) {
    return false
  }
  return hostname === 'localhost' || hostname.includes('.') || authority.includes(':')
}

/**
 * Normalize and validate a user-entered VNC URL.
 * Only `http://` and `https://` are allowed; bare hosts default to `https://`.
 * Query strings and fragments (e.g. deep-connect query parameters) are preserved.
 */
export function normalizeMobileVncUrl(raw: string): MobileVncUrlValidationResult {
  const trimmed = raw.trim()
  if (!trimmed) {
    return { ok: false, reason: 'empty' }
  }
  if (/\s/.test(trimmed)) {
    return { ok: false, reason: 'invalid' }
  }

  let candidate: string
  if (EXPLICIT_HTTP_SCHEME_RE.test(trimmed)) {
    candidate = trimmed
  } else if (ANY_SCHEME_WITH_SLASHES_RE.test(trimmed)) {
    return { ok: false, reason: 'unsafe_scheme' }
  } else {
    const schemeMatch = SCHEME_PREFIX_RE.exec(trimmed)
    if (schemeMatch) {
      const prefix = schemeMatch[1].toLowerCase()
      const rest = schemeMatch[2]
      const isBareHostWithPort =
        !BLOCKED_SCHEMES.has(prefix) && BARE_HOST_PORT_REST_RE.test(rest)
      if (!isBareHostWithPort) {
        return { ok: false, reason: 'unsafe_scheme' }
      }
      candidate = `https://${trimmed}`
    } else if (looksLikeBareHost(trimmed)) {
      candidate = `https://${trimmed}`
    } else {
      return { ok: false, reason: 'invalid' }
    }
  }

  let parsed: URL
  try {
    parsed = new URL(candidate)
  } catch {
    return { ok: false, reason: 'invalid' }
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { ok: false, reason: 'unsafe_scheme' }
  }
  if (!parsed.hostname) {
    return { ok: false, reason: 'invalid' }
  }

  return {
    ok: true,
    url: parsed.toString(),
    host: parsed.hostname
  }
}

/** Extract a clean host label (e.g. `example.com`) for subtle display in sheets and headers. */
export function getMobileVncHostLabel(url: string | null | undefined): string | null {
  if (!url) {
    return null
  }
  try {
    const parsed = new URL(url)
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null
    }
    return parsed.hostname || null
  } catch {
    return null
  }
}

/**
 * Resolve and validate an in-WebView navigation or `window.open` target URL.
 * Returns a normalized `http:` / `https:` URL string, or `null` if disallowed.
 */
export function resolveAllowedMobileVncNavigationUrl(
  targetUrl: string | null | undefined,
  baseUrl?: string
): string | null {
  const trimmed = targetUrl?.trim()
  if (!trimmed) {
    return null
  }
  try {
    const parsed = baseUrl ? new URL(trimmed, baseUrl) : new URL(trimmed)
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null
    }
    if (!parsed.hostname) {
      return null
    }
    return parsed.toString()
  } catch {
    return null
  }
}

export function isAllowedMobileVncNavigationUrl(
  targetUrl: string | null | undefined,
  baseUrl?: string
): boolean {
  return resolveAllowedMobileVncNavigationUrl(targetUrl, baseUrl) !== null
}
