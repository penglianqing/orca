import ExpoModulesCore
import UIKit

struct OrcaPencilKitOpenOptions: Record {
  @Field var title: String?
  @Field var cancelLabel: String?
  @Field var doneLabel: String?
  @Field var undoLabel: String?
  @Field var redoLabel: String?
  @Field var clearLabel: String?
  @Field var resetViewLabel: String?
}

struct OrcaPencilKitAnnotateOptions: Record {
  @Field var sourceUri: String?
  @Field var sourceBase64: String?
  @Field var title: String?
  @Field var cancelLabel: String?
  @Field var doneLabel: String?
  @Field var undoLabel: String?
  @Field var redoLabel: String?
  @Field var clearLabel: String?
  @Field var resetViewLabel: String?
  @Field var penLabel: String?
  @Field var arrowLabel: String?
  @Field var textLabel: String?
  @Field var textPlaceholder: String?
  @Field var textConfirmLabel: String?
}

public class OrcaPencilKitModule: Module {
  private var isPresenting = false

  public func definition() -> ModuleDefinition {
    Name("OrcaPencilKit")

    Function("isSupported") { () -> Bool in
      UIDevice.current.userInterfaceIdiom == .pad
    }

    AsyncFunction("openCanvas") { (options: OrcaPencilKitOpenOptions?, promise: Promise) in
      guard UIDevice.current.userInterfaceIdiom == .pad else {
        promise.reject(OrcaPencilKitUnsupportedException())
        return
      }
      guard !self.isPresenting else {
        promise.reject(OrcaPencilKitBusyException())
        return
      }
      guard let presenter = self.activeTopViewController() else {
        promise.reject(OrcaPencilKitPresenterUnavailableException())
        return
      }

      // Ensure any active keyboard/input responder in the active window scene is dismissed first.
      presenter.view.window?.endEditing(true)

      // Clean up stale temp exports from previous sessions without touching active draft files.
      DispatchQueue.global(qos: .utility).async {
        OrcaPencilKitExporter.cleanupStaleTemporaryDrawings()
      }

      let copy = OrcaPencilKitCanvasCopy.resolved(
        title: options?.title,
        cancelLabel: options?.cancelLabel,
        doneLabel: options?.doneLabel,
        undoLabel: options?.undoLabel,
        redoLabel: options?.redoLabel,
        clearLabel: options?.clearLabel,
        resetViewLabel: options?.resetViewLabel
      )

      self.isPresenting = true
      let module = self
      let canvasController = OrcaPencilKitCanvasViewController(copy: copy) { [weak module] outcome in
        module?.isPresenting = false
        switch outcome {
        case .exported(let result):
          promise.resolve(result.dictionary)
        case .cancelled:
          promise.resolve(nil)
        case .failed(let error):
          promise.reject("ORCA_PENCILKIT_EXPORT_FAILED", error.localizedDescription)
        }
      }

      let navigationController = UINavigationController(rootViewController: canvasController)
      navigationController.modalPresentationStyle = .fullScreen
      navigationController.isModalInPresentation = true
      presenter.present(navigationController, animated: true)
    }.runOnQueue(.main)

    AsyncFunction("annotateImage") { (options: OrcaPencilKitAnnotateOptions, promise: Promise) in
      guard UIDevice.current.userInterfaceIdiom == .pad else {
        promise.reject(OrcaPencilKitUnsupportedException())
        return
      }
      guard !self.isPresenting else {
        promise.reject(OrcaPencilKitBusyException())
        return
      }
      guard let presenter = self.activeTopViewController() else {
        promise.reject(OrcaPencilKitPresenterUnavailableException())
        return
      }

      let baseImage: UIImage
      do {
        baseImage = try OrcaPencilKitExporter.loadNormalizedImage(
          sourceUri: options.sourceUri,
          sourceBase64: options.sourceBase64
        )
      } catch {
        promise.reject("ORCA_PENCILKIT_INVALID_SOURCE", error.localizedDescription)
        return
      }

      presenter.view.window?.endEditing(true)

      DispatchQueue.global(qos: .utility).async {
        OrcaPencilKitExporter.cleanupStaleTemporaryDrawings()
      }

      let copy = OrcaPencilKitAnnotateCopy.resolved(
        title: options.title,
        cancelLabel: options.cancelLabel,
        doneLabel: options.doneLabel,
        undoLabel: options.undoLabel,
        redoLabel: options.redoLabel,
        clearLabel: options.clearLabel,
        resetViewLabel: options.resetViewLabel,
        penLabel: options.penLabel,
        arrowLabel: options.arrowLabel,
        textLabel: options.textLabel,
        textPlaceholder: options.textPlaceholder,
        textConfirmLabel: options.textConfirmLabel
      )

      self.isPresenting = true
      let module = self
      let annotateController = OrcaPencilKitAnnotateViewController(
        baseImage: baseImage,
        copy: copy
      ) { [weak module] outcome in
        module?.isPresenting = false
        switch outcome {
        case .exported(let result):
          var payload = result.dictionary
          payload["cancelled"] = false
          promise.resolve(payload)
        case .cancelled:
          promise.resolve(["cancelled": true])
        case .failed(let error):
          promise.reject("ORCA_PENCILKIT_ANNOTATE_FAILED", error.localizedDescription)
        }
      }

      let navigationController = UINavigationController(rootViewController: annotateController)
      navigationController.modalPresentationStyle = .fullScreen
      navigationController.isModalInPresentation = true
      presenter.present(navigationController, animated: true)
    }.runOnQueue(.main)
  }

  private func activeTopViewController() -> UIViewController? {
    let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
    let orderedScenes =
      scenes.filter { $0.activationState == .foregroundActive } +
      scenes.filter { $0.activationState == .foregroundInactive }

    for scene in orderedScenes {
      if let keyWindow = scene.windows.first(where: { $0.isKeyWindow && !$0.isHidden }),
        let root = keyWindow.rootViewController
      {
        return topPresentedController(from: root)
      }
    }
    for scene in orderedScenes {
      if let visibleWindow = scene.windows.first(where: { !$0.isHidden && $0.rootViewController != nil }),
        let root = visibleWindow.rootViewController
      {
        return topPresentedController(from: root)
      }
    }
    if let fallback = appContext?.utilities?.currentViewController() {
      return topPresentedController(from: fallback)
    }
    return nil
  }

  private func topPresentedController(from controller: UIViewController) -> UIViewController {
    var current = controller
    while let presented = current.presentedViewController, !presented.isBeingDismissed {
      current = presented
    }
    return current
  }
}

final class OrcaPencilKitUnsupportedException: Exception, @unchecked Sendable {
  override var reason: String {
    "PencilKit drawing canvas is only available on iPad"
  }
}

final class OrcaPencilKitBusyException: Exception, @unchecked Sendable {
  override var reason: String {
    "A drawing canvas is already presented"
  }
}

final class OrcaPencilKitPresenterUnavailableException: Exception, @unchecked Sendable {
  override var reason: String {
    "No active window scene is available to present the drawing canvas"
  }
}
