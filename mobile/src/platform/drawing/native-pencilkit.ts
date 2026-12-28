import { useMemo } from 'react'
import { Platform } from 'react-native'
import {
  OrcaPencilKit,
  type OrcaPencilKitDrawingResult
} from '../../../modules/orca-pencilkit/src/index'
import { BRIDGE_MEDIA_DRAW_VERB } from '../../mobile-web-shell/bridge/native-capabilities/bridge-media-verbs'
import {
  isPencilKitDrawingAvailable,
  type DrawingCanvasLabels
} from './pencilkit-availability'

export function isNativePencilKitDrawingSupported(): boolean {
  return isPencilKitDrawingAvailable(
    {
      OS: Platform.OS,
      isPad: Platform.OS === 'ios' ? Platform.isPad : false
    },
    OrcaPencilKit
  )
}

export async function openNativePencilKitCanvas(
  labels?: Partial<DrawingCanvasLabels>
): Promise<OrcaPencilKitDrawingResult | null> {
  if (!isNativePencilKitDrawingSupported() || OrcaPencilKit === null) {
    return null
  }
  return OrcaPencilKit.openCanvas(labels)
}

type ShellGrants = {
  readonly routeGrants: readonly string[]
  readonly pageRouteGrants: readonly { pathname: string; grants: readonly string[] }[]
}

/** Drops drawing where the device is not an iPad with PencilKit compiled in. */
export function withSupportedDrawing(
  grants: ShellGrants,
  supported: boolean = isNativePencilKitDrawingSupported()
): ShellGrants {
  if (supported) {
    return grants
  }
  const withoutDraw = (names: readonly string[]) =>
    names.filter((name) => name !== BRIDGE_MEDIA_DRAW_VERB)
  return {
    routeGrants: withoutDraw(grants.routeGrants),
    pageRouteGrants: grants.pageRouteGrants.map((route) => ({
      ...route,
      grants: withoutDraw(route.grants)
    }))
  }
}

export function useSupportedDrawing({ routeGrants, pageRouteGrants }: ShellGrants): ShellGrants {
  return useMemo(
    () => withSupportedDrawing({ routeGrants, pageRouteGrants }),
    [routeGrants, pageRouteGrants]
  )
}
