import type { Translate } from '../../i18n/mobile-i18n'
import { BRIDGE_MEDIA_DRAW_VERB } from '../../mobile-web-shell/bridge/native-capabilities/bridge-media-verbs'

export type CompatDrawingConfig = {
  readonly sheetTitle: string
  readonly photosLabel: string
  readonly filesLabel: string
  readonly drawingLabel: string
}

/**
 * Enables the legacy-bundle iPad drawing compatibility bridge only when:
 * 1) This device is an iPad with the native PencilKit module compiled in and supported,
 * 2) The active web-shell route supports `native.media.pick`, and
 * 3) The loaded desktop web bundle does NOT yet declare `native.media.draw` natively.
 */
export function resolveCompatDrawingConfig(args: {
  readonly drawingSupported: boolean
  readonly routeGrants: readonly string[]
  readonly t: Translate
}): CompatDrawingConfig | null {
  if (
    !args.drawingSupported ||
    !args.routeGrants.includes('native.media.pick') ||
    args.routeGrants.includes(BRIDGE_MEDIA_DRAW_VERB)
  ) {
    return null
  }
  return {
    sheetTitle: args.t('chat.composer.addToMessage', 'Add to message'),
    photosLabel: args.t('session.nativeChatAttachActions.photos', 'Photos'),
    filesLabel: args.t('session.nativeChatAttachActions.files', 'Files'),
    drawingLabel: args.t('session.nativeChatAttachActions.createDrawing', 'Create Drawing')
  }
}
