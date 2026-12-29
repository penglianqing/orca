export type AnnotationSize = {
  readonly width: number
  readonly height: number
}

export type AnnotationPoint = {
  readonly x: number
  readonly y: number
}

export type AnnotationRect = {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}

export const ANNOTATION_CANONICAL_MAX_DIMENSION = 1000
export const ANNOTATION_MIN_ARROW_LENGTH_POINTS = 14
export const ANNOTATION_MAX_EXPORT_DIMENSION = 2048
export const ANNOTATION_MIN_ZOOM_MULTIPLIER = 0.75
export const ANNOTATION_MAX_ZOOM_MULTIPLIER = 6

export const DRAWING_CANVAS_LOGICAL_SIZE: AnnotationSize = { width: 2400, height: 2400 }
export const DRAWING_CANVAS_MIN_ZOOM = 0.5
export const DRAWING_CANVAS_MAX_ZOOM = 4
export const DRAWING_EXPORT_PADDING_POINTS = 28
export const DRAWING_EXPORT_MAX_PIXEL_DIMENSION = 2000

export type ScrollEdgeInsets = {
  readonly top: number
  readonly left: number
  readonly bottom: number
  readonly right: number
}

/**
 * Mirrors OrcaAnnotationGeometry.canonicalSize in Swift:
 * preserves exact aspect ratio with longest side scaled to 1000 logical units.
 */
export function annotationCanonicalSize(imageSize: AnnotationSize): AnnotationSize {
  const width = Math.max(imageSize.width, 1)
  const height = Math.max(imageSize.height, 1)
  const longest = Math.max(width, height)
  const scale = ANNOTATION_CANONICAL_MAX_DIMENSION / longest
  return {
    width: width * scale,
    height: height * scale
  }
}

/** Mirrors OrcaAnnotationGeometry.aspectFitRect in Swift. */
export function annotationAspectFitRect(
  imageSize: AnnotationSize,
  container: AnnotationRect
): AnnotationRect {
  if (
    imageSize.width <= 0 ||
    imageSize.height <= 0 ||
    container.width <= 0 ||
    container.height <= 0
  ) {
    return { x: 0, y: 0, width: 0, height: 0 }
  }
  const scale = Math.min(container.width / imageSize.width, container.height / imageSize.height)
  const width = imageSize.width * scale
  const height = imageSize.height * scale
  return {
    x: container.x + (container.width - width) * 0.5,
    y: container.y + (container.height - height) * 0.5,
    width,
    height
  }
}

/** Converts a point inside the displayed image rect to clamped [0, 1] normalized image coordinates. */
export function localToNormalizedAnnotationPoint(
  point: AnnotationPoint,
  size: AnnotationSize
): AnnotationPoint {
  if (size.width <= 0 || size.height <= 0) {
    return { x: 0.5, y: 0.5 }
  }
  return {
    x: Math.min(Math.max(point.x / size.width, 0), 1),
    y: Math.min(Math.max(point.y / size.height, 0), 1)
  }
}

/** Projects a normalized [0, 1] image coordinate into a target display or export size. */
export function normalizedToLocalAnnotationPoint(
  point: AnnotationPoint,
  size: AnnotationSize
): AnnotationPoint {
  return {
    x: point.x * size.width,
    y: point.y * size.height
  }
}

/** Maps a PencilKit point in display rect into canonical image space and back after rotation/resize. */
export function reprojectCanonicalPoint(
  localPoint: AnnotationPoint,
  sourceRect: AnnotationSize,
  canonicalSize: AnnotationSize,
  targetRect: AnnotationSize
): AnnotationPoint {
  const toCanonical = canonicalSize.width / sourceRect.width
  const canonicalX = localPoint.x * toCanonical
  const canonicalY = localPoint.y * toCanonical
  const toTarget = targetRect.width / canonicalSize.width
  return {
    x: canonicalX * toTarget,
    y: canonicalY * toTarget
  }
}

export function isSignificantAnnotationArrow(
  start: AnnotationPoint,
  end: AnnotationPoint,
  size: AnnotationSize,
  minLength: number = ANNOTATION_MIN_ARROW_LENGTH_POINTS,
  zoomScale: number = 1
): boolean {
  const p0 = normalizedToLocalAnnotationPoint(start, size)
  const p1 = normalizedToLocalAnnotationPoint(end, size)
  const effectiveScale = Math.max(zoomScale, 0.01)
  return Math.hypot((p1.x - p0.x) * effectiveScale, (p1.y - p0.y) * effectiveScale) >= minLength
}

/** Mirrors OrcaPencilKitExporter.export cropping & sizing on the 2400x2400 logical canvas. */
export function drawingExportBounds(
  drawingBounds: AnnotationRect,
  displayScale: number,
  paddingPoints: number = DRAWING_EXPORT_PADDING_POINTS,
  maxPixelDimension: number = DRAWING_EXPORT_MAX_PIXEL_DIMENSION
): { readonly cropRect: AnnotationRect; readonly pixelSize: AnnotationSize } {
  const contentWidth = Math.max(drawingBounds.width, 1)
  const contentHeight = Math.max(drawingBounds.height, 1)
  const cropRect: AnnotationRect = {
    x: drawingBounds.x - paddingPoints,
    y: drawingBounds.y - paddingPoints,
    width: contentWidth + paddingPoints * 2,
    height: contentHeight + paddingPoints * 2
  }
  const longestSidePoints = Math.max(cropRect.width, cropRect.height)
  const baseScale = Math.max(displayScale > 0 ? displayScale : 2, 2)
  const maxAllowedScale = maxPixelDimension / Math.max(longestSidePoints, 1)
  const effectiveScale = Math.max(
    Math.min(baseScale, maxAllowedScale),
    1 / Math.max(longestSidePoints, 1)
  )
  return {
    cropRect,
    pixelSize: {
      width: Math.max(1, Math.min(Math.ceil(cropRect.width * effectiveScale), maxPixelDimension)),
      height: Math.max(1, Math.min(Math.ceil(cropRect.height * effectiveScale), maxPixelDimension))
    }
  }
}

