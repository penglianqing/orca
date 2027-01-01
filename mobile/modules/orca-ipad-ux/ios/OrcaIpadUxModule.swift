import ExpoModulesCore

public class OrcaIpadUxModule: Module {
  public func definition() -> ModuleDefinition {
    Name("OrcaIpadUx")

    Events(
      "onHardwareKeyboardChange",
      "onHardwareKeyboardModifiersChange",
      "onHardwareKeyboardCmdEnter"
    )

    OnStartObserving { [weak self] in
      let monitor = OrcaHardwareKeyboardMonitor.shared
      monitor.onConnectionChange = { [weak self] connected in
        self?.sendEvent("onHardwareKeyboardChange", ["connected": connected])
      }
      monitor.onModifiersChange = { [weak self] modifiers in
        self?.sendEvent("onHardwareKeyboardModifiersChange", modifiers.dictionary)
      }
      monitor.onCommandEnter = { [weak self] in
        self?.sendEvent("onHardwareKeyboardCmdEnter", [:])
      }
      monitor.startObserving()
    }

    OnStopObserving {
      let monitor = OrcaHardwareKeyboardMonitor.shared
      monitor.stopObserving()
      monitor.onConnectionChange = nil
      monitor.onModifiersChange = nil
      monitor.onCommandEnter = nil
    }

    OnDestroy {
      let monitor = OrcaHardwareKeyboardMonitor.shared
      monitor.stopObserving()
      monitor.onConnectionChange = nil
      monitor.onModifiersChange = nil
      monitor.onCommandEnter = nil
    }

    Function("isHardwareKeyboardConnected") { () -> Bool in
      OrcaHardwareKeyboardMonitor.shared.isConnected
    }

    Function("getHardwareKeyboardState") { () -> [String: Any] in
      OrcaHardwareKeyboardMonitor.shared.snapshotDictionary()
    }

    Function("tokenizeForBigBang") { (text: String) -> [[String: Any]] in
      OrcaBigBangTokenizer.tokenize(text)
    }
  }
}
