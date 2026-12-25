// ==================== ui.js ====================
// ============================================================================
// ui.js — DOM HUD, title, countdown, banners, enemy tags, results sequence
// ============================================================================
const UI = {
  tags: [], humanTags: [], nitroCells: [], markers: [], feedCount: 0,
  resultTimers: [], resultRAF: 0, resultPool: null, bannerTimer: 0, comboBumpTimer: 0, cdTimer: 0, cdHideTimer: 0,
  lastDistrict: -1, resultsReady: false, bestShown: false,
  wardrobeOpen: false, wdTab: 'ach', wdCat: 'all', wdSlot: 'head', wdFocusItem: null,
  wdSaveMode: null, wdPending: null, _wdScrollFocus: false, _wdKeysBound: false,
  achToastQueue: [], achToastActive: 0, achToastTimers: [],
  el: null, perfOpen: false, perfLast: 0, perf: {}, _qualBound: false, qualityId: '',
};
const $id = id => document.getElementById(id);
const BIKE_ACCENTS = ['#24f0ff', '#ff6a2a', '#b7ff3c'];

// ---------------------------------------------------------------------------
// Difficulty UI helpers (3-tier: normal / hard / nightmare)
// ---------------------------------------------------------------------------
const DIFF_ORDER = ['normal', 'hard', 'nightmare'];
const DIFF_FALLBACK = {
  normal: { id: 'normal', name: '标准狂飙', en: 'STANDARD', short: '标准', desc: '均衡对抗 · 推荐体验', scoreMult: 1.0 },
  hard: { id: 'hard', name: '地狱暴走', en: 'INFERNO', short: '地狱', desc: '高烈度追逐 · 得分 +25%', scoreMult: 1.25 },
  nightmare: { id: 'nightmare', name: '噩梦暴走', en: 'NIGHTMARE', short: '噩梦', desc: '原版极限 · 得分 +50%', scoreMult: 1.50 },
};
const DIFF_SHORT_DESC = { normal: '均衡对抗', hard: '高烈度 · +25%分', nightmare: '原版极限 · +50%分' };

function uiGetMP() {
  try { return typeof MP !== 'undefined' && MP ? MP : null; } catch (e) { return null; }
}
function uiNormDiffId(id) {
  if (id === 'standard') return 'normal';
  if (id === 'hell') return 'hard';
  return (id === 'hard' || id === 'nightmare') ? id : 'normal';
}
function uiDiffIds() {
  // Read the live preset order when DIFFICULTY_PRESETS exposes all 3 tiers;
  // otherwise keep the 3-tier fallback so the UI never regresses to 2 cards.
  try {
    if (typeof DIFFICULTY_PRESETS !== 'undefined' && DIFFICULTY_PRESETS && DIFFICULTY_PRESETS.nightmare) {
      const known = DIFF_ORDER.filter(id => DIFFICULTY_PRESETS[id]);
      const extra = Object.keys(DIFFICULTY_PRESETS).filter(id => !DIFF_ORDER.includes(id));
      const ids = known.concat(extra);
      if (ids.length) return ids;
    }
  } catch (e) { /* early call fallback */ }
  return DIFF_ORDER.slice();
}
function uiDiffBonusPct(id, preset) {
  const mult = preset && preset.scoreMult;
  if (mult && mult > 1) return Math.round((mult - 1) * 100);
  return id === 'nightmare' ? 50 : id === 'hard' ? 25 : 0;
}
function uiDiffPreset(id) {
  const key = uiNormDiffId(id);
  let p = null;
  try {
    if (typeof DIFFICULTY_PRESETS !== 'undefined' && DIFFICULTY_PRESETS && DIFFICULTY_PRESETS[key]) p = DIFFICULTY_PRESETS[key];
  } catch (e) { /* early call fallback */ }
  if ((!p || !p.name) && typeof getDifficultyPreset === 'function') {
    try {
      const g = getDifficultyPreset(key);
      if (g && g.name && (!g.id || g.id === key)) p = g;
    } catch (e) { /* early call fallback */ }
  }
  return (p && p.name) ? p : DIFF_FALLBACK[key];
}
function uiDiffActiveId() {
  if (typeof getDifficultyId === 'function') {
    try { return uiNormDiffId(getDifficultyId()); } catch (e) { /* ignore */ }
  }
  try { return uiNormDiffId(typeof G !== 'undefined' && G ? G.difficulty : null); } catch (e) { return 'normal'; }
}
function uiDiffPendingId(curId) {
  if (typeof getPendingDifficultyId === 'function') {
    try { return uiNormDiffId(getPendingDifficultyId()); } catch (e) { /* ignore */ }
  }
  return curId;
}
function uiApplyDiffClass(el, diffId) {
  if (!el) return;
  const id = uiNormDiffId(diffId);
  el.classList.toggle('normal', id === 'normal');
  el.classList.toggle('hard', id === 'hard');
  el.classList.toggle('nightmare', id === 'nightmare');
}

function uiInitDifficultyControls() {
  const bind = (wrapId, handler) => {
    const wrap = $id(wrapId);
    if (!wrap || wrap._diffBound) return;
    wrap._diffBound = true;
    wrap.addEventListener('click', (e) => {
      const btn = e.target && e.target.closest ? e.target.closest('[data-diff-id]') : null;
      if (!btn || !wrap.contains(btn) || btn.disabled) return;
      handler(uiNormDiffId(btn.dataset.diffId));
    });
  };
  const apply = (id, opts) => {
    id = uiNormDiffId(id);
    let handled = false;
    if (typeof setDifficulty === 'function') {
      try { setDifficulty(id, opts); handled = true; } catch (e) { handled = false; }
    }
    if (!handled) {
      try {
        if (typeof G !== 'undefined' && G) {
          G.difficulty = id;
          const mp = uiGetMP();
          if (mp && mp.active && mp.role === 'host' && G.state === 'results') mp.nextDifficulty = id;
        }
      } catch (e) { /* ignore */ }
    }
    uiSyncDifficulty();
  };
  bind('diff-select', (id) => {
    if (G.state !== 'title') return;
    const mp = uiGetMP();
    if (mp && (mp.active || mp.uiOpen)) return;
    apply(id);
    SFX.init(); SFX.click();
  });
  bind('lan-host-diff', (id) => {
    apply(id);
    SFX.init(); SFX.click();
  });
  bind('res-diff-list', (id) => {
    if (typeof G !== 'undefined' && G && G.state !== 'results') return;
    const mp = uiGetMP();
    if (mp && mp.active && mp.role === 'guest') return;
    // Allow host/solo changes as soon as the results panel is shown (not only after intro animation).
    apply(id, { force: true });
    SFX.init(); SFX.click();
  });
  // Defensive sync when LAN views switch (main.js controllers may also call uiSyncDifficulty).
  for (const id of ['btn-lan-host', 'btn-lan-guest', 'btn-lan-choice-back', 'btn-lan-close', 'btn-lan-leave', 'btn-lan-guest-back', 'btn-lan-join']) {
    const el = $id(id);
    if (!el || el._diffSyncBound) continue;
    el._diffSyncBound = true;
    el.addEventListener('click', () => { setTimeout(uiSyncDifficulty, 0); });
  }
}

function uiSyncDifficulty() {
  const ids = uiDiffIds();
  const curId = uiDiffActiveId();
  const nextId = uiDiffPendingId(curId);
  const curPreset = uiDiffPreset(curId);
  const nextPreset = uiDiffPreset(nextId);
  const curPct = uiDiffBonusPct(curId, curPreset);
  const mp = uiGetMP();
  const inMp = !!(mp && (mp.active || mp.uiOpen));
  if (typeof document !== 'undefined' && document.documentElement) document.documentElement.dataset.diff = curId;

  // Title screen picker (same disable rule as #map-select)
  const diffSel = $id('diff-select');
  if (diffSel) {
    let html = '';
    for (const id of ids) {
      const p = uiDiffPreset(id);
      const active = id === curId;
      const desc = DIFF_SHORT_DESC[id] || p.desc || '';
      html += `<button type="button" class="diff-card ${id}${active ? ' active' : ''}" data-diff-id="${id}" aria-pressed="${active ? 'true' : 'false'}"${inMp ? ' disabled' : ''}>`
        + `<span class="dc-top"><span class="dc-name">${p.name}</span><span class="dc-en">${p.en || ''}</span></span>`
        + `<span class="dc-desc">${desc}</span></button>`;
    }
    diffSel.innerHTML = html;
  }

  // LAN host lobby picker
  const hostDiff = $id('lan-host-diff');
  if (hostDiff) {
    let html = '';
    for (const id of ids) {
      const p = uiDiffPreset(id);
      const active = id === curId;
      const pct = uiDiffBonusPct(id, p);
      html += `<button type="button" class="diff-pill ${id}${active ? ' active' : ''}" data-diff-id="${id}" aria-pressed="${active ? 'true' : 'false'}">`
        + `${p.name}${pct > 0 ? ` <small>+${pct}%</small>` : ''}</button>`;
    }
    hostDiff.innerHTML = html;
  }

  // LAN guest lobby badge
  const guestBadge = $id('lan-guest-diff-badge');
  if (guestBadge) {
    guestBadge.textContent = curPreset.name;
    uiApplyDiffClass(guestBadge, curId);
  }

  // Countdown badge (sibling after #cd-top so mapruntime.js innerHTML overwrite cannot clobber it)
  const cdBadge = $id('cd-diff-badge');
  if (cdBadge) {
    cdBadge.textContent = curPct > 0 ? `${curPreset.name} · +${curPct}% 得分` : curPreset.name;
    uiApplyDiffClass(cdBadge, curId);
  }

  // Race HUD micro badge (inline in .tl-label, adds zero vertical height)
  const hudBadge = $id('hud-diff-badge');
  if (hudBadge) {
    hudBadge.textContent = curPreset.short || (curId === 'nightmare' ? '噩梦' : curId === 'hard' ? '地狱' : '标准');
    uiApplyDiffClass(hudBadge, curId);
  }

  // Results next-race difficulty row
  const resRow = $id('res-diff-row');
  const resList = $id('res-diff-list');
  if (resRow) {
    resRow.classList.remove('hidden');
    resRow.setAttribute('aria-hidden', 'false');
  }
  if (resList) {
    const guest = !!(mp && mp.active && mp.role === 'guest');
    if (guest) {
      resList.innerHTML = `<span class="diff-badge ${nextId}">房主已选 · ${nextPreset.name}</span>`;
      resList.classList.add('diff-readonly');
    } else {
      resList.classList.remove('diff-readonly');
      let html = '';
      for (const id of ids) {
        const p = uiDiffPreset(id);
        const active = id === nextId;
        html += `<button type="button" class="rmp-btn diff-btn ${id}${active ? ' active' : ''}" data-diff-id="${id}" aria-pressed="${active ? 'true' : 'false'}">${p.name}</button>`;
      }
      resList.innerHTML = html;
    }
  }
}

// ---------------------------------------------------------------------------
// Quality tier UI helpers (3-tier: ultra / high / fast)
// ---------------------------------------------------------------------------
const QUALITY_ORDER = ['ultra', 'high', 'fast'];
const QUALITY_FALLBACK = {
  ultra: { id: 'ultra', name: '原汁极致', en: 'ULTRA', desc: '原汁粒子与最远视距', viewDist: 620 },
  high: { id: 'high', name: '高画质', en: 'HIGH', desc: '均衡画质 · 推荐体验', viewDist: 460 },
  fast: { id: 'fast', name: '极速', en: 'FAST', desc: '高帧优先 · 轻量特效', viewDist: 320 },
};
function uiQualityIds() {
  try {
    if (typeof QUALITY_PRESETS !== 'undefined' && QUALITY_PRESETS) {
      const known = QUALITY_ORDER.filter(id => QUALITY_PRESETS[id]);
      if (known.length) return known;
    }
  } catch (e) { /* early fallback */ }
  return QUALITY_ORDER.slice();
}
function uiQualityPreset(id) {
  const key = QUALITY_ORDER.indexOf(id) >= 0 ? id : 'high';
  try {
    if (typeof getQualityPreset === 'function') {
      const p = getQualityPreset(key);
      if (p && p.name) return p;
    }
  } catch (e) { /* early fallback */ }
  try {
    if (typeof QUALITY_PRESETS !== 'undefined' && QUALITY_PRESETS && QUALITY_PRESETS[key]) return QUALITY_PRESETS[key];
  } catch (e) { /* early fallback */ }
  return QUALITY_FALLBACK[key];
}
function uiQualityActiveId() {
  try {
    if (typeof getQualityId === 'function') {
      const id = getQualityId();
      if (QUALITY_ORDER.indexOf(id) >= 0) return id;
    }
  } catch (e) { /* fallback */ }
  try {
    if (typeof R !== 'undefined' && R && QUALITY_ORDER.indexOf(R.quality) >= 0) return R.quality;
  } catch (e) { /* fallback */ }
  return 'high';
}
function uiSyncQuality() {
  const curId = uiQualityActiveId();
  UI.qualityId = curId;
  const ids = uiQualityIds();
  const sig = ids.join(',');
  for (const wrapId of ['title-quality', 'pause-quality']) {
    const wrap = $id(wrapId);
    if (!wrap) continue;
    if (wrap._qualKey === curId && wrap._qualSig === sig) continue;
    wrap._qualKey = curId;
    wrap._qualSig = sig;
    let html = '';
    for (const id of ids) {
      const p = uiQualityPreset(id);
      const active = id === curId;
      html += `<button type="button" class="qual-btn ${id}${active ? ' active' : ''}" data-qual-id="${id}" aria-pressed="${active ? 'true' : 'false'}" title="${p.desc || p.name || ''}"><span>${p.name || id}</span>${p.en ? `<small>${p.en}</small>` : ''}</button>`;
    }
    wrap.innerHTML = html;
  }
  try {
    if (typeof document !== 'undefined' && document.documentElement) document.documentElement.dataset.quality = curId;
  } catch (e) { /* ignore */ }
}
function uiApplyQuality(id) {
  if (QUALITY_ORDER.indexOf(id) < 0) return false;
  let ok = false;
  if (typeof setQualityTier === 'function') {
    try { ok = setQualityTier(id) !== false; } catch (e) { ok = false; }
  }
  uiSyncQuality();
  return ok;
}
function uiInitQualityControls() {
  if (UI._qualBound) return;
  UI._qualBound = true;
  for (const wrapId of ['title-quality', 'pause-quality']) {
    const wrap = $id(wrapId);
    if (!wrap) continue;
    wrap.addEventListener('click', (e) => {
      const btn = e.target && e.target.closest ? e.target.closest('[data-qual-id]') : null;
      if (!btn || !wrap.contains(btn) || btn.disabled) return;
      if (typeof SFX !== 'undefined' && SFX) { SFX.init(); SFX.click(); }
      uiApplyQuality(btn.dataset.qualId);
    });
  }
}

