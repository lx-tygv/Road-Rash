// ==================== mapruntime.js ====================
// Apply a map definition to the shared engine, swap its theme, and rebuild
// the title scene without reloading the page.

let _mapThemeStyle = null;
let _mapThemeVars = [];
let NEON_COPY = null;
const NEON_PROGRESS_HTML = $id('progress-track') ? $id('progress-track').innerHTML : '';

function _readStaticCopy() {
  const feats = Array.from($id('title-feats').children).map(d => ({
    b: (d.querySelector('b') || {}).textContent || '',
    s: (d.querySelector('span') || {}).textContent || '',
  }));
  const marquee = Array.from($id('marquee-track').children).filter(el => el.tagName === 'SPAN').slice(0, 5).map(el => el.textContent);
  return {
    pageTitle: document.title,
    eyebrowMain: $id('eyebrow-main').innerHTML,
    eyebrowTag: $id('eyebrow-tag').textContent,
    recordLabel: $id('title-record-label').textContent,
    kickerMain: $id('title-kicker-main').textContent,
    kickerEm: $id('title-kicker-em').textContent,
    subHtml: $id('title-sub').innerHTML,
    blurbHtml: $id('title-blurb').innerHTML,
    feats,
    marquee,
    startLabel: $id('btn-start').querySelector('.cta-main').textContent,
    countdownTopHtml: $id('cd-top').innerHTML,
    finishTopHtml: $id('fc-top').innerHTML,
    resTitleHtml: $id('res-eyebrow-main').innerHTML,
    resTag: $id('res-tag').textContent,
    resMetaHtml: $id('res-meta-top').innerHTML,
    ringText: $id('res-ring-text').textContent,
  };
}

function _copyValue(copy, key) {
  return copy[key] == null ? NEON_COPY[key] : copy[key];
}

function buildProgressSegments(m) {
  const track = $id('progress-track');
  if (!track) return;
  if (m.id === 'neon') { track.innerHTML = NEON_PROGRESS_HTML; return; }
  const bounds = [0].concat(m.sectors || [], [m.length]);
  track.innerHTML = bounds.slice(1).map((b, i) => {
    const a = bounds[i];
    const d = (m.districts || NEON_DISTRICTS)[districtAt((a + b) * 0.5)] || NEON_DISTRICTS[0];
    return `<div class="progress-seg" style="width:${((b - a) / m.length * 100).toFixed(2)}%;background:linear-gradient(90deg,${d.hexA || '#24f0ff'},${d.hexB || '#ff2d95'})"></div>`;
  }).join('');
}

function applyMapCopy(m) {
  if (!NEON_COPY) NEON_COPY = _readStaticCopy();
  const copy = Object.assign({}, NEON_COPY, m.copy || {});
  document.title = _copyValue(copy, 'pageTitle');
  $id('eyebrow-main').innerHTML = _copyValue(copy, 'eyebrowMain');
  $id('eyebrow-tag').textContent = _copyValue(copy, 'eyebrowTag');
  $id('title-record-label').textContent = _copyValue(copy, 'recordLabel');
  $id('title-kicker-main').textContent = _copyValue(copy, 'kickerMain');
  $id('title-kicker-em').textContent = _copyValue(copy, 'kickerEm');
  $id('title-sub').innerHTML = _copyValue(copy, 'subHtml');
  $id('title-blurb').innerHTML = _copyValue(copy, 'blurbHtml');
  const feats = _copyValue(copy, 'feats');
  $id('title-feats').innerHTML = (feats || []).map(f => `<div><b>${f.b}</b><span>${f.s}</span></div>`).join('');
  const marquee = _copyValue(copy, 'marquee') || [];
  $id('marquee-track').innerHTML = marquee.concat(marquee).map(s => `<span>${s}</span><i>✦</i>`).join('');
  $id('btn-start').querySelector('.cta-main').textContent = _copyValue(copy, 'startLabel');
  $id('cd-top').innerHTML = _copyValue(copy, 'countdownTopHtml');
  $id('fc-top').innerHTML = _copyValue(copy, 'finishTopHtml');
  $id('res-eyebrow-main').innerHTML = _copyValue(copy, 'resTitleHtml');
  $id('res-tag').textContent = _copyValue(copy, 'resTag');
  $id('res-meta-top').innerHTML = _copyValue(copy, 'resMetaHtml');
  $id('res-ring-text').textContent = _copyValue(copy, 'ringText');
  const roster = m.roster || [];
  const boss = roster[roster.length - 1] || {};
  $id('boss-name').textContent = boss.name || '赤龙太子';
  $id('boss-title').textContent = boss.title || '赤龙会少主';
  const lastDistrict = (m.districts || []).slice(-1)[0];
  $id('pf-arrow').textContent = (lastDistrict ? lastDistrict.name : '赤龙终局') + ' // ' + (m.length || FINISH_Z) + ' m';
}

