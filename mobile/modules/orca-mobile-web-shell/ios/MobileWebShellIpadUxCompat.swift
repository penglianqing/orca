import Foundation
import WebKit

/// Compatibility bridge for iPad hardware keyboard Enter-to-Send (with Shift+Enter newline & IME
/// protection) and Smartisan-style "Big Bang" (大爆炸) word-selection copy when connected to a
/// stock desktop Orca web bundle (`b0e4fac6907a`).
enum MobileWebShellIpadUxCompat {
  static let handlerName = "orcaIpadUxCompat"

  static let installerScript = #"""
  (function(){
    if (globalThis.__orcaIpadUxCompat) return;

    var activeConfig = null;
    var observer = null;
    var rafId = 0;
    var syncing = false;
    var composingActive = false;
    var lastMessageRow = null;
    var lastMessageText = '';

    if (typeof globalThis.__orcaIpadHardwareKeyboardConnected !== 'boolean') {
      globalThis.__orcaIpadHardwareKeyboardConnected = false;
    }

    var DEFAULT_SEND_LABELS = ['Send message', 'Send', '发送消息', '发送', '傳送訊息', '傳送'];
    var DEFAULT_COPY_LABELS = ['Copy message', 'Copy', '复制消息', '复制', '複製訊息', '複製'];
    var DEFAULT_SELECT_LABELS = [
      'Select text',
      '选择文本',
      '選取文字',
      'テキストを選択',
      '텍스트 선택',
      'Sélectionner le texte',
      'Text auswählen',
      'Seleccionar texto',
      'Selecionar texto',
      'Выбрать текст',
      'Metni seç'
    ];
    var DEFAULT_DISMISS_LABELS = [
      'Dismiss drawer',
      '关闭抽屉',
      '關閉抽屜面板',
      'Fermer le panneau',
      'Bereich schließen'
    ];

    var BLOCK_TAGS = {
      ADDRESS: 1, ARTICLE: 1, ASIDE: 1, BLOCKQUOTE: 1, DD: 1, DIV: 1, DL: 1, DT: 1,
      FIELDSET: 1, FIGCAPTION: 1, FIGURE: 1, FOOTER: 1, FORM: 1, H1: 1, H2: 1, H3: 1,
      H4: 1, H5: 1, H6: 1, HEADER: 1, HR: 1, LI: 1, MAIN: 1, NAV: 1, OL: 1, P: 1,
      PRE: 1, SECTION: 1, TABLE: 1, TR: 1, UL: 1
    };

    var SPARKLES_PATHS = [
      'M9.937 15.5A2 2 0 0 0 8.5 14.063l-6.135-1.582a.5.5 0 0 1 0-.962L8.5 9.936A2 2 0 0 0 9.937 8.5l1.582-6.135a.5.5 0 0 1 .963 0L14.063 8.5A2 2 0 0 0 15.5 9.937l6.135 1.581a.5.5 0 0 1 0 .964L15.5 14.063a2 2 0 0 0-1.437 1.437l-1.582 6.135a.5.5 0 0 1-.963 0z',
      'M20 3v4',
      'M22 5h-4',
      'M4 17v2',
      'M5 18H3'
    ];

    function postEvent(payload) {
      try {
        if (window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.orcaIpadUxCompat) {
          window.webkit.messageHandlers.orcaIpadUxCompat.postMessage(payload);
        }
      } catch (_) {}
    }

    function norm(text) {
      return typeof text === 'string' ? text.replace(/\s+/g, ' ').trim() : '';
    }

    function matchesAnyLabel(el, primary, defaults) {
      if (!el) return false;
      var aria = norm(el.getAttribute && el.getAttribute('aria-label'));
      var txt = norm(el.textContent);
      if (primary && (aria === primary || txt === primary)) return true;
      for (var i = 0; i < defaults.length; i++) {
        if (aria === defaults[i] || txt === defaults[i]) return true;
      }
      return false;
    }

    function isVisibleElement(el) {
      if (!el || !el.getBoundingClientRect) return false;
      try {
        var style = getComputedStyle(el);
        if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
          return false;
        }
      } catch (_) {}
      var rect = el.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    }

    function makeSparklesSvg(size, color) {
      var ns = 'http://www.w3.org/2000/svg';
      var svg = document.createElementNS(ns, 'svg');
      svg.setAttribute('width', String(size || 16));
      svg.setAttribute('height', String(size || 16));
      svg.setAttribute('viewBox', '0 0 24 24');
      svg.setAttribute('fill', 'none');
      svg.setAttribute('stroke', color || 'currentColor');
      svg.setAttribute('stroke-width', '1.6');
      svg.setAttribute('stroke-linecap', 'round');
      svg.setAttribute('stroke-linejoin', 'round');
      for (var i = 0; i < SPARKLES_PATHS.length; i++) {
        var path = document.createElementNS(ns, 'path');
        path.setAttribute('d', SPARKLES_PATHS[i]);
        svg.appendChild(path);
      }
      return svg;
    }

    // -------------------------------------------------------------------------
    // 1. Hardware Keyboard Enter-to-Send (Shift+Enter newline, IME & touch safe)
    // -------------------------------------------------------------------------

    function findComposerEditor(target) {
      var el = target && target.nodeType === 3 ? target.parentElement : target;
      if (!el || el.nodeType !== 1) return null;
      if (el.matches && el.matches('[data-native-chat-prompt-editor="true"]')) {
        return el;
      }
      if (el.closest) {
        var promptEditor = el.closest('[data-native-chat-prompt-editor="true"]');
        if (promptEditor) return promptEditor;
        var composer = el.closest('[data-testid="native-chat-composer"]');
        if (composer) {
          if (el.tagName === 'TEXTAREA' || el.isContentEditable) {
            return el.closest('[contenteditable="true"], textarea') || el;
          }
          var editable = el.closest('textarea, [contenteditable="true"], [role="textbox"]');
          if (editable && composer.contains(editable)) return editable;
        }
      }
      return null;
    }

    function isSuggestionPopupOpen() {
      var menuCard = document.querySelector('[data-testid="native-chat-composer-menu-card"]');
      if (menuCard && isVisibleElement(menuCard)) return true;
      var popups = document.querySelectorAll('[role="listbox"], [role="menu"]');
      for (var i = 0; i < popups.length; i++) {
        if (isVisibleElement(popups[i])) return true;
      }
      return false;
    }

    function findEnabledSendButton(editor) {
      var scope = (editor && editor.closest && editor.closest('[data-testid="native-chat-composer"]')) || document;
      var buttons = scope.querySelectorAll('[role="button"], button');
      var primaryLabel = activeConfig && activeConfig.sendMessageLabel ? activeConfig.sendMessageLabel : '';
      for (var i = 0; i < buttons.length; i++) {
        var btn = buttons[i];
        if (!matchesAnyLabel(btn, primaryLabel, DEFAULT_SEND_LABELS)) continue;
        if (btn.getAttribute('aria-disabled') === 'true' || btn.disabled) return null;
        if (!isVisibleElement(btn)) continue;
        return btn;
      }
      return null;
    }

    function triggerComposerSend(editor) {
      var sendBtn = findEnabledSendButton(editor);
      if (sendBtn) {
        sendBtn.click();
        return true;
      }
      // Edit mode or alternate composer surface: fall back to one synthetic Cmd+Enter.
      try {
        var synthetic = new KeyboardEvent('keydown', {
          key: 'Enter',
          code: 'Enter',
          keyCode: 13,
          which: 13,
          metaKey: true,
          bubbles: true,
          cancelable: true
        });
        synthetic.__orcaCompatSynthetic = true;
        editor.dispatchEvent(synthetic);
        return true;
      } catch (_) {
        return false;
      }
    }

    function handleCaptureKeyDown(ev) {
      if (!activeConfig || activeConfig.enabled !== '1') return;
      if (globalThis.__orcaIpadHardwareKeyboardConnected !== true) return;
      if (!ev || ev.__orcaCompatSynthetic) return;

      var isEnter = ev.key === 'Enter' || ev.keyCode === 13;
      if (!isEnter) return;

      var editor = findComposerEditor(ev.target);
      if (!editor) return;

      // Chinese / CJK IME composition safety: never intercept Enter while composing.
      if (ev.isComposing || ev.keyCode === 229 || composingActive) {
        return;
      }

      // Let open slash/mention/file suggestion pickers handle Enter.
      if (isSuggestionPopupOpen()) {
        return;
      }

      // Shift+Enter: always pass through so the editor inserts a newline without sending.
      if (ev.shiftKey) {
        return;
      }

      // Cmd+Enter: let stock bundle's native Cmd+Enter submit handler run once (no double-send).
      if (ev.metaKey && !ev.altKey && !ev.ctrlKey) {
        return;
      }

      // Ignore Alt+Enter / Ctrl+Enter chords.
      if (ev.altKey || ev.ctrlKey) {
        return;
      }

      // Plain Enter with hardware keyboard connected -> Send once (block key repeat).
      ev.preventDefault();
      ev.stopPropagation();
      if (typeof ev.stopImmediatePropagation === 'function') {
        ev.stopImmediatePropagation();
      }
      if (ev.repeat) {
        return;
      }
      triggerComposerSend(editor);
    }

    window.addEventListener('compositionstart', function () {
      composingActive = true;
    }, true);
    window.addEventListener('compositionend', function () {
      composingActive = false;
    }, true);
    window.addEventListener('keydown', handleCaptureKeyDown, true);

    // -------------------------------------------------------------------------
    // 2. Message "Big Bang" (大爆炸) Clean Text Extraction & Entry Points
    // -------------------------------------------------------------------------

    function isActionChromeElement(el) {
      if (!el || el.nodeType !== 1) return false;
      if (el.getAttribute('data-orca-bigbang-compat')) return true;
      if (el.getAttribute('data-orca-vnc-compat')) return true;
      if (el.getAttribute('data-orca-drawing-compat')) return true;
      if (el.getAttribute('aria-hidden') === 'true') return true;
      var tag = el.tagName;
      if (tag === 'SVG' || tag === 'STYLE' || tag === 'SCRIPT' || tag === 'NOSCRIPT' || tag === 'BUTTON') {
        return true;
      }
      try {
        var style = getComputedStyle(el);
        if (style.display === 'none' || style.visibility === 'hidden') return true;
      } catch (_) {}
      if (el.getAttribute('role') === 'button') {
        // Keep a pressable wrapper only if it actually wraps structured prose blocks.
        if (!el.querySelector || !el.querySelector('p, pre, ul, ol, blockquote')) {
          return true;
        }
      }
      return false;
    }

    function extractCleanMessageText(rowEl) {
      if (!rowEl) return '';
      var parts = [];
      var lastWasBreak = true;

      function pushBreak() {
        if (!lastWasBreak && parts.length > 0) {
          parts.push('\n');
          lastWasBreak = true;
        }
      }

      function walk(node, inPre) {
        if (!node) return;
        if (node.nodeType === 3) {
          var raw = node.nodeValue || '';
          if (!raw) return;
          if (!inPre && !raw.replace(/\s+/g, '').length) {
            if (!lastWasBreak) {
              parts.push(' ');
            }
            return;
          }
          parts.push(raw);
          if (raw.replace(/\s+/g, '').length > 0) {
            lastWasBreak = false;
          }
          return;
        }
        if (node.nodeType !== 1) return;
        if (isActionChromeElement(node)) return;

        var tag = node.tagName;
        if (tag === 'BR') {
          parts.push('\n');
          lastWasBreak = true;
          return;
        }

        var nextInPre = inPre || tag === 'PRE';
        var isBlock = Boolean(BLOCK_TAGS[tag]);
        if (isBlock) pushBreak();
        var children = node.childNodes;
        for (var i = 0; i < children.length; i++) {
          walk(children[i], nextInPre);
        }
        if (isBlock) pushBreak();
      }

      walk(rowEl, false);
      return parts
        .join('')
        .replace(/\r\n?/g, '\n')
        .replace(/[ \t]+\n/g, '\n')
        .replace(/\n[ \t]+/g, '\n')
        .split('\n')
        .filter(function (line) {
          return !/^[•·‣▪▫◦]\s*$/.test(line.trim());
        })
        .join('\n')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
    }

    function openBigBangText(text) {
      var trimmed = typeof text === 'string' ? text.trim() : '';
      if (!trimmed) return false;
      try {
        var sel = window.getSelection && window.getSelection();
        if (sel && sel.removeAllRanges) sel.removeAllRanges();
      } catch (_) {}
      postEvent({ action: 'openBigBang', text: trimmed });
      return true;
    }

    function openBigBangForRow(rowEl) {
      return openBigBangText(extractCleanMessageText(rowEl));
    }

    function asElement(node) {
      if (!node) return null;
      if (node.nodeType === 1) return node;
      if (node.nodeType === 3) return node.parentElement || null;
      return null;
    }

    function findMessageRowFromElement(node) {
      var el = asElement(node);
      if (!el || !el.closest) return null;
      return el.closest('[data-testid^="chat-row:"]');
    }

    function recordMessageRowFromTarget(target) {
      var rowEl = findMessageRowFromElement(target);
      if (!rowEl) return;
      lastMessageRow = rowEl;
      lastMessageText = extractCleanMessageText(rowEl) || '';
    }

    function hasNativeBigBangButton(container) {
      if (!container || !activeConfig || !activeConfig.bigBangLabel) return false;
      var btns = container.querySelectorAll('[role="button"], button');
      for (var i = 0; i < btns.length; i++) {
        if (btns[i].getAttribute('data-orca-bigbang-compat')) continue;
        if (matchesAnyLabel(btns[i], activeConfig.bigBangLabel, ['Big Bang', '大爆炸'])) {
          return true;
        }
      }
      return false;
    }

    function injectInlineBigBangButtons(config) {
      var copyButtons = document.querySelectorAll('[data-testid^="chat-row:"] [role="button"]');
      for (var i = 0; i < copyButtons.length; i++) {
        var copyBtn = copyButtons[i];
        if (copyBtn.getAttribute('data-orca-bigbang-compat')) continue;
        if (!matchesAnyLabel(copyBtn, config.copyMessageLabel, DEFAULT_COPY_LABELS)) continue;
        var parent = copyBtn.parentElement;
        if (!parent) continue;
        if (parent.querySelector('[data-orca-bigbang-compat="inline-btn"]')) continue;
        if (hasNativeBigBangButton(parent)) continue;

        var rowEl = findMessageRowFromElement(copyBtn);
        if (!rowEl) continue;

        var btn = document.createElement('div');
        btn.setAttribute('data-orca-bigbang-compat', 'inline-btn');
        btn.setAttribute('role', 'button');
        btn.setAttribute('tabindex', '0');
        btn.setAttribute('aria-label', config.bigBangLabel);
        btn.setAttribute('title', config.bigBangLabel);
        btn.style.display = 'inline-flex';
        btn.style.alignItems = 'center';
        btn.style.justifyContent = 'center';
        btn.style.cursor = 'pointer';
        btn.style.paddingTop = '14px';
        btn.style.paddingBottom = '14px';
        btn.style.marginTop = '-14px';
        btn.style.marginBottom = '-14px';
        btn.style.paddingLeft = '8px';
        btn.style.paddingRight = '8px';
        btn.style.marginLeft = '4px';
        btn.style.marginRight = '4px';
        btn.style.userSelect = 'none';
        btn.style.webkitUserSelect = 'none';

        var copySvg = copyBtn.querySelector('svg');
        var iconColor = (copySvg && (copySvg.getAttribute('stroke') || getComputedStyle(copySvg).color)) || 'currentColor';
        btn.appendChild(makeSparklesSvg(16, iconColor));

        (function (targetRow, buttonEl) {
          buttonEl.addEventListener('pointerdown', function () {
            buttonEl.style.opacity = '0.55';
          });
          var restore = function () { buttonEl.style.opacity = ''; };
          buttonEl.addEventListener('pointerup', restore);
          buttonEl.addEventListener('pointercancel', restore);
          buttonEl.addEventListener('pointerleave', restore);
          buttonEl.addEventListener('click', function (ev) {
            ev.preventDefault();
            ev.stopPropagation();
            lastMessageRow = targetRow;
            openBigBangForRow(targetRow);
          });
        })(rowEl, btn);

        if (copyBtn.nextSibling) {
          parent.insertBefore(btn, copyBtn.nextSibling);
        } else {
          parent.appendChild(btn);
        }
      }
    }

    function replaceTextNodeLabel(root, targetText) {
      var walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      var node;
      while ((node = walker.nextNode())) {
        if (norm(node.nodeValue).length > 0) {
          node.nodeValue = targetText;
          return true;
        }
      }
      return false;
    }

    function dismissModalNear(el) {
      var modal = el && el.closest ? el.closest('[aria-modal="true"]') : null;
      var root = modal || document;
      var buttons = root.querySelectorAll('[role="button"]');
      var primaryDismiss = activeConfig && activeConfig.dismissDrawerLabel ? activeConfig.dismissDrawerLabel : '';
      for (var i = 0; i < buttons.length; i++) {
        if (matchesAnyLabel(buttons[i], primaryDismiss, DEFAULT_DISMISS_LABELS)) {
          buttons[i].click();
          return true;
        }
      }
      for (var j = 0; j < buttons.length; j++) {
        var r = buttons[j].getBoundingClientRect();
        if (r.width >= window.innerWidth * 0.85 && r.height >= window.innerHeight * 0.85) {
          buttons[j].click();
          return true;
        }
      }
      try {
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      } catch (_) {}
      return false;
    }

    function findCandidateActionSheetModals() {
      var modals = [];
      var byAria = document.querySelectorAll('[aria-modal="true"]');
      for (var i = 0; i < byAria.length; i++) {
        modals.push(byAria[i]);
      }
      var sheets = document.querySelectorAll('[data-testid="bottom-drawer-sheet"]');
      for (var j = 0; j < sheets.length; j++) {
        var container = (sheets[j].closest && sheets[j].closest('[aria-modal="true"]')) || sheets[j];
        if (modals.indexOf(container) === -1) {
          modals.push(container);
        }
      }
      return modals;
    }

    function isInteractiveModal(modal) {
      if (!isVisibleElement(modal)) return false;
      try {
        if (getComputedStyle(modal).pointerEvents === 'none') return false;
      } catch (_) {}
      return true;
    }

    function findSeparatorSibling(copyRow) {
      var nextEl = copyRow.nextElementSibling;
      if (nextEl && !nextEl.getAttribute('data-orca-bigbang-compat') && nextEl.getAttribute('role') !== 'button' && !norm(nextEl.textContent)) {
        return nextEl;
      }
      var prevEl = copyRow.previousElementSibling;
      if (prevEl && !prevEl.getAttribute('data-orca-bigbang-compat') && prevEl.getAttribute('role') !== 'button' && !norm(prevEl.textContent)) {
        return prevEl;
      }
      return null;
    }

    function injectActionsSheetBigBangRow(config) {
      var modals = findCandidateActionSheetModals();
      for (var m = 0; m < modals.length; m++) {
        var modal = modals[m];
        if (!isInteractiveModal(modal)) continue;
        if (modal.querySelector('[data-orca-bigbang-compat="sheet-row"]')) continue;
        if (hasNativeBigBangButton(modal)) continue;

        var buttons = modal.querySelectorAll('[role="button"]');
        var copyRow = null;
        var hasSelectText = false;
        for (var i = 0; i < buttons.length; i++) {
          var b = buttons[i];
          if (b.getAttribute('data-orca-bigbang-compat')) continue;
          if (!copyRow && (matchesAnyLabel(b, config.copyMessageLabel, DEFAULT_COPY_LABELS) || matchesAnyLabel(b, config.commonCopyLabel, ['Copy', '复制', '複製']))) {
            copyRow = b;
          }
          if (matchesAnyLabel(b, config.selectTextLabel, DEFAULT_SELECT_LABELS)) {
            hasSelectText = true;
          }
        }
        if (!copyRow || !hasSelectText || !copyRow.parentElement) continue;
        if (copyRow.getAttribute('aria-disabled') === 'true') continue;

        var targetRow = lastMessageRow && document.contains(lastMessageRow) ? lastMessageRow : null;
        var snapshotText = targetRow ? extractCleanMessageText(targetRow) : lastMessageText;
        if (!snapshotText) continue;

        var clone = copyRow.cloneNode(true);
        clone.setAttribute('data-orca-bigbang-compat', 'sheet-row');
        clone.setAttribute('aria-label', config.bigBangLabel);
        clone.removeAttribute('data-testid');
        clone.removeAttribute('aria-disabled');
        clone.style.cursor = 'pointer';
        replaceTextNodeLabel(clone, config.bigBangLabel);
        var svg = clone.querySelector('svg');
        if (svg && svg.parentNode) {
          var color = svg.getAttribute('stroke') || getComputedStyle(svg).color || 'currentColor';
          svg.parentNode.replaceChild(makeSparklesSvg(svg.getAttribute('width') || 16, color), svg);
        }

        (function (rowNode, targetMsgRow, fallbackText) {
          var restore = function () { rowNode.style.opacity = ''; };
          rowNode.addEventListener('pointerdown', function () {
            rowNode.style.opacity = '0.6';
          });
          rowNode.addEventListener('pointerup', restore);
          rowNode.addEventListener('pointercancel', restore);
          rowNode.addEventListener('pointerleave', restore);
          rowNode.addEventListener('click', function (ev) {
            ev.preventDefault();
            ev.stopPropagation();
            var text = (targetMsgRow && document.contains(targetMsgRow))
              ? (extractCleanMessageText(targetMsgRow) || fallbackText)
              : fallbackText;
            dismissModalNear(rowNode);
            if (text) {
              openBigBangText(text);
            }
          });
        })(clone, targetRow, snapshotText);

        var insertBeforeNode = copyRow.nextSibling;
        var sepTemplate = findSeparatorSibling(copyRow);
        if (sepTemplate) {
          var sepClone = sepTemplate.cloneNode(true);
          sepClone.setAttribute('data-orca-bigbang-compat', 'sheet-sep');
          copyRow.parentElement.insertBefore(sepClone, insertBeforeNode);
        }
        copyRow.parentElement.insertBefore(clone, insertBeforeNode);
      }
    }

    // Passively record the touched/clicked message row without ever intercepting or blocking
    // the WebShell's own long-press menu gesture.
    document.addEventListener('touchstart', function (ev) {
      var target = (ev.touches && ev.touches.length === 1 && ev.touches[0].target) || ev.target;
      recordMessageRowFromTarget(target);
    }, { capture: true, passive: true });
    document.addEventListener('pointerdown', function (ev) {
      recordMessageRowFromTarget(ev.target);
    }, true);
    document.addEventListener('contextmenu', function (ev) {
      recordMessageRowFromTarget(ev.target);
    }, true);
    document.addEventListener('click', function (ev) {
      recordMessageRowFromTarget(ev.target);
    }, true);

    function cleanupInjected() {
      var nodes = document.querySelectorAll('[data-orca-bigbang-compat]');
      for (var i = 0; i < nodes.length; i++) {
        if (nodes[i].parentNode) nodes[i].parentNode.removeChild(nodes[i]);
      }
    }

    function syncNow() {
      if (syncing) return;
      syncing = true;
      try {
        if (!activeConfig || activeConfig.enabled !== '1') {
          cleanupInjected();
          return;
        }
        injectInlineBigBangButtons(activeConfig);
        injectActionsSheetBigBangRow(activeConfig);
      } finally {
        syncing = false;
      }
    }

    function scheduleSync() {
      if (rafId) return;
      rafId = requestAnimationFrame(function () {
        rafId = 0;
        syncNow();
      });
    }

    function mutationTouchesActionSheet(mutations) {
      for (var i = 0; i < mutations.length; i++) {
        var m = mutations[i];
        if (m.type === 'attributes') return true;
        if (!m.addedNodes || !m.addedNodes.length) continue;
        for (var j = 0; j < m.addedNodes.length; j++) {
          var n = m.addedNodes[j];
          if (!n || n.nodeType !== 1) continue;
          if (
            (n.getAttribute && (n.getAttribute('aria-modal') === 'true' || n.getAttribute('data-testid') === 'bottom-drawer-sheet')) ||
            (n.querySelector && n.querySelector('[aria-modal="true"], [data-testid="bottom-drawer-sheet"]'))
          ) {
            return true;
          }
        }
      }
      return false;
    }

    function ensureObserver() {
      if (observer || !document.documentElement) return;
      observer = new MutationObserver(function (mutations) {
        if (syncing) return;
        if (mutationTouchesActionSheet(mutations)) {
          syncNow();
          scheduleSync();
        } else {
          scheduleSync();
        }
      });
      observer.observe(document.documentElement, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['aria-modal']
      });
    }

    globalThis.__orcaIpadUxCompat = {
      configure: function (cfg) {
        activeConfig = cfg && cfg.enabled === '1' ? cfg : null;
        if (!activeConfig) {
          cleanupInjected();
          return;
        }
        ensureObserver();
        syncNow();
      },
      setHardwareKeyboardConnected: function (connected) {
        globalThis.__orcaIpadHardwareKeyboardConnected = Boolean(connected);
      },
      extractCleanMessageText: extractCleanMessageText,
      syncNow: syncNow
    };
  })();
  """#

  static func makeUserScript() -> WKUserScript {
    WKUserScript(
      source: installerScript,
      injectionTime: .atDocumentStart,
      forMainFrameOnly: true
    )
  }

  static func configureCallScript() -> String {
    "globalThis.__orcaIpadUxCompat && globalThis.__orcaIpadUxCompat.configure(cfg);"
  }

  static func hardwareKeyboardSyncScript() -> String {
    "globalThis.__orcaIpadHardwareKeyboardConnected = Boolean(connected); globalThis.__orcaIpadUxCompat && globalThis.__orcaIpadUxCompat.setHardwareKeyboardConnected(Boolean(connected));"
  }
}
