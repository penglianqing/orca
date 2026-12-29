import PencilKit
import UIKit

struct OrcaPencilKitCanvasCopy {
  let title: String
  let cancelLabel: String
  let doneLabel: String
  let undoLabel: String
  let redoLabel: String
  let clearLabel: String
  let resetViewLabel: String

  static func resolved(
    title: String?,
    cancelLabel: String?,
    doneLabel: String?,
    undoLabel: String?,
    redoLabel: String?,
    clearLabel: String?,
    resetViewLabel: String?
  ) -> OrcaPencilKitCanvasCopy {
    let preferred = Locale.preferredLanguages.first?.lowercased() ?? "en"
    let isTraditionalChinese =
      preferred.hasPrefix("zh-hant") || preferred.contains("-tw") || preferred.contains("-hk") || preferred.contains("-mo")
    let isChinese = preferred.hasPrefix("zh")

    func localized(_ en: String, _ zh: String, _ zhHant: String) -> String {
      if isTraditionalChinese { return zhHant }
      if isChinese { return zh }
      return en
    }

    return OrcaPencilKitCanvasCopy(
      title: nonEmpty(title) ?? localized("Create Drawing", "创建手绘", "建立手繪"),
      cancelLabel: nonEmpty(cancelLabel) ?? localized("Cancel", "取消", "取消"),
      doneLabel: nonEmpty(doneLabel) ?? localized("Done", "完成", "完成"),
      undoLabel: nonEmpty(undoLabel) ?? localized("Undo", "撤销", "還原"),
      redoLabel: nonEmpty(redoLabel) ?? localized("Redo", "重做", "重做"),
      clearLabel: nonEmpty(clearLabel) ?? localized("Clear", "清空", "清除"),
      resetViewLabel: nonEmpty(resetViewLabel) ?? localized("Reset View", "复原视图", "重設檢視")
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
  static let logicalCanvasSize = CGSize(width: 2400, height: 2400)
  static let minZoomScale: CGFloat = 0.5
  static let maxZoomScale: CGFloat = 4.0

  private let copy: OrcaPencilKitCanvasCopy
  private var completion: ((OrcaPencilKitCanvasOutcome) -> Void)?

  private let canvasView = PKCanvasView()
  private let paperBackgroundView = UIView()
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
  private lazy var resetViewButton = UIBarButtonItem(
    image: UIImage(systemName: "viewfinder"),
    style: .plain,
    target: self,
    action: #selector(handleResetView)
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
  private var hasCenteredInitialViewport = false
  private var lastCanvasBoundsSize: CGSize = .zero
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
    view.backgroundColor = .secondarySystemBackground
    isModalInPresentation = true
    navigationController?.isModalInPresentation = true

    configureNavigationBar()
    configureCanvasView()
    configureUndoObservers()
    updateToolbarState()
  }

  override func viewDidLayoutSubviews() {
    super.viewDidLayoutSubviews()
    syncCanvasViewportLayout()
  }

  override func viewDidAppear(_ animated: Bool) {
    super.viewDidAppear(animated)
    syncCanvasViewportLayout()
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
    coordinator.animate(alongsideTransition: { [weak self] _ in
      self?.view.setNeedsLayout()
      self?.view.layoutIfNeeded()
    }) { [weak self] _ in
      guard let self, !self.isDismissing else { return }
      self.syncCanvasViewportLayout()
      self.presentToolPicker()
    }
  }

  // MARK: - Setup

  private func configureNavigationBar() {
    title = copy.title
    navigationItem.largeTitleDisplayMode = .never
    navigationItem.leftBarButtonItem = cancelButton

    cancelButton.accessibilityLabel = copy.cancelLabel
    cancelButton.accessibilityIdentifier = "orca-canvas-cancel"
    doneButton.accessibilityLabel = copy.doneLabel
    doneButton.accessibilityIdentifier = "orca-canvas-done"
    clearButton.accessibilityLabel = copy.clearLabel
    clearButton.accessibilityIdentifier = "orca-canvas-clear"
    resetViewButton.accessibilityLabel = copy.resetViewLabel
    resetViewButton.accessibilityIdentifier = "orca-canvas-reset-view"
    undoButton.accessibilityLabel = copy.undoLabel
    undoButton.accessibilityIdentifier = "orca-canvas-undo"
    redoButton.accessibilityLabel = copy.redoLabel
    redoButton.accessibilityIdentifier = "orca-canvas-redo"

    navigationItem.rightBarButtonItems = [doneButton, clearButton, resetViewButton, redoButton, undoButton]
  }

  private func configureCanvasView() {
    canvasView.translatesAutoresizingMaskIntoConstraints = false
    canvasView.delegate = self
    // Allow Apple Pencil, single-finger touch, and Simulator drag to draw while two-finger gestures zoom/pan.
    canvasView.drawingPolicy = .anyInput
    canvasView.backgroundColor = .clear
    canvasView.isOpaque = false
    canvasView.isScrollEnabled = true
    canvasView.bounces = true
    canvasView.bouncesZoom = true
    canvasView.minimumZoomScale = Self.minZoomScale
    canvasView.maximumZoomScale = Self.maxZoomScale
    canvasView.contentSize = Self.logicalCanvasSize
    canvasView.showsHorizontalScrollIndicator = false
    canvasView.showsVerticalScrollIndicator = false
    canvasView.contentInsetAdjustmentBehavior = .never
    canvasView.panGestureRecognizer.minimumNumberOfTouches = 2
    canvasView.accessibilityIdentifier = "orca-pencilkit-canvas"

    paperBackgroundView.backgroundColor = .systemBackground
    paperBackgroundView.layer.borderColor = UIColor.separator.resolvedColor(with: traitCollection).cgColor
    paperBackgroundView.layer.borderWidth = 0.5
    paperBackgroundView.isUserInteractionEnabled = false
    paperBackgroundView.frame = CGRect(origin: .zero, size: Self.logicalCanvasSize)
    canvasView.insertSubview(paperBackgroundView, at: 0)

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

  // MARK: - Big Canvas Viewport & Overscroll Layout

  private var toolPickerBottomClearance: CGFloat {
    let obscured = toolPicker.frameObscured(in: canvasView)
    let obscuredHeight = obscured.isNull ? 0 : max(0, canvasView.bounds.maxY - obscured.minY)
    return max(136, obscuredHeight + 16)
  }

  private func updatePaperFrame() {
    let scale = max(canvasView.zoomScale, Self.minZoomScale)
    let targetFrame = CGRect(
      origin: .zero,
      size: CGSize(
        width: Self.logicalCanvasSize.width * scale,
        height: Self.logicalCanvasSize.height * scale
      )
    )
    if paperBackgroundView.frame != targetFrame {
      paperBackgroundView.frame = targetFrame
    }
    paperBackgroundView.layer.borderColor = UIColor.separator.resolvedColor(with: traitCollection).cgColor
    if canvasView.subviews.first !== paperBackgroundView {
      canvasView.sendSubviewToBack(paperBackgroundView)
    }
  }

  private func updateCanvasInsets() {
    let viewport = canvasView.bounds.size
    guard viewport.width > 1, viewport.height > 1 else { return }

    let scale = max(canvasView.zoomScale, Self.minZoomScale)
    let scaledW = Self.logicalCanvasSize.width * scale
    let scaledH = Self.logicalCanvasSize.height * scale
    let clearance = toolPickerBottomClearance
    let visibleH = max(1, viewport.height - clearance)

    let horizontalInset = max(200, (viewport.width - scaledW) * 0.5)
    let topInset = max(180, (visibleH - scaledH) * 0.5)
    let bottomInset = max(240, clearance + 160, (viewport.height - scaledH) * 0.5)

    let targetInsets = UIEdgeInsets(
      top: topInset,
      left: horizontalInset,
      bottom: bottomInset,
      right: horizontalInset
    )
    if abs(canvasView.contentInset.top - targetInsets.top) > 0.5 ||
      abs(canvasView.contentInset.left - targetInsets.left) > 0.5 ||
      abs(canvasView.contentInset.bottom - targetInsets.bottom) > 0.5 ||
      abs(canvasView.contentInset.right - targetInsets.right) > 0.5
    {
      canvasView.contentInset = targetInsets
    }
  }

  private func centeredContentOffset(around logicalPoint: CGPoint, zoomScale: CGFloat) -> CGPoint {
    let viewport = canvasView.bounds.size
    let visibleH = max(1, viewport.height - toolPickerBottomClearance)
    let rawX = logicalPoint.x * zoomScale - viewport.width * 0.5
    let rawY = logicalPoint.y * zoomScale - visibleH * 0.5

    let scaledW = Self.logicalCanvasSize.width * zoomScale
    let scaledH = Self.logicalCanvasSize.height * zoomScale
    let minX = -canvasView.contentInset.left
    let maxX = max(minX, scaledW - viewport.width + canvasView.contentInset.right)
    let minY = -canvasView.contentInset.top
    let maxY = max(minY, scaledH - viewport.height + canvasView.contentInset.bottom)

    return CGPoint(
      x: min(max(rawX, minX), maxX),
      y: min(max(rawY, minY), maxY)
    )
  }

  private func syncCanvasViewportLayout() {
    let viewport = canvasView.bounds.size
    guard viewport.width > 1, viewport.height > 1 else { return }

    if !hasCenteredInitialViewport {
      hasCenteredInitialViewport = true
      lastCanvasBoundsSize = viewport
      canvasView.zoomScale = 1.0
      canvasView.contentSize = Self.logicalCanvasSize
      updatePaperFrame()
      updateCanvasInsets()
      let centerPoint = CGPoint(
        x: Self.logicalCanvasSize.width * 0.5,
        y: Self.logicalCanvasSize.height * 0.5
      )
      canvasView.contentOffset = centeredContentOffset(around: centerPoint, zoomScale: 1.0)
      return
    }

    if abs(viewport.width - lastCanvasBoundsSize.width) > 0.5 ||
      abs(viewport.height - lastCanvasBoundsSize.height) > 0.5
    {
      lastCanvasBoundsSize = viewport
      updatePaperFrame()
      updateCanvasInsets()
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
    resetViewButton.isEnabled = !isExporting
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

  // MARK: - PKCanvasViewDelegate & UIScrollViewDelegate & PKToolPickerObserver

  func canvasViewDrawingDidChange(_ canvasView: PKCanvasView) {
    updateToolbarState()
  }

  func scrollViewDidZoom(_ scrollView: UIScrollView) {
    guard scrollView === canvasView else { return }
    updatePaperFrame()
    updateCanvasInsets()
  }

  func toolPickerFramesObscuredDidChange(_ toolPicker: PKToolPicker) {
    updateCanvasInsets()
  }

  // MARK: - Actions

  @objc private func handleResetView() {
    guard !isExporting else { return }
    let focusPoint: CGPoint
    if hasDrawableContent {
      let bounds = canvasView.drawing.bounds.standardized
      focusPoint = CGPoint(
        x: min(max(bounds.midX, 0), Self.logicalCanvasSize.width),
        y: min(max(bounds.midY, 0), Self.logicalCanvasSize.height)
      )
    } else {
      focusPoint = CGPoint(
        x: Self.logicalCanvasSize.width * 0.5,
        y: Self.logicalCanvasSize.height * 0.5
      )
    }

    UIView.animate(
      withDuration: 0.25,
      delay: 0,
      options: [.curveEaseInOut, .beginFromCurrentState]
    ) { [weak self] in
      guard let self else { return }
      self.canvasView.zoomScale = 1.0
      self.updatePaperFrame()
      self.updateCanvasInsets()
      self.canvasView.contentOffset = self.centeredContentOffset(around: focusPoint, zoomScale: 1.0)
    }
  }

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
    let outcome: OrcaPencilKitCanvasOutcome
    do {
      let exported = try OrcaPencilKitExporter.export(
        drawing: canvasView.drawing,
        traitCollection: traitCollection,
        backgroundColor: .systemBackground,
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
