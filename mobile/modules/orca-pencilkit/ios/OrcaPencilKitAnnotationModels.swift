import PencilKit
import UIKit

enum OrcaAnnotationTool: Int, CaseIterable {
  case pen = 0
  case arrow = 1
  case text = 2
}

struct OrcaAnnotationArrow: Equatable {
  let id: UUID
  /// Normalized [0, 1] start point in the oriented base image coordinate space.
  let start: CGPoint
  /// Normalized [0, 1] end point in the oriented base image coordinate space.
  let end: CGPoint

  init(id: UUID = UUID(), start: CGPoint, end: CGPoint) {
    self.id = id
    self.start = start
    self.end = end
  }
}

struct OrcaAnnotationText: Equatable {
  let id: UUID
  let text: String
  /// Normalized [0, 1] anchor center in the oriented base image coordinate space.
  var anchor: CGPoint

  init(id: UUID = UUID(), text: String, anchor: CGPoint) {
    self.id = id
    self.text = text
    self.anchor = anchor
  }
}

struct OrcaAnnotationSnapshot {
  let canonicalDrawing: PKDrawing
  let arrows: [OrcaAnnotationArrow]
  let texts: [OrcaAnnotationText]
}

enum OrcaAnnotationGeometry {
  static let canonicalMaxDimension: CGFloat = 1000.0
  static let minArrowLengthPoints: CGFloat = 14.0

  /// Canonical logical coordinate size preserving the exact aspect ratio of the normalized image.
  /// Storing PencilKit strokes in this canonical space avoids cumulative drift across rotations.
  static func canonicalSize(for imageSize: CGSize) -> CGSize {
    let width = max(imageSize.width, 1)
    let height = max(imageSize.height, 1)
    let longest = max(width, height)
    let scale = canonicalMaxDimension / longest
    return CGSize(width: width * scale, height: height * scale)
  }

  static func aspectFitRect(for imageSize: CGSize, in containerBounds: CGRect) -> CGRect {
    guard imageSize.width > 0, imageSize.height > 0,
      containerBounds.width > 0, containerBounds.height > 0
    else {
      return .zero
    }
    let scale = min(
      containerBounds.width / imageSize.width,
      containerBounds.height / imageSize.height
    )
    let fittedWidth = imageSize.width * scale
    let fittedHeight = imageSize.height * scale
    let originX = containerBounds.minX + (containerBounds.width - fittedWidth) * 0.5
    let originY = containerBounds.minY + (containerBounds.height - fittedHeight) * 0.5
    return CGRect(x: originX, y: originY, width: fittedWidth, height: fittedHeight)
  }

  static func normalizedPoint(fromLocal point: CGPoint, in size: CGSize) -> CGPoint {
    guard size.width > 0, size.height > 0 else {
      return CGPoint(x: 0.5, y: 0.5)
    }
    let nx = min(max(point.x / size.width, 0), 1)
    let ny = min(max(point.y / size.height, 0), 1)
    return CGPoint(x: nx, y: ny)
  }

  static func localPoint(fromNormalized point: CGPoint, in size: CGSize) -> CGPoint {
    CGPoint(x: point.x * size.width, y: point.y * size.height)
  }

  static func isSignificantArrow(
    start: CGPoint,
    end: CGPoint,
    in size: CGSize,
    zoomScale: CGFloat = 1.0,
    minLength: CGFloat = minArrowLengthPoints
  ) -> Bool {
    let p0 = localPoint(fromNormalized: start, in: size)
    let p1 = localPoint(fromNormalized: end, in: size)
    let effectiveScale = max(zoomScale, 0.01)
    let dx = (p1.x - p0.x) * effectiveScale
    let dy = (p1.y - p0.y) * effectiveScale
    return hypot(dx, dy) >= minLength
  }
}

struct OrcaAnnotationTextLayout {
  let pillRect: CGRect
  let textRect: CGRect
  let font: UIFont
  let cornerRadius: CGFloat
  let borderWidth: CGFloat
}

enum OrcaAnnotationRenderer {
  private static let accentColor = UIColor(
    red: 1.0,
    green: 59.0 / 255.0,
    blue: 48.0 / 255.0,
    alpha: 1.0
  )

  static func drawArrow(
    _ arrow: OrcaAnnotationArrow,
    in size: CGSize,
    context: CGContext,
    isPreview: Bool = false
  ) {
    let start = OrcaAnnotationGeometry.localPoint(fromNormalized: arrow.start, in: size)
    let end = OrcaAnnotationGeometry.localPoint(fromNormalized: arrow.end, in: size)
    let dx = end.x - start.x
    let dy = end.y - start.y
    let length = hypot(dx, dy)
    guard length >= 2 else { return }

    let minEdge = max(min(size.width, size.height), 1)
    let shaftWidth = max(3.0, minEdge * 0.0095)
    let headLength = min(length * 0.55, max(shaftWidth * 4.2, minEdge * 0.038))
    let headHalfWidth = headLength * 0.42
    let haloPadding = max(1.8, shaftWidth * 0.55)

    let ux = dx / length
    let uy = dy / length
    let px = -uy
    let py = ux

    let headBase = CGPoint(x: end.x - ux * headLength, y: end.y - uy * headLength)
    let shaftEnd = CGPoint(x: end.x - ux * (headLength * 0.78), y: end.y - uy * (headLength * 0.78))
    let leftWing = CGPoint(x: headBase.x + px * headHalfWidth, y: headBase.y + py * headHalfWidth)
    let rightWing = CGPoint(x: headBase.x - px * headHalfWidth, y: headBase.y - py * headHalfWidth)

    let headPath = CGMutablePath()
    headPath.move(to: end)
    headPath.addLine(to: leftWing)
    headPath.addLine(to: rightWing)
    headPath.closeSubpath()

    context.saveGState()
    let alpha: CGFloat = isPreview ? 0.85 : 1.0

    // Outer white halo so the arrow remains immediately legible on dark and light screenshots.
    context.setLineCap(.round)
    context.setLineJoin(.round)
    context.setStrokeColor(UIColor.white.withAlphaComponent(0.96 * alpha).cgColor)
    context.setLineWidth(shaftWidth + haloPadding * 2)
    context.beginPath()
    context.move(to: start)
    context.addLine(to: shaftEnd)
    context.strokePath()

    context.setLineWidth(haloPadding * 2)
    context.addPath(headPath)
    context.strokePath()

    // High-contrast red shaft and solid arrowhead.
    let fillColor = accentColor.withAlphaComponent(alpha).cgColor
    context.setStrokeColor(fillColor)
    context.setLineWidth(shaftWidth)
    context.beginPath()
    context.move(to: start)
    context.addLine(to: shaftEnd)
    context.strokePath()

    context.setFillColor(fillColor)
    context.addPath(headPath)
    context.fillPath()

    context.restoreGState()
  }

