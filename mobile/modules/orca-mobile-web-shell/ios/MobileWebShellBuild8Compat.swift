import Foundation
import WebKit

/// Unified Build 8 iPad compatibility bridge for stock desktop Orca web bundles (`1.4.330`):
/// - P0-1: Clicking a Bot main row opens Home Chat (while expanded child rows stay untouched)
/// - P0-2: Wide-screen hides "Other workspaces" at the bottom of the right tab drawer (restores on narrow / collapsed sidebar)
/// - P0-3: Unsaved draft close error polish & suppressed generic toast on user cancel
/// - P0-4: Replaces bottom-left search bar with live Token / Quota remaining bar
/// - P0-5: Always-visible session context token usage + one-tap /compact button
/// - P0-6: Hardware keyboard shortcuts (Esc, Cmd+B / Cmd+\, Cmd+L, Cmd+Shift+[/], Cmd+Option+Up/Down)
enum MobileWebShellBuild8Compat {
  static let handlerName = "orcaBuild8Compat"

  static let installerScript = #"""
  (function(){
    if (globalThis.__orcaBuild8Compat) return;

    var activeConfig = null;
    var observer = null;
    var rafId = 0;
    var syncing = false;
    var composingActive = false;
    var lastShortcutKey = '';
    var lastShortcutAt = 0;
    var SHORTCUT_DEDUP_MS = 140;

    var DEFAULT_OTHER_WORKSPACES_LABELS = [
      'Other workspaces',
      '其他工作区',
      '其他工作區',
      'Andere Arbeitsbereiche',
      'Outros espaços de trabalho',
      'Autres espaces de travail',
      'Otros espacios de trabajo',
      '他のワークスペース',
      '다른 작업 공간',
      'Другие рабочие области',
      'Diğer çalışma alanları'
    ];

    var DEFAULT_SEARCH_PLACEHOLDERS = [
      'Search',
      'Search workspaces',
      '搜索',
      '搜索工作区',
      '搜尋',
      '搜尋工作區',
      'Suchen',
      'Rechercher',
      'Buscar',
      '検索',
      '검색',
      'Поиск',
      'Ara'
    ];

    var DEFAULT_SHOW_SIDEBAR_LABELS = [
      'Show sidebar',
      '显示侧边栏',
      '顯示側邊欄',
      'Seitenleiste einblenden',
      'Afficher la barre latérale',
      'Mostrar barra lateral',
      'サイドバーを表示',
      '사이드바 표시'
    ];

    var DEFAULT_HIDE_SIDEBAR_LABELS = [
      'Hide sidebar',
      'Collapse sidebar',
      '隐藏侧边栏',
      '折叠侧边栏',
      '隱藏側邊欄',
      '摺疊側邊欄',
      'Seitenleiste ausblenden',
      'Masquer la barre latérale',
      'Ocultar barra lateral',
      'サイドバーを隠す',
      '사이드바 숨기기'
    ];

    var DEFAULT_DISMISS_LABELS = [
      'Dismiss drawer',
      '关闭抽屉',
      '關閉抽屜面板',
      'Close',
      '关闭',
      '關閉',
      'Cancel',
      '取消',
      'Fermer le panneau',
      'Bereich schließen'
    ];

    var DEFAULT_GENERIC_CLOSE_FAIL_TEXTS = [
      "Couldn't close the tab. Try again.",
      '无法关闭标签页。请重试',
      '無法關閉分頁。請再試一次。'
    ];

    function postEvent(payload) {
      try {
        if (window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.orcaBuild8Compat) {
          window.webkit.messageHandlers.orcaBuild8Compat.postMessage(payload);
        }
      } catch (_) {}
    }

    function norm(text) {
      return typeof text === 'string' ? text.replace(/\s+/g, ' ').trim() : '';
    }

    function parseJsonSafe(raw, fallback) {
      if (typeof raw !== 'string' || !raw) return fallback;
      try {
        return JSON.parse(raw);
      } catch (_) {
        return fallback;
      }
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

    function matchesList(value, extra, defaults) {
      var v = norm(value);
      if (!v) return false;
      if (extra && v === norm(extra)) return true;
      for (var i = 0; i < defaults.length; i++) {
        if (v === defaults[i]) return true;
      }
      return false;
    }

    function isDarkTheme() {
      if (activeConfig && activeConfig.colorScheme) {
        return activeConfig.colorScheme === 'dark';
      }
      try {
        return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
      } catch (_) {
        return true;
      }
    }

    function isInsideModalOrSheet(el) {
      if (!el || !el.closest) return false;
      return Boolean(el.closest('[role="dialog"], [aria-modal="true"]'));
    }

    function isLeftSidebarVisible() {
      var width = window.innerWidth || (document.documentElement ? document.documentElement.clientWidth : 0);
      if (width < 700) return false;
      var buttons = document.querySelectorAll('[role="button"], button');
      for (var i = 0; i < buttons.length; i++) {
        var btn = buttons[i];
        if (!isVisibleElement(btn)) continue;
        var label = norm(btn.getAttribute('aria-label') || btn.textContent);
        if (matchesList(label, activeConfig && activeConfig.showSidebarLabel, DEFAULT_SHOW_SIDEBAR_LABELS)) {
          // If the "Show sidebar" button is visible, the left sidebar is currently collapsed.
          return false;
        }
      }
      return true;
    }

    // -------------------------------------------------------------------------
    // P0-1: Track Bot Main Row clicks vs Expanded Child Chat Row clicks
    // -------------------------------------------------------------------------
    function handleCaptureClick(ev) {
      if (!activeConfig || activeConfig.enabled !== '1') return;
      var target = ev && ev.target;
      if (!target || target.nodeType !== 1) return;
      var rect = target.getBoundingClientRect ? target.getBoundingClientRect() : null;
      // Only consider clicks inside the left sidebar area (or full-width list on narrow view).
      var width = window.innerWidth || 1024;
      if (width >= 700 && rect && rect.left > Math.min(460, width * 0.48)) {
        return;
      }
      var row = target.closest ? target.closest('[role="button"], button, a') : null;
      if (!row || isInsideModalOrSheet(row)) return;
      if (row.getAttribute('data-orca-compat-quota') === '1' || row.closest('#orca-compat-quota-bar')) return;
      var label = norm(row.getAttribute('aria-label') || row.textContent);
      if (!label) return;

      // Expanded child chat rows under a bot are indented further right (left >= 28px relative to sidebar)
      // or explicitly sit inside a nested chat list. Distinguish main rows vs child rows.
      var rowRect = row.getBoundingClientRect ? row.getBoundingClientRect() : null;
      var isIndentedChild = Boolean(rowRect && rowRect.left >= 34 && rowRect.height <= 42);
      // Skip explicit expand/collapse chevron toggles or group folders.
      if (row.getAttribute('aria-expanded') !== null) return;
      var botHomeMap = parseJsonSafe(activeConfig.botHomeChatsJson, null);
      if (!botHomeMap || Object.keys(botHomeMap).length === 0) return;

      postEvent({
        action: 'sidebarRowClick',
        kind: isIndentedChild ? 'child' : 'main',
        label: label.slice(0, 120),
        timestamp: Date.now()
      });
    }

    document.addEventListener('click', handleCaptureClick, true);

    // -------------------------------------------------------------------------
    // P0-2: Wide-screen hide "Other workspaces" in right tab drawer
    // -------------------------------------------------------------------------
    function syncOtherWorkspacesVisibility() {
      var shouldHide = Boolean(
        activeConfig &&
        activeConfig.enabled === '1' &&
        (window.innerWidth || 0) >= 700 &&
        isLeftSidebarVisible()
      );

      if (!shouldHide) {
        var previouslyHidden = document.querySelectorAll('[data-orca-compat-hidden-other-workspaces="1"]');
        for (var i = 0; i < previouslyHidden.length; i++) {
          previouslyHidden[i].style.display = '';
          previouslyHidden[i].removeAttribute('data-orca-compat-hidden-other-workspaces');
        }
        return;
      }

      var primaryLabel = activeConfig && activeConfig.otherWorkspacesLabel ? activeConfig.otherWorkspacesLabel : '';
      var candidates = document.querySelectorAll('div, span, p, h1, h2, h3, h4, section');
      for (var j = 0; j < candidates.length; j++) {
        var el = candidates[j];
        if (!el || el.children.length > 2) continue;
        var text = norm(el.textContent);
        if (!matchesList(text, primaryLabel, DEFAULT_OTHER_WORKSPACES_LABELS)) continue;
        // Walk up to the heading container whose parent holds the sibling workspace rows.
        var headingNode = el;
        while (
          headingNode.parentElement &&
          headingNode.parentElement.children.length <= 1 &&
          headingNode.parentElement !== document.body
        ) {
          headingNode = headingNode.parentElement;
        }
        var parent = headingNode.parentElement;
        if (!parent || parent === document.body) continue;
        // Hide the heading and all following siblings in the same section container.
        var sibling = headingNode;
        while (sibling) {
          if (sibling.nodeType === 1 && sibling.getAttribute('data-orca-compat-hidden-other-workspaces') !== '1') {
            sibling.setAttribute('data-orca-compat-hidden-other-workspaces', '1');
            sibling.style.display = 'none';
          }
          sibling = sibling.nextElementSibling;
        }
      }
    }

    // -------------------------------------------------------------------------
    // P0-3: Suppress misleading generic close-failed toast when user cancels unsaved draft alert
    // -------------------------------------------------------------------------
    function syncCloseToastSuppression() {
      var until = activeConfig && activeConfig.suppressCloseToastUntil ? Number(activeConfig.suppressCloseToastUntil) : 0;
      if (!until || Date.now() > until) return;
      var nodes = document.querySelectorAll('[role="alert"], [role="status"], div, span');
      for (var i = 0; i < nodes.length; i++) {
        var n = nodes[i];
        if (!n || n.children.length > 1) continue;
        var txt = norm(n.textContent);
        if (matchesList(txt, '', DEFAULT_GENERIC_CLOSE_FAIL_TEXTS)) {
          var toastBox = n.closest('[role="alert"], [role="status"]') || n.parentElement || n;
          if (toastBox && toastBox !== document.body) {
            toastBox.style.display = 'none';
          }
        }
      }
    }

    // -------------------------------------------------------------------------
    // P0-4: Hide bottom-left search bar & render compact Token / Quota remaining
    // -------------------------------------------------------------------------
    function findSidebarSearchInput() {
      var inputs = document.querySelectorAll('input[type="text"], input[type="search"], input:not([type]), textarea');
      var width = window.innerWidth || 1024;
      var extraSearch = activeConfig && activeConfig.searchPlaceholder ? activeConfig.searchPlaceholder : '';
      for (var i = 0; i < inputs.length; i++) {
        var input = inputs[i];
        if (!input || isInsideModalOrSheet(input)) continue;
        if (input.getAttribute('data-native-chat-prompt-editor') === 'true') continue;
        if (input.closest && input.closest('[data-testid="native-chat-composer"]')) continue;
        var placeholder = norm(input.getAttribute('placeholder') || input.getAttribute('aria-label'));
        if (!matchesList(placeholder, extraSearch, DEFAULT_SEARCH_PLACEHOLDERS)) continue;
        var wrapper = input.parentElement;
        // Walk up to the pill wrapper inside the bottom bar row (flex sibling of Filter/+ buttons).
        var pill = wrapper;
        for (var depth = 0; depth < 4 && pill && pill.parentElement; depth++) {
          var parent = pill.parentElement;
          if (parent.children.length >= 2) {
            var pr = parent.getBoundingClientRect ? parent.getBoundingClientRect() : null;
            if (pr && pr.height > 0 && pr.height <= 96) {
              // Ensure it sits in the bottom half of the viewport and in the left sidebar on wide screens.
              var vh = window.innerHeight || 768;
              if (pr.top >= vh * 0.55 && (width < 700 || pr.left < Math.min(480, width * 0.5))) {
                return { input: input, pill: pill, row: parent };
              }
            }
          }
          pill = parent;
        }
      }
      return null;
    }

    function toneColor(percent, dark) {
      if (percent <= 10) return dark ? '#ff6961' : '#d70015';
      if (percent <= 25) return dark ? '#ffb340' : '#b25000';
      return dark ? '#30d158' : '#248a3d';
    }

    function renderQuotaBarContent(bar, summary) {
      var dark = isDarkTheme();
      bar.style.background = dark ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.045)';
      bar.style.border = dark ? '1px solid rgba(255,255,255,0.10)' : '1px solid rgba(0,0,0,0.09)';
      bar.style.color = dark ? '#e5e5ea' : '#1c1c1e';

      var providers = (summary && Array.isArray(summary.providers)) ? summary.providers : [];
      var signature = JSON.stringify(providers) + '|' + (dark ? 'd' : 'l') + '|' + (activeConfig && activeConfig.quotaEmptyLabel || '');
      if (bar.getAttribute('data-quota-sig') === signature) {
        return;
      }
      bar.setAttribute('data-quota-sig', signature);
      bar.textContent = '';

      if (providers.length === 0) {
        var emptySpan = document.createElement('span');
        emptySpan.style.fontSize = '12px';
        emptySpan.style.fontWeight = '500';
        emptySpan.style.opacity = '0.68';
        emptySpan.style.whiteSpace = 'nowrap';
        emptySpan.textContent =
          (activeConfig && activeConfig.quotaTitleLabel ? activeConfig.quotaTitleLabel : '配额余量') +
          ' · ' +
          (activeConfig && activeConfig.quotaEmptyLabel ? activeConfig.quotaEmptyLabel : '暂无配额数据');
        bar.appendChild(emptySpan);
        return;
      }

      for (var i = 0; i < providers.length; i++) {
        var p = providers[i];
        var chip = document.createElement('div');
        chip.setAttribute('data-orca-quota-provider', String(p.id || ''));
        chip.style.display = 'inline-flex';
        chip.style.alignItems = 'center';
        chip.style.gap = '4px';
        chip.style.padding = '2px 7px';
        chip.style.borderRadius = '999px';
        chip.style.background = dark ? 'rgba(0,0,0,0.28)' : 'rgba(255,255,255,0.85)';
        chip.style.flexShrink = '0';

        var name = document.createElement('span');
        name.style.fontSize = '11px';
        name.style.fontWeight = '600';
        name.textContent = String(p.shortName || p.id || '');
        chip.appendChild(name);

        var wins = Array.isArray(p.windows) ? p.windows : [];
        for (var j = 0; j < wins.length; j++) {
          var w = wins[j];
          var pct = typeof w.remainingPercent === 'number' ? w.remainingPercent : 0;
          var color = toneColor(pct, dark);

          var dot = document.createElement('span');
          dot.style.width = '5px';
          dot.style.height = '5px';
          dot.style.borderRadius = '50%';
          dot.style.background = color;
          dot.style.display = 'inline-block';
          chip.appendChild(dot);

          var metric = document.createElement('span');
          metric.style.fontSize = '11px';
          metric.style.fontVariantNumeric = 'tabular-nums';
          metric.style.whiteSpace = 'nowrap';
          var labelSpan = document.createElement('span');
          labelSpan.style.opacity = '0.7';
          labelSpan.textContent = String(w.label || '') + ' ';
          var pctSpan = document.createElement('span');
          pctSpan.style.color = color;
          pctSpan.style.fontWeight = '700';
          pctSpan.textContent = pct + '%';
          metric.appendChild(labelSpan);
          metric.appendChild(pctSpan);
          if (w.resetLabel) {
            var resetSpan = document.createElement('span');
            resetSpan.style.opacity = '0.58';
            resetSpan.style.fontSize = '10px';
            resetSpan.textContent = ' ' + String(w.resetLabel);
            metric.appendChild(resetSpan);
          }
          chip.appendChild(metric);
        }
        bar.appendChild(chip);
      }
    }

    function syncSidebarQuotaBar() {
      if (!activeConfig || activeConfig.enabled !== '1') return;
      var summary = parseJsonSafe(activeConfig.quotaJson, { providers: [] });
      var existingBar = document.getElementById('orca-compat-quota-bar');
      var hiddenPill = document.querySelector('[data-orca-compat-hidden-search="1"]');
      if (existingBar && existingBar.isConnected && hiddenPill && hiddenPill.isConnected) {
        renderQuotaBarContent(existingBar, summary);
        return;
      }

      var found = findSidebarSearchInput();
      if (!found) return;
      found.pill.setAttribute('data-orca-compat-hidden-search', '1');
      found.pill.style.display = 'none';

      var bar = existingBar || document.createElement('button');
      bar.id = 'orca-compat-quota-bar';
      bar.type = 'button';
      bar.setAttribute('data-orca-compat-quota', '1');
      bar.setAttribute('aria-label', (activeConfig && activeConfig.quotaRefreshLabel) || 'Refresh quota');
      bar.style.flex = '1 1 auto';
      bar.style.minWidth = '0';
      bar.style.height = '40px';
      bar.style.borderRadius = '999px';
      bar.style.padding = '0 8px';
      bar.style.display = 'flex';
      bar.style.alignItems = 'center';
      bar.style.gap = '6px';
      bar.style.overflowX = 'auto';
      bar.style.overflowY = 'hidden';
      bar.style.webkitOverflowScrolling = 'touch';
      bar.style.scrollbarWidth = 'none';
      bar.style.cursor = 'pointer';
      bar.style.outline = 'none';
      bar.style.boxSizing = 'border-box';
      if (!bar.__orcaBound) {
        bar.__orcaBound = true;
        bar.addEventListener('click', function (ev) {
          ev.preventDefault();
          ev.stopPropagation();
          postEvent({ action: 'refreshQuota' });
        });
      }
      renderQuotaBarContent(bar, summary);
      found.pill.parentElement.insertBefore(bar, found.pill.nextSibling);
    }

    // -------------------------------------------------------------------------
    // P0-5: Always-visible Session Context Usage + One-Tap /compact Button
    // -------------------------------------------------------------------------
    function formatTokensShort(n) {
      if (typeof n !== 'number' || !isFinite(n) || n < 0) return '';
      if (n >= 1000000) {
        var m = n / 1000000;
        return (m >= 10 || Math.abs(m - Math.round(m)) < 0.05 ? Math.round(m) : m.toFixed(1)) + 'M';
      }
      if (n >= 1000) {
        var k = n / 1000;
        return (k >= 100 || Math.abs(k - Math.round(k)) < 0.05 ? Math.round(k) : k.toFixed(1)) + 'k';
      }
      return String(Math.round(n));
    }

    function readDomFallbackContextPercent() {
      var btns = document.querySelectorAll('[role="button"], button');
      for (var i = 0; i < btns.length; i++) {
        var label = norm(btns[i].getAttribute('aria-label'));
        if (!label) continue;
        if (/^(Context|上下文|Kontext|Contexte|Contexto|コンテキスト|컨텍스트|Контекст)/i.test(label)) {
          var m = label.match(/(\d+(?:\.\d+)?)\s*%/);
          if (m) return Number(m[1]);
        }
      }
      return null;
    }

    function makeRingSvg(filled, tint) {
      var ns = 'http://www.w3.org/2000/svg';
      var r = 6;
      var c = 2 * Math.PI * r;
      var offset = c * (1 - Math.max(0, Math.min(100, filled)) / 100);
      var svg = document.createElementNS(ns, 'svg');
      svg.setAttribute('width', '14');
      svg.setAttribute('height', '14');
      svg.setAttribute('viewBox', '0 0 16 16');
      svg.style.transform = 'rotate(-90deg)';
      svg.style.flexShrink = '0';
      var bg = document.createElementNS(ns, 'circle');
      bg.setAttribute('cx', '8');
      bg.setAttribute('cy', '8');
      bg.setAttribute('r', String(r));
      bg.setAttribute('fill', 'none');
      bg.setAttribute('stroke', tint);
      bg.setAttribute('stroke-width', '2');
      bg.setAttribute('opacity', '0.25');
      var fg = document.createElementNS(ns, 'circle');
      fg.setAttribute('cx', '8');
      fg.setAttribute('cy', '8');
      fg.setAttribute('r', String(r));
      fg.setAttribute('fill', 'none');
      fg.setAttribute('stroke', tint);
      fg.setAttribute('stroke-width', '2');
      fg.setAttribute('stroke-linecap', 'round');
      fg.setAttribute('stroke-dasharray', String(c));
      fg.setAttribute('stroke-dashoffset', String(offset));
      svg.appendChild(bg);
      svg.appendChild(fg);
      return svg;
    }

    function syncContextUsageBar() {
      var existing = document.getElementById('orca-compat-context-bar');
      var composer = document.querySelector('[data-testid="native-chat-composer"]');
      if (!activeConfig || activeConfig.enabled !== '1' || !composer || !isVisibleElement(composer)) {
        if (existing && existing.parentElement) {
          existing.parentElement.removeChild(existing);
        }
        return;
      }

      var ctx = parseJsonSafe(activeConfig.contextJson, null);
      var pct = ctx && typeof ctx.percentage === 'number' ? ctx.percentage : readDomFallbackContextPercent();
      var canCompact = Boolean(ctx && ctx.canCompact === true) || (pct !== null && (!ctx || ctx.canCompact !== false));
      if ((pct === null || pct === undefined) && !canCompact) {
        if (existing && existing.parentElement) {
          existing.parentElement.removeChild(existing);
        }
        return;
      }

      // Hide stock near-limit line when our unified bar is shown so we never render duplicate bars.
      var stockLine = composer.querySelector('[data-testid="native-chat-context-usage"]');
      if (stockLine && stockLine !== existing) {
        stockLine.style.display = 'none';
      }

      var dark = isDarkTheme();
      var hasPct = typeof pct === 'number' && !isNaN(pct);
      var filled = hasPct ? Math.max(0, Math.min(100, pct)) : 0;
      var tint = !hasPct ? (dark ? '#aeaeb2' : '#636366')
        : filled >= 90 ? (dark ? '#ff6961' : '#d70015')
        : filled >= 80 ? (dark ? '#ffb340' : '#b25000')
        : (dark ? '#aeaeb2' : '#636366');

      var usedTokens = ctx && typeof ctx.usedTokens === 'number' ? ctx.usedTokens : null;
      var windowTokens = ctx && typeof ctx.windowTokens === 'number' ? ctx.windowTokens : null;
      var readout = (usedTokens !== null && windowTokens !== null && hasPct)
        ? (formatTokensShort(usedTokens) + ' / ' + formatTokensShort(windowTokens) + ' · ' + Math.round(filled) + '%')
        : hasPct
          ? ((activeConfig.contextTitleLabel || '上下文') + ' ' + Math.round(filled) + '%')
          : (activeConfig.contextTitleLabel || '上下文');

      var compacting = Boolean(ctx && ctx.compacting === true);
      var sessionId = (ctx && ctx.sessionId) ? String(ctx.sessionId) : '';

      var bar = existing;
      if (!bar) {
        bar = document.createElement('div');
        bar.id = 'orca-compat-context-bar';
        bar.setAttribute('data-orca-compat-context', '1');
        bar.style.display = 'flex';
        bar.style.alignItems = 'center';
        bar.style.justifyContent = 'space-between';
        bar.style.gap = '8px';
        bar.style.padding = '3px 10px 3px 10px';
        bar.style.margin = '0 0 6px 0';
        bar.style.minHeight = '26px';
        bar.style.boxSizing = 'border-box';
      }

      var sig = readout + '|' + tint + '|' + (canCompact ? '1' : '0') + '|' + (compacting ? '1' : '0') + '|' + (dark ? 'd' : 'l') + '|' + sessionId;
      if (bar.getAttribute('data-ctx-sig') !== sig) {
        bar.setAttribute('data-ctx-sig', sig);
        bar.textContent = '';

        var left = document.createElement('div');
        left.style.display = 'flex';
        left.style.alignItems = 'center';
        left.style.gap = '6px';
        left.style.minWidth = '0';
        left.appendChild(makeRingSvg(filled, tint));

        var txt = document.createElement('span');
        txt.style.fontSize = '12px';
        txt.style.fontWeight = '500';
        txt.style.fontVariantNumeric = 'tabular-nums';
        txt.style.color = tint;
        txt.style.whiteSpace = 'nowrap';
        txt.style.overflow = 'hidden';
        txt.style.textOverflow = 'ellipsis';
        txt.textContent = readout;
        left.appendChild(txt);
        bar.appendChild(left);

        if (canCompact) {
          var btn = document.createElement('button');
          btn.type = 'button';
          btn.id = 'orca-compat-compact-btn';
          btn.disabled = compacting;
          btn.style.border = 'none';
          btn.style.borderRadius = '999px';
          btn.style.padding = '3px 9px';
          btn.style.fontSize = '12px';
          btn.style.fontWeight = '600';
          btn.style.cursor = compacting ? 'default' : 'pointer';
          btn.style.opacity = compacting ? '0.6' : '1';
          btn.style.background = dark ? 'rgba(10,132,255,0.16)' : 'rgba(0,122,255,0.12)';
          btn.style.color = dark ? '#409cff' : '#007aff';
          btn.style.whiteSpace = 'nowrap';
          btn.textContent = compacting
            ? ((activeConfig && activeConfig.compactingLabel) || '压缩中…')
            : ('/compact · ' + ((activeConfig && activeConfig.compactLabel) || '压缩'));
          btn.addEventListener('click', function (ev) {
            ev.preventDefault();
            ev.stopPropagation();
            if (compacting) return;
            postEvent({ action: 'requestCompact', sessionId: sessionId });
          });
          bar.appendChild(btn);
        }
      }

      // Insert directly above the animated composer pill so collapse height animation never clips it.
      var mountParent = composer.parentElement || composer;
      if (mountParent === composer) {
        if (bar.parentElement !== composer) {
          composer.insertBefore(bar, composer.firstChild);
        }
      } else if (bar.parentElement !== mountParent || bar.nextSibling !== composer) {
        mountParent.insertBefore(bar, composer);
      }
    }

    // -------------------------------------------------------------------------
    // P0-6: Hardware Keyboard Shortcuts (Esc, Cmd+B/\, Cmd+L, Cmd+Shift+[/], Cmd+Opt+Up/Down)
    // -------------------------------------------------------------------------
    function focusChatComposer() {
      var editor =
        document.querySelector('[data-native-chat-prompt-editor="true"]') ||
        document.querySelector('[data-testid="native-chat-composer"] textarea') ||
        document.querySelector('[data-testid="native-chat-composer"] [contenteditable="true"]');
      if (!editor) return false;
      try {
        editor.focus();
        if (typeof editor.setSelectionRange === 'function' && typeof editor.value === 'string') {
          var len = editor.value.length;
          editor.setSelectionRange(len, len);
        }
        return true;
      } catch (_) {
        return false;
      }
    }

    function dismissOpenOverlayAndRefocus() {
      var dismissBtns = document.querySelectorAll('[role="button"], button');
      var dismissed = false;
      for (var i = dismissBtns.length - 1; i >= 0; i--) {
        var btn = dismissBtns[i];
        if (!isVisibleElement(btn)) continue;
        var label = norm(btn.getAttribute('aria-label') || btn.textContent);
        if (matchesList(label, activeConfig && activeConfig.dismissDrawerLabel, DEFAULT_DISMISS_LABELS)) {
          btn.click();
          dismissed = true;
          break;
        }
      }
      if (!dismissed) {
        var dialogs = document.querySelectorAll('[role="dialog"], [aria-modal="true"]');
        for (var d = dialogs.length - 1; d >= 0; d--) {
          if (!isVisibleElement(dialogs[d])) continue;
          var closeBtn = dialogs[d].querySelector('[aria-label*="Close"], [aria-label*="关闭"], [aria-label*="Dismiss"]');
          if (closeBtn) {
            closeBtn.click();
            dismissed = true;
            break;
          }
        }
      }
      setTimeout(focusChatComposer, 60);
      return dismissed;
    }

    function clickSidebarToggleButton() {
      var buttons = document.querySelectorAll('[role="button"], button');
      for (var i = 0; i < buttons.length; i++) {
        var btn = buttons[i];
        if (!isVisibleElement(btn)) continue;
        var label = norm(btn.getAttribute('aria-label') || btn.textContent);
        if (
          matchesList(label, activeConfig && activeConfig.hideSidebarLabel, DEFAULT_HIDE_SIDEBAR_LABELS) ||
          matchesList(label, activeConfig && activeConfig.showSidebarLabel, DEFAULT_SHOW_SIDEBAR_LABELS)
        ) {
          btn.click();
          return true;
        }
      }
      return false;
    }

    function cycleLeftSidebarWorkspaces(delta) {
      var width = window.innerWidth || 1024;
      var maxLeft = width >= 700 ? Math.min(460, width * 0.48) : width;
      var rows = [];
      var buttons = document.querySelectorAll('[role="button"]');
      for (var i = 0; i < buttons.length; i++) {
        var btn = buttons[i];
        if (!isVisibleElement(btn) || isInsideModalOrSheet(btn)) continue;
        if (btn.closest('#orca-compat-quota-bar')) continue;
        var r = btn.getBoundingClientRect();
        if (r.left < maxLeft && r.width >= 140 && r.height >= 34 && r.height <= 96 && r.top >= 44 && r.bottom <= (window.innerHeight || 768) - 52) {
          rows.push(btn);
        }
      }
      if (rows.length < 2) return false;
      var activeIdx = -1;
      for (var j = 0; j < rows.length; j++) {
        if (rows[j].getAttribute('aria-current') === 'true' || rows[j].getAttribute('aria-selected') === 'true') {
          activeIdx = j;
          break;
        }
      }
      var nextIdx = activeIdx >= 0 ? (activeIdx + delta + rows.length) % rows.length : 0;
      rows[nextIdx].click();
      return true;
    }

    function handleShortcutAction(action) {
      var now = Date.now();
      if (action === lastShortcutKey && now - lastShortcutAt < SHORTCUT_DEDUP_MS) {
        return false;
      }
      lastShortcutKey = action;
      lastShortcutAt = now;

      if (action === 'escape') {
        postEvent({ action: 'shortcut', shortcut: 'escape' });
        dismissOpenOverlayAndRefocus();
        return true;
      }
      if (action === 'toggleSidebar') {
        var toggled = clickSidebarToggleButton();
        postEvent({ action: 'shortcut', shortcut: 'toggleSidebar', handledInDom: toggled });
        return toggled;
      }
      if (action === 'focusComposer') {
        var focused = focusChatComposer();
        postEvent({ action: 'shortcut', shortcut: 'focusComposer', handledInDom: focused });
        return focused;
      }
      if (action === 'prevTab' || action === 'nextTab') {
        postEvent({ action: 'shortcut', shortcut: action });
        return true;
      }
      if (action === 'prevWorkspace' || action === 'nextWorkspace') {
        var moved = cycleLeftSidebarWorkspaces(action === 'nextWorkspace' ? 1 : -1);
        postEvent({ action: 'shortcut', shortcut: action, handledInDom: moved });
        return moved;
      }
      return false;
    }

    function handleCaptureShortcutKeyDown(ev) {
      if (!activeConfig || activeConfig.enabled !== '1') return;
      if (!ev || ev.__orcaCompatSynthetic) return;
      if (ev.isComposing || ev.keyCode === 229 || composingActive) return;

      var key = ev.key || '';
      var code = ev.code || '';
      var action = null;

      if ((key === 'Escape' || ev.keyCode === 27) && !ev.metaKey && !ev.shiftKey && !ev.altKey && !ev.ctrlKey) {
        action = 'escape';
      } else if (ev.metaKey && !ev.shiftKey && !ev.altKey && !ev.ctrlKey) {
        if (key === 'b' || key === 'B' || code === 'KeyB' || key === '\\' || code === 'Backslash') {
          action = 'toggleSidebar';
        } else if (key === 'l' || key === 'L' || code === 'KeyL') {
          action = 'focusComposer';
        }
      } else if (ev.metaKey && ev.shiftKey && !ev.altKey && !ev.ctrlKey) {
        if (key === '[' || key === '{' || code === 'BracketLeft') {
          action = 'prevTab';
        } else if (key === ']' || key === '}' || code === 'BracketRight') {
          action = 'nextTab';
        }
      } else if (ev.metaKey && ev.altKey && !ev.shiftKey && !ev.ctrlKey) {
        if (key === 'ArrowUp' || code === 'ArrowUp') {
          action = 'prevWorkspace';
        } else if (key === 'ArrowDown' || code === 'ArrowDown') {
          action = 'nextWorkspace';
        }
      }

      if (!action) return;
      ev.preventDefault();
      ev.stopPropagation();
      if (typeof ev.stopImmediatePropagation === 'function') {
        ev.stopImmediatePropagation();
      }
      if (ev.repeat) return;
      handleShortcutAction(action);
    }

    window.addEventListener('compositionstart', function () { composingActive = true; }, true);
    window.addEventListener('compositionend', function () { composingActive = false; }, true);
    window.addEventListener('keydown', handleCaptureShortcutKeyDown, true);
    window.addEventListener('resize', function () { scheduleSync(); }, false);

    function syncAll() {
      if (syncing) return;
      syncing = true;
      try {
        syncOtherWorkspacesVisibility();
        syncCloseToastSuppression();
        syncSidebarQuotaBar();
        syncContextUsageBar();
      } finally {
        syncing = false;
      }
    }

    function scheduleSync() {
      if (rafId) return;
      rafId = requestAnimationFrame(function () {
        rafId = 0;
        syncAll();
      });
    }

    function ensureObserver() {
      if (observer) return;
      var root = document.body || document.documentElement;
      if (!root || typeof MutationObserver === 'undefined') return;
      observer = new MutationObserver(function () {
        scheduleSync();
      });
      observer.observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ['style', 'class', 'aria-label'] });
    }

    function configure(cfg) {
      activeConfig = cfg && typeof cfg === 'object' ? cfg : null;
      ensureObserver();
      syncAll();
    }

    globalThis.__orcaBuild8Compat = {
      configure: configure,
      dispatchShortcut: handleShortcutAction,
      focusComposer: focusChatComposer,
      syncNow: syncAll
    };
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
    "globalThis.__orcaBuild8Compat && globalThis.__orcaBuild8Compat.configure(cfg)"
  }

  static func dispatchShortcutScript() -> String {
    "globalThis.__orcaBuild8Compat && globalThis.__orcaBuild8Compat.dispatchShortcut(action)"
  }

  static func focusComposerScript() -> String {
    "globalThis.__orcaBuild8Compat && globalThis.__orcaBuild8Compat.focusComposer()"
  }
}
