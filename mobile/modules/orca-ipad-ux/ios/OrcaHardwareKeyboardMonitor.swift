import Foundation
import GameController
import UIKit

private final class OrcaFirstResponderProbe {
  static weak var current: UIResponder?
}

private extension UIResponder {
  @objc func orca_captureCurrentFirstResponder(_ sender: Any?) {
    OrcaFirstResponderProbe.current = self
  }
}

struct OrcaHardwareKeyboardModifiers: Equatable {
  let shift: Bool
  let alt: Bool
  let ctrl: Bool
  let meta: Bool

  static let none = OrcaHardwareKeyboardModifiers(shift: false, alt: false, ctrl: false, meta: false)

  var dictionary: [String: Bool] {
    [
      "shift": shift,
      "alt": alt,
      "ctrl": ctrl,
      "meta": meta,
    ]
  }
}

/// Observes external hardware keyboards on iPadOS via GameController (`GCKeyboard`)
/// and checks active UIKit IME composition state (`UITextInput.markedTextRange`).
/// Uses 100% public Apple frameworks with zero private APIs.
final class OrcaHardwareKeyboardMonitor {
  static let shared = OrcaHardwareKeyboardMonitor()

  var onConnectionChange: ((Bool) -> Void)?
  var onModifiersChange: ((OrcaHardwareKeyboardModifiers) -> Void)?
  var onCommandEnter: (() -> Void)?
  var onShortcut: ((String) -> Void)?

  private var connectObserver: NSObjectProtocol?
  private var disconnectObserver: NSObjectProtocol?
  private var observing = false
  private var lastModifiers: OrcaHardwareKeyboardModifiers = .none

  private init() {}

  var isConnected: Bool {
    GCKeyboard.coalesced != nil
  }

  func currentModifiers() -> OrcaHardwareKeyboardModifiers {
    guard let input = GCKeyboard.coalesced?.keyboardInput else {
      return .none
    }
    let shift =
      (input.button(forKeyCode: .leftShift)?.isPressed ?? false) ||
      (input.button(forKeyCode: .rightShift)?.isPressed ?? false)
    let alt =
      (input.button(forKeyCode: .leftAlt)?.isPressed ?? false) ||
      (input.button(forKeyCode: .rightAlt)?.isPressed ?? false)
    let ctrl =
      (input.button(forKeyCode: .leftControl)?.isPressed ?? false) ||
      (input.button(forKeyCode: .rightControl)?.isPressed ?? false)
    let meta =
      (input.button(forKeyCode: .leftGUI)?.isPressed ?? false) ||
      (input.button(forKeyCode: .rightGUI)?.isPressed ?? false)
    return OrcaHardwareKeyboardModifiers(shift: shift, alt: alt, ctrl: ctrl, meta: meta)
  }

  /// True when the active UIKit first responder currently has unmarked IME composition text
  /// (e.g. Chinese Pinyin / Japanese Kana pre-commit buffer).
  func isActiveTextInputComposing() -> Bool {
    let check = { () -> Bool in
      OrcaFirstResponderProbe.current = nil
      UIApplication.shared.sendAction(
        #selector(UIResponder.orca_captureCurrentFirstResponder(_:)),
        to: nil,
        from: nil,
        for: nil
      )
      guard let textInput = OrcaFirstResponderProbe.current as? UITextInput else {
        return false
      }
      return textInput.markedTextRange != nil
    }
    if Thread.isMainThread {
      return check()
    }
    return DispatchQueue.main.sync(execute: check)
  }

  func snapshotDictionary() -> [String: Any] {
    let connected = isConnected
    let mods = connected ? currentModifiers() : .none
    return [
      "connected": connected,
      "shift": mods.shift,
      "alt": mods.alt,
      "ctrl": mods.ctrl,
      "meta": mods.meta,
      "isComposing": isActiveTextInputComposing(),
    ]
  }

  func startObserving() {
    guard !observing else { return }
    observing = true

    connectObserver = NotificationCenter.default.addObserver(
      forName: .GCKeyboardDidConnect,
      object: nil,
      queue: .main
    ) { [weak self] _ in
      guard let self else { return }
      self.bindCurrentKeyboardHandler()
      self.onConnectionChange?(self.isConnected)
    }

    disconnectObserver = NotificationCenter.default.addObserver(
      forName: .GCKeyboardDidDisconnect,
      object: nil,
      queue: .main
    ) { [weak self] _ in
      guard let self else { return }
      self.lastModifiers = .none
      self.onModifiersChange?(.none)
      self.onConnectionChange?(self.isConnected)
    }

    bindCurrentKeyboardHandler()
  }

  func stopObserving() {
    guard observing else { return }
    observing = false
    if let connectObserver {
      NotificationCenter.default.removeObserver(connectObserver)
      self.connectObserver = nil
    }
    if let disconnectObserver {
      NotificationCenter.default.removeObserver(disconnectObserver)
      self.disconnectObserver = nil
    }
    GCKeyboard.coalesced?.keyboardInput?.keyChangedHandler = nil
    lastModifiers = .none
  }

  private func bindCurrentKeyboardHandler() {
    guard let input = GCKeyboard.coalesced?.keyboardInput else { return }
    input.keyChangedHandler = { [weak self] _, _, keyCode, pressed in
      DispatchQueue.main.async {
        guard let self else { return }
        let mods = self.currentModifiers()
        if mods != self.lastModifiers {
          self.lastModifiers = mods
          self.onModifiersChange?(mods)
        }
        if pressed,
          keyCode == .returnOrEnter,
          mods.meta,
          !mods.shift,
          !mods.alt,
          !mods.ctrl,
          !self.isActiveTextInputComposing()
        {
          self.onCommandEnter?()
          return
        }
        if pressed, let shortcut = self.resolveShortcut(keyCode: keyCode, mods: mods) {
          self.onShortcut?(shortcut)
        }
      }
    }
  }

  private func resolveShortcut(
    keyCode: GCKeyCode,
    mods: OrcaHardwareKeyboardModifiers
  ) -> String? {
    // Esc (no modifiers, never during active CJK IME composition) -> close modal/sheet & refocus composer
    if keyCode == .escape, !mods.meta, !mods.shift, !mods.alt, !mods.ctrl {
      return isActiveTextInputComposing() ? nil : "escape"
    }
    // Cmd+B or Cmd+\ -> toggle left sidebar
    if mods.meta, !mods.shift, !mods.alt, !mods.ctrl,
      keyCode == .keyB || keyCode == .backslash
    {
      return "toggleSidebar"
    }
    // Cmd+L -> focus chat composer input
    if mods.meta, !mods.shift, !mods.alt, !mods.ctrl, keyCode == .keyL {
      return "focusComposer"
    }
    // Cmd+Shift+[ / Cmd+Shift+] -> previous / next session tab
    if mods.meta, mods.shift, !mods.alt, !mods.ctrl {
      if keyCode == .openBracket {
        return "prevTab"
      }
      if keyCode == .closeBracket {
        return "nextTab"
      }
    }
    // Cmd+Option+Up / Cmd+Option+Down -> previous / next workspace
    if mods.meta, mods.alt, !mods.shift, !mods.ctrl {
      if keyCode == .upArrow {
        return "prevWorkspace"
      }
      if keyCode == .downArrow {
        return "nextWorkspace"
      }
    }
    return nil
  }
}
