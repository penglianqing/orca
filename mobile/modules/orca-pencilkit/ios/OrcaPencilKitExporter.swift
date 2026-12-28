import ExpoModulesCore
import PencilKit
import UIKit

struct OrcaPencilKitExportResult {
  let uri: String
  let width: Int
  let height: Int
  let mimeType: String

  var dictionary: [String: Any] {
    [
      "uri": uri,
      "width": width,
      "height": height,
      "mimeType": mimeType,
    ]
  }
}

enum OrcaPencilKitExporter {
  static let defaultPaddingPoints: CGFloat = 28
  // Keep exported PNGs within 2048px and aligned with Orca's 2000px agent image long-edge cap
  // so lossless stroke drawings upload without JPEG re-encoding artifacts.
  static let maxPixelDimension: Int = 2000
  // Annotated screenshots keep original aspect ratio and cap the longest edge at 2048px without upscaling.
  static let annotateMaxPixelDimension: Int = 2048
  // Sweep only files older than 24h so drawings held in pending drafts or retry queues survive.
  static let staleFileMaxAgeSeconds: TimeInterval = 24 * 60 * 60

  static var tempDirectoryURL: URL {
    FileManager.default.temporaryDirectory
      .appendingPathComponent("orca-pencilkit-drawings", isDirectory: true)
  }

  static func export(
    drawing: PKDrawing,
    traitCollection: UITraitCollection,
    backgroundColor: UIColor,
    displayScale: CGFloat,
    paddingPoints: CGFloat = defaultPaddingPoints,
    maxPixelDimension: Int = maxPixelDimension
  ) throws -> OrcaPencilKitExportResult {
    let rawBounds = drawing.bounds.standardized
    guard !drawing.strokes.isEmpty, !rawBounds.isEmpty, rawBounds.width > 0, rawBounds.height > 0 else {
      throw OrcaPencilKitEmptyDrawingException()
    }

    let contentRect = CGRect(
      x: rawBounds.origin.x,
      y: rawBounds.origin.y,
      width: max(rawBounds.width, 1),
      height: max(rawBounds.height, 1)
    )
    let cropRect = contentRect.insetBy(dx: -paddingPoints, dy: -paddingPoints)
    let longestSidePoints = max(cropRect.width, cropRect.height)
    let baseScale = max(displayScale > 0 ? displayScale : 2.0, 2.0)
    let maxAllowedScale = CGFloat(maxPixelDimension) / max(longestSidePoints, 1)
    let effectiveScale = max(min(baseScale, maxAllowedScale), 1.0 / max(longestSidePoints, 1))

    let finalWidth = max(1, min(Int(ceil(cropRect.width * effectiveScale)), maxPixelDimension))
    let finalHeight = max(1, min(Int(ceil(cropRect.height * effectiveScale)), maxPixelDimension))
    let targetSize = CGSize(width: CGFloat(finalWidth), height: CGFloat(finalHeight))

    // Render ink and resolve the canvas background under the exact same traitCollection so
    // adaptive black/white ink always retains high contrast in both light and dark modes.
    var renderedInk: UIImage?
    traitCollection.performAsCurrent {
      renderedInk = drawing.image(from: cropRect, scale: effectiveScale)
    }
    guard let inkImage = renderedInk else {
      throw OrcaPencilKitExportFailedException()
    }

    let resolvedBackground = backgroundColor.resolvedColor(with: traitCollection)
    let format = UIGraphicsImageRendererFormat()
    format.scale = 1.0
    format.opaque = true

    let renderer = UIGraphicsImageRenderer(size: targetSize, format: format)
    let composited = renderer.image { context in
      resolvedBackground.setFill()
      context.fill(CGRect(origin: .zero, size: targetSize))
      inkImage.draw(in: CGRect(origin: .zero, size: targetSize))
    }

    guard let pngData = composited.pngData(), !pngData.isEmpty else {
      throw OrcaPencilKitExportFailedException()
    }

    let directory = tempDirectoryURL
    try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
    let fileURL = directory.appendingPathComponent("drawing-\(UUID().uuidString.lowercased()).png")
    try pngData.write(to: fileURL, options: [.atomic])

    return OrcaPencilKitExportResult(
      uri: fileURL.absoluteString,
      width: finalWidth,
      height: finalHeight,
      mimeType: "image/png"
    )
  }

  static func loadNormalizedImage(sourceUri: String?, sourceBase64: String?) throws -> UIImage {
    let rawData: Data
    if let trimmedBase64 = sourceBase64?.trimmingCharacters(in: .whitespacesAndNewlines),
      !trimmedBase64.isEmpty
    {
      rawData = try decodeBase64Payload(trimmedBase64)
    } else if let trimmedUri = sourceUri?.trimmingCharacters(in: .whitespacesAndNewlines),
      !trimmedUri.isEmpty
    {
      if trimmedUri.lowercased().hasPrefix("data:") {
        rawData = try decodeBase64Payload(trimmedUri)
      } else if let url = URL(string: trimmedUri), url.isFileURL {
        rawData = try Data(contentsOf: url)
      } else if trimmedUri.hasPrefix("/") {
        rawData = try Data(contentsOf: URL(fileURLWithPath: trimmedUri))
      } else {
        rawData = try decodeBase64Payload(trimmedUri)
      }
    } else {
      throw OrcaPencilKitInvalidSourceException()
    }

    guard let decoded = UIImage(data: rawData) else {
      throw OrcaPencilKitInvalidSourceException()
    }
    return normalizeOrientation(decoded)
  }

