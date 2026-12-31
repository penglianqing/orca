import AsyncStorage from '@react-native-async-storage/async-storage'
import { getMobileVncHostLabel, normalizeMobileVncUrl } from './mobile-vnc-url'

const STORAGE_KEY_PREFIX = 'orca.mobile.vnc.url.v1:'
const PENDING_OPEN_TTL_MS = 10_000

/**
 * Stable workspace scope matching Orca's per-workspace draft scoping so local and remote
 * execution hosts with identical worktree IDs never collide.
 */
export type MobileVncWorkspaceScope = {
  readonly hostId: string
  readonly executionHost?: string
  readonly worktreeId: string
}

export type MobileVncBinding = MobileVncWorkspaceScope & {
  readonly key: string
  readonly url: string
  readonly hostLabel: string
}

function safeDecodeComponent(segment: string): string | null {
  try {
    return decodeURIComponent(segment)
  } catch {
    return null
  }
}

export function mobileVncWorkspaceKey(scope: MobileVncWorkspaceScope): string {
  return `${STORAGE_KEY_PREFIX}${encodeURIComponent(scope.hostId)}:${encodeURIComponent(
    scope.executionHost ?? ''
  )}:${encodeURIComponent(scope.worktreeId)}`
}

export function parseMobileVncWorkspaceKey(key: string): MobileVncWorkspaceScope | null {
  if (!key.startsWith(STORAGE_KEY_PREFIX)) {
    return null
  }
  const rest = key.slice(STORAGE_KEY_PREFIX.length)
  const parts = rest.split(':')
  if (parts.length !== 3) {
    return null
  }
  const hostId = safeDecodeComponent(parts[0])
  const executionHostRaw = safeDecodeComponent(parts[1])
  const worktreeId = safeDecodeComponent(parts[2])
  if (!hostId || executionHostRaw === null || !worktreeId) {
    return null
  }
  const executionHost = executionHostRaw.trim().length > 0 ? executionHostRaw.trim() : undefined
  return {
    hostId,
    executionHost,
    worktreeId
  }
}

type MobileVncBindingsListener = () => void
const bindingsListeners = new Set<MobileVncBindingsListener>()

export function subscribeMobileVncBindings(listener: MobileVncBindingsListener): () => void {
  bindingsListeners.add(listener)
  return () => {
    bindingsListeners.delete(listener)
  }
}

function notifyMobileVncBindingsChanged(): void {
  for (const listener of bindingsListeners) {
    try {
      listener()
    } catch {
      // Isolate subscriber errors so other views still refresh.
    }
  }
}

export async function readMobileVncUrl(scope: MobileVncWorkspaceScope): Promise<string | null> {
  try {
    const raw = await AsyncStorage.getItem(mobileVncWorkspaceKey(scope))
    if (!raw) {
      return null
    }
    const normalized = normalizeMobileVncUrl(raw)
    return normalized.ok ? normalized.url : null
  } catch {
    return null
  }
}

export async function listMobileVncBindings(hostId?: string): Promise<MobileVncBinding[]> {
  try {
    if (typeof AsyncStorage.getAllKeys !== 'function') {
      return []
    }
    const allKeys = await AsyncStorage.getAllKeys()
    const matched: { readonly key: string; readonly scope: MobileVncWorkspaceScope }[] = []
    for (const key of allKeys) {
      const scope = parseMobileVncWorkspaceKey(key)
      if (!scope) {
        continue
      }
      if (hostId !== undefined && scope.hostId !== hostId) {
        continue
      }
      matched.push({ key, scope })
    }
    if (matched.length === 0) {
      return []
    }

    const keys = matched.map((entry) => entry.key)
    const pairs: readonly (readonly [string, string | null])[] =
      typeof AsyncStorage.multiGet === 'function'
        ? await AsyncStorage.multiGet(keys)
        : await Promise.all(
            keys.map(async (key): Promise<readonly [string, string | null]> => [
              key,
              await AsyncStorage.getItem(key)
            ])
          )

    const valueByKey = new Map<string, string | null>()
    for (const [key, value] of pairs) {
      valueByKey.set(key, value)
    }

    const bindings: MobileVncBinding[] = []
    for (const { key, scope } of matched) {
      const raw = valueByKey.get(key)
      if (!raw) {
        continue
      }
      const normalized = normalizeMobileVncUrl(raw)
      if (!normalized.ok) {
        continue
      }
      bindings.push({
        ...scope,
        key,
        url: normalized.url,
        hostLabel: getMobileVncHostLabel(normalized.url) ?? normalized.host
      })
    }
    bindings.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0))
    return bindings
  } catch {
    return []
  }
}

