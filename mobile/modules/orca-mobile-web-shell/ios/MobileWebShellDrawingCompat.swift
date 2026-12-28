import Foundation
import WebKit

/// Compatibility bridge for iPad PencilKit drawing & screenshot annotation when connected to an
/// older desktop Orca bundle that does not yet declare `native.media.draw` / `native.media.annotate`.
/// Automatically dormant whenever the loaded page already renders its own native entrypoints.
enum MobileWebShellDrawingCompat {
  static let handlerName = "orcaDrawingCompat"

  static let installerScript = #"""
  (function(){
    if (globalThis.__orcaDrawingCompat) return;
    var activeConfig = null;
    var observer = null;
    var rafId = 0;
    var syncing = false;
    var annotateSeq = 0;
    var pendingAnnotate = null;
    var IMAGE_FILE_EXT_RE = /\.(png|jpe?g|webp|heic|heif|gif|bmp|tiff?)$/i;
    var PENCIL_PATHS = [
      'M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z',
      'm15 5 4 4'
    ];

    function postMessageToNative(payload) {
      try {
        if (window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.orcaDrawingCompat) {
          window.webkit.messageHandlers.orcaDrawingCompat.postMessage(payload);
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
          postMessageToNative('disarm');
        }
      }, true);
    }

    function cleanupInjected() {
      var nodes = document.querySelectorAll('[data-orca-drawing-compat], [data-orca-annotate-compat]');
      for (var i = 0; i < nodes.length; i++) {
        if (nodes[i].parentNode) nodes[i].parentNode.removeChild(nodes[i]);
      }
      pendingAnnotate = null;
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
        postMessageToNative('arm');
        photosRow.click();
      });
    }

    function extractThumbImageSrc(container) {
      var img = container.querySelector('img');
      if (img) {
        var src = img.currentSrc || img.getAttribute('src') || img.src || '';
        if (src) return src;
      }
      var styled = container.querySelectorAll('[style*="background-image"]');
      for (var i = 0; i < styled.length; i++) {
        var bg = styled[i].style && styled[i].style.backgroundImage ? styled[i].style.backgroundImage : '';
        var match = /url\((['"]?)(.*?)\1\)/.exec(bg);
        if (match && match[2]) return match[2];
      }
      return '';
    }

    function isContainerUploading(container, config) {
      var labeled = container.querySelectorAll('[aria-label]');
      for (var i = 0; i < labeled.length; i++) {
        var aria = normalized(labeled[i].getAttribute('aria-label'));
        if (config.uploadingImageLabel && aria === config.uploadingImageLabel) return true;
        if (config.uploadingFilePrefix && aria.indexOf(config.uploadingFilePrefix) === 0) return true;
      }
      return false;
    }

    function containerAlreadyHasAnnotate(container, config) {
      if (container.querySelector('[data-orca-annotate-compat="btn"]')) return true;
      var buttons = container.querySelectorAll('[role="button"], button');
      for (var i = 0; i < buttons.length; i++) {
        if (buttonMatchesLabel(buttons[i], config.annotateLabel)) return true;
      }
      return false;
    }

    function extractImageFileNameFromRemoveLabel(ariaLabel, config) {
      if (!ariaLabel || !config.removeFilePrefix) return '';
      if (config.removeImageLabel && ariaLabel === config.removeImageLabel) return '';
      var prefix = config.removeFilePrefix;
      var suffix = config.removeFileSuffix || '';
      if (ariaLabel.indexOf(prefix) !== 0) return '';
      if (suffix && ariaLabel.slice(ariaLabel.length - suffix.length) !== suffix) return '';
      var candidate = ariaLabel.slice(prefix.length, ariaLabel.length - suffix.length).trim();
      if (!candidate || !IMAGE_FILE_EXT_RE.test(candidate)) return '';
      return candidate;
    }

    function findComposerEditor(itemNode) {
      var composer = itemNode && itemNode.closest
        ? itemNode.closest('[data-testid="native-chat-composer"]')
        : null;
      var root = composer || document;
      return (
        root.querySelector('[data-native-chat-prompt-editor="true"]') ||
        root.querySelector('[role="textbox"][aria-multiline="true"]') ||
        root.querySelector('[contenteditable="true"]')
      );
    }

    function readSrcAsDataUrl(src, callback) {
      if (!src) {
        callback('');
        return;
      }
      if (/^data:image\//i.test(src)) {
        callback(src);
        return;
      }
      try {
        fetch(src)
          .then(function (resp) { return resp.blob(); })
          .then(function (blob) {
            var reader = new FileReader();
            reader.onloadend = function () {
              callback(typeof reader.result === 'string' ? reader.result : '');
            };
            reader.onerror = function () { callback(''); };
            reader.readAsDataURL(blob);
          })
          .catch(function () { callback(''); });
      } catch (_) {
        callback('');
      }
    }

    function createAnnotateButton(label, variant) {
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.setAttribute('data-orca-annotate-compat', 'btn');
      btn.setAttribute('aria-label', label);
      btn.textContent = label;
      btn.style.position = 'absolute';
      btn.style.zIndex = '20';
      btn.style.display = 'flex';
      btn.style.alignItems = 'center';
      btn.style.justifyContent = 'center';
      btn.style.borderRadius = '6px';
      btn.style.border = '1px solid rgba(255, 255, 255, 0.42)';
      btn.style.backgroundColor = 'rgba(18, 18, 22, 0.86)';
      btn.style.color = '#ffffff';
      btn.style.fontSize = '10px';
      btn.style.fontWeight = '600';
      btn.style.lineHeight = '1';
      btn.style.margin = '0';
      btn.style.cursor = 'pointer';
      btn.style.whiteSpace = 'nowrap';
      btn.style.overflow = 'hidden';
      btn.style.boxSizing = 'border-box';
      btn.style.pointerEvents = 'auto';
      btn.style.webkitTapHighlightColor = 'transparent';
      if (variant === 'file') {
        btn.style.right = '6px';
        btn.style.bottom = '4px';
        btn.style.height = '22px';
        btn.style.padding = '0 8px';
      } else {
        btn.style.left = '2px';
        btn.style.right = '2px';
        btn.style.bottom = '2px';
        btn.style.height = '20px';
        btn.style.padding = '0 4px';
      }
      var stopEvent = function (ev) {
        ev.stopPropagation();
      };
      btn.addEventListener('pointerdown', function (ev) {
        ev.stopPropagation();
        btn.style.opacity = '0.72';
      });
      var restoreOpacity = function () {
        btn.style.opacity = '';
      };
      btn.addEventListener('pointerup', restoreOpacity);
      btn.addEventListener('pointercancel', restoreOpacity);
      btn.addEventListener('pointerleave', restoreOpacity);
      btn.addEventListener('mousedown', stopEvent);
      btn.addEventListener('touchstart', stopEvent);
      return btn;
    }

    function startAnnotateRequest(itemNode, removeBtn, fileName) {
      if (pendingAnnotate) return;
      var editor = findComposerEditor(itemNode);
      var requestId = 'ann-' + (++annotateSeq) + '-' + Date.now();
      pendingAnnotate = {
        requestId: requestId,
        href: window.location ? String(window.location.href) : '',
        itemNode: itemNode,
        removeBtn: removeBtn,
        editor: editor
      };
      if (fileName) {
        postMessageToNative({
          action: 'annotate',
          requestId: requestId,
          dataUrl: '',
          fileName: fileName
        });
        return;
      }
      var src = extractThumbImageSrc(itemNode);
      readSrcAsDataUrl(src, function (dataUrl) {
        if (!pendingAnnotate || pendingAnnotate.requestId !== requestId) return;
        if (!dataUrl) {
          pendingAnnotate = null;
          return;
        }
        postMessageToNative({
          action: 'annotate',
          requestId: requestId,
          dataUrl: dataUrl,
          fileName: ''
        });
      });
    }

    function decodeBase64ToBytes(base64) {
      var binary = atob(base64);
      var bytes = new Uint8Array(binary.length);
      for (var i = 0; i < binary.length; i++) {
        bytes[i] = binary.charCodeAt(i);
      }
      return bytes;
    }

    function createAnnotatedFile(bytes, mime) {
      var fileName = 'annotated-' + Date.now() + '.png';
      try {
        return new File([bytes], fileName, { type: mime });
      } catch (_) {
        var blob = new Blob([bytes], { type: mime });
        blob.name = fileName;
        return blob;
      }
    }

    function completeAnnotate(requestId, base64, mimeType) {
      var req = pendingAnnotate;
      if (!req || req.requestId !== requestId) return false;
      pendingAnnotate = null;
      if (!base64 || typeof base64 !== 'string') return false;
      var currentHref = window.location ? String(window.location.href) : '';
      if (req.href !== currentHref) return false;
      if (!req.itemNode || !req.itemNode.isConnected) return false;
      if (!req.removeBtn || !req.removeBtn.isConnected) return false;
      var editor = req.editor && req.editor.isConnected ? req.editor : findComposerEditor(req.itemNode);
      if (!editor || !editor.isConnected) return false;

      var mime = typeof mimeType === 'string' && mimeType ? mimeType : 'image/png';
      var bytes;
      try {
        bytes = decodeBase64ToBytes(base64);
      } catch (_) {
        return false;
      }
      var file = createAnnotatedFile(bytes, mime);

      req.removeBtn.click();

      var pasteEvent = new Event('paste', { bubbles: true, cancelable: true });
      var clipboardData = {
        items: [{
          kind: 'file',
          type: mime,
          getAsFile: function () { return file; }
        }],
        files: [file],
        types: ['Files'],
        getData: function () { return ''; }
      };
      Object.defineProperty(pasteEvent, 'clipboardData', {
        value: clipboardData,
        configurable: true
      });
      editor.dispatchEvent(pasteEvent);
      return true;
    }

    function syncCreateDrawing(config) {
      if (config.enableCreateDrawing === '0') return;
      var buttons = document.body.querySelectorAll('[role="button"]');
      for (var i = 0; i < buttons.length; i++) {
        var photosRow = buttons[i];
        if (photosRow.getAttribute('data-orca-drawing-compat')) continue;
        if (!buttonMatchesLabel(photosRow, config.photosLabel)) continue;
        if (!hasAttachSheetContext(photosRow, config)) continue;
        var group = photosRow.parentElement;
        if (!group || groupAlreadyHasDrawing(group, config)) continue;

        bindPhotosDisarm(photosRow);

        var row = photosRow.cloneNode(true);
        row.removeAttribute('data-orca-drawing-compat-bound');
        row.setAttribute('data-orca-drawing-compat', 'row');
        row.setAttribute('aria-label', config.drawingLabel);
        replaceIconWithPencil(row);
        replaceRowLabel(row, config.photosLabel, config.drawingLabel);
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
    }

    function syncAnnotateButtons(config) {
      if (config.enableAnnotate !== '1' || !config.annotateLabel) return;
      var buttons = document.body.querySelectorAll('[role="button"]');
      for (var i = 0; i < buttons.length; i++) {
        var removeBtn = buttons[i];
        if (
          removeBtn.getAttribute('data-orca-drawing-compat') ||
          removeBtn.getAttribute('data-orca-annotate-compat')
        ) {
          continue;
        }
        var aria = normalized(removeBtn.getAttribute('aria-label'));
        if (!aria) continue;
        var container = removeBtn.parentElement;
        if (!container || containerAlreadyHasAnnotate(container, config)) continue;
        if (isContainerUploading(container, config)) continue;

        if (config.removeImageLabel && aria === config.removeImageLabel) {
          var thumbSrc = extractThumbImageSrc(container);
          if (!thumbSrc) continue;
          if (!container.style.position) {
            container.style.position = 'relative';
          }
          var thumbBtn = createAnnotateButton(config.annotateLabel, 'thumb');
          (function (node, rem) {
            thumbBtn.addEventListener('click', function (ev) {
              ev.preventDefault();
              ev.stopPropagation();
              startAnnotateRequest(node, rem, '');
            });
          })(container, removeBtn);
          container.appendChild(thumbBtn);
          continue;
        }

        var fileName = extractImageFileNameFromRemoveLabel(aria, config);
        if (fileName) {
          if (!container.style.position) {
            container.style.position = 'relative';
          }
          var fileBtn = createAnnotateButton(config.annotateLabel, 'file');
          (function (node, rem, name) {
            fileBtn.addEventListener('click', function (ev) {
              ev.preventDefault();
              ev.stopPropagation();
              startAnnotateRequest(node, rem, name);
            });
          })(container, removeBtn, fileName);
          container.appendChild(fileBtn);
        }
      }
    }

    function sync() {
      rafId = 0;
      if (!activeConfig || !document.body || syncing) return;
      syncing = true;
      try {
        syncCreateDrawing(activeConfig);
        syncAnnotateButtons(activeConfig);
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
      observer.observe(document.body, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['src', 'style', 'aria-label']
      });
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
      value: {
        configure: configure,
        completeAnnotate: completeAnnotate
      },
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

  static func completeAnnotateCallScript() -> String {
    """
    if (globalThis.__orcaDrawingCompat && globalThis.__orcaDrawingCompat.completeAnnotate) {
      return globalThis.__orcaDrawingCompat.completeAnnotate(requestId, base64, mimeType);
    }
    return false;
    """
  }
}