// ---------------------------------------------------------------------------
// Cached HUD element refs + Perf monitor overlay (F3)
// ---------------------------------------------------------------------------
function uiCacheEls() {
  const el = UI.el || (UI.el = {});
  el.posNum = $id('pos-num');
  el.posOf = $id('pos-of');
  el.raceTime = $id('race-time');
  el.scoreNow = $id('score-now');
  el.districtIdx = $id('district-idx');
  el.districtName = $id('district-name');
  el.districtEn = $id('district-en');
  el.progressPlayer = $id('progress-player');
  el.distNow = $id('dist-now');
  el.bossBar = $id('boss-bar');
  el.bossHpFill = $id('boss-hp-fill');
  el.bossHpTxt = $id('boss-hp-txt');
  el.hpFill = $id('hp-fill');
  el.hpLag = $id('hp-lag');
  el.hpTxt = $id('hp-txt');
  el.hpBarParent = el.hpFill ? el.hpFill.parentElement : null;
  el.guardFill = $id('guard-fill');
  el.guardVal = $id('guard-val');
  el.speedNum = $id('speed-num');
  el.speedArc = $id('speed-arc');
  el.gear = $id('gear');
  el.speedo = $id('speedo');
  el.boostTag = $id('boost-tag');
  el.nitroWrap = $id('nitro-wrap');
  el.comboBox = $id('combo-box');
  el.comboNum = $id('combo-num');
  el.comboTimeFill = $id('combo-time-fill');
  el.odBox = $id('overdrive-box');
  el.odFill = $id('od-fill');
  el.odPct = $id('od-pct');
  el.odLabel = $id('od-label');
  el.hudHint = $id('hud-hint');
  el.hintQLabel = $id('hint-q-label');
  el.hintELabel = $id('hint-e-label');
  el.threatL = $id('threat-left');
  el.threatR = $id('threat-right');
  el.hudStandings = $id('hud-standings');
  el.radioBubbles = $id('radio-bubbles');
  el.perfHud = $id('perf-hud');
  el.hudItemBtn = $id('hud-item-btn');
  el.itemSlotIcon = $id('item-slot-icon');
  el.itemSlotName = $id('item-slot-name');
  el.hudBuffs = $id('hud-buffs');
  return el;
}
function uiInitPerfHud() {
  const el = UI.el || uiCacheEls();
  const hud = el.perfHud;
  if (!hud) return;
  if (!hud._perfBuilt) {
    hud._perfBuilt = true;
    hud.innerHTML = '<div class="perf-cell"><span class="ph-k">FPS</span><b id="ph-fps">--</b><span class="ph-dim" id="ph-ms">--ms</span></div>'
      + '<div class="perf-cell"><span class="ph-k">CALLS</span><b id="ph-calls">0</b></div>'
      + '<div class="perf-cell"><span class="ph-k">PARTS</span><b id="ph-parts">0</b></div>'
      + '<div class="perf-cell"><span class="ph-k">CHUNKS</span><b id="ph-chunks">0/0</b></div>'
      + '<div class="perf-cell perf-wide"><span class="ph-k">QUALITY</span><b id="ph-qual">高画质</b><span class="ph-dim ph-scale">SCALE <span id="ph-scale">100%</span></span></div>';
  }
  el.perfFps = $id('ph-fps');
  el.perfMs = $id('ph-ms');
  el.perfCalls = $id('ph-calls');
  el.perfParts = $id('ph-parts');
  el.perfChunks = $id('ph-chunks');
  el.perfQual = $id('ph-qual');
  el.perfScale = $id('ph-scale');
  hud.classList.add('hidden');
  hud.setAttribute('aria-hidden', 'true');
  UI.perfOpen = false;
}
function uiTogglePerfHud(force) {
  const next = force === undefined ? !UI.perfOpen : !!force;
  UI.perfOpen = next;
  const hud = (UI.el && UI.el.perfHud) || $id('perf-hud');
  if (hud) {
    hud.classList.toggle('hidden', !next);
    hud.setAttribute('aria-hidden', next ? 'false' : 'true');
  }
  UI.perfLast = 0;
  if (next) uiUpdatePerfHud((typeof performance !== 'undefined' && performance.now) ? performance.now() : 0);
  return next;
}
function uiUpdatePerfHud(nowMs) {
  if (!UI.perfOpen) return;
  const now = (typeof nowMs === 'number' && nowMs > 0) ? nowMs : ((typeof performance !== 'undefined' && performance.now) ? performance.now() : 0);
  if (UI.perfLast && now - UI.perfLast < 250) return;
  UI.perfLast = now;
  const el = UI.el || {};
  const cache = UI.perf || (UI.perf = {});
  const g = (typeof G !== 'undefined' && G) ? G : null;
  const r = (typeof R !== 'undefined' && R) ? R : null;
  const fps = Math.round((g && g._fps) || 0);
  const ft = (g && g._ft) || 0;
  const calls = (r && r.stats && r.stats.calls) || 0;
  let parts = 0;
  if (typeof PARTS !== 'undefined' && PARTS) {
    parts = (typeof PARTS.count === 'number') ? PARTS.count : ((PARTS.list && PARTS.list.length) || 0);
  }
  let built = 0, total = 0;
  if (typeof WORLD !== 'undefined' && WORLD) {
    if (WORLD.chunks) total = WORLD.chunks.length || 0;
    built = (typeof WORLD.builtCount === 'number') ? WORLD.builtCount : total;
  }
  const qId = uiQualityActiveId();
  const qName = uiQualityPreset(qId).name || qId;
  const scale = Math.round(((r && typeof r.renderScale === 'number') ? r.renderScale : 1) * 100);
  const fpsStr = fps > 0 ? String(fps) : '--';
  const msStr = ft > 0 ? ft.toFixed(1) + 'ms' : '--ms';
  if (cache.fps !== fpsStr && el.perfFps) { cache.fps = fpsStr; el.perfFps.textContent = fpsStr; }
  if (cache.ms !== msStr && el.perfMs) { cache.ms = msStr; el.perfMs.textContent = msStr; }
  const cls = fps <= 0 ? '' : (fps >= 55 ? 'good' : (fps >= 35 ? 'mid' : 'bad'));
  if (cache.fpsCls !== cls && el.perfFps) {
    cache.fpsCls = cls;
    el.perfFps.classList.remove('fps-good', 'fps-mid', 'fps-bad');
    if (cls) el.perfFps.classList.add('fps-' + cls);
  }
  const callsStr = String(calls);
  if (cache.calls !== callsStr && el.perfCalls) { cache.calls = callsStr; el.perfCalls.textContent = callsStr; }
  const partsStr = String(parts);
  if (cache.parts !== partsStr && el.perfParts) { cache.parts = partsStr; el.perfParts.textContent = partsStr; }
  const chunksStr = built + ' / ' + total;
  if (cache.chunks !== chunksStr && el.perfChunks) { cache.chunks = chunksStr; el.perfChunks.textContent = chunksStr; }
  if (cache.qual !== qName && el.perfQual) { cache.qual = qName; el.perfQual.textContent = qName; }
  const scaleStr = scale + '%';
  if (cache.scale !== scaleStr && el.perfScale) { cache.scale = scaleStr; el.perfScale.textContent = scaleStr; }
}

function uiInit() {
  // speedo ticks
  const ticks = $id('speed-ticks');
  if (ticks) {
    let html = '';
    for (let i = 0; i <= 16; i++) {
      const a = (140 + (i / 16) * 260) * Math.PI / 180;
      const major = i % 4 === 0;
      const r0 = major ? 68 : 72, r1 = major ? 77 : 76;
      const x0 = 100 + Math.cos(a) * r0, y0 = 100 + Math.sin(a) * r0;
      const x1 = 100 + Math.cos(a) * r1, y1 = 100 + Math.sin(a) * r1;
      html += `<line x1="${x0.toFixed(1)}" y1="${y0.toFixed(1)}" x2="${x1.toFixed(1)}" y2="${y1.toFixed(1)}" class="${major ? 'major' : ''}"/>`;
    }
    ticks.innerHTML = html;
  }
  // nitro cells
  const nc = $id('nitro-cells');
  UI.nitroCells = [];
  if (nc) {
    let html = '';
    for (let i = 0; i < 14; i++) html += '<i></i>';
    nc.innerHTML = html;
    UI.nitroCells = Array.from(nc.children);
  }
  uiCacheEls();
  uiInitPerfHud();
  uiInitQualityControls();
  // bike cards
  buildBikeCards();
  uiRebuildRacers();
  // buttons
  $id('btn-start').addEventListener('click', () => { if (G.state === 'title') { SFX.init(); startRace(); } });
  $id('btn-lan').addEventListener('click', () => { SFX.init(); SFX.click(); mpOpenLanUI(); uiSyncDifficulty(); });
  $id('btn-retry').addEventListener('click', () => { if (G.state === 'results' && UI.resultsReady && !(MP.active && MP.role === 'guest')) { SFX.init(); startRace(); } });
  $id('btn-garage').addEventListener('click', () => { if (G.state === 'results') { SFX.click(); if (MP.active) mpOpenLeave(); else returnToTitle(); } });
  $id('btn-resume').addEventListener('click', () => { SFX.click(); resumeGame(); });
  $id('btn-pause-restart').addEventListener('click', () => { SFX.click(); uiLeavePause(); SFX.pause(false); startRace(); });
  $id('btn-pause-quit').addEventListener('click', () => { SFX.click(); uiLeavePause(); SFX.pause(false); returnToTitle(); });
  $id('btn-pause-hud').addEventListener('click', () => { if (MP.active) mpOpenLeave(); else pauseGame(); });
  $id('btn-mute').addEventListener('click', () => { const m = SFX.toggleMute(); uiUpdateMute(m); });
  const itemBtn = $id('hud-item-btn');
  if (itemBtn) {
    itemBtn.addEventListener('click', (e) => {
      if (e.currentTarget && e.currentTarget.blur) e.currentTarget.blur();
      if (G.state === 'race') {
        if (MP.active && MP.role === 'guest') { if (typeof mpGuestUseItem === 'function') mpGuestUseItem(); }
        else if (typeof useActiveItem === 'function') useActiveItem(G.player);
      }
    });
  }
  uiUpdateMute(SFX.isMuted ? SFX.isMuted() : false);
  uiOnBikeChange(0);
  mpUiInit();
  refreshMapSelector();
  uiInitDifficultyControls();
  uiSyncDifficulty();
  uiSyncQuality();
  _wdInitBindings();
  uiRefreshAchBadge();
}

function uiRebuildRacers() {
  UI.lastDistrict = -1;
  _hudCache = {};
  // progress markers
  const pm = $id('progress-markers');
  UI.markers = [];
  if (pm) {
    pm.innerHTML = '';
    for (const ai of G.ais) {
      const el = document.createElement('div');
      el.className = 'pmark' + (ai.boss ? ' boss' : '');
      el.style.setProperty('--c', ai.tierColor);
      pm.appendChild(el);
      UI.markers.push(el);
    }
  }
  // enemy tags
  const wu = $id('world-ui');
  for (const t of UI.tags) t.root.remove();
  for (const t of UI.humanTags || []) t.root.remove();
  for (const el of wu.querySelectorAll('.pop')) el.remove();
  const radioBubbles = (UI.el && UI.el.radioBubbles) || $id('radio-bubbles');
  if (radioBubbles) radioBubbles.textContent = '';
  _hudCache.radioKey = '';
  UI.tags = [];
  for (const ai of G.ais) {
    const el = document.createElement('div');
    el.className = 'etag tier' + ai.tier + (ai.boss ? ' boss' : '');
    el.innerHTML = `<div class="et-bubble"><span></span></div><div class="et-alert"><b>!</b><em></em></div><div class="et-row"><span class="et-tier" style="--tc:${ai.tierColor}">${ai.tierLabel}</span><span class="et-name">${ai.name}</span></div><div class="et-bar"><i></i></div>`;
    wu.appendChild(el);
    UI.tags.push({ root: el, bar: el.querySelector('.et-bar i'), em: el.querySelector('.et-alert em'), alert: el.querySelector('.et-alert'), bubble: el.querySelector('.et-bubble'), bubbleSpan: el.querySelector('.et-bubble span'), _tone: '', _bubbleText: '', _x: -9999, _y: -9999, _hpW: '', _on: false, _windup: false, _heavy: false, _speaking: false, _em: '' });
  }
  // other human riders' name tags
  UI.humanTags = [];
  for (let s = 0; s < SEAT_COLORS.length; s++) {
    const el = document.createElement('div');
    el.className = 'htag';
    el.style.setProperty('--hc', seatColor(s).css);
    el.innerHTML = '<div class="ht-row"><i class="ht-gem"></i><span class="ht-name"></span></div>';
    wu.appendChild(el);
    UI.humanTags.push({ root: el, name: el.querySelector('.ht-name'), _x: -9999, _y: -9999, _name: '', _on: false, _drop: false });
  }
}

function buildBikeCards() {
  const wrap = $id('bike-cards');
  if (!wrap) return;
  wrap.innerHTML = '';
  BIKE_SPECS.forEach((spec, i) => {
    const card = document.createElement('button');
    card.className = 'bike-card' + (i === 0 ? ' active' : '');
    card.type = 'button';
    card.style.background = BIKE_CARD_GRAD[i];
    card.style.setProperty('--card-accent', BIKE_ACCENTS[i]);
    const rows = [['极速', spec.rating.speed], ['加速', spec.rating.accel], ['操控', spec.rating.handling], ['装甲', spec.rating.armor]];
    let stats = '';
    for (const [label, val] of rows) {
      let pips = '';
      for (let k = 1; k <= 5; k++) pips += `<i class="${k <= val ? 'on' : ''}"></i>`;
      stats += `<div class="bc-stat"><em>${label}</em><span class="bc-pips">${pips}</span></div>`;
    }
    card.innerHTML = `<div class="bc-top"><span class="bc-emblem">${spec.emblem}</span><span class="bc-class">${spec.cls}</span></div>
      <div class="bc-name">${spec.name}</div><div class="bc-en">${spec.en}</div><div class="bc-stats">${stats}</div>`;
    card.addEventListener('click', () => { if (G.state === 'title') selectBike(i); });
    card.addEventListener('dblclick', () => { if (G.state === 'title') { SFX.init(); startRace(); } });
    wrap.appendChild(card);
  });
}

function uiOnBikeChange(idx) {
  const cards = document.querySelectorAll('.bike-card');
  cards.forEach((c, i) => c.classList.toggle('active', i === idx));
  const spec = BIKE_SPECS[idx];
  const tagline = activeMapId === 'neon' ? spec.tagline : spec.tagline.replace('夜之城', currentMap().name);
  const desc = $id('bike-desc');
  if (desc) desc.innerHTML = `<b style="color:${BIKE_ACCENTS[idx]}">${spec.name} · ${spec.cls}</b> — ${tagline}`;
  const em = $id('hud-bike-emblem'), nm = $id('hud-bike-name'), cl = $id('hud-bike-cls');
  if (em) { em.textContent = spec.emblem; em.style.background = `linear-gradient(135deg, ${BIKE_ACCENTS[idx]}, #3f6dff)`; }
  if (nm) nm.textContent = spec.name;
  if (cl) cl.textContent = spec.cls;
  const th = document.querySelector('.hud-bl');
  if (th) th.style.borderLeftColor = BIKE_ACCENTS[idx];
  const bd = $id('hud-bike-desc');
}

function uiUpdateMute(muted) {
  const b = $id('btn-mute');
  if (b) b.textContent = muted ? '✕ 音效 关' : '♪ 音效 开';
  const a = $id('audio-state');
  if (a) a.textContent = muted ? '✕ 已静音' : '♪ 音频待机';
}
function uiAudioState(text) { const a = $id('audio-state'); if (a) a.textContent = text; }

function uiRefreshBest() {
  const best = G.best;
  const txt = best ? `${best.grade} · ${fmtNum(best.score)} 分 · ${best.title}` : '暂无纪录 · 等你来写';
  const tb = $id('title-best'); if (tb) tb.textContent = txt;
  const bh = $id('best-hud'); if (bh) bh.innerHTML = best ? `最佳 <b style="color:var(--gold)">${best.grade}</b> · ${fmtNum(best.score)}` : '最佳 —';
}