function mapBossName() {
  const roster = currentMap().roster || [];
  return (roster[roster.length - 1] || {}).name || '赤龙太子';
}

function mapBossSub() {
  if (activeMapId === 'neon') return 'BOSS TAKEDOWN // 夜之城的规矩，今晚改写';
  return (currentMap().copy && currentMap().copy.bossDefeatSub) || 'BOSS TAKEDOWN // 首领击破';
}

function mapComboSub() {
  if (activeMapId === 'neon') return 'NIGHT CITY COMBO MACHINE';
  return (currentMap().copy && currentMap().copy.comboSub) || 'STYLE COMBO MACHINE';
}

function applyMapTheme(m) {
  const root = document.documentElement;
  for (const key of _mapThemeVars) root.style.removeProperty(key);
  _mapThemeVars = [];
  const theme = m.theme || {};
  for (const [key, val] of Object.entries(theme.vars || {})) {
    root.style.setProperty(key, val);
    _mapThemeVars.push(key);
  }
  if (_mapThemeStyle) { _mapThemeStyle.remove(); _mapThemeStyle = null; }
  if (theme.css) {
    _mapThemeStyle = document.createElement('style');
    _mapThemeStyle.id = 'map-theme';
    _mapThemeStyle.textContent = theme.css;
    document.head.appendChild(_mapThemeStyle);
  }
  root.dataset.map = m.id;
}

function applyMapBase(id) {
  const m = MAPS[id];
  if (!m) return false;
  setActiveMapId(id);
  TRACK_LEN = m.length;
  FINISH_Z = m.length;
  START_Z = m.startZ ?? 18;
  CHUNK_COUNT = Math.ceil((FINISH_Z - CHUNK_MIN + 240) / CHUNK_LEN);
  ROAD_HALF = m.roadHalf ?? 8.4;
  DRIVE_LIMIT = m.driveLimit ?? (ROAD_HALF - 1.1);
  LANE_X = Array.isArray(m.laneX) && m.laneX.length ? m.laneX.slice() : [-5.4, -1.8, 1.8, 5.4];
  DISTRICTS = m.districts || NEON_DISTRICTS;
  SECTORS = m.sectors || NEON_SECTORS;
  GRADES = m.grades || NEON_GRADES;
  AI_ROSTER = m.roster || NEON_AI_ROSTER;
  ATTACK_DEFS = m.attackDefs || NEON_ATTACK_DEFS;
  STYLE_POOLS = m.stylePools || NEON_STYLE_POOLS;
  SKY_THEME = m.sky || null;
  initTrackObjects();
  const music = m.music || {};
  MUSIC_CHORDS = music.chords || NEON_MUSIC_CHORDS;
  BASS_PATTERN = music.bass || NEON_BASS_PATTERN;
  ARP_PATTERN = music.arp || NEON_ARP_PATTERN;
  LEAD_NOTES = music.lead || NEON_LEAD_NOTES;
  if (typeof AUDIO !== 'undefined' && AUDIO.music) {
    AUDIO.lastMode = '';
    SFX.setMusicMode(AUDIO.music.mode || 'title');
  }
  applyMapTheme(m);
  applyMapCopy(m);
  buildProgressSegments(m);
  G._skyMix = undefined;
  return true;
}

