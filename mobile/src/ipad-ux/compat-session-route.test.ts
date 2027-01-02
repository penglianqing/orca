import { describe, expect, it, vi } from 'vitest'
import { readBridgeRouteUpdate } from '../mobile-web-shell/bridge/page-lifecycle/bridge-route-update'
import type { BridgeInitRoute } from '../mobile-web-shell/bridge/protocol/bridge-init-route'
import {
  buildCompatSessionTargetHref,
  dispatchCompatSessionNavigation
} from './compat-session-route'

describe('compat-session-route (Build 12 cross-bot & bot-item navigation)', () => {
  it('routes cross-bot dashboard card jumps through params.open on wide host documents so bridge-route-update accepts them', () => {
    const held: BridgeInitRoute = {
      pathname: '/h/host-1',
      params: { hostId: 'host-1' }
    }
    const published: BridgeInitRoute[] = []
    const openPageRoute = vi.fn()

    dispatchCompatSessionNavigation({
      hostId: 'host-1',
      pageRoute: held,
      pageVersion: 8,
      target: {
        worktreeId: 'folder:bot-a',
        paneKey: 'structured-agent-session-side-42:main'
      },
      publishRoute: (next) => published.push(next),
      openPageRoute,
      intent: 'intent-1'
    })

    expect(openPageRoute).not.toHaveBeenCalled()
    expect(published).toHaveLength(1)
    const nextRoute = published[0]!
    // Must keep the SAME pathname as held so bridge-route-update NEVER refuses with 'not-this-screen'
    expect(nextRoute.pathname).toBe(held.pathname)
    expect(nextRoute.params?.open).toBe(
      '/h/host-1/session/folder%3Abot-a?openIntent=intent-1&paneKey=structured-agent-session-side-42%3Amain&paneIntent=intent-1'
    )
    const verdict = readBridgeRouteUpdate({ held, next: nextRoute, deliverable: true })
    expect(verdict.kind).toBe('send')
  })

  it('routes Bot needs_you item cards with paneKey=bot-item:<uid> cleanly through params.open', () => {
    const held: BridgeInitRoute = {
      pathname: '/h/host-1',
      params: { hostId: 'host-1' }
    }
    const published: BridgeInitRoute[] = []

    dispatchCompatSessionNavigation({
      hostId: 'host-1',
      pageRoute: held,
      pageVersion: 8,
      target: {
        worktreeId: 'folder:bot-a',
        paneKey: 'bot-item:uid-69'
      },
      publishRoute: (next) => published.push(next),
      openPageRoute: vi.fn(),
      intent: 'intent-2'
    })

    expect(published[0]?.params?.open).toBe(
      buildCompatSessionTargetHref(
        'host-1',
        { worktreeId: 'folder:bot-a', paneKey: 'bot-item:uid-69' },
        'intent-2'
      )
    )
    expect(published[0]?.params?.open).toContain('paneKey=bot-item%3Auid-69')
  })

  it('falls back to openPageRoute when jumping to a different worktree from a narrow session document', () => {
    const held: BridgeInitRoute = {
      pathname: '/h/host-1/session/wt-old',
      params: { hostId: 'host-1', worktreeId: 'wt-old' }
    }
    const publishRoute = vi.fn()
    const openPageRoute = vi.fn()

    dispatchCompatSessionNavigation({
      hostId: 'host-1',
      pageRoute: held,
      pageVersion: 8,
      target: { worktreeId: 'wt-new' },
      publishRoute,
      openPageRoute,
      intent: 'intent-3'
    })

    expect(publishRoute).not.toHaveBeenCalled()
    expect(openPageRoute).toHaveBeenCalledWith('/h/host-1/session/wt-new?openIntent=intent-3')
  })

  it('updates pane params in place when already on the target session document', () => {
    const held: BridgeInitRoute = {
      pathname: '/h/host-1/session/folder%3Abot-a',
      params: { hostId: 'host-1', worktreeId: 'folder:bot-a' }
    }
    const published: BridgeInitRoute[] = []

    dispatchCompatSessionNavigation({
      hostId: 'host-1',
      pageRoute: held,
      pageVersion: 8,
      target: { worktreeId: 'folder:bot-a', paneKey: 'bot-item:uid-69' },
      publishRoute: (next) => published.push(next),
      openPageRoute: vi.fn(),
      intent: 'intent-4'
    })

    expect(published).toHaveLength(1)
    expect(published[0]?.pathname).toBe(held.pathname)
    expect(published[0]?.params?.paneKey).toBe('bot-item:uid-69')
    expect(readBridgeRouteUpdate({ held, next: published[0]!, deliverable: true }).kind).toBe(
      'send'
    )
  })
})
