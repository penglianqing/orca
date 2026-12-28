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
  minLength: number = ANNOTATION_MIN_ARROW_LENGTH_POINTS
): boolean {
  const p0 = normalizedToLocalAnnotationPoint(start, size)
  const p1 = normalizedToLocalAnnotationPoint(end, size)
  return Math.hypot(p1.x - p0.x, p1.y - p0.y) >= minLength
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