function refreshMapSelector() {
  const el = $id('map-select');
  if (!el) return;
  el.innerHTML = '';
  for (const m of mapList()) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'map-card' + (m.id === activeMapId ? ' active' : '');
    btn.dataset.mapId = m.id;
    btn.setAttribute('aria-pressed', m.id === activeMapId ? 'true' : 'false');
    btn.disabled = !!(MP && (MP.active || MP.uiOpen));
    btn.innerHTML = `<span class="mc-name">${m.name}</span><span class="mc-en">${m.en || ''}</span><span class="mc-meta">${(m.length / 1000).toFixed(1)} KM · ${m.segmentCount ?? (m.sectors || []).length} 段</span>`;
    btn.addEventListener('click', () => {
      if (btn.disabled || G.state !== 'title' || MP.active) return;
      // Map switching must stay snappy: never block the click on first-time WebAudio
      // context construction (~200-300ms). Only play the click if audio is already live;
      // the next start click (or any other audio action) will initialize it on demand.
      if (switchMap(m.id)) { if (AUDIO.ctx) { SFX.init(); SFX.click(); } }
    });
    el.appendChild(btn);
  }
}

function switchMap(id) {
  if (!MAPS[id] || id === activeMapId) return false;
  if (G.state !== 'title' || MP.active || MP.uiOpen) return false;
  saveMapSelection(id);
  applyMapBase(id);
  disposeWorld(R.gl);
  disposeAIMeshes(R.gl);
  buildWorld(R.gl);
  rebuildAIs(R.gl);
  uiRebuildRacers();
  setupTitleScene();
  refreshMapSelector();
  return true;
}

function cycleMap(dir) {
  const list = mapList();
  if (list.length < 2 || G.state !== 'title' || MP.active || MP.uiOpen) return;
  const i = list.findIndex(m => m.id === activeMapId);
  const next = list[(i + dir + list.length) % list.length];
  if (switchMap(next.id)) { if (AUDIO.ctx) { SFX.init(); SFX.click(); } }
}

function applyHostMap(id) {
  if (!MAPS[id] || id === activeMapId) return;
  saveMapSelection(id);
  applyMapBase(id);
  disposeWorld(R.gl);
  disposeAIMeshes(R.gl);
  buildWorld(R.gl);
  rebuildAIs(R.gl);
  uiRebuildRacers();
  G.best = loadBestRecord();
  refreshMapSelector();
}

function uiSyncResultsMapPicker() {
  const row = $id('res-map-row'), list = $id('res-map-list');
  if (!row || !list) return;
  const isHost = !!(MP.active && MP.role === 'host' && G.state === 'results');
  row.classList.toggle('hidden', !isHost);
  row.setAttribute('aria-hidden', isHost ? 'false' : 'true');
  if (!isHost) { list.innerHTML = ''; return; }
  const nextId = MAPS[MP.nextMapId] ? MP.nextMapId : activeMapId;
  list.innerHTML = mapList().map(m =>
    `<button type="button" class="rmp-btn${m.id === nextId ? ' active' : ''}" data-map-id="${m.id}" aria-pressed="${m.id === nextId ? 'true' : 'false'}">${m.name}</button>`).join('');
}

function hostPickNextMap(id) {
  if (!MP.active || MP.role !== 'host' || G.state !== 'results' || !uiResultsReady()) return;
  if (!MAPS[id] || !mapList().some(m => m.id === id)) return;
  MP.nextMapId = id;
  uiSyncResultsMapPicker();
  SFX.init(); SFX.click();
}

function mpHostApplyNextMap() {
  const id = MP.nextMapId;
  MP.nextMapId = null;
  if (!MP.active || MP.role !== 'host' || !id || id === activeMapId || !MAPS[id]) return;
  saveMapSelection(id);
  applyMapBase(id);
  disposeWorld(R.gl);
  disposeAIMeshes(R.gl);
  buildWorld(R.gl);
  rebuildAIs(R.gl);
  uiRebuildRacers();
  G.best = loadBestRecord();
  refreshMapSelector();
}

function initResultsMapPicker() {
  const list = $id('res-map-list');
  if (!list) return;
  list.addEventListener('click', (e) => {
    const btn = e.target.closest ? e.target.closest('.rmp-btn') : null;
    if (btn) hostPickNextMap(btn.dataset.mapId);
  });
}

function initMapState() {
  applyMapBase(loadMapSelection());
  initResultsMapPicker();
}
