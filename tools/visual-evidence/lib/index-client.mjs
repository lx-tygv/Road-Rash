// Vanilla ES6 client-side interactivity for the static offline Visual Evidence Workbench.
// IMPORTANT: Never write literal `src="` or `href="` attribute strings here because
// verifyEvidence() scans index.html with /\b(?:src|href)="([^"#][^"]*)"/g.

export const INDEX_CLIENT_JS = `(function(){
  'use strict';

  var selectEl = document.getElementById('release-select');
  var panes = Array.prototype.slice.call(document.querySelectorAll('[data-release-pane]'));
  var releaseMenu = document.getElementById('releaseMenu');
  var releaseTrigger = document.getElementById('releaseTrigger');
  var releasePicker = document.getElementById('releasePicker');
  var releaseOpts = Array.prototype.slice.call(document.querySelectorAll('[data-release-btn]'));
  var activeRelBadge = document.getElementById('activeRelBadge');
  var activeRelCommits = document.getElementById('activeRelCommits');
  var activeRelMeta = document.getElementById('activeRelMeta');
  var activeRelDate = document.getElementById('activeRelDate');
  var activeRelDirty = document.getElementById('activeRelDirty');

  var appShell = document.getElementById('appShell');
  var toggleSidebarBtn = document.getElementById('toggleSidebarBtn');
  var searchInput = document.getElementById('searchInput');
  var quickFilterBox = document.getElementById('quickFilters');
  var filterStatus = document.getElementById('filterStatus');
  var filterStatusText = document.getElementById('filterStatusText');
  var clearFilterBtn = document.getElementById('clearFilterBtn');

  var stageOutlinePanes = Array.prototype.slice.call(document.querySelectorAll('[data-stage-outline-pane]'));
  var seqOutlinePanes = Array.prototype.slice.call(document.querySelectorAll('[data-seq-outline-pane]'));
  var mapOutlinePanes = Array.prototype.slice.call(document.querySelectorAll('[data-map-outline-pane]'));
  var navStagesCount = document.getElementById('navStagesCount');
  var navSeqCount = document.getElementById('navSeqCount');
  var navMapsCount = document.getElementById('navMapsCount');
  var navSectionLinks = Array.prototype.slice.call(document.querySelectorAll('[data-jump]'));
  var navCats = Array.prototype.slice.call(document.querySelectorAll('[data-nav-cat]'));

  var qaTitle = document.getElementById('qaPanelTitle');
  var qaPercent = document.getElementById('qaPercent');
  var qaBarPass = document.getElementById('qaBarPass');
  var qaBarFlag = document.getElementById('qaBarFlag');
  var qaPassCount = document.getElementById('qaPassCount');
  var qaFlagCount = document.getElementById('qaFlagCount');
  var qaPendingCount = document.getElementById('qaPendingCount');
  var exportQaBtn = document.getElementById('exportQaBtn');

  var globalModeGroup = document.getElementById('globalModeGroup');
  var globalExposureBtn = document.getElementById('globalExposureBtn');
  var helpModal = document.getElementById('helpModal');
  var openHelpBtn = document.getElementById('openHelpBtn');
  var closeHelpBtn = document.getElementById('closeHelpBtn');

  var lbModal = document.getElementById('lightboxModal');
  var lbStage = document.getElementById('lbStage');
  var lbZoomLayer = document.getElementById('lbZoomLayer');
  var lbTitle = document.getElementById('lbTitle');
  var lbIndexBadge = document.getElementById('lbIndexBadge');
  var lbZoomBadge = document.getElementById('lbZoomBadge');
  var lbExposureBtn = document.getElementById('lbExposureBtn');
  var lbModeGroup = document.getElementById('lbModeGroup');
  var toastEl = document.getElementById('toast');

  var currentReleaseId = '';
  var activeGlobalMode = 'sbs';
  var globalModeVer = 0;
  var activeQuickFilter = 'all';
  var globalExposure = false;
  var globalExposureVer = 0;

  // ---------- Full Catalog State & Filters ----------
  var catalogState = null;
  try {
    var catStateEl = document.getElementById('veCatalogState');
    if (catStateEl && catStateEl.textContent) catalogState = JSON.parse(catStateEl.textContent);
  } catch (e) { catalogState = null; }
  var catalogSearchInput = document.getElementById('catalogSearchInput');
  var catalogClearBtn = document.getElementById('catalogClearBtn');
  var catalogItems = Array.prototype.slice.call(document.querySelectorAll('[data-catalog-item]'));
  var catalogFilterStatus = document.getElementById('catalogFilterStatus');
  var catalogGroupEls = Array.prototype.slice.call(document.querySelectorAll('.catalog-group'));
  var catalogFilter = { category: 'all', status: 'all' };
  var catalogStatusLabels = { captured: '已捕获', placeholder: '仅占位', uncaptured: '未捕获' };

  function escCatalogAttr(raw) {
    return String(raw == null ? '' : raw).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  function updateCatalogStatusCounts() {
    var counts = { captured: 0, placeholder: 0, uncaptured: 0 };
    catalogItems.forEach(function(li){
      var st = li.getAttribute('data-catalog-status') || 'uncaptured';
      if (counts[st] != null) counts[st]++;
    });
    var allEl = document.querySelector('[data-catalog-status-count="all"]');
    if (allEl) allEl.textContent = String(catalogItems.length);
    Object.keys(counts).forEach(function(k){
      var elCount = document.querySelector('[data-catalog-status-count="' + cssEscape(k) + '"]');
      if (elCount) elCount.textContent = String(counts[k]);
    });
  }

  function applyCatalogStatus(relId) {
    if (!catalogItems.length) return;
    var rid = relId || (catalogState && catalogState.latestReleaseId) || '';
    var cov = (catalogState && catalogState.releases && catalogState.releases[rid]) || {};
    catalogItems.forEach(function(li){
      var id = li.getAttribute('data-catalog-id') || '';
      var mode = li.getAttribute('data-catalog-mode') || 'live';
      var cardId = mode === 'image-only' ? '' : (cov[id] || '');
      var status = mode === 'image-only' ? 'placeholder' : (cardId ? 'captured' : 'uncaptured');
      li.setAttribute('data-catalog-status', status);
      var badge = li.querySelector('[data-catalog-status-badge]');
      if (badge) {
        badge.textContent = catalogStatusLabels[status] || status;
        badge.className = 'cat-status-badge ' + status;
      }
      var slot = li.querySelector('[data-catalog-jump-slot]');
      if (slot) {
        slot.innerHTML = status === 'captured' && cardId
          ? '<button type="button" class="cat-jump-btn" data-catalog-jump="' + escCatalogAttr(cardId) + '">查看卡片 →</button>'
          : '<span class="cat-jump-none">无对应卡片</span>';
      }
    });
    updateCatalogStatusCounts();
    applyCatalogFilters();
  }

  function applyCatalogFilters() {
    if (!catalogItems.length) return;
    var q = (catalogSearchInput ? catalogSearchInput.value : '').trim().toLowerCase();
    var cat = catalogFilter.category;
    var st = catalogFilter.status;
    var shown = 0;
    catalogItems.forEach(function(li){
      var ok = true;
      if (q) {
        // Global search: ignore category/status filters so any catalog ID is reachable.
        var hay = (li.getAttribute('data-catalog-search') || '').toLowerCase();
        ok = hay.indexOf(q) !== -1;
      } else {
        if (cat !== 'all' && li.getAttribute('data-catalog-category') !== cat) ok = false;
        if (ok && st !== 'all' && li.getAttribute('data-catalog-status') !== st) ok = false;
      }
      li.style.display = ok ? '' : 'none';
      li.hidden = !ok;
      if (ok) shown++;
    });
    catalogGroupEls.forEach(function(g){
      var any = Array.prototype.some.call(g.querySelectorAll('[data-catalog-item]'), function(li){ return !li.hidden; });
      g.hidden = !any;
      g.style.display = any ? '' : 'none';
    });
    if (catalogFilterStatus) {
      var rid = currentReleaseId || (catalogState && catalogState.latestReleaseId) || '—';
      var extra = q ? ' · 搜索“' + q + '”跨全部分类/状态' : (cat !== 'all' || st !== 'all' ? ' · 分类/状态筛选中' : '');
      catalogFilterStatus.textContent = '显示 ' + shown + ' / ' + catalogItems.length + ' 条（版本 ' + rid + '）' + extra;
    }
  }

  // ---------- Utility Helpers ----------
  function cssEscape(val) {
    var s = String(val == null ? '' : val);
    if (window.CSS && typeof window.CSS.escape === 'function') return window.CSS.escape(s);
    return s.replace(/["\\\\]/g, '\\\\$&');
  }

  function safeClientUrl(raw) {
    var s = String(raw == null ? '' : raw).trim();
    if (!s || s.indexOf('//') === 0) return '';
    if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(s)) return '';
    return s;
  }

  function getOutlineItemsForRelease(relId, cardId) {
    var escRel = cssEscape(relId);
    var sel = '[data-stage-outline-pane="' + escRel + '"], [data-map-outline-pane="' + escRel + '"]';
    var boxes = document.querySelectorAll(sel);
    var out = [];
    var targetSel = cardId != null ? '[data-outline-card="' + cssEscape(cardId) + '"]' : '[data-outline-card]';
    Array.prototype.forEach.call(boxes, function(box){
      Array.prototype.forEach.call(box.querySelectorAll(targetSel), function(item){
        out.push(item);
      });
    });
    return out;
  }
  function showToast(msg) {
    if (!toastEl) return;
    toastEl.textContent = msg;
    toastEl.classList.add('show');
    clearTimeout(toastEl._timer);
    toastEl._timer = setTimeout(function(){ toastEl.classList.remove('show'); }, 2200);
  }

  function copyText(text, msg) {
    if (!text) return;
    function fallback() {
      var ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.left = '-9999px';
      document.body.appendChild(ta);
      ta.select();
      try { document.execCommand('copy'); showToast(msg || ('已复制: ' + text)); }
      catch (e) { showToast(msg || text); }
      document.body.removeChild(ta);
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function(){
        showToast(msg || ('已复制: ' + text));
      }).catch(fallback);
    } else {
      fallback();
    }
  }

  function getActivePane() {
    for (var i = 0; i < panes.length; i++) {
      if (!panes[i].hidden) return panes[i];
    }
    return panes[0] || null;
  }

  function getPaneCards(pane) {
    if (!pane) return [];
    return Array.prototype.slice.call(pane.querySelectorAll('.diff-card'));
  }

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }

  // ---------- localStorage QA State ----------
  function qaStorageKey(relId) {
    return 'rr_vfx_qa_' + relId;
  }
  function loadQa(relId) {
    try {
      var raw = localStorage.getItem(qaStorageKey(relId));
      return raw ? (JSON.parse(raw) || {}) : {};
    } catch (e) { return {}; }
  }
  function saveQa(relId, map) {
    try { localStorage.setItem(qaStorageKey(relId), JSON.stringify(map)); } catch (e) {}
  }

  function syncQaUI() {
    var pane = getActivePane();
    if (!pane) return;
    var relId = pane.getAttribute('data-release-pane') || '';
    var qa = loadQa(relId);
    var cards = getPaneCards(pane);
    var pass = 0, flag = 0;
    cards.forEach(function(card){
      var cid = card.getAttribute('data-card-id') || '';
      var st = qa[cid] || '';
      card.classList.toggle('qa-pass', st === 'pass');
      card.classList.toggle('qa-flag', st === 'flag');
      var passBtn = card.querySelector('[data-qa="pass"]');
      var flagBtn = card.querySelector('[data-qa="flag"]');
      if (passBtn) passBtn.classList.toggle('active', st === 'pass');
      if (flagBtn) flagBtn.classList.toggle('active', st === 'flag');
      if (st === 'pass') pass++;
      if (st === 'flag') flag++;
    });
    // Sync sidebar outline status dots across stage + map outline panes for active release
    getOutlineItemsForRelease(relId).forEach(function(a){
      var cid = a.getAttribute('data-outline-card') || '';
      var dot = a.querySelector('.status-dot');
      if (dot) dot.className = 'status-dot' + (qa[cid] ? ' ' + qa[cid] : '');
    });
    var total = cards.length;
    var done = pass + flag;
    if (qaTitle) qaTitle.textContent = '本地验收进度 (' + (relId || '—') + ')';
    if (qaPassCount) qaPassCount.textContent = String(pass);
    if (qaFlagCount) qaFlagCount.textContent = String(flag);
    if (qaPendingCount) qaPendingCount.textContent = String(Math.max(0, total - done));
    if (qaPercent) qaPercent.textContent = total ? Math.round((done / total) * 100) + '%' : '0%';
    if (qaBarPass) qaBarPass.style.width = total ? ((pass / total) * 100) + '%' : '0%';
    if (qaBarFlag) qaBarFlag.style.width = total ? ((flag / total) * 100) + '%' : '0%';
  }

  // ---------- Collapsible Sections ----------
  function setSectionCollapsed(sec, collapsed) {
    if (!sec) return;
    sec.classList.toggle('collapsed', collapsed);
    var btn = sec.querySelector('.section-head-btn');
    if (btn) btn.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
  }

  function ensureSectionOpen(target) {
    if (!target) return;
    var sec = target.matches && target.matches('[data-collapsible-section]')
      ? target
      : (target.closest ? target.closest('[data-collapsible-section]') : null);
    if (sec && sec.classList.contains('collapsed')) {
      setSectionCollapsed(sec, false);
    }
  }

  function getActiveSections() {
    var pane = getActivePane();
    var list = pane ? Array.prototype.slice.call(pane.querySelectorAll('[data-collapsible-section]')) : [];
    var rev = document.getElementById('reviews-global');
    if (rev) list.push(rev);
    return list;
  }

  function setNavCatCollapsed(catKey, collapsed) {
    var cat = document.querySelector('[data-nav-cat="' + cssEscape(catKey) + '"]');
    if (!cat) return;
    if (cat.classList.contains('is-empty') && !collapsed) return;
    cat.classList.toggle('collapsed', collapsed);
    var btn = cat.querySelector('.nav-cat-toggle');
    if (btn) btn.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
  }

  function syncNavCatEmpty(catKey, count) {
    var cat = document.querySelector('[data-nav-cat="' + cssEscape(catKey) + '"]');
    if (!cat) return;
    var empty = !(Number(count) > 0);
    cat.classList.toggle('is-empty', empty);
    var btn = cat.querySelector('.nav-cat-toggle');
    if (btn) {
      btn.disabled = empty;
      btn.setAttribute('aria-disabled', empty ? 'true' : 'false');
      if (empty) {
        cat.classList.add('collapsed');
        btn.setAttribute('aria-expanded', 'false');
      } else {
        btn.setAttribute('aria-expanded', cat.classList.contains('collapsed') ? 'false' : 'true');
      }
    }
  }

  document.addEventListener('click', function(ev){
    var catToggle = ev.target.closest ? ev.target.closest('.nav-cat-toggle') : null;
    if (catToggle) {
      if (catToggle.disabled) return;
      var cat = catToggle.closest('[data-nav-cat]');
      if (cat) setNavCatCollapsed(cat.getAttribute('data-nav-cat'), !cat.classList.contains('collapsed'));
      return;
    }
    var headBtn = ev.target.closest ? ev.target.closest('.section-head-btn') : null;
    if (headBtn) {
      var sec = headBtn.closest('[data-collapsible-section]');
      if (sec) setSectionCollapsed(sec, !sec.classList.contains('collapsed'));
      return;
    }
    var sgBtn = ev.target.closest ? ev.target.closest('.nav-subgroup-btn') : null;
    if (sgBtn) {
      var sg = sgBtn.closest('.nav-subgroup');
      if (sg) sg.classList.toggle('collapsed');
      return;
    }
    var copyBtn = ev.target.closest ? ev.target.closest('[data-copy]') : null;
    if (copyBtn) {
      copyText(copyBtn.getAttribute('data-copy'));
      return;
    }
    var qaBtn = ev.target.closest ? ev.target.closest('.diff-card [data-qa]') : null;
    if (qaBtn) {
      var card = qaBtn.closest('.diff-card');
      var pane = card ? card.closest('[data-release-pane]') : null;
      if (!card || !pane) return;
      var relId = pane.getAttribute('data-release-pane');
      var cid = card.getAttribute('data-card-id');
      var val = qaBtn.getAttribute('data-qa');
      var qa = loadQa(relId);
      qa[cid] = qa[cid] === val ? '' : val;
      if (!qa[cid]) delete qa[cid];
      saveQa(relId, qa);
      syncQaUI();
      if (activeQuickFilter === 'flagged') applyFilters();
      return;
    }
  });

  var expandAllBtn = document.getElementById('expandAllSecBtn');
  var collapseAllBtn = document.getElementById('collapseAllSecBtn');
  if (expandAllBtn) expandAllBtn.addEventListener('click', function(){
    getActiveSections().forEach(function(s){ setSectionCollapsed(s, false); });
  });
  if (collapseAllBtn) collapseAllBtn.addEventListener('click', function(){
    getActiveSections().forEach(function(s){ setSectionCollapsed(s, true); });
  });

  // ---------- Dynamic Quick Filter Pills ----------
  function rebuildQuickFilters(pane) {
    if (!quickFilterBox || !pane) return;
    var cards = getPaneCards(pane);
    var nsCount = Object.create(null);
    cards.forEach(function(c){
      var ns = c.getAttribute('data-ns') || '';
      if (ns) nsCount[ns] = (nsCount[ns] || 0) + 1;
    });
    var topNs = Object.keys(nsCount).sort(function(a, b){
      return nsCount[b] - nsCount[a] || a.localeCompare(b);
    }).slice(0, 6);

    quickFilterBox.innerHTML = '';
    var items = [{ key: 'all', label: '全部' }];
    items.push({ key: 'fresh', label: '新增/重拍' });
    items.push({ key: 'flagged', label: '告警/待修' });
    topNs.forEach(function(ns){
      items.push({ key: 'ns:' + ns, label: ns.replace(/^fx\./, '') });
    });

    var stillValid = items.some(function(it){ return it.key === activeQuickFilter; });
    if (!stillValid) activeQuickFilter = 'all';

    items.forEach(function(it){
      var b = el('button', 'filter-pill' + (it.key === activeQuickFilter ? ' active' : ''), it.label);
      b.type = 'button';
      b.setAttribute('data-filter', it.key);
      b.addEventListener('click', function(){
        activeQuickFilter = it.key;
        Array.prototype.forEach.call(quickFilterBox.querySelectorAll('.filter-pill'), function(p){
          p.classList.toggle('active', p === b);
        });
        applyFilters();
      });
      quickFilterBox.appendChild(b);
    });
  }

  function applyFilters() {
    var pane = getActivePane();
    if (!pane) return;
    var relId = pane.getAttribute('data-release-pane') || '';
    var qa = loadQa(relId);
    var q = (searchInput ? searchInput.value : '').trim().toLowerCase();
    var hasFilter = Boolean(q || activeQuickFilter !== 'all');
    var cards = getPaneCards(pane);
    var shown = 0;

    var stageMatched = false;
    var mapMatched = false;

    cards.forEach(function(card){
      var hay = (card.getAttribute('data-search') || '').toLowerCase();
      var cid = card.getAttribute('data-card-id') || '';
      var ns = card.getAttribute('data-ns') || '';
      var ok = !q || hay.indexOf(q) !== -1;
      if (ok && activeQuickFilter !== 'all') {
        if (activeQuickFilter === 'flagged') {
          ok = qa[cid] === 'flag' || card.getAttribute('data-has-warning') === 'true';
        } else if (activeQuickFilter === 'fresh') {
          ok = card.getAttribute('data-is-fresh') === 'true';
        } else if (activeQuickFilter.indexOf('ns:') === 0) {
          ok = ns === activeQuickFilter.slice(3);
        }
      }
      card.style.display = ok ? '' : 'none';
      if (ok) {
        shown++;
        if (hasFilter) {
          ensureSectionOpen(card);
          var sec = card.closest('[data-section]');
          var secKey = sec ? sec.getAttribute('data-section') : '';
          if (secKey === 'stages') stageMatched = true;
          else if (secKey === 'maps') mapMatched = true;
        }
      }
      getOutlineItemsForRelease(relId, cid).forEach(function(outline){
        outline.classList.toggle('filtered-out', !ok);
        if (ok && hasFilter) {
          var sg = outline.closest('.nav-subgroup');
          if (sg && sg.classList.contains('collapsed')) sg.classList.remove('collapsed');
        }
      });
    });

    // Sync sequence outline filtering when searching by keyword
    var seqMatched = false;
    var activeSeqOutline = document.querySelector('[data-seq-outline-pane="' + cssEscape(relId) + '"]');
    if (activeSeqOutline) {
      Array.prototype.forEach.call(activeSeqOutline.querySelectorAll('[data-outline-seq]'), function(link){
        var sh = (link.getAttribute('data-seq-search') || '').toLowerCase();
        var sOk = !q || sh.indexOf(q) !== -1;
        link.classList.toggle('filtered-out', Boolean(q) && !sOk);
        if (q && sOk) seqMatched = true;
      });
    }

    if (hasFilter) {
      if (stageMatched) setNavCatCollapsed('stages', false);
      if (seqMatched) setNavCatCollapsed('sequences', false);
      if (mapMatched) setNavCatCollapsed('maps', false);
    }

    // Hide empty batch groups while filtering
    Array.prototype.forEach.call(pane.querySelectorAll('.batch-group'), function(bg){
      var anyVisible = Array.prototype.some.call(bg.querySelectorAll('.diff-card'), function(c){
        return c.style.display !== 'none';
      });
      bg.hidden = hasFilter && !anyVisible;
    });

    if (filterStatus && filterStatusText) {
      filterStatus.hidden = !hasFilter;
      filterStatusText.textContent = '匹配 ' + shown + ' / ' + cards.length + ' 张卡片';
    }
  }

  if (searchInput) searchInput.addEventListener('input', applyFilters);
  if (clearFilterBtn) clearFilterBtn.addEventListener('click', function(){
    if (searchInput) searchInput.value = '';
    activeQuickFilter = 'all';
    rebuildQuickFilters(getActivePane());
    applyFilters();
  });

  // ---------- Full Catalog Filters ----------
  if (catalogSearchInput) catalogSearchInput.addEventListener('input', applyCatalogFilters);
  if (catalogClearBtn) catalogClearBtn.addEventListener('click', function(){
    if (catalogSearchInput) catalogSearchInput.value = '';
    catalogFilter.category = 'all';
    catalogFilter.status = 'all';
    Array.prototype.forEach.call(document.querySelectorAll('[data-catalog-cat-filter]'), function(b){
      b.classList.toggle('active', b.getAttribute('data-catalog-cat-filter') === 'all');
    });
    Array.prototype.forEach.call(document.querySelectorAll('[data-catalog-status-filter]'), function(b){
      b.classList.toggle('active', b.getAttribute('data-catalog-status-filter') === 'all');
    });
    applyCatalogFilters();
  });
  Array.prototype.forEach.call(document.querySelectorAll('[data-catalog-cat-filter]'), function(btn){
    btn.addEventListener('click', function(){
      catalogFilter.category = btn.getAttribute('data-catalog-cat-filter') || 'all';
      Array.prototype.forEach.call(document.querySelectorAll('[data-catalog-cat-filter]'), function(b){
        b.classList.toggle('active', b === btn);
      });
      applyCatalogFilters();
    });
  });
  Array.prototype.forEach.call(document.querySelectorAll('[data-catalog-status-filter]'), function(btn){
    btn.addEventListener('click', function(){
      catalogFilter.status = btn.getAttribute('data-catalog-status-filter') || 'all';
      Array.prototype.forEach.call(document.querySelectorAll('[data-catalog-status-filter]'), function(b){
        b.classList.toggle('active', b === btn);
      });
      applyCatalogFilters();
    });
  });

  // ---------- Jump & Highlight Helper ----------
  function jumpToTarget(targetEl) {
    if (!targetEl) return;
    ensureSectionOpen(targetEl);
    targetEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
    if (targetEl.classList.contains('diff-card')) {
      targetEl.style.display = '';
      targetEl.classList.remove('highlight-pulse');
      void targetEl.offsetWidth;
      targetEl.classList.add('highlight-pulse');
      setTimeout(function(){ targetEl.classList.remove('highlight-pulse'); }, 1500);
    }
  }

  function setActiveNavCategory(key) {
    navSectionLinks.forEach(function(l){
      var on = l.getAttribute('data-jump') === key;
      l.classList.toggle('active', on);
      var row = l.closest('.nav-cat-row');
      if (row) row.classList.toggle('active', on);
    });
  }

  navSectionLinks.forEach(function(a){
    a.addEventListener('click', function(ev){
      var key = a.getAttribute('data-jump');
      var target = null;
      if (key === 'reviews') {
        target = document.getElementById('reviews-global');
      } else if (key === 'catalog') {
        target = document.getElementById('catalog-section');
      } else {
        var pane = getActivePane();
        target = pane ? pane.querySelector('[data-section="' + key + '"]') : null;
      }
      if (target) {
        ev.preventDefault();
        setActiveNavCategory(key);
        jumpToTarget(target);
      }
    });
  });

  document.addEventListener('click', function(ev){
    var catJump = ev.target.closest ? ev.target.closest('[data-catalog-jump]') : null;
    if (catJump) {
      var catCardId = catJump.getAttribute('data-catalog-jump');
      var paneC = getActivePane();
      if (paneC && catCardId) {
        var catCard = paneC.querySelector('[data-card-id="' + cssEscape(catCardId) + '"]');
        if (catCard) {
          ev.preventDefault();
          jumpToTarget(catCard);
        }
      }
      return;
    }
    var link = ev.target.closest ? ev.target.closest('[data-jump-card]') : null;
    if (link) {
      var targetId = link.getAttribute('data-jump-card');
      var pane = getActivePane();
      if (!pane || !targetId) return;
      var card = pane.querySelector('[data-card-id="' + cssEscape(targetId) + '"]');
      if (card) {
        ev.preventDefault();
        jumpToTarget(card);
      }
      return;
    }
    var seqLink = ev.target.closest ? ev.target.closest('[data-jump-seq]') : null;
    if (seqLink) {
      var seqId = seqLink.getAttribute('data-jump-seq');
      var paneS = getActivePane();
      if (!paneS || !seqId) return;
      var seqCard = paneS.querySelector('[data-seq-card="' + cssEscape(seqId) + '"]');
      if (seqCard) {
        ev.preventDefault();
        setActiveNavCategory('sequences');
        ensureSectionOpen(seqCard);
        seqCard.scrollIntoView({ behavior: 'smooth', block: 'start' });
        seqCard.classList.remove('highlight-pulse');
        void seqCard.offsetWidth;
        seqCard.classList.add('highlight-pulse');
        setTimeout(function(){ seqCard.classList.remove('highlight-pulse'); }, 1500);
      }
      return;
    }
    var revLink = ev.target.closest ? ev.target.closest('[data-jump-review]') : null;
    if (revLink) {
      var revKey = revLink.getAttribute('data-jump-review');
      var revSec = document.getElementById('reviews-global');
      if (revSec && revKey) {
        ev.preventDefault();
        activateReviewTab(revKey);
        setActiveNavCategory('reviews');
        jumpToTarget(revSec);
      }
    }
  });

  // ---------- Scrollspy ----------
  var scrollTimer = null;
  function updateScrollspy() {
    var pane = getActivePane();
    if (!pane) return;
    var offset = 120;
    var candidates = [
      { key: 'stages', el: pane.querySelector('[data-section="stages"]') },
      { key: 'sequences', el: pane.querySelector('[data-section="sequences"]') },
      { key: 'maps', el: pane.querySelector('[data-section="maps"]') },
      { key: 'catalog', el: document.getElementById('catalog-section') },
      { key: 'reviews', el: document.getElementById('reviews-global') }
    ].filter(function(c){ return c.el; });
    var activeKey = candidates.length ? candidates[0].key : 'stages';
    var atBottom = (window.innerHeight + window.scrollY) >= (document.documentElement.scrollHeight - 4);
    if (atBottom && candidates.length) {
      activeKey = candidates[candidates.length - 1].key;
    } else {
      for (var i = 0; i < candidates.length; i++) {
        var rect = candidates[i].el.getBoundingClientRect();
        if (rect.top <= offset) activeKey = candidates[i].key;
      }
    }
    setActiveNavCategory(activeKey);
  }
  window.addEventListener('scroll', function(){
    if (scrollTimer) return;
    scrollTimer = setTimeout(function(){ scrollTimer = null; updateScrollspy(); }, 80);
  }, { passive: true });

  // ---------- Interactive Comparison Views (Lazy DOM Builders) ----------
  function getCardAssets(card) {
    return {
      before: safeClientUrl(card.getAttribute('data-before-file') || ''),
      after: safeClientUrl(card.getAttribute('data-after-file') || ''),
      beforeLabel: card.getAttribute('data-before-label') || 'BEFORE',
      afterLabel: card.getAttribute('data-after-label') || 'AFTER'
    };
  }

  function makeBadge(cls, text) {
    return el('span', 'frame-badge mono ' + cls, text);
  }

  function wireSlider(slider) {
    var clip = slider.querySelector('.slider-before-clip');
    var divider = slider.querySelector('.slider-divider');
    var pct = 50;
    function apply(next) {
      pct = Math.max(0, Math.min(100, next));
      if (clip) clip.style.clipPath = 'inset(0 ' + (100 - pct) + '% 0 0)';
      if (divider) divider.style.left = pct + '%';
      slider.setAttribute('aria-valuenow', String(Math.round(pct)));
    }
    function updateFromClientX(clientX) {
      var rect = slider.getBoundingClientRect();
      if (!rect.width) return;
      apply(((clientX - rect.left) / rect.width) * 100);
    }
    var dragging = false;
    slider.addEventListener('pointerdown', function(e){
      e.stopPropagation();
      dragging = true;
      if (slider.setPointerCapture) try { slider.setPointerCapture(e.pointerId); } catch (err) {}
      updateFromClientX(e.clientX);
    });
    slider.addEventListener('pointermove', function(e){
      if (!dragging) return;
      e.stopPropagation();
      updateFromClientX(e.clientX);
    });
    function endDrag() { dragging = false; }
    slider.addEventListener('pointerup', endDrag);
    slider.addEventListener('pointercancel', endDrag);
    slider.addEventListener('keydown', function(e){
      var step = e.shiftKey ? 10 : 2;
      if (e.key === 'ArrowLeft') { e.preventDefault(); e.stopPropagation(); apply(pct - step); }
      else if (e.key === 'ArrowRight') { e.preventDefault(); e.stopPropagation(); apply(pct + step); }
    });
  }

  function buildInteractivePane(mode, assets) {
    if (!assets.before && !assets.after) {
      var empty = el('div', 'single-side-notice');
      empty.appendChild(el('span', 'muted', '无可用截图'));
      return empty;
    }
    if (!assets.before || !assets.after) {
      var single = el('div', 'single-side-notice');
      var onlyImg = document.createElement('img');
      onlyImg.src = assets.after || assets.before;
      onlyImg.alt = assets.after ? assets.afterLabel : assets.beforeLabel;
      single.appendChild(onlyImg);
      single.appendChild(makeBadge(assets.after ? 'after' : 'before', (assets.after ? assets.afterLabel : assets.beforeLabel) + '（仅单侧画面）'));
      return single;
    }

    if (mode === 'slider') {
      var sl = el('div', 'view-pane view-slider active');
      sl.setAttribute('data-view', 'slider');
      sl.setAttribute('role', 'slider');
      sl.setAttribute('aria-label', '卷帘对比滑块');
      sl.setAttribute('aria-valuemin', '0');
      sl.setAttribute('aria-valuemax', '100');
      sl.setAttribute('aria-valuenow', '50');
      sl.tabIndex = 0;
      var imgAfter = document.createElement('img');
      imgAfter.src = assets.after;
      imgAfter.alt = assets.afterLabel;
      var clip = el('div', 'slider-before-clip');
      var imgBefore = document.createElement('img');
      imgBefore.src = assets.before;
      imgBefore.alt = assets.beforeLabel;
      clip.appendChild(imgBefore);
      var divider = el('div', 'slider-divider');
      divider.appendChild(el('div', 'slider-handle', '⇄'));
      sl.appendChild(imgAfter);
      sl.appendChild(clip);
      sl.appendChild(divider);
      sl.appendChild(makeBadge('before', 'BEFORE'));
      sl.appendChild(makeBadge('after slider-badge-right', 'AFTER'));
      wireSlider(sl);
      return sl;
    }

    if (mode === 'blink') {
      var bl = el('div', 'view-pane view-blink active');
      bl.setAttribute('data-view', 'blink');
      bl.setAttribute('role', 'region');
      bl.setAttribute('aria-label', 'A/B 瞬切对比视图，按住空格键瞬切 BEFORE');
      bl.tabIndex = 0;
      var ba = document.createElement('img');
      ba.className = 'img-after';
      ba.src = assets.after;
      ba.alt = assets.afterLabel;
      var bb = document.createElement('img');
      bb.className = 'img-before';
      bb.src = assets.before;
      bb.alt = assets.beforeLabel;
      var badge = makeBadge('after blink-state-badge', '当前: AFTER');
      var hud = el('div', 'stage-hud');
      hud.appendChild(el('span', '', '按住鼠标或 Space 瞬切 BEFORE'));
      var toggleBtn = el('button', 'seg-btn', '切换 A/B');
      toggleBtn.type = 'button';
      var onionBtn = el('button', 'seg-btn blink-onion-btn', '50% 叠影');
      onionBtn.type = 'button';
      hud.appendChild(toggleBtn);
      hud.appendChild(onionBtn);
      bl.appendChild(ba);
      bl.appendChild(bb);
      bl.appendChild(badge);
      bl.appendChild(hud);

      var latchedBefore = false;
      function syncBlinkLabel(isBefore) {
        if (bl.classList.contains('onion')) {
          badge.textContent = '当前: 50% 叠影 (Onion)';
          badge.className = 'frame-badge mono after blink-state-badge';
        } else {
          badge.textContent = isBefore ? '当前: BEFORE' : '当前: AFTER';
          badge.className = 'frame-badge mono ' + (isBefore ? 'before' : 'after') + ' blink-state-badge';
        }
      }
      function showBefore(on) {
        if (bl.classList.contains('onion')) return;
        bl.classList.toggle('show-before', on);
        syncBlinkLabel(on);
      }
      function restoreBlink() {
        showBefore(latchedBefore);
      }
      bl._setBlinkTemp = showBefore;
      bl._restoreBlink = restoreBlink;

      bl.addEventListener('pointerdown', function(e){
        if (e.target === toggleBtn || e.target === onionBtn) return;
        bl.focus({ preventScroll: true });
        showBefore(true);
      });
      bl.addEventListener('pointerup', restoreBlink);
      bl.addEventListener('pointercancel', restoreBlink);
      bl.addEventListener('pointerleave', restoreBlink);
      bl.addEventListener('keydown', function(e){
        if (e.code === 'Space' && (!lbModal || !lbModal.classList.contains('open'))) {
          if (e.target === toggleBtn || e.target === onionBtn) return;
          e.preventDefault();
          e.stopPropagation();
          showBefore(true);
        }
      });
      bl.addEventListener('keyup', function(e){
        if (e.code === 'Space' && (!lbModal || !lbModal.classList.contains('open'))) {
          e.preventDefault();
          e.stopPropagation();
          restoreBlink();
        }
      });
      bl.addEventListener('blur', restoreBlink);
      toggleBtn.addEventListener('click', function(e){
        e.stopPropagation();
        bl.classList.remove('onion');
        onionBtn.classList.remove('active');
        latchedBefore = !latchedBefore;
        toggleBtn.classList.toggle('active', latchedBefore);
        showBefore(latchedBefore);
      });
      onionBtn.addEventListener('click', function(e){
        e.stopPropagation();
        var on = bl.classList.toggle('onion');
        onionBtn.classList.toggle('active', on);
        if (on) {
          bl.classList.remove('show-before');
          latchedBefore = false;
          toggleBtn.classList.remove('active');
        }
        syncBlinkLabel(latchedBefore);
      });
      return bl;
    }

    if (mode === 'diff') {
      var df = el('div', 'view-pane view-diff active');
      df.setAttribute('data-view', 'diff');
      var inner = el('div', 'diff-inner');
      var db = document.createElement('img');
      db.className = 'img-before';
      db.src = assets.before;
      db.alt = assets.beforeLabel;
      var da = document.createElement('img');
      da.className = 'img-after';
      da.src = assets.after;
      da.alt = assets.afterLabel;
      inner.appendChild(db);
      inner.appendChild(da);
      df.appendChild(inner);
      df.appendChild(makeBadge('after', 'PIXEL DIFF（黑=无变化 · 亮=差异区）'));
      var dhud = el('div', 'stage-hud');
      var presetBtns = [];
      var gainSlider = document.createElement('input');
      gainSlider.type = 'range';
      gainSlider.min = '1';
      gainSlider.max = '6';
      gainSlider.step = '0.1';
      gainSlider.value = '1';
      gainSlider.className = 'diff-gain-slider';
      gainSlider.setAttribute('aria-label', '像素差值增益滑块');
      var gainVal = el('span', 'diff-gain-val mono', '1.0×');

      function applyGain(val) {
        var g = Math.max(1, Math.min(6, Number(val) || 1));
        gainSlider.value = String(g);
        gainVal.textContent = g.toFixed(1) + '×';
        inner.style.filter = g > 1.001
          ? ('brightness(' + (1 + (g - 1) * 1.15).toFixed(2) + ') contrast(' + (1 + (g - 1) * 0.35).toFixed(2) + ')')
          : '';
        presetBtns.forEach(function(item){
          item.btn.classList.toggle('active', Math.abs(item.val - g) < 0.05);
        });
      }

      [1, 2, 4].forEach(function(g){
        var gb = el('button', 'seg-btn' + (g === 1 ? ' active' : ''), '×' + g);
        gb.type = 'button';
        gb.addEventListener('click', function(e){
          e.stopPropagation();
          applyGain(g);
        });
        presetBtns.push({ val: g, btn: gb });
        dhud.appendChild(gb);
      });
      var sliderWrap = el('div', 'diff-gain-wrap');
      gainSlider.addEventListener('pointerdown', function(e){ e.stopPropagation(); });
      gainSlider.addEventListener('input', function(e){
        e.stopPropagation();
        applyGain(gainSlider.value);
      });
      sliderWrap.appendChild(gainSlider);
      sliderWrap.appendChild(gainVal);
      dhud.appendChild(sliderWrap);
      df.appendChild(dhud);
      return df;
    }

    return null;
  }

  function buildSbsPane(assets, allowLightbox) {
    var sbs = el('div', 'view-pane view-sbs active');
    sbs.setAttribute('data-view', 'sbs');
    [
      { key: 'before', file: assets.before, label: assets.beforeLabel },
      { key: 'after', file: assets.after, label: assets.afterLabel }
    ].forEach(function(side){
      var fig = el('figure', 'frame-box' + (side.file ? '' : ' empty'));
      if (allowLightbox && side.file) fig.setAttribute('data-open-lb', '');
      if (side.file) {
        var img = document.createElement('img');
        img.src = side.file;
        img.alt = side.label;
        fig.appendChild(img);
        var ch = el('div', 'crosshair');
        ch.appendChild(el('div', 'crosshair-x'));
        ch.appendChild(el('div', 'crosshair-y'));
        fig.appendChild(ch);
      } else {
        fig.appendChild(el('div', 'frame-missing', '无' + (side.key === 'before' ? '上一版' : '当前版') + '画面（新增条目或未变更）'));
      }
      fig.appendChild(makeBadge(side.key, side.label));
      if (allowLightbox && side.file) fig.appendChild(el('span', 'frame-sub-badge mono', '点击全屏检视'));
      sbs.appendChild(fig);
    });
    wireCrosshair(sbs);
    return sbs;
  }

  function wireCrosshair(sbsEl) {
    var boxes = Array.prototype.slice.call(sbsEl.querySelectorAll('.frame-box'));
    if (boxes.length < 2) return;
    boxes.forEach(function(box){
      box.addEventListener('pointermove', function(e){
        var rect = box.getBoundingClientRect();
        if (!rect.width || !rect.height) return;
        var px = Math.max(0, Math.min(100, ((e.clientX - rect.left) / rect.width) * 100));
        var py = Math.max(0, Math.min(100, ((e.clientY - rect.top) / rect.height) * 100));
        boxes.forEach(function(other){
          var ch = other.querySelector('.crosshair');
          if (!ch) return;
          other.classList.add('show-crosshair');
          var cx = ch.querySelector('.crosshair-x');
          var cy = ch.querySelector('.crosshair-y');
          if (cx) cx.style.left = px + '%';
          if (cy) cy.style.top = py + '%';
        });
      });
      box.addEventListener('pointerleave', function(){
        boxes.forEach(function(other){ other.classList.remove('show-crosshair'); });
      });
    });
  }

  function setCardMode(card, mode) {
    var wrap = card.querySelector('.stage-wrap');
    if (!wrap) return;
    card.setAttribute('data-mode', mode);
    Array.prototype.forEach.call(card.querySelectorAll('.card-mode-group .seg-btn'), function(b){
      b.classList.toggle('active', b.getAttribute('data-mode') === mode);
    });
    var sbs = wrap.querySelector('.view-sbs');
    var dyn = wrap.querySelector('[data-dynamic-view]');
    if (mode === 'sbs') {
      if (sbs) sbs.classList.add('active');
      if (dyn) { dyn.remove(); }
      return;
    }
    if (sbs) sbs.classList.remove('active');
    if (dyn) dyn.remove();
    var built = buildInteractivePane(mode, getCardAssets(card));
    if (built) {
      built.setAttribute('data-dynamic-view', mode);
      wrap.appendChild(built);
    }
  }

  // Wire static SBS crosshairs + card toolbars
  Array.prototype.forEach.call(document.querySelectorAll('.diff-card'), function(card){
    var sbs = card.querySelector('.view-sbs');
    if (sbs) wireCrosshair(sbs);
    Array.prototype.forEach.call(card.querySelectorAll('.card-mode-group .seg-btn'), function(btn){
      btn.addEventListener('click', function(){
        setCardMode(card, btn.getAttribute('data-mode'));
      });
    });
    var expBtn = card.querySelector('.card-exposure-btn');
    if (expBtn) {
      expBtn.addEventListener('click', function(){
        var wrap = card.querySelector('.stage-wrap');
        if (!wrap) return;
        var on = wrap.classList.toggle('boost-exposure');
        expBtn.classList.toggle('active', on);
      });
    }
    var lbBtn = card.querySelector('.card-lightbox-btn');
    if (lbBtn) lbBtn.addEventListener('click', function(){ openLightbox(card); });
    Array.prototype.forEach.call(card.querySelectorAll('[data-open-lb]'), function(fig){
      fig.addEventListener('click', function(){ openLightbox(card); });
    });
  });

  // Global view mode switcher (synced across all releases via version token)
  function syncPaneMode(pane) {
    if (!pane) return;
    var pv = Number(pane.getAttribute('data-mode-ver') || '0');
    if (pv === globalModeVer) return;
    getPaneCards(pane).forEach(function(c){ setCardMode(c, activeGlobalMode); });
    pane.setAttribute('data-mode-ver', String(globalModeVer));
  }

  function syncPaneExposure(pane) {
    if (!pane) return;
    var pv = Number(pane.getAttribute('data-exp-ver') || '0');
    if (pv === globalExposureVer) return;
    getPaneCards(pane).forEach(function(c){
      var w = c.querySelector('.stage-wrap');
      var b = c.querySelector('.card-exposure-btn');
      if (w) w.classList.toggle('boost-exposure', globalExposure);
      if (b) b.classList.toggle('active', globalExposure);
    });
    pane.setAttribute('data-exp-ver', String(globalExposureVer));
  }

  if (globalModeGroup) {
    Array.prototype.forEach.call(globalModeGroup.querySelectorAll('[data-global-mode]'), function(btn){
      btn.addEventListener('click', function(){
        activeGlobalMode = btn.getAttribute('data-global-mode');
        globalModeVer += 1;
        Array.prototype.forEach.call(globalModeGroup.querySelectorAll('[data-global-mode]'), function(b){
          b.classList.toggle('active', b === btn);
        });
        syncPaneMode(getActivePane());
      });
    });
  }

  // Global exposure boost (synced across all releases via version token)
  if (globalExposureBtn) {
    globalExposureBtn.addEventListener('click', function(){
      globalExposure = !globalExposure;
      globalExposureVer += 1;
      globalExposureBtn.classList.toggle('active', globalExposure);
      syncPaneExposure(getActivePane());
    });
  }

  // ---------- Release Switcher ----------
  function showRelease(id) {
    var target = panes.filter(function(p){ return p.getAttribute('data-release-pane') === id; })[0] || panes[0];
    if (!target) return;
    var rid = target.getAttribute('data-release-pane');
    currentReleaseId = rid;
    panes.forEach(function(p){ p.hidden = (p !== target); });
    if (selectEl) selectEl.value = rid;

    var activeBtn = null;
    releaseOpts.forEach(function(b){
      var on = b.getAttribute('data-release-btn') === rid;
      b.classList.toggle('active', on);
      if (on) activeBtn = b;
    });

    if (activeBtn) {
      if (activeRelBadge) activeRelBadge.textContent = rid;
      if (activeRelCommits) activeRelCommits.textContent = activeBtn.getAttribute('data-commits') || '?';
      if (activeRelMeta) activeRelMeta.textContent = activeBtn.getAttribute('data-scope-label') || '';
      if (activeRelDate) activeRelDate.textContent = activeBtn.getAttribute('data-date') || '';
      var isDirty = activeBtn.getAttribute('data-dirty') === 'true';
      if (activeRelDirty) activeRelDirty.style.display = isDirty ? '' : 'none';
    }

    stageOutlinePanes.forEach(function(op){
      op.hidden = (op.getAttribute('data-stage-outline-pane') !== rid);
    });
    seqOutlinePanes.forEach(function(op){
      op.hidden = (op.getAttribute('data-seq-outline-pane') !== rid);
    });
    mapOutlinePanes.forEach(function(op){
      op.hidden = (op.getAttribute('data-map-outline-pane') !== rid);
    });
    var stCnt = target.getAttribute('data-stage-count') || '0';
    var sqCnt = target.getAttribute('data-seq-count') || '0';
    var mpCnt = target.getAttribute('data-map-count') || '0';
    if (navStagesCount) navStagesCount.textContent = stCnt;
    if (navSeqCount) navSeqCount.textContent = sqCnt;
    if (navMapsCount) navMapsCount.textContent = mpCnt;
    syncNavCatEmpty('stages', stCnt);
    syncNavCatEmpty('sequences', sqCnt);
    syncNavCatEmpty('maps', mpCnt);

    syncPaneMode(target);
    syncPaneExposure(target);

    rebuildQuickFilters(target);
    applyFilters();
    applyCatalogStatus(rid);
    syncQaUI();
    updateScrollspy();

    try {
      var u = new URL(location.href);
      if (u.protocol === 'http:' || u.protocol === 'https:') {
        u.searchParams.set('release', rid);
        history.replaceState(null, '', u);
      }
    } catch (e) {}
  }

  if (selectEl) selectEl.addEventListener('change', function(){ showRelease(selectEl.value); });
  if (releaseTrigger && releaseMenu) {
    releaseTrigger.addEventListener('click', function(){
      var open = releaseMenu.classList.toggle('open');
      releaseTrigger.setAttribute('aria-expanded', open ? 'true' : 'false');
    });
  }
  releaseOpts.forEach(function(b){
    b.addEventListener('click', function(){
      var rid = b.getAttribute('data-release-btn');
      showRelease(rid);
      if (releaseMenu) releaseMenu.classList.remove('open');
      if (releaseTrigger) releaseTrigger.setAttribute('aria-expanded', 'false');
      showToast('已切换至版本 ' + rid);
    });
  });
  document.addEventListener('click', function(e){
    if (releasePicker && releaseMenu && !releasePicker.contains(e.target)) {
      releaseMenu.classList.remove('open');
      if (releaseTrigger) releaseTrigger.setAttribute('aria-expanded', 'false');
    }
  });

  // Brief details collapsible toggles (per release pane)
  document.addEventListener('click', function(ev){
    var btn = ev.target.closest ? ev.target.closest('[data-brief-toggle]') : null;
    if (!btn) return;
    var box = btn.parentElement.querySelector('.brief-details');
    if (!box) return;
    var open = box.classList.toggle('open');
    btn.setAttribute('aria-expanded', open ? 'true' : 'false');
    var lbl = btn.querySelector('.brief-toggle-lbl');
    if (lbl) lbl.textContent = open ? '收起 ▴' : '展开 ▾';
  });

  // Sidebar collapse
  if (toggleSidebarBtn && appShell) {
    toggleSidebarBtn.addEventListener('click', function(){
      appShell.classList.toggle('sidebar-collapsed');
    });
  }

  // Export QA summary as Markdown
  if (exportQaBtn) {
    exportQaBtn.addEventListener('click', function(){
      var pane = getActivePane();
      if (!pane) return;
      var relId = pane.getAttribute('data-release-pane') || '';
      var qa = loadQa(relId);
      var lines = ['# VFX 视觉验收摘要 (' + relId + ')', ''];
      getPaneCards(pane).forEach(function(c){
        var id = c.getAttribute('data-card-id') || '';
        var st = qa[id] === 'pass' ? '[PASS]' : (qa[id] === 'flag' ? '[NEEDS FIX]' : '[PENDING]');
        lines.push('- ' + st + ' \`' + id + '\`');
      });
      copyText(lines.join('\\n'), '已复制 ' + relId + ' 审阅摘要 (Markdown)');
    });
  }

  // ---------- Reviews Tabs ----------
  var reviewTabs = Array.prototype.slice.call(document.querySelectorAll('.review-tab'));
  var reviewPanes = Array.prototype.slice.call(document.querySelectorAll('.review-pane'));
  var reviewShaEl = document.getElementById('reviewSha');
  function activateReviewTab(key) {
    var activeTab = null;
    reviewTabs.forEach(function(t){
      var on = t.getAttribute('data-review-tab') === key;
      t.classList.toggle('active', on);
      if (on) activeTab = t;
    });
    reviewPanes.forEach(function(p){
      p.classList.toggle('active', p.getAttribute('data-review-pane') === key);
    });
    if (reviewShaEl && activeTab) reviewShaEl.textContent = activeTab.getAttribute('data-sha-short') || '';
  }
  reviewTabs.forEach(function(tab){
    tab.addEventListener('click', function(){
      activateReviewTab(tab.getAttribute('data-review-tab'));
    });
  });

  // ---------- Help Modal ----------
  function openHelp() { if (helpModal) helpModal.classList.add('open'); }
  function closeHelp() { if (helpModal) helpModal.classList.remove('open'); }
  if (openHelpBtn) openHelpBtn.addEventListener('click', openHelp);
  if (closeHelpBtn) closeHelpBtn.addEventListener('click', closeHelp);
  if (helpModal) helpModal.addEventListener('click', function(e){ if (e.target === helpModal) closeHelp(); });

  // ---------- Fullscreen Lightbox ----------
  var lbCards = [];
  var lbIndex = 0;
  var lbMode = 'slider';
  var lbScale = 1, lbTx = 0, lbTy = 0;
  var lbExposure = false;
  var lbPanning = false, lbPanStartX = 0, lbPanStartY = 0, lbPanBaseX = 0, lbPanBaseY = 0;

  function updateLbTransform() {
    if (lbZoomLayer) {
      lbZoomLayer.style.transform = 'translate(' + lbTx + 'px, ' + lbTy + 'px) scale(' + lbScale + ')';
      lbZoomLayer.classList.toggle('boost-exposure', lbExposure);
    }
    if (lbZoomBadge) lbZoomBadge.textContent = Math.round(lbScale * 100) + '%';
    if (lbStage) lbStage.classList.toggle('can-pan', lbScale > 1.01);
  }

  function collectVisibleLightboxCards() {
    var pane = getActivePane();
    var all = getPaneCards(pane).filter(function(c){
      return c.style.display !== 'none' && (c.getAttribute('data-before-file') || c.getAttribute('data-after-file'));
    });
    return all.length ? all : getPaneCards(pane);
  }

  function renderLightbox() {
    if (!lbCards.length || !lbZoomLayer) return;
    var card = lbCards[lbIndex];
    var assets = getCardAssets(card);
    if (lbTitle) lbTitle.textContent = card.getAttribute('data-card-id') || '';
    if (lbIndexBadge) lbIndexBadge.textContent = (lbIndex + 1) + ' / ' + lbCards.length;
    lbZoomLayer.innerHTML = '';
    var inner = el('div', 'lb-frame-inner');
    var view = lbMode === 'sbs' ? buildSbsPane(assets, false) : buildInteractivePane(lbMode, assets);
    if (view) inner.appendChild(view);
    lbZoomLayer.appendChild(inner);
    if (lbModeGroup) {
      Array.prototype.forEach.call(lbModeGroup.querySelectorAll('[data-lb-mode]'), function(b){
        b.classList.toggle('active', b.getAttribute('data-lb-mode') === lbMode);
      });
    }
    lbScale = 1; lbTx = 0; lbTy = 0;
    updateLbTransform();
  }

  function openLightbox(card) {
    if (!lbModal) return;
    lbCards = collectVisibleLightboxCards();
    var idx = lbCards.indexOf(card);
    if (idx === -1) {
      lbCards = getPaneCards(getActivePane());
      idx = Math.max(0, lbCards.indexOf(card));
    }
    lbIndex = idx;
    var cardMode = card.getAttribute('data-mode') || 'sbs';
    lbMode = (cardMode === 'sbs' || cardMode === 'slider' || cardMode === 'blink' || cardMode === 'diff') ? cardMode : 'slider';
    lbExposure = globalExposure || (card.querySelector('.stage-wrap.boost-exposure') !== null);
    if (lbExposureBtn) lbExposureBtn.classList.toggle('active', lbExposure);
    lbModal.classList.add('open');
    document.body.classList.add('lb-open');
    renderLightbox();
  }

  function closeLightbox() {
    if (lbModal) lbModal.classList.remove('open');
    document.body.classList.remove('lb-open');
    lbPanning = false;
  }

  var closeLbBtn = document.getElementById('closeLightboxBtn');
  var lbPrevBtn = document.getElementById('lbPrev');
  var lbNextBtn = document.getElementById('lbNext');
  var lbResetZoomBtn = document.getElementById('lbResetZoom');
  if (closeLbBtn) closeLbBtn.addEventListener('click', closeLightbox);
  if (lbPrevBtn) lbPrevBtn.addEventListener('click', function(){
    if (!lbCards.length) return;
    lbIndex = (lbIndex - 1 + lbCards.length) % lbCards.length;
    renderLightbox();
  });
  if (lbNextBtn) lbNextBtn.addEventListener('click', function(){
    if (!lbCards.length) return;
    lbIndex = (lbIndex + 1) % lbCards.length;
    renderLightbox();
  });
  if (lbResetZoomBtn) lbResetZoomBtn.addEventListener('click', function(){
    lbScale = 1; lbTx = 0; lbTy = 0; updateLbTransform();
  });
  if (lbExposureBtn) lbExposureBtn.addEventListener('click', function(){
    lbExposure = !lbExposure;
    lbExposureBtn.classList.toggle('active', lbExposure);
    updateLbTransform();
  });
  if (lbModeGroup) {
    Array.prototype.forEach.call(lbModeGroup.querySelectorAll('[data-lb-mode]'), function(btn){
      btn.addEventListener('click', function(){
        lbMode = btn.getAttribute('data-lb-mode');
        renderLightbox();
      });
    });
  }
  if (lbModal) lbModal.addEventListener('click', function(e){
    if (e.target === lbModal) closeLightbox();
  });
  if (lbStage) {
    lbStage.addEventListener('wheel', function(e){
      e.preventDefault();
      var next = Math.max(1, Math.min(4, lbScale + (e.deltaY < 0 ? 0.25 : -0.25)));
      lbScale = next;
      if (lbScale <= 1) { lbTx = 0; lbTy = 0; }
      updateLbTransform();
    }, { passive: false });
    lbStage.addEventListener('pointerdown', function(e){
      if (lbScale <= 1.01) return;
      if (e.target.closest && e.target.closest('.view-slider, .stage-hud, button')) return;
      lbPanning = true;
      lbPanStartX = e.clientX;
      lbPanStartY = e.clientY;
      lbPanBaseX = lbTx;
      lbPanBaseY = lbTy;
      lbStage.classList.add('panning');
      if (lbStage.setPointerCapture) try { lbStage.setPointerCapture(e.pointerId); } catch (err) {}
    });
    lbStage.addEventListener('pointermove', function(e){
      if (!lbPanning) return;
      lbTx = lbPanBaseX + (e.clientX - lbPanStartX);
      lbTy = lbPanBaseY + (e.clientY - lbPanStartY);
      updateLbTransform();
    });
    function endPan() {
      lbPanning = false;
      lbStage.classList.remove('panning');
    }
    lbStage.addEventListener('pointerup', endPan);
    lbStage.addEventListener('pointercancel', endPan);
  }

  // ---------- Global Keyboard Shortcuts ----------
  document.addEventListener('keydown', function(e){
    var inInput = document.activeElement && (document.activeElement.tagName === 'INPUT' || document.activeElement.tagName === 'TEXTAREA' || document.activeElement.tagName === 'SELECT');
    if (e.key === '/' && !inInput && (!lbModal || !lbModal.classList.contains('open'))) {
      e.preventDefault();
      if (searchInput) {
        if (appShell && appShell.classList.contains('sidebar-collapsed')) appShell.classList.remove('sidebar-collapsed');
        searchInput.focus();
      }
      return;
    }
    if (e.key === 'Escape') {
      if (lbModal && lbModal.classList.contains('open')) closeLightbox();
      if (helpModal && helpModal.classList.contains('open')) closeHelp();
      if (releaseMenu && releaseMenu.classList.contains('open')) {
        releaseMenu.classList.remove('open');
        if (releaseTrigger) releaseTrigger.setAttribute('aria-expanded', 'false');
      }
      return;
    }
    if (!lbModal || !lbModal.classList.contains('open')) return;
    if (e.key === 'ArrowRight' && lbCards.length) {
      lbIndex = (lbIndex + 1) % lbCards.length;
      renderLightbox();
    } else if (e.key === 'ArrowLeft' && lbCards.length) {
      lbIndex = (lbIndex - 1 + lbCards.length) % lbCards.length;
      renderLightbox();
    } else if (e.key === '1' || e.key === '2' || e.key === '3' || e.key === '4') {
      lbMode = ['sbs', 'slider', 'blink', 'diff'][Number(e.key) - 1];
      renderLightbox();
    } else if (e.code === 'Space') {
      e.preventDefault();
      var blink = lbZoomLayer.querySelector('.view-blink');
      if (blink && typeof blink._setBlinkTemp === 'function') {
        blink._setBlinkTemp(true);
      }
    }
  });
  document.addEventListener('keyup', function(e){
    if (e.code === 'Space' && lbModal && lbModal.classList.contains('open')) {
      var blink = lbZoomLayer.querySelector('.view-blink');
      if (blink && typeof blink._restoreBlink === 'function') {
        blink._restoreBlink();
      }
    }
  });
  window.addEventListener('blur', function(){
    if (lbModal && lbModal.classList.contains('open')) {
      var blink = lbZoomLayer.querySelector('.view-blink');
      if (blink && typeof blink._restoreBlink === 'function') {
        blink._restoreBlink();
      }
    }
  });

  // ---------- Boot ----------
  var params = new URLSearchParams(location.search);
  var initId = params.get('release') || (selectEl ? selectEl.value : '');
  if (initId) showRelease(initId);
  else if (panes.length) showRelease(panes[panes.length - 1].getAttribute('data-release-pane'));
  else applyCatalogStatus(catalogState ? catalogState.latestReleaseId : '');
  applyCatalogFilters();
})();`;
