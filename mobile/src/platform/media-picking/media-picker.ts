import {
  defaultMobileImageFileFactory,
  pickMobileImage,
  pickMobileImages,
  readUriAsBase64
} from '../../files/attachments/mobile-image-source-picker'
import { pickMobileFiles } from '../../files/attachments/mobile-file-source-picker'
import { annotateCanvasLabels } from '../drawing/drawing-canvas-labels'
import {
  isNativePencilKitAnnotationSupported,
  isNativePencilKitDrawingSupported,
  openNativePencilKitAnnotate
} from '../drawing/native-pencilkit'
import type { MediaPicker } from './media-picker-contract'

// Keep Expo picker imports in the native sibling: their codegen lookup throws in browsers.
const devicePicker: MediaPicker = {
  get canCreateDrawing(): boolean {
    return isNativePencilKitDrawingSupported()
  },
  get canAnnotateImage(): boolean {
    return isNativePencilKitAnnotationSupported()
  },
  pickImage: (source) => pickMobileImage(source),
  pickImages: (source) => pickMobileImages(source),
  annotateImage: async (sourceUri) => {
    const result = await openNativePencilKitAnnotate({
      sourceUri,
      ...annotateCanvasLabels()
    })
    if (result.cancelled) {
      return null
    }
    const base64 = await readUriAsBase64(result.uri, undefined, defaultMobileImageFileFactory)
    return base64 ? { base64, uri: result.uri, mime: result.mimeType } : null
  },
  pickFiles: () => pickMobileFiles()
}

export function useMediaPicker(): MediaPicker {
  // Reuse module functions so dependency lists do not restart effects each render.
  return devicePicker
}
