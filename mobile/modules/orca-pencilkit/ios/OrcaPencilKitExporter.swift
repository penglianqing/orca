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
