// ==================== ui.js ====================
// ============================================================================
// ui.js — DOM HUD, title, countdown, banners, enemy tags, results sequence
// ============================================================================
const UI = {
  tags: [], humanTags: [], nitroCells: [], markers: [], feedCount: 0,
  resultTimers: [], resultRAF: 0, bannerTimer: 0, comboBumpTimer: 0, cdTimer: 0, cdHideTimer: 0,
  lastDistrict: -1, resultsReady: false, bestShown: false,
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
}

function uiRebuildRacers() {
  UI.lastDistrict = -1;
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
  const radioBubbles = $id('radio-bubbles');
  if (radioBubbles) radioBubbles.textContent = '';
  _hudCache.radioKey = '';
  UI.tags = [];
  for (const ai of G.ais) {
    const el = document.createElement('div');
    el.className = 'etag tier' + ai.tier + (ai.boss ? ' boss' : '');
    el.innerHTML = `<div class="et-bubble"><span></span></div><div class="et-alert"><b>!</b><em></em></div><div class="et-row"><span class="et-tier" style="--tc:${ai.tierColor}">${ai.tierLabel}</span><span class="et-name">${ai.name}</span></div><div class="et-bar"><i></i></div>`;
    wu.appendChild(el);
    UI.tags.push({ root: el, bar: el.querySelector('.et-bar i'), em: el.querySelector('.et-alert em'), alert: el.querySelector('.et-alert'), bubble: el.querySelector('.et-bubble'), bubbleSpan: el.querySelector('.et-bubble span'), _tone: '', _bubbleText: '' });
  }
  // other human riders' name tags
  UI.humanTags = [];
  for (let s = 0; s < SEAT_COLORS.length; s++) {
    const el = document.createElement('div');
    el.className = 'htag';
    el.style.setProperty('--hc', seatColor(s).css);
    el.innerHTML = '<div class="ht-row"><i class="ht-gem"></i><span class="ht-name"></span></div>';
    wu.appendChild(el);
    UI.humanTags.push({ root: el, name: el.querySelector('.ht-name') });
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
}

function uiEnterCountdown() {
  clearResultTimers();
  clearCountdownTimers();
  const inMp = !!MP.active;
  $id('btn-pause-label').textContent = inMp ? 'Ⅱ 离开' : 'Ⅱ 暂停';
  $id('btn-pause-hud').title = inMp ? '离开对局 (ESC)' : '暂停 (ESC)';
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
  UI.bannerTimer = setTimeout(() => { b.classList.remove('show'); }, 2600);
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
  setTimeout(() => { if (el.parentNode) el.parentNode.removeChild(el); }, 980);
}

function uiPulseCombo() {
  const box = $id('combo-box');
  if (!box) return;
  box.classList.add('on');
  box.classList.remove('bump');
  void box.offsetWidth;
  box.classList.add('bump');
  clearTimeout(UI.comboBumpTimer);
  UI.comboBumpTimer = setTimeout(() => box.classList.remove('bump'), 220);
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
    el._nearGainTimer = setTimeout(() => el.classList.remove('neargain'), 360);
  }
}

