import PencilKit
import UIKit

struct OrcaPencilKitCanvasCopy {
  let title: String
  let cancelLabel: String
  let doneLabel: String
  let undoLabel: String
  let redoLabel: String
  let clearLabel: String

  static func resolved(
    title: String?,
    cancelLabel: String?,
    doneLabel: String?,
    undoLabel: String?,
    redoLabel: String?,
    clearLabel: String?
  ) -> OrcaPencilKitCanvasCopy {
    let prefersChinese = Locale.preferredLanguages.first?.lowercased().hasPrefix("zh") == true
    return OrcaPencilKitCanvasCopy(
      title: nonEmpty(title) ?? (prefersChinese ? "创建手绘" : "Create Drawing"),
      cancelLabel: nonEmpty(cancelLabel) ?? (prefersChinese ? "取消" : "Cancel"),
      doneLabel: nonEmpty(doneLabel) ?? (prefersChinese ? "完成" : "Done"),
      undoLabel: nonEmpty(undoLabel) ?? (prefersChinese ? "撤销" : "Undo"),
      redoLabel: nonEmpty(redoLabel) ?? (prefersChinese ? "重做" : "Redo"),
      clearLabel: nonEmpty(clearLabel) ?? (prefersChinese ? "清空" : "Clear")
    )
  }

  private static func nonEmpty(_ value: String?) -> String? {
    guard let trimmed = value?.trimmingCharacters(in: .whitespacesAndNewlines), !trimmed.isEmpty else {
      return nil
    }
    return trimmed
  }
}

enum OrcaPencilKitCanvasOutcome {
  case exported(OrcaPencilKitExportResult)
  case cancelled
  case failed(Error)
}

final class OrcaPencilKitCanvasViewController: UIViewController, PKCanvasViewDelegate, PKToolPickerObserver {
  private let copy: OrcaPencilKitCanvasCopy
  private var completion: ((OrcaPencilKitCanvasOutcome) -> Void)?

  private let canvasView = PKCanvasView()
  private let toolPicker = PKToolPicker()

  private lazy var cancelButton = UIBarButtonItem(
    title: copy.cancelLabel,
    style: .plain,
    target: self,
    action: #selector(handleCancel)
  )
  private lazy var doneButton = UIBarButtonItem(
    title: copy.doneLabel,
    style: .done,
    target: self,
    action: #selector(handleDone)
  )
  private lazy var clearButton = UIBarButtonItem(
    image: UIImage(systemName: "trash"),
    style: .plain,
    target: self,
    action: #selector(handleClear)
  )
  private lazy var undoButton = UIBarButtonItem(
    image: UIImage(systemName: "arrow.uturn.backward"),
    style: .plain,
    target: self,
    action: #selector(handleUndo)
  )
  private lazy var redoButton = UIBarButtonItem(
    image: UIImage(systemName: "arrow.uturn.forward"),
    style: .plain,
    target: self,
    action: #selector(handleRedo)
  )

  private var undoObservers: [NSObjectProtocol] = []
  private var isDismissing = false
  private var isExporting = false
  private var pendingOutcome: OrcaPencilKitCanvasOutcome?

  init(copy: OrcaPencilKitCanvasCopy, completion: @escaping (OrcaPencilKitCanvasOutcome) -> Void) {
    self.copy = copy
    self.completion = completion
    super.init(nibName: nil, bundle: nil)
  }

  @available(*, unavailable)
  required init?(coder: NSCoder) {
    fatalError("init(coder:) has not been implemented")
  }

  deinit {
    for observer in undoObservers {
      NotificationCenter.default.removeObserver(observer)
    }
    if let pending = completion {
      completion = nil
      pending(pendingOutcome ?? .cancelled)
    }
  }

  override func viewDidLoad() {
    super.viewDidLoad()
    view.backgroundColor = .systemBackground
    isModalInPresentation = true
    navigationController?.isModalInPresentation = true

    configureNavigationBar()
    configureCanvasView()
    configureUndoObservers()
    updateToolbarState()
  }

  override func viewDidAppear(_ animated: Bool) {
    super.viewDidAppear(animated)
    if !isDismissing {
      presentToolPicker()
      updateToolbarState()
    }
  }

  override func viewWillDisappear(_ animated: Bool) {
    super.viewWillDisappear(animated)
    if isBeingDismissed || navigationController?.isBeingDismissed == true {
      isDismissing = true
      hideToolPicker()
    }
  }

  override func viewDidDisappear(_ animated: Bool) {
    super.viewDidDisappear(animated)
    if isBeingDismissed || navigationController?.isBeingDismissed == true {
      finish(with: pendingOutcome ?? .cancelled)
    }
  }

  override func viewWillTransition(
    to size: CGSize,
    with coordinator: UIViewControllerTransitionCoordinator
  ) {
    super.viewWillTransition(to: size, with: coordinator)
    coordinator.animate(alongsideTransition: nil) { [weak self] _ in
      guard let self, !self.isDismissing else { return }
      self.presentToolPicker()
    }
  }

  // MARK: - Setup

  private func configureNavigationBar() {
    title = copy.title
    navigationItem.largeTitleDisplayMode = .never
    navigationItem.leftBarButtonItem = cancelButton

    clearButton.accessibilityLabel = copy.clearLabel
    undoButton.accessibilityLabel = copy.undoLabel
    redoButton.accessibilityLabel = copy.redoLabel
    doneButton.accessibilityLabel = copy.doneLabel
    cancelButton.accessibilityLabel = copy.cancelLabel

    navigationItem.rightBarButtonItems = [doneButton, clearButton, redoButton, undoButton]
  }

