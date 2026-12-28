import { useMemo } from 'react'
import { Platform } from 'react-native'
import {
  OrcaPencilKit,
  type OrcaPencilKitAnnotateOptions,
  type OrcaPencilKitAnnotateResult,
  type OrcaPencilKitDrawingResult
} from '../../../modules/orca-pencilkit/src/index'
import {
  BRIDGE_MEDIA_ANNOTATE_VERB,
  BRIDGE_MEDIA_DRAW_VERB
} from '../../mobile-web-shell/bridge/native-capabilities/bridge-media-verbs'
import {
  isPencilKitAnnotationAvailable,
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

export function isNativePencilKitAnnotationSupported(): boolean {
  return isPencilKitAnnotationAvailable(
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

export async function openNativePencilKitAnnotate(
  options: OrcaPencilKitAnnotateOptions
): Promise<OrcaPencilKitAnnotateResult> {
  if (!isNativePencilKitAnnotationSupported() || OrcaPencilKit === null) {
    return { cancelled: true }
  }
  return OrcaPencilKit.annotateImage(options)
}

type ShellGrants = {
  readonly routeGrants: readonly string[]
  readonly pageRouteGrants: readonly { pathname: string; grants: readonly string[] }[]
}

/** Drops drawing and annotation where the device is not an iPad with PencilKit compiled in. */
export function withSupportedDrawing(
  grants: ShellGrants,
  supported: boolean = isNativePencilKitDrawingSupported(),
  annotateSupported: boolean = supported && isNativePencilKitAnnotationSupported()
): ShellGrants {
  if (supported && annotateSupported) {
    return grants
  }
  const filterGrants = (names: readonly string[]) =>
    names.filter(
      (name) =>
        (supported || name !== BRIDGE_MEDIA_DRAW_VERB) &&
        (annotateSupported || name !== BRIDGE_MEDIA_ANNOTATE_VERB)
    )
  return {
    routeGrants: filterGrants(grants.routeGrants),
    pageRouteGrants: grants.pageRouteGrants.map((route) => ({
      ...route,
      grants: filterGrants(route.grants)
    }))
  }
}

export function useSupportedDrawing({ routeGrants, pageRouteGrants }: ShellGrants): ShellGrants {
  return useMemo(
    () => withSupportedDrawing({ routeGrants, pageRouteGrants }),
    [routeGrants, pageRouteGrants]
  )
}
