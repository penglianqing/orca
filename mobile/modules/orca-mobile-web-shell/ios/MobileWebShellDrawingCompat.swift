import Foundation
import WebKit

/// Compatibility bridge for iPad PencilKit drawing when connected to an older desktop Orca bundle
/// that does not yet declare `native.media.draw` in its mobile-web manifest.
/// Automatically dormant whenever the loaded page already renders its own Create Drawing row.
enum MobileWebShellDrawingCompat {
  static let handlerName = "orcaDrawingCompat"

  static let installerScript = #"""
  (function(){
    if (globalThis.__orcaDrawingCompat) return;
    var activeConfig = null;
    var observer = null;
    var rafId = 0;
    var syncing = false;
    var PENCIL_PATHS = [
      'M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z',
      'm15 5 4 4'
    ];

    function postAction(action) {
      try {
        if (window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.orcaDrawingCompat) {
          window.webkit.messageHandlers.orcaDrawingCompat.postMessage(action);
        }
      } catch (_) {}
    }

    function normalized(text) {
      return typeof text === 'string' ? text.trim() : '';
    }

    function buttonMatchesLabel(el, label) {
      if (!el || !label) return false;
      var aria = normalized(el.getAttribute('aria-label'));
      if (aria === label) return true;
      return normalized(el.textContent) === label;
    }

    function hasAttachSheetContext(photosRow, config) {
      var group = photosRow.parentElement;
      if (!group) return false;
      var siblings = group.children;
      for (var i = 0; i < siblings.length; i++) {
        var sib = siblings[i];
        if (sib !== photosRow && sib.getAttribute('role') === 'button' && buttonMatchesLabel(sib, config.filesLabel)) {
          return true;
        }
      }
      var ancestor = group.parentElement;
      for (var depth = 0; depth < 6 && ancestor; depth++) {
        var headings = ancestor.querySelectorAll('[role="heading"]');
        for (var h = 0; h < headings.length; h++) {
          if (normalized(headings[h].textContent) === config.sheetTitle) {
            return true;
          }
        }
        ancestor = ancestor.parentElement;
      }
      return false;
    }

    function groupAlreadyHasDrawing(group, config) {
      if (group.querySelector('[data-orca-drawing-compat="row"]')) return true;
      var buttons = group.querySelectorAll('[role="button"]');
      for (var i = 0; i < buttons.length; i++) {
        if (buttonMatchesLabel(buttons[i], config.drawingLabel)) return true;
      }
      return false;
    }

    function replaceIconWithPencil(row) {
      var svg = row.querySelector('svg');
      if (!svg) return;
      svg.setAttribute('viewBox', '0 0 24 24');
      svg.setAttribute('fill', 'none');
      svg.setAttribute('stroke-width', svg.getAttribute('stroke-width') || '2');
      svg.setAttribute('stroke-linecap', 'round');
      svg.setAttribute('stroke-linejoin', 'round');
      while (svg.firstChild) svg.removeChild(svg.firstChild);
      var ns = 'http://www.w3.org/2000/svg';
      for (var i = 0; i < PENCIL_PATHS.length; i++) {
        var path = document.createElementNS(ns, 'path');
        path.setAttribute('d', PENCIL_PATHS[i]);
        svg.appendChild(path);
      }
    }

    function replaceRowLabel(row, fromLabel, toLabel) {
      var walker = document.createTreeWalker(row, NodeFilter.SHOW_TEXT);
      var node;
      while ((node = walker.nextNode())) {
        if (normalized(node.nodeValue) === fromLabel) {
          node.nodeValue = toLabel;
          return;
        }
      }
    }

    function createSeparator(photosRow) {
      var next = photosRow.nextElementSibling;
      var sep;
      if (next && next.getAttribute('role') !== 'button' && !next.getAttribute('data-orca-drawing-compat')) {
        sep = next.cloneNode(false);
      } else {
        sep = document.createElement('div');
        sep.style.height = '1px';
        sep.style.marginLeft = '56px';
        sep.style.backgroundColor = 'rgba(128, 128, 128, 0.22)';
      }
      sep.setAttribute('data-orca-drawing-compat', 'sep');
      return sep;
    }

    function bindPhotosDisarm(photosRow) {
      if (photosRow.getAttribute('data-orca-drawing-compat-bound') === '1') return;
      photosRow.setAttribute('data-orca-drawing-compat-bound', '1');
      photosRow.addEventListener('click', function (ev) {
        if (ev.isTrusted) {
          postAction('disarm');
        }
      }, true);
    }

    function cleanupInjected() {
      var nodes = document.querySelectorAll('[data-orca-drawing-compat]');
      for (var i = 0; i < nodes.length; i++) {
        if (nodes[i].parentNode) nodes[i].parentNode.removeChild(nodes[i]);
      }
    }

    function bindDrawingRow(row, photosRow) {
      row.addEventListener('pointerdown', function () {
        row.style.opacity = '0.65';
      });
      var restoreOpacity = function () {
        row.style.opacity = '';
      };
      row.addEventListener('pointerup', restoreOpacity);
      row.addEventListener('pointercancel', restoreOpacity);
      row.addEventListener('pointerleave', restoreOpacity);
      row.addEventListener('click', function (ev) {
        ev.preventDefault();
        ev.stopPropagation();
        postAction('arm');
        photosRow.click();
      });
    }

    function sync() {
      rafId = 0;
      if (!activeConfig || !document.body || syncing) return;
      syncing = true;
      try {
        var buttons = document.body.querySelectorAll('[role="button"]');
        for (var i = 0; i < buttons.length; i++) {
          var photosRow = buttons[i];
          if (photosRow.getAttribute('data-orca-drawing-compat')) continue;
          if (!buttonMatchesLabel(photosRow, activeConfig.photosLabel)) continue;
          if (!hasAttachSheetContext(photosRow, activeConfig)) continue;
          var group = photosRow.parentElement;
          if (!group || groupAlreadyHasDrawing(group, activeConfig)) continue;

          bindPhotosDisarm(photosRow);

          var row = photosRow.cloneNode(true);
          row.removeAttribute('data-orca-drawing-compat-bound');
          row.setAttribute('data-orca-drawing-compat', 'row');
          row.setAttribute('aria-label', activeConfig.drawingLabel);
          replaceIconWithPencil(row);
          replaceRowLabel(row, activeConfig.photosLabel, activeConfig.drawingLabel);
          bindDrawingRow(row, photosRow);

          var sep = createSeparator(photosRow);
          if (photosRow.nextSibling) {
            group.insertBefore(sep, photosRow.nextSibling);
            group.insertBefore(row, sep.nextSibling);
          } else {
            group.appendChild(sep);
            group.appendChild(row);
          }
        }
      } finally {
        syncing = false;
      }
    }

    function scheduleSync() {
      if (!activeConfig || rafId || syncing) return;
      rafId = requestAnimationFrame(sync);
    }

    function ensureObserver() {
      if (observer || !document.body) return;
      observer = new MutationObserver(scheduleSync);
      observer.observe(document.body, { childList: true, subtree: true });
    }

    function configure(config) {
      activeConfig = config && typeof config === 'object' ? config : null;
      if (!activeConfig) {
        if (observer) {
          observer.disconnect();
          observer = null;
        }
        if (rafId) {
          cancelAnimationFrame(rafId);
          rafId = 0;
        }
        cleanupInjected();
        return;
      }
      cleanupInjected();
      if (document.body) {
        ensureObserver();
        sync();
      } else {
        document.addEventListener('DOMContentLoaded', function () {
          if (activeConfig) {
            ensureObserver();
            sync();
          }
        }, { once: true });
      }
    }

    Object.defineProperty(globalThis, '__orcaDrawingCompat', {
      value: { configure: configure },
      configurable: false,
      writable: false,
      enumerable: false
    });
  })();
  """#

  static func makeUserScript() -> WKUserScript {
    WKUserScript(
      source: installerScript,
      injectionTime: .atDocumentEnd,
      forMainFrameOnly: true
    )
  }

  static func configureCallScript() -> String {
    "if (globalThis.__orcaDrawingCompat) { globalThis.__orcaDrawingCompat.configure(cfg); }"
  }
}