function uiEnterTitle() {
  UI.resultsReady = false;
  clearResultTimers();
  clearCountdownTimers();
  _hudCache = {};
  $id('title').classList.remove('hidden');
  for (const id of ['countdown', 'hud', 'pause', 'finish-cine', 'results', 'lan', 'mp-wait', 'mp-leave']) { const el = $id(id); if (el) el.classList.add('hidden'); }
  $id('finish-cine').classList.remove('show');
  $id('results').classList.remove('active', 'slam', 'ready');
  $id('banner').className = '';
  $id('feed').innerHTML = '';
  hideAllTags();
  uiClearLiveStandings();
  uiHideThreats();
  UI.lastDistrict = -1;
  uiRefreshBest();
  uiOnBikeChange(G.bikeIdx);
  uiSyncDifficulty();
  uiSyncQuality();
  uiCloseWardrobe();
  uiRefreshAchBadge();
  if (UI.wdPending) {
    const pending = UI.wdPending;
    UI.wdPending = null;
    if (G.state === 'title') {
      if (pending.itemId && pending.slot && _wdItemUnlocked(pending.itemId) && typeof achEquip === 'function') {
        try { achEquip(pending.slot, pending.itemId); } catch (e) { /* ignore */ }
      }
      uiOpenWardrobe(pending.tab || 'cos', pending.slot || null, pending.itemId || null);
    }
  }
}

function uiEnterCountdown() {
  clearResultTimers();
  clearCountdownTimers();
  const inMp = !!MP.active;
  $id('btn-pause-label').textContent = inMp ? 'Ⅱ 离开' : 'Ⅱ 暂停';
  $id('btn-pause-hud').title = inMp ? '离开对局 (ESC)' : '暂停 (ESC)';
  uiCloseWardrobe();
  UI.wdPending = null;
  $id('title').classList.add('hidden');
  for (const id of ['results', 'pause', 'finish-cine', 'lan', 'mp-wait', 'mp-leave']) { const el = $id(id); if (el) el.classList.add('hidden'); }
  const cd = $id('countdown');
  cd.classList.remove('hidden', 'leaving');
  const num = $id('cd-num');
  num.textContent = 'READY'; num.className = 'cd-num ready';
  $id('cd-label').textContent = '引擎点火';
  $id('hud').classList.add('hidden');
  $id('feed').innerHTML = '';
  $id('banner').className = '';
  hideAllTags(); uiHideThreats();
  UI.lastDistrict = -1;
  uiRefreshBest();
  uiSyncDifficulty();
}
function uiSetCountdown(text, label) {
  const cd = $id('countdown');
  cd.classList.remove('hidden', 'leaving');
  const num = $id('cd-num');
  num.textContent = text;
  const isGo = text === '暴走!';
  num.className = 'cd-num' + (isGo ? ' go' : '');
  void num.offsetWidth;
  num.classList.add('cd-pop');
  $id('cd-label').textContent = label || '';
  if (isGo) { fxFlash(0.12); }
}
function uiHideCountdownGo() {
  const cd = $id('countdown');
  clearCountdownTimers();
  UI.cdTimer = setTimeout(() => {
    cd.classList.add('leaving');
    UI.cdHideTimer = setTimeout(() => { cd.classList.add('hidden'); cd.classList.remove('leaving'); }, 400);
  }, 420);
}
function clearCountdownTimers() {
  clearTimeout(UI.cdTimer);
  clearTimeout(UI.cdHideTimer);
  UI.cdTimer = 0;
  UI.cdHideTimer = 0;
}

function uiShowHud(v) {
  const h = $id('hud');
  if (!h) return;
  if (v) { h.classList.remove('hidden'); h.style.animation = 'none'; void h.offsetWidth; h.style.animation = ''; }
  else h.classList.add('hidden');
}

function uiEnterPause() {
  const p = G.player;
  const box = $id('pause-stats');
  box.innerHTML = `<div>当前名次<b>第 ${G.rank} 名 / ${G.ais.length + G.humans.length}</b></div><div>已行驶<b>${fmtNum(clamp(p.z, 0, FINISH_Z))} m</b></div><div>当前得分<b>${fmtNum(G.score.total)}</b></div><div>生命 / 氮气<b>${Math.ceil(p.health)} / ${Math.ceil(p.nitro)}</b></div>`;
  uiSyncQuality();
  $id('pause').classList.remove('hidden');
  uiHideThreats();
}
function uiLeavePause() { $id('pause').classList.add('hidden'); }

function uiEnterFinish(placement, time) {
  const fc = $id('finish-cine');
  clearTimeout(UI.bannerTimer);
  const bn = $id('banner'); if (bn) bn.classList.remove('show');
  const wu = $id('world-ui'); if (wu) for (const el of wu.querySelectorAll('.pop')) el.remove();
  hideAllTags(); uiHideThreats();
  fc.classList.remove('hidden');
  $id('fc-rank').textContent = '#' + placement;
  $id('fc-label').textContent = placement === 1 ? '冠军冲线' : (placement <= 3 ? '登台冲线' : '冲线');
  $id('fc-time').textContent = fmtTime(time, 2);
  // restart CSS animations by re-creating animations
  for (const sel of ['.fc-rank', '.fc-label', '.fc-time', '.fc-top']) {
    const el = fc.querySelector(sel);
    if (el) { el.style.animation = 'none'; void el.offsetWidth; el.style.animation = ''; }
  }
}

// ---------------------------------------------------------------------------
// Banner / feed / pop / combo pulse
// ---------------------------------------------------------------------------
function uiBanner(title, sub, variant, idx, en) {
  const b = $id('banner');
  let idxText = '';
  if (variant === 'sector') idxText = `SEGMENT ${idx || '01'} // ${en || ''}`;
  else if (variant === 'overdrive') idxText = 'OVERDRIVE // 超频模式';
  else if (variant === 'lightning') idxText = 'PURPLE LIGHTNING // 榜首嘲讽';
  else if (variant === 'boss') idxText = 'BOSS TAKEDOWN // 首领击破';
  else if (variant === 'combo') idxText = 'STYLE BONUS // 连击奖励';
  $id('banner-idx').textContent = idxText;
  $id('banner-title').textContent = title;
  $id('banner-sub').textContent = sub || '';
  b.className = variant || '';
  void b.offsetWidth;
  b.classList.add('show');
  clearTimeout(UI.bannerTimer);
  UI.bannerTimer = setTimeout(() => { b.classList.remove('show'); }, 2620);
}

function addFeed(text, kind) {
  const feed = $id('feed');
  if (!feed) return;
  const el = document.createElement('div');
  el.className = 'feed-item ' + (kind || 'info');
  el.textContent = text;
  feed.appendChild(el);
  while (feed.children.length > 6) feed.removeChild(feed.firstChild);
  setTimeout(() => { if (el.parentNode) el.parentNode.removeChild(el); }, 3900);
}

function worldPop(text, wx, wy, wz, cls) {
  if (!G.camVP) return;
  const s = projectToScreen(G.camVP, wx, wy, wz, R.cssW, R.cssH);
  if (!s.visible || s.depth > 90 || s.x < 0 || s.x > R.cssW || s.y < 0 || s.y > R.cssH) return;
  const el = document.createElement('div');
  el.className = 'pop ' + (cls || '');
  el.textContent = text;
  const x = clamp(s.x, 80, R.cssW - 80), y = clamp(s.y, 90, R.cssH - 140);
  el.style.left = x + 'px'; el.style.top = y + 'px';
  $id('world-ui').appendChild(el);
  setTimeout(() => { if (el.parentNode) el.parentNode.removeChild(el); }, 940);
}

function uiPulseCombo() {
  const box = $id('combo-box');
  if (!box) return;
  box.classList.add('on');
  box.classList.remove('bump');
  void box.offsetWidth;
  box.classList.add('bump');
  clearTimeout(UI.comboBumpTimer);
  UI.comboBumpTimer = setTimeout(() => box.classList.remove('bump'), 600);
}

function uiPulseNearGain(pulseNitro = true, pulseOd = true) {
  const ids = [];
  if (pulseNitro) ids.push('nitro-wrap');
  if (pulseOd) ids.push('overdrive-box');
  for (const id of ids) {
    const el = $id(id);
    if (!el) continue;
    el.classList.remove('neargain');
    void el.offsetWidth;
    el.classList.add('neargain');
    clearTimeout(el._nearGainTimer);
    el._nearGainTimer = setTimeout(() => el.classList.remove('neargain'), 600);
  }
}

function hideAllTags() {
  for (const t of UI.tags) {
    t.root.classList.remove('on', 'windup', 'heavy', 'speaking', 'tone-angry', 'tone-fierce', 'tone-taunt', 'tone-boss', 'tone-reply');
    t._on = false; t._windup = false; t._heavy = false; t._speaking = false;
    t._tone = '';
    if (t._bubbleText) {
      t._bubbleText = '';
      if (t.bubbleSpan) t.bubbleSpan.textContent = '';
    }
  }
  for (const t of UI.humanTags) {
    t.root.classList.remove('on', 'drop');
    t._on = false; t._drop = false;
  }
  const radioBubbles = (UI.el && UI.el.radioBubbles) || $id('radio-bubbles');
  if (radioBubbles && radioBubbles.firstChild) radioBubbles.textContent = '';
  if (_hudCache) _hudCache.radioKey = '';
  uiClearLiveStandings();
}
function uiUpdateHumanTags() {
  if (!UI.humanTags || !UI.humanTags.length) return;
  const show = typeof MP !== 'undefined' && MP.active && (G.state === 'countdown' || G.state === 'race');
  const vp = G.camVP;
  const active = [];
  if (show && vp) {
    const W = R.cssW, Hh = R.cssH;
    for (const h of G.humans || []) {
      if (!h || h === G.player || h.finished) continue;
      const t = UI.humanTags[h.seat];
      if (!t) continue;
      const wx = centerX(h.z) - h.lat, wy = roadY(h.z, h.lat) + 2.95, wz = h.z;
      const sc = projectToScreen(vp, wx, wy, wz, W, Hh);
      if (!sc.visible || sc.x < -40 || sc.x > W + 40 || sc.y < 12 || sc.y > Hh - 8) continue;
      active.push(t);
      const txt = (h.name || '宾客') + (h.dropped ? ' · 掉线' : '');
      if (t._name !== txt) { t._name = txt; t.name.textContent = txt; }
      const drop = !!h.dropped;
      if (t._drop !== drop) { t._drop = drop; t.root.classList.toggle('drop', drop); }
      if (!t._on) { t._on = true; t.root.classList.add('on'); }
      const sx = sc.x, sy = sc.y;
      if (Math.abs(sx - t._x) >= 0.35 || Math.abs(sy - t._y) >= 0.35) {
        t._x = sx; t._y = sy;
        t.root.style.transform = `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0)`;
      }
    }
  }
  for (const t of UI.humanTags) {
    if (t._on && active.indexOf(t) < 0) {
      t._on = false;
      t.root.classList.remove('on');
    }
  }
}
function uiHideThreats() {
  const el = UI.el || {};
  const tl = el.threatL || $id('threat-left');
  const tr = el.threatR || $id('threat-right');
  if (tl && _hudCache.threatL !== false) { _hudCache.threatL = false; tl.classList.remove('on'); }
  if (tr && _hudCache.threatR !== false) { _hudCache.threatR = false; tr.classList.remove('on'); }
}

function uiClearLiveStandings() {
  const box = (UI.el && UI.el.hudStandings) || $id('hud-standings');
  if (box && box.firstChild) box.textContent = '';
  if (_hudCache) _hudCache.standingsKey = '';
}

function uiUpdateLiveStandings() {
  const box = (UI.el && UI.el.hudStandings) || $id('hud-standings');
  if (!box) return;
  const p = G.player;
  if (G.state !== 'race' || !p) { uiClearLiveStandings(); return; }
  const rows = [];
  for (const h of G.humans || []) {
    if (!h) continue;
    rows.push({
      ref: h, human: true, seat: h.seat,
      name: h.name || '车手', z: h.z || 0,
      finished: !!h.finished, finishOrder: h.finishOrder || 0, finishTime: h.finishTime || 0,
      alive: h.alive !== false, crashTimer: h.crashTimer || 0, eliminated: false,
      dropped: !!(h.dropped || h.connected === false),
      boss: false, tierColor: '#24f0ff',
    });
  }
  for (const a of G.ais || []) {
    if (!a) continue;
    rows.push({
      ref: a, human: false, seat: null,
      name: a.name || '对手', z: a.z || 0,
      finished: !!a.finished, finishOrder: a.finishOrder || 0, finishTime: a.finishTime || 0,
      alive: !!a.alive, crashTimer: a.crashTimer || 0, eliminated: !!a.eliminated,
      dropped: false, boss: !!a.boss, tierColor: a.tierColor || '#24f0ff',
    });
  }
  if (!rows.length) { uiClearLiveStandings(); return; }
  rows.sort((a, b) => {
    if (a.finished !== b.finished) return a.finished ? -1 : 1;
    if (a.finished) return (a.finishOrder || 999) - (b.finishOrder || 999) || (a.finishTime || 0) - (b.finishTime || 0);
    if (a.eliminated !== b.eliminated) return a.eliminated ? 1 : -1;
    return (b.z || 0) - (a.z || 0);
  });
  const myIdx = rows.findIndex(r => r.ref === p);
  const wide = (typeof R !== 'undefined' && R.cssW > 760) || window.innerWidth > 760;
  const maxRows = wide ? 5 : 3;
  const n = rows.length;
  const idxs = [], sepAt = [];
  if (wide) {
    if (myIdx < maxRows) {
      for (let i = 0; i < Math.min(maxRows, n); i++) idxs.push(i);
    } else {
      idxs.push(0, 1); sepAt.push(2);
      if (myIdx >= n - 1) idxs.push(myIdx - 2, myIdx - 1, myIdx);
      else idxs.push(myIdx - 1, myIdx, myIdx + 1);
    }
  } else {
    if (myIdx < maxRows) {
      for (let i = 0; i < Math.min(maxRows, n); i++) idxs.push(i);
    } else {
      idxs.push(0); sepAt.push(1);
      idxs.push(myIdx - 1, myIdx);
    }
  }
  const pz = p.z || 0;
  const entries = [];
  for (let k = 0; k < idxs.length; k++) {
    if (sepAt.indexOf(k) >= 0) entries.push({ sep: true });
    const idx = idxs[k];
    const r = rows[idx];
    if (!r) continue;
    const me = r.ref === p;
    let gap;
    if (me) gap = r.finished ? '完赛' : '你';
    else if (r.finished) gap = '完赛';
    else if (r.eliminated) gap = '淘汰';
    else if (r.dropped) gap = '掉线';
    else {
      const dm = Math.round((r.z || 0) - pz);
      gap = dm > 0 ? '+' + dm + 'm' : dm + 'm';
    }
    let cls = 'hs-row';
    if (idx === 0) cls += ' leader';
    if (me) cls += ' me';
    if (r.boss) cls += ' boss';
    if (r.eliminated) cls += ' elim';
    else if (r.dropped) cls += ' drop';
    if (!r.alive && (r.crashTimer || 0) > 0) cls += ' down';
    const dot = r.human ? (typeof seatColor === 'function' ? seatColor(r.seat).css : '#24f0ff') : (r.tierColor || '#24f0ff');
    entries.push({ sep: false, rank: idx + 1, name: r.name, gap, cls, dot });
  }
  const tick5 = Math.floor((G.time || 0) * 5);
  let key = (wide ? 'w' : 'm') + '\u0001' + tick5;
  for (const e of entries) {
    if (e.sep) key += '|S';
    else key += '|' + e.rank + '\u0002' + e.cls + '\u0002' + e.dot + '\u0002' + e.gap + '\u0002' + e.name;
  }
  if (_hudCache.standingsKey === key) return;
  _hudCache.standingsKey = key;
  box.textContent = '';
  const frag = document.createDocumentFragment();
  for (const e of entries) {
    if (e.sep) {
      const sep = document.createElement('div');
      sep.className = 'hs-sep';
      sep.textContent = '···';
      frag.appendChild(sep);
      continue;
    }
    const row = document.createElement('div');
    row.className = e.cls;
    const rank = document.createElement('span');
    rank.className = 'hs-rank';
    rank.textContent = String(e.rank);
    const dot = document.createElement('i');
    dot.className = 'hs-dot';
    dot.style.setProperty('--dot', e.dot);
    const name = document.createElement('span');
    name.className = 'hs-name';
    name.textContent = e.name;
    const gap = document.createElement('span');
    gap.className = 'hs-gap';
    gap.textContent = e.gap;
    row.append(rank, dot, name, gap);
    frag.appendChild(row);
  }
  box.appendChild(frag);
}

