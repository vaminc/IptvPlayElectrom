(function () {
  if (window.__iptvTvSupport) return;
  window.__iptvTvSupport = true;
  document.documentElement.classList.add('iptv-tv-mode');
  // A grade virtualizada de Filmes/Séries lê o número de colunas do CSS.
  window.dispatchEvent(new Event('resize'));

  var FOCUSABLE_SELECTOR =
    'a[href],button:not([disabled]),input:not([disabled]):not([type="hidden"]),' +
    'select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"]),video[controls]';
  var editingSearch = null;

  function canHoldFocus(el) {
    if (!el || el === document.body || el === document.documentElement) return false;
    if (typeof el.matches !== 'function') return false;
    try {
      return el.matches(FOCUSABLE_SELECTOR);
    } catch (error) {
      return false;
    }
  }

  function chooseContent() {
    return document.querySelector(
      '.channel-row.is-active,.channel-row,.poster-card.is-active,.poster-card'
    );
  }

  function chooseOverlayControl() {
    var overlay = document.querySelector('.full-player');
    if (!overlay) return null;
    return overlay.querySelector('.player-controls button.tv-playpause')
      || overlay.querySelector('.player-controls button[aria-label="Pausar"]')
      || overlay.querySelector('.player-controls button[aria-label="Reproduzir"]')
      || overlay.querySelector('.player-close')
      || overlay.querySelector('.player-controls button');
  }

  function chooseDetailPrimary() {
    var button = document.querySelector('.library-detail .detail-actions .btn-primary');
    if (button && !button.disabled) return button;
    return null;
  }

  function chooseDetailBack() {
    return document.querySelector('.library-detail .detail-back');
  }

  function focusElement(el) {
    if (!el) return false;
    try {
      el.focus({ preventScroll: false });
    } catch (error) {
      try { el.focus(); } catch (ignored) {}
    }
    return document.activeElement === el;
  }

  function isVisible(el) {
    if (!el || typeof el.getBoundingClientRect !== 'function') return false;
    var rect = el.getBoundingClientRect();
    return rect.width > 1 && rect.height > 1;
  }

  function isTabbable(el) {
    if (!canHoldFocus(el)) return false;
    if (el.disabled) return false;
    if (typeof el.tabIndex === 'number' && el.tabIndex < 0) return false;
    if (!isVisible(el)) return false;
    try {
      if (el.closest('.login-form, .full-player')) return false;
    } catch (error) {}
    return true;
  }

  function markSearchFields() {
    var searches = document.querySelectorAll('input[type="search"]');
    for (var i = 0; i < searches.length; i++) {
      var search = searches[i];
      if (search === editingSearch) continue;
      try {
        if (search.closest('.login-form')) continue;
      } catch (error) {}
      if (!search.readOnly) search.readOnly = true;
    }
    if (editingSearch && !document.contains(editingSearch)) editingSearch = null;
  }

  // O foco chega ao buscador sem abrir o teclado; OK transforma o campo em editável.
  function startEditingSearch(input) {
    if (!input || !input.readOnly) return;
    try { input.blur(); } catch (error) {}
    input.readOnly = false;
    editingSearch = input;
    focusElement(input);
  }

  // Navegação geométrica simples, usada só para sair dos campos de busca.
  function nearestInDirection(from, direction) {
    var base = from.getBoundingClientRect();
    var nodes = document.querySelectorAll(FOCUSABLE_SELECTOR);
    var best = null;
    var bestScore = 0;
    for (var i = 0; i < nodes.length; i++) {
      var el = nodes[i];
      if (el === from || !isTabbable(el)) continue;
      var rect = el.getBoundingClientRect();
      var primary = 0;
      var perp = 0;
      if (direction === 'down') {
        if (rect.top < base.bottom - 2) continue;
        primary = rect.top - base.bottom;
        perp = Math.max(0, base.left - rect.right, rect.left - base.right);
      } else if (direction === 'up') {
        if (rect.bottom > base.top + 2) continue;
        primary = base.top - rect.bottom;
        perp = Math.max(0, base.left - rect.right, rect.left - base.right);
      } else if (direction === 'right') {
        if (rect.left < base.right - 2) continue;
        primary = rect.left - base.right;
        perp = Math.max(0, base.top - rect.bottom, rect.top - base.bottom);
      } else {
        if (rect.right > base.left + 2) continue;
        primary = base.left - rect.right;
        perp = Math.max(0, base.top - rect.bottom, rect.top - base.bottom);
      }
      var score = primary + perp * 3;
      if (!best || score < bestScore) {
        best = el;
        bestScore = score;
      }
    }
    return best;
  }

  function activeNavTab() {
    var tab = document.querySelector('.nav-tab.is-active');
    return tab && isVisible(tab) ? tab : null;
  }

  // Regras do D-pad no modo TV. Fora destes casos, a navegação espacial nativa
  // do Chromium continua cuidando do movimento do foco.
  function handleTvArrow(event, direction) {
    var active = document.activeElement;
    if (!active || active === document.body) return;
    if (document.querySelector('.full-player') || document.querySelector('.login-form')) return;

    var sidebar = document.querySelector('.live-browser > .sidebar');
    var catalog = document.querySelector('.live-browser > .catalog');
    var catCollapse = sidebar && sidebar.querySelector('.panel-collapse');
    var catSearch = sidebar && sidebar.querySelector('.panel-header input[type="search"]');
    var catFirst = sidebar && sidebar.querySelector('.category-item');
    var chSearch = catalog && catalog.querySelector('.panel-header input[type="search"]');
    var chCollapse = catalog && catalog.querySelector('.panel-collapse');
    var refresh = catalog && catalog.querySelector('.live-subheader button[aria-label="Atualizar"]');
    var chFirst = catalog && catalog.querySelector('.channel-row');
    var tab = activeNavTab();

    var isSearch = false;
    try {
      isSearch = active.matches('input[type="search"]');
    } catch (error) {}
    if (isSearch && !active.readOnly) {
      var value = active.value || '';
      var start = active.selectionStart;
      var end = active.selectionEnd;
      if (start === null || start === undefined) {
        start = value.length;
        end = value.length;
      }
      // Em edição, as setas horizontais movem o cursor; nas bordas, saem do campo.
      if (direction === 'left' && !(start === 0 && end === 0)) return;
      if (direction === 'right' && !(start === value.length && end === value.length)) return;
    }

    var role = '';
    if (active === catCollapse) role = 'cat-collapse';
    else if (active === catSearch) role = 'cat-search';
    else if (active === chSearch) role = 'ch-search';
    else if (active === chCollapse) role = 'ch-collapse';
    else if (refresh && active === refresh) role = 'refresh';
    else if (catalog && active.matches && active.matches('.channel-row')) role = 'ch-row';
    else if (sidebar && active.matches && active.matches('.category-item')) role = 'cat-item';
    else if (isSearch) role = 'search';

    var target = null;
    if (role === 'cat-collapse') {
      if (direction === 'right') target = catSearch || chSearch || chCollapse;
      else if (direction === 'down') target = catFirst;
      else if (direction === 'up') target = tab;
    } else if (role === 'cat-search') {
      if (direction === 'left') target = catCollapse;
      else if (direction === 'right') target = chSearch || chCollapse;
      else if (direction === 'down') target = catFirst;
      else if (direction === 'up') target = tab;
    } else if (role === 'ch-search') {
      if (direction === 'left') target = catSearch || catCollapse;
      else if (direction === 'right') target = chCollapse;
      else if (direction === 'down') target = chFirst;
      else if (direction === 'up') target = tab;
    } else if (role === 'ch-collapse') {
      if (direction === 'left') target = chSearch;
      else if (direction === 'right') target = refresh;
      else if (direction === 'down') target = chFirst;
      else if (direction === 'up') target = tab;
    } else if (role === 'refresh') {
      if (direction === 'up' || direction === 'left') target = chCollapse;
      else if (direction === 'down') target = chFirst;
    } else if (role === 'ch-row') {
      if (direction === 'up') target = chSearch;
    } else if (role === 'cat-item') {
      if (direction === 'up') target = catSearch || catCollapse;
    } else if (role === 'search') {
      if (direction === 'up') target = tab;
      else target = nearestInDirection(active, direction);
    }

    if (!target) return;
    event.preventDefault();
    focusElement(target);
  }

  function handleKeyDown(event) {
    if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.key === 'Enter') {
      var current = document.activeElement;
      if (current && current.matches && current.matches('input[type="search"]') && current.readOnly) {
        event.preventDefault();
        startEditingSearch(current);
      }
      return;
    }
    var direction = '';
    if (event.key === 'ArrowUp') direction = 'up';
    else if (event.key === 'ArrowDown') direction = 'down';
    else if (event.key === 'ArrowLeft') direction = 'left';
    else if (event.key === 'ArrowRight') direction = 'right';
    if (!direction) return;
    handleTvArrow(event, direction);
  }
  document.addEventListener('keydown', handleKeyDown);

  var overlayWasOpen = false;
  var detailWasOpen = false;
  var pendingDetailFocus = false;
  var pendingTabFocus = false;
  var pendingTabText = '';
  var tabFocusTimer = 0;
  var pendingPanelSelector = '';

  function queueTabFocus(tab) {
    var text = (tab.textContent || '').trim();
    window.clearTimeout(tabFocusTimer);
    tabFocusTimer = window.setTimeout(function () {
      pendingTabText = text;
      pendingTabFocus = true;
      reconcile();
    }, 350);
  }

  function reconcile() {
    markSearchFields();
    if (document.querySelector('.login-form')) return;

    var active = document.activeElement;
    var overlay = document.querySelector('.full-player');
    if (overlay) {
      if (!active || !overlay.contains(active)) {
        focusElement(chooseOverlayControl());
      }
      overlayWasOpen = true;
      detailWasOpen = !!document.querySelector('.library-detail');
      pendingDetailFocus = false;
      return;
    }

    if (overlayWasOpen) {
      overlayWasOpen = false;
      if (!canHoldFocus(active)) {
        focusElement(chooseDetailPrimary() || chooseDetailBack() || chooseContent());
      }
      return;
    }

    var detail = document.querySelector('.library-detail');
    if (detail) {
      if (!detailWasOpen) {
        detailWasOpen = true;
        pendingDetailFocus = true;
      }
      if (pendingDetailFocus) {
        var primary = chooseDetailPrimary();
        if (primary) {
          focusElement(primary);
          pendingDetailFocus = false;
        }
      } else if (!active || !detail.contains(active)) {
        focusElement(chooseDetailPrimary() || chooseDetailBack());
      }
      return;
    }
    detailWasOpen = false;
    pendingDetailFocus = false;

    if (pendingPanelSelector) {
      var panel = document.querySelector(pendingPanelSelector);
      var panelToggle = panel && panel.querySelector('.panel-collapse');
      if (panelToggle) {
        pendingPanelSelector = '';
        if (panelToggle !== document.activeElement) focusElement(panelToggle);
      }
      return;
    }

    if (pendingTabFocus) {
      var activeTab = document.querySelector('.nav-tab.is-active');
      if (activeTab && (activeTab.textContent || '').trim() === pendingTabText) {
        var target = chooseContent();
        if (target) {
          pendingTabFocus = false;
          pendingTabText = '';
          focusElement(target);
        }
      }
      return;
    }

    if (!canHoldFocus(active)) focusElement(chooseContent());
  }

  var scheduled = false;
  function schedule() {
    if (scheduled) return;
    scheduled = true;
    window.requestAnimationFrame(function () {
      scheduled = false;
      reconcile();
    });
  }

  var observer = new MutationObserver(schedule);
  observer.observe(document.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['disabled']
  });

  document.addEventListener('click', function (event) {
    var target = event.target;
    if (!target || !target.closest) return;
    var searchField = target.closest('input[type="search"]');
    if (searchField && searchField.readOnly) startEditingSearch(searchField);
    var tab = target.closest('.nav-tab');
    if (tab && !tab.classList.contains('is-active')) {
      queueTabFocus(tab);
    }
    if (target.closest('.library-detail .detail-back')) {
      detailWasOpen = false;
      pendingDetailFocus = false;
    }
    var toggle = target.closest('.panel-collapse');
    if (toggle && !toggle.closest('.login-form')) {
      var host = toggle.closest('.live-browser > .sidebar, .live-browser > .catalog, .library-sidebar');
      if (host) {
        pendingPanelSelector = host.matches('.library-sidebar')
          ? '.library-sidebar'
          : host.matches('.sidebar')
            ? '.live-browser > .sidebar'
            : '.live-browser > .catalog';
      }
    }
  }, true);

  function markFocus(target) {
    var previous = document.querySelectorAll('.tv-focus-ring');
    for (var i = 0; i < previous.length; i++) {
      if (previous[i] !== target) previous[i].classList.remove('tv-focus-ring');
    }
    if (target && target.classList) target.classList.add('tv-focus-ring');
  }
  document.addEventListener('focusin', function (event) { markFocus(event.target); }, true);
  document.addEventListener('focusout', function (event) {
    if (event.target && event.target.classList) event.target.classList.remove('tv-focus-ring');
    if (event.target && event.target === editingSearch) {
      editingSearch.readOnly = true;
      editingSearch = null;
    }
  }, true);

  markSearchFields();
  setTimeout(reconcile, 400);
  setTimeout(reconcile, 1500);
})();
