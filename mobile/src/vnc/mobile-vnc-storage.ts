import AsyncStorage from '@react-native-async-storage/async-storage'
import { normalizeMobileVncUrl } from './mobile-vnc-url'

const STORAGE_KEY_PREFIX = 'orca.mobile.vnc.url.v1:'

/**
 * Stable workspace scope matching Orca's per-workspace draft scoping so local and remote
 * execution hosts with identical worktree IDs never collide.
 */
export type MobileVncWorkspaceScope = {
  readonly hostId: string
  readonly executionHost?: string
  readonly worktreeId: string
}

export function mobileVncWorkspaceKey(scope: MobileVncWorkspaceScope): string {
  return `${STORAGE_KEY_PREFIX}${encodeURIComponent(scope.hostId)}:${encodeURIComponent(
    scope.executionHost ?? ''
  )}:${encodeURIComponent(scope.worktreeId)}`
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

export async function saveMobileVncUrl(
  scope: MobileVncWorkspaceScope,
  rawUrl: string
): Promise<string> {
  const normalized = normalizeMobileVncUrl(rawUrl)
  if (!normalized.ok) {
    throw new Error(`Invalid VNC URL (${normalized.reason})`)
  }
  await AsyncStorage.setItem(mobileVncWorkspaceKey(scope), normalized.url)
  return normalized.url
}

export async function clearMobileVncUrl(scope: MobileVncWorkspaceScope): Promise<void> {
  await AsyncStorage.removeItem(mobileVncWorkspaceKey(scope))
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

export function resetOpenMobileVncTabsForTests(): void {
  openVncTabsByWorkspace.clear()
}
