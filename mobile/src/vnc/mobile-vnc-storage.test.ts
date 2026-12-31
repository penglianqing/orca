import AsyncStorage from '@react-native-async-storage/async-storage'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  clearMobileVncUrl,
  closeOpenMobileVncUrl,
  consumePendingMobileVncOpen,
  getOpenMobileVncUrl,
  listMobileVncBindings,
  mobileVncWorkspaceKey,
  parseMobileVncWorkspaceKey,
  readMobileVncUrl,
  resetOpenMobileVncTabsForTests,
  saveMobileVncUrl,
  setOpenMobileVncUrl,
  setPendingMobileVncOpen,
  subscribeMobileVncBindings
} from './mobile-vnc-storage'

const store = vi.hoisted(() => new Map<string, string>())

vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: async (key: string) => store.get(key) ?? null,
    setItem: async (key: string, value: string) => {
      store.set(key, value)
    },
    removeItem: async (key: string) => {
      store.delete(key)
    },
    getAllKeys: async () => [...store.keys()],
    multiGet: async (keys: readonly string[]) =>
      keys.map((key): [string, string | null] => [key, store.get(key) ?? null])
  }
}))

describe('mobile-vnc-storage', () => {
  beforeEach(() => {
    store.clear()
    resetOpenMobileVncTabsForTests()
  })

  it('isolates bound URLs across workspaces, execution hosts, and bots', async () => {
    const macWorkspace = { hostId: 'host-1', executionHost: undefined, worktreeId: 'wt-mac' }
    const cpuWorkspace = { hostId: 'host-1', executionHost: 'remote-cpu', worktreeId: 'wt-mac' }
    const botA = { hostId: 'host-1', executionHost: undefined, worktreeId: 'folder:bot-a' }
    const botB = { hostId: 'host-1', executionHost: undefined, worktreeId: 'folder:bot-b' }

    expect(new Set([
      mobileVncWorkspaceKey(macWorkspace),
      mobileVncWorkspaceKey(cpuWorkspace),
      mobileVncWorkspaceKey(botA),
      mobileVncWorkspaceKey(botB)
    ]).size).toBe(4)

    await saveMobileVncUrl(macWorkspace, 'https://mac.example.com:33000/?view=deep-connect&type=vnc')
    await saveMobileVncUrl(cpuWorkspace, 'https://cpu.example.com:33000/?view=deep-connect&type=vnc')
    await saveMobileVncUrl(botA, 'https://bot-a.example.com/vnc')

    expect(await readMobileVncUrl(macWorkspace)).toBe(
      'https://mac.example.com:33000/?view=deep-connect&type=vnc'
    )
    expect(await readMobileVncUrl(cpuWorkspace)).toBe(
      'https://cpu.example.com:33000/?view=deep-connect&type=vnc'
    )
    expect(await readMobileVncUrl(botA)).toBe('https://bot-a.example.com/vnc')
    expect(await readMobileVncUrl(botB)).toBeNull()
  })

  it('supports updating and clearing a workspace binding without affecting others', async () => {
    const ws1 = { hostId: 'host-1', worktreeId: 'wt-1' }
    const ws2 = { hostId: 'host-1', worktreeId: 'wt-2' }

    await saveMobileVncUrl(ws1, 'vnc1.example.com:33000')
    await saveMobileVncUrl(ws2, 'vnc2.example.com:33000')

    await saveMobileVncUrl(ws1, 'https://vnc1-new.example.com:33000/?view=vnc')
    expect(await readMobileVncUrl(ws1)).toBe('https://vnc1-new.example.com:33000/?view=vnc')

    await clearMobileVncUrl(ws1)
    expect(await readMobileVncUrl(ws1)).toBeNull()
    expect(await readMobileVncUrl(ws2)).toBe('https://vnc2.example.com:33000/')
  })

  it('rejects unsafe stored values and rejects saving invalid URLs', async () => {
    const ws = { hostId: 'host-1', worktreeId: 'wt-1' }
    await expect(saveMobileVncUrl(ws, 'javascript:alert(1)')).rejects.toThrow(/Invalid VNC URL/)

    await AsyncStorage.setItem(mobileVncWorkspaceKey(ws), 'file:///etc/passwd')
    expect(await readMobileVncUrl(ws)).toBeNull()
  })

  it('tracks open local VNC tabs in memory per workspace independently of saved bindings', async () => {
    const ws = { hostId: 'host-1', worktreeId: 'wt-1' }
    await saveMobileVncUrl(ws, 'https://vnc.example.com/desktop')
    setOpenMobileVncUrl(ws, 'https://vnc.example.com/desktop')
    expect(getOpenMobileVncUrl(ws)).toBe('https://vnc.example.com/desktop')

    closeOpenMobileVncUrl(ws)
    expect(getOpenMobileVncUrl(ws)).toBeNull()
    expect(await readMobileVncUrl(ws)).toBe('https://vnc.example.com/desktop')
  })

  it('lists all valid bound workspaces with host scoping and round-trips encoded keys', async () => {
    const macWs = { hostId: 'host-1', executionHost: undefined, worktreeId: 'wt-orca' }
    const cpuWs = { hostId: 'host-1', executionHost: 'runtime:cpu-1', worktreeId: 'folder:codex' }
    const otherHostWs = { hostId: 'host-2', executionHost: undefined, worktreeId: 'wt-other' }

    expect(parseMobileVncWorkspaceKey(mobileVncWorkspaceKey(macWs))).toEqual(macWs)
    expect(parseMobileVncWorkspaceKey(mobileVncWorkspaceKey(cpuWs))).toEqual(cpuWs)
    expect(parseMobileVncWorkspaceKey('unrelated.key')).toBeNull()

    await saveMobileVncUrl(macWs, 'https://mac.example.com:33000/?type=vnc')
    await saveMobileVncUrl(cpuWs, 'https://cpu.example.com/desktop')
    await saveMobileVncUrl(otherHostWs, 'https://other.example.com/vnc')
    await AsyncStorage.setItem('unrelated.pref', 'true')
    await AsyncStorage.setItem(
      mobileVncWorkspaceKey({ hostId: 'host-1', worktreeId: 'wt-bad' }),
      'javascript:alert(1)'
    )

    const host1Bindings = await listMobileVncBindings('host-1')
    expect(host1Bindings).toHaveLength(2)
    expect(host1Bindings.map((b) => ({
      hostId: b.hostId,
      executionHost: b.executionHost,
      worktreeId: b.worktreeId,
      hostLabel: b.hostLabel
    }))).toEqual([
      {
        hostId: 'host-1',
        executionHost: undefined,
        worktreeId: 'wt-orca',
        hostLabel: 'mac.example.com'
      },
      {
        hostId: 'host-1',
        executionHost: 'runtime:cpu-1',
        worktreeId: 'folder:codex',
        hostLabel: 'cpu.example.com'
      }
    ])

    const allBindings = await listMobileVncBindings()
    expect(allBindings).toHaveLength(3)
  })

  it('notifies subscribers immediately on save and clear, and consumes pending opens once', async () => {
    const listener = vi.fn()
    const unsubscribe = subscribeMobileVncBindings(listener)

    const ws1 = { hostId: 'host-1', worktreeId: 'wt-1' }
    const ws2 = { hostId: 'host-1', worktreeId: 'wt-2' }

    await saveMobileVncUrl(ws1, 'https://vnc.example.com/a')
    expect(listener).toHaveBeenCalledTimes(1)

    await clearMobileVncUrl(ws1)
    expect(listener).toHaveBeenCalledTimes(2)

    unsubscribe()
    await saveMobileVncUrl(ws2, 'https://vnc.example.com/b')
    expect(listener).toHaveBeenCalledTimes(2)

    setPendingMobileVncOpen(ws2)
    expect(consumePendingMobileVncOpen(ws2)).toBe(true)
    // One-shot: second consume must not re-trigger.
    expect(consumePendingMobileVncOpen(ws2)).toBe(false)

    // Navigating to a different workspace clears any stale pending open.
    setPendingMobileVncOpen(ws2)
    expect(consumePendingMobileVncOpen(ws1)).toBe(false)
    expect(consumePendingMobileVncOpen(ws2)).toBe(false)
  })
})