  static func normalizeOrientation(_ image: UIImage) -> UIImage {
    if image.imageOrientation == .up, let cgImage = image.cgImage {
      return UIImage(cgImage: cgImage, scale: 1.0, orientation: .up)
    }
    let pixelSize = CGSize(
      width: max(1, round(image.size.width * image.scale)),
      height: max(1, round(image.size.height * image.scale))
    )
    let format = UIGraphicsImageRendererFormat()
    format.scale = 1.0
    format.opaque = false
    let renderer = UIGraphicsImageRenderer(size: pixelSize, format: format)
    let normalized = renderer.image { _ in
      image.draw(in: CGRect(origin: .zero, size: pixelSize))
    }
    if let cgImage = normalized.cgImage {
      return UIImage(cgImage: cgImage, scale: 1.0, orientation: .up)
    }
    return normalized
  }

  private static func decodeBase64Payload(_ input: String) throws -> Data {
    let payload: String
    if input.lowercased().hasPrefix("data:"), let commaIndex = input.firstIndex(of: ",") {
      payload = String(input[input.index(after: commaIndex)...])
    } else {
      payload = input
    }
    guard let data = Data(base64Encoded: payload, options: [.ignoreUnknownCharacters]), !data.isEmpty else {
      throw OrcaPencilKitInvalidSourceException()
    }
    return data
  }

  static func exportAnnotated(
    baseImage: UIImage,
    canonicalSize: CGSize,
    canonicalDrawing: PKDrawing,
    arrows: [OrcaAnnotationArrow],
    texts: [OrcaAnnotationText],
    maxPixelDimension: Int = annotateMaxPixelDimension
  ) throws -> OrcaPencilKitExportResult {
    let hasInk =
      !canonicalDrawing.strokes.isEmpty &&
      !canonicalDrawing.bounds.standardized.isEmpty &&
      canonicalDrawing.bounds.standardized.width > 0 &&
      canonicalDrawing.bounds.standardized.height > 0
    guard hasInk || !arrows.isEmpty || !texts.isEmpty else {
      throw OrcaPencilKitEmptyDrawingException()
    }

    let sourceWidth = max(baseImage.size.width * baseImage.scale, 1)
    let sourceHeight = max(baseImage.size.height * baseImage.scale, 1)
    let longestSide = max(sourceWidth, sourceHeight)
    let scaleRatio = longestSide > CGFloat(maxPixelDimension)
      ? CGFloat(maxPixelDimension) / longestSide
      : 1.0

    let finalWidth = max(1, min(Int(round(sourceWidth * scaleRatio)), maxPixelDimension))
    let finalHeight = max(1, min(Int(round(sourceHeight * scaleRatio)), maxPixelDimension))
    let targetSize = CGSize(width: CGFloat(finalWidth), height: CGFloat(finalHeight))

    var renderedInk: UIImage?
    if hasInk, canonicalSize.width > 0, canonicalSize.height > 0 {
      let inkScale = targetSize.width / canonicalSize.width
      let lightTraits = UITraitCollection(userInterfaceStyle: .light)
      lightTraits.performAsCurrent {
        renderedInk = canonicalDrawing.image(
          from: CGRect(origin: .zero, size: canonicalSize),
          scale: inkScale
        )
      }
    }

    let format = UIGraphicsImageRendererFormat()
    format.scale = 1.0
    format.opaque = true

    let renderer = UIGraphicsImageRenderer(size: targetSize, format: format)
    let composited = renderer.image { rendererContext in
      let cgContext = rendererContext.cgContext
      UIColor.white.setFill()
      rendererContext.fill(CGRect(origin: .zero, size: targetSize))
      baseImage.draw(in: CGRect(origin: .zero, size: targetSize))
      if let inkImage = renderedInk {
        inkImage.draw(in: CGRect(origin: .zero, size: targetSize))
      }
      for arrow in arrows {
        OrcaAnnotationRenderer.drawArrow(arrow, in: targetSize, context: cgContext)
      }
      for text in texts {
        OrcaAnnotationRenderer.drawText(text, in: targetSize, context: cgContext)
      }
    }

    guard let pngData = composited.pngData(), !pngData.isEmpty else {
      throw OrcaPencilKitExportFailedException()
    }

    let directory = tempDirectoryURL
    try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
    let fileURL = directory.appendingPathComponent("orca-annotated-\(UUID().uuidString.lowercased()).png")
    try pngData.write(to: fileURL, options: [.atomic])

    return OrcaPencilKitExportResult(
      uri: fileURL.absoluteString,
      width: finalWidth,
      height: finalHeight,
      mimeType: "image/png"
    )
  }

  static func cleanupStaleTemporaryDrawings(olderThan maxAge: TimeInterval = staleFileMaxAgeSeconds) {
    let fileManager = FileManager.default
    let directory = tempDirectoryURL
    guard let files = try? fileManager.contentsOfDirectory(
      at: directory,
      includingPropertiesForKeys: [.contentModificationDateKey, .creationDateKey],
      options: [.skipsHiddenFiles]
    ) else {
      return
    }

    let cutoff = Date().addingTimeInterval(-maxAge)
    for fileURL in files where fileURL.pathExtension.lowercased() == "png" {
      let values = try? fileURL.resourceValues(forKeys: [.contentModificationDateKey, .creationDateKey])
      let timestamp = values?.contentModificationDate ?? values?.creationDate
      if let timestamp, timestamp < cutoff {
        try? fileManager.removeItem(at: fileURL)
      }
    }
  }
}

final class OrcaPencilKitEmptyDrawingException: Exception, @unchecked Sendable {
  override var reason: String {
    "Cannot export an empty drawing"
  }
}

final class OrcaPencilKitExportFailedException: Exception, @unchecked Sendable {
  override var reason: String {
    "Failed to render drawing to PNG"
  }
}

final class OrcaPencilKitInvalidSourceException: Exception, @unchecked Sendable {
  override var reason: String {
    "Could not decode source image for annotation"
  }
}
