import { requireOptionalNativeModule, type NativeModule } from 'expo-modules-core'

export type OrcaPencilKitCanvasOptions = {
  readonly title?: string
  readonly cancelLabel?: string
  readonly doneLabel?: string
  readonly undoLabel?: string
  readonly redoLabel?: string
  readonly clearLabel?: string
  readonly resetViewLabel?: string
}

export type OrcaPencilKitDrawingResult = {
  readonly uri: string
  readonly width: number
  readonly height: number
  readonly mimeType: 'image/png'
}

export type OrcaPencilKitAnnotateOptions = OrcaPencilKitCanvasOptions & {
  readonly sourceUri?: string
  readonly sourceBase64?: string
  readonly penLabel?: string
  readonly arrowLabel?: string
  readonly textLabel?: string
  readonly textPlaceholder?: string
  readonly textConfirmLabel?: string
}

export type OrcaPencilKitAnnotateResult =
  | { readonly cancelled: true }
  | (OrcaPencilKitDrawingResult & { readonly cancelled?: false })

declare class OrcaPencilKitModule extends NativeModule {
  isSupported(): boolean
  openCanvas(options?: OrcaPencilKitCanvasOptions): Promise<OrcaPencilKitDrawingResult | null>
  annotateImage(options: OrcaPencilKitAnnotateOptions): Promise<OrcaPencilKitAnnotateResult>
}

/**
 * Null on Android, the web, and in a binary built before the module existed.
 */
export const OrcaPencilKit =
  requireOptionalNativeModule<OrcaPencilKitModule>('OrcaPencilKit')