// ---------------------------------------------------------------------------
// Per-frame HUD update
// ---------------------------------------------------------------------------
let _hudCache = {};
function _hudTxt(el, key, val) {
  if (!el) return;
  if (_hudCache[key] === val) return;
  _hudCache[key] = val;
  el.textContent = val;
}
function _hudStyle(el, key, prop, val) {
  if (!el) return;
  if (_hudCache[key] === val) return;
  _hudCache[key] = val;
  el.style[prop] = val;
}
function _hudToggle(el, key, cls, on) {
  if (!el) return;
  on = !!on;
  if (_hudCache[key] === on) return;
  _hudCache[key] = on;
  el.classList.toggle(cls, on);
}
function uiUpdateHUD() {
  const p = G.player, s = G.stats;
  if (!p) return;
  const state = G.state;
  const racing = state === 'race' || state === 'finish' || state === 'results';
  const el = UI.el || uiCacheEls();
  _hudTxt(el.posNum, 'posNum', String(G.rank));
  _hudTxt(el.posOf, 'posOf', '/ ' + (G.ais.length + G.humans.length));
  _hudTxt(el.raceTime, 'raceTime', fmtTime(Math.floor((s.time || 0) * 100) / 100, 2));
  _hudTxt(el.scoreNow, 'scoreNow', fmtNum(G.score.total));
  const di = districtAt(clamp(p.z, 0, TRACK_LEN - 1));
  if (di !== UI.lastDistrict) {
    UI.lastDistrict = di;
    const d = DISTRICTS[di];
    _hudTxt(el.districtIdx, 'districtIdx', String(d.index));
    _hudTxt(el.districtName, 'districtName', d.name);
    _hudTxt(el.districtEn, 'districtEn', d.en);
    $id('dn')?.remove?.();
  }
  const prog = clamp(p.z / FINISH_Z, 0, 1) * 100;
  _hudStyle(el.progressPlayer, 'progPlayerLeft', 'left', (Math.round(prog * 5) / 5).toFixed(1) + '%');
  _hudTxt(el.distNow, 'distNow', fmtNum(clamp(p.z, 0, FINISH_Z)) + ' m');
  // markers (0.2% quantized left, dirty-checked per marker)
  for (let i = 0; i < UI.markers.length; i++) {
    const ai = G.ais[i], m = UI.markers[i];
    if (!ai) continue;
    const down = !ai.alive && (ai.crashTimer || 0) > 0;
    const show = ai.alive || down;
    const disp = show ? '' : 'none';
    if (_hudCache['mkDisp' + i] !== disp) {
      _hudCache['mkDisp' + i] = disp;
      m.style.display = disp;
    }
    const dDown = show && down;
    if (_hudCache['mkDown' + i] !== dDown) {
      _hudCache['mkDown' + i] = dDown;
      m.classList.toggle('down', dDown);
    }
    if (show) {
      const mp = clamp((ai.finished ? FINISH_Z : ai.z) / FINISH_Z, 0, 1) * 100;
      const mpq = (Math.round(mp * 5) / 5).toFixed(1) + '%';
      if (_hudCache['mkLeft' + i] !== mpq) {
        _hudCache['mkLeft' + i] = mpq;
        m.style.left = mpq;
      }
    }
  }
  // boss bar
  const boss = G.ais[G.ais.length - 1];
  const showBoss = !!(racing && state === 'race' && boss && boss.alive && !boss.finished && Math.abs(boss.z - p.z) < 46);
  _hudToggle(el.bossBar, 'bossHidden', 'hidden', !showBoss);
  if (showBoss) {
    _hudStyle(el.bossHpFill, 'bossHpW', 'width', (Math.round(clamp(boss.health / boss.healthMax, 0, 1) * 200) / 2).toFixed(1) + '%');
    _hudTxt(el.bossHpTxt, 'bossHpTxt', Math.max(0, Math.ceil(boss.health)) + ' / ' + boss.healthMax);
  }
  // health
  const hpPct = clamp(p.health / p.maxHealth, 0, 1);
  _hudStyle(el.hpFill, 'hpFillW', 'width', (Math.round(hpPct * 1000) / 10).toFixed(1) + '%');
  _hudStyle(el.hpLag, 'hpLagW', 'width', (Math.round(hpPct * 200) / 2).toFixed(1) + '%');
  _hudTxt(el.hpTxt, 'hpTxt', String(Math.max(0, Math.ceil(p.health))));
  _hudStyle(el.hpTxt, 'hpTxtColor', 'color', hpPct < 0.3 ? '#ff6676' : '#fff');
  _hudToggle(el.hpBarParent, 'hpLow', 'low', hpPct < 0.3);
  _hudStyle(el.guardFill, 'guardFillW', 'width', (Math.round(clamp(p.guard / p.guardMax, 0, 1) * 200) / 2).toFixed(1) + '%');
  _hudTxt(el.guardVal, 'guardVal', String(Math.round(p.guard)));
  // speed
  const kmh = speedToKmh(p.speed);
  _hudTxt(el.speedNum, 'speedNum', String(kmh));
  const maxRef = p.spec.speedMax + 19.0 * p.spec.boostPower + 4;
  const ratio = clamp(p.speed / maxRef, 0, 1);
  _hudStyle(el.speedArc, 'speedArcOff', 'strokeDashoffset', (381.2 * (1 - ratio)).toFixed(1));
  let gear = 'N';
  if (p.speed > 1) gear = String(clamp(1 + Math.floor(ratio * 6), 1, 6));
  _hudTxt(el.gear, 'gear', gear);
  const over = p.overdriveT > 0;
  _hudToggle(el.speedo, 'speedoBoost', 'boosting', p.boosting || over);
  _hudTxt(el.boostTag, 'boostTag', over ? 'OVERDRIVE' : 'NITRO');
  // nitro cells (dirty bitmask)
  // Cell 0 uses the exact canBoost start condition, so "1 cell lit" always
  // means a new nitro burst can be started. The remaining cells spread evenly
  // from BOOST_START_FRAC up to a full tank.
  let nmask = 0;
  const nCells = UI.nitroCells;
  const nLen = nCells.length;
  for (let i = 0; i < nLen; i++) {
    let on;
    if (i === 0) on = p.nitro >= p.nitroMax * BOOST_START_FRAC;
    else if (i === nLen - 1) on = p.nitro >= p.nitroMax;
    else {
      const frac = Math.min(1, BOOST_START_FRAC + i * (1 - BOOST_START_FRAC) / Math.max(1, nLen - 1));
      on = p.nitro >= p.nitroMax * frac;
    }
    if (on) nmask |= (1 << i);
  }
  if (_hudCache.nitroMask !== nmask) {
    _hudCache.nitroMask = nmask;
    for (let i = 0; i < nCells.length; i++) nCells[i].classList.toggle('on', ((nmask >> i) & 1) !== 0);
  }
  _hudToggle(el.nitroWrap, 'nitroBoost', 'boosting', p.boosting);
  _hudToggle(el.nitroWrap, 'nitroOver', 'over', over);
  // combo
  const comboOn = p.combo >= 2 && state === 'race';
  _hudToggle(el.comboBox, 'comboOn', 'on', comboOn);
  if (comboOn) {
    _hudTxt(el.comboNum, 'comboNum', String(p.combo));
    _hudStyle(el.comboTimeFill, 'comboTimeW', 'width', (Math.round(clamp(p.comboTime / 3.3, 0, 1) * 200) / 2).toFixed(1) + '%');
  }
  // overdrive
  let odPct, odLabel;
  if (over) { odPct = clamp(p.overdriveT / 7.5, 0, 1) * 100; odLabel = '超频暴走中 <small>OVERDRIVE ACTIVE</small>'; }
  else { odPct = clamp(p.overdrive, 0, 100); odLabel = '暴走能量 <small>OVERDRIVE</small>'; }
  _hudToggle(el.odBox, 'odActive', 'active', over);
  _hudStyle(el.odFill, 'odFillW', 'width', (Math.round(odPct * 10) / 10).toFixed(1) + '%');
  _hudTxt(el.odPct, 'odPct', Math.round(odPct) + '%');
  if (_hudCache.odLabel !== odLabel) { _hudCache.odLabel = odLabel; if (el.odLabel) el.odLabel.innerHTML = odLabel; }
  // active item slot
  const slot = p.itemSlot === 'ram' || p.itemSlot === 'emp' ? p.itemSlot : null;
  const slotKey = slot || 'empty';
  if (_hudCache.itemSlot !== slotKey) {
    _hudCache.itemSlot = slotKey;
    const itemBtn = el.hudItemBtn;
    if (itemBtn) {
      const icon = el.itemSlotIcon, name = el.itemSlotName;
      if (slot === 'ram') { itemBtn.className = 'item-slot ready ram'; if (icon) icon.textContent = '⚡'; if (name) name.textContent = '重装冲撞'; }
      else if (slot === 'emp') { itemBtn.className = 'item-slot ready emp'; if (icon) icon.textContent = '◎'; if (name) name.textContent = '电磁脉冲'; }
      else { itemBtn.className = 'item-slot empty'; if (icon) icon.textContent = '◇'; if (name) name.textContent = '道具槽 空'; }
    }
  }
  // active buff pills
  const buffs = [];
  if ((p.shieldT || 0) > 0) buffs.push(`<span class="buff-pill shield">护盾 ${Math.ceil(p.shieldT)}s</span>`);
  if ((p.weaponCharges || 0) > 0) {
    const charges = Math.max(0, Math.round(Number(p.weaponCharges) || 0));
    const wpnName = (typeof _weaponEquippedName === 'function') ? _weaponEquippedName(p) : null;
    buffs.push(`<span class="buff-pill weapon">${wpnName || '球棒'} ×${charges}</span>`);
  }
  if ((p.ramT || 0) > 0) buffs.push(`<span class="buff-pill ram">冲撞 ${Number(p.ramT).toFixed(1)}s</span>`);
  if ((p.empSlowT || 0) > 0) buffs.push(`<span class="buff-pill emp">EMP减速 ${Number(p.empSlowT).toFixed(1)}s</span>`);
  if ((p.lightningSlowT || 0) > 0) buffs.push(`<span class="buff-pill lightning">紫雷麻痹 ${Number(p.lightningSlowT).toFixed(1)}s</span>`);
  if (p.drafting || (p.draftT || 0) > 0) buffs.push(`<span class="buff-pill draft">尾流加速</span>`);
  const buffHtml = buffs.join('');
  if (_hudCache.buffs !== buffHtml) {
    _hudCache.buffs = buffHtml;
    const buffsEl = el.hudBuffs;
    if (buffsEl) buffsEl.innerHTML = buffHtml;
  }
  // hint: held weapon (gameplay weaponCharges>0) swaps Q/E labels to 左/右挥击;
  // cached so textContent is only written when the armed state changes.
  const hintArmed = !!(typeof heldWeaponState === 'function' && heldWeaponState(p).held);
  const hintQ = hintArmed ? '左挥击' : '左勾拳';
  const hintE = hintArmed ? '右挥击' : '右鞭腿';
  if (_hudCache.hintQ !== hintQ) {
    _hudCache.hintQ = hintQ;
    if (el.hintQLabel) el.hintQLabel.textContent = hintQ;
  }
  if (_hudCache.hintE !== hintE) {
    _hudCache.hintE = hintE;
    if (el.hintELabel) el.hintELabel.textContent = hintE;
  }
  _hudToggle(el.hudHint, 'hintFade', 'fade', state !== 'race' || G.raceTime > 13);

  // enemy tags & threats (only touch DOM on race-mode transitions/hidden races)
  if (state === 'race') {
    _hudCache.raceMode = true;
    uiUpdateTags();
    uiUpdateLiveStandings();
  } else if (_hudCache.raceMode !== false) {
    _hudCache.raceMode = false;
    hideAllTags();
    uiHideThreats();
    uiClearLiveStandings();
  }
  uiUpdateHumanTags();
}

const TAG_TONE_CLASSES = ['tone-angry', 'tone-fierce', 'tone-taunt', 'tone-boss', 'tone-reply'];
function uiSetTagTone(t, tone) {
  const key = tone ? 'tone-' + tone : '';
  const next = TAG_TONE_CLASSES.indexOf(key) >= 0 ? key : '';
  if (t._tone === next) return;
  t._tone = next;
  for (const c of TAG_TONE_CLASSES) t.root.classList.remove(c);
  if (next) t.root.classList.add(next);
}

function uiPushOffscreenSpeaker(list, ai, i) {
  list.push({
    id: ai.bubbleId || i,
    name: ai.name || '',
    tierLabel: ai.tierLabel || '',
    tierColor: ai.tierColor || '#24f0ff',
    boss: !!ai.boss,
    text: ai.bubbleText || '',
    tone: ai.bubbleTone || 'angry',
    t: ai.bubbleT || 0,
    maxT: ai.bubbleMaxT || 3,
  });
}

function uiRenderRadioBubbles(list) {
  const host = (UI.el && UI.el.radioBubbles) || $id('radio-bubbles');
  if (!host) return;
  list.sort((a, b) => ((b.boss ? 1 : 0) - (a.boss ? 1 : 0)) || (b.id - a.id));
  const active = list.slice(0, 2);
  let key = '';
  if (active.length) {
    key = active.map(c => [c.id, c.boss ? 1 : 0, c.tone, c.tierLabel, c.tierColor, c.name, c.text].join('\u0002')).join('\u0001');
  }
  if (_hudCache.radioKey === key) return;
  _hudCache.radioKey = key;
  host.textContent = '';
  for (const c of active) {
    const color = c.tierColor || '#24f0ff';
    const card = document.createElement('div');
    card.className = 'radio-card tone-' + (c.tone || 'angry');
    if (c.boss) card.classList.add('boss');
    card.style.setProperty('--rc', color);
    card.style.setProperty('--tc', color);
    const head = document.createElement('div');
    head.className = 'radio-head';
    const dot = document.createElement('span');
    dot.className = 'radio-dot';
    head.appendChild(dot);
    if (c.tierLabel) {
      const tier = document.createElement('span');
      tier.className = 'radio-tier';
      tier.textContent = '[' + c.tierLabel + ']';
      head.appendChild(tier);
      head.appendChild(document.createTextNode(' '));
    }
    const name = document.createElement('span');
    name.className = 'radio-name';
    name.textContent = c.name || '';
    head.appendChild(name);
    const msg = document.createElement('div');
    msg.className = 'radio-msg';
    msg.textContent = c.text || '';
    card.append(head, msg);
    host.appendChild(card);
  }
}