  private func configureCanvasView() {
    canvasView.translatesAutoresizingMaskIntoConstraints = false
    canvasView.delegate = self
    // Allow Apple Pencil, finger touch, and iPad Simulator mouse drag to draw seamlessly.
    canvasView.drawingPolicy = .anyInput
    canvasView.backgroundColor = .systemBackground
    canvasView.isOpaque = true
    canvasView.isScrollEnabled = false
    canvasView.bounces = false
    canvasView.minimumZoomScale = 1.0
    canvasView.maximumZoomScale = 1.0
    canvasView.showsHorizontalScrollIndicator = false
    canvasView.showsVerticalScrollIndicator = false
    canvasView.contentInsetAdjustmentBehavior = .never
    canvasView.accessibilityIdentifier = "orca-pencilkit-canvas"

    view.addSubview(canvasView)
    NSLayoutConstraint.activate([
      canvasView.topAnchor.constraint(equalTo: view.safeAreaLayoutGuide.topAnchor),
      canvasView.leadingAnchor.constraint(equalTo: view.leadingAnchor),
      canvasView.trailingAnchor.constraint(equalTo: view.trailingAnchor),
      canvasView.bottomAnchor.constraint(equalTo: view.bottomAnchor),
    ])

    toolPicker.addObserver(canvasView)
    toolPicker.addObserver(self)
  }

  private func configureUndoObservers() {
    let names: [Notification.Name] = [
      .NSUndoManagerDidUndoChange,
      .NSUndoManagerDidRedoChange,
      .NSUndoManagerCheckpoint,
    ]
    undoObservers = names.map { name in
      NotificationCenter.default.addObserver(
        forName: name,
        object: nil,
        queue: .main
      ) { [weak self] notification in
        guard let self,
          let manager = self.canvasView.undoManager,
          notification.object as? UndoManager === manager
        else {
          return
        }
        self.updateToolbarState()
      }
    }
  }

  private func presentToolPicker() {
    toolPicker.setVisible(true, forFirstResponder: canvasView)
    if !canvasView.isFirstResponder {
      canvasView.becomeFirstResponder()
    }
  }

  private func hideToolPicker() {
    toolPicker.setVisible(false, forFirstResponder: canvasView)
    if canvasView.isFirstResponder {
      canvasView.resignFirstResponder()
    }
  }

  // MARK: - State

  private var hasDrawableContent: Bool {
    let drawing = canvasView.drawing
    guard !drawing.strokes.isEmpty else {
      return false
    }
    let bounds = drawing.bounds.standardized
    return !bounds.isEmpty && bounds.width > 0 && bounds.height > 0
  }

  private func updateToolbarState() {
    let hasContent = hasDrawableContent
    doneButton.isEnabled = hasContent && !isExporting
    clearButton.isEnabled = hasContent && !isExporting
    undoButton.isEnabled = (canvasView.undoManager?.canUndo ?? false) && !isExporting
    redoButton.isEnabled = (canvasView.undoManager?.canRedo ?? false) && !isExporting
  }

  private func replaceDrawing(_ drawing: PKDrawing) {
    let previous = canvasView.drawing
    canvasView.undoManager?.registerUndo(withTarget: self) { target in
      target.replaceDrawing(previous)
    }
    canvasView.drawing = drawing
    updateToolbarState()
  }

  private func finish(with outcome: OrcaPencilKitCanvasOutcome) {
    guard let callback = completion else {
      return
    }
    completion = nil
    callback(outcome)
  }

  // MARK: - PKCanvasViewDelegate

  func canvasViewDrawingDidChange(_ canvasView: PKCanvasView) {
    updateToolbarState()
  }

  // MARK: - Actions

  @objc private func handleUndo() {
    canvasView.undoManager?.undo()
    updateToolbarState()
  }

  @objc private func handleRedo() {
    canvasView.undoManager?.redo()
    updateToolbarState()
  }

  @objc private func handleClear() {
    guard hasDrawableContent else {
      return
    }
    replaceDrawing(PKDrawing())
  }

  @objc private func handleCancel() {
    guard !isExporting else {
      return
    }
    isDismissing = true
    pendingOutcome = .cancelled
    hideToolPicker()
    dismiss(animated: true) { [weak self] in
      self?.finish(with: .cancelled)
    }
  }

  @objc private func handleDone() {
    guard hasDrawableContent, !isExporting else {
      return
    }
    isExporting = true
    updateToolbarState()

    let displayScale = view.window?.screen.scale ?? traitCollection.displayScale
    let backgroundColor = canvasView.backgroundColor ?? .systemBackground
    let outcome: OrcaPencilKitCanvasOutcome
    do {
      let exported = try OrcaPencilKitExporter.export(
        drawing: canvasView.drawing,
        traitCollection: traitCollection,
        backgroundColor: backgroundColor,
        displayScale: displayScale
      )
      outcome = .exported(exported)
    } catch {
      outcome = .failed(error)
    }

    isDismissing = true
    pendingOutcome = outcome
    hideToolPicker()
    dismiss(animated: true) { [weak self] in
      self?.finish(with: outcome)
    }
  }
}
