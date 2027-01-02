import ExpoModulesCore
import WebKit

/// React Native's handle on one document: it lays the WebView out and owns the back-edge swipe.
final class OrcaMobileWebShellView: ExpoView, MobileWebShellDocumentSink {
  let onLoadState = EventDispatcher()
  let onBridgeMessage = EventDispatcher()
  let onExternalNavigation = EventDispatcher()
  let onBackEdgeSwipe = EventDispatcher()
  let onInteractiveKeyboardDragChange = EventDispatcher()
  let onCompatDrawingAction = EventDispatcher()
  let onCompatAnnotateRequest = EventDispatcher()
  let onCompatVncEvent = EventDispatcher()
  let onCompatIpadUxEvent = EventDispatcher()
  let onCompatBuild8Event = EventDispatcher()

  private let backEdgeSwipe = MobileWebShellBackEdgeSwipe()
  private let interactiveKeyboardDismiss = MobileWebShellInteractiveKeyboardDismiss()
  private let statusBarTap = MobileWebShellStatusBarTap()
  /// Taken on the first prop commit, not in init: the session id says whether a spare was booted for it.
  private var document: MobileWebShellDocument?
  private var generationDirectory = ""
  private var sessionId = ""
  private var bridgeEnabled = false
  private var appPage = false
  private var compatDrawingConfig: [String: String]?
  private var compatVncConfig: [String: String]?
  private var compatIpadUxConfig: [String: String]?
  private var compatBuild8Config: [String: String]?

