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
        strip.style.gap = '10px';
        strip.style.padding = '0 4px 0 8px';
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
          emptySpan.style.fontSize = '12px';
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
            var tag = hl && hl.windowTag ? String(hl.windowTag) : (hl && hl.label ? String(hl.label) : '');
            var pctColor = headlineToneColor(pct, dark);

            var chip = document.createElement('span');
            chip.setAttribute('data-orca-quota-provider', String(p.id || ''));
            chip.style.display = 'inline-flex';
            chip.style.alignItems = 'center';
            chip.style.gap = '4px';
            chip.style.flexShrink = '0';
            chip.style.whiteSpace = 'nowrap';
            chip.appendChild(makeProviderSvg(p.id, 14, dark));

            var metric = document.createElement('span');
            metric.style.fontVariantNumeric = 'tabular-nums';
            metric.style.fontSize = '12.5px';
            metric.style.fontWeight = '600';
            metric.style.color = pctColor;
            metric.textContent = String(pct);
            var unit = document.createElement('span');
            unit.style.fontSize = '10.5px';
            unit.style.opacity = '0.72';
            unit.textContent = '%';
            metric.appendChild(unit);
            if (tag) {
              var tagEl = document.createElement('span');
              tagEl.style.fontSize = '11.5px';
              tagEl.style.fontWeight = '500';
              tagEl.style.color = dark ? '#8e8e93' : '#636366';
              tagEl.textContent = ' ' + tag;
              metric.appendChild(tagEl);
            }
            chip.appendChild(metric);
            strip.appendChild(chip);
          }
        }
        bar.appendChild(strip);

        var refreshBtn = document.createElement('button');
        refreshBtn.type = 'button';
        refreshBtn.id = 'orca-compat-quota-refresh-btn';
        refreshBtn.setAttribute('aria-label', (activeConfig && activeConfig.quotaRefreshLabel) || '刷新配额');
        refreshBtn.style.width = '28px';
        refreshBtn.style.height = '28px';
        refreshBtn.style.flexShrink = '0';
        refreshBtn.style.border = 'none';
        refreshBtn.style.borderRadius = '999px';
        refreshBtn.style.background = 'transparent';
        refreshBtn.style.display = 'inline-flex';
        refreshBtn.style.alignItems = 'center';
        refreshBtn.style.justifyContent = 'center';
        refreshBtn.style.cursor = 'pointer';
        refreshBtn.appendChild(makeRefreshSvg(13, dark ? '#8e8e93' : '#636366'));
        refreshBtn.addEventListener('click', function (ev) {
          ev.preventDefault();
          ev.stopPropagation();
          triggerRefreshSpin(refreshBtn);
          postEvent({ action: 'refreshQuota' });
        });
        bar.appendChild(refreshBtn);
      }
      renderQuotaPopover(lastQuotaSummary);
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

      var bar = existingBar || document.createElement('div');
      bar.id = 'orca-compat-quota-bar';
      bar.setAttribute('data-orca-compat-quota', '1');
      bar.style.flex = '1 1 auto';
      bar.style.minWidth = '0';
      bar.style.height = '40px';
      bar.style.borderRadius = '999px';
      bar.style.padding = '0 4px 0 4px';
      bar.style.display = 'flex';
      bar.style.alignItems = 'center';
      bar.style.gap = '2px';
      bar.style.overflow = 'hidden';
      bar.style.boxSizing = 'border-box';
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

    function openStockModelPicker(composer) {
      var btn = findStockModelPickerButton(composer);
      if (btn && isVisibleElement(btn)) {
        btn.click();
        return;
      }
      // If composer is collapsed so the model pill is hidden, focus composer first so it expands, then click.
      focusChatComposer();
      setTimeout(function () {
        var c = document.querySelector('[data-testid="native-chat-composer"]') || composer;
        var target = findStockModelPickerButton(c);
        if (target) {
          target.click();
        }
      }, 140);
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
      var modelLabel = (ctx && typeof ctx.modelLabel === 'string' && ctx.modelLabel.trim())
        ? ctx.modelLabel.trim()
        : readDomFallbackModelLabel(composer);
      var canSwitchModel = Boolean((ctx && ctx.canSwitchModel === true) || findStockModelPickerButton(composer));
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
            modelEl.style.padding = '0';
            modelEl.style.cursor = 'pointer';
            modelEl.addEventListener('click', function (ev) {
              ev.preventDefault();
              ev.stopPropagation();
              openStockModelPicker(composer);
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
