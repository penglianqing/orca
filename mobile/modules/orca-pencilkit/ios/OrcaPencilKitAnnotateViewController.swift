import PencilKit
import UIKit

struct OrcaPencilKitAnnotateCopy {
  let title: String
  let cancelLabel: String
  let doneLabel: String
  let undoLabel: String
  let redoLabel: String
  let clearLabel: String
  let resetViewLabel: String
  let penLabel: String
  let arrowLabel: String
  let textLabel: String
  let textPlaceholder: String
  let textConfirmLabel: String

  static func resolved(
    title: String?,
    cancelLabel: String?,
    doneLabel: String?,
    undoLabel: String?,
    redoLabel: String?,
    clearLabel: String?,
    resetViewLabel: String?,
    penLabel: String?,
    arrowLabel: String?,
    textLabel: String?,
    textPlaceholder: String?,
    textConfirmLabel: String?
  ) -> OrcaPencilKitAnnotateCopy {
    let preferred = Locale.preferredLanguages.first?.lowercased() ?? "en"
    let isTraditionalChinese =
      preferred.hasPrefix("zh-hant") || preferred.contains("-tw") || preferred.contains("-hk") || preferred.contains("-mo")
    let isChinese = preferred.hasPrefix("zh")

    func localized(_ en: String, _ zh: String, _ zhHant: String) -> String {
      if isTraditionalChinese { return zhHant }
      if isChinese { return zh }
      return en
    }

    return OrcaPencilKitAnnotateCopy(
      title: nonEmpty(title) ?? localized("Annotate", "标注", "標註"),
      cancelLabel: nonEmpty(cancelLabel) ?? localized("Cancel", "取消", "取消"),
      doneLabel: nonEmpty(doneLabel) ?? localized("Done", "完成", "完成"),
      undoLabel: nonEmpty(undoLabel) ?? localized("Undo", "撤销", "還原"),
      redoLabel: nonEmpty(redoLabel) ?? localized("Redo", "重做", "重做"),
      clearLabel: nonEmpty(clearLabel) ?? localized("Clear", "清空", "清除"),
      resetViewLabel: nonEmpty(resetViewLabel) ?? localized("Reset View", "复原视图", "重設檢視"),
      penLabel: nonEmpty(penLabel) ?? localized("Pen", "画笔", "畫筆"),
      arrowLabel: nonEmpty(arrowLabel) ?? localized("Arrow", "箭头", "箭頭"),
      textLabel: nonEmpty(textLabel) ?? localized("Text", "文字", "文字"),
      textPlaceholder: nonEmpty(textPlaceholder) ?? localized("Add label…", "输入标注文字…", "輸入標註文字…"),
      textConfirmLabel: nonEmpty(textConfirmLabel) ?? localized("Add", "添加", "新增")
    )
  }

  private static func nonEmpty(_ value: String?) -> String? {
    guard let trimmed = value?.trimmingCharacters(in: .whitespacesAndNewlines), !trimmed.isEmpty else {
      return nil
    }
    return trimmed
  }
}

private final class OrcaAnnotationOverlayView: UIView {
  var arrows: [OrcaAnnotationArrow] = [] {
    didSet { setNeedsDisplay() }
  }
  var previewArrow: OrcaAnnotationArrow? {
    didSet { setNeedsDisplay() }
  }
  var texts: [OrcaAnnotationText] = [] {
    didSet { setNeedsDisplay() }
  }

  override init(frame: CGRect) {
    super.init(frame: frame)
    backgroundColor = .clear
    isOpaque = false
    contentMode = .redraw
  }

  @available(*, unavailable)
  required init?(coder: NSCoder) {
    fatalError("init(coder:) has not been implemented")
  }

  override func draw(_ rect: CGRect) {
    guard let context = UIGraphicsGetCurrentContext(),
      bounds.width > 0, bounds.height > 0
    else {
      return
    }
    for arrow in arrows {
      OrcaAnnotationRenderer.drawArrow(arrow, in: bounds.size, context: context)
    }
    if let previewArrow {
      OrcaAnnotationRenderer.drawArrow(previewArrow, in: bounds.size, context: context, isPreview: true)
    }
    for text in texts {
      OrcaAnnotationRenderer.drawText(text, in: bounds.size, context: context)
    }
  }
}

