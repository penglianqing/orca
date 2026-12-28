export type PencilKitPlatform = {
  readonly OS: string
  readonly isPad?: boolean
}

export type PencilKitNativeModuleLike = {
  isSupported(): boolean
} | null

export type DrawingCanvasLabels = {
  readonly title: string
  readonly cancelLabel: string
  readonly doneLabel: string
  readonly undoLabel: string
  readonly redoLabel: string
  readonly clearLabel: string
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
