import { requireOptionalNativeModule, type NativeModule } from 'expo-modules-core'

export type OrcaPencilKitCanvasOptions = {
  readonly title?: string
  readonly cancelLabel?: string
  readonly doneLabel?: string
  readonly undoLabel?: string
  readonly redoLabel?: string
  readonly clearLabel?: string
}

export type OrcaPencilKitDrawingResult = {
  readonly uri: string
  readonly width: number
  readonly height: number
  readonly mimeType: 'image/png'
}

declare class OrcaPencilKitModule extends NativeModule {
  isSupported(): boolean
  openCanvas(options?: OrcaPencilKitCanvasOptions): Promise<OrcaPencilKitDrawingResult | null>
}

/**
 * Null on Android, the web, and in a binary built before the module existed.
 */
export const OrcaPencilKit =
  requireOptionalNativeModule<OrcaPencilKitModule>('OrcaPencilKit')