function hideAllTags() {
  for (const t of UI.tags) {
    t.root.classList.remove('on', 'windup', 'heavy', 'speaking', 'tone-angry', 'tone-fierce', 'tone-taunt', 'tone-boss', 'tone-reply');
    t._tone = '';
    if (t._bubbleText) {
      t._bubbleText = '';
      if (t.bubbleSpan) t.bubbleSpan.textContent = '';
    }
  }
  for (const t of UI.humanTags) { t.root.classList.remove('on', 'drop'); }
  const radioBubbles = $id('radio-bubbles');
  if (radioBubbles && radioBubbles.firstChild) radioBubbles.textContent = '';
  if (_hudCache) _hudCache.radioKey = '';
  uiClearLiveStandings();
}
function uiUpdateHumanTags() {
  if (!UI.humanTags || !UI.humanTags.length) return;
  const show = typeof MP !== 'undefined' && MP.active && (G.state === 'countdown' || G.state === 'race');
  for (const t of UI.humanTags) t.root.classList.remove('on');
  const vp = G.camVP;
  if (!show || !vp) return;
  const W = R.cssW, Hh = R.cssH;
  for (const h of G.humans || []) {
    if (!h || h === G.player || h.finished) continue;
    const t = UI.humanTags[h.seat];
    if (!t) continue;
    const wx = centerX(h.z) - h.lat, wy = roadY(h.z, h.lat) + 2.95, wz = h.z;
    const sc = projectToScreen(vp, wx, wy, wz, W, Hh);
    if (!sc.visible || sc.x < -40 || sc.x > W + 40 || sc.y < 12 || sc.y > Hh - 8) continue;
    const txt = (h.name || '宾客') + (h.dropped ? ' · 掉线' : '');
    if (t.name.textContent !== txt) t.name.textContent = txt;
    t.root.classList.toggle('drop', !!h.dropped);
    t.root.classList.add('on');
    t.root.style.transform = `translate3d(${sc.x.toFixed(1)}px, ${sc.y.toFixed(1)}px, 0)`;
  }
}
function uiHideThreats() {
  $id('threat-left').classList.remove('on');
  $id('threat-right').classList.remove('on');
}

function uiClearLiveStandings() {
  const box = $id('hud-standings');
  if (box && box.firstChild) box.textContent = '';
  if (_hudCache) _hudCache.standingsKey = '';
}

