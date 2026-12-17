// ==================== ui.js ====================
// ============================================================================
// ui.js — DOM HUD, title, countdown, banners, enemy tags, results sequence
// ============================================================================
const UI = {
  tags: [], humanTags: [], nitroCells: [], markers: [], feedCount: 0,
  resultTimers: [], resultRAF: 0, bannerTimer: 0, comboBumpTimer: 0, cdTimer: 0,
  lastDistrict: -1, resultsReady: false, bestShown: false,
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
}

function uiEnterCountdown() {
  clearResultTimers();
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