  static func textLayout(for item: OrcaAnnotationText, in size: CGSize) -> OrcaAnnotationTextLayout {
    let minEdge = max(min(size.width, size.height), 1)
    let fontSize = max(13.0, minEdge * 0.036)
    let font = UIFont.systemFont(ofSize: fontSize, weight: .bold)
    let padX = fontSize * 0.62
    let padY = fontSize * 0.34
    let margin = max(6.0, minEdge * 0.014)
    let maxTextWidth = max(40.0, size.width - margin * 2 - padX * 2)

    let paragraph = NSMutableParagraphStyle()
    paragraph.alignment = .center
    paragraph.lineBreakMode = .byWordWrapping
    let attrs: [NSAttributedString.Key: Any] = [
      .font: font,
      .paragraphStyle: paragraph,
    ]
    let measured = (item.text as NSString).boundingRect(
      with: CGSize(width: maxTextWidth, height: max(size.height * 0.5, fontSize * 4)),
      options: [.usesLineFragmentOrigin, .usesFontLeading],
      attributes: attrs,
      context: nil
    )
    let textWidth = ceil(measured.width)
    let textHeight = ceil(measured.height)
    let pillWidth = min(size.width - margin * 2, textWidth + padX * 2)
    let pillHeight = min(size.height - margin * 2, textHeight + padY * 2)

    let center = OrcaAnnotationGeometry.localPoint(fromNormalized: item.anchor, in: size)
    let clampedMinX = margin
    let clampedMaxX = max(margin, size.width - margin - pillWidth)
    let clampedMinY = margin
    let clampedMaxY = max(margin, size.height - margin - pillHeight)

    let originX = min(max(center.x - pillWidth * 0.5, clampedMinX), clampedMaxX)
    let originY = min(max(center.y - pillHeight * 0.5, clampedMinY), clampedMaxY)
    let pillRect = CGRect(x: originX, y: originY, width: pillWidth, height: pillHeight)
    let textRect = CGRect(
      x: pillRect.minX + (pillRect.width - textWidth) * 0.5,
      y: pillRect.minY + (pillRect.height - textHeight) * 0.5,
      width: textWidth,
      height: textHeight
    )
    let cornerRadius = min(pillHeight * 0.45, fontSize * 0.55)
    let borderWidth = max(1.5, fontSize * 0.1)

    return OrcaAnnotationTextLayout(
      pillRect: pillRect,
      textRect: textRect,
      font: font,
      cornerRadius: cornerRadius,
      borderWidth: borderWidth
    )
  }

  static func drawText(
    _ item: OrcaAnnotationText,
    in size: CGSize,
    context: CGContext
  ) {
    let layout = textLayout(for: item, in: size)
    let pillPath = UIBezierPath(roundedRect: layout.pillRect, cornerRadius: layout.cornerRadius)

    context.saveGState()
    context.setShadow(
      offset: CGSize(width: 0, height: max(1.5, layout.borderWidth)),
      blur: max(3.0, layout.borderWidth * 2.4),
      color: UIColor.black.withAlphaComponent(0.32).cgColor
    )
    context.setFillColor(accentColor.withAlphaComponent(0.94).cgColor)
    context.addPath(pillPath.cgPath)
    context.fillPath()
    context.restoreGState()

    context.saveGState()
    context.setStrokeColor(UIColor.white.withAlphaComponent(0.95).cgColor)
    context.setLineWidth(layout.borderWidth)
    context.addPath(pillPath.cgPath)
    context.strokePath()
    context.restoreGState()

    let paragraph = NSMutableParagraphStyle()
    paragraph.alignment = .center
    paragraph.lineBreakMode = .byWordWrapping
    let attrs: [NSAttributedString.Key: Any] = [
      .font: layout.font,
      .foregroundColor: UIColor.white,
      .paragraphStyle: paragraph,
    ]
    UIGraphicsPushContext(context)
    (item.text as NSString).draw(
      with: layout.textRect,
      options: [.usesLineFragmentOrigin, .usesFontLeading],
      attributes: attrs,
      context: nil
    )
    UIGraphicsPopContext()
  }

  static func hitTestText(
    at localPoint: CGPoint,
    texts: [OrcaAnnotationText],
    in size: CGSize,
    zoomScale: CGFloat = 1.0
  ) -> Int? {
    let hitPadding = max(8.0, 12.0 / max(zoomScale, 0.25))
    for index in texts.indices.reversed() {
      let layout = textLayout(for: texts[index], in: size)
      if layout.pillRect.insetBy(dx: -hitPadding, dy: -hitPadding).contains(localPoint) {
        return index
      }
    }
    return nil
  }
}