final class OrcaPencilKitAnnotateViewController: UIViewController, PKCanvasViewDelegate, PKToolPickerObserver {
  private static let minZoomMultiplier: CGFloat = 0.75
  private static let maxZoomMultiplier: CGFloat = 6.0
  /// High-contrast bright red (#FF3B30) matching annotation arrows and text pills so strokes
  /// stand out immediately on both dark and light screenshots without requiring color picking.
  private static let defaultPenColor = UIColor(
    red: 1.0,
    green: 59.0 / 255.0,
    blue: 48.0 / 255.0,
    alpha: 1.0
  )
  private static let defaultPenWidth: CGFloat = 6.0

  private static func makeDefaultPenTool() -> PKInkingTool {
    PKInkingTool(.pen, color: defaultPenColor, width: defaultPenWidth)
  }

  private static func makeAnnotateToolPicker() -> PKToolPicker {
    if #available(iOS 26.0, *) {
      var replacedPen = false
      var items: [PKToolPickerItem] = PKToolPicker.defaultToolItems.map { item in
        if !replacedPen,
          let inking = item as? PKToolPickerInkingItem,
          inking.inkingTool.inkType == .pen
        {
          replacedPen = true
          return PKToolPickerInkingItem(
            type: .pen,
            color: defaultPenColor,
            width: defaultPenWidth,
            identifier: item.identifier
          )
        }
        return item
      }
      if !replacedPen {
        items.insert(
          PKToolPickerInkingItem(type: .pen, color: defaultPenColor, width: defaultPenWidth),
          at: 0
        )
      }
      let picker = PKToolPicker(toolItems: items)
      picker.stateAutosaveName = nil
      picker.colorUserInterfaceStyle = .light
      if let redPenItem = items.first(where: {
        ($0 as? PKToolPickerInkingItem)?.inkingTool.inkType == .pen
      }) {
        picker.selectedToolItem = redPenItem
      }
      return picker
    } else if #available(iOS 18.0, *) {
      let redPen = PKToolPickerInkingItem(
        type: .pen,
        color: defaultPenColor,
        width: defaultPenWidth
      )
      let items: [PKToolPickerItem] = [
        redPen,
        PKToolPickerInkingItem(type: .marker, color: UIColor.systemYellow.withAlphaComponent(0.75)),
        PKToolPickerInkingItem(type: .pencil, color: defaultPenColor),
        PKToolPickerEraserItem(type: .vector),
        PKToolPickerLassoItem(),
        PKToolPickerRulerItem(),
      ]
      let picker = PKToolPicker(toolItems: items)
      picker.stateAutosaveName = nil
      picker.colorUserInterfaceStyle = .light
      picker.selectedToolItem = redPen
      return picker
    } else {
      let picker = PKToolPicker()
      picker.colorUserInterfaceStyle = .light
      picker.selectedTool = makeDefaultPenTool()
      return picker
    }
  }

  private let baseImage: UIImage
  private let canonicalSize: CGSize
  private let copy: OrcaPencilKitAnnotateCopy
  private var completion: ((OrcaPencilKitCanvasOutcome) -> Void)?

  private let toolBarContainer = UIView()
  private let toolBarDivider = UIView()
  private lazy var toolSegmentedControl: UISegmentedControl = {
    let control = UISegmentedControl(items: [copy.penLabel, copy.arrowLabel, copy.textLabel])
    control.selectedSegmentIndex = OrcaAnnotationTool.pen.rawValue
    control.accessibilityIdentifier = "orca-annotate-tool-selector"
    control.addTarget(self, action: #selector(handleToolChanged), for: .valueChanged)
    return control
  }()

  private let stageContainerView = UIView()
  private let stageScrollView = UIScrollView()
  private let zoomContainerView = UIView()
  private let imageView = UIImageView()
  private let canvasView = PKCanvasView()
  private let overlayView = OrcaAnnotationOverlayView()
  private let toolPicker: PKToolPicker = OrcaPencilKitAnnotateViewController.makeAnnotateToolPicker()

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

  private var activeTool: OrcaAnnotationTool = .pen
  private var canonicalDrawing = PKDrawing()
  private var arrows: [OrcaAnnotationArrow] = []
  private var texts: [OrcaAnnotationText] = []
  private var undoStack: [OrcaAnnotationSnapshot] = []
  private var redoStack: [OrcaAnnotationSnapshot] = []

  private var hasCompletedInitialLayout = false
  private var currentFitScale: CGFloat = 1.0
  private var currentFitBounds: CGRect = .zero
  private var lastStageViewportSize: CGSize = .zero
  private var lastStageBottomClearance: CGFloat = 0

  private var isSynchronizingCanvas = false
  private var isDismissing = false
  private var isExporting = false
  private var pendingOutcome: OrcaPencilKitCanvasOutcome?

  private var arrowStartNormalized: CGPoint?
  private var draggingTextIndex: Int?
  private var draggingTextInitialSnapshot: OrcaAnnotationSnapshot?

  init(
    baseImage: UIImage,
    copy: OrcaPencilKitAnnotateCopy,
    completion: @escaping (OrcaPencilKitCanvasOutcome) -> Void
  ) {
    self.baseImage = baseImage
    self.canonicalSize = OrcaAnnotationGeometry.canonicalSize(for: baseImage.size)
    self.copy = copy
    self.completion = completion
    super.init(nibName: nil, bundle: nil)
  }

  @available(*, unavailable)
  required init?(coder: NSCoder) {
    fatalError("init(coder:) has not been implemented")
  }

  deinit {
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
    configureToolBar()
    configureStageViews()
    configureOverlayGestures()
    applyToolMode(.pen, animatedToolPicker: false)
    updateToolbarState()
  }

  override func viewDidLayoutSubviews() {
    super.viewDidLayoutSubviews()
    syncImageStageLayout()
  }

  override func viewDidAppear(_ animated: Bool) {
    super.viewDidAppear(animated)
    syncImageStageLayout()
    if !isDismissing {
      if activeTool == .pen {
        presentToolPicker()
      } else {
        hideToolPicker()
      }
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
      self.syncImageStageLayout()
      if self.activeTool == .pen {
        self.presentToolPicker()
      } else {
        self.hideToolPicker()
      }
    }
  }

  // MARK: - Setup

  private func configureNavigationBar() {
    title = copy.title
    navigationItem.largeTitleDisplayMode = .never
    navigationItem.leftBarButtonItem = cancelButton

    cancelButton.accessibilityLabel = copy.cancelLabel
    cancelButton.accessibilityIdentifier = "orca-annotate-cancel"
    doneButton.accessibilityLabel = copy.doneLabel
    doneButton.accessibilityIdentifier = "orca-annotate-done"
    clearButton.accessibilityLabel = copy.clearLabel
    clearButton.accessibilityIdentifier = "orca-annotate-clear"
    resetViewButton.accessibilityLabel = copy.resetViewLabel
    resetViewButton.accessibilityIdentifier = "orca-annotate-reset-view"
    undoButton.accessibilityLabel = copy.undoLabel
    undoButton.accessibilityIdentifier = "orca-annotate-undo"
    redoButton.accessibilityLabel = copy.redoLabel
    redoButton.accessibilityIdentifier = "orca-annotate-redo"

    navigationItem.rightBarButtonItems = [doneButton, clearButton, resetViewButton, redoButton, undoButton]
  }

  private func configureToolBar() {
    toolBarContainer.translatesAutoresizingMaskIntoConstraints = false
    toolBarContainer.backgroundColor = .systemBackground

    toolSegmentedControl.translatesAutoresizingMaskIntoConstraints = false
    toolBarContainer.addSubview(toolSegmentedControl)

    toolBarDivider.translatesAutoresizingMaskIntoConstraints = false
    toolBarDivider.backgroundColor = .separator
    toolBarContainer.addSubview(toolBarDivider)

    view.addSubview(toolBarContainer)
    NSLayoutConstraint.activate([
      toolBarContainer.topAnchor.constraint(equalTo: view.safeAreaLayoutGuide.topAnchor),
      toolBarContainer.leadingAnchor.constraint(equalTo: view.leadingAnchor),
      toolBarContainer.trailingAnchor.constraint(equalTo: view.trailingAnchor),
      toolBarContainer.heightAnchor.constraint(equalToConstant: 48),

      toolSegmentedControl.centerXAnchor.constraint(equalTo: toolBarContainer.centerXAnchor),
      toolSegmentedControl.centerYAnchor.constraint(equalTo: toolBarContainer.centerYAnchor),
      toolSegmentedControl.widthAnchor.constraint(lessThanOrEqualTo: toolBarContainer.widthAnchor, constant: -32),
      toolSegmentedControl.widthAnchor.constraint(greaterThanOrEqualToConstant: 240),

      toolBarDivider.leadingAnchor.constraint(equalTo: toolBarContainer.leadingAnchor),
      toolBarDivider.trailingAnchor.constraint(equalTo: toolBarContainer.trailingAnchor),
      toolBarDivider.bottomAnchor.constraint(equalTo: toolBarContainer.bottomAnchor),
      toolBarDivider.heightAnchor.constraint(equalToConstant: 0.5),
    ])
  }

  private func configureStageViews() {
    stageContainerView.translatesAutoresizingMaskIntoConstraints = false
    stageContainerView.backgroundColor = .secondarySystemBackground
    stageContainerView.clipsToBounds = true
    stageContainerView.accessibilityIdentifier = "orca-annotate-stage"
    view.addSubview(stageContainerView)

    NSLayoutConstraint.activate([
      stageContainerView.topAnchor.constraint(equalTo: toolBarContainer.bottomAnchor),
      stageContainerView.leadingAnchor.constraint(equalTo: view.leadingAnchor),
      stageContainerView.trailingAnchor.constraint(equalTo: view.trailingAnchor),
      stageContainerView.bottomAnchor.constraint(equalTo: view.bottomAnchor),
    ])

    stageScrollView.translatesAutoresizingMaskIntoConstraints = false
    stageScrollView.delegate = self
    stageScrollView.backgroundColor = .clear
    stageScrollView.isScrollEnabled = true
    stageScrollView.bounces = true
    stageScrollView.bouncesZoom = true
    stageScrollView.delaysContentTouches = false
    stageScrollView.canCancelContentTouches = false
    stageScrollView.showsHorizontalScrollIndicator = false
    stageScrollView.showsVerticalScrollIndicator = false
    stageScrollView.contentInsetAdjustmentBehavior = .never
    stageScrollView.panGestureRecognizer.minimumNumberOfTouches = 2
    stageScrollView.accessibilityIdentifier = "orca-annotate-scroll"
    stageContainerView.addSubview(stageScrollView)

    NSLayoutConstraint.activate([
      stageScrollView.topAnchor.constraint(equalTo: stageContainerView.topAnchor),
      stageScrollView.leadingAnchor.constraint(equalTo: stageContainerView.leadingAnchor),
      stageScrollView.trailingAnchor.constraint(equalTo: stageContainerView.trailingAnchor),
      stageScrollView.bottomAnchor.constraint(equalTo: stageContainerView.bottomAnchor),
    ])

    // Single canonical-space zoom container ensures baseImage, PencilKit ink, arrows, and text
    // stay 100% pixel-locked at any zoom level (0.75x-6.0x) and across rotations/Split View.
    let canonicalBounds = CGRect(origin: .zero, size: canonicalSize)
    zoomContainerView.frame = canonicalBounds
    zoomContainerView.backgroundColor = .white
    zoomContainerView.clipsToBounds = true
    zoomContainerView.layer.borderColor = UIColor.separator.resolvedColor(with: traitCollection).cgColor
    zoomContainerView.layer.borderWidth = 0.5
    zoomContainerView.accessibilityIdentifier = "orca-annotate-zoom-container"
    stageScrollView.addSubview(zoomContainerView)
    stageScrollView.contentSize = canonicalSize

    imageView.frame = canonicalBounds
    imageView.image = baseImage
    imageView.contentMode = .scaleToFill
    imageView.backgroundColor = .white
    imageView.isUserInteractionEnabled = false
    imageView.accessibilityIdentifier = "orca-annotate-image"
    zoomContainerView.addSubview(imageView)

    canvasView.frame = canonicalBounds
    canvasView.delegate = self
    canvasView.drawingPolicy = .anyInput
    canvasView.backgroundColor = .clear
    canvasView.isOpaque = false
    // Force light interface style so ink colors render deterministically over screenshots
    // and match exported PNG colors without dark-mode inversion.
    canvasView.overrideUserInterfaceStyle = .light
    canvasView.isScrollEnabled = false
    canvasView.bounces = false
    canvasView.minimumZoomScale = 1.0
    canvasView.maximumZoomScale = 1.0
    canvasView.contentSize = canonicalSize
    canvasView.contentOffset = .zero
    canvasView.showsHorizontalScrollIndicator = false
    canvasView.showsVerticalScrollIndicator = false
    canvasView.contentInsetAdjustmentBehavior = .never
    canvasView.panGestureRecognizer.isEnabled = false
    canvasView.pinchGestureRecognizer?.isEnabled = false
    canvasView.accessibilityIdentifier = "orca-annotate-canvas"
    zoomContainerView.addSubview(canvasView)

    overlayView.frame = canonicalBounds
    overlayView.accessibilityIdentifier = "orca-annotate-overlay"
    zoomContainerView.addSubview(overlayView)

    toolPicker.addObserver(canvasView)
    toolPicker.addObserver(self)
    canvasView.tool = Self.makeDefaultPenTool()
  }

  private func configureOverlayGestures() {
    let pan = UIPanGestureRecognizer(target: self, action: #selector(handleOverlayPan(_:)))
    pan.minimumNumberOfTouches = 1
    pan.maximumNumberOfTouches = 1
    overlayView.addGestureRecognizer(pan)

    let tap = UITapGestureRecognizer(target: self, action: #selector(handleOverlayTap(_:)))
    tap.numberOfTouchesRequired = 1
    tap.require(toFail: pan)
    overlayView.addGestureRecognizer(tap)
  }

  // MARK: - Unified Zoom & Overscroll Layout

  /// Reserves clean clearance below the screenshot for iPad's floating PKToolPicker so initial
  /// presentation and Reset View stay unobstructed while zoomed panning can overscroll freely.
  private var stageBottomClearance: CGFloat {
    let obscured = toolPicker.frameObscured(in: stageContainerView)
    let obscuredHeight = obscured.isNull ? 0 : max(0, stageContainerView.bounds.maxY - obscured.minY)
    return max(136, obscuredHeight + 16)
  }

  private func overscrollInsets(
    for viewportSize: CGSize,
    safeTop: CGFloat,
    safeBottom: CGFloat
  ) -> UIEdgeInsets {
    let visibleHeight = max(1, viewportSize.height - safeBottom)
    let horizontalInset = viewportSize.width * 0.5
    let topInset = max(visibleHeight * 0.45, safeTop)
    let bottomInset = max(viewportSize.height - visibleHeight * 0.5, safeBottom + 60)
    return UIEdgeInsets(
      top: topInset,
      left: horizontalInset,
      bottom: bottomInset,
      right: horizontalInset
    )
  }

  private func centeredContentOffset(forZoomScale zoomScale: CGFloat, in fitBounds: CGRect) -> CGPoint {
    let scaledW = canonicalSize.width * zoomScale
    let scaledH = canonicalSize.height * zoomScale
    return CGPoint(
      x: scaledW * 0.5 - fitBounds.midX,
      y: scaledH * 0.5 - fitBounds.midY
    )
  }

  private func clampedContentOffset(_ offset: CGPoint, forZoomScale zoomScale: CGFloat) -> CGPoint {
    let viewport = stageScrollView.bounds.size
    let scaledW = canonicalSize.width * zoomScale
    let scaledH = canonicalSize.height * zoomScale
    let minX = -stageScrollView.contentInset.left
    let maxX = max(minX, scaledW - viewport.width + stageScrollView.contentInset.right)
    let minY = -stageScrollView.contentInset.top
    let maxY = max(minY, scaledH - viewport.height + stageScrollView.contentInset.bottom)
    return CGPoint(
      x: min(max(offset.x, minX), maxX),
      y: min(max(offset.y, minY), maxY)
    )
  }

  private func refreshOverlayScaleFactor() {
    let screenScale = view.window?.screen.scale ?? max(traitCollection.displayScale, 2.0)
    let relativeZoom = currentFitScale > 0 ? stageScrollView.zoomScale / currentFitScale : 1.0
    let targetScale = min(screenScale * min(max(relativeZoom, 1.0), 3.0), 6.0)
    if abs(overlayView.contentScaleFactor - targetScale) > 0.05 {
      overlayView.contentScaleFactor = targetScale
      overlayView.layer.contentsScale = targetScale
      overlayView.setNeedsDisplay()
    }
  }

  private func syncImageStageLayout() {
    let viewportSize = stageScrollView.bounds.size
    guard viewportSize.width > 1, viewportSize.height > 1 else { return }

    let bottomClearance = max(stageBottomClearance, view.safeAreaInsets.bottom + 16)
    let sizeChanged =
      abs(viewportSize.width - lastStageViewportSize.width) > 0.5 ||
      abs(viewportSize.height - lastStageViewportSize.height) > 0.5 ||
      abs(bottomClearance - lastStageBottomClearance) > 0.5
    guard !hasCompletedInitialLayout || sizeChanged else { return }

    let safeLeft = max(16, view.safeAreaInsets.left + 16)
    let safeRight = max(16, view.safeAreaInsets.right + 16)
    let safeTop: CGFloat = 16
    let fitBounds = CGRect(
      x: safeLeft,
      y: safeTop,
      width: max(1, viewportSize.width - safeLeft - safeRight),
      height: max(1, viewportSize.height - safeTop - bottomClearance)
    )
    let fittedRect = OrcaAnnotationGeometry.aspectFitRect(for: canonicalSize, in: fitBounds)
    guard fittedRect.width > 1, fittedRect.height > 1 else { return }
    let nextFitScale = fittedRect.width / canonicalSize.width

    let previousZoom = stageScrollView.zoomScale
    let previousFitScale = currentFitScale
    let previousFitBounds = currentFitBounds
    let relativeZoom = (hasCompletedInitialLayout && previousFitScale > 0)
      ? previousZoom / previousFitScale
      : 1.0

    let focusCanonical: CGPoint
    if hasCompletedInitialLayout, previousZoom > 0 {
      focusCanonical = CGPoint(
        x: (stageScrollView.contentOffset.x + previousFitBounds.midX) / previousZoom,
        y: (stageScrollView.contentOffset.y + previousFitBounds.midY) / previousZoom
      )
    } else {
      focusCanonical = CGPoint(x: canonicalSize.width * 0.5, y: canonicalSize.height * 0.5)
    }

    lastStageViewportSize = viewportSize
    lastStageBottomClearance = bottomClearance
    currentFitScale = nextFitScale
    currentFitBounds = fitBounds

    let minZoom = nextFitScale * Self.minZoomMultiplier
    let maxZoom = nextFitScale * Self.maxZoomMultiplier
    stageScrollView.minimumZoomScale = minZoom
    stageScrollView.maximumZoomScale = maxZoom
    stageScrollView.contentInset = overscrollInsets(
      for: viewportSize,
      safeTop: safeTop,
      safeBottom: bottomClearance
    )

    let targetZoom: CGFloat
    if !hasCompletedInitialLayout {
      hasCompletedInitialLayout = true
      targetZoom = nextFitScale
    } else {
      targetZoom = min(max(nextFitScale * relativeZoom, minZoom), maxZoom)
    }

    if abs(stageScrollView.zoomScale - targetZoom) > 0.0005 {
      stageScrollView.zoomScale = targetZoom
    }

    if abs(relativeZoom - 1.0) < 0.02 {
      stageScrollView.contentOffset = centeredContentOffset(forZoomScale: targetZoom, in: fitBounds)
    } else {
      let preserved = CGPoint(
        x: focusCanonical.x * targetZoom - fitBounds.midX,
        y: focusCanonical.y * targetZoom - fitBounds.midY
      )
      stageScrollView.contentOffset = clampedContentOffset(preserved, forZoomScale: targetZoom)
    }

    zoomContainerView.layer.borderColor = UIColor.separator.resolvedColor(with: traitCollection).cgColor
    refreshOverlayScaleFactor()
  }

  private func syncCanvasFromCanonicalDrawing() {
    isSynchronizingCanvas = true
    canvasView.drawing = canonicalDrawing
    isSynchronizingCanvas = false
  }

  // MARK: - Tool Modes

  private func applyToolMode(_ tool: OrcaAnnotationTool, animatedToolPicker: Bool) {
    activeTool = tool
    arrowStartNormalized = nil
    overlayView.previewArrow = nil
    draggingTextIndex = nil
    draggingTextInitialSnapshot = nil

    switch tool {
    case .pen:
      canvasView.isUserInteractionEnabled = true
      overlayView.isUserInteractionEnabled = false
      if animatedToolPicker && view.window != nil && !isDismissing {
        presentToolPicker()
      }
    case .arrow, .text:
      hideToolPicker()
      canvasView.isUserInteractionEnabled = false
      overlayView.isUserInteractionEnabled = true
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

  // MARK: - Unified Undo/Redo State

  private func currentSnapshot() -> OrcaAnnotationSnapshot {
    OrcaAnnotationSnapshot(
      canonicalDrawing: canonicalDrawing,
      arrows: arrows,
      texts: texts
    )
  }

  private func pushUndoSnapshot(_ snapshot: OrcaAnnotationSnapshot) {
    undoStack.append(snapshot)
    redoStack.removeAll()
  }

  private func restoreSnapshot(_ snapshot: OrcaAnnotationSnapshot) {
    canonicalDrawing = snapshot.canonicalDrawing
    arrows = snapshot.arrows
    texts = snapshot.texts
    syncCanvasFromCanonicalDrawing()
    overlayView.arrows = arrows
    overlayView.texts = texts
    updateToolbarState()
  }

  private var hasAnnotations: Bool {
    if !arrows.isEmpty || !texts.isEmpty {
      return true
    }
    let bounds = canonicalDrawing.bounds.standardized
    return !canonicalDrawing.strokes.isEmpty && !bounds.isEmpty && bounds.width > 0 && bounds.height > 0
  }

  private func updateToolbarState() {
    let hasContent = hasAnnotations
    doneButton.isEnabled = hasContent && !isExporting
    clearButton.isEnabled = hasContent && !isExporting
    resetViewButton.isEnabled = !isExporting
    undoButton.isEnabled = !undoStack.isEmpty && !isExporting
    redoButton.isEnabled = !redoStack.isEmpty && !isExporting
  }

  private func finish(with outcome: OrcaPencilKitCanvasOutcome) {
    guard let callback = completion else {
      return
    }
    completion = nil
    callback(outcome)
  }

  // MARK: - UIScrollViewDelegate & PKCanvasViewDelegate & PKToolPickerObserver

  func viewForZooming(in scrollView: UIScrollView) -> UIView? {
    scrollView === stageScrollView ? zoomContainerView : nil
  }

  func scrollViewDidEndZooming(
    _ scrollView: UIScrollView,
    with view: UIView?,
    atScale scale: CGFloat
  ) {
    guard scrollView === stageScrollView else { return }
    refreshOverlayScaleFactor()
  }

  func toolPickerFramesObscuredDidChange(_ toolPicker: PKToolPicker) {
    syncImageStageLayout()
  }

  func canvasViewDrawingDidChange(_ canvasView: PKCanvasView) {
    guard !isSynchronizingCanvas else {
      return
    }
    let nextCanonical = canvasView.drawing
    if nextCanonical.dataRepresentation() == canonicalDrawing.dataRepresentation() {
      return
    }
    pushUndoSnapshot(currentSnapshot())
    canonicalDrawing = nextCanonical
    updateToolbarState()
  }

  // MARK: - Overlay Gestures (Arrow & Text)

  @objc private func handleOverlayPan(_ gesture: UIPanGestureRecognizer) {
    let location = gesture.location(in: overlayView)
    let normalized = OrcaAnnotationGeometry.normalizedPoint(fromLocal: location, in: overlayView.bounds.size)

    if activeTool == .arrow {
      switch gesture.state {
      case .began:
        arrowStartNormalized = normalized
        overlayView.previewArrow = OrcaAnnotationArrow(start: normalized, end: normalized)
      case .changed:
        guard let start = arrowStartNormalized else { return }
        overlayView.previewArrow = OrcaAnnotationArrow(start: start, end: normalized)
      case .ended:
        defer {
          arrowStartNormalized = nil
          overlayView.previewArrow = nil
        }
        guard let start = arrowStartNormalized else { return }
        if OrcaAnnotationGeometry.isSignificantArrow(
          start: start,
          end: normalized,
          in: overlayView.bounds.size,
          zoomScale: stageScrollView.zoomScale
        ) {
          pushUndoSnapshot(currentSnapshot())
          arrows.append(OrcaAnnotationArrow(start: start, end: normalized))
          overlayView.arrows = arrows
          updateToolbarState()
        }
      default:
        arrowStartNormalized = nil
        overlayView.previewArrow = nil
      }
      return
    }

    if activeTool == .text {
      switch gesture.state {
      case .began:
        if let hitIndex = OrcaAnnotationRenderer.hitTestText(
          at: location,
          texts: texts,
          in: overlayView.bounds.size,
          zoomScale: stageScrollView.zoomScale
        ) {
          draggingTextIndex = hitIndex
          draggingTextInitialSnapshot = currentSnapshot()
        }
      case .changed:
        guard let idx = draggingTextIndex, texts.indices.contains(idx) else { return }
        texts[idx].anchor = normalized
        overlayView.texts = texts
      case .ended:
        if let idx = draggingTextIndex,
          let initial = draggingTextInitialSnapshot,
          texts.indices.contains(idx),
          texts[idx].anchor != initial.texts[idx].anchor
        {
          pushUndoSnapshot(initial)
          updateToolbarState()
        }
        draggingTextIndex = nil
        draggingTextInitialSnapshot = nil
      default:
        if let initial = draggingTextInitialSnapshot {
          restoreSnapshot(initial)
        }
        draggingTextIndex = nil
        draggingTextInitialSnapshot = nil
      }
    }
  }

  @objc private func handleOverlayTap(_ gesture: UITapGestureRecognizer) {
    guard activeTool == .text, gesture.state == .ended else { return }
    let location = gesture.location(in: overlayView)
    let normalized = OrcaAnnotationGeometry.normalizedPoint(fromLocal: location, in: overlayView.bounds.size)

    if let existingIndex = OrcaAnnotationRenderer.hitTestText(
      at: location,
      texts: texts,
      in: overlayView.bounds.size,
      zoomScale: stageScrollView.zoomScale
    ) {
      presentTextInputAlert(
        initialText: texts[existingIndex].text,
        existingIndex: existingIndex,
        anchor: texts[existingIndex].anchor
      )
    } else {
      presentTextInputAlert(initialText: "", existingIndex: nil, anchor: normalized)
    }
  }

  private func presentTextInputAlert(
    initialText: String,
    existingIndex: Int?,
    anchor: CGPoint
  ) {
    let alert = UIAlertController(title: copy.textLabel, message: nil, preferredStyle: .alert)
    alert.addTextField { [copy] field in
      field.text = initialText
      field.placeholder = copy.textPlaceholder
      field.autocapitalizationType = .sentences
      field.returnKeyType = .done
      field.clearButtonMode = .whileEditing
      field.accessibilityIdentifier = "orca-annotate-text-input"
    }
    alert.addAction(UIAlertAction(title: copy.cancelLabel, style: .cancel))
    let confirmAction = UIAlertAction(title: copy.textConfirmLabel, style: .default) { [weak self, weak alert] _ in
      guard let self else { return }
      let raw = alert?.textFields?.first?.text ?? ""
      let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
      if let existingIndex, self.texts.indices.contains(existingIndex) {
        if trimmed.isEmpty {
          self.pushUndoSnapshot(self.currentSnapshot())
          self.texts.remove(at: existingIndex)
          self.overlayView.texts = self.texts
          self.updateToolbarState()
        } else if trimmed != self.texts[existingIndex].text {
          self.pushUndoSnapshot(self.currentSnapshot())
          self.texts[existingIndex] = OrcaAnnotationText(
            id: self.texts[existingIndex].id,
            text: trimmed,
            anchor: self.texts[existingIndex].anchor
          )
          self.overlayView.texts = self.texts
          self.updateToolbarState()
        }
      } else if !trimmed.isEmpty {
        self.pushUndoSnapshot(self.currentSnapshot())
        self.texts.append(OrcaAnnotationText(text: trimmed, anchor: anchor))
        self.overlayView.texts = self.texts
        self.updateToolbarState()
      }
    }
    alert.addAction(confirmAction)
    alert.preferredAction = confirmAction
    present(alert, animated: true)
  }

  // MARK: - Actions

  @objc private func handleResetView() {
    guard !isExporting, currentFitScale > 0 else { return }
    let targetZoom = currentFitScale
    let targetOffset = centeredContentOffset(forZoomScale: targetZoom, in: currentFitBounds)
    UIView.animate(
      withDuration: 0.25,
      delay: 0,
      options: [.curveEaseInOut, .beginFromCurrentState]
    ) { [weak self] in
      guard let self else { return }
      self.stageScrollView.zoomScale = targetZoom
      self.stageScrollView.contentOffset = targetOffset
    } completion: { [weak self] _ in
      self?.refreshOverlayScaleFactor()
    }
  }

  @objc private func handleToolChanged() {
    guard let nextTool = OrcaAnnotationTool(rawValue: toolSegmentedControl.selectedSegmentIndex) else {
      return
    }
    applyToolMode(nextTool, animatedToolPicker: true)
  }

  @objc private func handleUndo() {
    guard let previous = undoStack.popLast() else { return }
    redoStack.append(currentSnapshot())
    restoreSnapshot(previous)
  }

  @objc private func handleRedo() {
    guard let next = redoStack.popLast() else { return }
    undoStack.append(currentSnapshot())
    restoreSnapshot(next)
  }

  @objc private func handleClear() {
    guard hasAnnotations else { return }
    pushUndoSnapshot(currentSnapshot())
    canonicalDrawing = PKDrawing()
    arrows = []
    texts = []
    syncCanvasFromCanonicalDrawing()
    overlayView.arrows = []
    overlayView.texts = []
    updateToolbarState()
  }

  @objc private func handleCancel() {
    guard !isExporting else { return }
    isDismissing = true
    pendingOutcome = .cancelled
    hideToolPicker()
    dismiss(animated: true) { [weak self] in
      self?.finish(with: .cancelled)
    }
  }

  @objc private func handleDone() {
    guard hasAnnotations, !isExporting else { return }
    isExporting = true
    updateToolbarState()

    let outcome: OrcaPencilKitCanvasOutcome
    do {
      let exported = try OrcaPencilKitExporter.exportAnnotated(
        baseImage: baseImage,
        canonicalSize: canonicalSize,
        canonicalDrawing: canonicalDrawing,
        arrows: arrows,
        texts: texts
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