function uiUpdateLiveStandings() {
  const box = $id('hud-standings');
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
function uiUpdateHUD() {
  const p = G.player, s = G.stats;
  if (!p) return;
  const state = G.state;
  const racing = state === 'race' || state === 'finish' || state === 'results';
  $id('pos-num').textContent = G.rank;
  $id('pos-of').textContent = '/ ' + (G.ais.length + G.humans.length);
  $id('race-time').textContent = fmtTime(s.time, 2);
  $id('score-now').textContent = fmtNum(G.score.total);
  const di = districtAt(clamp(p.z, 0, TRACK_LEN - 1));
  if (di !== UI.lastDistrict) {
    UI.lastDistrict = di;
    const d = DISTRICTS[di];
    $id('district-idx').textContent = d.index;
    $id('district-name').textContent = d.name;
    $id('district-en').textContent = d.en;
    $id('dn')?.remove?.();
  }
  const prog = clamp(p.z / FINISH_Z, 0, 1) * 100;
  $id('progress-player').style.left = prog.toFixed(2) + '%';
  $id('dist-now').textContent = fmtNum(clamp(p.z, 0, FINISH_Z)) + ' m';
  // markers
  for (let i = 0; i < UI.markers.length; i++) {
    const ai = G.ais[i], m = UI.markers[i];
    if (!ai) continue;
    const down = !ai.alive && (ai.crashTimer || 0) > 0;
    if (!ai.alive && !down) {
      m.style.display = 'none';
      m.classList.remove('down');
      continue;
    }
    m.style.display = '';
    m.classList.toggle('down', down);
    const mp = clamp((ai.finished ? FINISH_Z : ai.z) / FINISH_Z, 0, 1) * 100;
    m.style.left = mp.toFixed(2) + '%';
  }
  // boss bar
  const boss = G.ais[G.ais.length - 1];
  const bossBar = $id('boss-bar');
  const showBoss = racing && state === 'race' && boss.alive && !boss.finished && Math.abs(boss.z - p.z) < 46;
  bossBar.classList.toggle('hidden', !showBoss);
  if (showBoss) {
    $id('boss-hp-fill').style.width = clamp(boss.health / boss.healthMax, 0, 1) * 100 + '%';
    $id('boss-hp-txt').textContent = Math.max(0, Math.ceil(boss.health)) + ' / ' + boss.healthMax;
  }
  // health
  const hpPct = clamp(p.health / p.maxHealth, 0, 1);
  const hpFill = $id('hp-fill'), hpLag = $id('hp-lag');
  hpFill.style.width = (hpPct * 100).toFixed(1) + '%';
  hpLag.style.width = (hpPct * 100).toFixed(1) + '%';
  $id('hp-txt').textContent = Math.max(0, Math.ceil(p.health));
  $id('hp-txt').style.color = hpPct < 0.3 ? '#ff6676' : '#fff';
  hpFill.parentElement.classList.toggle('low', hpPct < 0.3);
  $id('guard-fill').style.width = clamp(p.guard / p.guardMax, 0, 1) * 100 + '%';
  $id('guard-val').textContent = Math.round(p.guard);
  // speed
  const kmh = speedToKmh(p.speed);
  $id('speed-num').textContent = kmh;
  const maxRef = p.spec.speedMax + 19.0 * p.spec.boostPower + 4;
  const ratio = clamp(p.speed / maxRef, 0, 1);
  const arc = $id('speed-arc');
  arc.style.strokeDashoffset = (381.2 * (1 - ratio)).toFixed(1);
  let gear = 'N';
  if (p.speed > 1) gear = String(clamp(1 + Math.floor(ratio * 6), 1, 6));
  $id('gear').textContent = gear;
  const over = p.overdriveT > 0;
  $id('speedo').classList.toggle('boosting', p.boosting || over);
  $id('boost-tag').textContent = over ? 'OVERDRIVE' : 'NITRO';
  // nitro cells
  const nFrac = clamp(p.nitro / p.nitroMax, 0, 1);
  for (let i = 0; i < UI.nitroCells.length; i++) {
    const on = nFrac * UI.nitroCells.length >= i + 0.55;
    UI.nitroCells[i].classList.toggle('on', on);
  }
  const nw = $id('nitro-wrap');
  nw.classList.toggle('boosting', p.boosting);
  nw.classList.toggle('over', over);
  // combo
  const comboOn = p.combo >= 2 && state === 'race';
  const comboBox = $id('combo-box');
  comboBox.classList.toggle('on', comboOn);
  if (comboOn) {
    $id('combo-num').textContent = p.combo;
    $id('combo-time-fill').style.width = clamp(p.comboTime / 3.3, 0, 1) * 100 + '%';
  }
  // overdrive
  const odBox = $id('overdrive-box');
  let odPct, odLabel;
  if (over) { odPct = clamp(p.overdriveT / 7.5, 0, 1) * 100; odLabel = '超频暴走中 <small>OVERDRIVE ACTIVE</small>'; }
  else { odPct = clamp(p.overdrive, 0, 100); odLabel = '暴走能量 <small>OVERDRIVE</small>'; }
  odBox.classList.toggle('active', over);
  $id('od-fill').style.width = odPct.toFixed(1) + '%';
  $id('od-pct').textContent = Math.round(odPct) + '%';
  if (_hudCache.odLabel !== odLabel) { _hudCache.odLabel = odLabel; $id('od-label').innerHTML = odLabel; }
  // active item slot
  const slot = p.itemSlot === 'ram' || p.itemSlot === 'emp' ? p.itemSlot : null;
  const slotKey = slot || 'empty';
  if (_hudCache.itemSlot !== slotKey) {
    _hudCache.itemSlot = slotKey;
    const itemBtn = $id('hud-item-btn');
    if (itemBtn) {
      const icon = $id('item-slot-icon'), name = $id('item-slot-name');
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
    buffs.push(`<span class="buff-pill weapon">球棒 ×${charges}</span>`);
  }
  if ((p.ramT || 0) > 0) buffs.push(`<span class="buff-pill ram">冲撞 ${Number(p.ramT).toFixed(1)}s</span>`);
  if ((p.empSlowT || 0) > 0) buffs.push(`<span class="buff-pill emp">EMP减速 ${Number(p.empSlowT).toFixed(1)}s</span>`);
  if ((p.lightningSlowT || 0) > 0) buffs.push(`<span class="buff-pill lightning">紫雷麻痹 ${Number(p.lightningSlowT).toFixed(1)}s</span>`);
  if (p.drafting || (p.draftT || 0) > 0) buffs.push(`<span class="buff-pill draft">尾流加速</span>`);
  const buffHtml = buffs.join('');
  if (_hudCache.buffs !== buffHtml) {
    _hudCache.buffs = buffHtml;
    const buffsEl = $id('hud-buffs');
    if (buffsEl) buffsEl.innerHTML = buffHtml;
  }
  // hint
  $id('hud-hint').classList.toggle('fade', state !== 'race' || G.raceTime > 13);

  // enemy tags & threats
  if (state === 'race') { uiUpdateTags(); uiUpdateLiveStandings(); } else { hideAllTags(); uiHideThreats(); uiClearLiveStandings(); }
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
  const host = $id('radio-bubbles');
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

function uiUpdateTags() {
  const p = G.player;
  const vp = G.camVP;
  if (!vp) return;
  const W = R.cssW, Hh = R.cssH;
  let threatL = false, threatR = false;
  const offscreenSpeakers = [];
  for (let i = 0; i < G.ais.length; i++) {
    const ai = G.ais[i], t = UI.tags[i];
    if (!t) continue;
    const speaking = !!(ai.alive && !ai.finished && (ai.bubbleT || 0) > 0 && ai.bubbleText);
    const dz = ai.z - p.z;
    if (!ai.alive || ai.finished || dz < -14 || dz > 62) {
      t.root.classList.remove('on', 'windup', 'heavy', 'speaking');
      uiSetTagTone(t, '');
      if (speaking) uiPushOffscreenSpeaker(offscreenSpeakers, ai, i);
      continue;
    }
    const wx = centerX(ai.z) - ai.lat, wy = roadY(ai.z, ai.lat) + 2.85, wz = ai.z;
    const sc = projectToScreen(vp, wx, wy, wz, W, Hh);
    if (!sc.visible || sc.x < -40 || sc.x > W + 40 || sc.y < 40 || sc.y > Hh - 40) {
      t.root.classList.remove('on', 'windup', 'heavy', 'speaking');
      uiSetTagTone(t, '');
      if (speaking) uiPushOffscreenSpeaker(offscreenSpeakers, ai, i);
      continue;
    }
    t.root.classList.add('on');
    t.root.style.transform = `translate3d(${sc.x.toFixed(1)}px, ${sc.y.toFixed(1)}px, 0)`;
    t.bar.style.width = clamp(ai.health / ai.healthMax, 0, 1) * 100 + '%';
    const windup = !!(ai.atk && ai.atk.t < ai.atk.windupT + 0.05);
    const heavy = !!(windup && (ai.atk.def.dmg >= 15 || ai.atk.def.hyper));
    t.root.classList.toggle('windup', windup);
    t.root.classList.toggle('heavy', heavy);
    t.root.classList.toggle('speaking', speaking);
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
      t.em.textContent = ai.atk.def.label + '!';
      if (ai.atk.side < 0) threatR = true; else threatL = true;
    }
  }
  $id('threat-left').classList.toggle('on', threatL);
  $id('threat-right').classList.toggle('on', threatR);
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
  // clear old dynamic layers
  $id('grade-sparks').innerHTML = '';
  $id('res-confetti').innerHTML = '';
  document.querySelectorAll('.res-confetti-layer').forEach(el => el.remove());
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
  const res = $id('results');
  const stage = document.querySelector('.grade-stage');
  const rect = stage.getBoundingClientRect();
  const cx = rect.left + rect.width / 2, cy = rect.top + rect.height * 0.47;
  const palette = v.gradeIdx >= 4
    ? ['#ffd35a', '#ff2d95', '#24f0ff', '#ffffff', '#ff7a1a', '#9d5cff']
    : v.gradeIdx >= 2 ? ['#24f0ff', '#ffd35a', '#ffffff', '#ff6a2a', '#ff2d95'] : ['#9fb4d8', '#ffd35a', '#24f0ff', '#ffffff'];
  // radial sparks around the grade
  const sparks = $id('grade-sparks');
  const count = 26 + v.gradeIdx * 5;
  for (let i = 0; i < count; i++) {
    const el = document.createElement('span');
    el.className = 'spark';
    const c = palette[Math.floor(Math.random() * palette.length)];
    const sz = 3 + Math.random() * 5;
    el.style.width = sz + 'px'; el.style.height = sz + 'px';
    el.style.background = c; el.style.boxShadow = `0 0 ${6 + sz * 2}px ${c}`;
    sparks.appendChild(el);
    const a = Math.random() * TAU, d = rect.width * (0.28 + Math.random() * 0.5);
    const tx = Math.cos(a) * d, ty = Math.sin(a) * d * 0.85;
    const anim = el.animate([
      { transform: 'translate(-50%,-50%) translate(0,0) scale(1.2)', opacity: 1 },
      { transform: `translate(-50%,-50%) translate(${tx * 0.72}px, ${ty * 0.72}px) scale(.9)`, opacity: 1, offset: 0.55 },
      { transform: `translate(-50%,-50%) translate(${tx}px, ${ty + 40}px) scale(.1)`, opacity: 0 },
    ], { duration: 520 + Math.random() * 520, easing: 'cubic-bezier(.16,1,.3,1)', delay: Math.random() * 80 });
    anim.onfinish = () => el.remove();
  }
  // screen confetti cascade
  const layer = document.createElement('div');
  layer.className = 'res-confetti-layer';
  layer.style.cssText = 'position:absolute;inset:0;overflow:hidden;pointer-events:none;z-index:7;';
  res.appendChild(layer);
  const n = 46 + v.gradeIdx * 9 + (v.newBest ? 14 : 0);
  for (let i = 0; i < n; i++) {
    const el = document.createElement('span');
    el.className = 'shard';
    const c = palette[Math.floor(Math.random() * palette.length)];
    const w = 5 + Math.random() * 7, h = 12 + Math.random() * 16;
    el.style.cssText = `position:absolute;left:${cx}px;top:${cy}px;width:${w}px;height:${h}px;background:${c};box-shadow:0 0 10px ${c};border-radius:${Math.random() < 0.4 ? '50%' : '1px'};`;
    layer.appendChild(el);
    const a = -Math.PI * (0.08 + Math.random() * 0.84);
    const d = rect.width * (0.35 + Math.random() * 0.65);
    const ex = Math.cos(a) * d, ey = Math.sin(a) * d - 40;
    const fall = window.innerHeight * (0.55 + Math.random() * 0.55);
    const spin = (Math.random() < 0.5 ? -1 : 1) * (360 + Math.random() * 720);
    const anim = el.animate([
      { transform: 'translate(-50%,-50%) translate(0,0) rotate(0deg) scale(.5)', opacity: 1 },
      { transform: `translate(-50%,-50%) translate(${ex}px, ${ey}px) rotate(${spin * 0.35}deg) scale(1)`, opacity: 1, offset: 0.38 },
      { transform: `translate(-50%,-50%) translate(${ex + (Math.random() - 0.5) * 120}px, ${ey + fall}px) rotate(${spin}deg) scale(.85)`, opacity: 0 },
    ], { duration: 1500 + Math.random() * 950, easing: 'cubic-bezier(.15,.65,.3,1)', delay: 40 + Math.random() * 200 });
    anim.onfinish = () => el.remove();
  }
  setTimeout(() => { if (layer.parentNode) layer.parentNode.removeChild(layer); }, 3200);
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