function _tagSet(t, field, cls, on) {
  on = !!on;
  if (t[field] === on) return;
  t[field] = on;
  t.root.classList.toggle(cls, on);
}

function uiUpdateTags() {
  const p = G.player;
  const vp = G.camVP;
  if (!vp) return;
  const W = R.cssW, Hh = R.cssH;
  const el = UI.el || {};
  const threatLEl = el.threatL || $id('threat-left');
  const threatREl = el.threatR || $id('threat-right');
  let threatL = false, threatR = false;
  const offscreenSpeakers = [];
  for (let i = 0; i < G.ais.length; i++) {
    const ai = G.ais[i], t = UI.tags[i];
    if (!t) continue;
    const speaking = !!(ai.alive && !ai.finished && (ai.bubbleT || 0) > 0 && ai.bubbleText);
    const dz = ai.z - p.z;
    if (!ai.alive || ai.finished || dz < -14 || dz > 62) {
      _tagSet(t, '_on', 'on', false);
      _tagSet(t, '_windup', 'windup', false);
      _tagSet(t, '_heavy', 'heavy', false);
      _tagSet(t, '_speaking', 'speaking', false);
      uiSetTagTone(t, '');
      if (speaking) uiPushOffscreenSpeaker(offscreenSpeakers, ai, i);
      continue;
    }
    const wx = centerX(ai.z) - ai.lat, wy = roadY(ai.z, ai.lat) + 2.85, wz = ai.z;
    const sc = projectToScreen(vp, wx, wy, wz, W, Hh);
    if (!sc.visible || sc.x < -40 || sc.x > W + 40 || sc.y < 40 || sc.y > Hh - 40) {
      _tagSet(t, '_on', 'on', false);
      _tagSet(t, '_windup', 'windup', false);
      _tagSet(t, '_heavy', 'heavy', false);
      _tagSet(t, '_speaking', 'speaking', false);
      uiSetTagTone(t, '');
      if (speaking) uiPushOffscreenSpeaker(offscreenSpeakers, ai, i);
      continue;
    }
    _tagSet(t, '_on', 'on', true);
    const sx = sc.x, sy = sc.y;
    if (Math.abs(sx - t._x) >= 0.35 || Math.abs(sy - t._y) >= 0.35) {
      t._x = sx; t._y = sy;
      t.root.style.transform = `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0)`;
    }
    const hpW = (Math.round(clamp(ai.health / ai.healthMax, 0, 1) * 200) / 2).toFixed(1) + '%';
    if (t._hpW !== hpW) { t._hpW = hpW; t.bar.style.width = hpW; }
    const windup = !!(ai.atk && ai.atk.t < ai.atk.windupT + 0.05);
    const heavy = !!(windup && (ai.atk.def.dmg >= 15 || ai.atk.def.hyper));
    _tagSet(t, '_windup', 'windup', windup);
    _tagSet(t, '_heavy', 'heavy', heavy);
    _tagSet(t, '_speaking', 'speaking', speaking);
    if (speaking) {
      uiSetTagTone(t, ai.bubbleTone || 'angry');
      if (t._bubbleText !== ai.bubbleText) {
        t._bubbleText = ai.bubbleText;
        t.bubbleSpan.textContent = ai.bubbleText;
        if (t.bubble) t.bubble.classList.toggle('long', ai.bubbleText.length > 15);
      }
    } else {
      uiSetTagTone(t, '');
    }
    if (windup) {
      const emTxt = ai.atk.def.label + '!';
      if (t._em !== emTxt) { t._em = emTxt; t.em.textContent = emTxt; }
      if (ai.atk.side < 0) threatR = true; else threatL = true;
    }
  }
  _hudToggle(threatLEl, 'threatL', 'on', threatL);
  _hudToggle(threatREl, 'threatR', 'on', threatR);
  uiRenderRadioBubbles(offscreenSpeakers);
}

// ---------------------------------------------------------------------------
// Results
// ---------------------------------------------------------------------------
function clearResultTimers() {
  UI.resultTimers.forEach(t => clearTimeout(t));
  UI.resultTimers = [];
  if (UI.resultRAF) cancelAnimationFrame(UI.resultRAF);
  UI.resultRAF = 0;
}

function _uiEnsureResultPool() {
  if (UI.resultPool) return UI.resultPool;
  const sparks = $id('grade-sparks');
  const res = $id('results');
  if (!sparks || !res) return null;
  const layer = document.createElement('div');
  layer.className = 'res-confetti-layer';
  layer.dataset.uiPool = '1';
  layer.style.cssText = 'position:absolute;inset:0;overflow:hidden;pointer-events:none;z-index:7;display:none;';
  res.appendChild(layer);
  const sparkNodes = [], shardNodes = [];
  for (let i = 0; i < 76; i++) {
    const el = document.createElement('span');
    el.className = 'spark';
    el.style.display = 'none';
    sparks.appendChild(el);
    sparkNodes.push(el);
  }
  for (let i = 0; i < 130; i++) {
    const el = document.createElement('span');
    el.className = 'shard';
    el.style.display = 'none';
    layer.appendChild(el);
    shardNodes.push(el);
  }
  UI.resultPool = { sparks, layer, sparkNodes, shardNodes, layerTimer: 0 };
  return UI.resultPool;
}

function _uiStopNodeAnim(el) {
  if (!el) return;
  if (typeof el.getAnimations === 'function') {
    const anims = el.getAnimations();
    for (let i = 0; i < anims.length; i++) anims[i].cancel();
  }
  el.style.display = 'none';
}

function uiResultPoolReset() {
  const pool = UI.resultPool;
  if (!pool) return;
  if (pool.layerTimer) { clearTimeout(pool.layerTimer); pool.layerTimer = 0; }
  for (let i = 0; i < pool.sparkNodes.length; i++) _uiStopNodeAnim(pool.sparkNodes[i]);
  for (let i = 0; i < pool.shardNodes.length; i++) _uiStopNodeAnim(pool.shardNodes[i]);
  pool.layer.style.display = 'none';
  const layers = document.querySelectorAll('.res-confetti-layer');
  for (let i = 0; i < layers.length; i++) if (layers[i] !== pool.layer) layers[i].remove();
}

function uiEnterResults(v) {
  clearResultTimers();
  UI.resultsReady = false;
  $id('finish-cine').classList.add('hidden');
  $id('hud').classList.add('hidden');
  hideAllTags(); uiClearLiveStandings(); uiHideThreats();
  const res = $id('results');
  res.classList.remove('hidden', 'active', 'slam', 'ready');
  res.dataset.grade = v.grade;
  // grade
  const gEl = $id('res-grade');
  gEl.textContent = v.grade; gEl.dataset.text = v.grade;
  $id('res-grade-shadow').textContent = v.grade;
  $id('res-rank-title').textContent = v.title;
  $id('res-rank-sub').textContent = v.sub;
  $id('res-run-id').textContent = 'RUN #' + String(v.raceNo).padStart(4, '0');
  // score
  $id('res-score').textContent = '0';
  $id('res-best').innerHTML = v.newBest
    ? `<span class="nb">NEW RECORD</span> 新纪录 · 打破此前最佳`
    : `<span class="nb keep">BEST</span> 最佳纪录 ${v.prevBest ? fmtNum(v.prevBest.score) + ' 分 · ' + v.prevBest.grade : '—'}`;
  // breakdown
  $id('res-breakdown').innerHTML = v.breakdown.map((r, i) =>
    `<div class="bd-row" style="--bc:${r.color};--w:${r.barPct.toFixed(1)}%;--d:${i}"><div class="bd-label">${r.label}<small>${r.en}</small></div><div class="bd-track"><i class="bd-fill"></i></div><div class="bd-val">${fmtNum(r.value)}<small>${r.share}%</small></div></div>`).join('');
  // category ratings
  $id('res-cats').innerHTML = v.cats.map((c, i) =>
    `<div class="cat-item" style="--cc:${c.color};--w:${clamp(c.value, 5, 100)}%;--i:${i}"><div class="cat-letter">${c.letter}</div><div class="cat-meta"><div class="cat-name">${c.name}<small>${c.en}</small></div><div class="cat-bar"><i></i></div></div><div class="cat-val">${c.value}</div></div>`).join('');
  // badges
  $id('res-badges').innerHTML = v.badges.map((b, i) => `<span class="badge ${b.cls}" style="--i:${i}">${b.text}</span>`).join('');
  uiRenderResultUnlocks((G && Array.isArray(G.newAchievements)) ? G.newAchievements : []);
  uiRenderStandings();
  const guest = MP.active && MP.role === 'guest';
  $id('btn-retry').disabled = guest;
  $id('btn-retry').classList.toggle('hidden', guest);
  $id('res-guest-wait').classList.toggle('hidden', !guest);
  $id('btn-garage-label').textContent = MP.active ? '离开对局' : '更换座驾';
  $id('btn-garage').title = MP.active ? '离开当前对局' : '返回标题更换座驾';
  const s = v.stats;
  const kmh = speedToKmh(s.topSpeed);
  const diffId = uiNormDiffId((v && v.difficulty && uiDiffIds().includes(v.difficulty)) ? v.difficulty : uiDiffActiveId());
  const diffName = (v && v.difficultyName) || uiDiffPreset(diffId).name;
  $id('res-strip').innerHTML = `<span>座驾<b>${v.spec.name} · ${v.spec.cls}</b></span><span>冲线<b>第 ${s.placement} 名 / ${G.ais.length + G.humans.length}</b></span><span>难度<b class="strip-diff ${diffId}">${diffName}</b></span><span>用时<b>${v.timeStr}</b></span><span>极速<b>${kmh} km/h</b></span><span>击飞<b>${s.takedowns} 人</b></span><span>最高连击<b>×${s.maxCombo}</b></span>`;
  // reset the pooled burst nodes (hidden and reused; never destroyed)
  uiResultPoolReset();
  res.classList.remove('hidden');
  if (typeof uiSyncResultsMapPicker === 'function') uiSyncResultsMapPicker();
  uiSyncDifficulty();
  void res.offsetWidth;
  requestAnimationFrame(() => { if (G.state === 'results') res.classList.add('active'); });
  // timeline
  UI.resultTimers.push(setTimeout(() => {
    if (G.state !== 'results') return;
    res.classList.add('slam');
    SFX.stamp(v.gradeIdx);
    uiResultBurst(v);
    if (SFX.firework) SFX.firework();
  }, 860));
  UI.resultTimers.push(setTimeout(() => { if (G.state === 'results') uiCountScore(v.score); }, 980));
  UI.resultTimers.push(setTimeout(() => {
    if (G.state !== 'results') return;
    res.classList.add('ready');
    UI.resultsReady = true;
  }, 1950));
}

function uiRenderStandings() {
  const box = $id('mp-standings'), list = $id('mp-standings-list');
  if (!box || !list) return;
  box.classList.toggle('hidden', !MP.active);
  if (!MP.active) return;
  const rows = [];
  for (const h of G.humans) rows.push({
    human: true, seat: h.seat, name: h.name || '车手', sub: (BIKE_SPECS[h.bikeIdx] || BIKE_SPECS[0]).name,
    finished: !!h.finished, time: h.finishTime || 0, order: h.finishOrder || 0, z: h.z || 0,
    dropped: !!h.dropped, me: h === G.player,
  });
  for (const a of G.ais) rows.push({
    human: false, name: a.name || '对手', sub: a.title || '对手',
    finished: !!a.finished, time: a.finishTime || 0, order: a.finishOrder || 0, z: a.z || 0,
  });
  rows.sort((a, b) => {
    if (a.finished !== b.finished) return a.finished ? -1 : 1;
    if (a.finished) return (a.order || 0) - (b.order || 0) || (a.time || 0) - (b.time || 0);
    return (b.z || 0) - (a.z || 0);
  });
  list.innerHTML = '';
  rows.forEach((r, i) => {
    const row = document.createElement('div');
    row.className = 'st-row' + (r.me ? ' me' : '');
    const rank = document.createElement('span'); rank.className = 'st-rank'; rank.textContent = String(i + 1).padStart(2, '0');
    const chip = document.createElement('i'); chip.className = 'st-chip' + (r.human ? '' : ' ai');
    if (r.human) chip.style.setProperty('--sc', seatColor(r.seat).css);
    const name = document.createElement('span'); name.className = 'st-name'; name.textContent = r.name + (r.dropped ? '（掉线）' : '');
    const sub = document.createElement('span'); sub.className = 'st-sub'; sub.textContent = r.sub;
    const time = document.createElement('span'); time.className = 'st-time'; time.textContent = r.finished ? fmtTime(r.time, 2) : '未完赛';
    row.append(rank, chip, name, sub, time);
    list.appendChild(row);
  });
}

function uiCountScore(target) {
  const el = $id('res-score');
  const t0 = performance.now(), dur = 1100;
  cancelAnimationFrame(UI.resultRAF);
  const tick = (now) => {
    if (G.state !== 'results') return;
    const k = clamp01((now - t0) / dur);
    const eased = 1 - Math.pow(1 - k, 4);
    el.textContent = fmtNum(target * eased);
    if (k < 1) UI.resultRAF = requestAnimationFrame(tick); else el.textContent = fmtNum(target);
  };
  UI.resultRAF = requestAnimationFrame(tick);
}

