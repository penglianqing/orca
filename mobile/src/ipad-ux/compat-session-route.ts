import { LOCAL_EXECUTION_HOST_ID } from '#shared/execution-host/execution-host'
import {
  BRIDGE_OPEN_INTENT_ROUTE_PARAM,
  BRIDGE_OPEN_ROUTE_PARAM
} from '../mobile-web-shell/bridge/page-lifecycle/bridge-route-update'
import type { BridgeInitRoute } from '../mobile-web-shell/bridge/protocol/bridge-init-route'
import { mobileSessionPathname } from '../session/mobile-session-route'
import { nextPaneIntent, SESSION_PANE_INTENT_PARAM } from '../session/session-pane-intent'
import { MOBILE_WEB_PAGE_VERSION_OPENS_TARGETS } from '../transport/web-bundle/mobile-web-bundle-compat'

export type CompatSessionNavTarget = Readonly<{
  readonly worktreeId: string
  readonly paneKey?: string
  readonly botItem?: string
  readonly executionHost?: string
}>

export function buildCompatSessionTargetHref(
  hostId: string,
  target: CompatSessionNavTarget,
  intent = nextPaneIntent()
): string {
  const pathname = mobileSessionPathname(hostId, target.worktreeId)
  const query = new URLSearchParams()
  query.set(BRIDGE_OPEN_INTENT_ROUTE_PARAM, intent)
  if (target.paneKey) {
    query.set('paneKey', target.paneKey)
    query.set(SESSION_PANE_INTENT_PARAM, intent)
  }
  if (target.botItem) {
    query.set('botItem', target.botItem)
  }
  if (target.executionHost && target.executionHost !== LOCAL_EXECUTION_HOST_ID) {
    query.set('executionHost', target.executionHost)
  }
  const search = query.toString()
  return search ? `${pathname}?${search}` : pathname
}

/**
 * Route a compat-bridge jump (dashboard card, workspace card, Bot item, or Home Chat rewrite)
 * through the exact transport the mounted WebShell document accepts:
 * 1. Wide host document (`/h/<hostId>`, `pageVersion >= 2`): publishes `params.open = targetHref`
 *    on the SAME `pathname` so `bridge-route-update` sends it and `useShellOpenTarget` switches
 *    in-place inside the split view without ever being refused with `not-this-screen`.
 * 2. Same session document (`/h/<hostId>/session/<sameWorktree>`): publishes updated pane/item
 *    params on the same `pathname`.
 * 3. Different document (e.g. narrow session jumping to another worktree, or older page bundle):
 *    calls `openPageRoute(targetHref)` through Expo Router.
 */
export function dispatchCompatSessionNavigation(args: {
  readonly hostId: string
  readonly pageRoute: BridgeInitRoute
  readonly pageVersion: number | null
  readonly target: CompatSessionNavTarget
  readonly publishRoute: ((next: BridgeInitRoute) => void) | null
  readonly openPageRoute: (href: string) => void
  readonly intent?: string
}): void {
  const { hostId, pageRoute, pageVersion, target, publishRoute, openPageRoute } = args
  if (!target.worktreeId) {
    return
  }
  const intent = args.intent ?? nextPaneIntent()
  const hostPathname = `/h/${encodeURIComponent(hostId)}`
  const targetPathname = mobileSessionPathname(hostId, target.worktreeId)
  const targetHref = buildCompatSessionTargetHref(hostId, target, intent)

  const canOpenInHostDocument =
    pageRoute.pathname === hostPathname &&
    pageVersion !== null &&
    pageVersion >= MOBILE_WEB_PAGE_VERSION_OPENS_TARGETS &&
    publishRoute !== null

  if (canOpenInHostDocument) {
    publishRoute({
      pathname: pageRoute.pathname,
      params: {
        ...pageRoute.params,
        [BRIDGE_OPEN_ROUTE_PARAM]: targetHref
      }
    })
    return
  }

  if (pageRoute.pathname === targetPathname && publishRoute !== null) {
    const nextParams: Record<string, string | undefined> = {
      ...pageRoute.params,
      [BRIDGE_OPEN_INTENT_ROUTE_PARAM]: intent,
      paneKey: target.paneKey ?? undefined,
      [SESSION_PANE_INTENT_PARAM]: target.paneKey ? intent : undefined,
      botItem: target.botItem ?? undefined
    }
    const cleanParams: Record<string, string> = {}
    for (const [k, v] of Object.entries(nextParams)) {
      if (typeof v === 'string' && v.length > 0) {
        cleanParams[k] = v
      }
    }
    publishRoute({
      pathname: pageRoute.pathname,
      params: cleanParams
    })
    return
  }

  openPageRoute(targetHref)
}
