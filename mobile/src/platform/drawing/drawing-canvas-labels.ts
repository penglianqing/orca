import { translate, type Translate } from '../../i18n/mobile-i18n'
import type { DrawingCanvasLabels } from './pencilkit-availability'

/** Localized toolbar copy passed into the native PencilKit modal so it follows Orca's UI locale. */
export function drawingCanvasLabels(t: Translate = translate): DrawingCanvasLabels {
  return {
    title: t('session.nativeChatAttachActions.createDrawing', 'Create Drawing'),
    cancelLabel: t('common.cancel', 'Cancel'),
    doneLabel: t('common.done', 'Done'),
    undoLabel: t('session.drawingCanvas.undo', 'Undo'),
    redoLabel: t('session.drawingCanvas.redo', 'Redo'),
    clearLabel: t('session.drawingCanvas.clear', 'Clear')
  }
}
