// Road Rash Workbench — SPA controller (zero dependencies, ES module).
// Renders the read-only workbench over the local HTTP API and runs live previews via recipe.js.

import {
  PreviewSession,
  loadPreviewPrefs,
  PREVIEW_STYLES,
  PREVIEW_POST_MODES,
  PREVIEW_STYLE_LABELS,
  PREVIEW_POST_MODE_LABELS,
} from '/preview-controller.js';

// ---------------------------------------------------------------------------
// Constants & small helpers
// ---------------------------------------------------------------------------

const THEME_KEY = 'workbench.theme';
const LAYER_ORDER = ['post', 'fx', 'cosmetic', 'env', 'ui'];
const LAYER_LABELS = {
  post: '后处理与镜头',
  fx: '粒子与战斗反馈',
  cosmetic: '换装特效',
  env: '地图环境与材质',
  ui: 'UI / 屏幕反馈',
};
const VIEW_NAMES = ['overview', 'catalog', 'history', 'changelog'];

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

// Parse already-escaped HTML fragments into live nodes (all dynamic values go through esc()).
function setHtml(el, html) {
  if (!el) return;
  const range = document.createRange();
  range.selectNodeContents(el);
  const fragment = range.createContextualFragment(html == null ? '' : String(html));
  el.replaceChildren(fragment);
}

