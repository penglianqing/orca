import { useMemo, useRef, useState } from 'react'
import type {
  OrcaMobileWebShellViewHandle,
  OrcaMobileWebShellViewProps
} from '../../modules/orca-mobile-web-shell/src/index'
import { resolveCompatIpadUxConfig } from '../bigbang/compat-ipad-ux-config'
import { MobileBigBangModal } from '../bigbang/MobileBigBangModal'
import type { Translate } from '../i18n/mobile-i18n'
import type { BridgeInitRoute } from '../mobile-web-shell/bridge/protocol/bridge-init-route'
import { resolveCompatDrawingConfig } from '../platform/drawing/compat-drawing-config'
import {
  isNativePencilKitAnnotationSupported,
  isNativePencilKitDrawingSupported
} from '../platform/drawing/native-pencilkit'
import { chatPaneKey } from '#shared/agent-session/view/chat-pane-address'
import { dispatchCompatSessionNavigation } from './compat-session-route'
import { useCompatVncBridge } from '../vnc/use-compat-vnc-bridge'
import { useCompatBuild8Bridge } from './use-compat-build8-bridge'

export function useShellCompatLayer(args: {
  readonly hostId: string
  readonly colorScheme: 'dark' | 'light'
  readonly pageRoute: BridgeInitRoute
  readonly pageVersion: number | null
  readonly routeGrants: readonly string[]
  readonly overlay: boolean
  readonly t: Translate
  readonly compatDrawingArm: { readonly arm: () => void; readonly disarm: () => void }
  readonly publishRouteRef: { readonly current: ((next: BridgeInitRoute) => void) | null }
  readonly openPageRoute: (href: string, replace?: boolean) => void
}) {
  const {
    hostId,
    colorScheme,
    pageRoute,
    pageVersion,
    routeGrants,
    overlay,
    t,
    compatDrawingArm,
    publishRouteRef,
    openPageRoute
  } = args

  const compatDrawingConfig = useMemo(
    () =>
      resolveCompatDrawingConfig({
        drawingSupported: isNativePencilKitDrawingSupported(),
        annotateSupported: isNativePencilKitAnnotationSupported(),
        routeGrants,
        t
      }),
    [routeGrants, t]
  )
  const compatVnc = useCompatVncBridge({
    hostId,
    initialPathname: pageRoute.pathname,
    initialParams: pageRoute.params,
    t
  })
  const compatIpadUxConfig = useMemo(() => resolveCompatIpadUxConfig(t), [t])
  const [compatBigBangText, setCompatBigBangText] = useState<string | null>(null)
  const compatBigBangTextRef = useRef<string | null>(null)
  compatBigBangTextRef.current = compatBigBangText
  const viewRef = useRef<OrcaMobileWebShellViewHandle | null>(null)

  const compatBuild8 = useCompatBuild8Bridge({
    hostId,
    colorScheme,
    initialPathname: pageRoute.pathname,
    initialParams: pageRoute.params ?? {},
    t,
    viewRef,
    onEscapeDismissBigBang: () => {
      if (compatBigBangTextRef.current !== null) {
        setCompatBigBangText(null)
        return true
      }
      return false
    },
    onRewriteToHomeChat: (worktreeId, chatSessionId) => {
      dispatchCompatSessionNavigation({
        hostId,
        pageRoute,
        pageVersion,
        target: { worktreeId, paneKey: chatPaneKey(chatSessionId) },
        publishRoute: publishRouteRef.current,
        openPageRoute
      })
    },
    onOpenDashboardCard: (target) => {
      dispatchCompatSessionNavigation({
        hostId,
        pageRoute,
        pageVersion,
        target,
        publishRoute: publishRouteRef.current,
        openPageRoute
      })
    }
  })

  const viewProps: Partial<OrcaMobileWebShellViewProps> = {
    compatDrawingConfig,
    onCompatDrawingAction: (event) => {
      if (event.nativeEvent.action === 'arm') {
        compatDrawingArm.arm()
      } else {
        compatDrawingArm.disarm()
      }
    },
    compatVncConfig: compatVnc.compatVncConfig,
    onCompatVncEvent: (event) => {
      compatVnc.handleCompatVncEvent(event.nativeEvent)
    },
    compatIpadUxConfig,
    onCompatIpadUxEvent: (event) => {
      if (event.nativeEvent.action === 'openBigBang' && event.nativeEvent.text.trim()) {
        setCompatBigBangText(event.nativeEvent.text)
      }
    },
    compatBuild8Config: compatBuild8.compatBuild8Config,
    onCompatBuild8Event: (event) => {
      compatBuild8.handleCompatBuild8Event(event.nativeEvent)
    }
  }

  const overlays = overlay ? null : (
    <>
      {compatVnc.overlay}
      {compatBigBangText ? (
        <MobileBigBangModal
          visible
          text={compatBigBangText}
          onClose={() => {
            setCompatBigBangText(null)
            setTimeout(() => compatBuild8.focusComposerInWebShell(), 80)
          }}
        />
      ) : null}
    </>
  )

  return {
    viewRef,
    viewProps,
    overlays,
    recordPageLocation: (href: string) => {
      compatVnc.recordPageLocation(href)
      compatBuild8.recordPageLocation(href)
    },
    rewriteRouteHref: compatBuild8.rewriteRouteHref,
    handleBridgeRpcResponse: compatBuild8.handleBridgeRpcResponse,
    handleBridgeSubscriptionEvent: compatBuild8.handleBridgeSubscriptionEvent
  }
}