function uiResultBurst(v) {
  const stage = document.querySelector('.grade-stage');
  if (!stage) return;
  const rect = stage.getBoundingClientRect();
  const cx = rect.left + rect.width / 2, cy = rect.top + rect.height * 0.47;
  const palette = v.gradeIdx >= 4
    ? ['#ffd35a', '#ff2d95', '#24f0ff', '#ffffff', '#ff7a1a', '#9d5cff']
    : v.gradeIdx >= 2 ? ['#24f0ff', '#ffd35a', '#ffffff', '#ff6a2a', '#ff2d95'] : ['#9fb4d8', '#ffd35a', '#24f0ff', '#ffffff'];
  const pool = _uiEnsureResultPool();
  if (!pool) return;
  uiResultPoolReset();
  // radial sparks around the grade (pooled nodes, display/transform/opacity reuse)
  const sparkNodes = pool.sparkNodes;
  const count = Math.min(sparkNodes.length, 26 + v.gradeIdx * 5);
  for (let i = 0; i < count; i++) {
    const el = sparkNodes[i];
    const c = palette[Math.floor(Math.random() * palette.length)];
    const sz = 3 + Math.random() * 5;
    el.style.display = '';
    el.style.width = sz + 'px'; el.style.height = sz + 'px';
    el.style.background = c; el.style.boxShadow = `0 0 ${6 + sz * 2}px ${c}`;
    el.style.transform = ''; el.style.opacity = '';
    const a = Math.random() * TAU, d = rect.width * (0.28 + Math.random() * 0.5);
    const tx = Math.cos(a) * d, ty = Math.sin(a) * d * 0.85;
    const anim = el.animate([
      { transform: 'translate(-50%,-50%) translate(0,0) scale(1.2)', opacity: 1 },
      { transform: `translate(-50%,-50%) translate(${tx * 0.72}px, ${ty * 0.72}px) scale(.9)`, opacity: 1, offset: 0.55 },
      { transform: `translate(-50%,-50%) translate(${tx}px, ${ty + 40}px) scale(.1)`, opacity: 0 },
    ], { duration: 520 + Math.random() * 520, easing: 'cubic-bezier(.16,1,.3,1)', delay: Math.random() * 80 });
    anim.onfinish = () => { el.style.display = 'none'; };
  }
  // screen confetti cascade (single reusable layer)
  const layer = pool.layer;
  layer.style.display = '';
  const shardNodes = pool.shardNodes;
  const n = Math.min(shardNodes.length, 46 + v.gradeIdx * 9 + (v.newBest ? 14 : 0));
  for (let i = 0; i < n; i++) {
    const el = shardNodes[i];
    const c = palette[Math.floor(Math.random() * palette.length)];
    const w = 5 + Math.random() * 7, h = 12 + Math.random() * 16;
    el.style.display = '';
    el.style.left = cx + 'px'; el.style.top = cy + 'px';
    el.style.width = w + 'px'; el.style.height = h + 'px';
    el.style.background = c; el.style.boxShadow = `0 0 10px ${c}`;
    el.style.borderRadius = Math.random() < 0.4 ? '50%' : '1px';
    el.style.transform = ''; el.style.opacity = '';
    const a = -Math.PI * (0.08 + Math.random() * 0.84);
    const d = rect.width * (0.35 + Math.random() * 0.65);
    const ex = Math.cos(a) * d, ey = Math.sin(a) * d - 40;
    const fall = window.innerHeight * (0.55 + Math.random() * 0.55);
    const spin = (Math.random() < 0.5 ? -1 : 1) * (360 + Math.random() * 720);
    const anim = el.animate([
      { transform: 'translate(-50%,-50%) translate(0,0) rotate(0deg) scale(.5)', opacity: 1 },
      { transform: `translate(-50%,-50%) translate(${ex}px, ${ey}px) rotate(${spin * 0.35}deg) scale(1)`, opacity: 1, offset: 0.38 },
      { transform: `translate(-50%,-50%) translate(${ex + (Math.random() - 0.5) * 120}px, ${ey + fall}px) rotate(${spin}deg) scale(.85)`, opacity: 0 },
    ], { duration: 1500 + Math.random() * 950, easing: 'cubic-bezier(.22,.61,.36,1)', delay: 40 + Math.random() * 200 });
    anim.onfinish = () => { el.style.display = 'none'; };
  }
  if (pool.layerTimer) clearTimeout(pool.layerTimer);
  pool.layerTimer = setTimeout(() => { pool.layerTimer = 0; layer.style.display = 'none'; }, 3200);
  // stage shake
  if (stage && stage.animate) {
    stage.animate([
      { transform: 'translate(0,0) rotate(0deg)' },
      { transform: 'translate(-5px,3px) rotate(-1.2deg)' },
      { transform: 'translate(4px,-3px) rotate(.8deg)' },
      { transform: 'translate(-2px,1px) rotate(-.3deg)' },
      { transform: 'translate(0,0) rotate(0deg)' },
    ], { duration: 380, easing: 'ease-out' });
  }
}

function uiResultsReady() { return UI.resultsReady && G.state === 'results'; }

// ============================================================================
// Wardrobe & achievements drawer, toasts, results unlocks
// ============================================================================
const WD_PHASE2_TEASERS = {
  paint: {
    title: '车体涂装', en: 'LIVERY',
    desc: '为座驾换上专属涂装：霓虹金属漆面、车队纹章与按赛道切换的预设配色，在标题与结算镜头中全程展示。',
    items: ['金属漆面与渐变霓虹涂装', '车队纹章 / 编号贴花', '按地图自动切换涂装预设'],
  },
  scarf: {
    title: '动态光带', en: 'SCARF FX',
    desc: '随速度、压弯与氮气延展的车身拖尾光带，带来更强烈的速度感与命中反馈。',
    items: ['随速度伸缩的流光拖尾', '压弯 / 氮气触发渐变爆闪', '命中与招架时的光带扰动'],
  },
  title: {
    title: '称号名牌', en: 'TITLE TAG',
    desc: '冲线结算、联机房间与标题页展示个性称号名牌，可挂载已获得的成就徽记。',
    items: ['结算与房间个性名牌', '成就徽记挂载位', '地狱暴走专属称号配色'],
  },
};

