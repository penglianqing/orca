import Foundation
import WebKit

/// Compatibility bridge for per-workspace local VNC tabs when connected to a stock desktop Orca
/// web bundle that does not yet render native VNC rows/tabs.
/// Automatically dormant whenever the loaded page renders `[data-testid="new-tab-vnc-row"]`.
enum MobileWebShellVncCompat {
  static let handlerName = "orcaVncCompat"

  static let installerScript = #"""
  (function(){
    if (globalThis.__orcaVncCompat) return;
    var activeConfig = null;
    var observer = null;
    var resizeObserver = null;
    var observedHeaderEl = null;
    var rafId = 0;
    var syncing = false;
    var lastLayoutSig = '';
    var layoutTimer = 0;

    function postEvent(payload) {
      try {
        if (window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.orcaVncCompat) {
          window.webkit.messageHandlers.orcaVncCompat.postMessage(payload);
        }
      } catch (_) {}
    }

    function norm(text) {
      return typeof text === 'string' ? text.replace(/\s+/g, ' ').trim() : '';
    }

    function hasNativeVnc() {
      return Boolean(document.querySelector('[data-testid="new-tab-vnc-row"]'));
    }

    function makeMonitorSvg(size, color) {
      var ns = 'http://www.w3.org/2000/svg';
      var svg = document.createElementNS(ns, 'svg');
      svg.setAttribute('width', String(size));
      svg.setAttribute('height', String(size));
      svg.setAttribute('viewBox', '0 0 24 24');
      svg.setAttribute('fill', 'none');
      svg.setAttribute('stroke', color || 'currentColor');
      svg.setAttribute('stroke-width', '2');
      svg.setAttribute('stroke-linecap', 'round');
      svg.setAttribute('stroke-linejoin', 'round');

      var rect = document.createElementNS(ns, 'rect');
      rect.setAttribute('width', '20');
      rect.setAttribute('height', '14');
      rect.setAttribute('x', '2');
      rect.setAttribute('y', '3');
      rect.setAttribute('rx', '2');
      svg.appendChild(rect);

      var l1 = document.createElementNS(ns, 'line');
      l1.setAttribute('x1', '8');
      l1.setAttribute('x2', '16');
      l1.setAttribute('y1', '21');
      l1.setAttribute('y2', '21');
      svg.appendChild(l1);

      var l2 = document.createElementNS(ns, 'line');
      l2.setAttribute('x1', '12');
      l2.setAttribute('x2', '12');
      l2.setAttribute('y1', '17');
      l2.setAttribute('y2', '21');
      svg.appendChild(l2);
      return svg;
    }

    function replaceSvgWithMonitor(container, size) {
      var svg = container.querySelector('svg');
      if (!svg) return;
      var color = svg.getAttribute('stroke') || getComputedStyle(svg).color || 'currentColor';
      var monitor = makeMonitorSvg(size || svg.getAttribute('width') || 16, color);
      if (svg.getAttribute('style')) {
        monitor.setAttribute('style', svg.getAttribute('style'));
      }
      if (svg.parentNode) {
        svg.parentNode.replaceChild(monitor, svg);
      }
    }

    function replaceTextNode(root, fromLabel, toLabel) {
      var walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      var node;
      while ((node = walker.nextNode())) {
        if (norm(node.nodeValue) === fromLabel) {
          node.nodeValue = toLabel;
          return true;
        }
      }
      return false;
    }

    function buttonMatchesLabel(el, label) {
      if (!el || !label) return false;
      var aria = norm(el.getAttribute('aria-label'));
      if (aria === label) return true;
      return norm(el.textContent) === label;
    }

    function findNewTabHeading(config) {
      var headings = document.querySelectorAll('[role="heading"]');
      for (var i = 0; i < headings.length; i++) {
        if (norm(headings[i].textContent) === config.newTabTitle) {
          var rect = headings[i].getBoundingClientRect();
          if (rect.width > 0 && rect.height > 0) {
            return headings[i];
          }
        }
      }
      return null;
    }

    function sampleTextColor(root, fallback) {
      if (root) {
        var walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
        var leaf;
        while ((leaf = walker.nextNode())) {
          if (norm(leaf.nodeValue) && leaf.parentElement && !leaf.parentElement.closest('[data-orca-vnc-compat]')) {
            var c = getComputedStyle(leaf.parentElement).color;
            if (c) return c;
          }
        }
      }
      return fallback || getComputedStyle(document.body).color || '#111111';
    }

    function dismissDrawerNear(el, config) {
      var modal = el && el.closest ? el.closest('[aria-modal="true"]') : null;
      var root = modal || document;
      if (config && config.dismissDrawerLabel) {
        var dismissBtn = root.querySelector('[role="button"][aria-label="' + CSS.escape(config.dismissDrawerLabel) + '"]');
        if (dismissBtn) {
          dismissBtn.click();
          return;
        }
      }
      var buttons = root.querySelectorAll('[role="button"]');
      for (var i = 0; i < buttons.length; i++) {
        var r = buttons[i].getBoundingClientRect();
        if (r.width >= window.innerWidth * 0.85 && r.height >= window.innerHeight * 0.85) {
          buttons[i].click();
          return;
        }
      }
      try {
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      } catch (_) {}
    }

    function createSeparatorAfter(anchorRow) {
      var next = anchorRow.nextElementSibling;
      var prev = anchorRow.previousElementSibling;
      var template =
        (next && next.getAttribute('role') !== 'button' && !next.getAttribute('data-orca-vnc-compat') ? next : null) ||
        (prev && prev.getAttribute('role') !== 'button' && !prev.getAttribute('data-orca-vnc-compat') ? prev : null);
      var sep;
      if (template) {
        sep = template.cloneNode(false);
      } else {
        sep = document.createElement('div');
        sep.style.height = '1px';
        sep.style.marginLeft = '56px';
        sep.style.backgroundColor = 'rgba(128, 128, 128, 0.22)';
      }
      sep.setAttribute('data-orca-vnc-compat', 'new-tab-sep');
      return sep;
    }

    function updateNewTabRowHost(row, hostLabel, textColor) {
      var badge = row.querySelector('[data-orca-vnc-compat="new-tab-host"]');
      if (!hostLabel) {
        if (badge && badge.parentNode) badge.parentNode.removeChild(badge);
        return;
      }
      if (!badge) {
        badge = document.createElement('span');
        badge.setAttribute('data-orca-vnc-compat', 'new-tab-host');
        badge.style.marginLeft = 'auto';
        badge.style.paddingLeft = '12px';
        badge.style.fontSize = '14px';
        badge.style.opacity = '0.55';
        badge.style.maxWidth = '55%';
        badge.style.overflow = 'hidden';
        badge.style.textOverflow = 'ellipsis';
        badge.style.whiteSpace = 'nowrap';
        row.appendChild(badge);
      }
      if (textColor) {
        badge.style.color = textColor;
      }
      if (badge.textContent !== hostLabel) {
        badge.textContent = hostLabel;
      }
    }

    function syncNewTabSheet(config) {
      if (hasNativeVnc()) return;
      var heading = findNewTabHeading(config);
      if (!heading) return;

      var sheetRoot = heading;
      var browserRow = null;
      var terminalRow = null;
      for (var depth = 0; depth < 8 && sheetRoot && sheetRoot !== document.body; depth++) {
        var buttons = sheetRoot.querySelectorAll('[role="button"]');
        for (var i = 0; i < buttons.length; i++) {
          var btn = buttons[i];
          if (btn.getAttribute('data-orca-vnc-compat')) continue;
          if (!browserRow && buttonMatchesLabel(btn, config.browserLabel)) {
            browserRow = btn;
          } else if (!terminalRow && buttonMatchesLabel(btn, config.terminalLabel)) {
            terminalRow = btn;
          }
        }
        if (browserRow || terminalRow) break;
        sheetRoot = sheetRoot.parentElement;
      }

      var anchorRow = browserRow || terminalRow;
      if (!anchorRow || !anchorRow.parentElement) return;
      var group = anchorRow.parentElement;

      var rowTextColor = sampleTextColor(anchorRow);
      var existing = group.querySelector('[data-orca-vnc-compat="new-tab-row"]');
      if (existing) {
        updateNewTabRowHost(existing, config.boundHostLabel, rowTextColor);
        return;
      }

      var fromLabel = browserRow ? config.browserLabel : config.terminalLabel;
      var clone = anchorRow.cloneNode(true);
      clone.setAttribute('data-orca-vnc-compat', 'new-tab-row');
      clone.setAttribute('aria-label', config.vncLabel);
      replaceSvgWithMonitor(clone, 16);
      replaceTextNode(clone, fromLabel, config.vncLabel);
      updateNewTabRowHost(clone, config.boundHostLabel, rowTextColor);

      clone.addEventListener('pointerdown', function () {
        clone.style.opacity = '0.65';
      });
      var clearOpacity = function () {
        clone.style.opacity = '';
      };
      clone.addEventListener('pointerup', clearOpacity);
      clone.addEventListener('pointercancel', clearOpacity);
      clone.addEventListener('pointerleave', clearOpacity);
      clone.addEventListener('click', function (ev) {
        ev.preventDefault();
        ev.stopPropagation();
        dismissDrawerNear(clone, activeConfig);
        var openSidebar = findSidebarContainer(activeConfig);
        if (openSidebar) {
          closeSlideOverSidebar(openSidebar, activeConfig);
        }
        postEvent({ action: 'openVnc' });
      });

      var sep = createSeparatorAfter(anchorRow);
      var insertAfter = anchorRow;
      if (insertAfter.nextSibling) {
        group.insertBefore(sep, insertAfter.nextSibling);
        group.insertBefore(clone, sep.nextSibling);
      } else {
        group.appendChild(sep);
        group.appendChild(clone);
      }
    }

    function parseHostTabCount(tabsBtn, config) {
      if (!tabsBtn) return NaN;
      var aria = norm(tabsBtn.getAttribute('aria-label'));
      if (!aria) return NaN;
      if (config.oneTabLabel && aria.indexOf(config.oneTabLabel) === 0) {
        return 1;
      }
      if (config.tabCountPrefix && aria.indexOf(config.tabCountPrefix) === 0) {
        var rest = aria.slice(config.tabCountPrefix.length);
        var mPrefix = /^(\d+)/.exec(rest);
        if (mPrefix) return parseInt(mPrefix[1], 10);
      }
      var m = /^(\d+)/.exec(aria);
      return m ? parseInt(m[1], 10) : NaN;
    }

    function isTabCountButton(btn, config) {
      var aria = norm(btn.getAttribute('aria-label'));
      if (!aria) return false;
      var matchesAria =
        (config.oneTabLabel && aria.indexOf(config.oneTabLabel) === 0) ||
        (config.tabCountSuffix &&
          aria.indexOf(config.tabCountSuffix) > 0 &&
          !isNaN(parseHostTabCount(btn, config)));
      if (!matchesAria) return false;
      var text = norm(btn.textContent);
      return /^\d+\+?$/.test(text);
    }

    function findTabCountButton(config) {
      var buttons = document.querySelectorAll('[role="button"]');
      var best = null;
      for (var i = 0; i < buttons.length; i++) {
        if (isTabCountButton(buttons[i], config)) {
          var rect = buttons[i].getBoundingClientRect();
          if (
            rect.width > 0 &&
            rect.height > 0 &&
            rect.top >= -10 &&
            rect.top < 140 &&
            rect.right > 0 &&
            rect.left < window.innerWidth
          ) {
            best = buttons[i];
          }
        }
      }
      return best;
    }

    function findSessionHeaderContainer(tabsBtn) {
      if (!tabsBtn) return null;
      var cur = tabsBtn.parentElement;
      var best = null;
      for (var d = 0; d < 10 && cur && cur !== document.body; d++) {
        var r = cur.getBoundingClientRect();
        if (r.height >= 40 && r.height <= 145 && r.width >= 80 && r.top <= 40) {
          best = cur;
        }
        cur = cur.parentElement;
      }
      return best;
    }

    function updateTabCountBadge(tabsBtn, vncOpen, config) {
      if (!tabsBtn) return;
      var walker = document.createTreeWalker(tabsBtn, NodeFilter.SHOW_TEXT);
      var numNode = null;
      var node;
      while ((node = walker.nextNode())) {
        if (/^\d+\+?$/.test(norm(node.nodeValue))) {
          numNode = node;
          break;
        }
      }
      if (!numNode) return;
      var hostCount = parseHostTabCount(tabsBtn, config);
      if (isNaN(hostCount)) return;
      var targetNum = vncOpen ? hostCount + 1 : hostCount;
      var targetText = targetNum > 99 ? '99+' : String(targetNum);
      if (norm(numNode.nodeValue) !== targetText) {
        numNode.nodeValue = targetText;
      }
    }

    function restoreTitleChildren(titleBtn) {
      if (!titleBtn) return;
      var kids = titleBtn.children;
      for (var i = 0; i < kids.length; i++) {
        if (kids[i].getAttribute('data-orca-vnc-compat')) continue;
        if (kids[i].getAttribute('data-orca-vnc-hidden') === '1') {
          kids[i].style.visibility = '';
          kids[i].removeAttribute('data-orca-vnc-hidden');
        }
      }
    }

    function syncHeaderTitleOverlay(headerEl, config) {
      if (!headerEl) return;
      var existing = headerEl.querySelector('[data-orca-vnc-compat="header-title"]');
      if (config.vncActive !== '1') {
        if (existing) {
          restoreTitleChildren(existing.parentElement);
          if (existing.parentNode) existing.parentNode.removeChild(existing);
        }
        return;
      }

      // Find the center title button in the header.
      var buttons = headerEl.querySelectorAll('[role="button"]');
      var headerRect = headerEl.getBoundingClientRect();
      var centerX = headerRect.left + headerRect.width / 2;
      var titleBtn = null;
      var bestDist = Infinity;
      for (var i = 0; i < buttons.length; i++) {
        var b = buttons[i];
        if (b.getAttribute('data-orca-vnc-compat')) continue;
        var br = b.getBoundingClientRect();
        if (br.width < 60 || br.height < 24) continue;
        var bx = br.left + br.width / 2;
        var dist = Math.abs(bx - centerX);
        if (dist < bestDist) {
          bestDist = dist;
          titleBtn = b;
        }
      }
      if (!titleBtn) return;

      if (titleBtn.getAttribute('data-orca-vnc-title-bound') !== '1') {
        titleBtn.setAttribute('data-orca-vnc-title-bound', '1');
        titleBtn.addEventListener('click', function (ev) {
          if (activeConfig && activeConfig.vncActive === '1') {
            ev.preventDefault();
            ev.stopPropagation();
            postEvent({ action: 'openVncMenu' });
          }
        }, true);
      }

      // Sample crisp primary text color from an existing title text leaf inside titleBtn.
      var textColor = '';
      var walker = document.createTreeWalker(titleBtn, NodeFilter.SHOW_TEXT);
      var textLeaf;
      while ((textLeaf = walker.nextNode())) {
        if (norm(textLeaf.nodeValue) && textLeaf.parentElement && !textLeaf.parentElement.closest('[data-orca-vnc-compat]')) {
          textColor = getComputedStyle(textLeaf.parentElement).color;
          break;
        }
      }
      if (!textColor) {
        textColor = getComputedStyle(document.body).color || '#111111';
      }

      // Hide underlying host tab title cleanly without mutating React text nodes.
      var kids = titleBtn.children;
      for (var k = 0; k < kids.length; k++) {
        if (kids[k].getAttribute('data-orca-vnc-compat')) continue;
        kids[k].style.visibility = 'hidden';
        kids[k].setAttribute('data-orca-vnc-hidden', '1');
      }

      var subtitleText = config.workspaceName
        ? (config.boundHostLabel ? config.workspaceName + ' · ' + config.boundHostLabel : config.workspaceName)
        : config.boundHostLabel;

      if (!existing) {
        existing = document.createElement('div');
        existing.setAttribute('data-orca-vnc-compat', 'header-title');
        existing.style.position = 'absolute';
        existing.style.top = '0';
        existing.style.bottom = '0';
        existing.style.left = '0';
        existing.style.right = '0';
        existing.style.display = 'flex';
        existing.style.flexDirection = 'column';
        existing.style.alignItems = 'center';
        existing.style.justifyContent = 'center';
        existing.style.pointerEvents = 'none';
        existing.style.zIndex = '5';
        if (getComputedStyle(titleBtn).position === 'static') {
          titleBtn.style.position = 'relative';
        }
        titleBtn.appendChild(existing);
      }
      existing.innerHTML = '';

      var row = document.createElement('div');
      row.style.display = 'flex';
      row.style.alignItems = 'center';
      row.style.gap = '6px';
      row.style.maxWidth = '100%';
      row.appendChild(makeMonitorSvg(16, textColor));
      var titleSpan = document.createElement('span');
      titleSpan.textContent = config.vncLabel;
      titleSpan.style.fontSize = '15px';
      titleSpan.style.fontWeight = '600';
      titleSpan.style.color = textColor;
      titleSpan.style.whiteSpace = 'nowrap';
      row.appendChild(titleSpan);
      existing.appendChild(row);

      if (subtitleText) {
        var sub = document.createElement('div');
        sub.textContent = subtitleText;
        sub.style.fontSize = '12px';
        sub.style.opacity = '0.62';
        sub.style.color = textColor;
        sub.style.maxWidth = '100%';
        sub.style.overflow = 'hidden';
        sub.style.textOverflow = 'ellipsis';
        sub.style.whiteSpace = 'nowrap';
        existing.appendChild(sub);
      }
    }

    function bindMoreButton(headerEl, config) {
      if (!headerEl || !config.moreActionsLabel) return;
      var moreBtn = headerEl.querySelector('[aria-label="' + CSS.escape(config.moreActionsLabel) + '"]');
      if (!moreBtn || moreBtn.getAttribute('data-orca-vnc-more-bound') === '1') return;
      moreBtn.setAttribute('data-orca-vnc-more-bound', '1');
      moreBtn.addEventListener('click', function (ev) {
        if (activeConfig && activeConfig.vncActive === '1') {
          ev.preventDefault();
          ev.stopPropagation();
          postEvent({ action: 'openVncMenu' });
        }
      }, true);
    }

    function findSidebarContainer(config) {
      // MobileSessionSidebar has a floating "New tab" pill button at the bottom.
      var buttons = document.querySelectorAll('[role="button"]');
      var best = null;
      for (var i = 0; i < buttons.length; i++) {
        var b = buttons[i];
        if (b.getAttribute('data-orca-vnc-compat')) continue;
        if (b.closest && b.closest('[aria-hidden="true"]')) continue;
        if (norm(b.textContent) !== config.newTabTitle) continue;
        var br = b.getBoundingClientRect();
        if (br.width < 80 || br.height < 36 || br.bottom < window.innerHeight - 160) continue;
        // Walk up to the sidebar panel container (contains a scrollable list of tabs).
        var cur = b.parentElement;
        for (var d = 0; d < 5 && cur && cur !== document.body; d++) {
          var cr = cur.getBoundingClientRect();
          if (cr.height >= window.innerHeight * 0.7 && cr.width >= 200 && cr.width <= window.innerWidth) {
            best = cur;
            break;
          }
          cur = cur.parentElement;
        }
      }
      return best;
    }

    function matchesBackToLabel(el, config) {
      var aria = norm(el.getAttribute('aria-label'));
      if (!aria) return false;
      var prefix = config && config.backToPrefix ? config.backToPrefix : '';
      var suffix = config && config.backToSuffix ? config.backToSuffix : '';
      if (!prefix && !suffix) return false;
      if (prefix && aria.indexOf(prefix) !== 0) return false;
      if (suffix && aria.slice(aria.length - suffix.length) !== suffix) return false;
      return aria.length > prefix.length + suffix.length;
    }

    function findSidebarCoverButton(sidebarEl, config) {
      if (!sidebarEl) return null;
      var modalPanel = sidebarEl.closest ? sidebarEl.closest('[aria-modal="true"]') : null;
      var stage = (modalPanel && modalPanel.parentElement) || document;
      var buttons = stage.querySelectorAll('[role="button"]');
      var fallback = null;
      for (var i = 0; i < buttons.length; i++) {
        var btn = buttons[i];
        if (btn.getAttribute('data-orca-vnc-compat')) continue;
        if (sidebarEl.contains(btn)) continue;
        if (modalPanel && modalPanel.contains(btn)) continue;
        if (btn.closest && btn.closest('[aria-hidden="true"]')) continue;
        var rect = btn.getBoundingClientRect();
        if (rect.width <= 0 || rect.height < 80) continue;
        if (matchesBackToLabel(btn, config)) {
          return btn;
        }
        if (modalPanel && !fallback && rect.width >= 30 && rect.height >= window.innerHeight * 0.5) {
          fallback = btn;
        }
      }
      return fallback;
    }

    function closeSlideOverSidebar(sidebarEl, config) {
      var coverBtn = findSidebarCoverButton(sidebarEl, config);
      if (coverBtn) {
        coverBtn.click();
        return true;
      }
      var modalPanel = sidebarEl && sidebarEl.closest ? sidebarEl.closest('[aria-modal="true"]') : null;
      if (modalPanel) {
        try {
          window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        } catch (_) {}
        return true;
      }
      return false;
    }

    function isCloseTabButton(el, config) {
      var aria = norm(el.getAttribute('aria-label'));
      if (!aria || !config.closeTabPrefix) return false;
      if (aria.indexOf(config.closeTabPrefix) !== 0) return false;
      if (config.closeTabSuffix && aria.slice(aria.length - config.closeTabSuffix.length) !== config.closeTabSuffix) {
        return false;
      }
      return true;
    }

    function findOuterSidebarRowButton(closeBtn, sidebarEl) {
      var cur = closeBtn.parentElement;
      while (cur && cur !== sidebarEl) {
        if (cur.getAttribute('role') === 'button') {
          return cur;
        }
        cur = cur.parentElement;
      }
      return null;
    }

    function restoreDimmedHostRows(root) {
      var dimmed = (root || document).querySelectorAll('[data-orca-vnc-dimmed-bg]');
      for (var i = 0; i < dimmed.length; i++) {
        dimmed[i].style.backgroundColor = dimmed[i].getAttribute('data-orca-vnc-dimmed-bg') || '';
        dimmed[i].removeAttribute('data-orca-vnc-dimmed-bg');
      }
    }

    function syncSidebar(config) {
      var sidebarEl = findSidebarContainer(config);
      if (!sidebarEl) return;

      // Find outer host tab <Pressable role="button"> rows (NOT their inner MotionView).
      var allButtons = sidebarEl.querySelectorAll('[role="button"]');
      var hostTabRows = [];
      for (var i = 0; i < allButtons.length; i++) {
        var btn = allButtons[i];
        if (btn.getAttribute('data-orca-vnc-compat')) continue;
        if (!isCloseTabButton(btn, config)) continue;
        var rowBtn = findOuterSidebarRowButton(btn, sidebarEl);
        if (rowBtn && hostTabRows.indexOf(rowBtn) === -1) {
          hostTabRows.push(rowBtn);
        }
      }

      // Fallback for workspaces whose only tab has no close button (e.g. a Bot Home chat).
      // Note: React Native Web omits aria-selected on <button role="button"> rows, so detect the
      // active host row by its non-transparent MotionView highlight fill (or aria-selected="true").
      if (hostTabRows.length === 0) {
        var selectedCandidates = [];
        for (var s = 0; s < allButtons.length; s++) {
          var sb = allButtons[s];
          if (sb.getAttribute('data-orca-vnc-compat')) continue;
          if (norm(sb.textContent) === config.newTabTitle) continue;
          if (!norm(sb.getAttribute('aria-label'))) continue;
          var sbInner = sb.firstElementChild;
          var sbBg = sbInner ? getComputedStyle(sbInner).backgroundColor : '';
          var hasActiveFill = Boolean(sbBg && sbBg !== 'transparent' && sbBg !== 'rgba(0, 0, 0, 0)');
          if (sb.getAttribute('aria-selected') === 'true' || hasActiveFill) {
            selectedCandidates.push(sb);
          }
        }
        if (selectedCandidates.length > 0) {
          hostTabRows.push(selectedCandidates[selectedCandidates.length - 1]);
        }
      }

      var anchorRow = hostTabRows[hostTabRows.length - 1] || null;
      var listParent = anchorRow ? anchorRow.parentElement : null;

      // Also collect sibling host tab rows (e.g. Bot Home tab or split pane rows without ×).
      if (listParent) {
        var children = listParent.children;
        for (var c = 0; c < children.length; c++) {
          var child = children[c];
          if (child.getAttribute('data-orca-vnc-compat')) continue;
          if (
            child.getAttribute('role') === 'button' &&
            norm(child.getAttribute('aria-label')) &&
            hostTabRows.indexOf(child) === -1
          ) {
            hostTabRows.push(child);
          }
        }
      }

      // Bind a single capture listener on the sidebar container so tapping any host tab row
      // (with or without a close button, including Bot Home and Older rows) deactivates VNC.
      if (sidebarEl.getAttribute('data-orca-vnc-sidebar-bound') !== '1') {
        sidebarEl.setAttribute('data-orca-vnc-sidebar-bound', '1');
        sidebarEl.addEventListener('click', function (ev) {
          if (!activeConfig || activeConfig.vncActive !== '1') return;
          var target = ev.target;
          if (!target || !target.closest) return;
          if (target.closest('[data-orca-vnc-compat]')) return;
          var clickedBtn = target.closest('[role="button"]');
          if (!clickedBtn || !sidebarEl.contains(clickedBtn)) return;
          if (norm(clickedBtn.textContent) === activeConfig.newTabTitle) return;
          if (isCloseTabButton(clickedBtn, activeConfig)) return;
          if (clickedBtn.getAttribute('aria-expanded') !== null) return;
          if (!norm(clickedBtn.getAttribute('aria-label'))) return;
          // Exclude Places rows (Source control / Files / Checks / Items) unless it's a host tab row.
          var hasCloseChild = false;
          var nestedBtns = clickedBtn.querySelectorAll('[role="button"]');
          for (var nb = 0; nb < nestedBtns.length; nb++) {
            if (isCloseTabButton(nestedBtns[nb], activeConfig)) {
              hasCloseChild = true;
              break;
            }
          }
          var isDirectListChild =
            clickedBtn.parentElement &&
            clickedBtn.parentElement.getAttribute('data-orca-vnc-list-parent') === '1';
          if (hasCloseChild || isDirectListChild) {
            postEvent({ action: 'deactivateVnc' });
          }
        }, true);
      }

      var existingRow = sidebarEl.querySelector('[data-orca-vnc-compat="sidebar-row"]');
      if (config.vncOpen !== '1') {
        restoreDimmedHostRows(sidebarEl);
        if (existingRow && existingRow.parentNode) existingRow.parentNode.removeChild(existingRow);
        return;
      }

      if (!anchorRow || !listParent) return;
      listParent.setAttribute('data-orca-vnc-list-parent', '1');

      if (!existingRow) {
        var row = document.createElement('div');
        row.setAttribute('data-orca-vnc-compat', 'sidebar-row');
        row.style.display = 'flex';
        row.style.alignItems = 'center';
        row.style.minHeight = '44px';
        row.style.padding = '6px 4px 6px 12px';
        row.style.borderRadius = '10px';
        row.style.marginTop = '2px';
        row.style.cursor = 'pointer';
        row.style.userSelect = 'none';

        var pickArea = document.createElement('div');
        pickArea.setAttribute('role', 'button');
        pickArea.setAttribute('aria-label', config.vncLabel);
        pickArea.style.flex = '1';
        pickArea.style.minWidth = '0';
        pickArea.style.minHeight = '32px';
        pickArea.style.display = 'flex';
        pickArea.style.alignItems = 'center';
        pickArea.style.gap = '12px';

        var iconWrap = document.createElement('span');
        iconWrap.style.display = 'inline-flex';
        iconWrap.style.width = '20px';
        iconWrap.style.alignItems = 'center';
        iconWrap.style.justifyContent = 'center';
        iconWrap.style.flexShrink = '0';
        iconWrap.appendChild(makeMonitorSvg(18, 'currentColor'));

        var textCol = document.createElement('div');
        textCol.style.minWidth = '0';
        textCol.style.flex = '1';
        textCol.style.textAlign = 'left';

        var titleEl = document.createElement('div');
        titleEl.setAttribute('data-orca-vnc-compat', 'sidebar-title');
        titleEl.textContent = config.vncLabel;
        titleEl.style.fontSize = '15px';
        titleEl.style.fontWeight = '400';
        titleEl.style.textAlign = 'left';
        titleEl.style.overflow = 'hidden';
        titleEl.style.textOverflow = 'ellipsis';
        titleEl.style.whiteSpace = 'nowrap';
        textCol.appendChild(titleEl);

        var subEl = document.createElement('div');
        subEl.setAttribute('data-orca-vnc-compat', 'sidebar-host');
        subEl.style.fontSize = '12px';
        subEl.style.opacity = '0.6';
        subEl.style.textAlign = 'left';
        subEl.style.overflow = 'hidden';
        subEl.style.textOverflow = 'ellipsis';
        subEl.style.whiteSpace = 'nowrap';
        textCol.appendChild(subEl);

        pickArea.appendChild(iconWrap);
        pickArea.appendChild(textCol);
        pickArea.addEventListener('pointerdown', function () {
          row.style.opacity = '0.65';
        });
        var clearRowOpacity = function () {
          row.style.opacity = '';
        };
        pickArea.addEventListener('pointerup', clearRowOpacity);
        pickArea.addEventListener('pointercancel', clearRowOpacity);
        pickArea.addEventListener('pointerleave', clearRowOpacity);
        pickArea.addEventListener('click', function (ev) {
          ev.preventDefault();
          ev.stopPropagation();
          postEvent({ action: 'activateVnc' });
          closeSlideOverSidebar(sidebarEl, activeConfig);
        });

        var closeBtn = document.createElement('div');
        closeBtn.setAttribute('role', 'button');
        closeBtn.setAttribute('aria-label', config.closeVncLabel);
        closeBtn.textContent = '×';
        closeBtn.style.width = '36px';
        closeBtn.style.height = '36px';
        closeBtn.style.display = 'flex';
        closeBtn.style.alignItems = 'center';
        closeBtn.style.justifyContent = 'center';
        closeBtn.style.fontSize = '18px';
        closeBtn.style.opacity = '0.55';
        closeBtn.style.flexShrink = '0';
        closeBtn.style.borderRadius = '999px';
        closeBtn.addEventListener('click', function (ev) {
          ev.preventDefault();
          ev.stopPropagation();
          postEvent({ action: 'closeVnc' });
        });

        row.appendChild(pickArea);
        row.appendChild(closeBtn);
        if (anchorRow.nextSibling) {
          listParent.insertBefore(row, anchorRow.nextSibling);
        } else {
          listParent.appendChild(row);
        }
        existingRow = row;
      } else if (existingRow.parentNode !== listParent) {
        if (anchorRow.nextSibling) {
          listParent.insertBefore(existingRow, anchorRow.nextSibling);
        } else {
          listParent.appendChild(existingRow);
        }
      }

      var hostSpan = existingRow.querySelector('[data-orca-vnc-compat="sidebar-host"]');
      if (hostSpan) {
        hostSpan.textContent = config.boundHostLabel || '';
        hostSpan.style.display = config.boundHostLabel ? 'block' : 'none';
      }
      var fg = sampleTextColor(anchorRow);
      existingRow.style.color = fg;
      existingRow.style.backgroundColor =
        config.vncActive === '1' ? 'rgba(128, 128, 128, 0.16)' : 'transparent';

      // Keep active highlight exclusive: when VNC is active, dim any host row's selected fill.
      if (config.vncActive === '1') {
        for (var hr = 0; hr < hostTabRows.length; hr++) {
          var hostRow = hostTabRows[hr];
          var inner = hostRow.firstElementChild;
          if (!inner) continue;
          var computedBg = getComputedStyle(inner).backgroundColor;
          var isHighlighted = Boolean(
            hostRow.getAttribute('aria-selected') === 'true' ||
            (computedBg && computedBg !== 'transparent' && computedBg !== 'rgba(0, 0, 0, 0)')
          );
          if (isHighlighted && inner.getAttribute('data-orca-vnc-dimmed-bg') === null) {
            inner.setAttribute('data-orca-vnc-dimmed-bg', inner.style.backgroundColor || '');
            inner.style.backgroundColor = 'transparent';
          }
        }
      } else {
        restoreDimmedHostRows(sidebarEl);
      }
    }

    function detectOverlayBlocked(headerEl, config) {
      if (findNewTabHeading(config)) return true;
      var dialogs = document.querySelectorAll('[aria-modal="true"], [role="dialog"], [role="menu"]');
      for (var i = 0; i < dialogs.length; i++) {
        var r = dialogs[i].getBoundingClientRect();
        if (r.width > 40 && r.height > 40) return true;
      }
      // If a non-docked slide-over sidebar covers the session header, mark blocked.
      var sidebarEl = findSidebarContainer(config);
      if (sidebarEl && headerEl) {
        var sr = sidebarEl.getBoundingClientRect();
        var hr = headerEl.getBoundingClientRect();
        if (sr.width > 100 && sr.right > hr.left + 20 && sr.left < hr.right - 20) {
          return true;
        }
      }
      return false;
    }

    function emitLayout(headerEl, config) {
      if (!headerEl || config.enabled !== '1') {
        if (lastLayoutSig !== 'none') {
          lastLayoutSig = 'none';
          postEvent({ action: 'layout', left: 0, top: 0, width: 0, height: 0, overlayBlocked: false });
        }
        return;
      }
      var r = headerEl.getBoundingClientRect();
      var left = Math.max(0, Math.round(r.left));
      var top = Math.max(0, Math.round(r.bottom));
      var width = Math.max(0, Math.round(r.width));
      var height = Math.max(0, Math.round(window.innerHeight - top));
      var overlayBlocked = detectOverlayBlocked(headerEl, config);
      var sig = left + ',' + top + ',' + width + ',' + height + ',' + (overlayBlocked ? '1' : '0');
      if (sig === lastLayoutSig) return;
      lastLayoutSig = sig;
      postEvent({
        action: 'layout',
        left: left,
        top: top,
        width: width,
        height: height,
        overlayBlocked: overlayBlocked
      });
    }

    function observeHeader(headerEl) {
      if (observedHeaderEl === headerEl) return;
      if (resizeObserver) {
        resizeObserver.disconnect();
      }
      observedHeaderEl = headerEl;
      if (headerEl && typeof ResizeObserver !== 'undefined') {
        resizeObserver = new ResizeObserver(scheduleSync);
        resizeObserver.observe(headerEl);
        resizeObserver.observe(document.body);
      }
    }

    function cleanupInjected() {
      restoreDimmedHostRows(document);
      var hidden = document.querySelectorAll('[data-orca-vnc-hidden="1"]');
      for (var h = 0; h < hidden.length; h++) {
        hidden[h].style.visibility = '';
        hidden[h].removeAttribute('data-orca-vnc-hidden');
      }
      var nodes = document.querySelectorAll('[data-orca-vnc-compat]');
      for (var i = 0; i < nodes.length; i++) {
        if (nodes[i].parentNode) nodes[i].parentNode.removeChild(nodes[i]);
      }
    }

    function sync() {
      rafId = 0;
      if (!activeConfig || activeConfig.enabled !== '1' || !document.body || syncing) return;
      syncing = true;
      try {
        syncNewTabSheet(activeConfig);
        var tabsBtn = findTabCountButton(activeConfig);
        var headerEl = findSessionHeaderContainer(tabsBtn);
        observeHeader(headerEl);
        updateTabCountBadge(tabsBtn, activeConfig.vncOpen === '1', activeConfig);
        bindMoreButton(headerEl, activeConfig);
        syncHeaderTitleOverlay(headerEl, activeConfig);
        syncSidebar(activeConfig);
        emitLayout(headerEl, activeConfig);
      } finally {
        syncing = false;
      }
    }

    function scheduleSync() {
      if (!activeConfig || activeConfig.enabled !== '1' || rafId || syncing) return;
      rafId = requestAnimationFrame(sync);
    }

    function ensureObserver() {
      if (observer || !document.body) return;
      observer = new MutationObserver(scheduleSync);
      observer.observe(document.body, {
        childList: true,
        subtree: true,
        characterData: true,
        attributes: true,
        attributeFilter: ['style', 'aria-label', 'aria-hidden', 'aria-modal', 'aria-selected']
      });
      window.addEventListener('resize', scheduleSync);
      window.addEventListener('transitionend', scheduleSync, true);
    }

    function configure(config) {
      activeConfig = config && typeof config === 'object' ? config : null;
      if (!activeConfig || activeConfig.enabled !== '1') {
        if (observer) {
          observer.disconnect();
          observer = null;
        }
        if (resizeObserver) {
          resizeObserver.disconnect();
          resizeObserver = null;
          observedHeaderEl = null;
        }
        if (rafId) {
          cancelAnimationFrame(rafId);
          rafId = 0;
        }
        if (layoutTimer) {
          clearInterval(layoutTimer);
          layoutTimer = 0;
        }
        cleanupInjected();
        if (lastLayoutSig !== 'none') {
          lastLayoutSig = 'none';
          postEvent({ action: 'layout', left: 0, top: 0, width: 0, height: 0, overlayBlocked: false });
        }
        return;
      }
      if (!layoutTimer) {
        // Catch animated sidebar slides whose final frame does not mutate DOM attributes.
        layoutTimer = setInterval(scheduleSync, 250);
      }
      if (document.body) {
        ensureObserver();
        sync();
      } else {
        document.addEventListener('DOMContentLoaded', function () {
          if (activeConfig && activeConfig.enabled === '1') {
            ensureObserver();
            sync();
          }
        }, { once: true });
      }
    }

    Object.defineProperty(globalThis, '__orcaVncCompat', {
      value: {
        configure: configure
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
    "if (globalThis.__orcaVncCompat) { globalThis.__orcaVncCompat.configure(cfg); }"
  }
}
