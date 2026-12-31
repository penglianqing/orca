import { describe, expect, it } from 'vitest'
import type { Translate } from '../i18n/mobile-i18n'
import { parseCompatVncWorkspaceFromHref, resolveCompatVncConfig } from './compat-vnc-config'

const t = ((_key: string, fallback: string, vars?: Record<string, string | number>) => {
  if (!vars) {
    return fallback
  }
  return fallback.replace(/\{\{(\w+)\}\}/g, (_, k: string) => String(vars[k] ?? ''))
}) as Translate

describe('parseCompatVncWorkspaceFromHref', () => {
  it('parses regular workspaces, remote executionHost workspaces, and Bot home folders', () => {
    expect(
      parseCompatVncWorkspaceFromHref('/h/host-1/session/wt-mac?name=mac', 'fallback')
    ).toEqual({
      hostId: 'host-1',
      executionHost: undefined,
      worktreeId: 'wt-mac',
      workspaceName: 'mac'
    })

    expect(
      parseCompatVncWorkspaceFromHref(
        '/h/host-1/session/wt-cpu?executionHost=remote-cpu&name=cpu',
        'fallback'
      )
    ).toEqual({
      hostId: 'host-1',
      executionHost: 'remote-cpu',
      worktreeId: 'wt-cpu',
      workspaceName: 'cpu'
    })

    expect(
      parseCompatVncWorkspaceFromHref(
        '/h/host-1/session/folder%3Abot-home?name=Assistant',
        'fallback'
      )
    ).toEqual({
      hostId: 'host-1',
      executionHost: undefined,
      worktreeId: 'folder:bot-home',
      workspaceName: 'Assistant'
    })

    expect(parseCompatVncWorkspaceFromHref('/h/host-1', 'host-1')).toBeNull()
  })
})

describe('resolveCompatVncConfig', () => {
  it('splits count and close templates cleanly for WebShell DOM matching', () => {
    const cfg = resolveCompatVncConfig({
      enabled: true,
      vncOpen: true,
      vncActive: true,
      boundHostLabel: 'vnc.example.com',
      workspaceName: 'mac',
      t
    })
    expect(cfg).toMatchObject({
      enabled: '1',
      vncOpen: '1',
      vncActive: '1',
      boundHostLabel: 'vnc.example.com',
      workspaceName: 'mac',
      newTabTitle: 'New tab',
      browserLabel: 'Browser',
      terminalLabel: 'Terminal',
      vncLabel: 'VNC',
      tabCountPrefix: '',
      tabCountSuffix: ' tabs',
      closeTabPrefix: 'Close ',
      closeTabSuffix: '',
      closeVncLabel: 'Close VNC',
      backToPrefix: 'Back to ',
      backToSuffix: ''
    })
  })
})