function esc(value) {
  return String(value == null ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function errorMessage(err) {
  if (err == null) return '未知错误';
  if (typeof err === 'string') return err;
  return err.message ? String(err.message) : String(err);
}

function shortHash(value) {
  if (value == null || value === '') return '—';
  const s = String(value);
  if (s.startsWith('sha256:')) return 'sha256:' + s.slice(7, 15);
  if (s.length > 12) return s.slice(0, 8);
  return s;
}

function shortRev(value) {
  if (value == null || value === '') return '—';
  const s = String(value);
  return s.length > 12 ? s.slice(0, 7) : s;
}

function asText(value) {
  if (value == null) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

function countOf(value) {
  if (Array.isArray(value)) return value.length;
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  return '—';
}

function numOr0(value) {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

function entryLayer(id) {
  const s = String(id || '');
  if (s.startsWith('post.')) return 'post';
  if (s.startsWith('fx.')) return 'fx';
  if (s.startsWith('cos.')) return 'cosmetic';
  if (s.startsWith('env.')) return 'env';
  if (s.startsWith('ui.')) return 'ui';
  return '';
}

function errorBoxHtml(title, message, action) {
  const btn = action ? `<button type="button" class="btn" data-action="${esc(action)}">重试</button>` : '';
  return `<div class="error-box"><div class="error-title">${esc(title)}</div><div class="error-msg">${esc(message || '未知错误')}</div>${btn}</div>`;
}

async function apiGet(path) {
  let res;
  try {
    res = await fetch(path, { cache: 'no-store', headers: { Accept: 'application/json' } });
  } catch (err) {
    throw new Error('请求失败：' + path + '（' + errorMessage(err) + '）');
  }
  const text = await res.text().catch(() => '');
  let data = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }
  if (!res.ok) {
    const code = data && data.error && data.error.code ? String(data.error.code) : '';
    const message = data && data.error && data.error.message ? String(data.error.message) : '';
    const detail = [code, message].filter(Boolean).join(': ') || ('HTTP ' + res.status);
    const error = new Error(detail);
    error.status = res.status;
    error.body = data;
    throw error;
  }
  if (data === null) throw new Error('响应不是有效 JSON：' + path);
  return data;
}

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------

const state = {
  route: null,
  routeSeq: 0,

  overview: null,
  overviewError: null,
  overviewPromise: null,

  catalog: null,
  catalogError: null,
  catalogPromise: null,
  catalogRendered: false,
  platesManifest: null,
  platesManifestPromise: null,
  search: '',
  filterLayer: '',
  filterStatus: '',
  filterPreview: '',
  filterTag: '',
  filterChanged: false,
  collapsed: new Set(),
  selectedId: null,
  recentChangedIds: new Set(),

  history: null,
  historyError: null,
  historyPromise: null,
  historyA: null,
  historyB: null,

  diff: null,
  diffError: null,
  diffLoading: false,
  diffSeq: 0,
  diffSelectedId: null,
  diffLayer: '',

  changelog: null,
  changelogError: null,
  changelogPromise: null,

  previewRunId: 0,
  previewAbort: null,
  previewEntryId: null,

  sourceCache: new Map(),
};

// ---------------------------------------------------------------------------
// Theme (system default + manual toggle persisted under workbench.theme)
// ---------------------------------------------------------------------------

function savedTheme() {
  try {
    const value = localStorage.getItem(THEME_KEY);
    return value === 'light' || value === 'dark' ? value : null;
  } catch {
    return null;
  }
}

function systemTheme() {
  try {
    return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  } catch {
    return 'light';
  }
}

function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
  const btn = $('#theme-toggle');
  if (btn) {
    btn.textContent = theme === 'dark' ? '深色' : '浅色';
    btn.title = '当前：' + (theme === 'dark' ? '深色' : '浅色') + '（点击切换并写入 workbench.theme）';
  }
}

function initTheme() {
  const saved = savedTheme();
  applyTheme(saved || systemTheme());
  try {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => {
      if (!savedTheme()) applyTheme(systemTheme());
    };
    if (mq && typeof mq.addEventListener === 'function') mq.addEventListener('change', onChange);
    else if (mq && typeof mq.addListener === 'function') mq.addListener(onChange);
  } catch {
    /* matchMedia unavailable */
  }
}

function toggleTheme() {
  const current = document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
  const next = current === 'dark' ? 'light' : 'dark';
  try {
    localStorage.setItem(THEME_KEY, next);
  } catch {
    /* storage unavailable */
  }
  applyTheme(next);
}

// ---------------------------------------------------------------------------
// Router
// ---------------------------------------------------------------------------

function parseHash() {
  let raw = location.hash || '';
  raw = raw.replace(/^#\/?/, '');
  const qIndex = raw.indexOf('?');
  const pathPart = qIndex >= 0 ? raw.slice(0, qIndex) : raw;
  const queryPart = qIndex >= 0 ? raw.slice(qIndex + 1) : '';
  const name = (pathPart || 'overview').toLowerCase();
  const route = VIEW_NAMES.includes(name) ? name : 'overview';
  return { route, params: new URLSearchParams(queryPart) };
}

function setActiveView(route) {
  for (const name of VIEW_NAMES) {
    const el = document.getElementById('view-' + name);
    if (!el) continue;
    const active = name === route;
    el.classList.toggle('hidden', !active);
    if (active) el.removeAttribute('hidden');
    else el.setAttribute('hidden', '');
  }
  $$('.nav-link').forEach((link) => {
    const active = link.dataset.route === route;
    link.classList.toggle('active', active);
    if (active) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  });
}

function reportError(err) {
  const message = errorMessage(err);
  const statusEl = $('#wb-status');
  if (statusEl) {
    statusEl.textContent = 'snapshot: error';
    statusEl.dataset.status = 'error';
    statusEl.title = message;
  }
}

async function handleRoute() {
  const parsed = parseHash();
  const seq = ++state.routeSeq;
  const prev = state.route;
  state.route = parsed.route;
  if (prev === 'catalog' && parsed.route !== 'catalog') pausePreview();
  setActiveView(parsed.route);
  if (parsed.route !== 'overview') {
    // Topbar status is always driven by /api/overview, even on deep links to other views.
    loadOverview().then((data) => {
      if (state.route !== 'overview') updateTopbar(data);
    }).catch(reportError);
  }
  try {
    if (parsed.route === 'overview') {
      const data = await loadOverview();
      if (seq !== state.routeSeq) return;
      renderOverview(data);
      return;
    }
    if (parsed.route === 'catalog') {
      await Promise.all([loadCatalog(), loadPlatesManifest()]);
      if (seq !== state.routeSeq) return;
      if (!state.catalogRendered) renderCatalogView();
      const entryParam = parsed.params.get('entry');
      if (entryParam) selectEntry(entryParam, { fromRoute: true });
      else resumePreview();
      return;
    }
    if (parsed.route === 'history') {
      const data = await loadHistory();
      if (seq !== state.routeSeq) return;
      renderHistoryView(data);
      if (data) await syncHistorySelection(parsed.params);
      return;
    }
    if (parsed.route === 'changelog') {
      const data = await loadChangelog();
      if (seq !== state.routeSeq) return;
      renderChangelogView(data);
    }
  } catch (err) {
    if (seq !== state.routeSeq) return;
    reportError(err);
  }
}

// ---------------------------------------------------------------------------
// Overview & topbar
// ---------------------------------------------------------------------------

async function loadOverview(force = false) {
  if (state.overview && !force) return state.overview;
  if (state.overviewPromise && !force) return state.overviewPromise;
  const promise = apiGet('/api/overview')
    .then((data) => {
      state.overview = data;
      state.overviewError = null;
      return data;
    })
    .catch((err) => {
      state.overviewError = errorMessage(err);
      return null;
    })
    .finally(() => {
      if (state.overviewPromise === promise) state.overviewPromise = null;
    });
  state.overviewPromise = promise;
  return promise;
}

function snapshotStatusText(status) {
  if (status === 'clean') return { key: 'clean', text: 'snapshot: clean' };
  if (status === 'working tree') return { key: 'working tree', text: 'snapshot: working tree' };
  if (status === 'stale') return { key: 'stale', text: 'snapshot outdated' };
  if (status === 'error') return { key: 'error', text: 'snapshot: error' };
  return { key: 'unknown', text: 'snapshot: ' + asText(status || 'error') };
}

function updateTopbar(overview) {
  const statusEl = $('#wb-status');
  const branchEl = $('#wb-branch');
  const headEl = $('#wb-head');
  const countEl = $('#wb-entry-count');
  const updatedEl = $('#wb-last-updated');
  if (!overview) {
    if (statusEl) {
      statusEl.textContent = 'snapshot: error';
      statusEl.dataset.status = 'error';
      statusEl.title = state.overviewError || 'overview 加载失败';
    }
    if (branchEl) branchEl.textContent = '—';
    if (headEl) headEl.textContent = '—';
    if (countEl) countEl.textContent = '—';
    if (updatedEl) updatedEl.textContent = '—';
    return;
  }
  const git = overview.git || {};
  const snap = overview.snapshot || {};
  const mapped = snapshotStatusText(snap.status);
  if (statusEl) {
    statusEl.textContent = mapped.text;
    statusEl.dataset.status = mapped.key;
    statusEl.title = [snap.label, snap.fingerprint, snap.error].filter(Boolean).join(' · ');
  }
  if (branchEl) branchEl.textContent = git.available ? (git.branch || '—') : 'n/a';
  if (headEl) {
    headEl.textContent = git.available ? (git.shortHead || (git.head ? String(git.head).slice(0, 7) : '—')) : 'n/a';
    headEl.title = git.head || '';
  }
  if (countEl) countEl.textContent = snap.entryCount != null ? String(snap.entryCount) : '—';
  if (updatedEl) updatedEl.textContent = snap.updatedAt || '—';
}

function renderOverview(data) {
  updateTopbar(data);
  const summaryEl = $('#overview-summary');
  const mapsEl = $('#overview-maps');
  const scriptsEl = $('#overview-scripts');
  const coverageEl = $('#overview-coverage');
  const recentEl = $('#overview-recent');

  if (!data) {
    if (summaryEl) setHtml(summaryEl, errorBoxHtml('无法加载概览数据', state.overviewError || '未知错误', 'retry-overview'));
    for (const el of [mapsEl, scriptsEl, coverageEl, recentEl]) {
      if (el) setHtml(el, '<div class="empty-hint">暂无数据</div>');
    }
    return;
  }

  const project = data.project || {};
  const git = data.git || {};
  const snap = data.snapshot || {};
  const mapped = snapshotStatusText(snap.status);
  const coverage = snap.coverage && typeof snap.coverage === 'object' ? snap.coverage : {};

  if (summaryEl) {
    const notices = [];
    if (snap.outdated || snap.status === 'stale') {
      notices.push(`<div class="notice notice-warn">快照已过期（snapshot outdated）：运行 <code>node build.mjs</code> 重新生成 <code>tools/workbench/data/vfx.snapshot.json</code>。</div>`);
    }
    if (snap.workingTree) {
      notices.push(`<div class="notice">工作树存在未提交变更（working tree）：当前工作台展示磁盘快照，提交前请确认快照已同步。</div>`);
    }
    if (snap.error) {
      notices.push(`<div class="notice notice-error">${esc(snap.error)}</div>`);
    }
    setHtml(summaryEl, `
      <h3>项目摘要</h3>
      <div class="card-grid">
        <div class="card">
          <h3>项目</h3>
          <dl class="kv">
            <dt>名称</dt><dd><code>${esc(project.name || '—')}</code></dd>
            <dt>简介</dt><dd>${esc(project.description || '—')}</dd>
          </dl>
        </div>
        <div class="card">
          <h3>Git</h3>
          <dl class="kv">
            <dt>可用</dt><dd>${git.available ? '是' : '否'}</dd>
            <dt>分支</dt><dd><code>${esc(git.branch || '—')}</code></dd>
            <dt>HEAD</dt><dd><code title="${esc(git.head || '')}">${esc(git.shortHead || '—')}</code></dd>
            <dt>工作区</dt><dd>${git.available ? (git.dirty ? '有未提交变更 (dirty)' : '干净 (clean)') : '不可用'}</dd>
          </dl>
        </div>
        <div class="card">
          <h3>当前快照</h3>
          <dl class="kv">
            <dt>状态</dt><dd><span class="badge badge-mode-${mapped.key === 'error' ? 'image-only' : 'live'}">${esc(snap.status || '—')}</span> ${esc(snap.label || '')}</dd>
            <dt>条目数</dt><dd>${esc(snap.entryCount != null ? snap.entryCount : '—')}</dd>
            <dt>指纹</dt><dd><code title="${esc(snap.fingerprint || '')}">${esc(shortHash(snap.fingerprint))}</code></dd>
            <dt>磁盘指纹</dt><dd><code title="${esc(snap.diskFingerprint || '')}">${esc(shortHash(snap.diskFingerprint))}</code></dd>
            <dt>最近更新</dt><dd>${esc(snap.updatedAt || '—')}</dd>
          </dl>
        </div>
      </div>
      ${notices.join('\n')}
    `);
  }

  if (mapsEl) {
    const maps = Array.isArray(data.maps) ? data.maps : [];
    setHtml(mapsEl, '<h3>地图</h3>' + (maps.length
      ? `<table class="table"><thead><tr><th>ID</th><th>名称</th><th>EN</th><th>长度</th><th>区域</th><th>赛段</th></tr></thead><tbody>${maps.map((m) => `<tr><td><code>${esc(m.id || '—')}</code></td><td>${esc(m.name || '—')}</td><td>${esc(m.en || '—')}</td><td>${esc(typeof m.length === 'number' ? m.length + ' m' : (m.length != null ? m.length : '—'))}</td><td>${esc(countOf(m.districts))}</td><td>${esc(countOf(m.sectors))}</td></tr>`).join('')}</tbody></table>`
      : '<div class="empty-hint">未发现地图数据</div>'));
  }

  if (scriptsEl) {
    const scripts = Array.isArray(data.scripts) ? data.scripts : [];
    setHtml(scriptsEl, '<h3>构建与测试脚本</h3>' + (scripts.length
      ? `<ul class="script-list">${scripts.map((s) => `<li><code>npm run ${esc(s.name || '')}</code><span class="script-cmd">${esc(s.command || '')}</span></li>`).join('')}</ul>`
      : '<div class="empty-hint">未发现 package.json scripts</div>'));
  }

  if (coverageEl) {
    const cp = snap.cosmeticPresets && typeof snap.cosmeticPresets === 'object' ? snap.cosmeticPresets : null;
    const ma = snap.mapsAtmosphere && typeof snap.mapsAtmosphere === 'object' ? snap.mapsAtmosphere : null;
    const rows = LAYER_ORDER.map((layer) => `<tr><td><code>${esc(layer)}</code> ${esc(LAYER_LABELS[layer])}</td><td>${esc(coverage[layer] != null ? coverage[layer] : 0)}</td></tr>`).join('');
    const total = LAYER_ORDER.reduce((sum, layer) => sum + (typeof coverage[layer] === 'number' ? coverage[layer] : 0), 0);
    setHtml(coverageEl, `
      <h3>快照覆盖率</h3>
      <div class="coverage-grid">
        <table class="table"><thead><tr><th>层</th><th>条目数</th></tr></thead><tbody>${rows}<tr><td>合计</td><td>${esc(total)}</td></tr></tbody></table>
        <dl class="kv">
          <dt>换装预设</dt><dd>${cp ? esc(cp.mapped) + ' / ' + esc(cp.expected) : '—'}</dd>
          <dt>地图氛围</dt><dd>${ma ? esc(ma.mapped) + ' / ' + esc(ma.expected) : '—'}</dd>
        </dl>
      </div>
    `);
  }

  if (recentEl) {
    const commits = Array.isArray(data.recentCommits) ? data.recentCommits : [];
    const changelog = Array.isArray(data.recentChangelog) ? data.recentChangelog : [];
    const commitHtml = commits.length
      ? `<ul class="recent-list">${commits.map((c) => `<li><code>${esc(c.shortHash || shortRev(c.rev))}</code><span class="recent-date">${esc(c.date || '')}</span><a href="#/history?b=${esc(encodeURIComponent(c.rev || ''))}" class="recent-subject">${esc(c.subject || '')}</a></li>`).join('')}</ul>`
      : '<div class="empty-hint">暂无提交记录</div>';
    const changelogHtml = changelog.length
      ? `<ul class="recent-list">${changelog.map((e) => `<li><span class="recent-date">${esc(e.date || '')}</span><a href="#/changelog">${esc(e.title || '')}</a>${e.commit ? `<code>${esc(e.commit)}</code>` : ''}</li>`).join('')}</ul>`
      : '<div class="empty-hint">暂无迭代日志</div>';
    setHtml(recentEl, `
      <h3>最近迭代</h3>
      <div class="recent-grid">
        <div><h4>最近提交</h4>${commitHtml}</div>
        <div><h4>最近迭代日志</h4>${changelogHtml}</div>
      </div>
    `);
  }
}

// ---------------------------------------------------------------------------
// Catalog
// ---------------------------------------------------------------------------

async function loadCatalog(force = false) {
  if (state.catalog && !force) return state.catalog;
  if (state.catalogPromise && !force) return state.catalogPromise;
  const promise = apiGet('/api/catalog')
    .then((data) => {
      state.catalog = data;
      state.catalogError = null;
      return data;
    })
    .catch((err) => {
      state.catalogError = errorMessage(err);
      return null;
    })
    .finally(() => {
      if (state.catalogPromise === promise) state.catalogPromise = null;
    });
  state.catalogPromise = promise;
  return promise;
}

function loadPlatesManifest(force = false) {
  if (state.platesManifest && !force) return Promise.resolve(state.platesManifest);
  if (state.platesManifestPromise && !force) return state.platesManifestPromise;
  const promise = apiGet('/api/plates')
    .then((data) => {
      state.platesManifest = data && typeof data === 'object' && !Array.isArray(data) ? data : { scenes: {}, layers: {} };
      return state.platesManifest;
    })
    .catch(() => {
      state.platesManifest = { scenes: {}, layers: {} };
      return state.platesManifest;
    })
    .finally(() => {
      if (state.platesManifestPromise === promise) state.platesManifestPromise = null;
    });
  state.platesManifestPromise = promise;
  return promise;
}

function plateSceneLabel(key) {
  const scenes = state.platesManifest && typeof state.platesManifest === 'object' && state.platesManifest.scenes && typeof state.platesManifest.scenes === 'object'
    ? state.platesManifest.scenes
    : {};
  const meta = scenes[key];
  const label = meta && typeof meta.label === 'string' ? meta.label : '';
  return label ? `${label} · ${key}` : String(key);
}

function mediaUrlFor(entry) {
  if (!entry) return null;
  if (typeof entry.media === 'string' && entry.media) return entry.media;
  if (state.catalog && state.catalog.media && typeof state.catalog.media[entry.id] === 'string' && state.catalog.media[entry.id]) {
    return state.catalog.media[entry.id];
  }
  return null;
}

function currentEntry() {
  if (!state.selectedId || !state.catalog || !Array.isArray(state.catalog.entries)) return null;
  return state.catalog.entries.find((e) => e && e.id === state.selectedId) || null;
}

function renderCatalogView() {
  const listEl = $('#entry-list');
  const detailEl = $('#entry-detail');
  if (!state.catalog) {
    const message = state.catalogError || '';
    if (listEl) setHtml(listEl, message ? errorBoxHtml('无法加载特效档案', message, 'retry-catalog') : '<div class="empty-hint">加载特效档案…</div>');
    if (detailEl) setHtml(detailEl, message ? '<div class="empty-hint">档案加载失败</div>' : '<div class="empty-hint">从左侧列表选择一个条目查看详情</div>');
    return;
  }
  state.catalogRendered = true;
  const data = state.catalog;
  const entries = Array.isArray(data.entries) ? data.entries : [];
  state.recentChangedIds = new Set(data.recentChanges && Array.isArray(data.recentChanges.ids) ? data.recentChanges.ids : []);
  populateTagFilter(entries);
  renderEntryList();
  if (!state.selectedId && detailEl) {
    setHtml(detailEl, '<div class="empty-hint">从左侧列表选择一个条目查看详情</div>');
  }
}

function populateTagFilter(entries) {
  const select = $('#filter-tag');
  if (!select) return;
  const tags = new Set();
  for (const entry of entries) {
    if (entry && Array.isArray(entry.tags)) {
      for (const tag of entry.tags) {
        if (typeof tag === 'string' && tag) tags.add(tag);
      }
    }
  }
  const sorted = Array.from(tags).sort();
  const previous = state.filterTag;
  let html = '<option value="">全部标签</option>';
  for (const tag of sorted) html += `<option value="${esc(tag)}">${esc(tag)}</option>`;
  setHtml(select, html);
  if (previous && sorted.includes(previous)) select.value = previous;
  else {
    select.value = '';
    state.filterTag = '';
  }
}

function entryMatches(entry) {
  if (!entry || typeof entry !== 'object') return false;
  const query = state.search.trim().toLowerCase();
  if (query) {
    const haystack = [
      entry.name,
      entry.id,
      entry.en,
      entry.trigger,
      entry.sourceId,
      ...(Array.isArray(entry.tags) ? entry.tags : []),
    ]
      .filter((v) => typeof v === 'string')
      .join(' ')
      .toLowerCase();
    if (!haystack.includes(query)) return false;
  }
  if (state.filterLayer && entry.layer !== state.filterLayer) return false;
  if (state.filterPreview) {
    const mode = entry.preview && entry.preview.mode ? entry.preview.mode : '';
    if (mode !== state.filterPreview) return false;
  }
  const status = entry.status || '';
  if (state.filterStatus) {
    if (state.filterStatus !== 'all' && status !== state.filterStatus) return false;
  } else if (status === 'deprecated') {
    return false;
  }
  if (state.filterTag && !(Array.isArray(entry.tags) && entry.tags.includes(state.filterTag))) return false;
  if (state.filterChanged && !state.recentChangedIds.has(entry.id)) return false;
  return true;
}

function renderCardHtml(entry) {
  const active = entry.id === state.selectedId;
  const mode = entry.preview && entry.preview.mode ? entry.preview.mode : 'image-only';
  const changed = state.recentChangedIds.has(entry.id);
  const media = mediaUrlFor(entry);
  const thumb = media
    ? `<img class="card-thumb" src="${esc(media)}" alt="" loading="lazy">`
    : `<span class="card-thumb card-thumb-empty" aria-hidden="true">${mode === 'live' ? 'LIVE' : 'IMG'}</span>`;
  return `<button type="button" class="entry-card${active ? ' active' : ''}" data-entry-id="${esc(entry.id)}">
    ${thumb}
    <span class="card-body">
      <span class="card-title">${esc(entry.name || entry.id)}<span class="card-id">${esc(entry.id)}</span></span>
      <span class="card-meta"><span class="badge badge-status-${esc(entry.status || '')}">${esc(entry.status || '—')}</span><span class="badge badge-mode-${esc(mode)}">${esc(mode)}</span>${changed ? '<span class="badge badge-changed">changed</span>' : ''}<span class="card-group">${esc(entry.group || '')}</span></span>
      <span class="card-summary">${esc(entry.summary || '')}</span>
    </span>
  </button>`;
}

function renderEntryList() {
  const listEl = $('#entry-list');
  if (!listEl || !state.catalog) return;
  const entries = Array.isArray(state.catalog.entries) ? state.catalog.entries : [];
  const filtered = entries.filter(entryMatches);
  const summary = `<div class="list-summary">${filtered.length} / ${entries.length} 条目${state.recentChangedIds.size ? ' · 最近变更 ' + state.recentChangedIds.size : ''}</div>`;
  if (!filtered.length) {
    setHtml(listEl, summary + '<div class="empty-hint">没有匹配当前搜索 / 筛选条件的条目</div>');
    return;
  }
  const byLayer = new Map();
  for (const entry of filtered) {
    const layer = entry.layer || entryLayer(entry.id) || 'other';
    if (!byLayer.has(layer)) byLayer.set(layer, new Map());
    const map = byLayer.get(layer);
    const group = entry.group || 'ungrouped';
    if (!map.has(group)) map.set(group, []);
    map.get(group).push(entry);
  }
  const layerKeys = Array.from(byLayer.keys()).sort((a, b) => {
    const ia = LAYER_ORDER.indexOf(a);
    const ib = LAYER_ORDER.indexOf(b);
    if (ia >= 0 && ib >= 0) return ia - ib;
    if (ia >= 0) return -1;
    if (ib >= 0) return 1;
    return a.localeCompare(b);
  });

  let html = summary;
  for (const layer of layerKeys) {
    const groups = byLayer.get(layer);
    const groupKeys = Array.from(groups.keys()).sort((a, b) => a.localeCompare(b));
    let layerCount = 0;
    for (const items of groups.values()) layerCount += items.length;
    const layerKey = 'layer:' + layer;
    const layerOpen = !state.collapsed.has(layerKey);
    html += `<details class="layer-section" data-collapse-key="${esc(layerKey)}"${layerOpen ? ' open' : ''}><summary><span class="layer-name">${esc(LAYER_LABELS[layer] || layer)}</span><code class="layer-code">${esc(layer)}</code><span class="count">${layerCount}</span></summary><div class="layer-groups">`;
    for (const group of groupKeys) {
      const items = groups.get(group);
      items.sort((a, b) => String(a.id).localeCompare(String(b.id)));
      const groupKey = 'group:' + layer + '/' + group;
      const groupOpen = !state.collapsed.has(groupKey);
      html += `<details class="group-section" data-collapse-key="${esc(groupKey)}"${groupOpen ? ' open' : ''}><summary><code>${esc(group)}</code><span class="count">${items.length}</span></summary><div class="entry-cards">`;
      for (const entry of items) html += renderCardHtml(entry);
      html += '</div></details>';
    }
    html += '</div></details>';
  }
  setHtml(listEl, html);
  $$('details[data-collapse-key]', listEl).forEach((details) => {
    details.addEventListener('toggle', () => {
      const key = details.dataset.collapseKey;
      if (!key) return;
      if (details.open) state.collapsed.delete(key);
      else state.collapsed.add(key);
    });
  });
}

function renderDetailMissing(id) {
  const detailEl = $('#entry-detail');
  if (!detailEl) return;
  setHtml(detailEl, `<div class="error-box"><div class="error-title">未找到条目</div><div class="error-msg"><code>${esc(id)}</code> 不在当前特效档案中。</div><button type="button" class="btn" data-action="retry-catalog">重新加载档案</button></div>`);
}

function selectEntry(id, opts = {}) {
  if (!state.catalog || !Array.isArray(state.catalog.entries)) return;
  const entry = state.catalog.entries.find((e) => e && e.id === id) || null;
  state.selectedId = entry ? id : null;
  $$('#entry-list [data-entry-id]').forEach((el) => {
    el.classList.toggle('active', !!entry && el.dataset.entryId === id);
  });
  abortPreview();
  if (!entry) {
    renderDetailMissing(id);
    return;
  }
  if (!opts.fromRoute) {
    try {
      window.history.replaceState(null, '', '#/catalog?entry=' + encodeURIComponent(id));
    } catch {
      /* history API unavailable */
    }
  }
  renderDetail(entry);
  if (entry.preview && entry.preview.mode === 'live') startPreview(entry);
}

function placeholderSvgHtml(id) {
  return `<svg class="placeholder-svg" viewBox="0 0 960 540" role="img" aria-label="无实时预览占位图">
    <rect x="0" y="0" width="960" height="540" class="ph-bg"/>
    <rect x="24" y="24" width="912" height="492" class="ph-frame"/>
    <line x1="24" y1="24" x2="936" y2="516" class="ph-diag"/>
    <line x1="936" y1="24" x2="24" y2="516" class="ph-diag"/>
    <text x="480" y="250" text-anchor="middle" class="ph-title">NO LIVE PREVIEW</text>
    <text x="480" y="292" text-anchor="middle" class="ph-sub">${esc(id || '')}</text>
  </svg>`;
}

function imageOnlyReason(entry) {
  const preview = entry && entry.preview && typeof entry.preview === 'object' ? entry.preview : {};
  if (typeof preview.reason === 'string' && preview.reason.trim()) return preview.reason.trim();
  if (typeof preview.note === 'string' && preview.note.trim()) return preview.note.trim();
  return '该条目无法仅通过白名单 recipe 稳定触发，仅展示静态缩略图与源码说明（不伪造截图）。';
}

function fillImageOnlyPlaceholder(entry, media) {
  const holder = $('#preview-placeholder');
  if (!holder) return;
  const reason = imageOnlyReason(entry);
  const mediaHtml = media
    ? `<figure class="placeholder-media"><img id="image-only-img" class="placeholder-img" src="${esc(media)}" alt="${esc(entry.name || entry.id)} 静态缩略图"><figcaption>${esc(entry.name || entry.id)} · image-only</figcaption></figure>`
    : '';
  setHtml(holder, `${mediaHtml}
    <div class="placeholder-svg-wrap${media ? ' hidden' : ''}" id="image-only-svg">${placeholderSvgHtml(entry.id)}</div>
    <div class="placeholder-text">
      <div class="placeholder-badge">image-only · 仅静态图</div>
      <p class="placeholder-reason">${esc(reason)}</p>
      <p class="placeholder-hint">生成缩略图命令：<code>npm run workbench:shots -- --id ${esc(entry.id)}</code></p>
    </div>`);
  const img = holder.querySelector('#image-only-img');
  if (img) {
    img.addEventListener('error', () => {
      img.style.display = 'none';
      const svgWrap = holder.querySelector('#image-only-svg');
      if (svgWrap) svgWrap.classList.remove('hidden');
    });
  }
}

function renderParamsHtml(params) {
  if (params == null) return '<div class="empty-hint">无可抽取参数</div>';
  const textVal = isPlainObject(params) && typeof params.$text === 'string' ? params.$text : null;
  const tableSource = isPlainObject(params)
    ? (textVal !== null ? Object.fromEntries(Object.entries(params).filter(([k]) => k !== '$text')) : params)
    : params;
  let html = '';
  if (textVal !== null) {
    html += `<p class="muted">该条目包含归一化源码文本（<code>$text</code>）。</p><pre class="code-block">${esc(textVal)}</pre>`;
  }
  if (isPlainObject(tableSource)) {
    const keys = Object.keys(tableSource);
    if (keys.length) {
      const rows = [];
      flattenParams(tableSource, '', rows);
      html += '<table class="table params-table"><thead><tr><th>参数</th><th>值</th></tr></thead><tbody>';
      for (const row of rows) {
        html += `<tr><td><code>${esc(row.path)}</code></td><td>${renderParamValue(row.value)}</td></tr>`;
      }
      html += '</tbody></table>';
    } else if (textVal === null) {
      html += '<div class="empty-hint">无可抽取参数（空对象）</div>';
    }
  } else {
    html += `<pre class="code-block">${esc(JSON.stringify(params, null, 2))}</pre>`;
  }
  let jsonText = '';
  try {
    jsonText = JSON.stringify(params, null, 2);
  } catch {
    jsonText = String(params);
  }
  html += `<details class="json-details"><summary>JSON</summary><pre class="code-block">${esc(jsonText)}</pre></details>`;
  return html;
}

function flattenParams(value, prefix, rows) {
  if (Array.isArray(value)) {
    if (!value.length) {
      rows.push({ path: prefix || '(root)', value: [] });
      return;
    }
    if (value.every((v) => v === null || typeof v !== 'object')) {
      rows.push({ path: prefix || '(root)', value });
      return;
    }
    value.forEach((v, i) => flattenParams(v, prefix ? `${prefix}[${i}]` : `[${i}]`, rows));
    return;
  }
  if (isPlainObject(value)) {
    const keys = Object.keys(value);
    if (!keys.length) {
      rows.push({ path: prefix || '(root)', value: {} });
      return;
    }
    for (const key of keys) flattenParams(value[key], prefix ? `${prefix}.${key}` : key, rows);
    return;
  }
  rows.push({ path: prefix || '(root)', value });
}

function renderParamValue(value) {
  if (typeof value === 'string') return `<span class="param-str">${esc(value)}</span>`;
  if (value === null) return '<code>null</code>';
  if (typeof value === 'object') {
    let json = '';
    try {
      json = JSON.stringify(value);
    } catch {
      json = String(value);
    }
    return `<code class="param-json">${esc(json)}</code>`;
  }
  return `<code>${esc(String(value))}</code>`;
}

function renderQualityHtml(notes) {
  const obj = notes && typeof notes === 'object' ? notes : {};
  const preferred = ['ultra', 'high', 'fast'];
  const extra = Object.keys(obj).filter((k) => !preferred.includes(k)).sort();
  const keys = preferred.concat(extra);
  if (!keys.some((k) => Object.prototype.hasOwnProperty.call(obj, k))) {
    return '<div class="empty-hint">无画质差异说明</div>';
  }
  const rows = keys.map((key) => {
    const has = Object.prototype.hasOwnProperty.call(obj, key);
    return `<tr><td><code>${esc(key)}</code></td><td>${esc(has ? asText(obj[key]) : '—')}</td></tr>`;
  }).join('');
  return `<table class="table quality-table"><thead><tr><th>画质档</th><th>说明</th></tr></thead><tbody>${rows}</tbody></table>`;
}

function renderSourcesHtml(sources) {
  if (!Array.isArray(sources) || !sources.length) return '<div class="empty-hint">无源码锚点</div>';
  return sources.map((src, index) => {
    const file = src && src.file ? String(src.file) : '';
    const startLine = src && src.startLine != null ? src.startLine : null;
    const endLine = src && src.endLine != null ? src.endLine : null;
    const sha = src && src.sha256 ? String(src.sha256) : '';
    const range = startLine != null && endLine != null ? `${file}:${startLine}–${endLine}` : file;
    return `<div class="source-row" data-source-index="${index}">
      <div class="source-head">
        <code class="source-loc">${esc(range)}</code>
        <span class="source-hash" title="${esc(sha)}">${sha ? 'sha256:' + esc(sha.slice(0, 8)) : ''}</span>
        <button type="button" class="btn btn-ghost btn-sm source-toggle" data-source-toggle="${index}">展开源码</button>
      </div>
      <pre class="source-excerpt code-block hidden" id="source-excerpt-${index}" aria-readonly="true"></pre>
    </div>`;
  }).join('');
}

function renderDetailHistoryHtml(entry) {
  const parts = [];
  const rc = state.catalog ? state.catalog.recentChanges : null;
  if (rc && typeof rc === 'object') {
    const ids = Array.isArray(rc.ids) ? rc.ids : [];
    if (ids.includes(entry.id)) {
      parts.push(`<div class="notice notice-info">当前工作树相对 <code>${esc(shortRev(rc.fromRev))}</code> 已变更（${esc(shortRev(rc.fromRev))} → ${esc(shortRev(rc.toRev))}）。<a class="btn-link" href="#/history?a=${esc(encodeURIComponent(rc.fromRev || 'HEAD'))}&b=${esc(encodeURIComponent(rc.toRev || 'work'))}">在历史页查看 A/B 对比</a></div>`);
    } else {
      parts.push(`<p class="muted">当前条目相对 <code>${esc(shortRev(rc.fromRev))}</code> 未检测到变更（${esc(shortRev(rc.toRev))}）。</p>`);
    }
  }
  const hist = state.history;
  if (!hist) {
    if (state.historyError) parts.push(`<div class="empty-hint">无法加载历史：${esc(state.historyError)}</div>`);
    else parts.push('<div class="empty-hint">加载历史中…</div>');
  } else if (!hist.available) {
    parts.push(`<div class="empty-hint">Git 历史不可用${hist.error ? '：' + esc(hist.error) : ''}</div>`);
  } else {
    const commits = (Array.isArray(hist.commits) ? hist.commits : []).filter((c) => c && c.hasSnapshot);
    if (!commits.length) {
      parts.push('<div class="empty-hint">暂无带快照的历史提交</div>');
    } else {
      parts.push('<ul class="mini-history">' + commits.slice(0, 8).map((c) => `<li><code>${esc(c.shortHash || shortRev(c.rev))}</code><span class="muted">${esc(c.date || '')}</span><span>${esc(c.subject || '')}</span><a class="btn-link" href="#/history?a=${esc(encodeURIComponent(c.rev || ''))}&b=work">A/B 对比</a></li>`).join('') + '</ul>');
    }
  }
  if (state.catalog && state.catalog.snapshot) {
    parts.push(`<p class="muted">当前快照指纹：<code title="${esc(state.catalog.snapshot.fingerprint || '')}">${esc(shortHash(state.catalog.snapshot.fingerprint))}</code></p>`);
  }
  return parts.join('');
}

async function loadDetailHistory(entry) {
  if (state.history || state.historyError) return;
  await loadHistory();
  if (state.selectedId !== entry.id) return;
  const box = $('#detail-history');
  if (box) setHtml(box, '<h3>历史</h3>' + renderDetailHistoryHtml(entry));
}

function renderDetail(entry) {
  const detailEl = $('#entry-detail');
  if (!detailEl) return;
  const preview = entry.preview && typeof entry.preview === 'object' ? entry.preview : {};
  const mode = preview.mode === 'live' ? 'live' : 'image-only';
  const media = mediaUrlFor(entry);
  const validation = entry.validation && typeof entry.validation === 'object' ? entry.validation : { ok: true, warnings: [] };
  const warnings = Array.isArray(validation.warnings) ? validation.warnings : [];
  const tags = Array.isArray(entry.tags) ? entry.tags : [];
  const related = Array.isArray(entry.related) ? entry.related : [];
  const sources = entry.extracted && Array.isArray(entry.extracted.sources) ? entry.extracted.sources : [];
  const params = entry.extracted ? entry.extracted.params : null;
  const qualityNotes = entry.qualityNotes && typeof entry.qualityNotes === 'object' ? entry.qualityNotes : {};
  const validationNotices = validation.ok === false
    ? `<div class="notice notice-error">校验失败：${esc(warnings.join('；') || 'validation.ok = false')}</div>`
    : (warnings.length ? `<div class="notice notice-warn">抽取警告：${esc(warnings.join('；'))}</div>` : '');
  let previewJson = '';
  try {
    previewJson = JSON.stringify(preview, null, 2);
  } catch {
    previewJson = String(preview);
  }
  const modePlaceholder = mode === 'image-only'
    ? '<div id="preview-placeholder" class="preview-placeholder" data-mode="image-only"></div>'
    : '<div id="preview-placeholder" class="preview-placeholder hidden"></div>';
  const stageMeta = preview.stage && typeof preview.stage === 'object' ? preview.stage : null;
  const plateMeta = mode === 'live' && preview.plate && typeof preview.plate === 'object' ? preview.plate : null;
  const platePresets = plateMeta && Array.isArray(plateMeta.presets)
    ? plateMeta.presets.filter((key) => typeof key === 'string' && key)
    : [];
  const defaultPreset = plateMeta && typeof plateMeta.default === 'string' && platePresets.includes(plateMeta.default)
    ? plateMeta.default
    : (platePresets[0] || '');
  let existingSnap = null;
  if (previewSession && previewSession.entry && previewSession.entry.id === entry.id) {
    try { existingSnap = previewSession.snapshot(); } catch { existingSnap = null; }
  }
  const initPrefs = existingSnap || loadPreviewPrefs();
  const initPreset = existingSnap ? existingSnap.platePreset : defaultPreset;
  const initStyle = PREVIEW_STYLES.includes(initPrefs.style) ? initPrefs.style : 'dim';
  const initPostMode = PREVIEW_POST_MODES.includes(initPrefs.postMode) ? initPrefs.postMode : 'pulse';
  const optionHtml = (value, label, selected) => `<option value="${esc(value)}"${value === selected ? ' selected' : ''}>${esc(label)}</option>`;
  const presetOptionsHtml = platePresets.length
    ? platePresets.map((key) => optionHtml(key, plateSceneLabel(key), key === initPreset)).join('')
    : optionHtml('', '无底图预设', '');
  const styleOptionsHtml = PREVIEW_STYLES.map((key) => optionHtml(key, `${key} · ${PREVIEW_STYLE_LABELS[key]}`, key === initStyle)).join('');
  const postModeOptionsHtml = PREVIEW_POST_MODES.map((key) => optionHtml(key, `${key} · ${PREVIEW_POST_MODE_LABELS[key]}`, key === initPostMode)).join('');
  const plateSummary = platePresets.length ? ` · 底图预设 ${platePresets.length}` : '';
  const stageSummary = mode === 'live'
    ? (stageMeta
      ? `独立特效舞台 · ${stageMeta.kind === 'discrete' ? '离散重触发' : '连续播放'}${Number.isFinite(stageMeta.loopMs) ? ` · ${stageMeta.loopMs}ms` : ''}${plateSummary}`
      : '独立特效舞台未配置 · 将回退完整场景')
    : 'image-only · 仅静态占位';
  const liveDisabled = mode === 'live' ? '' : ' disabled';
  const presetDisabled = (mode !== 'live' || !platePresets.length) ? ' disabled' : '';
  const styleDisabled = (mode !== 'live' || entry.layer === 'post') ? ' disabled' : '';
  const styleTitle = entry.layer === 'post' ? ' title="post 固定原亮度"' : '';
  const postModeDisabled = (mode !== 'live' || entry.layer !== 'post') ? ' disabled' : '';

  setHtml(detailEl, `
    <header class="detail-head">
      <div class="detail-title-row">
        <h2 class="detail-name">${esc(entry.name || entry.id)}</h2>
        <span class="detail-en">${esc(entry.en || '')}</span>
      </div>
      <div class="detail-id-row">
        <code class="detail-id">${esc(entry.id)}</code>
        <span class="badge badge-layer">${esc(LAYER_LABELS[entry.layer] || entry.layer || '')}</span>
        <span class="badge badge-status-${esc(entry.status || '')}">${esc(entry.status || '—')}</span>
        <span class="badge badge-mode-${esc(mode)}">${esc(mode)}</span>
        ${entry.sourceId ? `<span class="detail-sourceid">sourceId: <code>${esc(entry.sourceId)}</code></span>` : ''}
        <span class="detail-group">group: <code>${esc(entry.group || '—')}</code></span>
      </div>
      ${validationNotices}
    </header>

    <section class="detail-section semantic">
      <h3>语义信息</h3>
      <p class="detail-summary">${esc(entry.summary || '—')}</p>
      <dl class="kv">
        <dt>触发条件</dt><dd>${esc(entry.trigger || '—')}</dd>
        <dt>标签</dt><dd>${tags.length ? tags.map((t) => `<span class="tag">${esc(t)}</span>`).join('') : '—'}</dd>
        <dt>关联条目</dt><dd>${related.length ? related.map((id) => `<a class="entry-link" href="#/catalog?entry=${esc(encodeURIComponent(id))}" data-entry-link="${esc(id)}">${esc(id)}</a>`).join(' ') : '—'}</dd>
      </dl>
      ${entry.notes ? `<dl class="kv"><dt>备注</dt><dd>${esc(entry.notes)}</dd></dl>` : ''}
    </section>

    <section id="detail-preview" class="detail-section">
      <div class="section-head">
        <h3>预览</h3>
        <span class="badge badge-mode-${esc(mode)}">${esc(mode)}</span>
        <span id="preview-status" class="preview-status" data-state="${mode === 'live' ? 'loading' : 'image-only'}">${mode === 'live' ? 'loading…' : 'image-only'}</span>
        <span id="preview-stage-summary" class="preview-note">${esc(stageSummary)}</span>
        <span id="preview-note" class="preview-note"></span>
        <div class="preview-actions">
          <label class="preview-toggle"><input type="checkbox" id="preview-bg"${liveDisabled}> 显示背景场景</label>
          <label class="preview-toggle"><input type="checkbox" id="preview-loop"${mode === 'live' ? ' checked' : ''}${liveDisabled}> 循环</label>
          <button type="button" id="preview-play" class="btn btn-ghost"${liveDisabled}>暂停</button>
          <button type="button" id="preview-run" class="btn"${liveDisabled}>从头播放</button>
          <label class="preview-toggle"><input type="checkbox" id="preview-sound"${liveDisabled}> 声音</label>
          <label class="preview-select">底图预设 <select id="preview-plate-preset"${presetDisabled}>${presetOptionsHtml}</select></label>
          <label class="preview-select">底图风格 <select id="preview-bg-style"${styleDisabled}${styleTitle}>${styleOptionsHtml}</select></label>
          <label class="preview-select">后处理 <select id="preview-post-mode"${postModeDisabled}>${postModeOptionsHtml}</select></label>
          <button type="button" id="preview-reset" class="btn btn-ghost">重置预览存档</button>
          <button type="button" id="preview-open" class="btn btn-ghost"${(mode === 'live' || media) ? '' : ' disabled'}>新窗口打开</button>
        </div>
      </div>
      <div class="preview-stage" data-mode="${esc(mode)}">
        <div id="preview-frame-wrap" class="preview-frame-wrap${mode === 'live' ? '' : ' hidden'}">
          <iframe id="preview-frame" class="preview-frame${mode === 'live' ? '' : ' hidden'}" title="实时预览：${esc(entry.id)}" allow="autoplay"></iframe>
          <div id="preview-click-layer" class="preview-click-layer${mode === 'live' ? '' : ' hidden'}" title="点击舞台从头重播"></div>
          <div id="preview-fallback-badge" class="preview-fallback-badge hidden"></div>
        </div>
        <div id="preview-fallback" class="preview-fallback hidden"></div>
        ${modePlaceholder}
      </div>
      <details class="json-details"><summary>recipe / stage</summary><pre class="code-block">${esc(previewJson)}</pre></details>
    </section>

    <section id="detail-params" class="detail-section">
      <h3>抽取参数</h3>
      ${renderParamsHtml(params)}
    </section>

    <section id="detail-quality" class="detail-section">
      <h3>画质档说明</h3>
      ${renderQualityHtml(qualityNotes)}
    </section>

    <section id="detail-source" class="detail-section">
      <h3>源码定位</h3>
      ${renderSourcesHtml(sources)}
    </section>

    <section id="detail-history" class="detail-section">
      <h3>历史</h3>
      ${renderDetailHistoryHtml(entry)}
    </section>
  `);

  if (mode === 'image-only') fillImageOnlyPlaceholder(entry, media);
  loadDetailHistory(entry).catch((err) => {
    const box = $('#detail-history');
    if (box && state.selectedId === entry.id) {
      setHtml(box, '<h3>历史</h3><div class="empty-hint">无法加载历史：' + esc(errorMessage(err)) + '</div>');
    }
  });
}

async function toggleSourceExcerpt(entry, index) {
  const btn = $(`#detail-source [data-source-toggle="${index}"]`);
  const pre = document.getElementById('source-excerpt-' + index);
  if (!pre) return;
  if (!pre.classList.contains('hidden')) {
    pre.classList.add('hidden');
    if (btn) btn.textContent = '展开源码';
    return;
  }
  pre.classList.remove('hidden');
  if (btn) btn.textContent = '收起源码';
  const sources = entry.extracted && Array.isArray(entry.extracted.sources) ? entry.extracted.sources : [];
  const src = sources[index];
  if (!src) {
    pre.textContent = '无源码信息';
    return;
  }
  const cacheKey = [src.file, src.startLine, src.endLine, 'work'].join('|');
  if (state.sourceCache.has(cacheKey)) {
    pre.textContent = state.sourceCache.get(cacheKey);
    return;
  }
  pre.textContent = '加载源码节选…';
  try {
    const query = new URLSearchParams();
    query.set('file', String(src.file || ''));
    if (src.startLine != null) query.set('start', String(src.startLine));
    if (src.endLine != null) query.set('end', String(src.endLine));
    query.set('rev', 'work');
    const data = await apiGet('/api/source?' + query.toString());
    const text = typeof data.text === 'string' ? data.text : '';
    state.sourceCache.set(cacheKey, text);
    if (document.body.contains(pre)) {
      pre.textContent = text || '（空）';
      pre.dataset.file = data.file || src.file || '';
      pre.dataset.startLine = data.startLine != null ? String(data.startLine) : '';
      pre.dataset.endLine = data.endLine != null ? String(data.endLine) : '';
      pre.dataset.sha256 = data.sha256 || '';
    }
  } catch (err) {
    if (document.body.contains(pre)) pre.textContent = '源码加载失败：' + errorMessage(err);
  }
}

// ---------------------------------------------------------------------------
// Live preview
// ---------------------------------------------------------------------------

function setPreviewStatus(stateKey, text) {
  const el = $('#preview-status');
  if (!el) return;
  el.dataset.state = stateKey;
  el.textContent = text;
}

function hidePreviewFailure() {
  const fallback = $('#preview-fallback');
  if (fallback) {
    fallback.classList.add('hidden');
    setHtml(fallback, '');
  }
  const frame = $('#preview-frame');
  if (frame) frame.classList.remove('hidden');
  const wrap = $('#preview-frame-wrap');
  if (wrap) wrap.classList.remove('hidden');
  const clickLayer = $('#preview-click-layer');
  if (clickLayer) clickLayer.classList.remove('hidden');
}

function showPreviewFailure(message) {
  setPreviewStatus('error', 'error: ' + message);
  const frame = $('#preview-frame');
  if (frame) frame.classList.add('hidden');
  const wrap = $('#preview-frame-wrap');
  if (wrap) wrap.classList.add('hidden');
  const clickLayer = $('#preview-click-layer');
  if (clickLayer) clickLayer.classList.add('hidden');
  const badge = $('#preview-fallback-badge');
  if (badge) badge.classList.add('hidden');
  const fallback = $('#preview-fallback');
  if (!fallback) return;
  const entry = currentEntry();
  const media = entry ? mediaUrlFor(entry) : null;
  const mediaHtml = media
    ? `<img class="failure-img" src="${esc(media)}" alt="${esc(entry ? entry.id : '')} 静态缩略图">`
    : placeholderSvgHtml(entry ? entry.id : '');
  setHtml(fallback, `<div class="failure-overlay">
    <div class="failure-badge">preview failed</div>
    <p class="failure-reason">${esc(message)}</p>
    <p class="failure-hint">可点击「重新运行」重试；下方为静态缩略图 / 占位图（非伪造截图）。</p>
    <div class="failure-media">${mediaHtml}</div>
    <p class="placeholder-hint">生成缩略图命令：<code>npm run workbench:shots -- --id ${esc(entry ? entry.id : '<id>')}</code></p>
  </div>`);
  fallback.classList.remove('hidden');
}

let previewSession = null;

function disposePreviewSession() {
  if (previewSession) {
    try { previewSession.destroy(); } catch { /* ignore */ }
    previewSession = null;
  }
}

function abortPreview() {
  disposePreviewSession();
  state.previewRunId++;
  state.previewEntryId = null;
}

function pausePreview() {
  disposePreviewSession();
  const frame = $('#preview-frame');
  if (frame) {
    try {
      frame.src = 'about:blank';
    } catch {
      /* ignore */
    }
  }
}

function resumePreview() {
  if (state.route !== 'catalog' || !state.selectedId || !state.catalog) return;
  const entry = currentEntry();
  if (!entry) return;
  if (!entry.preview || entry.preview.mode !== 'live') return;
  if (!document.getElementById('preview-frame')) return;
  if (previewSession && previewSession.entry && previewSession.entry.id === entry.id && previewSession.started && previewSession.status !== 'error') return;
  startPreview(entry).catch(reportError);
}

function updatePreviewControls(snap) {
  const bg = $('#preview-bg');
  const loop = $('#preview-loop');
  const sound = $('#preview-sound');
  const play = $('#preview-play');
  const run = $('#preview-run');
  const status = $('#preview-status');
  const note = $('#preview-note');
  const badge = $('#preview-fallback-badge');
  const presetSel = $('#preview-plate-preset');
  const styleSel = $('#preview-bg-style');
  const postModeSel = $('#preview-post-mode');
  if (bg) bg.checked = !!snap.background;
  if (loop) loop.checked = !!snap.loop;
  if (sound) sound.checked = !!snap.sound;
  if (presetSel) {
    presetSel.disabled = !(Array.isArray(snap.platePresets) && snap.platePresets.length);
    if (snap.platePreset && Array.from(presetSel.options).some((opt) => opt.value === snap.platePreset)) presetSel.value = snap.platePreset;
  }
  if (styleSel && snap.style) styleSel.value = snap.style;
  if (postModeSel && snap.postMode) postModeSel.value = snap.postMode;
  if (play) {
    play.textContent = snap.paused ? '继续' : '暂停';
    play.disabled = !(snap.status === 'ready' || snap.status === 'paused');
  }
  if (run) run.disabled = snap.status === 'loading';
  if (status) {
    status.dataset.state = snap.status === 'paused' ? 'ready' : snap.status;
    status.dataset.stage = snap.stageActive ? '1' : '0';
    status.dataset.fallback = snap.fallback ? '1' : '0';
    status.dataset.paused = snap.paused ? '1' : '0';
    status.dataset.iterations = String(snap.iterations || 0);
    status.dataset.plate = snap.platePreset || '';
    status.dataset.style = snap.style || '';
    status.dataset.postMode = snap.postMode || '';
    status.dataset.simFrozen = snap.simFrozen ? '1' : '0';
    let text;
    if (snap.status === 'ready' || snap.status === 'paused') text = snap.paused ? 'paused' : 'ready';
    else if (snap.status === 'error') text = 'error: ' + (snap.message || '');
    else if (snap.status === 'running') text = snap.message || 'running…';
    else text = snap.message || 'loading…';
    status.textContent = text;
  }
  if (note) {
    note.textContent = snap.fallback
      ? (snap.fallbackReason || '已回退完整场景')
      : (snap.stageActive ? (snap.effectiveBackground ? '独立特效舞台 · 静态底图' : '独立特效舞台') : '');
  }
  if (badge) {
    if (snap.fallback) {
      badge.textContent = snap.fallbackReason ? ('已回退完整场景 · ' + snap.fallbackReason) : '已回退完整场景';
      badge.title = snap.fallbackReason || '';
      badge.classList.remove('hidden');
    } else {
      badge.classList.add('hidden');
      badge.textContent = '';
      badge.title = '';
    }
  }
}

async function startPreview(entry) {
  const frame = $('#preview-frame');
  if (!frame) return;
  disposePreviewSession();
  const wrap = $('#preview-frame-wrap');
  if (wrap) wrap.classList.remove('hidden');
  frame.classList.remove('hidden');
  const clickLayer = $('#preview-click-layer');
  if (clickLayer) clickLayer.classList.remove('hidden');
  const badge = $('#preview-fallback-badge');
  if (badge) badge.classList.add('hidden');
  hidePreviewFailure();
  const note = $('#preview-note');
  if (note) note.textContent = '';
  state.previewEntryId = entry.id;
  state.previewRunId++;
  const session = new PreviewSession({
    frame,
    entry,
    onUpdate: (snap) => {
      if (previewSession !== session) return;
      updatePreviewControls(snap);
      if (snap.status === 'ready') hidePreviewFailure();
      else if (snap.status === 'error') showPreviewFailure(snap.message || 'preview failed');
    },
  });
  previewSession = session;
  updatePreviewControls(session.snapshot());
  await session.start();
}

async function handleResetPreview(entry) {
  let removed = 0;
  try {
    const keys = [];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key && key.startsWith('baoli_moto_')) keys.push(key);
    }
    for (const key of keys) {
      localStorage.removeItem(key);
      removed++;
    }
  } catch {
    /* storage unavailable */
  }
  const mode = entry.preview && entry.preview.mode;
  if (mode === 'live') {
    await startPreview(entry);
  }
  if (state.selectedId === entry.id) {
    const note = $('#preview-note');
    if (note) note.textContent = `已清除 ${removed} 项 baoli_moto_* 预览存档`;
  }
}

// ---------------------------------------------------------------------------
// History & diff
// ---------------------------------------------------------------------------

async function loadHistory(force = false) {
  if (state.history && !force) return state.history;
  if (state.historyPromise && !force) return state.historyPromise;
  const promise = apiGet('/api/history')
    .then((data) => {
      state.history = data;
      state.historyError = null;
      return data;
    })
    .catch((err) => {
      state.historyError = errorMessage(err);
      return null;
    })
    .finally(() => {
      if (state.historyPromise === promise) state.historyPromise = null;
    });
  state.historyPromise = promise;
  return promise;
}

function renderHistoryTimeline(history) {
  const timeline = $('#history-timeline');
  if (!timeline) return;
  if (!history) {
    setHtml(timeline, state.historyError
      ? errorBoxHtml('无法加载历史', state.historyError, 'retry-history')
      : '<div class="empty-hint">加载历史…</div>');
    return;
  }
  const commits = Array.isArray(history.commits) ? history.commits : [];
  let html = '';
  const wt = history.workingTree;
  if (wt && typeof wt === 'object') {
    html += `<div class="history-node work-node" data-rev="work">
      <div class="node-head"><b>work</b><span class="badge badge-mode-live">working tree</span></div>
      <div class="node-subject">当前工作树临时快照（不写盘）</div>
      <div class="node-meta">状态：${esc(asText(wt.status || '—'))}${wt.dirty ? ' · dirty' : ''}${wt.stale ? ' · stale' : ''} · 指纹 <code>${esc(shortHash(wt.fingerprint))}</code></div>
      <div class="node-actions"><button type="button" class="btn btn-ghost btn-sm" data-set-rev-a="work">设为 A</button><button type="button" class="btn btn-ghost btn-sm" data-set-rev-b="work">设为 B</button></div>
    </div>`;
  }
  for (const c of commits) {
    if (!c || typeof c !== 'object') continue;
    const rev = c.rev || '';
    const changeText = asText(c.changeSummary || '');
    const changelogText = asText(c.changelogSummary || '');
    html += `<div class="history-node" data-rev="${esc(rev)}">
      <div class="node-head"><b>${esc(c.shortHash || shortRev(rev))}</b><span class="node-date">${esc(c.date || '')}</span>${c.hasSnapshot ? '<span class="badge badge-mode-live">snapshot</span>' : '<span class="badge badge-status-deprecated">no snapshot</span>'}${c.entryCount != null ? `<span class="node-count">${esc(c.entryCount)} entries</span>` : ''}</div>
      <div class="node-subject">${esc(c.subject || '')}</div>
      ${changeText ? `<div class="node-meta">${esc(changeText)}</div>` : ''}
      ${changelogText ? `<div class="node-meta muted">${esc(changelogText)}</div>` : ''}
      <div class="node-actions"><button type="button" class="btn btn-ghost btn-sm" data-set-rev-a="${esc(rev)}">设为 A</button><button type="button" class="btn btn-ghost btn-sm" data-set-rev-b="${esc(rev)}">设为 B</button></div>
    </div>`;
  }
  if (!html) {
    html = `<div class="empty-hint">${history.available ? '暂无触碰快照 / 日志 / 媒体的提交' : 'Git 不可用，无提交时间线'}</div>`;
  }
  setHtml(timeline, html);
}

function renderHistoryView(data) {
  const degraded = $('#history-degraded');
  if (!data) {
    if (degraded) {
      degraded.classList.remove('hidden');
      degraded.textContent = state.historyError ? '无法加载历史：' + state.historyError : '加载历史…';
    }
    renderHistoryTimeline(null);
    return;
  }
  if (degraded) {
    if (data.available) {
      degraded.classList.add('hidden');
      degraded.textContent = '';
    } else {
      degraded.classList.remove('hidden');
      degraded.textContent = 'Git 历史不可用' + (data.error ? '：' + data.error : '') + '。仅显示当前工作树 / 磁盘快照；A/B 对比退化为 work。';
    }
  }
  renderHistoryTimeline(data);
  renderWorkingNote(data);
}

function renderWorkingNote(history) {
  const el = $('#diff-working-note');
  if (!el) return;
  const wt = history && history.workingTree;
  const involvesWork = state.historyA === 'work' || state.historyB === 'work';
  const parts = [];
  if (wt && typeof wt === 'object') {
    parts.push(`工作树临时快照：status=${asText(wt.status || '—')}${wt.dirty ? ' · dirty（未提交变更）' : ''}${wt.stale ? ' · stale（快照落后于源码/档案）' : ''} · fingerprint ${shortHash(wt.fingerprint)}`);
  }
  if (involvesWork && history && history.available) {
    parts.push('当前 A/B 对比包含 work（工作树临时快照，不写盘）。');
  }
  if (!parts.length) {
    el.classList.add('hidden');
    el.textContent = '';
    return;
  }
  el.classList.remove('hidden');
  el.textContent = parts.join(' ');
}

function pickDefaultAB(history) {
  const commits = history && Array.isArray(history.commits) ? history.commits : [];
  const snapCommits = commits.filter((c) => c && c.hasSnapshot);
  let a = 'work';
  if (snapCommits.length >= 2) a = snapCommits[1].rev;
  else if (snapCommits.length === 1) a = snapCommits[0].rev;
  else if (commits.length >= 1 && commits[0] && commits[0].rev) a = commits[0].rev;
  return { a, b: 'work' };
}

function optionForRev(history, rev) {
  const commits = history && Array.isArray(history.commits) ? history.commits : [];
  const c = commits.find((x) => x && x.rev === rev);
  if (c) {
    return { value: rev, label: `${c.shortHash || shortRev(rev)} · ${c.date || ''} · ${c.subject || ''}${c.hasSnapshot ? '' : ' · 无快照'}` };
  }
  return { value: rev, label: rev };
}

function populateRevSelect(select, opts, value, history) {
  if (!select) return;
  const list = opts.slice();
  const target = value || 'work';
  if (!list.some((o) => o.value === target)) list.push(optionForRev(history, target));
  setHtml(select, list.map((o) => `<option value="${esc(o.value)}">${esc(o.label)}</option>`).join(''));
  select.value = target;
  if (select.value !== target) select.value = list.length ? list[0].value : target;
}

async function syncHistorySelection(params) {
  const history = state.history;
  if (!history) return;
  const commits = Array.isArray(history.commits) ? history.commits : [];
  const snapCommits = commits.filter((c) => c && c.hasSnapshot);
  const opts = snapCommits.map((c) => ({
    value: c.rev,
    label: `${c.shortHash || shortRev(c.rev)} · ${c.date || ''} · ${c.subject || ''}`,
  }));
  opts.push({ value: 'work', label: 'work · 当前工作树 / 临时快照' });
  const qa = params.get('a');
  const qb = params.get('b');
  let a = state.historyA;
  let b = state.historyB;
  if (qa) a = qa;
  if (qb) b = qb;
  if (!a || !b) {
    const def = pickDefaultAB(history);
    if (!a) a = def.a;
    if (!b) b = def.b;
  }
  state.historyA = a;
  state.historyB = b;
  populateRevSelect($('#diff-a'), opts, a, history);
  populateRevSelect($('#diff-b'), opts, b, history);
  renderWorkingNote(history);
  await loadDiff(a, b);
}

function updateHistoryHash(a, b) {
  try {
    const params = new URLSearchParams();
    if (a) params.set('a', a);
    if (b) params.set('b', b);
    window.history.replaceState(null, '', '#/history?' + params.toString());
  } catch {
    /* history API unavailable */
  }
}

function setHistoryRev(side, rev) {
  if (!rev) return;
  const hist = state.history;
  if (side === 'a') state.historyA = rev;
  else state.historyB = rev;
  const select = side === 'a' ? $('#diff-a') : $('#diff-b');
  if (select && !Array.from(select.options).some((o) => o.value === rev)) {
    const option = optionForRev(hist, rev);
    const el = document.createElement('option');
    el.value = option.value;
    el.textContent = option.label;
    select.appendChild(el);
  }
  if (select) select.value = rev;
  updateHistoryHash(state.historyA, state.historyB);
  renderWorkingNote(hist);
  loadDiff(state.historyA, state.historyB);
}

async function loadDiff(a, b) {
  const seq = ++state.diffSeq;
  state.diffLoading = true;
  state.diffError = null;
  state.diff = null;
  state.diffSelectedId = null;
  if (!a || !b) {
    state.diffLoading = false;
    state.diffError = '请选择 A 与 B 版本';
    renderDiffView();
    return;
  }
  renderDiffView();
  try {
    const data = await apiGet('/api/diff?a=' + encodeURIComponent(a) + '&b=' + encodeURIComponent(b));
    if (seq !== state.diffSeq) return;
    state.diff = data;
    state.diffError = null;
  } catch (err) {
    if (seq !== state.diffSeq) return;
    state.diff = null;
    state.diffError = errorMessage(err);
  }
  if (seq !== state.diffSeq) return;
  state.diffLoading = false;
  renderDiffView();
}

function renderDiffSummaryHtml(diff) {
  const summary = diff.summary && typeof diff.summary === 'object' ? diff.summary : {};
  const a = diff.a && typeof diff.a === 'object' ? diff.a : {};
  const b = diff.b && typeof diff.b === 'object' ? diff.b : {};
  const coverage = diff.coverage && typeof diff.coverage === 'object' ? diff.coverage : {};
  const coverageLayers = (v) => (v && typeof v === 'object' ? (v.layers && typeof v.layers === 'object' ? v.layers : v) : null);
  const before = coverageLayers(coverage.before);
  const after = coverageLayers(coverage.after);
  const sideCard = (label, info) => `<div class="summary-card">
    <h4>${esc(label)}</h4>
    <div class="summary-rev"><code>${esc(info.rev || '—')}</code></div>
    <div class="summary-line">${esc(info.label || '')}</div>
    <div class="summary-line">resolved: <code title="${esc(info.resolvedRev || '')}">${esc(shortRev(info.resolvedRev))}</code></div>
    <div class="summary-line">fingerprint: <code title="${esc(info.fingerprint || '')}">${esc(shortHash(info.fingerprint))}</code></div>
  </div>`;
  let coverageHtml = '';
  if (before || after) {
    const rows = LAYER_ORDER.map((layer) => {
      const bv = before ? numOr0(before[layer]) : null;
      const av = after ? numOr0(after[layer]) : null;
      const delta = bv != null && av != null ? av - bv : null;
      const cls = delta != null && delta > 0 ? 'cov-up' : (delta != null && delta < 0 ? 'cov-down' : '');
      const deltaText = delta == null ? '—' : (delta > 0 ? '+' + delta : String(delta));
      return `<tr><td><code>${esc(layer)}</code> ${esc(LAYER_LABELS[layer] || '')}</td><td>${bv == null ? '—' : esc(bv)}</td><td>${av == null ? '—' : esc(av)}</td><td class="${cls}">${esc(deltaText)}</td></tr>`;
    }).join('');
    coverageHtml = `<div class="coverage-diff"><table><thead><tr><th>层覆盖</th><th>A</th><th>B</th><th>Δ</th></tr></thead><tbody>${rows}</tbody></table></div>`;
  }
  return `<div class="summary-cards">
    ${sideCard('A', a)}
    ${sideCard('B', b)}
    <div class="summary-card">
      <h4>SUMMARY</h4>
      <div class="summary-counts">
        <span class="count-chip c-add">added <b>${esc(numOr0(summary.added))}</b></span>
        <span class="count-chip c-rem">removed <b>${esc(numOr0(summary.removed))}</b></span>
        <span class="count-chip c-mod">modified <b>${esc(numOr0(summary.modified))}</b></span>
        <span class="count-chip c-same">unchanged <b>${esc(numOr0(summary.unchanged))}</b></span>
      </div>
    </div>
  </div>${coverageHtml}`;
}

function entryName(id) {
  if (!id || !state.catalog || !Array.isArray(state.catalog.entries)) return '';
  const entry = state.catalog.entries.find((e) => e && e.id === id);
  return entry && entry.name ? entry.name : '';
}

function catalogHasEntry(id) {
  if (!id || !state.catalog || !Array.isArray(state.catalog.entries)) return false;
  return state.catalog.entries.some((e) => e && e.id === id);
}

function renderDiffListHtml(diff) {
  const layer = state.diffLayer;
  const matches = (id) => !layer || entryLayer(id) === layer;
  const added = (Array.isArray(diff.added) ? diff.added : []).filter((id) => typeof id === 'string' && matches(id));
  const removed = (Array.isArray(diff.removed) ? diff.removed : []).filter((id) => typeof id === 'string' && matches(id));
  const modified = (Array.isArray(diff.modified) ? diff.modified : []).filter((m) => m && typeof m.id === 'string' && matches(m.id));
  const summary = diff.summary && typeof diff.summary === 'object' ? diff.summary : {};
  const total = numOr0(summary.added) + numOr0(summary.removed) + numOr0(summary.modified);
  if (!added.length && !removed.length && !modified.length) {
    return total === 0
      ? '<div class="empty-hint">A 与 B 内容一致，无条目差异</div>'
      : '<div class="empty-hint">当前层筛选下无差异条目</div>';
  }
  const itemBtn = (kind, id, extra) => {
    const active = state.diffSelectedId === id ? ' active' : '';
    const name = entryName(id);
    return `<button type="button" class="diff-item${active}" data-diff-id="${esc(id)}" data-diff-kind="${esc(kind)}"><span class="badge badge-${esc(kind)}">${esc(kind)}</span><code>${esc(id)}</code>${name ? `<span class="diff-name">${esc(name)}</span>` : ''}${extra || ''}</button>`;
  };
  let html = '';
  if (added.length) {
    html += `<div class="diff-section" data-diff-section="added"><h4>新增 <span class="count">${added.length}</span></h4><div class="diff-items">${added.map((id) => itemBtn('added', id, '')).join('')}</div></div>`;
  }
  if (removed.length) {
    html += `<div class="diff-section" data-diff-section="removed"><h4>删除 <span class="count">${removed.length}</span></h4><div class="diff-items">${removed.map((id) => itemBtn('removed', id, '')).join('')}</div></div>`;
  }
  if (modified.length) {
    html += `<div class="diff-section" data-diff-section="modified"><h4>修改 <span class="count">${modified.length}</span></h4><div class="diff-items">${modified.map((m) => {
      const count = Array.isArray(m.changes) ? m.changes.length : 0;
      return itemBtn('modified', m.id, `<span class="diff-changes-count">${count} 项字段</span>`);
    }).join('')}</div></div>`;
  }
  return html;
}

function findDiffItem(diff, id) {
  if (!diff || !id) return null;
  const modified = Array.isArray(diff.modified) ? diff.modified : [];
  const mod = modified.find((m) => m && m.id === id);
  if (mod) return { kind: 'modified', changes: Array.isArray(mod.changes) ? mod.changes : [] };
  if (Array.isArray(diff.added) && diff.added.includes(id)) return { kind: 'added' };
  if (Array.isArray(diff.removed) && diff.removed.includes(id)) return { kind: 'removed' };
  return null;
}

function formatDiffValue(value) {
  if (value === undefined) return '（无）';
  if (value === null) return 'null';
  if (typeof value === 'string') return value === '' ? '（空字符串）' : value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

function renderLineDiffHtml(lines) {
  let rows = '';
  for (const line of lines) {
    if (!line || typeof line !== 'object') continue;
    const type = line.type === 'add' ? 'add' : (line.type === 'del' ? 'del' : 'ctx');
    const op = type === 'add' ? '+' : (type === 'del' ? '-' : ' ');
    rows += `<div class="ld-line ld-${type}"><span class="ld-num">${esc(line.aLine != null ? line.aLine : '')}</span><span class="ld-num">${esc(line.bLine != null ? line.bLine : '')}</span><span class="ld-op">${op}</span><pre class="ld-text">${esc(line.text != null ? line.text : '')}</pre></div>`;
  }
  return `<div class="line-diff" role="group" aria-label="行级 diff"><div class="ld-head"><span class="ld-num">A</span><span class="ld-num">B</span><span class="ld-op"></span><span>text</span></div>${rows}</div>`;
}

function renderDiffDetail(id, item) {
  const el = $('#diff-detail');
  if (!el) return;
  if (!item) {
    setHtml(el, '<div class="empty-hint">从左侧选择新增 / 删除 / 修改条目查看字段级差异</div>');
    return;
  }
  const name = entryName(id);
  const link = catalogHasEntry(id)
    ? `<a class="btn-link" href="#/catalog?entry=${esc(encodeURIComponent(id))}" data-entry-link="${esc(id)}">在档案中查看</a>`
    : '';
  let html = `<div class="diff-detail-head"><h3>${esc(name || id)}</h3><div><code>${esc(id)}</code> <span class="badge badge-${esc(item.kind)}">${esc(item.kind)}</span> ${link}</div></div>`;
  if (item.kind !== 'modified') {
    html += `<p class="muted">该条目在 B 中${item.kind === 'added' ? '新增' : '删除'}，无字段级 diff。</p>`;
    setHtml(el, html);
    return;
  }
  const changes = Array.isArray(item.changes) ? item.changes : [];
  if (!changes.length) {
    html += '<div class="empty-hint">无字段变化</div>';
    setHtml(el, html);
    return;
  }
  for (const change of changes) {
    if (!change || typeof change !== 'object') continue;
    const kind = change.kind === 'added' || change.kind === 'removed' ? change.kind : 'changed';
    html += `<div class="change-card" data-change-path="${esc(change.path || '')}">
      <div class="change-head"><code class="change-path">${esc(change.path || '(root)')}</code><span class="badge badge-change-${esc(kind)}">${esc(kind)}</span></div>`;
    if (Array.isArray(change.lineDiff) && change.lineDiff.length) {
      html += renderLineDiffHtml(change.lineDiff);
    } else {
      const hasBefore = kind !== 'added' && Object.prototype.hasOwnProperty.call(change, 'before');
      const hasAfter = kind !== 'removed' && Object.prototype.hasOwnProperty.call(change, 'after');
      html += '<div class="change-values">';
      if (kind !== 'added') {
        html += `<div class="change-side"><span class="side-label">before</span><pre class="code-block">${esc(formatDiffValue(change.before))}</pre></div>`;
      }
      if (kind !== 'removed') {
        html += `<div class="change-side"><span class="side-label">after</span><pre class="code-block">${esc(formatDiffValue(change.after))}</pre></div>`;
      }
      if (kind === 'added' && !hasAfter) {
        html += `<div class="change-side"><span class="side-label">after</span><pre class="code-block">${esc(formatDiffValue(change.after))}</pre></div>`;
      }
      if (kind === 'removed' && !hasBefore) {
        html += `<div class="change-side"><span class="side-label">before</span><pre class="code-block">${esc(formatDiffValue(change.before))}</pre></div>`;
      }
      html += '</div>';
    }
    html += '</div>';
  }
  setHtml(el, html);
}

function shotPlaceholderHtml(entryId, info, heading) {
  const rev = info && info.rev ? info.rev : '';
  const fp = info && info.fingerprint ? shortHash(info.fingerprint) : '';
  const meta = [rev, fp].filter(Boolean).join(' · ');
  const hint = entryId
    ? `生成命令：<code>npm run workbench:shots -- --id ${esc(entryId)}</code>`
    : '选择条目查看 A/B 缩略图';
  return `<div class="shot-placeholder">
    <div class="shot-placeholder-title">${esc(heading || '无缩略图')}</div>
    ${meta ? `<div class="shot-placeholder-hint">${esc(meta)}</div>` : ''}
    <div class="shot-placeholder-hint">${hint}</div>
  </div>`;
}

function renderShotBox(el, info, entryId, sideLabel) {
  if (!el) return;
  if (!info || !entryId) {
    setHtml(el, shotPlaceholderHtml(entryId, info, entryId ? '无缩略图' : '无缩略图'));
    return;
  }
  const media = info.media && typeof info.media === 'object' ? info.media : null;
  const url = media && typeof media[entryId] === 'string' && media[entryId] ? media[entryId] : null;
  const fp = shortHash(info.fingerprint);
  if (url) {
    setHtml(el, `<figure class="shot-figure"><img class="shot-img" src="${esc(url)}" alt="${esc(sideLabel)} ${esc(entryId)} 缩略图" loading="lazy"><figcaption><code>${esc(info.rev || sideLabel)}</code> · ${esc(fp)}</figcaption></figure>`);
    const img = el.querySelector('img');
    if (img) {
      img.addEventListener('error', () => {
        setHtml(el, shotPlaceholderHtml(entryId, info, sideLabel + ' 缩略图加载失败'));
      });
    }
  } else {
    setHtml(el, shotPlaceholderHtml(entryId, info, '该版本未生成缩略图'));
  }
}

function renderDiffShots(diff, entryId) {
  renderShotBox($('#diff-shot-a'), diff && diff.a ? diff.a : null, entryId, 'A');
  renderShotBox($('#diff-shot-b'), diff && diff.b ? diff.b : null, entryId, 'B');
}

function selectDiffEntry(id) {
  const diff = state.diff;
  if (!diff) return;
  state.diffSelectedId = id;
  $$('#diff-list [data-diff-id]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.diffId === id);
  });
  renderDiffDetail(id, findDiffItem(diff, id));
  renderDiffShots(diff, id);
}

function refreshDiffList() {
  const diff = state.diff;
  const listEl = $('#diff-list');
  if (!diff || !listEl) return;
  setHtml(listEl, renderDiffListHtml(diff));
}

function renderDiffView() {
  const summaryEl = $('#diff-summary');
  const listEl = $('#diff-list');
  const detailEl = $('#diff-detail');
  if (state.diffLoading) {
    if (summaryEl) setHtml(summaryEl, '<div class="empty-hint">加载差异中…</div>');
    if (listEl) setHtml(listEl, '<div class="empty-hint">加载中…</div>');
    if (detailEl) setHtml(detailEl, '<div class="empty-hint">加载中…</div>');
    renderDiffShots(null, null);
    return;
  }
  if (state.diffError) {
    if (summaryEl) setHtml(summaryEl, errorBoxHtml('无法加载差异', state.diffError, 'retry-diff'));
    if (listEl) setHtml(listEl, '');
    if (detailEl) setHtml(detailEl, '<div class="empty-hint">差异不可用</div>');
    renderDiffShots(null, null);
    return;
  }
  const diff = state.diff;
  if (!diff) {
    if (summaryEl) setHtml(summaryEl, '<div class="empty-hint">选择 A / B 版本开始对比</div>');
    if (listEl) setHtml(listEl, '');
    if (detailEl) setHtml(detailEl, '<div class="empty-hint">从左侧选择条目查看差异</div>');
    renderDiffShots(null, null);
    return;
  }
  if (summaryEl) setHtml(summaryEl, renderDiffSummaryHtml(diff));
  if (listEl) setHtml(listEl, renderDiffListHtml(diff));
  if (detailEl) setHtml(detailEl, '<div class="empty-hint">从左侧选择新增 / 删除 / 修改条目查看字段级差异与缩略图</div>');
  renderDiffShots(diff, null);
}

// ---------------------------------------------------------------------------
// Changelog
// ---------------------------------------------------------------------------

async function loadChangelog(force = false) {
  if (state.changelog && !force) return state.changelog;
  if (state.changelogPromise && !force) return state.changelogPromise;
  const promise = apiGet('/api/changelog')
    .then((data) => {
      state.changelog = data;
      state.changelogError = null;
      return data;
    })
    .catch((err) => {
      state.changelogError = errorMessage(err);
      return null;
    })
    .finally(() => {
      if (state.changelogPromise === promise) state.changelogPromise = null;
    });
  state.changelogPromise = promise;
  return promise;
}

function isEntryIdToken(token) {
  return /^(post|fx|cos|env|ui)\.[a-z0-9][a-z0-9_-]*(?:\.[a-z0-9][a-z0-9_-]*)*$/.test(token);
}

function entryLinkHtml(id, label) {
  return `<a href="#/catalog?entry=${esc(encodeURIComponent(id))}" data-entry-link="${esc(id)}">${esc(label == null ? id : label)}</a>`;
}

function renderRichText(text, ids, linked) {
  const raw = text == null ? '' : String(text);
  const parts = raw.split(/(`[^`]*`)/g);
  let html = '';
  for (const part of parts) {
    if (!part) continue;
    if (part.length >= 2 && part.startsWith('`') && part.endsWith('`')) {
      const token = part.slice(1, -1);
      if (isEntryIdToken(token)) {
        linked.add(token);
        html += entryLinkHtml(token, token);
      } else {
        html += `<code>${esc(token)}</code>`;
      }
    } else {
      html += esc(part);
    }
  }
  const missing = (Array.isArray(ids) ? ids : []).filter((id) => typeof id === 'string' && id && !linked.has(id));
  if (missing.length) {
    const links = missing.map((id) => {
      linked.add(id);
      return entryLinkHtml(id, id);
    }).join(' ');
    html += ` <span class="changelog-extra-links">${links}</span>`;
  }
  return html;
}

function renderChangelogEntryHtml(entry) {
  const date = entry.date || '';
  const title = entry.title || entry.rawHeading || '';
  const commit = entry.commit || '';
  const sections = Array.isArray(entry.sections) ? entry.sections : [];
  const linked = new Set();
  let body = '';
  if (sections.length) {
    body = sections.map((section) => {
      if (!section || typeof section !== 'object') return '';
      const label = section.label || '';
      const ids = Array.isArray(section.ids) ? section.ids : [];
      const text = renderRichText(section.text || '', ids, linked);
      return `<section class="changelog-section">${label ? `<h4>${esc(label)}</h4>` : ''}<div class="changelog-text">${text}</div></section>`;
    }).join('');
  } else {
    const ids = Array.isArray(entry.ids) ? entry.ids : [];
    body = `<section class="changelog-section"><div class="changelog-text">${renderRichText(entry.summary || '', ids, linked)}</div></section>`;
  }
  return `<article class="changelog-entry" data-date="${esc(date)}">
    <header class="changelog-head">
      <div class="changelog-date"><code>${esc(date || '—')}</code></div>
      <h3 class="changelog-title">${esc(title || '(无标题)')}</h3>
      ${commit ? `<span class="changelog-commit">commit <code>${esc(commit)}</code></span>` : ''}
    </header>
    <div class="changelog-sections">${body}</div>
  </article>`;
}

function renderChangelogView(data) {
  const listEl = $('#changelog-list');
  if (!listEl) return;
  if (!data) {
    setHtml(listEl, state.changelogError
      ? errorBoxHtml('无法加载迭代日志', state.changelogError, 'retry-changelog')
      : '<div class="empty-hint">加载迭代日志…</div>');
    return;
  }
  const entries = Array.isArray(data.entries) ? data.entries : [];
  if (!entries.length) {
    setHtml(listEl, '<div class="empty-hint">暂无迭代日志</div>');
    return;
  }
  setHtml(listEl, entries.map(renderChangelogEntryHtml).join(''));
}

// ---------------------------------------------------------------------------
// Actions & event bindings
// ---------------------------------------------------------------------------

function handleAction(action) {
  if (action === 'retry-overview') {
    loadOverview(true).then((data) => {
      if (state.route === 'overview') renderOverview(data);
    }).catch(reportError);
  } else if (action === 'retry-catalog') {
    state.catalogRendered = false;
    Promise.all([loadCatalog(true), loadPlatesManifest(true)]).then(([data]) => {
      if (state.route !== 'catalog') return;
      renderCatalogView();
      const entryParam = parseHash().params.get('entry');
      if (entryParam && data) selectEntry(entryParam, { fromRoute: true });
    }).catch(reportError);
  } else if (action === 'retry-history') {
    loadHistory(true).then((data) => {
      if (state.route !== 'history') return;
      renderHistoryView(data);
      if (data) syncHistorySelection(new URLSearchParams()).catch(reportError);
    }).catch(reportError);
  } else if (action === 'retry-diff') {
    loadDiff(state.historyA, state.historyB).catch(reportError);
  } else if (action === 'retry-changelog') {
    loadChangelog(true).then((data) => {
      if (state.route === 'changelog') renderChangelogView(data);
    }).catch(reportError);
  }
}

function bindEvents() {
  const themeBtn = $('#theme-toggle');
  if (themeBtn) themeBtn.addEventListener('click', toggleTheme);

  window.addEventListener('hashchange', () => {
    handleRoute().catch(reportError);
  });

  const search = $('#catalog-search');
  if (search) {
    search.addEventListener('input', (event) => {
      state.search = event.target.value || '';
      renderEntryList();
    });
  }
  const filterLayer = $('#filter-layer');
  if (filterLayer) {
    filterLayer.addEventListener('change', (event) => {
      state.filterLayer = event.target.value || '';
      renderEntryList();
    });
  }
  const filterStatus = $('#filter-status');
  if (filterStatus) {
    filterStatus.addEventListener('change', (event) => {
      state.filterStatus = event.target.value || '';
      renderEntryList();
    });
  }
  const filterPreview = $('#filter-preview');
  if (filterPreview) {
    filterPreview.addEventListener('change', (event) => {
      state.filterPreview = event.target.value || '';
      renderEntryList();
    });
  }
  const filterTag = $('#filter-tag');
  if (filterTag) {
    filterTag.addEventListener('change', (event) => {
      state.filterTag = event.target.value || '';
      renderEntryList();
    });
  }
  const filterChanged = $('#filter-changed');
  if (filterChanged) {
    filterChanged.addEventListener('change', (event) => {
      state.filterChanged = !!event.target.checked;
      renderEntryList();
    });
  }

  const entryList = $('#entry-list');
  if (entryList) {
    entryList.addEventListener('click', (event) => {
      const card = event.target.closest('[data-entry-id]');
      if (!card || !entryList.contains(card)) return;
      const id = card.dataset.entryId;
      if (id) selectEntry(id);
    });
  }

  const diffA = $('#diff-a');
  if (diffA) {
    diffA.addEventListener('change', (event) => {
      state.historyA = event.target.value || 'work';
      updateHistoryHash(state.historyA, state.historyB);
      renderWorkingNote(state.history);
      loadDiff(state.historyA, state.historyB);
    });
  }
  const diffB = $('#diff-b');
  if (diffB) {
    diffB.addEventListener('change', (event) => {
      state.historyB = event.target.value || 'work';
      updateHistoryHash(state.historyA, state.historyB);
      renderWorkingNote(state.history);
      loadDiff(state.historyA, state.historyB);
    });
  }
  const diffSwap = $('#diff-swap');
  if (diffSwap) {
    diffSwap.addEventListener('click', () => {
      if (!state.historyA || !state.historyB) return;
      const a = state.historyA;
      state.historyA = state.historyB;
      state.historyB = a;
      const selA = $('#diff-a');
      const selB = $('#diff-b');
      if (selA) selA.value = state.historyA;
      if (selB) selB.value = state.historyB;
      updateHistoryHash(state.historyA, state.historyB);
      renderWorkingNote(state.history);
      loadDiff(state.historyA, state.historyB);
    });
  }
  const diffLayer = $('#diff-layer');
  if (diffLayer) {
    diffLayer.addEventListener('change', (event) => {
      state.diffLayer = event.target.value || '';
      refreshDiffList();
    });
  }

  const diffList = $('#diff-list');
  if (diffList) {
    diffList.addEventListener('click', (event) => {
      const btn = event.target.closest('[data-diff-id]');
      if (!btn || !diffList.contains(btn)) return;
      const id = btn.dataset.diffId;
      if (id) selectDiffEntry(id);
    });
  }

  document.addEventListener('change', (event) => {
    const target = event.target;
    if (!(target instanceof Element) || !previewSession) return;
    if (target.id === 'preview-bg') previewSession.setBackground(target.checked).catch(reportError);
    else if (target.id === 'preview-loop') previewSession.setLoop(target.checked);
    else if (target.id === 'preview-sound') previewSession.setSound(target.checked);
    else if (target.id === 'preview-plate-preset') previewSession.setPlatePreset(target.value).catch(reportError);
    else if (target.id === 'preview-bg-style') previewSession.setStyle(target.value).catch(reportError);
    else if (target.id === 'preview-post-mode') previewSession.setPostMode(target.value).catch(reportError);
  });

  document.addEventListener('click', (event) => {
    const target = event.target;
    if (!(target instanceof Element)) return;

    const toggle = target.closest('[data-source-toggle]');
    if (toggle) {
      const entry = currentEntry();
      if (entry) toggleSourceExcerpt(entry, Number(toggle.dataset.sourceToggle));
      return;
    }

    const clickLayer = target.closest('#preview-click-layer');
    if (clickLayer) {
      if (previewSession) previewSession.restart().catch(reportError);
      return;
    }

    const playBtn = target.closest('#preview-play');
    if (playBtn) {
      if (previewSession) previewSession.togglePause();
      return;
    }

    const runBtn = target.closest('#preview-run');
    if (runBtn) {
      const entry = currentEntry();
      if (previewSession && entry && previewSession.entry && previewSession.entry.id === entry.id) previewSession.restart().catch(reportError);
      else if (entry && entry.preview && entry.preview.mode === 'live') startPreview(entry).catch(reportError);
      return;
    }

    const resetBtn = target.closest('#preview-reset');
    if (resetBtn) {
      const entry = currentEntry();
      if (entry) handleResetPreview(entry).catch(reportError);
      return;
    }

    const openBtn = target.closest('#preview-open');
    if (openBtn) {
      const entry = currentEntry();
      if (!entry) return;
      const mode = entry.preview && entry.preview.mode;
      if (mode === 'live') {
        window.open('/preview.html?id=' + encodeURIComponent(entry.id), '_blank', 'noopener');
      } else {
        const media = mediaUrlFor(entry);
        if (media) window.open(media, '_blank', 'noopener');
      }
      return;
    }

    const actionBtn = target.closest('[data-action]');
    if (actionBtn) {
      handleAction(actionBtn.dataset.action);
      return;
    }

    const setA = target.closest('[data-set-rev-a]');
    if (setA) {
      setHistoryRev('a', setA.dataset.setRevA);
      return;
    }
    const setB = target.closest('[data-set-rev-b]');
    if (setB) {
      setHistoryRev('b', setB.dataset.setRevB);
    }
  });
}

function init() {
  initTheme();
  bindEvents();
  handleRoute().catch(reportError);
}

init();