function _wdClick() {
  if (typeof SFX !== 'undefined' && SFX && typeof SFX.click === 'function') {
    try { SFX.click(); } catch (e) { /* ignore audio errors */ }
  }
}
function _wdEsc(s) {
  return String(s === null || s === undefined ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}
function _wdRarityInfo(rarityId) {
  const map = (typeof COSMETIC_RARITY !== 'undefined' && COSMETIC_RARITY) ? COSMETIC_RARITY : null;
  const key = (rarityId && map && map[rarityId]) ? rarityId : 'default';
  const r = (map && map[key]) || { id: key, label: '标准', en: 'BASE', color: '#7c8ca8' };
  return { id: key, label: r.label || '标准', en: r.en || '', color: r.color || '#7c8ca8', color2: r.color2 || r.color || '#c4cfdf' };
}
function _wdCosmetic(id) {
  if (!id) return null;
  if (typeof getCosmetic === 'function') {
    try { const c = getCosmetic(id); if (c) return c; } catch (e) { /* ignore */ }
  }
  if (typeof COSMETICS !== 'undefined' && COSMETICS && COSMETICS[id]) return COSMETICS[id];
  return null;
}
function _wdSlotDef(slotId) {
  if (!slotId || typeof COSMETIC_SLOTS === 'undefined' || !Array.isArray(COSMETIC_SLOTS)) return null;
  for (let i = 0; i < COSMETIC_SLOTS.length; i++) {
    if (COSMETIC_SLOTS[i] && COSMETIC_SLOTS[i].id === slotId) return COSMETIC_SLOTS[i];
  }
  return null;
}
function _wdSwatchColor(item, idx) {
  const rar = _wdRarityInfo(item && item.rarity);
  const fallback = idx === 0 ? rar.color : rar.color2;
  if (!item) return fallback || '#24f0ff';
  const sw = Array.isArray(item.swatch) ? item.swatch : null;
  const c = sw && typeof sw[idx] === 'string' ? sw[idx] : null;
  if (c && /^#[0-9a-fA-F]{3,8}$/.test(c)) return c;
  return fallback || '#24f0ff';
}
function _wdItemUnlocked(itemId) {
  if (typeof achIsItemUnlocked === 'function') {
    try { return !!achIsItemUnlocked(itemId); } catch (e) { /* ignore */ }
  }
  return true;
}
function _wdTriggerSlotFx(slot) {
  if (typeof previewRiderFx !== 'function') return;
  const kind = slot === 'weapon' ? 'weapon' : slot === 'fxBoost' ? 'boost' : slot === 'fxAura' ? 'aura' : slot === 'fxCombat' ? 'combat' : null;
  if (!kind) return;
  try { previewRiderFx(kind); } catch (e) { /* ignore */ }
}

function uiIsWardrobeOpen() { return !!UI.wardrobeOpen; }

function uiRefreshAchBadge() {
  let sum = null;
  try { if (typeof achSummary === 'function') sum = achSummary(); } catch (e) { sum = null; }
  if (!sum) return;
  const cheat = !!sum.cheatUnlockAll;
  const countTxt = `${sum.unlockedCount}/${sum.totalCount}${cheat ? ' ★' : ''}`;
  const countEl = $id('wardrobe-count');
  if (countEl) countEl.textContent = countTxt;
  const dotEl = $id('wardrobe-dot');
  if (dotEl) dotEl.classList.toggle('hidden', !(typeof ACH !== 'undefined' && ACH && ACH.unread > 0));
  const tabAch = $id('wd-tab-ach-count');
  if (tabAch) tabAch.textContent = countTxt;
  const tabCos = $id('wd-tab-cos-count');
  if (tabCos) {
    const all = (typeof COSMETIC_LIST !== 'undefined' && Array.isArray(COSMETIC_LIST)) ? COSMETIC_LIST : [];
    let un = 0, tot = 0;
    for (let i = 0; i < all.length; i++) {
      const it = all[i];
      if (!it || !it.achId) continue;
      tot++;
      if (_wdItemUnlocked(it.id)) un++;
    }
    tabCos.textContent = `${un}/${tot}`;
  }
}

function _wdCloseSaveModal() {
  const modal = $id('wd-save-modal');
  if (modal) modal.classList.add('hidden');
  const msg = $id('wd-save-msg');
  if (msg) { msg.textContent = ''; msg.className = 'wd-save-msg'; }
  UI.wdSaveMode = null;
}

function uiOpenWardrobe(tab = 'ach', slot = null, focusItemId = null) {
  if (typeof G === 'undefined' || !G || G.state !== 'title') return;
  if (typeof MP !== 'undefined' && MP && (MP.active || MP.uiOpen)) return;
  if (typeof ACH !== 'undefined' && ACH) ACH.unread = 0;
  UI.wardrobeOpen = true;
  UI.wdTab = (tab === 'cos') ? 'cos' : 'ach';
  if (focusItemId) {
    const item = _wdCosmetic(focusItemId);
    if (item && item.slot && _wdSlotDef(item.slot)) {
      slot = item.slot;
      UI.wdSlot = item.slot;
    }
    UI.wdFocusItem = focusItemId;
  } else {
    UI.wdFocusItem = null;
  }
  if (slot && _wdSlotDef(slot)) UI.wdSlot = slot;
  if (!_wdSlotDef(UI.wdSlot)) UI.wdSlot = 'head';
  UI._wdScrollFocus = !!focusItemId;
  const titleEl = $id('title');
  if (titleEl) titleEl.classList.add('wardrobe-open');
  if (typeof wdOrbitReset === 'function') wdOrbitReset();
  const drawer = $id('wardrobe-drawer');
  if (drawer) drawer.classList.remove('hidden');
  _wdCloseSaveModal();
  _wdRenderWardrobe(true);
  uiRefreshAchBadge();
}

function uiCloseWardrobe() {
  UI.wardrobeOpen = false;
  if (typeof achClearPreview === 'function') {
    try { achClearPreview(); } catch (e) { /* ignore */ }
  }
  const drawer = $id('wardrobe-drawer');
  if (drawer) drawer.classList.add('hidden');
  const titleEl = $id('title');
  if (titleEl) titleEl.classList.remove('wardrobe-open');
  if (typeof wdOrbitReset === 'function') wdOrbitReset();
  _wdCloseSaveModal();
  UI.wdFocusItem = null;
  UI._wdScrollFocus = false;
  uiRefreshAchBadge();
}

function uiRefreshWardrobe() {
  uiRefreshAchBadge();
  if (!UI.wardrobeOpen) return;
  _wdRenderWardrobe(false);
}

function _wdRenderWardrobe(resetScroll) {
  const drawer = $id('wardrobe-drawer');
  if (!drawer) return;
  const body = drawer.querySelector('.wd-body');
  const prevScroll = body ? body.scrollTop : 0;
  const isAch = UI.wdTab !== 'cos';
  const achTab = $id('wd-tab-btn-ach'), cosTab = $id('wd-tab-btn-cos');
  if (achTab) { achTab.classList.toggle('active', isAch); achTab.setAttribute('aria-selected', isAch ? 'true' : 'false'); }
  if (cosTab) { cosTab.classList.toggle('active', !isAch); cosTab.setAttribute('aria-selected', !isAch ? 'true' : 'false'); }
  const panelAch = $id('wd-panel-ach'), panelCos = $id('wd-panel-cos');
  if (panelAch) panelAch.classList.toggle('hidden', !isAch);
  if (panelCos) panelCos.classList.toggle('hidden', isAch);
  if (isAch) _wdRenderAchTab(); else _wdRenderCosTab();
  if (body) body.scrollTop = resetScroll ? 0 : prevScroll;
  if (!isAch && UI._wdScrollFocus) {
    UI._wdScrollFocus = false;
    const focusEl = drawer.querySelector('.wd-item-card.focus');
    if (focusEl && typeof focusEl.scrollIntoView === 'function') {
      try { focusEl.scrollIntoView({ block: 'center', behavior: 'auto' }); } catch (e) { /* ignore */ }
    }
  }
}

function _wdRenderAchTab() {
  let sum = { unlockedCount: 0, totalCount: (typeof ACH_DEFS !== 'undefined' ? ACH_DEFS.length : 0), hellUnlocked: 0, hellTotal: 6, cheatUnlockAll: false };
  try { if (typeof achSummary === 'function') sum = achSummary() || sum; } catch (e) { /* ignore */ }
  const cheat = !!sum.cheatUnlockAll;
  const defs = (typeof ACH_DEFS !== 'undefined' && Array.isArray(ACH_DEFS)) ? ACH_DEFS : [];
  const sumEl = $id('wd-ach-summary');
  if (sumEl) {
    const pct = sum.totalCount ? (sum.unlockedCount / sum.totalCount * 100) : 0;
    sumEl.innerHTML = `<div class="wd-sum-top">
        <div class="wd-sum-item"><span>已解锁成就</span><b>${sum.unlockedCount} <small>/ ${sum.totalCount}</small></b></div>
        <div class="wd-sum-item hell"><span>地狱暴走</span><b>${sum.hellUnlocked} <small>/ ${sum.hellTotal}</small></b></div>
        ${cheat ? '<div class="wd-cheat-badge">★ 秘籍全解锁</div>' : ''}
      </div>
      <div class="wd-sum-bar"><i style="width:${pct.toFixed(1)}%"></i></div>`;
  }
  const catsEl = $id('wd-ach-cats');
  if (catsEl) {
    const cats = (typeof ACH_CATEGORIES !== 'undefined' && Array.isArray(ACH_CATEGORIES)) ? ACH_CATEGORIES : [{ id: 'all', label: '全部', en: 'ALL' }];
    let html = '';
    for (let i = 0; i < cats.length; i++) {
      const c = cats[i];
      const active = UI.wdCat === c.id;
      let cnt = '';
      if (c.id === 'all') {
        cnt = `<b>${sum.unlockedCount}/${sum.totalCount}</b>`;
      } else {
        const catDefs = defs.filter(d => d.category === c.id);
        let un = 0;
        for (let k = 0; k < catDefs.length; k++) {
          if (cheat || (typeof achIsUnlocked === 'function' && achIsUnlocked(catDefs[k].id))) un++;
        }
        cnt = `<b>${un}/${catDefs.length}</b>`;
      }
      html += `<button class="wd-cat-btn${c.mythic ? ' mythic' : ''}${active ? ' active' : ''}" type="button" data-cat="${_wdEsc(c.id)}"><span>${_wdEsc(c.label)}</span><small>${_wdEsc(c.en || '')}</small>${cnt}</button>`;
    }
    catsEl.innerHTML = html;
  }
  const listEl = $id('wd-ach-list');
  if (!listEl) return;
  const filtered = (UI.wdCat && UI.wdCat !== 'all') ? defs.filter(d => d.category === UI.wdCat) : defs;
  let html = '';
  for (let i = 0; i < filtered.length; i++) {
    const def = filtered[i];
    const unlocked = cheat || (typeof achIsUnlocked === 'function' ? achIsUnlocked(def.id) : false);
    let prog = { cur: 0, target: def.target || 1, pct: 0 };
    if (typeof achGetProgress === 'function') {
      try { prog = achGetProgress(def.id) || prog; } catch (e) { /* ignore */ }
    }
    const target = Math.max(1, Number(prog.target) || Number(def.target) || 1);
    const cur = unlocked ? target : Math.max(0, Number(prog.cur) || 0);
    const pct = unlocked ? 100 : Math.max(0, Math.min(100, Number(prog.pct) || (cur / target * 100)));
    const reward = _wdCosmetic(def.rewardId);
    const rarityId = reward ? (reward.rarity || 'default') : 'default';
    const rar = _wdRarityInfo(rarityId);
    const rarityClass = 'rarity-' + rarityId;
    const secretLocked = !!(def.secret && !unlocked);
    const titleTxt = secretLocked ? '???' : def.name;
    const descTxt = secretLocked ? ('线索：' + (def.hint || '达成隐藏条件后揭晓')) : def.desc;
    const sw0 = reward ? _wdSwatchColor(reward, 0) : '#24f0ff';
    const sw1 = reward ? _wdSwatchColor(reward, 1) : '#ff2d95';
    html += `<div class="wd-ach-card${unlocked ? ' unlocked' : ' locked'}${def.hellOnly ? ' hell' : ''}${secretLocked ? ' secret' : ''} ${rarityClass}" data-ach="${_wdEsc(def.id)}">
      <div class="wd-ach-head">
        <div class="wd-ach-title-row">
          <span class="wd-ach-status ${unlocked ? 'on' : 'off'}">${unlocked ? '已解锁' : '未解锁'}</span>
          <span class="wd-ach-name">${_wdEsc(titleTxt)}</span>
          ${def.hellOnly ? '<span class="wd-hell-badge">地狱限定</span>' : ''}
          ${secretLocked ? '<span class="wd-secret-badge">隐藏</span>' : ''}
        </div>
        <div class="wd-ach-prog-num">${fmtNum(cur)} / ${fmtNum(target)}</div>
      </div>
      <div class="wd-ach-desc">${_wdEsc(descTxt)}</div>
      <div class="wd-ach-prog"><div class="wd-ach-bar"><i style="width:${pct.toFixed(1)}%"></i></div></div>
      <div class="wd-ach-foot">
        <div class="wd-ach-reward">${reward ? `<i class="wd-swatch" style="--c1:${sw0};--c2:${sw1}"></i><span class="wd-ach-reward-name">${_wdEsc(reward.name)}</span><span class="wd-rarity ${rarityClass}">${_wdEsc(rar.label)}</span>` : '<span class="wd-ach-reward-name">无附加奖励</span>'}</div>
        ${unlocked && reward ? `<button class="wd-go-equip" type="button" data-ach="${_wdEsc(def.id)}" data-slot="${_wdEsc(reward.slot)}" data-item="${_wdEsc(reward.id)}">去装备</button>` : ''}
      </div>
    </div>`;
  }
  listEl.innerHTML = html || '<div class="wd-empty">该分类暂无成就</div>';
}

function _wdPhase2TeaserHtml(slotDef) {
  const t = (slotDef && WD_PHASE2_TEASERS[slotDef.id]) || null;
  const label = slotDef ? slotDef.label : '二期内容';
  const en = slotDef ? (slotDef.en || '') : '';
  const desc = t ? t.desc : '该部位将在二期更新中开放，敬请期待。';
  const items = (t && Array.isArray(t.items)) ? t.items : ['二期更新内容'];
  let lis = '';
  for (let i = 0; i < items.length; i++) lis += `<li>${_wdEsc(items[i])}</li>`;
  return `<div class="wd-roadmap-card">
    <span class="wd-roadmap-badge">PHASE 2 // 二期开放</span>
    <div class="wd-roadmap-title">${_wdEsc(label)} <small>${_wdEsc(en)}</small></div>
    <div class="wd-roadmap-desc">${_wdEsc(desc)}</div>
    <ul class="wd-roadmap-list">${lis}</ul>
  </div>`;
}

function _wdDetailHtml(item, slot, equipped, previewObj) {
  if (!item) return '<div class="wd-empty">选择一件装扮查看详情</div>';
  const unlocked = _wdItemUnlocked(item.id);
  const rar = _wdRarityInfo(item.rarity);
  const rarityClass = 'rarity-' + (item.rarity || 'default');
  const cheat = !!(typeof ACH !== 'undefined' && ACH && ACH.data && ACH.data.cheatUnlockAll);
  const previewing = !unlocked && previewObj && previewObj[slot] === item.id;
  const isEquipped = equipped && equipped[slot] === item.id;
  const stateTxt = isEquipped ? '已装备' : unlocked ? '已解锁' : '未解锁';
  const stateCls = isEquipped ? 'equipped' : unlocked ? 'unlocked' : 'locked';
  let unlockHtml = '';
  const achId = item.achId || null;
  if (cheat) {
    unlockHtml = '<span class="wd-unlock-tag cheat">★ 秘籍已全解锁</span>';
  } else if (!achId) {
    unlockHtml = `<span class="wd-unlock-tag">${item.rarity === 'default' ? '默认自带 · 初始可用' : '免费解锁 · 初始可用'}</span>`;
  } else {
    const defs = (typeof ACH_DEFS !== 'undefined' && Array.isArray(ACH_DEFS)) ? ACH_DEFS : [];
    const def = defs.find(d => d.id === achId) || null;
    if (def) {
      const isUn = (typeof achIsUnlocked === 'function') ? achIsUnlocked(achId) : false;
      let p = { cur: 0, target: def.target || 1 };
      if (typeof achGetProgress === 'function') {
        try { p = achGetProgress(achId) || p; } catch (e) { /* ignore */ }
      }
      const target = Math.max(1, Number(p.target) || Number(def.target) || 1);
      const cur = isUn ? target : Math.max(0, Number(p.cur) || 0);
      unlockHtml = `<span class="wd-unlock-tag${isUn ? ' done' : ''}">${isUn ? '已解锁' : '解锁条件'} · 成就「${_wdEsc(def.name)}」<b>${fmtNum(cur)}/${fmtNum(target)}</b></span>`;
    } else {
      unlockHtml = '<span class="wd-unlock-tag">通过成就解锁</span>';
    }
  }
  return `<div class="wd-detail-top">
      <i class="wd-orb big" style="--c1:${_wdSwatchColor(item, 0)};--c2:${_wdSwatchColor(item, 1)}"></i>
      <div class="wd-detail-head">
        <div class="wd-detail-name">${_wdEsc(item.name)} <span class="wd-rarity ${rarityClass}">${_wdEsc(rar.label)}</span></div>
        <div class="wd-detail-en">${_wdEsc(item.en || '')}</div>
      </div>
      <div class="wd-detail-state"><span class="wd-item-state ${stateCls}">${stateTxt}</span></div>
    </div>
    <div class="wd-detail-desc">${_wdEsc(item.desc || '')}</div>
    <div class="wd-detail-unlock">${unlockHtml}</div>
    ${previewing ? '<div class="wd-preview-note">试穿预览中（未解锁）· 关闭面板后自动还原为已装备项</div>' : ''}`;
}

function _wdRenderCosTab() {
  const slotDefs = (typeof COSMETIC_SLOTS !== 'undefined' && Array.isArray(COSMETIC_SLOTS)) ? COSMETIC_SLOTS : [];
  let slot = UI.wdSlot;
  let slotDef = _wdSlotDef(slot);
  if (!slotDef && slotDefs.length) {
    slotDef = slotDefs.find(s => s.phase === 1) || slotDefs[0];
    slot = slotDef.id;
    UI.wdSlot = slot;
  }
  const phase2 = !!(slotDef && slotDef.phase === 2);
  const previewObj = (typeof ACH !== 'undefined' && ACH && ACH.preview && typeof ACH.preview === 'object') ? ACH.preview : {};
  const previewSetId = (typeof ACH !== 'undefined' && ACH) ? ACH.previewSetId : null;
  const anyPreview = Object.keys(previewObj).length > 0 || !!previewSetId;
  const clearBtn = $id('btn-clear-preview');
  if (clearBtn) clearBtn.classList.toggle('hidden', !anyPreview);
  const hellBanner = $id('wd-hell-banner');
  if (hellBanner) hellBanner.classList.toggle('previewing', previewSetId === 'hell_mythic');
  const equipped = (typeof achGetEquipped === 'function') ? (achGetEquipped() || {}) : {};
  const effective = (typeof achGetEffectiveLoadout === 'function') ? (achGetEffectiveLoadout() || equipped) : equipped;
  const slotsEl = $id('wd-cos-slots');
  if (slotsEl) {
    let html = '';
    for (let i = 0; i < slotDefs.length; i++) {
      const s = slotDefs[i];
      const isActive = s.id === slot;
      const isP2 = s.phase === 2;
      const items = (typeof getCosmeticsBySlot === 'function') ? (getCosmeticsBySlot(s.id) || []) : [];
      let un = 0;
      for (let k = 0; k < items.length; k++) if (_wdItemUnlocked(items[k].id)) un++;
      const pvDot = previewObj[s.id] ? '<i class="wd-slot-pv" title="试穿中"></i>' : '';
      html += `<button class="wd-slot-btn${isActive ? ' active' : ''}${isP2 ? ' phase2' : ''}" type="button" data-slot="${_wdEsc(s.id)}">
        <span class="wd-slot-cn">${_wdEsc(s.label)}</span>
        <small>${_wdEsc(s.en || '')}</small>
        ${isP2 ? '<em class="wd-slot-tag">二期开放</em>' : `<span class="wd-slot-count">${un}/${items.length}</span>`}
        ${pvDot}
      </button>`;
    }
    slotsEl.innerHTML = html;
  }
  const detailEl = $id('wd-cos-detail');
  const gridEl = $id('wd-cos-grid');
  if (phase2) {
    if (detailEl) { detailEl.innerHTML = ''; detailEl.classList.add('hidden'); }
    if (gridEl) gridEl.innerHTML = _wdPhase2TeaserHtml(slotDef);
    return;
  }
  if (detailEl) detailEl.classList.remove('hidden');
  const items = (typeof getCosmeticsBySlot === 'function') ? (getCosmeticsBySlot(slot) || []) : [];
  let focusItem = null;
  if (UI.wdFocusItem) {
    for (let i = 0; i < items.length; i++) if (items[i].id === UI.wdFocusItem) { focusItem = items[i]; break; }
  }
  if (!focusItem) {
    const fid = effective[slot] || equipped[slot] || null;
    focusItem = _wdCosmetic(fid) || items[0] || null;
  }
  if (detailEl) detailEl.innerHTML = _wdDetailHtml(focusItem, slot, equipped, previewObj);
  if (gridEl) {
    let html = '';
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      const unlocked = _wdItemUnlocked(item.id);
      const eqOn = equipped[slot] === item.id;
      const pvOn = previewObj[slot] === item.id && !eqOn;
      let stateCls = 'locked', stateTxt = '未解锁';
      if (pvOn) { stateCls = 'preview'; stateTxt = '试穿中'; }
      else if (eqOn) { stateCls = 'equipped'; stateTxt = '已装备'; }
      else if (unlocked) { stateCls = 'unlocked'; stateTxt = '已解锁'; }
      const rarityId = item.rarity || 'default';
      const rarityClass = 'rarity-' + rarityId;
      const rar = _wdRarityInfo(rarityId);
      const focused = focusItem && focusItem.id === item.id;
      html += `<button class="wd-item-card ${rarityClass} state-${stateCls}${focused ? ' focus' : ''}" type="button" data-slot="${_wdEsc(slot)}" data-item="${_wdEsc(item.id)}">
        <div class="wd-item-top">
          <i class="wd-orb" style="--c1:${_wdSwatchColor(item, 0)};--c2:${_wdSwatchColor(item, 1)}"></i>
          <span class="wd-item-state ${stateCls}">${stateTxt}</span>
        </div>
        <div class="wd-item-name">${_wdEsc(item.name)}</div>
        <div class="wd-item-en">${_wdEsc(item.en || '')}</div>
        <div class="wd-item-foot">
          <span class="wd-rarity ${rarityClass}">${_wdEsc(rar.label)}</span>
          ${unlocked ? '' : '<span class="wd-lock-ico">🔒</span>'}
        </div>
      </button>`;
    }
    gridEl.innerHTML = html || '<div class="wd-empty">该部位暂无装扮</div>';
  }
}

function _wdOpenSaveModal(mode) {
  const modal = $id('wd-save-modal');
  if (!modal) return;
  UI.wdSaveMode = mode;
  const titleEl = $id('wd-save-title'), noteEl = $id('wd-save-note'), ta = $id('wd-save-text'), msg = $id('wd-save-msg');
  const copyBtn = $id('btn-wd-save-copy'), applyBtn = $id('btn-wd-save-apply');
  if (msg) { msg.textContent = ''; msg.className = 'wd-save-msg'; }
  if (copyBtn) copyBtn.classList.add('hidden');
  if (applyBtn) {
    applyBtn.classList.remove('hidden', 'danger');
    applyBtn.disabled = false;
    applyBtn.textContent = '确认';
  }
  if (ta) {
    ta.classList.remove('hidden');
    ta.readOnly = false;
    ta.value = '';
  }
  if (noteEl) noteEl.textContent = '';
  if (mode === 'export') {
    if (titleEl) titleEl.textContent = '导出存档';
    if (noteEl) noteEl.textContent = '复制下方存档文本并妥善保存，可在其他设备或浏览器导入。';
    if (ta) {
      let txt = '{}';
      try { if (typeof achExportJson === 'function') txt = achExportJson(); } catch (e) { txt = '{}'; }
      ta.value = txt;
      ta.readOnly = true;
    }
    if (copyBtn) copyBtn.classList.remove('hidden');
    if (applyBtn) applyBtn.classList.add('hidden');
  } else if (mode === 'import') {
    if (titleEl) titleEl.textContent = '导入存档';
    if (noteEl) noteEl.textContent = '粘贴存档 JSON 并点击「覆盖导入」。导入会替换当前全部成就、装扮与生涯进度。';
    if (ta) ta.placeholder = '在此粘贴存档 JSON ...';
    if (applyBtn) applyBtn.textContent = '覆盖导入';
  } else if (mode === 'reset') {
    if (titleEl) titleEl.textContent = '重置进度';
    if (noteEl) noteEl.textContent = '确认后将清空全部成就、解锁装扮、已装备项与生涯统计，且无法恢复。点击下方「确认重置」执行。';
    if (ta) ta.classList.add('hidden');
    if (applyBtn) { applyBtn.textContent = '确认重置'; applyBtn.classList.add('danger'); }
  }
  modal.classList.remove('hidden');
  if (mode === 'export' && ta) { try { ta.focus(); ta.select(); } catch (e) { /* ignore */ } }
  else if (mode === 'import' && ta) { try { ta.focus(); } catch (e) { /* ignore */ } }
}

function _wdLegacyCopy(ta) {
  try { ta.focus(); ta.select(); return !!document.execCommand('copy'); } catch (e) { return false; }
}

function _wdSaveCopy() {
  const ta = $id('wd-save-text');
  if (!ta) return;
  const text = ta.value || '';
  const msg = $id('wd-save-msg');
  const done = (ok) => {
    if (!msg) return;
    msg.textContent = ok ? '已复制到剪贴板' : '复制失败 · 请手动全选（Ctrl+C）复制';
    msg.className = 'wd-save-msg ' + (ok ? 'ok' : 'err');
  };
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      navigator.clipboard.writeText(text).then(() => done(true)).catch(() => done(_wdLegacyCopy(ta)));
      return;
    }
  } catch (e) { /* fall through */ }
  done(_wdLegacyCopy(ta));
}

