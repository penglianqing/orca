export const LOCAL_VNC_TAB_PREFIX = 'local-vnc:'

export type MobileLocalVncTab = {
  readonly type: 'local-vnc'
  readonly id: string
  readonly title: string
  readonly url: string
  readonly isActive: boolean
}

export function mobileLocalVncTabId(worktreeId: string): string {
  return `${LOCAL_VNC_TAB_PREFIX}${worktreeId}`
}

export function isMobileLocalVncTab<T extends { readonly type: string }>(
  tab: T | null | undefined
): tab is Extract<T, { readonly type: 'local-vnc' }> {
  return tab?.type === 'local-vnc'
}

export function isMobileLocalVncTabId(tabId: string | null | undefined): boolean {
  return typeof tabId === 'string' && tabId.startsWith(LOCAL_VNC_TAB_PREFIX)
}

export function createMobileLocalVncTab(
  worktreeId: string,
  url: string,
  isActive = false
): MobileLocalVncTab {
  return {
    type: 'local-vnc',
    id: mobileLocalVncTabId(worktreeId),
    title: 'VNC',
    url,
    isActive
  }
}

/**
 * Merge a client-only local VNC tab into a host tab strip without mutating host tabs.
 * Host snapshots never contain local VNC tabs; keeping `isActive: false` ensures the host's
 * snapshotActive stays authoritative unless the device explicitly selected the local VNC tab.
 */
export function mergeOpenLocalVncTab<T extends { readonly type: string; readonly id: string }>(
  tabs: readonly T[],
  openLocalVncTab: (T & MobileLocalVncTab) | null
): T[] {
  const withoutLocalVnc = tabs.filter((tab) => tab.type !== 'local-vnc')
  if (!openLocalVncTab) {
    return withoutLocalVnc.length === tabs.length ? [...tabs] : withoutLocalVnc
  }
  return [...withoutLocalVnc, { ...openLocalVncTab, isActive: false }]
}