/** Mirrors OrcaPencilKitCanvasViewController overscroll insets around the 2400x2400 paper. */
export function drawingOverscrollInsets(
  viewport: AnnotationSize,
  toolPickerClearance: number,
  zoomScale: number = 1,
  canvasSize: AnnotationSize = DRAWING_CANVAS_LOGICAL_SIZE
): ScrollEdgeInsets {
  const scale = Math.max(zoomScale, DRAWING_CANVAS_MIN_ZOOM)
  const scaledW = canvasSize.width * scale
  const scaledH = canvasSize.height * scale
  const visibleH = Math.max(1, viewport.height - toolPickerClearance)
  const horizontalInset = Math.max(200, (viewport.width - scaledW) * 0.5)
  const topInset = Math.max(180, (visibleH - scaledH) * 0.5)
  const bottomInset = Math.max(240, toolPickerClearance + 160, (viewport.height - scaledH) * 0.5)
  return {
    top: topInset,
    left: horizontalInset,
    bottom: bottomInset,
    right: horizontalInset
  }
}

/** Mirrors OrcaPencilKitCanvasViewController centered contentOffset around a logical focus point. */
export function drawingCenteredOffset(
  focusPoint: AnnotationPoint,
  viewport: AnnotationSize,
  toolPickerClearance: number,
  insets: ScrollEdgeInsets,
  zoomScale: number = 1,
  canvasSize: AnnotationSize = DRAWING_CANVAS_LOGICAL_SIZE
): AnnotationPoint {
  const visibleH = Math.max(1, viewport.height - toolPickerClearance)
  const rawX = focusPoint.x * zoomScale - viewport.width * 0.5
  const rawY = focusPoint.y * zoomScale - visibleH * 0.5
  const scaledW = canvasSize.width * zoomScale
  const scaledH = canvasSize.height * zoomScale
  const minX = -insets.left
  const maxX = Math.max(minX, scaledW - viewport.width + insets.right)
  const minY = -insets.top
  const maxY = Math.max(minY, scaledH - viewport.height + insets.bottom)
  return {
    x: Math.min(Math.max(rawX, minX), maxX),
    y: Math.min(Math.max(rawY, minY), maxY)
  }
}

/** Mirrors OrcaPencilKitAnnotateViewController zoom range and overscroll inset geometry. */
export function annotationZoomRange(fitScale: number): {
  readonly minZoom: number
  readonly maxZoom: number
} {
  return {
    minZoom: fitScale * ANNOTATION_MIN_ZOOM_MULTIPLIER,
    maxZoom: fitScale * ANNOTATION_MAX_ZOOM_MULTIPLIER
  }
}

export function annotationOverscrollInsets(
  viewport: AnnotationSize,
  safeTop: number,
  safeBottom: number
): ScrollEdgeInsets {
  const visibleHeight = Math.max(1, viewport.height - safeBottom)
  const horizontalInset = viewport.width * 0.5
  return {
    top: Math.max(visibleHeight * 0.45, safeTop),
    left: horizontalInset,
    bottom: Math.max(viewport.height - visibleHeight * 0.5, safeBottom + 60),
    right: horizontalInset
  }
}

export function annotationCenteredOffset(
  canonicalSize: AnnotationSize,
  zoomScale: number,
  fitBounds: AnnotationRect
): AnnotationPoint {
  const scaledW = canonicalSize.width * zoomScale
  const scaledH = canonicalSize.height * zoomScale
  return {
    x: scaledW * 0.5 - (fitBounds.x + fitBounds.width * 0.5),
    y: scaledH * 0.5 - (fitBounds.y + fitBounds.height * 0.5)
  }
}

export function annotationOverlayContentScaleFactor(
  screenScale: number,
  zoomScale: number,
  fitScale: number
): number {
  const relativeZoom = fitScale > 0 ? zoomScale / fitScale : 1
  return Math.min(screenScale * Math.min(Math.max(relativeZoom, 1), 3), 6)
}

/** Mirrors OrcaPencilKitExporter.exportAnnotated sizing: preserves ratio, caps <= 2048px, never upscales. */
export function annotationExportSize(
  imageSize: AnnotationSize,
  maxPixelDimension: number = ANNOTATION_MAX_EXPORT_DIMENSION
): AnnotationSize {
  const width = Math.max(imageSize.width, 1)
  const height = Math.max(imageSize.height, 1)
  const longest = Math.max(width, height)
  const ratio = longest > maxPixelDimension ? maxPixelDimension / longest : 1
  return {
    width: Math.max(1, Math.min(Math.round(width * ratio), maxPixelDimension)),
    height: Math.max(1, Math.min(Math.round(height * ratio), maxPixelDimension))
  }
}