function _wdSaveApply() {
  const mode = UI.wdSaveMode;
  const msg = $id('wd-save-msg');
  const showMsg = (text, cls) => {
    if (!msg) return;
    msg.textContent = text;
    msg.className = 'wd-save-msg' + (cls ? ' ' + cls : '');
  };
  if (mode === 'reset') {
    try { if (typeof achReset === 'function') achReset(); } catch (e) { /* ignore */ }
    try { if (typeof achClearPreview === 'function') achClearPreview(); } catch (e) { /* ignore */ }
    _wdClick();
    _wdCloseSaveModal();
    UI.wdFocusItem = null;
    uiRefreshWardrobe();
    return;
  }
  if (mode === 'import') {
    const ta = $id('wd-save-text');
    const text = ta ? ta.value : '';
    if (typeof achImportJson !== 'function') { showMsg('导入接口不可用', 'err'); return; }
    let res = null;
    try { res = achImportJson(text); } catch (e) { res = { ok: false, error: String((e && e.message) || e) }; }
    if (res && res.ok) {
      try { if (typeof achClearPreview === 'function') achClearPreview(); } catch (e) { /* ignore */ }
      _wdClick();
      _wdCloseSaveModal();
      UI.wdFocusItem = null;
      uiRefreshWardrobe();
    } else {
      const map = {
        'empty input': '请先粘贴存档 JSON 文本',
        'invalid JSON': 'JSON 解析失败：格式无效',
        'invalid root object': '存档根结构无效',
        'unsupported schema version': '不支持的存档版本（需要 v: 1）',
        'invalid unlocked map': '存档缺少有效的 unlocked 数据',
        'invalid career object': '存档缺少有效的 career 数据',
        'invalid equipped object': '存档中的 equipped 数据无效',
      };
      const err = (res && res.error) ? String(res.error) : '未知错误';
      showMsg('导入失败：' + (map[err] || err), 'err');
    }
    return;
  }
  _wdCloseSaveModal();
}

function _wdOpenWardrobeTab(tab) {
  UI.wdTab = (tab === 'cos') ? 'cos' : 'ach';
  _wdClick();
  _wdRenderWardrobe(true);
}

function _wdOnCatClick(e) {
  const btn = e.target && e.target.closest ? e.target.closest('.wd-cat-btn') : null;
  if (!btn) return;
  UI.wdCat = btn.dataset.cat || 'all';
  _wdClick();
  _wdRenderWardrobe(true);
}

function _wdOnGoEquip(e) {
  const btn = e.target && e.target.closest ? e.target.closest('.wd-go-equip') : null;
  if (!btn) return;
  const slot = btn.dataset.slot || '';
  const itemId = btn.dataset.item || '';
  if (!slot || !itemId) return;
  _wdClick();
  if (_wdItemUnlocked(itemId) && typeof achEquip === 'function') {
    try { achEquip(slot, itemId); } catch (err) { /* ignore */ }
  }
  uiOpenWardrobe('cos', slot, itemId);
}

function _wdOnSlotClick(e) {
  const btn = e.target && e.target.closest ? e.target.closest('.wd-slot-btn') : null;
  if (!btn) return;
  const slot = btn.dataset.slot || '';
  if (!_wdSlotDef(slot)) return;
  UI.wdSlot = slot;
  UI.wdFocusItem = null;
  _wdClick();
  _wdRenderWardrobe(false);
}

function _wdOnGridClick(e) {
  const card = e.target && e.target.closest ? e.target.closest('.wd-item-card') : null;
  if (!card) return;
  const slot = card.dataset.slot || UI.wdSlot;
  const itemId = card.dataset.item || '';
  const item = _wdCosmetic(itemId);
  if (!item || !_wdSlotDef(slot)) return;
  UI.wdSlot = slot;
  UI.wdFocusItem = itemId;
  if (_wdItemUnlocked(itemId)) {
    if (typeof achEquip === 'function') {
      try { achEquip(slot, itemId); } catch (err) { _wdClick(); }
    } else _wdClick();
  } else {
    if (typeof achSetPreview === 'function') {
      try { achSetPreview(slot, itemId); } catch (err) { /* ignore */ }
    }
    _wdClick();
  }
  _wdTriggerSlotFx(slot);
  uiRefreshWardrobe();
}

function uiClearAchToasts() {
  for (let i = 0; i < UI.achToastTimers.length; i++) { try { clearTimeout(UI.achToastTimers[i]); } catch (e) { /* ignore */ } }
  UI.achToastTimers.length = 0;
  UI.achToastQueue.length = 0;
  UI.achToastActive = 0;
  const stack = $id('ach-toast-stack');
  if (stack) stack.innerHTML = '';
}

function uiShowAchToast(ach) {
  if (!ach || typeof ach !== 'object') return;
  const stack = $id('ach-toast-stack');
  if (!stack) return;
  UI.achToastQueue.push(ach);
  _wdPumpAchToasts();
}

function _wdPumpAchToasts() {
  const stack = $id('ach-toast-stack');
  if (!stack) return;
  while (UI.achToastActive < 2 && UI.achToastQueue.length) {
    const def = UI.achToastQueue.shift();
    _wdShowToastEl(stack, def);
  }
}

function _wdShowToastEl(stack, def) {
  const reward = _wdCosmetic(def.rewardId);
  const rarityId = reward ? (reward.rarity || 'default') : 'default';
  const rar = _wdRarityInfo(rarityId);
  const cheat = !!(typeof ACH !== 'undefined' && ACH && ACH.data && ACH.data.cheatUnlockAll);
  const mythic = !!(def.hellOnly || def.mythic || (reward && reward.rarity === 'mythic') || cheat);
  const el = document.createElement('div');
  el.className = 'ach-toast' + (mythic ? ' mythic' : '') + (def.hellOnly ? ' hell' : '');
  const kicker = mythic
    ? (def.hellOnly ? 'HELL REWARD // 地狱解锁' : 'MYTHIC UNLOCK // 神话解锁')
    : 'ACHIEVEMENT UNLOCKED // 成就解锁';
  const sw0 = reward ? _wdSwatchColor(reward, 0) : '#24f0ff';
  const sw1 = reward ? _wdSwatchColor(reward, 1) : '#ff2d95';
  el.innerHTML = `<div class="ach-toast-kicker"><span>${kicker}</span><b>★ ${def.hellOnly ? 'HELL' : 'NEW'}</b></div>
    <div class="ach-toast-title">${_wdEsc(def.name || '成就解锁')}</div>
    <div class="ach-toast-desc">${_wdEsc(def.desc || def.hint || '')}</div>
    ${reward ? `<div class="ach-toast-reward"><i class="wd-swatch" style="--c1:${sw0};--c2:${sw1}"></i><span class="ach-toast-reward-name">${_wdEsc(reward.name)}</span><span class="wd-rarity rarity-${rarityId}">${_wdEsc(rar.label)}</span></div>` : ''}`;
  stack.appendChild(el);
  UI.achToastActive++;
  const t1 = setTimeout(() => {
    el.classList.add('leaving');
    const t2 = setTimeout(() => {
      if (el.parentNode) el.parentNode.removeChild(el);
      UI.achToastActive = Math.max(0, UI.achToastActive - 1);
      _wdPumpAchToasts();
    }, 340);
    UI.achToastTimers.push(t2);
  }, 3800);
  UI.achToastTimers.push(t1);
  if (UI.achToastTimers.length > 60) UI.achToastTimers.splice(0, UI.achToastTimers.length - 60);
}

function uiRenderResultUnlocks(newList) {
  const box = $id('res-ach-box'), list = $id('res-ach-list');
  if (!box || !list) return;
  const allDefs = (typeof ACH_DEFS !== 'undefined' && Array.isArray(ACH_DEFS)) ? ACH_DEFS : [];
  const defs = [];
  if (Array.isArray(newList)) {
    for (let i = 0; i < newList.length; i++) {
      const entry = newList[i];
      if (!entry) continue;
      if (typeof entry === 'string') {
        const d = allDefs.find(x => x.id === entry);
        if (d) defs.push(d);
      } else if (typeof entry === 'object') {
        const d = entry.id ? (allDefs.find(x => x.id === entry.id) || entry) : entry;
        defs.push(d);
      }
    }
  }
  if (!defs.length) {
    list.innerHTML = '';
    box.classList.add('hidden');
    return;
  }
  const lan = !!(typeof MP !== 'undefined' && MP && MP.active);
  let html = '';
  for (let i = 0; i < defs.length; i++) {
    const def = defs[i];
    const reward = _wdCosmetic(def.rewardId);
    const rarityId = reward ? (reward.rarity || 'default') : 'default';
    const rar = _wdRarityInfo(rarityId);
    const mythic = !!(def.hellOnly || (reward && reward.rarity === 'mythic'));
    const sw0 = reward ? _wdSwatchColor(reward, 0) : '#24f0ff';
    const sw1 = reward ? _wdSwatchColor(reward, 1) : '#ff2d95';
    const slot = reward ? reward.slot : '';
    const itemId = reward ? reward.id : '';
    let btnHtml = '';
    if (lan) {
      btnHtml = `<button class="res-ach-equip" type="button" disabled title="联机对局中，离开房间后可在标题页打开装扮工坊">离开房间后装备</button>`;
    } else if (reward && slot && itemId) {
      btnHtml = `<button class="res-ach-equip" type="button" data-slot="${_wdEsc(slot)}" data-item="${_wdEsc(itemId)}">去装备</button>`;
    }
    html += `<div class="res-ach-item rarity-${rarityId}${mythic ? ' mythic' : ''}${def.hellOnly ? ' hell' : ''}">
      <div class="res-ach-info">
        <div class="res-ach-name"><span class="res-ach-star">★</span>${_wdEsc(def.name || def.id || '新成就')}${def.hellOnly ? '<em class="wd-hell-badge">地狱限定</em>' : ''}</div>
        <div class="res-ach-reward">${reward ? `<i class="wd-swatch" style="--c1:${sw0};--c2:${sw1}"></i><span>解锁装扮 · ${_wdEsc(reward.name)}</span><span class="wd-rarity rarity-${rarityId}">${_wdEsc(rar.label)}</span>` : '<span>解锁成就</span>'}</div>
      </div>
      ${btnHtml}
    </div>`;
  }
  list.innerHTML = html;
  box.classList.remove('hidden');
}

function _wdOnResEquipClick(e) {
  const btn = e.target && e.target.closest ? e.target.closest('.res-ach-equip') : null;
  if (!btn || btn.disabled) return;
  if (typeof MP !== 'undefined' && MP && MP.active) return;
  const slot = btn.dataset.slot || '';
  const itemId = btn.dataset.item || '';
  if (!slot || !itemId) return;
  _wdClick();
  UI.wdPending = { tab: 'cos', slot, itemId };
  if (typeof returnToTitle === 'function') {
    try { returnToTitle(); } catch (err) { UI.wdPending = null; }
  } else {
    UI.wdPending = null;
  }
}

function _wdKeyDown(e) {
  if (!e) return;
  const stopAll = () => {
    if (e.stopImmediatePropagation) e.stopImmediatePropagation();
    if (e.stopPropagation) e.stopPropagation();
  };
  const modal = $id('wd-save-modal');
  const modalOpen = !!(modal && !modal.classList.contains('hidden'));
  const target = e.target;
  const tag = target && target.tagName ? String(target.tagName).toUpperCase() : '';
  const inField = tag === 'TEXTAREA' || tag === 'INPUT' || tag === 'SELECT';
  const isEsc = e.code === 'Escape' || e.key === 'Escape' || e.key === 'Esc';
  if (modalOpen) {
    if (isEsc) {
      if (e.preventDefault) e.preventDefault();
      stopAll();
      _wdClick();
      _wdCloseSaveModal();
      return;
    }
    stopAll();
    return;
  }
  if (!UI.wardrobeOpen) return;
  if (isEsc) {
    if (e.preventDefault) e.preventDefault();
    stopAll();
    _wdClick();
    uiCloseWardrobe();
    return;
  }
  if (inField) { stopAll(); return; }
  if (e.code === 'KeyM') return;
  if (typeof wdOrbitKeyDown === 'function' && wdOrbitKeyDown(e)) { stopAll(); return; }
  stopAll();
}

function _wdInitBindings() {
  if (UI._wdBindingsDone) return;
  UI._wdBindingsDone = true;
  const bindClick = (id, fn) => { const el = $id(id); if (el) el.addEventListener('click', fn); };
  bindClick('btn-wardrobe', () => {
    if (typeof G === 'undefined' || !G || G.state !== 'title') return;
    if (typeof MP !== 'undefined' && MP && (MP.active || MP.uiOpen)) return;
    if (typeof SFX !== 'undefined' && SFX && typeof SFX.init === 'function') {
      try { SFX.init(); } catch (e) { /* ignore audio errors */ }
    }
    _wdClick();
    uiOpenWardrobe('ach');
  });
  bindClick('btn-wardrobe-close', () => { _wdClick(); uiCloseWardrobe(); });
  bindClick('wd-tab-btn-ach', () => _wdOpenWardrobeTab('ach'));
  bindClick('wd-tab-btn-cos', () => _wdOpenWardrobeTab('cos'));
  bindClick('btn-preview-hell-set', () => {
    _wdClick();
    if (typeof achPreviewSet === 'function') {
      try { achPreviewSet('hell_mythic'); } catch (e) { /* ignore */ }
    }
    UI.wdFocusItem = null;
    uiRefreshWardrobe();
  });
  bindClick('btn-clear-preview', () => {
    _wdClick();
    if (typeof achClearPreview === 'function') {
      try { achClearPreview(); } catch (e) { /* ignore */ }
    }
    uiRefreshWardrobe();
  });
  bindClick('btn-ach-export', () => { _wdClick(); _wdOpenSaveModal('export'); });
  bindClick('btn-ach-import', () => { _wdClick(); _wdOpenSaveModal('import'); });
  bindClick('btn-ach-reset', () => { _wdClick(); _wdOpenSaveModal('reset'); });
  bindClick('btn-wd-save-copy', () => { _wdSaveCopy(); });
  bindClick('btn-wd-save-apply', () => { _wdSaveApply(); });
  bindClick('btn-wd-save-cancel', () => { _wdClick(); _wdCloseSaveModal(); });

  const catsEl = $id('wd-ach-cats');
  if (catsEl) catsEl.addEventListener('click', _wdOnCatClick);
  const achListEl = $id('wd-ach-list');
  if (achListEl) achListEl.addEventListener('click', _wdOnGoEquip);
  const slotsEl = $id('wd-cos-slots');
  if (slotsEl) slotsEl.addEventListener('click', _wdOnSlotClick);
  const gridEl = $id('wd-cos-grid');
  if (gridEl) gridEl.addEventListener('click', _wdOnGridClick);
  const fxBar = $id('wd-fx-bar');
  if (fxBar) fxBar.addEventListener('click', (e) => {
    const btn = e.target && e.target.closest ? e.target.closest('.wd-fx-btn') : null;
    if (!btn) return;
    const kind = btn.dataset.fx || '';
    _wdClick();
    if (typeof previewRiderFx === 'function') {
      try { previewRiderFx(kind); } catch (err) { /* ignore */ }
    }
    btn.classList.remove('firing');
    void btn.offsetWidth;
    btn.classList.add('firing');
    clearTimeout(btn._wdFxTimer);
    btn._wdFxTimer = setTimeout(() => btn.classList.remove('firing'), (typeof PREVIEW !== 'undefined' && PREVIEW.enabled) ? 1800 : 420);
  });
  const saveModal = $id('wd-save-modal');
  if (saveModal) saveModal.addEventListener('click', (e) => { if (e.target === saveModal) _wdCloseSaveModal(); });
  const resAchList = $id('res-ach-list');
  if (resAchList) resAchList.addEventListener('click', _wdOnResEquipClick);

  if (!UI._wdKeysBound) {
    UI._wdKeysBound = true;
    document.addEventListener('keydown', _wdKeyDown);
    window.addEventListener('keydown', _wdKeyDown);
  }
}