  override var keyCommands: [UIKeyCommand]? {
    guard compatBuild8Config?["enabled"] == "1" else {
      return super.keyCommands
    }
    var commands: [UIKeyCommand] = []
    let specs: [(String, UIKeyModifierFlags, Selector, String)] = [
      (UIKeyCommand.inputEscape, [], #selector(handleShortcutEscape), "Close Overlay"),
      ("b", [.command], #selector(handleShortcutToggleSidebar), "Toggle Sidebar"),
      ("\\", [.command], #selector(handleShortcutToggleSidebar), "Toggle Sidebar"),
      ("l", [.command], #selector(handleShortcutFocusComposer), "Focus Chat Input"),
      ("[", [.command, .shift], #selector(handleShortcutPrevTab), "Previous Tab"),
      ("]", [.command, .shift], #selector(handleShortcutNextTab), "Next Tab"),
      (UIKeyCommand.inputUpArrow, [.command, .alternate], #selector(handleShortcutPrevWorkspace), "Previous Workspace"),
      (UIKeyCommand.inputDownArrow, [.command, .alternate], #selector(handleShortcutNextWorkspace), "Next Workspace"),
    ]
    for (input, modifiers, action, title) in specs {
      let command = UIKeyCommand(title: title, action: action, input: input, modifierFlags: modifiers)
      if #available(iOS 15.0, *) {
        command.wantsPriorityOverSystemBehavior = true
      }
      commands.append(command)
    }
    return commands
  }

  @objc private func handleShortcutEscape() {
    document?.dispatchCompatShortcut("escape")
  }

  @objc private func handleShortcutToggleSidebar() {
    document?.dispatchCompatShortcut("toggleSidebar")
  }

  @objc private func handleShortcutFocusComposer() {
    document?.dispatchCompatShortcut("focusComposer")
  }

  @objc private func handleShortcutPrevTab() {
    document?.dispatchCompatShortcut("prevTab")
  }

  @objc private func handleShortcutNextTab() {
    document?.dispatchCompatShortcut("nextTab")
  }

  @objc private func handleShortcutPrevWorkspace() {
    document?.dispatchCompatShortcut("prevWorkspace")
  }

  @objc private func handleShortcutNextWorkspace() {
    document?.dispatchCompatShortcut("nextWorkspace")
  }

  override func didMoveToWindow() {
    super.didMoveToWindow()
    document?.loadWhenIsolated()
    interactiveKeyboardDismiss.windowAttachmentDidChange(attached: window != nil)
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    interactiveKeyboardDismiss.hostLayoutDidChange(bounds: bounds)
    statusBarTap.layout(bounds: bounds)
  }

  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    addGestureRecognizer(backEdgeSwipe.pan)
    backEdgeSwipe.onCommit = { [weak self] in self?.onBackEdgeSwipe() }
    backEdgeSwipe.post = { [weak self] frame, ran in
      self?.document?.postHostFrame(frame, ran: ran) == true
    }
    interactiveKeyboardDismiss.onDragActiveChange = { [weak self] active in
      self?.onInteractiveKeyboardDragChange(["active": active])
    }
    interactiveKeyboardDismiss.install(in: self, backEdgePan: backEdgeSwipe.pan)
    statusBarTap.onTap = { [weak self] in self?.document?.statusBarTapped() }
    statusBarTap.install(in: self)
  }

  private func hostDocument() -> MobileWebShellDocument {
    let document = MobileWebShellSparePool.shared.document(for: sessionId, sink: self)
    let webView = document.webView
    webView.translatesAutoresizingMaskIntoConstraints = false
    addSubview(webView)
    NSLayoutConstraint.activate([
      webView.topAnchor.constraint(equalTo: topAnchor),
      webView.bottomAnchor.constraint(equalTo: bottomAnchor),
      webView.leadingAnchor.constraint(equalTo: leadingAnchor),
      webView.trailingAnchor.constraint(equalTo: trailingAnchor)
    ])
    interactiveKeyboardDismiss.attach(webView: webView)
    return document
  }

  func setBackEdgeSwipe(_ value: Bool) {
    backEdgeSwipe.pan.isEnabled = value
  }

  /// The page follows the swipe and goes Back itself.
  func setBackSwipeProgress(_ value: Bool) {
    backEdgeSwipe.streams = value
  }

  func setChatDismissZone(_ value: [String: Double]?) {
    interactiveKeyboardDismiss.setDismissZone(value)
  }

  func setCompatDrawingConfig(_ value: [String: String]?) {
    compatDrawingConfig = value
    document?.setCompatDrawingConfig(value)
  }
  func setCompatVncConfig(_ value: [String: String]?) {
    compatVncConfig = value
    document?.setCompatVncConfig(value)
  }
  func setCompatIpadUxConfig(_ value: [String: String]?) {
    compatIpadUxConfig = value
    document?.setCompatIpadUxConfig(value)
  }
  func setCompatBuild8Config(_ value: [String: String]?) {
    compatBuild8Config = value
    document?.setCompatBuild8Config(value)
  }
  func setGenerationDirectory(_ value: String) {
    generationDirectory = value
  }

  func setSessionId(_ value: String) {
    sessionId = value
  }

  func setBridgeEnabled(_ value: Bool) {
    bridgeEnabled = value
  }

  func setAppPage(_ value: Bool) {
    appPage = value
  }

  func propsDidUpdate() {
    let document = self.document ?? hostDocument()
    self.document = document
    document.isAppPage = appPage
    document.apply(
      generationDirectory: generationDirectory,
      sessionId: sessionId,
      bridgeEnabled: bridgeEnabled
    )
    document.setCompatDrawingConfig(compatDrawingConfig)
    document.setCompatVncConfig(compatVncConfig)
    document.setCompatIpadUxConfig(compatIpadUxConfig)
    document.setCompatBuild8Config(compatBuild8Config)
  }

  func focusCompatComposer(promise: Promise) {
    guard let document else {
      promise.resolve(false)
      return
    }
    document.focusCompatComposer(promise: promise)
  }

  func dispatchCompatShortcut(_ action: String, promise: Promise) {
    guard let document else {
      promise.resolve(false)
      return
    }
    document.dispatchCompatShortcut(action)
    promise.resolve(true)
  }

  func postBridgeMessage(_ json: String, promise: Promise) throws {
    guard let document else { throw MobileWebShellBridgeUnavailableException() }
    try document.postBridgeMessage(json, promise: promise)
  }

  func deliverCompatAnnotateResult(
    requestId: String,
    base64: String?,
    mimeType: String?,
    promise: Promise
  ) {
    guard let document else {
      promise.resolve(false)
      return
    }
    document.deliverCompatAnnotateResult(
      requestId: requestId,
      base64: base64,
      mimeType: mimeType,
      promise: promise
    )
  }

  func documentLoadState(_ payload: [String: Any]) {
    onLoadState(payload)
  }

  func documentBridgeMessage(_ json: String) {
    onBridgeMessage(["json": json])
  }

  func documentExternalNavigation(_ url: String) {
    onExternalNavigation(["url": url])
  }

  func documentCompatDrawingAction(_ action: String) {
    onCompatDrawingAction(["action": action])
  }

  func documentCompatAnnotateRequest(_ payload: [String: Any]) {
    onCompatAnnotateRequest(payload)
  }

  func documentCompatVncEvent(_ payload: [String: Any]) {
    onCompatVncEvent(payload)
  }

  func documentCompatIpadUxEvent(_ payload: [String: Any]) {
    onCompatIpadUxEvent(payload)
  }

  func documentCompatBuild8Event(_ payload: [String: Any]) {
    onCompatBuild8Event(payload)
  }
}
