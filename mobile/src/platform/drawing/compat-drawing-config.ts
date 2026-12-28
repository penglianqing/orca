import type { Translate } from '../../i18n/mobile-i18n'
import {
  BRIDGE_MEDIA_ANNOTATE_VERB,
  BRIDGE_MEDIA_DRAW_VERB
} from '../../mobile-web-shell/bridge/native-capabilities/bridge-media-verbs'

export type CompatDrawingConfig = {
  readonly enableCreateDrawing: '1' | '0'
  readonly enableAnnotate: '1' | '0'
  readonly sheetTitle: string
  readonly photosLabel: string
  readonly filesLabel: string
  readonly drawingLabel: string
  readonly annotateLabel: string
  readonly removeImageLabel: string
  readonly removeFilePrefix: string
  readonly removeFileSuffix: string
  readonly uploadingImageLabel: string
  readonly uploadingFilePrefix: string
}

const FILE_NAME_SENTINEL = '__ORCA_FILE_NAME__'

function splitTemplate(rendered: string): { readonly prefix: string; readonly suffix: string } {
  const index = rendered.indexOf(FILE_NAME_SENTINEL)
  if (index === -1) {
    return { prefix: rendered, suffix: '' }
  }
  return {
    prefix: rendered.slice(0, index),
    suffix: rendered.slice(index + FILE_NAME_SENTINEL.length)
  }
}

/**
 * Enables the legacy-bundle iPad PencilKit compatibility bridge only when:
 * 1) This device is an iPad with the native PencilKit module compiled in and supported,
 * 2) The active web-shell route supports `native.media.pick`, and
 * 3) The loaded desktop web bundle does NOT yet declare `native.media.draw` and/or `native.media.annotate`.
 */
export function resolveCompatDrawingConfig(args: {
  readonly drawingSupported: boolean
  readonly annotateSupported?: boolean
  readonly routeGrants: readonly string[]
  readonly t: Translate
}): CompatDrawingConfig | null {
  const annotateSupported = args.annotateSupported ?? args.drawingSupported
  if (
    (!args.drawingSupported && !annotateSupported) ||
    !args.routeGrants.includes('native.media.pick')
  ) {
    return null
  }
  const needsDrawCompat =
    args.drawingSupported && !args.routeGrants.includes(BRIDGE_MEDIA_DRAW_VERB)
  const needsAnnotateCompat =
    annotateSupported && !args.routeGrants.includes(BRIDGE_MEDIA_ANNOTATE_VERB)
  if (!needsDrawCompat && !needsAnnotateCompat) {
    return null
  }

  const removeFileParts = splitTemplate(
    args.t('chat.composerAttachments.removeFile', 'Remove {{name}}', {
      name: FILE_NAME_SENTINEL
    })
  )
  const uploadingFileParts = splitTemplate(
    args.t('chat.composerAttachments.uploadingFile', 'Uploading {{name}}', {
      name: FILE_NAME_SENTINEL
    })
  )

  return {
    enableCreateDrawing: needsDrawCompat ? '1' : '0',
    enableAnnotate: needsAnnotateCompat ? '1' : '0',
    sheetTitle: args.t('chat.composer.addToMessage', 'Add to message'),
    photosLabel: args.t('session.nativeChatAttachActions.photos', 'Photos'),
    filesLabel: args.t('session.nativeChatAttachActions.files', 'Files'),
    drawingLabel: args.t('session.nativeChatAttachActions.createDrawing', 'Create Drawing'),
    annotateLabel: args.t('chat.composerAttachments.annotateImage', 'Annotate'),
    removeImageLabel: args.t('chat.composerAttachments.removeImage', 'Remove image'),
    removeFilePrefix: removeFileParts.prefix,
    removeFileSuffix: removeFileParts.suffix,
    uploadingImageLabel: args.t('chat.composerAttachments.uploadingImage', 'Uploading image'),
    uploadingFilePrefix: uploadingFileParts.prefix
  }
}
