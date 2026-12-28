import { translate, type Translate } from '../../i18n/mobile-i18n'
import type { AnnotateCanvasLabels, DrawingCanvasLabels } from './pencilkit-availability'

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

/** Localized toolbar and tool-mode copy for the native screenshot annotation modal. */
export function annotateCanvasLabels(t: Translate = translate): AnnotateCanvasLabels {
  return {
    title: t('session.drawingCanvas.annotateTitle', 'Annotate'),
    cancelLabel: t('common.cancel', 'Cancel'),
    doneLabel: t('common.done', 'Done'),
    undoLabel: t('session.drawingCanvas.undo', 'Undo'),
    redoLabel: t('session.drawingCanvas.redo', 'Redo'),
    clearLabel: t('session.drawingCanvas.clear', 'Clear'),
    penLabel: t('session.drawingCanvas.pen', 'Pen'),
    arrowLabel: t('session.drawingCanvas.arrow', 'Arrow'),
    textLabel: t('session.drawingCanvas.text', 'Text'),
    textPlaceholder: t('session.drawingCanvas.textPlaceholder', 'Add label…'),
    textConfirmLabel: t('session.drawingCanvas.addText', 'Add')
  }
}
