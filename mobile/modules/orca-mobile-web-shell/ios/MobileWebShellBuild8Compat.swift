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
      if (
        row.getAttribute('data-orca-compat-quota') === '1' ||
        row.closest('#orca-compat-quota-bar') ||
        row.closest('#orca-compat-dashboard-btn') ||
        row.closest('#orca-compat-dashboard-modal')
      ) return;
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

    var quotaDetailOpen = false;
    var lastQuotaSummary = { providers: [] };
    var svgGradSeq = 0;

    function triggerRefreshSpin(btn) {
      if (!btn) return;
      var icon = btn.querySelector('svg') || btn;
      icon.style.transition = 'none';
      icon.style.transform = 'rotate(0deg)';
      try { void icon.offsetWidth; } catch (_) {}
      icon.style.transition = 'transform 480ms ease-out';
      icon.style.transform = 'rotate(360deg)';
    }

    function toneColor(percent, dark) {
      if (percent <= 10) return dark ? '#ff6961' : '#d70015';
      if (percent <= 20) return dark ? '#ffb340' : '#b25000';
      return dark ? '#30d158' : '#248a3d';
    }

    function headlineToneColor(percent, dark) {
      if (percent <= 10) return dark ? '#ff6961' : '#d70015';
      if (percent <= 20) return dark ? '#ffb340' : '#b25000';
      return dark ? '#f2f2f7' : '#1c1c1e';
    }

    function makeProviderSvg(providerId, size, dark) {
      var ns = 'http://www.w3.org/2000/svg';
      var id = String(providerId || '').toLowerCase();
      var svg = document.createElementNS(ns, 'svg');
      svg.setAttribute('width', String(size));
      svg.setAttribute('height', String(size));
      svg.setAttribute('viewBox', '0 0 24 24');
      svg.style.flexShrink = '0';
      svg.style.display = 'block';
      if (id === 'codex' || id === 'openai') {
        var p1 = document.createElementNS(ns, 'path');
        p1.setAttribute('fill', dark ? '#f2f2f7' : '#1c1c1e');
        p1.setAttribute('fill-rule', 'evenodd');
        p1.setAttribute('d', 'M9.205 8.658v-2.26c0-.19.072-.333.238-.428l4.543-2.616c.619-.357 1.356-.523 2.117-.523 2.854 0 4.662 2.212 4.662 4.566 0 .167 0 .357-.024.547l-4.71-2.759a.797.797 0 00-.856 0l-5.97 3.473zm10.609 8.8V12.06c0-.333-.143-.57-.429-.737l-5.97-3.473 1.95-1.118a.433.433 0 01.476 0l4.543 2.617c1.309.76 2.189 2.378 2.189 3.948 0 1.808-1.07 3.473-2.76 4.163zM7.802 12.703l-1.95-1.142c-.167-.095-.239-.238-.239-.428V5.899c0-2.545 1.95-4.472 4.591-4.472 1 0 1.927.333 2.712.928L8.23 5.067c-.285.166-.428.404-.428.737v6.898zM12 15.128l-2.795-1.57v-3.33L12 8.658l2.795 1.57v3.33L12 15.128zm1.796 7.23c-1 0-1.927-.332-2.712-.927l4.686-2.712c.285-.166.428-.404.428-.737v-6.898l1.974 1.142c.167.095.238.238.238.428v5.233c0 2.545-1.974 4.472-4.614 4.472zm-5.637-5.303l-4.544-2.617c-1.308-.761-2.188-2.378-2.188-3.948A4.482 4.482 0 014.21 6.327v5.423c0 .333.143.571.428.738l5.947 3.449-1.95 1.118a.432.432 0 01-.476 0zm-.262 3.9c-2.688 0-4.662-2.021-4.662-4.519 0-.19.024-.38.047-.57l4.686 2.71c.286.167.571.167.856 0l5.97-3.448v2.26c0 .19-.07.333-.237.428l-4.543 2.616c-.619.357-1.356.523-2.117.523zm5.899 2.83a5.947 5.947 0 005.827-4.756C22.287 18.339 24 15.84 24 13.296c0-1.665-.713-3.282-1.998-4.448.119-.5.19-.999.19-1.498 0-3.401-2.759-5.947-5.946-5.947-.642 0-1.26.095-1.88.31A5.962 5.962 0 0010.205 0a5.947 5.947 0 00-5.827 4.757C1.713 5.447 0 7.945 0 10.49c0 1.666.713 3.283 1.998 4.448-.119.5-.19 1-.19 1.499 0 3.401 2.759 5.946 5.946 5.946.642 0 1.26-.095 1.88-.309a5.96 5.96 0 004.162 1.713z');
        svg.appendChild(p1);
        return svg;
      }
      if (id === 'claude') {
        var p2 = document.createElementNS(ns, 'path');
        p2.setAttribute('fill', '#D97757');
        p2.setAttribute('d', 'M4.709 15.955l4.72-2.647.08-.23-.08-.128H9.2l-.79-.048-2.698-.073-2.339-.097-2.266-.122-.571-.121L0 11.784l.055-.352.48-.321.686.06 1.52.103 2.278.158 1.652.097 2.449.255h.389l.055-.157-.134-.098-.103-.097-2.358-1.596-2.552-1.688-1.336-.972-.724-.491-.364-.462-.158-1.008.656-.722.881.06.225.061.893.686 1.908 1.476 2.491 1.833.365.304.145-.103.019-.073-.164-.274-1.355-2.446-1.446-2.49-.644-1.032-.17-.619a2.97 2.97 0 01-.104-.729L6.283.134 6.696 0l.996.134.42.364.62 1.414 1.002 2.229 1.555 3.03.456.898.243.832.091.255h.158V9.01l.128-1.706.237-2.095.23-2.695.08-.76.376-.91.747-.492.584.28.48.685-.067.444-.286 1.851-.559 2.903-.364 1.942h.212l.243-.242.985-1.306 1.652-2.064.73-.82.85-.904.547-.431h1.033l.76 1.129-.34 1.166-1.064 1.347-.881 1.142-1.264 1.7-.79 1.36.073.11.188-.02 2.856-.606 1.543-.28 1.841-.315.833.388.091.395-.328.807-1.969.486-2.309.462-3.439.813-.042.03.049.061 1.549.146.662.036h1.622l3.02.225.79.522.474.638-.079.485-1.215.62-1.64-.389-3.829-.91-1.312-.329h-.182v.11l1.093 1.068 2.006 1.81 2.509 2.33.127.578-.322.455-.34-.049-2.205-1.657-.851-.747-1.926-1.62h-.128v.17l.444.649 2.345 3.521.122 1.08-.17.353-.608.213-.668-.122-1.374-1.925-1.415-2.167-1.143-1.943-.14.08-.674 7.254-.316.37-.729.28-.607-.461-.322-.747.322-1.476.389-1.924.315-1.53.286-1.9.17-.632-.012-.042-.14.018-1.434 1.967-2.18 2.945-1.726 1.845-.414.164-.717-.37.067-.662.401-.589 2.388-3.036 1.44-1.882.93-1.086-.006-.158h-.055L4.132 18.56l-1.13.146-.487-.456.061-.746.231-.243 1.908-1.312-.006.006z');
        svg.appendChild(p2);
        return svg;
      }
      if (id === 'antigravity') {
        var defs = document.createElementNS(ns, 'defs');
        var grad = document.createElementNS(ns, 'linearGradient');
        var gid = 'orcaAgyGrad' + (++svgGradSeq);
        grad.setAttribute('id', gid);
        grad.setAttribute('x1', '0%');
        grad.setAttribute('y1', '0%');
        grad.setAttribute('x2', '100%');
        grad.setAttribute('y2', '100%');
        var stops = [
          ['0%', '#FF6B6B'],
          ['40%', '#F59E0B'],
          ['75%', '#38BDF8'],
          ['100%', '#4F6BFF']
        ];
        for (var s = 0; s < stops.length; s++) {
          var st = document.createElementNS(ns, 'stop');
          st.setAttribute('offset', stops[s][0]);
          st.setAttribute('stop-color', stops[s][1]);
          grad.appendChild(st);
        }
        defs.appendChild(grad);
        svg.appendChild(defs);
        var p3 = document.createElementNS(ns, 'path');
        p3.setAttribute('fill', 'url(#' + gid + ')');
        p3.setAttribute('d', 'M12 2.5C9.4 2.5 7.4 8.2 4.2 19.2c-.3 1.1.7 2.1 1.7 1.6 2.8-1.5 4.4-4.2 6.1-4.2s3.3 2.7 6.1 4.2c1 .5 2-.5 1.7-1.6C16.6 8.2 14.6 2.5 12 2.5z');
        svg.appendChild(p3);
        return svg;
      }
      var circle = document.createElementNS(ns, 'circle');
      circle.setAttribute('cx', '12');
      circle.setAttribute('cy', '12');
      circle.setAttribute('r', '7');
      circle.setAttribute('fill', dark ? '#aeaeb2' : '#636366');
      svg.appendChild(circle);
      return svg;
    }

    function makeRefreshSvg(size, color) {
      var ns = 'http://www.w3.org/2000/svg';
      var svg = document.createElementNS(ns, 'svg');
      svg.setAttribute('width', String(size));
      svg.setAttribute('height', String(size));
      svg.setAttribute('viewBox', '0 0 24 24');
      svg.setAttribute('fill', 'none');
      svg.setAttribute('stroke', color);
      svg.setAttribute('stroke-width', '2.1');
      svg.setAttribute('stroke-linecap', 'round');
      svg.setAttribute('stroke-linejoin', 'round');
      var paths = [
        'M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8',
        'M21 3v5h-5',
        'M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16',
        'M8 16H3v5'
      ];
      for (var i = 0; i < paths.length; i++) {
        var p = document.createElementNS(ns, 'path');
        p.setAttribute('d', paths[i]);
        svg.appendChild(p);
      }
      return svg;
    }

    function closeQuotaPopover() {
      if (!quotaDetailOpen) return false;
      quotaDetailOpen = false;
      var bd = document.getElementById('orca-compat-quota-backdrop');
      if (bd && bd.parentElement) bd.parentElement.removeChild(bd);
      var pop = document.getElementById('orca-compat-quota-popover');
      if (pop && pop.parentElement) pop.parentElement.removeChild(pop);
      return true;
    }

    function renderQuotaPopover(summary) {
      if (!quotaDetailOpen) {
        var oldBd = document.getElementById('orca-compat-quota-backdrop');
        if (oldBd && oldBd.parentElement) oldBd.parentElement.removeChild(oldBd);
        var oldPop = document.getElementById('orca-compat-quota-popover');
        if (oldPop && oldPop.parentElement) oldPop.parentElement.removeChild(oldPop);
        return;
      }
      var dark = isDarkTheme();
      var bd = document.getElementById('orca-compat-quota-backdrop');
      if (!bd) {
        bd = document.createElement('div');
        bd.id = 'orca-compat-quota-backdrop';
        bd.style.position = 'fixed';
        bd.style.inset = '0';
        bd.style.zIndex = '2147483000';
        bd.style.background = 'rgba(0,0,0,0.28)';
        bd.addEventListener('click', function (ev) {
          ev.preventDefault();
          ev.stopPropagation();
          closeQuotaPopover();
        });
        document.body.appendChild(bd);
      }

      var pop = document.getElementById('orca-compat-quota-popover');
      if (!pop) {
        pop = document.createElement('div');
        pop.id = 'orca-compat-quota-popover';
        pop.setAttribute('role', 'dialog');
        pop.setAttribute('aria-modal', 'true');
        pop.style.position = 'fixed';
        pop.style.left = '14px';
        pop.style.bottom = '62px';
        pop.style.width = 'min(340px, calc(100vw - 28px))';
        pop.style.maxHeight = 'min(70vh, 460px)';
        pop.style.overflowY = 'auto';
        pop.style.zIndex = '2147483001';
        pop.style.borderRadius = '16px';
        pop.style.boxShadow = '0 10px 30px rgba(0,0,0,0.24)';
        pop.style.boxSizing = 'border-box';
        document.body.appendChild(pop);
      }
      pop.style.background = dark ? '#1c1c1e' : '#ffffff';
      pop.style.border = dark ? '1px solid rgba(255,255,255,0.12)' : '1px solid rgba(0,0,0,0.10)';
      pop.style.color = dark ? '#f2f2f7' : '#1c1c1e';

      var providers = (summary && Array.isArray(summary.providers)) ? summary.providers : [];
      var popSig = JSON.stringify(providers) + '|' + (dark ? 'd' : 'l');
      if (pop.getAttribute('data-pop-sig') === popSig) return;
      pop.setAttribute('data-pop-sig', popSig);
      pop.textContent = '';

      var header = document.createElement('div');
      header.style.display = 'flex';
      header.style.alignItems = 'center';
      header.style.justifyContent = 'space-between';
      header.style.padding = '10px 14px';
      header.style.borderBottom = dark ? '1px solid rgba(255,255,255,0.08)' : '1px solid rgba(0,0,0,0.08)';

      var title = document.createElement('span');
      title.style.fontSize = '13.5px';
      title.style.fontWeight = '600';
      title.textContent = (activeConfig && activeConfig.quotaDetailTitleLabel) || '配额余量详情';
      header.appendChild(title);

      var actions = document.createElement('div');
      actions.style.display = 'flex';
      actions.style.alignItems = 'center';
      actions.style.gap = '6px';

      var refBtn = document.createElement('button');
      refBtn.type = 'button';
      refBtn.id = 'orca-compat-quota-popover-refresh';
      refBtn.setAttribute('aria-label', (activeConfig && activeConfig.quotaRefreshLabel) || '刷新配额');
      refBtn.style.border = 'none';
      refBtn.style.background = 'transparent';
      refBtn.style.cursor = 'pointer';
      refBtn.style.padding = '4px';
      refBtn.style.display = 'inline-flex';
      refBtn.appendChild(makeRefreshSvg(14, dark ? '#aeaeb2' : '#636366'));
      refBtn.addEventListener('click', function (ev) {
        ev.preventDefault();
        ev.stopPropagation();
        triggerRefreshSpin(refBtn);
        postEvent({ action: 'refreshQuota' });
      });
      actions.appendChild(refBtn);

      var closeBtn = document.createElement('button');
      closeBtn.type = 'button';
      closeBtn.id = 'orca-compat-quota-popover-close';
      closeBtn.setAttribute('aria-label', (activeConfig && activeConfig.quotaCloseLabel) || '关闭');
      closeBtn.style.border = 'none';
      closeBtn.style.background = 'transparent';
      closeBtn.style.color = dark ? '#aeaeb2' : '#636366';
      closeBtn.style.fontSize = '16px';
      closeBtn.style.lineHeight = '1';
      closeBtn.style.cursor = 'pointer';
      closeBtn.style.padding = '2px 6px';
      closeBtn.textContent = '×';
      closeBtn.addEventListener('click', function (ev) {
        ev.preventDefault();
        ev.stopPropagation();
        closeQuotaPopover();
      });
      actions.appendChild(closeBtn);
      header.appendChild(actions);
      pop.appendChild(header);

      var body = document.createElement('div');
      body.style.padding = '12px 14px';
      body.style.display = 'flex';
      body.style.flexDirection = 'column';
      body.style.gap = '12px';

      if (providers.length === 0) {
        var emp = document.createElement('div');
        emp.style.fontSize = '12.5px';
        emp.style.opacity = '0.68';
        emp.style.textAlign = 'center';
        emp.style.padding = '14px 0';
        emp.textContent = (activeConfig && activeConfig.quotaEmptyLabel) || '暂无配额数据';
        body.appendChild(emp);
      } else {
        var resetsTpl = (activeConfig && activeConfig.quotaResetsInTemplate) || '{{time}}后重置';
        for (var i = 0; i < providers.length; i++) {
          var p = providers[i];
          var sec = document.createElement('div');
          sec.setAttribute('data-orca-quota-detail-provider', String(p.id || ''));
          sec.style.display = 'flex';
          sec.style.flexDirection = 'column';
          sec.style.gap = '6px';

          var pHead = document.createElement('div');
          pHead.style.display = 'flex';
          pHead.style.alignItems = 'center';
          pHead.style.gap = '6px';
          pHead.appendChild(makeProviderSvg(p.id, 15, dark));
          var pName = document.createElement('span');
          pName.style.fontSize = '13px';
          pName.style.fontWeight = '600';
          pName.textContent = String(p.displayName || p.shortName || p.id || '');
          pHead.appendChild(pName);
          sec.appendChild(pHead);

          var wins = Array.isArray(p.windows) ? p.windows : [];
          for (var j = 0; j < wins.length; j++) {
            var w = wins[j];
            var pct = typeof w.remainingPercent === 'number' ? w.remainingPercent : 0;
            var barColor = toneColor(pct, dark);

            var wWrap = document.createElement('div');
            wWrap.style.paddingLeft = '21px';
            wWrap.style.display = 'flex';
            wWrap.style.flexDirection = 'column';
            wWrap.style.gap = '3px';

            var wTop = document.createElement('div');
            wTop.style.display = 'flex';
            wTop.style.alignItems = 'center';
            wTop.style.justifyContent = 'space-between';
            wTop.style.gap = '8px';

            var wLbl = document.createElement('span');
            wLbl.style.fontSize = '12px';
            wLbl.style.opacity = '0.82';
            wLbl.style.overflow = 'hidden';
            wLbl.style.textOverflow = 'ellipsis';
            wLbl.style.whiteSpace = 'nowrap';
            wLbl.textContent = String(w.fullLabel || w.label || '');
            wTop.appendChild(wLbl);

            var wMeta = document.createElement('span');
            wMeta.style.display = 'inline-flex';
            wMeta.style.alignItems = 'center';
            wMeta.style.gap = '6px';
            wMeta.style.flexShrink = '0';
            wMeta.style.fontVariantNumeric = 'tabular-nums';
            if (w.resetLabel) {
              var rst = document.createElement('span');
              rst.style.fontSize = '11px';
              rst.style.opacity = '0.58';
              rst.textContent = resetsTpl.replace('{{time}}', String(w.resetLabel));
              wMeta.appendChild(rst);
            }
            var pctEl = document.createElement('span');
            pctEl.style.fontSize = '12px';
            pctEl.style.fontWeight = '700';
            pctEl.style.color = barColor;
            pctEl.textContent = pct + '%';
            wMeta.appendChild(pctEl);
            wTop.appendChild(wMeta);
            wWrap.appendChild(wTop);

            var track = document.createElement('div');
            track.style.height = '4px';
            track.style.borderRadius = '999px';
            track.style.background = dark ? 'rgba(255,255,255,0.12)' : 'rgba(0,0,0,0.08)';
            track.style.overflow = 'hidden';
            var fill = document.createElement('div');
            fill.style.height = '100%';
            fill.style.width = Math.max(0, Math.min(100, pct)) + '%';
            fill.style.background = barColor;
            fill.style.borderRadius = '999px';
            track.appendChild(fill);
            wWrap.appendChild(track);

            sec.appendChild(wWrap);
          }
          body.appendChild(sec);
        }
      }
      pop.appendChild(body);
    }

    function renderQuotaBarContent(bar, summary) {
      lastQuotaSummary = summary || { providers: [] };
      var dark = isDarkTheme();
      bar.style.background = dark ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.045)';
      bar.style.border = dark ? '1px solid rgba(255,255,255,0.10)' : '1px solid rgba(0,0,0,0.09)';
      bar.style.color = dark ? '#e5e5ea' : '#1c1c1e';

      var providers = (summary && Array.isArray(summary.providers)) ? summary.providers : [];
      var visible = providers.slice(0, 2);
      var signature = JSON.stringify(visible) + '|' + (dark ? 'd' : 'l') + '|' + (activeConfig && activeConfig.quotaTitleLabel || '');
      if (bar.getAttribute('data-quota-sig') !== signature) {
        bar.setAttribute('data-quota-sig', signature);
        bar.textContent = '';

        var strip = document.createElement('button');
        strip.type = 'button';
        strip.id = 'orca-compat-quota-trigger';
        strip.setAttribute('aria-label', (activeConfig && activeConfig.quotaOpenDetailsLabel) || '查看配额详情');
        strip.style.flex = '1 1 auto';
        strip.style.minWidth = '0';
        strip.style.height = '100%';
        strip.style.border = 'none';
        strip.style.background = 'transparent';
        strip.style.color = 'inherit';
        strip.style.display = 'flex';
        strip.style.alignItems = 'center';
        strip.style.justifyContent = 'center';
        strip.style.gap = '8px';
        strip.style.padding = '0';
        strip.style.width = '100%';
        strip.style.cursor = 'pointer';
        strip.style.overflow = 'hidden';
        strip.addEventListener('click', function (ev) {
          ev.preventDefault();
          ev.stopPropagation();
          quotaDetailOpen = !quotaDetailOpen;
          renderQuotaPopover(lastQuotaSummary);
        });

        if (visible.length === 0) {
          var emptySpan = document.createElement('span');
          emptySpan.style.fontSize = '12.5px';
          emptySpan.style.fontWeight = '500';
          emptySpan.style.opacity = '0.68';
          emptySpan.style.whiteSpace = 'nowrap';
          emptySpan.textContent = (activeConfig && activeConfig.quotaTitleLabel) || '配额余量';
          strip.appendChild(emptySpan);
        } else {
          for (var i = 0; i < visible.length; i++) {
            var p = visible[i];
            var hl = p.headline || (Array.isArray(p.windows) && p.windows[0]) || null;
            var pct = hl && typeof hl.remainingPercent === 'number' ? hl.remainingPercent : 0;
            var pctColor = headlineToneColor(pct, dark);

            var chip = document.createElement('span');
            chip.setAttribute('data-orca-quota-provider', String(p.id || ''));
            chip.style.display = 'inline-flex';
            chip.style.alignItems = 'center';
            chip.style.gap = '3.5px';
            chip.style.flexShrink = '0';
            chip.style.whiteSpace = 'nowrap';
            chip.appendChild(makeProviderSvg(p.id, 16, dark));

            var metric = document.createElement('span');
            metric.style.fontVariantNumeric = 'tabular-nums';
            metric.style.fontSize = '13.5px';
            metric.style.fontWeight = '600';
            metric.style.lineHeight = '1';
            metric.style.color = pctColor;
            metric.textContent = String(pct);
            var unit = document.createElement('span');
            unit.style.fontSize = '12px';
            unit.style.fontWeight = '500';
            unit.style.opacity = '0.78';
            unit.textContent = '%';
            metric.appendChild(unit);
            chip.appendChild(metric);
            strip.appendChild(chip);
          }
        }
        bar.appendChild(strip);
      }
      renderQuotaPopover(lastQuotaSummary);
    }

    // -------------------------------------------------------------------------
    // Build 9 Option B: Single Board Entry Button + Dual-Tab Modal (Agents | Workspace board)
    // -------------------------------------------------------------------------
    var dashboardModalOpen = false;
    var boardActiveTab = 'agents';
    var boardNarrowAgentBucket = 'needs-you';
    var boardNarrowWorkspaceStatusId = 'todo';
    var boardEditingWorkspaceId = null;
    var boardPointerDown = false;
    var boardPointerClearTimer = 0;
    var lastDashboardSummary = { totalCount: 0, counts: { 'needs-you': 0, working: 0, done: 0, idle: 0 }, indicator: 'none', columns: [] };
    var lastWorkspaceBoard = { totalCount: 0, statuses: [], columns: [] };

    function makeKanbanSvg(size, color) {
      var ns = 'http://www.w3.org/2000/svg';
      var svg = document.createElementNS(ns, 'svg');
      svg.setAttribute('width', String(size));
      svg.setAttribute('height', String(size));
      svg.setAttribute('viewBox', '0 0 24 24');
      svg.setAttribute('fill', 'none');
      svg.setAttribute('stroke', color);
      svg.setAttribute('stroke-width', '2');
      svg.setAttribute('stroke-linecap', 'round');
      svg.setAttribute('stroke-linejoin', 'round');
      var lines = [
        ['6', '5', '6', '16'],
        ['12', '5', '12', '11'],
        ['18', '5', '18', '19']
      ];
      for (var i = 0; i < lines.length; i++) {
        var ln = document.createElementNS(ns, 'line');
        ln.setAttribute('x1', lines[i][0]);
        ln.setAttribute('y1', lines[i][1]);
        ln.setAttribute('x2', lines[i][2]);
        ln.setAttribute('y2', lines[i][3]);
        svg.appendChild(ln);
      }
      return svg;
    }

    function bucketDotColor(bucket, dark) {
      if (bucket === 'needs-you') return dark ? '#ffb340' : '#d97706';
      if (bucket === 'working') return dark ? '#409cff' : '#007aff';
      if (bucket === 'done') return dark ? '#30d158' : '#248a3d';
      return dark ? '#8e8e93' : '#636366';
    }

    function workspaceStatusColor(color, dark) {
      if (color === 'conductor-progress' || color === 'amber' || color === 'yellow') return dark ? '#ffb340' : '#d97706';
      if (color === 'conductor-review' || color === 'blue' || color === 'purple' || color === 'violet') return dark ? '#409cff' : '#007aff';
      if (color === 'conductor-done' || color === 'green' || color === 'emerald') return dark ? '#30d158' : '#248a3d';
      if (color === 'red') return dark ? '#ff6961' : '#d70015';
      return dark ? '#8e8e93' : '#636366';
    }

    function bucketLabel(bucket) {
      if (bucket === 'needs-you') return (activeConfig && activeConfig.dashboardNeedsYouLabel) || '需要你';
      if (bucket === 'working') return (activeConfig && activeConfig.dashboardWorkingLabel) || '工作中';
      if (bucket === 'done') return (activeConfig && activeConfig.dashboardDoneLabel) || '已完成';
      return (activeConfig && activeConfig.dashboardIdleLabel) || '空闲';
    }

    function closeDashboardModal() {
      if (!dashboardModalOpen) return false;
      dashboardModalOpen = false;
      boardEditingWorkspaceId = null;
      boardPointerDown = false;
      var ov = document.getElementById('orca-compat-dashboard-overlay');
      if (ov && ov.parentElement) ov.parentElement.removeChild(ov);
      var bd = document.getElementById('orca-compat-dashboard-backdrop');
      if (bd && bd.parentElement) bd.parentElement.removeChild(bd);
      var modal = document.getElementById('orca-compat-dashboard-modal');
      if (modal && modal.parentElement) modal.parentElement.removeChild(modal);
      return true;
    }

    function renderAgentBoardColumns(container, summary, isWide, dark) {
      var cols = (summary && Array.isArray(summary.columns) && summary.columns.length > 0)
        ? summary.columns
        : [
            { bucket: 'needs-you', cards: [] },
            { bucket: 'working', cards: [] },
            { bucket: 'done', cards: [] },
            { bucket: 'idle', cards: [] }
          ];

      function buildColumnEl(col) {
        var sec = document.createElement('div');
        sec.setAttribute('data-orca-dashboard-column', String(col.bucket || ''));
        sec.style.flex = isWide ? '1 1 200px' : '1 1 auto';
        sec.style.minWidth = isWide ? '200px' : '0';
        sec.style.display = 'flex';
        sec.style.flexDirection = 'column';
        sec.style.borderRadius = '12px';
        sec.style.background = dark ? 'rgba(255,255,255,0.035)' : 'rgba(0,0,0,0.03)';
        sec.style.border = dark ? '1px solid rgba(255,255,255,0.08)' : '1px solid rgba(0,0,0,0.08)';
        sec.style.overflow = 'hidden';

        var hd = document.createElement('div');
        hd.style.display = 'flex';
        hd.style.alignItems = 'center';
        hd.style.gap = '6px';
        hd.style.padding = '8px 10px';
        hd.style.borderBottom = dark ? '1px solid rgba(255,255,255,0.07)' : '1px solid rgba(0,0,0,0.07)';

        var dot = document.createElement('span');
        dot.style.width = '7px';
        dot.style.height = '7px';
        dot.style.borderRadius = '999px';
        dot.style.background = bucketDotColor(col.bucket, dark);
        dot.style.flexShrink = '0';
        hd.appendChild(dot);

        var title = document.createElement('span');
        title.style.fontSize = '12px';
        title.style.fontWeight = '600';
        title.style.flex = '1';
        title.textContent = bucketLabel(col.bucket);
        hd.appendChild(title);

        var cnt = document.createElement('span');
        cnt.setAttribute('data-orca-dashboard-count', String(col.bucket || ''));
        cnt.style.fontSize = '11px';
        cnt.style.fontWeight = '600';
        cnt.style.padding = '1px 6px';
        cnt.style.borderRadius = '999px';
        cnt.style.fontVariantNumeric = 'tabular-nums';
        cnt.style.background = dark ? 'rgba(255,255,255,0.09)' : 'rgba(0,0,0,0.07)';
        cnt.textContent = String((col.cards || []).length);
        hd.appendChild(cnt);
        sec.appendChild(hd);

        var list = document.createElement('div');
        list.style.flex = '1 1 auto';
        list.style.overflowY = 'auto';
        list.style.padding = '8px';
        list.style.display = 'flex';
        list.style.flexDirection = 'column';
        list.style.gap = '7px';

        var cards = Array.isArray(col.cards) ? col.cards : [];
        if (cards.length === 0) {
          var emp = document.createElement('div');
          emp.style.fontSize = '12px';
          emp.style.opacity = '0.55';
          emp.style.textAlign = 'center';
          emp.style.padding = '14px 0';
          emp.textContent = (activeConfig && activeConfig.dashboardBucketEmptyLabel) || '暂无';
          list.appendChild(emp);
        } else {
          for (var i = 0; i < cards.length; i++) {
            (function (card) {
              var btn = document.createElement('button');
              btn.type = 'button';
              btn.setAttribute('data-orca-dashboard-card', String(card.id || ''));
              btn.style.width = '100%';
              btn.style.textAlign = 'left';
              btn.style.borderRadius = '10px';
              btn.style.padding = '9px';
              btn.style.cursor = 'pointer';
              btn.style.touchAction = 'manipulation';
              btn.style.webkitTapHighlightColor = 'transparent';
              btn.style.userSelect = 'none';
              btn.style.webkitUserSelect = 'none';
              btn.style.display = 'flex';
              btn.style.flexDirection = 'column';
              btn.style.gap = '4px';
              btn.style.boxSizing = 'border-box';
              btn.style.background = dark ? 'rgba(255,255,255,0.06)' : '#ffffff';
              btn.style.border = card.isFailed
                ? ('1px solid ' + (dark ? '#ff6961' : '#d70015'))
                : card.itemKind === 'bot-item'
                  ? ('1px solid ' + (dark ? 'rgba(255,179,64,0.55)' : 'rgba(217,119,6,0.45)'))
                  : (dark ? '1px solid rgba(255,255,255,0.09)' : '1px solid rgba(0,0,0,0.08)');
              btn.style.color = 'inherit';

              var top = document.createElement('div');
              top.style.display = 'flex';
              top.style.alignItems = 'center';
              top.style.justifyContent = 'space-between';
              top.style.gap = '6px';

              var ws = document.createElement('span');
              ws.style.fontSize = '12.5px';
              ws.style.fontWeight = '600';
              ws.style.overflow = 'hidden';
              ws.style.textOverflow = 'ellipsis';
              ws.style.whiteSpace = 'nowrap';
              ws.textContent = String(card.workspaceName || '');
              top.appendChild(ws);

              var meta = document.createElement('span');
              meta.style.display = 'inline-flex';
              meta.style.alignItems = 'center';
              meta.style.gap = '5px';
              meta.style.flexShrink = '0';
              if (card.unread) {
                var ud = document.createElement('span');
                ud.style.width = '6px';
                ud.style.height = '6px';
                ud.style.borderRadius = '999px';
                ud.style.background = dark ? '#409cff' : '#007aff';
                meta.appendChild(ud);
              }
              if (card.ageLabel) {
                var age = document.createElement('span');
                age.style.fontSize = '11px';
                age.style.opacity = '0.58';
                age.style.fontVariantNumeric = 'tabular-nums';
                age.textContent = String(card.ageLabel);
                meta.appendChild(age);
              }
              top.appendChild(meta);
              btn.appendChild(top);

              var cTitle = document.createElement('div');
              cTitle.style.fontSize = '12px';
              cTitle.style.opacity = '0.86';
              cTitle.style.lineHeight = '1.35';
              cTitle.textContent = String(card.title || '');
              btn.appendChild(cTitle);

              if (card.statusText && card.statusText !== card.title) {
                var st = document.createElement('div');
                st.style.fontSize = '11px';
                st.style.opacity = '0.6';
                st.style.overflow = 'hidden';
                st.style.textOverflow = 'ellipsis';
                st.style.whiteSpace = 'nowrap';
                st.textContent = String(card.statusText);
                btn.appendChild(st);
              }

              if (card.isFailed) {
                var badge = document.createElement('span');
                badge.setAttribute('data-orca-dashboard-failed-badge', '1');
                badge.style.alignSelf = 'flex-start';
                badge.style.fontSize = '10.5px';
                badge.style.fontWeight = '700';
                badge.style.padding = '2px 7px';
                badge.style.borderRadius = '999px';
                badge.style.background = 'rgba(255,59,48,0.16)';
                badge.style.color = dark ? '#ff6961' : '#d70015';
                badge.textContent = (activeConfig && activeConfig.dashboardFailedBadgeLabel) || '失败';
                btn.appendChild(badge);
              }

              if (card.itemKind === 'bot-item') {
                var nyBadge = document.createElement('span');
                nyBadge.setAttribute('data-orca-dashboard-bot-item-badge', '1');
                nyBadge.style.alignSelf = 'flex-start';
                nyBadge.style.fontSize = '10.5px';
                nyBadge.style.fontWeight = '700';
                nyBadge.style.padding = '2px 7px';
                nyBadge.style.borderRadius = '999px';
                nyBadge.style.background = dark ? 'rgba(255,179,64,0.18)' : 'rgba(217,119,6,0.14)';
                nyBadge.style.color = dark ? '#ffb340' : '#b45309';
                nyBadge.textContent = (activeConfig && activeConfig.dashboardNeedsYouLabel) || '需要你';
                btn.appendChild(nyBadge);
              }

              btn.addEventListener('click', function (ev) {
                ev.preventDefault();
                ev.stopPropagation();
                closeDashboardModal();
                postEvent({
                  action: 'openDashboardCard',
                  worktreeId: String(card.worktreeId || ''),
                  paneKey: String(card.paneKey || ''),
                  sessionId: String(card.sessionId || ''),
                  botItem: String(card.botItem || ''),
                  executionHost: String(card.executionHost || '')
                });
              });
              list.appendChild(btn);
            })(cards[i]);
          }
        }
        sec.appendChild(list);
        return sec;
      }

      if (isWide) {
        var grid = document.createElement('div');
        grid.style.flex = '1 1 auto';
        grid.style.minHeight = '0';
        grid.style.display = 'flex';
        grid.style.gap = '8px';
        grid.style.padding = '10px';
        grid.style.overflowX = 'auto';
        for (var c = 0; c < cols.length; c++) {
          grid.appendChild(buildColumnEl(cols[c]));
        }
        container.appendChild(grid);
      } else {
        var tabs = document.createElement('div');
        tabs.style.display = 'flex';
        tabs.style.gap = '5px';
        tabs.style.padding = '8px 10px 0 10px';
        for (var t = 0; t < cols.length; t++) {
          (function (col) {
            var active = col.bucket === boardNarrowAgentBucket;
            var tb = document.createElement('button');
            tb.type = 'button';
            tb.style.flex = '1 1 0';
            tb.style.border = active ? (dark ? '1px solid rgba(255,255,255,0.16)' : '1px solid rgba(0,0,0,0.14)') : 'none';
            tb.style.borderRadius = '8px';
            tb.style.padding = '5px 4px';
            tb.style.fontSize = '11px';
            tb.style.fontWeight = active ? '600' : '500';
            tb.style.background = active ? (dark ? 'rgba(255,255,255,0.10)' : '#ffffff') : (dark ? 'rgba(255,255,255,0.04)' : 'rgba(0,0,0,0.04)');
            tb.style.color = 'inherit';
            tb.style.cursor = 'pointer';
            tb.textContent = bucketLabel(col.bucket) + ' ' + String((col.cards || []).length);
            tb.addEventListener('click', function (ev) {
              ev.preventDefault();
              ev.stopPropagation();
              boardNarrowAgentBucket = col.bucket;
              renderDashboardModal(lastDashboardSummary, lastWorkspaceBoard, true);
            });
            tabs.appendChild(tb);
          })(cols[t]);
        }
        container.appendChild(tabs);
        var activeCol = cols[0];
        for (var k = 0; k < cols.length; k++) {
          if (cols[k].bucket === boardNarrowAgentBucket) { activeCol = cols[k]; break; }
        }
        var wrap = document.createElement('div');
        wrap.style.flex = '1 1 auto';
        wrap.style.minHeight = '0';
        wrap.style.display = 'flex';
        wrap.style.padding = '8px 10px 10px 10px';
        if (activeCol) wrap.appendChild(buildColumnEl(activeCol));
        container.appendChild(wrap);
      }
    }

    function renderWorkspaceBoardColumns(container, board, isWide, dark) {
      var cols = (board && Array.isArray(board.columns) && board.columns.length > 0)
        ? board.columns
        : [
            { status: { id: 'todo', label: '待办', color: 'neutral' }, cards: [] },
            { status: { id: 'in-progress', label: '进行中', color: 'conductor-progress' }, cards: [] },
            { status: { id: 'in-review', label: '评审中', color: 'conductor-review' }, cards: [] },
            { status: { id: 'completed', label: '完成', color: 'conductor-done' }, cards: [] }
          ];
      var statuses = (board && Array.isArray(board.statuses) && board.statuses.length > 0)
        ? board.statuses
        : cols.map(function (c) { return c.status; });

      function buildWsCol(col) {
        var st = col.status || { id: 'todo', label: 'Todo', color: 'neutral' };
        var sec = document.createElement('div');
        sec.setAttribute('data-orca-workspace-column', String(st.id || ''));
        sec.style.flex = isWide ? '1 1 200px' : '1 1 auto';
        sec.style.minWidth = isWide ? '200px' : '0';
        sec.style.display = 'flex';
        sec.style.flexDirection = 'column';
        sec.style.borderRadius = '12px';
        sec.style.background = dark ? 'rgba(255,255,255,0.035)' : 'rgba(0,0,0,0.03)';
        sec.style.border = dark ? '1px solid rgba(255,255,255,0.08)' : '1px solid rgba(0,0,0,0.08)';
        sec.style.overflow = 'hidden';

        var hd = document.createElement('div');
        hd.style.display = 'flex';
        hd.style.alignItems = 'center';
        hd.style.gap = '6px';
        hd.style.padding = '8px 10px';
        hd.style.borderBottom = dark ? '1px solid rgba(255,255,255,0.07)' : '1px solid rgba(0,0,0,0.07)';

        var dot = document.createElement('span');
        dot.style.width = '7px';
        dot.style.height = '7px';
        dot.style.borderRadius = '999px';
        dot.style.background = workspaceStatusColor(st.color, dark);
        dot.style.flexShrink = '0';
        hd.appendChild(dot);

        var title = document.createElement('span');
        title.style.fontSize = '12px';
        title.style.fontWeight = '600';
        title.style.flex = '1';
        title.textContent = String(st.label || st.id);
        hd.appendChild(title);

        var cnt = document.createElement('span');
        cnt.setAttribute('data-orca-workspace-count', String(st.id || ''));
        cnt.style.fontSize = '11px';
        cnt.style.fontWeight = '600';
        cnt.style.padding = '1px 6px';
        cnt.style.borderRadius = '999px';
        cnt.style.fontVariantNumeric = 'tabular-nums';
        cnt.style.background = dark ? 'rgba(255,255,255,0.09)' : 'rgba(0,0,0,0.07)';
        cnt.textContent = String((col.cards || []).length);
        hd.appendChild(cnt);
        sec.appendChild(hd);

        var list = document.createElement('div');
        list.style.flex = '1 1 auto';
        list.style.overflowY = 'auto';
        list.style.padding = '8px';
        list.style.display = 'flex';
        list.style.flexDirection = 'column';
        list.style.gap = '7px';

        var cards = Array.isArray(col.cards) ? col.cards : [];
        if (cards.length === 0) {
          var emp = document.createElement('div');
          emp.style.fontSize = '12px';
          emp.style.opacity = '0.55';
          emp.style.textAlign = 'center';
          emp.style.padding = '14px 0';
          emp.textContent = (activeConfig && activeConfig.dashboardBucketEmptyLabel) || '暂无';
          list.appendChild(emp);
        } else {
          for (var i = 0; i < cards.length; i++) {
            (function (card) {
              var box = document.createElement('div');
              box.setAttribute('data-orca-workspace-card', String(card.worktreeId || ''));
              box.style.borderRadius = '10px';
              box.style.padding = '9px';
              box.style.display = 'flex';
              box.style.flexDirection = 'column';
              box.style.gap = '5px';
              box.style.background = dark ? 'rgba(255,255,255,0.06)' : '#ffffff';
              box.style.border = card.hasNeedsYou
                ? ('1px solid ' + (dark ? '#ffb340' : '#d97706'))
                : (dark ? '1px solid rgba(255,255,255,0.09)' : '1px solid rgba(0,0,0,0.08)');

              var mainBtn = document.createElement('button');
              mainBtn.type = 'button';
              mainBtn.setAttribute('data-orca-workspace-open', String(card.worktreeId || ''));
              mainBtn.style.border = 'none';
              mainBtn.style.background = 'transparent';
              mainBtn.style.padding = '0';
              mainBtn.style.textAlign = 'left';
              mainBtn.style.color = 'inherit';
              mainBtn.style.cursor = 'pointer';
              mainBtn.style.touchAction = 'manipulation';
              mainBtn.style.webkitTapHighlightColor = 'transparent';
              mainBtn.style.userSelect = 'none';
              mainBtn.style.webkitUserSelect = 'none';
              mainBtn.style.display = 'flex';
              mainBtn.style.flexDirection = 'column';
              mainBtn.style.gap = '3px';

              var top = document.createElement('div');
              top.style.display = 'flex';
              top.style.alignItems = 'center';
              top.style.justifyContent = 'space-between';
              top.style.gap = '6px';
              var name = document.createElement('span');
              name.style.fontSize = '12.5px';
              name.style.fontWeight = '600';
              name.style.overflow = 'hidden';
              name.style.textOverflow = 'ellipsis';
              name.style.whiteSpace = 'nowrap';
              name.textContent = String(card.displayName || '');
              top.appendChild(name);
              if (card.ageLabel) {
                var age = document.createElement('span');
                age.style.fontSize = '11px';
                age.style.opacity = '0.58';
                age.style.flexShrink = '0';
                age.textContent = String(card.ageLabel);
                top.appendChild(age);
              }
              mainBtn.appendChild(top);

              var subParts = [];
              if (card.repo && card.repo !== card.displayName) subParts.push(card.repo);
              if (card.branch && card.branch !== card.displayName) subParts.push(card.branch);
              if (subParts.length > 0) {
                var sub = document.createElement('div');
                sub.style.fontSize = '11px';
                sub.style.opacity = '0.62';
                sub.style.overflow = 'hidden';
                sub.style.textOverflow = 'ellipsis';
                sub.style.whiteSpace = 'nowrap';
                sub.textContent = subParts.join(' · ');
                mainBtn.appendChild(sub);
              }

              if (card.activeSummary) {
                var sum = document.createElement('div');
                sum.style.fontSize = '11px';
                sum.style.fontWeight = '500';
                sum.style.color = card.hasNeedsYou
                  ? (dark ? '#ffb340' : '#d97706')
                  : card.hasWorking
                    ? (dark ? '#409cff' : '#007aff')
                    : (dark ? '#aeaeb2' : '#636366');
                sum.textContent = String(card.activeSummary);
                mainBtn.appendChild(sum);
              }

              mainBtn.addEventListener('click', function (ev) {
                ev.preventDefault();
                ev.stopPropagation();
                closeDashboardModal();
                postEvent({
                  action: 'openWorkspaceCard',
                  worktreeId: String(card.worktreeId || ''),
                  executionHost: String(card.executionHost || '')
                });
              });
              box.appendChild(mainBtn);

              var foot = document.createElement('div');
              foot.style.display = 'flex';
              foot.style.alignItems = 'center';
              var pill = document.createElement(card.canEditStatus ? 'button' : 'span');
              if (card.canEditStatus) {
                pill.type = 'button';
                pill.setAttribute('data-orca-workspace-status-btn', String(card.worktreeId || ''));
                pill.setAttribute('aria-label', ((activeConfig && activeConfig.dashboardChangeStatusLabel) || '更改状态') + ': ' + String(card.statusLabel || ''));
                pill.style.cursor = 'pointer';
                pill.addEventListener('click', function (ev) {
                  ev.preventDefault();
                  ev.stopPropagation();
                  boardEditingWorkspaceId = (boardEditingWorkspaceId === card.worktreeId) ? null : card.worktreeId;
                  renderDashboardModal(lastDashboardSummary, lastWorkspaceBoard, true);
                });
              }
              pill.style.display = 'inline-flex';
              pill.style.alignItems = 'center';
              pill.style.gap = '5px';
              pill.style.border = 'none';
              pill.style.borderRadius = '999px';
              pill.style.padding = '3px 8px';
              pill.style.fontSize = '11px';
              pill.style.fontWeight = '500';
              pill.style.color = 'inherit';
              pill.style.background = dark ? 'rgba(255,255,255,0.09)' : 'rgba(0,0,0,0.06)';
              var sdot = document.createElement('span');
              sdot.style.width = '6px';
              sdot.style.height = '6px';
              sdot.style.borderRadius = '999px';
              sdot.style.background = workspaceStatusColor(card.statusColor, dark);
              pill.appendChild(sdot);
              var slbl = document.createElement('span');
              slbl.textContent = String(card.statusLabel || '') + (card.canEditStatus ? ' ▾' : '');
              pill.appendChild(slbl);
              foot.appendChild(pill);
              box.appendChild(foot);

              if (card.canEditStatus && boardEditingWorkspaceId === card.worktreeId) {
                var menu = document.createElement('div');
                menu.setAttribute('data-orca-workspace-status-menu', String(card.worktreeId || ''));
                menu.style.display = 'flex';
                menu.style.flexWrap = 'wrap';
                menu.style.gap = '5px';
                menu.style.paddingTop = '5px';
                menu.style.borderTop = dark ? '1px solid rgba(255,255,255,0.08)' : '1px solid rgba(0,0,0,0.08)';
                for (var s = 0; s < statuses.length; s++) {
                  (function (opt) {
                    var isCur = opt.id === card.statusId;
                    var chip = document.createElement('button');
                    chip.type = 'button';
                    chip.setAttribute('data-orca-workspace-status-opt', String(opt.id || ''));
                    chip.style.display = 'inline-flex';
                    chip.style.alignItems = 'center';
                    chip.style.gap = '4px';
                    chip.style.padding = '3px 7px';
                    chip.style.borderRadius = '999px';
                    chip.style.fontSize = '11px';
                    chip.style.cursor = 'pointer';
                    chip.style.color = 'inherit';
                    chip.style.background = isCur ? (dark ? 'rgba(10,132,255,0.22)' : 'rgba(0,122,255,0.14)') : (dark ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.04)');
                    chip.style.border = isCur ? '1px solid #0a84ff' : (dark ? '1px solid rgba(255,255,255,0.10)' : '1px solid rgba(0,0,0,0.10)');
                    var odot = document.createElement('span');
                    odot.style.width = '6px';
                    odot.style.height = '6px';
                    odot.style.borderRadius = '999px';
                    odot.style.background = workspaceStatusColor(opt.color, dark);
                    chip.appendChild(odot);
                    var olbl = document.createElement('span');
                    olbl.textContent = String(opt.label || opt.id);
                    chip.appendChild(olbl);
                    chip.addEventListener('click', function (ev) {
                      ev.preventDefault();
                      ev.stopPropagation();
                      boardEditingWorkspaceId = null;
                      if (!isCur) {
                        postEvent({
                          action: 'setWorkspaceStatus',
                          worktreeId: String(card.worktreeId || ''),
                          workspaceStatus: String(opt.id || '')
                        });
                      } else {
                        renderDashboardModal(lastDashboardSummary, lastWorkspaceBoard, true);
                      }
                    });
                    menu.appendChild(chip);
                  })(statuses[s]);
                }
                box.appendChild(menu);
              }

              list.appendChild(box);
            })(cards[i]);
          }
        }
        sec.appendChild(list);
        return sec;
      }

      if (isWide) {
        var grid = document.createElement('div');
        grid.style.flex = '1 1 auto';
        grid.style.minHeight = '0';
        grid.style.display = 'flex';
        grid.style.gap = '8px';
        grid.style.padding = '10px';
        grid.style.overflowX = 'auto';
        for (var c = 0; c < cols.length; c++) {
          grid.appendChild(buildWsCol(cols[c]));
        }
        container.appendChild(grid);
      } else {
        var tabs = document.createElement('div');
        tabs.style.display = 'flex';
        tabs.style.gap = '5px';
        tabs.style.padding = '8px 10px 0 10px';
        tabs.style.overflowX = 'auto';
        for (var t = 0; t < cols.length; t++) {
          (function (col) {
            var active = col.status.id === boardNarrowWorkspaceStatusId;
            var tb = document.createElement('button');
            tb.type = 'button';
            tb.style.flexShrink = '0';
            tb.style.border = active ? (dark ? '1px solid rgba(255,255,255,0.16)' : '1px solid rgba(0,0,0,0.14)') : 'none';
            tb.style.borderRadius = '8px';
            tb.style.padding = '5px 8px';
            tb.style.fontSize = '11px';
            tb.style.fontWeight = active ? '600' : '500';
            tb.style.background = active ? (dark ? 'rgba(255,255,255,0.10)' : '#ffffff') : (dark ? 'rgba(255,255,255,0.04)' : 'rgba(0,0,0,0.04)');
            tb.style.color = 'inherit';
            tb.style.cursor = 'pointer';
            tb.textContent = String(col.status.label || col.status.id) + ' ' + String((col.cards || []).length);
            tb.addEventListener('click', function (ev) {
              ev.preventDefault();
              ev.stopPropagation();
              boardNarrowWorkspaceStatusId = col.status.id;
              renderDashboardModal(lastDashboardSummary, lastWorkspaceBoard, true);
            });
            tabs.appendChild(tb);
          })(cols[t]);
        }
        container.appendChild(tabs);
        var activeCol = cols[0];
        for (var k = 0; k < cols.length; k++) {
          if (cols[k].status.id === boardNarrowWorkspaceStatusId) { activeCol = cols[k]; break; }
        }
        var wrap = document.createElement('div');
        wrap.style.flex = '1 1 auto';
        wrap.style.minHeight = '0';
        wrap.style.display = 'flex';
        wrap.style.padding = '8px 10px 10px 10px';
        if (activeCol) wrap.appendChild(buildWsCol(activeCol));
        container.appendChild(wrap);
      }
    }

    function renderDashboardModal(summary, workspaceBoard, forceRedraw) {
      if (!dashboardModalOpen) {
        var oldOv = document.getElementById('orca-compat-dashboard-overlay');
        if (oldOv && oldOv.parentElement) oldOv.parentElement.removeChild(oldOv);
        var oldBd = document.getElementById('orca-compat-dashboard-backdrop');
        if (oldBd && oldBd.parentElement) oldBd.parentElement.removeChild(oldBd);
        var oldM = document.getElementById('orca-compat-dashboard-modal');
        if (oldM && oldM.parentElement) oldM.parentElement.removeChild(oldM);
        return;
      }
      if (!forceRedraw && boardPointerDown) return;
      var dark = isDarkTheme();
      var isWide = (window.innerWidth || 1024) >= 700;
      var ov = document.getElementById('orca-compat-dashboard-overlay');
      if (!ov) {
        ov = document.createElement('div');
        ov.id = 'orca-compat-dashboard-overlay';
        ov.style.position = 'fixed';
        ov.style.inset = '0';
        ov.style.zIndex = '2147483002';
        ov.style.display = 'flex';
        ov.style.alignItems = 'center';
        ov.style.justifyContent = 'center';
        ov.style.padding = isWide ? '16px' : '12px';
        ov.style.boxSizing = 'border-box';
        document.body.appendChild(ov);
      }

      var bd = document.getElementById('orca-compat-dashboard-backdrop');
      if (!bd) {
        bd = document.createElement('div');
        bd.id = 'orca-compat-dashboard-backdrop';
        bd.style.position = 'absolute';
        bd.style.inset = '0';
        bd.style.background = 'rgba(0,0,0,0.34)';
        bd.addEventListener('click', function (ev) {
          ev.preventDefault();
          ev.stopPropagation();
          closeDashboardModal();
        });
        ov.appendChild(bd);
      }

      var modal = document.getElementById('orca-compat-dashboard-modal');
      if (!modal) {
        modal = document.createElement('div');
        modal.id = 'orca-compat-dashboard-modal';
        modal.setAttribute('role', 'dialog');
        modal.setAttribute('aria-modal', 'true');
        modal.style.position = 'relative';
        modal.style.zIndex = '1';
        modal.style.width = isWide ? 'min(980px, calc(100vw - 32px))' : 'calc(100vw - 24px)';
        modal.style.height = 'min(78vh, 640px)';
        modal.style.borderRadius = '16px';
        modal.style.display = 'flex';
        modal.style.flexDirection = 'column';
        modal.style.overflow = 'hidden';
        modal.style.boxShadow = '0 14px 38px rgba(0,0,0,0.28)';
        modal.style.boxSizing = 'border-box';
        var markDown = function () {
          boardPointerDown = true;
          if (boardPointerClearTimer) { clearTimeout(boardPointerClearTimer); boardPointerClearTimer = 0; }
        };
        var markUp = function () {
          if (boardPointerClearTimer) clearTimeout(boardPointerClearTimer);
          boardPointerClearTimer = setTimeout(function () {
            boardPointerClearTimer = 0;
            boardPointerDown = false;
          }, 260);
        };
        modal.addEventListener('touchstart', markDown, { passive: true });
        modal.addEventListener('touchend', markUp, { passive: true });
        modal.addEventListener('touchcancel', markUp, { passive: true });
        modal.addEventListener('pointerdown', markDown, { passive: true });
        modal.addEventListener('pointerup', markUp, { passive: true });
        modal.addEventListener('pointercancel', markUp, { passive: true });
        ov.appendChild(modal);
      }
      modal.style.width = isWide ? 'min(980px, calc(100vw - 32px))' : 'calc(100vw - 24px)';
      modal.style.background = dark ? '#1c1c1e' : '#f8f8fa';
      modal.style.border = dark ? '1px solid rgba(255,255,255,0.12)' : '1px solid rgba(0,0,0,0.10)';
      modal.style.color = dark ? '#f2f2f7' : '#1c1c1e';

      var summaryForSig = summary ? { totalCount: summary.totalCount, counts: summary.counts, indicator: summary.indicator, columns: summary.columns } : null;
      var boardForSig = workspaceBoard ? { totalCount: workspaceBoard.totalCount, statuses: workspaceBoard.statuses, columns: workspaceBoard.columns } : null;
      var sig = JSON.stringify(summaryForSig) + '|' + JSON.stringify(boardForSig) + '|' + boardActiveTab + '|' + boardNarrowAgentBucket + '|' + boardNarrowWorkspaceStatusId + '|' + String(boardEditingWorkspaceId || '') + '|' + (isWide ? 'w' : 'n') + '|' + (dark ? 'd' : 'l');
      if (!forceRedraw && modal.getAttribute('data-board-sig') === sig) return;
      modal.setAttribute('data-board-sig', sig);
      modal.textContent = '';

      var header = document.createElement('div');
      header.style.display = 'flex';
      header.style.alignItems = 'center';
      header.style.justifyContent = 'space-between';
      header.style.gap = '10px';
      header.style.padding = '10px 14px';
      header.style.borderBottom = dark ? '1px solid rgba(255,255,255,0.08)' : '1px solid rgba(0,0,0,0.08)';
      header.style.flexShrink = '0';

      var segWrap = document.createElement('div');
      segWrap.id = 'orca-compat-board-tabs';
      segWrap.style.display = 'inline-flex';
      segWrap.style.alignItems = 'center';
      segWrap.style.gap = '4px';
      segWrap.style.padding = '3px';
      segWrap.style.borderRadius = '10px';
      segWrap.style.background = dark ? 'rgba(255,255,255,0.07)' : 'rgba(0,0,0,0.06)';

      function makeHeaderTab(id, tabKey, label, count) {
        var active = boardActiveTab === tabKey;
        var b = document.createElement('button');
        b.type = 'button';
        b.id = id;
        b.setAttribute('role', 'tab');
        b.setAttribute('aria-selected', active ? 'true' : 'false');
        b.style.border = 'none';
        b.style.borderRadius = '8px';
        b.style.padding = '5px 10px';
        b.style.fontSize = '13px';
        b.style.fontWeight = active ? '600' : '500';
        b.style.cursor = 'pointer';
        b.style.display = 'inline-flex';
        b.style.alignItems = 'center';
        b.style.gap = '6px';
        b.style.color = active ? (dark ? '#ffffff' : '#1c1c1e') : (dark ? '#aeaeb2' : '#636366');
        b.style.background = active ? (dark ? 'rgba(255,255,255,0.14)' : '#ffffff') : 'transparent';
        var lbl = document.createElement('span');
        lbl.textContent = label;
        b.appendChild(lbl);
        var pill = document.createElement('span');
        pill.style.fontSize = '11px';
        pill.style.fontWeight = '600';
        pill.style.padding = '1px 6px';
        pill.style.borderRadius = '999px';
        pill.style.fontVariantNumeric = 'tabular-nums';
        pill.style.background = dark ? 'rgba(255,255,255,0.10)' : 'rgba(0,0,0,0.07)';
        pill.textContent = String(count || 0);
        b.appendChild(pill);
        b.addEventListener('click', function (ev) {
          ev.preventDefault();
          ev.stopPropagation();
          boardActiveTab = tabKey;
          boardEditingWorkspaceId = null;
          renderDashboardModal(lastDashboardSummary, lastWorkspaceBoard, true);
        });
        return b;
      }

      segWrap.appendChild(
        makeHeaderTab(
          'orca-compat-board-tab-agents',
          'agents',
          (activeConfig && activeConfig.dashboardAgentsTabLabel) || '智能体',
          summary && summary.totalCount
        )
      );
      segWrap.appendChild(
        makeHeaderTab(
          'orca-compat-board-tab-workspaces',
          'workspaces',
          (activeConfig && activeConfig.dashboardWorkspacesTabLabel) || '工作区板',
          workspaceBoard && workspaceBoard.totalCount
        )
      );
      header.appendChild(segWrap);

      var actions = document.createElement('div');
      actions.style.display = 'flex';
      actions.style.alignItems = 'center';
      actions.style.gap = '6px';

      var refBtn = document.createElement('button');
      refBtn.type = 'button';
      refBtn.id = 'orca-compat-dashboard-refresh';
      refBtn.setAttribute('aria-label', (activeConfig && activeConfig.dashboardRefreshLabel) || '刷新');
      refBtn.style.border = 'none';
      refBtn.style.background = 'transparent';
      refBtn.style.cursor = 'pointer';
      refBtn.style.padding = '5px';
      refBtn.style.display = 'inline-flex';
      refBtn.appendChild(makeRefreshSvg(15, dark ? '#aeaeb2' : '#636366'));
      refBtn.addEventListener('click', function (ev) {
        ev.preventDefault();
        ev.stopPropagation();
        triggerRefreshSpin(refBtn);
        postEvent({ action: 'refreshDashboard' });
      });
      actions.appendChild(refBtn);

      var closeBtn = document.createElement('button');
      closeBtn.type = 'button';
      closeBtn.id = 'orca-compat-dashboard-close';
      closeBtn.setAttribute('aria-label', (activeConfig && activeConfig.dashboardCloseLabel) || '关闭');
      closeBtn.style.border = 'none';
      closeBtn.style.background = 'transparent';
      closeBtn.style.color = dark ? '#aeaeb2' : '#636366';
      closeBtn.style.fontSize = '18px';
      closeBtn.style.lineHeight = '1';
      closeBtn.style.cursor = 'pointer';
      closeBtn.style.padding = '3px 7px';
      closeBtn.textContent = '×';
      closeBtn.addEventListener('click', function (ev) {
        ev.preventDefault();
        ev.stopPropagation();
        closeDashboardModal();
      });
      actions.appendChild(closeBtn);
      header.appendChild(actions);
      modal.appendChild(header);

      if (boardActiveTab === 'workspaces') {
        renderWorkspaceBoardColumns(modal, workspaceBoard, isWide, dark);
      } else {
        renderAgentBoardColumns(modal, summary, isWide, dark);
      }
    }

    function measureBottomControlHeight(row) {
      if (!row || !row.children) return 44;
      for (var i = 0; i < row.children.length; i++) {
        var child = row.children[i];
        if (!child || child.nodeType !== 1) continue;
        if (child.getAttribute('data-orca-compat-quota') === '1') continue;
        if (child.getAttribute('data-orca-compat-hidden-search') === '1') continue;
        if (child.style && child.style.display === 'none') continue;
        var rect = child.getBoundingClientRect ? child.getBoundingClientRect() : null;
        if (rect && rect.height >= 34 && rect.height <= 56) {
          return Math.round(rect.height);
        }
      }
      return 44;
    }

    function syncDashboardButton(bar, controlHeight) {
      if (!bar || !bar.parentElement) return;
      var h = controlHeight || measureBottomControlHeight(bar.parentElement);
      var dark = isDarkTheme();
      var summary = parseJsonSafe(activeConfig && activeConfig.dashboardJson, {
        totalCount: 0,
        counts: { 'needs-you': 0, working: 0, done: 0, idle: 0 },
        indicator: 'none',
        columns: []
      });
      var wsBoard = parseJsonSafe(activeConfig && activeConfig.workspaceBoardJson, {
        totalCount: 0,
        statuses: [],
        columns: []
      });
      lastDashboardSummary = summary;
      lastWorkspaceBoard = wsBoard;

      var btn = document.getElementById('orca-compat-dashboard-btn');
      if (!btn) {
        btn = document.createElement('button');
        btn.type = 'button';
        btn.id = 'orca-compat-dashboard-btn';
        btn.setAttribute('data-orca-compat-quota', '1');
        btn.style.position = 'relative';
        btn.style.flexShrink = '0';
        btn.style.borderRadius = '9999px';
        btn.style.display = 'inline-flex';
        btn.style.alignItems = 'center';
        btn.style.justifyContent = 'center';
        btn.style.cursor = 'pointer';
        btn.style.boxSizing = 'border-box';
        btn.style.padding = '0';
        btn.addEventListener('click', function (ev) {
          ev.preventDefault();
          ev.stopPropagation();
          closeQuotaPopover();
          dashboardModalOpen = !dashboardModalOpen;
          if (dashboardModalOpen) {
            postEvent({ action: 'refreshDashboard' });
          }
          renderDashboardModal(lastDashboardSummary, lastWorkspaceBoard, true);
        });
      }
      btn.style.width = h + 'px';
      btn.style.height = h + 'px';
      btn.setAttribute('aria-label', (activeConfig && activeConfig.dashboardOpenLabel) || '看板（智能体 / 工作区板）');
      btn.style.background = dark ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.045)';
      btn.style.border = dark ? '1px solid rgba(255,255,255,0.10)' : '1px solid rgba(0,0,0,0.09)';

      var indicator = summary && summary.indicator ? String(summary.indicator) : 'none';
      var btnSig = indicator + '|' + (dark ? 'd' : 'l') + '|' + h;
      if (btn.getAttribute('data-dash-sig') !== btnSig) {
        btn.setAttribute('data-dash-sig', btnSig);
        btn.textContent = '';
        btn.appendChild(makeKanbanSvg(19, dark ? '#f2f2f7' : '#1c1c1e'));
        if (indicator !== 'none') {
          var dot = document.createElement('span');
          dot.id = 'orca-compat-dashboard-dot';
          dot.setAttribute('data-indicator', indicator);
          dot.style.position = 'absolute';
          dot.style.top = '6px';
          dot.style.right = '6px';
          dot.style.width = '7px';
          dot.style.height = '7px';
          dot.style.borderRadius = '999px';
          dot.style.background = indicator === 'needs-you' ? '#ff9500' : '#0a84ff';
          dot.style.border = dark ? '1.5px solid #1c1c1e' : '1.5px solid #f2f2f7';
          btn.appendChild(dot);
        }
      }
      if (btn.parentElement !== bar.parentElement || bar.nextSibling !== btn) {
        bar.parentElement.insertBefore(btn, bar.nextSibling);
      }
      hideBottomBarAddButton(bar.parentElement, btn);
      renderDashboardModal(lastDashboardSummary, lastWorkspaceBoard, false);
    }

    function hideBottomBarAddButton(row, boardBtn) {
      if (!row || !boardBtn) return;
      var tail = boardBtn.nextElementSibling;
      while (tail) {
        if (
          tail.nodeType === 1 &&
          tail.getAttribute('data-orca-compat-quota') !== '1' &&
          tail.getAttribute('data-orca-compat-hidden-search') !== '1'
        ) {
          if (tail.getAttribute('data-orca-compat-hidden-bottom-add') !== '1') {
            tail.setAttribute('data-orca-compat-hidden-bottom-add', '1');
          }
          if (tail.style.display !== 'none') {
            tail.style.display = 'none';
          }
        }
        tail = tail.nextElementSibling;
      }
    }

    function syncSidebarQuotaBar() {
      if (!activeConfig || activeConfig.enabled !== '1') return;
      var summary = parseJsonSafe(activeConfig.quotaJson, { providers: [] });
      var existingBar = document.getElementById('orca-compat-quota-bar');
      var hiddenPill = document.querySelector('[data-orca-compat-hidden-search="1"]');
      if (existingBar && existingBar.isConnected && hiddenPill && hiddenPill.isConnected) {
        var hExisting = measureBottomControlHeight(existingBar.parentElement);
        existingBar.style.height = hExisting + 'px';
        if (existingBar.parentElement) {
          existingBar.parentElement.style.alignItems = 'center';
          existingBar.parentElement.style.justifyContent = 'space-between';
          existingBar.parentElement.style.gap = '8px';
        }
        renderQuotaBarContent(existingBar, summary);
        syncDashboardButton(existingBar, hExisting);
        return;
      }

      var found = findSidebarSearchInput();
      if (!found) return;
      found.pill.setAttribute('data-orca-compat-hidden-search', '1');
      found.pill.style.display = 'none';

      var controlHeight = measureBottomControlHeight(found.pill.parentElement);
      var bar = existingBar || document.createElement('div');
      bar.id = 'orca-compat-quota-bar';
      bar.setAttribute('data-orca-compat-quota', '1');
      bar.style.flex = '0 0 auto';
      bar.style.width = '128px';
      bar.style.height = controlHeight + 'px';
      bar.style.borderRadius = '9999px';
      bar.style.padding = '0 8px';
      bar.style.display = 'flex';
      bar.style.alignItems = 'center';
      bar.style.justifyContent = 'center';
      bar.style.overflow = 'hidden';
      bar.style.boxSizing = 'border-box';
      if (found.pill.parentElement) {
        found.pill.parentElement.style.alignItems = 'center';
        found.pill.parentElement.style.justifyContent = 'space-between';
        found.pill.parentElement.style.gap = '8px';
      }
      renderQuotaBarContent(bar, summary);
      found.pill.parentElement.insertBefore(bar, found.pill.nextSibling);
      syncDashboardButton(bar, controlHeight);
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

    function findStockModelPickerButton(composer) {
      if (!composer) return null;
      var btns = composer.querySelectorAll('[role="button"], button');
      for (var i = 0; i < btns.length; i++) {
        var btn = btns[i];
        if (btn.closest('#orca-compat-context-bar')) continue;
        var al = norm(btn.getAttribute('aria-label'));
        if (/^(Model|模型)[,，:\s]/i.test(al)) {
          return btn;
        }
      }
      return null;
    }

    function readDomFallbackModelLabel(composer) {
      var btn = findStockModelPickerButton(composer);
      if (!btn) return null;
      var al = norm(btn.getAttribute('aria-label'));
      var cleaned = al.replace(/^(Model|模型)[,，:\s]+/i, '').split(/[,，]/)[0];
      return cleaned ? norm(cleaned) : null;
    }

    // Build 10 Fix 2: Zero-keyboard-flash Model & Reasoning Effort Picker Sheet
    var modelModalOpen = false;
    var lastContextPayload = null;
    var pendingModelSessionId = '';

    function closeModelModal() {
      if (!modelModalOpen) return false;
      modelModalOpen = false;
      var bd = document.getElementById('orca-compat-model-backdrop');
      if (bd && bd.parentElement) bd.parentElement.removeChild(bd);
      var modal = document.getElementById('orca-compat-model-modal');
      if (modal && modal.parentElement) modal.parentElement.removeChild(modal);
      return true;
    }

    function blurActiveEditorIfFocused() {
      try {
        var ae = document.activeElement;
        if (ae && (ae.tagName === 'TEXTAREA' || ae.tagName === 'INPUT' || ae.getAttribute('contenteditable') === 'true')) {
          if (typeof ae.blur === 'function') ae.blur();
        }
      } catch (_) {}
    }

    function renderModelPickerModal(ctx, forceRedraw) {
      if (!modelModalOpen) {
        var oldBd = document.getElementById('orca-compat-model-backdrop');
        if (oldBd && oldBd.parentElement) oldBd.parentElement.removeChild(oldBd);
        var oldM = document.getElementById('orca-compat-model-modal');
        if (oldM && oldM.parentElement) oldM.parentElement.removeChild(oldM);
        return;
      }
      var dark = isDarkTheme();
      var bd = document.getElementById('orca-compat-model-backdrop');
      if (!bd) {
        bd = document.createElement('div');
        bd.id = 'orca-compat-model-backdrop';
        bd.style.position = 'fixed';
        bd.style.inset = '0';
        bd.style.zIndex = '2147483004';
        bd.style.background = 'rgba(0,0,0,0.34)';
        bd.addEventListener('click', function (ev) {
          ev.preventDefault();
          ev.stopPropagation();
          closeModelModal();
        });
        document.body.appendChild(bd);
      }

      var modal = document.getElementById('orca-compat-model-modal');
      if (!modal) {
        modal = document.createElement('div');
        modal.id = 'orca-compat-model-modal';
        modal.setAttribute('role', 'dialog');
        modal.setAttribute('aria-modal', 'true');
        modal.style.position = 'fixed';
        modal.style.left = '50%';
        modal.style.bottom = '18px';
        modal.style.transform = 'translateX(-50%)';
        modal.style.width = 'min(420px, calc(100vw - 28px))';
        modal.style.maxHeight = 'min(68vh, 520px)';
        modal.style.zIndex = '2147483005';
        modal.style.borderRadius = '18px';
        modal.style.display = 'flex';
        modal.style.flexDirection = 'column';
        modal.style.overflow = 'hidden';
        modal.style.boxShadow = '0 14px 38px rgba(0,0,0,0.32)';
        modal.style.boxSizing = 'border-box';
        document.body.appendChild(modal);
      }
      modal.style.background = dark ? '#1c1c1e' : '#ffffff';
      modal.style.border = dark ? '1px solid rgba(255,255,255,0.12)' : '1px solid rgba(0,0,0,0.10)';
      modal.style.color = dark ? '#f2f2f7' : '#1c1c1e';

      var catalog = ctx && ctx.modelCatalog ? ctx.modelCatalog : null;
      var sessionId = (ctx && ctx.sessionId) ? String(ctx.sessionId) : pendingModelSessionId;
      var sig = JSON.stringify(catalog) + '|' + sessionId + '|' + (dark ? 'd' : 'l');
      if (!forceRedraw && modal.getAttribute('data-model-sig') === sig) return;
      modal.setAttribute('data-model-sig', sig);
      modal.textContent = '';

      var header = document.createElement('div');
      header.style.display = 'flex';
      header.style.alignItems = 'center';
      header.style.justifyContent = 'space-between';
      header.style.padding = '12px 16px';
      header.style.borderBottom = dark ? '1px solid rgba(255,255,255,0.08)' : '1px solid rgba(0,0,0,0.08)';

      var title = document.createElement('span');
      title.style.fontSize = '15px';
      title.style.fontWeight = '600';
      title.textContent = (catalog && catalog.agentLabel) || (activeConfig && activeConfig.switchModelLabel) || '切换模型';
      header.appendChild(title);

      var doneBtn = document.createElement('button');
      doneBtn.type = 'button';
      doneBtn.id = 'orca-compat-model-close';
      doneBtn.style.border = 'none';
      doneBtn.style.background = 'transparent';
      doneBtn.style.color = dark ? '#409cff' : '#007aff';
      doneBtn.style.fontSize = '14px';
      doneBtn.style.fontWeight = '600';
      doneBtn.style.cursor = 'pointer';
      doneBtn.style.padding = '2px 4px';
      doneBtn.textContent = (activeConfig && activeConfig.doneLabel) || '完成';
      doneBtn.addEventListener('click', function (ev) {
        ev.preventDefault();
        ev.stopPropagation();
        closeModelModal();
      });
      header.appendChild(doneBtn);
      modal.appendChild(header);

      var body = document.createElement('div');
      body.style.overflowY = 'auto';
      body.style.padding = '12px 14px 14px 14px';
      body.style.display = 'flex';
      body.style.flexDirection = 'column';
      body.style.gap = '14px';

      var models = (catalog && Array.isArray(catalog.models)) ? catalog.models : [];
      if (models.length === 0) {
        var loading = document.createElement('div');
        loading.style.fontSize = '13px';
        loading.style.opacity = '0.68';
        loading.style.textAlign = 'center';
        loading.style.padding = '18px 0';
        loading.textContent = (ctx && ctx.modelLabel) ? String(ctx.modelLabel) : ((activeConfig && activeConfig.switchModelLabel) || '加载模型中…');
        body.appendChild(loading);
      } else {
        var curModelId = String(catalog.currentModelId || '');
        var curEffortId = String(catalog.currentEffortId || '');
        var activeModel = null;

        var mSec = document.createElement('div');
        mSec.style.display = 'flex';
        mSec.style.flexDirection = 'column';
        mSec.style.gap = '6px';
        var mLbl = document.createElement('div');
        mLbl.style.fontSize = '11.5px';
        mLbl.style.fontWeight = '600';
        mLbl.style.opacity = '0.6';
        mLbl.style.paddingLeft = '4px';
        mLbl.textContent = (activeConfig && activeConfig.modelSectionLabel) || '模型';
        mSec.appendChild(mLbl);

        var mList = document.createElement('div');
        mList.style.borderRadius = '12px';
        mList.style.overflow = 'hidden';
        mList.style.background = dark ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.035)';
        mList.style.border = dark ? '1px solid rgba(255,255,255,0.08)' : '1px solid rgba(0,0,0,0.07)';

        for (var i = 0; i < models.length; i++) {
          (function (m, idx) {
            var isCur = m.id === curModelId;
            if (isCur) activeModel = m;
            var row = document.createElement('button');
            row.type = 'button';
            row.setAttribute('data-orca-model-choice', String(m.id));
            row.style.width = '100%';
            row.style.display = 'flex';
            row.style.alignItems = 'center';
            row.style.justifyContent = 'space-between';
            row.style.gap = '8px';
            row.style.padding = '10px 12px';
            row.style.border = 'none';
            if (idx > 0) {
              row.style.borderTop = dark ? '1px solid rgba(255,255,255,0.07)' : '1px solid rgba(0,0,0,0.07)';
            }
            row.style.background = isCur ? (dark ? 'rgba(10,132,255,0.16)' : 'rgba(0,122,255,0.10)') : 'transparent';
            row.style.color = 'inherit';
            row.style.fontSize = '13.5px';
            row.style.fontWeight = isCur ? '600' : '500';
            row.style.textAlign = 'left';
            row.style.cursor = 'pointer';

            var nameSpan = document.createElement('span');
            nameSpan.textContent = String(m.label || m.id);
            row.appendChild(nameSpan);

            if (isCur) {
              var ck = document.createElement('span');
              ck.style.color = dark ? '#409cff' : '#007aff';
              ck.style.fontWeight = '700';
              ck.textContent = '✓';
              row.appendChild(ck);
            }

            row.addEventListener('click', function (ev) {
              ev.preventDefault();
              ev.stopPropagation();
              if (!isCur && sessionId) {
                catalog.currentModelId = m.id;
                renderModelPickerModal(ctx, true);
                postEvent({ action: 'setSessionOption', sessionId: sessionId, key: 'model', value: String(m.id) });
              }
            });
            mList.appendChild(row);
          })(models[i], i);
        }
        mSec.appendChild(mList);
        body.appendChild(mSec);

        var efforts = (activeModel && Array.isArray(activeModel.efforts)) ? activeModel.efforts : [];
        if (efforts.length > 0) {
          var eSec = document.createElement('div');
          eSec.style.display = 'flex';
          eSec.style.flexDirection = 'column';
          eSec.style.gap = '6px';
          var eLbl = document.createElement('div');
          eLbl.style.fontSize = '11.5px';
          eLbl.style.fontWeight = '600';
          eLbl.style.opacity = '0.6';
          eLbl.style.paddingLeft = '4px';
          eLbl.textContent = (activeConfig && activeConfig.effortSectionLabel) || '推理强度';
          eSec.appendChild(eLbl);

          var eRow = document.createElement('div');
          eRow.style.display = 'flex';
          eRow.style.flexWrap = 'wrap';
          eRow.style.gap = '6px';
          for (var j = 0; j < efforts.length; j++) {
            (function (ef) {
              var isCurEf = curEffortId && ef.id.toLowerCase() === curEffortId.toLowerCase();
              var chip = document.createElement('button');
              chip.type = 'button';
              chip.setAttribute('data-orca-effort-choice', String(ef.id));
              chip.style.padding = '7px 12px';
              chip.style.borderRadius = '999px';
              chip.style.fontSize = '12.5px';
              chip.style.fontWeight = isCurEf ? '600' : '500';
              chip.style.cursor = 'pointer';
              chip.style.color = isCurEf ? (dark ? '#409cff' : '#007aff') : 'inherit';
              chip.style.background = isCurEf ? (dark ? 'rgba(10,132,255,0.18)' : 'rgba(0,122,255,0.12)') : (dark ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.045)');
              chip.style.border = isCurEf ? '1px solid #0a84ff' : (dark ? '1px solid rgba(255,255,255,0.10)' : '1px solid rgba(0,0,0,0.09)');
              chip.textContent = String(ef.label || ef.id);
              chip.addEventListener('click', function (ev) {
                ev.preventDefault();
                ev.stopPropagation();
                if (!isCurEf && sessionId) {
                  catalog.currentEffortId = ef.id;
                  renderModelPickerModal(ctx, true);
                  postEvent({ action: 'setSessionOption', sessionId: sessionId, key: 'effort', value: String(ef.id) });
                }
              });
              eRow.appendChild(chip);
            })(efforts[j]);
          }
          eSec.appendChild(eRow);
          body.appendChild(eSec);
        }
      }
      modal.appendChild(body);
    }

    function openZeroFocusModelPicker(composer, ctx, sessionId) {
      // Never touch or focus `<textarea>`: if user already had a keyboard up, smoothly blur it first.
      blurActiveEditorIfFocused();
      closeQuotaPopover();
      closeDashboardModal();
      var hasCatalog = Boolean(ctx && ctx.modelCatalog && Array.isArray(ctx.modelCatalog.models) && ctx.modelCatalog.models.length > 0);
      if (hasCatalog || sessionId) {
        pendingModelSessionId = sessionId || '';
        modelModalOpen = true;
        renderModelPickerModal(ctx || lastContextPayload, true);
        if (sessionId) {
          postEvent({ action: 'refreshModelOptions', sessionId: sessionId });
        }
        return;
      }
      // Legacy fallback ONLY when stock model picker button is already visibly mounted (zero textarea focus!).
      var btn = findStockModelPickerButton(composer);
      if (btn && isVisibleElement(btn)) {
        btn.click();
      }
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
      lastContextPayload = ctx;
      var pct = ctx && typeof ctx.percentage === 'number' ? ctx.percentage : readDomFallbackContextPercent();
      var canCompact = Boolean(ctx && ctx.canCompact === true) || (pct !== null && (!ctx || ctx.canCompact !== false));
      var modelLabel = (ctx && typeof ctx.modelLabel === 'string' && ctx.modelLabel.trim())
        ? ctx.modelLabel.trim()
        : readDomFallbackModelLabel(composer);
      var hasModelCatalog = Boolean(ctx && ctx.modelCatalog && Array.isArray(ctx.modelCatalog.models) && ctx.modelCatalog.models.length > 0);
      var canSwitchModel = Boolean((ctx && ctx.canSwitchModel === true) || hasModelCatalog || findStockModelPickerButton(composer));
      renderModelPickerModal(ctx, false);
      if ((pct === null || pct === undefined) && !canCompact && !modelLabel) {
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

      var sig = readout + '|' + tint + '|' + (modelLabel || '') + '|' + (canSwitchModel ? '1' : '0') + '|' + (canCompact ? '1' : '0') + '|' + (compacting ? '1' : '0') + '|' + (dark ? 'd' : 'l') + '|' + sessionId;
      if (bar.getAttribute('data-ctx-sig') !== sig) {
        bar.setAttribute('data-ctx-sig', sig);
        bar.textContent = '';

        var left = document.createElement('div');
        left.style.display = 'flex';
        left.style.alignItems = 'center';
        left.style.gap = '5px';
        left.style.minWidth = '0';
        left.style.flex = '1 1 auto';
        left.style.overflow = 'hidden';
        left.appendChild(makeRingSvg(filled, tint));

        var txt = document.createElement('span');
        txt.style.flexShrink = '0';
        txt.style.fontSize = '12px';
        txt.style.fontWeight = '500';
        txt.style.fontVariantNumeric = 'tabular-nums';
        txt.style.color = tint;
        txt.style.whiteSpace = 'nowrap';
        txt.textContent = readout;
        left.appendChild(txt);

        if (modelLabel) {
          var sep = document.createElement('span');
          sep.style.flexShrink = '0';
          sep.style.fontSize = '12px';
          sep.style.color = dark ? '#8e8e93' : '#8e8e93';
          sep.textContent = '·';
          left.appendChild(sep);

          var modelEl = document.createElement(canSwitchModel ? 'button' : 'span');
          modelEl.id = 'orca-compat-context-model';
          if (canSwitchModel) {
            modelEl.type = 'button';
            modelEl.setAttribute('aria-label', ((activeConfig && activeConfig.switchModelLabel) || '切换模型') + ': ' + modelLabel);
            modelEl.style.border = 'none';
            modelEl.style.background = 'transparent';
            modelEl.style.padding = '4px 2px';
            modelEl.style.cursor = 'pointer';
            // Keep touchstart non-prevented so iOS WKWebView still synthesizes `click`, while stopping
            // propagation so touch/pointer events never reach any parent composer focus backdrop.
            var stopBubbleOnly = function (ev) {
              ev.stopPropagation();
            };
            var absorbMouseFocus = function (ev) {
              ev.preventDefault();
              ev.stopPropagation();
            };
            modelEl.addEventListener('touchstart', stopBubbleOnly);
            modelEl.addEventListener('pointerdown', stopBubbleOnly);
            modelEl.addEventListener('mousedown', absorbMouseFocus);
            modelEl.addEventListener('click', function (ev) {
              ev.preventDefault();
              ev.stopPropagation();
              openZeroFocusModelPicker(composer, lastContextPayload, sessionId);
            });
          }
          modelEl.style.display = 'inline-flex';
          modelEl.style.alignItems = 'center';
          modelEl.style.gap = '2px';
          modelEl.style.minWidth = '0';
          modelEl.style.flex = '0 1 auto';
          modelEl.style.overflow = 'hidden';
          modelEl.style.color = dark ? '#e5e5ea' : '#1c1c1e';
          modelEl.style.fontSize = '12px';
          modelEl.style.fontWeight = '500';

          var modelSpan = document.createElement('span');
          modelSpan.style.overflow = 'hidden';
          modelSpan.style.textOverflow = 'ellipsis';
          modelSpan.style.whiteSpace = 'nowrap';
          modelSpan.textContent = modelLabel;
          modelEl.appendChild(modelSpan);

          if (canSwitchModel) {
            var chev = document.createElement('span');
            chev.style.flexShrink = '0';
            chev.style.fontSize = '10px';
            chev.style.opacity = '0.6';
            chev.textContent = '▾';
            modelEl.appendChild(chev);
          }
          left.appendChild(modelEl);
        }
        bar.appendChild(left);

        if (canCompact) {
          var btn = document.createElement('button');
          btn.type = 'button';
          btn.id = 'orca-compat-compact-btn';
          btn.disabled = compacting;
          btn.style.flexShrink = '0';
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
      if (closeModelModal()) {
        return true;
      }
      if (closeDashboardModal()) {
        setTimeout(focusChatComposer, 60);
        return true;
      }
      if (closeQuotaPopover()) {
        setTimeout(focusChatComposer, 60);
        return true;
      }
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
        if (
          btn.closest('#orca-compat-quota-bar') ||
          btn.closest('#orca-compat-dashboard-btn') ||
          btn.closest('#orca-compat-dashboard-modal')
        ) continue;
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
