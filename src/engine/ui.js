// ==================== ui.js ====================
// ============================================================================
// ui.js — DOM HUD, title, countdown, banners, enemy tags, results sequence
// ============================================================================
const UI = {
  tags: [], humanTags: [], nitroCells: [], markers: [], feedCount: 0,
  resultTimers: [], resultRAF: 0, bannerTimer: 0, comboBumpTimer: 0, cdTimer: 0,
  lastDistrict: -1, resultsReady: false, bestShown: false,
  wardrobeOpen: false, wdTab: 'ach', wdCat: 'all', wdSlot: 'head', wdFocusItem: null,
  wdSaveMode: null, wdPending: null, _wdScrollFocus: false, _wdKeysBound: false,
  achToastQueue: [], achToastActive: 0, achToastTimers: [],
};
const $id = id => document.getElementById(id);
const BIKE_ACCENTS = ['#24f0ff', '#ff6a2a', '#b7ff3c'];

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
  $id('btn-lan').addEventListener('click', () => { SFX.init(); SFX.click(); mpOpenLanUI(); });
  $id('btn-retry').addEventListener('click', () => { if (G.state === 'results' && UI.resultsReady && !(MP.active && MP.role === 'guest')) { SFX.init(); startRace(); } });
  $id('btn-garage').addEventListener('click', () => { if (G.state === 'results') { SFX.click(); if (MP.active) mpOpenLeave(); else returnToTitle(); } });
  $id('btn-resume').addEventListener('click', () => { SFX.click(); resumeGame(); });
  $id('btn-pause-restart').addEventListener('click', () => { SFX.click(); uiLeavePause(); SFX.pause(false); startRace(); });
  $id('btn-pause-quit').addEventListener('click', () => { SFX.click(); uiLeavePause(); SFX.pause(false); returnToTitle(); });
  $id('btn-pause-hud').addEventListener('click', () => { if (MP.active) mpOpenLeave(); else pauseGame(); });
  $id('btn-mute').addEventListener('click', () => { const m = SFX.toggleMute(); uiUpdateMute(m); });
  uiUpdateMute(SFX.isMuted ? SFX.isMuted() : false);
  uiOnBikeChange(0);
  mpUiInit();
  refreshMapSelector();
  _wdInitBindings();
  uiRefreshAchBadge();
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
  UI.tags = [];
  for (const ai of G.ais) {
    const el = document.createElement('div');
    el.className = 'etag tier' + ai.tier + (ai.boss ? ' boss' : '');
    el.innerHTML = `<div class="et-alert"><b>!</b><em></em></div><div class="et-row"><span class="et-tier" style="--tc:${ai.tierColor}">${ai.tierLabel}</span><span class="et-name">${ai.name}</span></div><div class="et-bar"><i></i></div>`;
    wu.appendChild(el);
    UI.tags.push({ root: el, bar: el.querySelector('.et-bar i'), em: el.querySelector('.et-alert em'), alert: el.querySelector('.et-alert') });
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
  $id('title').classList.remove('hidden');
  for (const id of ['countdown', 'hud', 'pause', 'finish-cine', 'results', 'lan', 'mp-wait', 'mp-leave']) { const el = $id(id); if (el) el.classList.add('hidden'); }
  $id('finish-cine').classList.remove('show');
  $id('results').classList.remove('active', 'slam', 'ready');
  $id('banner').className = '';
  $id('feed').innerHTML = '';
  hideAllTags();
  uiHideThreats();
  UI.lastDistrict = -1;
  uiRefreshBest();
  uiOnBikeChange(G.bikeIdx);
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
  clearTimeout(UI.cdTimer);
  UI.cdTimer = setTimeout(() => {
    cd.classList.add('leaving');
    setTimeout(() => { cd.classList.add('hidden'); cd.classList.remove('leaving'); }, 400);
  }, 420);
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
  for (const t of UI.tags) { t.root.classList.remove('on', 'windup', 'heavy'); }
  for (const t of UI.humanTags) { t.root.classList.remove('on', 'drop'); }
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
    if (!ai.alive) { m.style.display = 'none'; continue; }
    m.style.display = '';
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
  // hint
  $id('hud-hint').classList.toggle('fade', state !== 'race' || G.raceTime > 13);

  // enemy tags & threats
  if (state === 'race') uiUpdateTags(); else { hideAllTags(); uiHideThreats(); }
  uiUpdateHumanTags();
}

function uiUpdateTags() {
  const p = G.player;
  const vp = G.camVP;
  if (!vp) return;
  const W = R.cssW, Hh = R.cssH;
  let threatL = false, threatR = false;
  for (let i = 0; i < G.ais.length; i++) {
    const ai = G.ais[i], t = UI.tags[i];
    const dz = ai.z - p.z;
    if (!ai.alive || ai.finished || dz < -14 || dz > 62) { t.root.classList.remove('on', 'windup', 'heavy'); continue; }
    const wx = centerX(ai.z) - ai.lat, wy = roadY(ai.z, ai.lat) + 2.85, wz = ai.z;
    const sc = projectToScreen(vp, wx, wy, wz, W, Hh);
    if (!sc.visible || sc.x < -40 || sc.x > W + 40 || sc.y < 40 || sc.y > Hh - 40) { t.root.classList.remove('on', 'windup', 'heavy'); continue; }
    t.root.classList.add('on');
    t.root.style.transform = `translate3d(${sc.x.toFixed(1)}px, ${sc.y.toFixed(1)}px, 0)`;
    t.bar.style.width = clamp(ai.health / ai.healthMax, 0, 1) * 100 + '%';
    const windup = !!(ai.atk && ai.atk.t < ai.atk.windupT + 0.05);
    const heavy = !!(windup && (ai.atk.def.dmg >= 15 || ai.atk.def.hyper));
    t.root.classList.toggle('windup', windup);
    t.root.classList.toggle('heavy', heavy);
    if (windup) {
      t.em.textContent = ai.atk.def.label + '!';
      if (ai.atk.side < 0) threatR = true; else threatL = true;
    }
  }
  $id('threat-left').classList.toggle('on', threatL);
  $id('threat-right').classList.toggle('on', threatR);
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
  hideAllTags(); uiHideThreats();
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
  const s = v.stats;
  const kmh = speedToKmh(s.topSpeed);
  $id('res-strip').innerHTML = `<span>座驾<b>${v.spec.name} · ${v.spec.cls}</b></span><span>冲线<b>第 ${s.placement} 名 / ${G.ais.length + G.humans.length}</b></span><span>用时<b>${v.timeStr}</b></span><span>极速<b>${kmh} km/h</b></span><span>击飞<b>${s.takedowns} 人</b></span><span>最高连击<b>×${s.maxCombo}</b></span>`;
  // clear old dynamic layers
  $id('grade-sparks').innerHTML = '';
  $id('res-confetti').innerHTML = '';
  document.querySelectorAll('.res-confetti-layer').forEach(el => el.remove());
  res.classList.remove('hidden');
  if (typeof uiSyncResultsMapPicker === 'function') uiSyncResultsMapPicker();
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
    unlockHtml = '<span class="wd-unlock-tag">默认自带 · 初始可用</span>';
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
    }, 400);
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
    btn._wdFxTimer = setTimeout(() => btn.classList.remove('firing'), 420);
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
