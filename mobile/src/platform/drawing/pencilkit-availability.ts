export type PencilKitPlatform = {
  readonly OS: string
  readonly isPad?: boolean
}

export type PencilKitNativeModuleLike = {
  isSupported(): boolean
  annotateImage?: unknown
} | null

export type DrawingCanvasLabels = {
  readonly title: string
  readonly cancelLabel: string
  readonly doneLabel: string
  readonly undoLabel: string
  readonly redoLabel: string
  readonly clearLabel: string
}

export type AnnotateCanvasLabels = DrawingCanvasLabels & {
  readonly penLabel: string
  readonly arrowLabel: string
  readonly textLabel: string
  readonly textPlaceholder: string
  readonly textConfirmLabel: string
}

/** Create Drawing is offered only on iPad when the native PencilKit module is compiled in and supported. */
export function isPencilKitDrawingAvailable(
  platform: PencilKitPlatform,
  nativeModule: PencilKitNativeModuleLike
): boolean {
  if (platform.OS !== 'ios' || platform.isPad !== true || nativeModule === null) {
    return false
  }
  try {
    return nativeModule.isSupported() === true
  } catch {
    return false
  }
}

/** Image annotation requires an iPad PencilKit build exposing `annotateImage`. */
export function isPencilKitAnnotationAvailable(
  platform: PencilKitPlatform,
  nativeModule: PencilKitNativeModuleLike
): boolean {
  if (!isPencilKitDrawingAvailable(platform, nativeModule) || nativeModule === null) {
    return false
  }
  return typeof nativeModule.annotateImage === 'function'
}