export async function saveMobileVncUrl(
  scope: MobileVncWorkspaceScope,
  rawUrl: string
): Promise<string> {
  const normalized = normalizeMobileVncUrl(rawUrl)
  if (!normalized.ok) {
    throw new Error(`Invalid VNC URL (${normalized.reason})`)
  }
  await AsyncStorage.setItem(mobileVncWorkspaceKey(scope), normalized.url)
  notifyMobileVncBindingsChanged()
  return normalized.url
}

export async function clearMobileVncUrl(scope: MobileVncWorkspaceScope): Promise<void> {
  await AsyncStorage.removeItem(mobileVncWorkspaceKey(scope))
  notifyMobileVncBindingsChanged()
}

// Client-only in-memory registry of open local VNC tabs per workspace for the current app run.
// Bound URLs live in AsyncStorage; closing a tab only removes it here and preserves the binding.
const openVncTabsByWorkspace = new Map<string, string>()

export function getOpenMobileVncUrl(scope: MobileVncWorkspaceScope): string | null {
  return openVncTabsByWorkspace.get(mobileVncWorkspaceKey(scope)) ?? null
}

export function setOpenMobileVncUrl(scope: MobileVncWorkspaceScope, url: string): void {
  openVncTabsByWorkspace.set(mobileVncWorkspaceKey(scope), url)
}

export function closeOpenMobileVncUrl(scope: MobileVncWorkspaceScope): void {
  openVncTabsByWorkspace.delete(mobileVncWorkspaceKey(scope))
}

// One-shot pending VNC activation target for cross-workspace 1-tap sidebar navigation.
type PendingMobileVncOpen = {
  readonly key: string
  readonly setAt: number
}
let pendingMobileVncOpen: PendingMobileVncOpen | null = null
const pendingOpenListeners = new Set<(workspaceKey: string) => void>()

export function setPendingMobileVncOpen(scope: MobileVncWorkspaceScope): string {
  const key = mobileVncWorkspaceKey(scope)
  pendingMobileVncOpen = { key, setAt: Date.now() }
  for (const listener of pendingOpenListeners) {
    try {
      listener(key)
    } catch {
      // Isolate subscriber errors.
    }
  }
  return key
}

export function consumePendingMobileVncOpen(scope: MobileVncWorkspaceScope): boolean {
  if (!pendingMobileVncOpen) {
    return false
  }
  const key = mobileVncWorkspaceKey(scope)
  const fresh = Date.now() - pendingMobileVncOpen.setAt <= PENDING_OPEN_TTL_MS
  const matched = fresh && pendingMobileVncOpen.key === key
  // Always clear on workspace settlement or mismatch so it never re-triggers later.
  pendingMobileVncOpen = null
  return matched
}

export function clearPendingMobileVncOpen(): void {
  pendingMobileVncOpen = null
}

export function subscribePendingMobileVncOpen(
  listener: (workspaceKey: string) => void
): () => void {
  pendingOpenListeners.add(listener)
  return () => {
    pendingOpenListeners.delete(listener)
  }
}

// Active VNC workspace key for left-sidebar active highlight across native & WebShell panes.
let activeMobileVncWorkspaceKey: string | null = null
const activeWorkspaceListeners = new Set<() => void>()

export function getActiveMobileVncWorkspaceKey(): string | null {
  return activeMobileVncWorkspaceKey
}

export function setActiveMobileVncWorkspaceKey(key: string | null): void {
  if (activeMobileVncWorkspaceKey === key) {
    return
  }
  activeMobileVncWorkspaceKey = key
  for (const listener of activeWorkspaceListeners) {
    try {
      listener()
    } catch {
      // Isolate subscriber errors.
    }
  }
}

export function subscribeActiveMobileVncWorkspaceKey(listener: () => void): () => void {
  activeWorkspaceListeners.add(listener)
  return () => {
    activeWorkspaceListeners.delete(listener)
  }
}

const deactivateListeners = new Set<(workspaceKey: string) => void>()

export function requestDeactivateMobileVnc(workspaceKey: string): void {
  for (const listener of deactivateListeners) {
    try {
      listener(workspaceKey)
    } catch {
      // Isolate subscriber errors.
    }
  }
}

export function subscribeDeactivateMobileVnc(
  listener: (workspaceKey: string) => void
): () => void {
  deactivateListeners.add(listener)
  return () => {
    deactivateListeners.delete(listener)
  }
}

export function resetOpenMobileVncTabsForTests(): void {
  openVncTabsByWorkspace.clear()
  pendingMobileVncOpen = null
  activeMobileVncWorkspaceKey = null
}
