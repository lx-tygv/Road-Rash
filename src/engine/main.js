// ==================== main.js ====================
// ============================================================================
// main.js — boot, input, cinematic camera, frame loop, render orchestration
// ============================================================================
let CANVAS = null;
const CAM = {
  pos: [0, 3, -10], right: [-1, 0, 0], up: [0, 1, 0], forward: [0, 0, 1],
  fov: 68, aspect: 16 / 9,
  view: m4.create(), proj: m4.create(), vp: m4.create(),
};
const _camUpRoll = [0, 1, 0];
let _lastNow = 0;
let _perfAcc = 0, _perfFrames = 0, _perfTimer = 0, _perfSlow = 0, _perfBad = 0, _perfWarm = 0, _perfBase = 0;
let _perfScaleCd = 0;
let _simulating = false;

function boot() {
  try {
    CANVAS = $id('gl');
    initMapState();
    initRenderer(CANVAS);
    buildWorld(R.gl);
    initEntityAssets(R.gl);
    if (typeof achInit === 'function') achInit();
    initGame(R.gl);
    uiInit();
    bindInput();
    G.camVP = CAM.vp;
    G.camLat = G.player.lat; G.camDist = 6.5; G.camFov = 58;
    window.addEventListener('resize', () => { resizeRenderer(CANVAS); });
    _lastNow = performance.now();
    requestAnimationFrame(_frame);
    exposeDebug();
    if (typeof performance !== 'undefined' && performance.now) window.__bootMs = Math.round(performance.now());
  } catch (err) {
    console.error(err);
    showFatal(err);
  }
}

function showFatal(err) {
  const el = $id('fatal');
  if (!el) return;
  el.classList.remove('hidden');
  el.textContent = '启动失败 // FATAL ERROR\n\n' + (err && (err.stack || err.message) ? (err.stack || err.message) : String(err)) + '\n\n建议使用支持 WebGL2 的桌面 Chrome / Edge 打开。';
}

// ---------------------------------------------------------------------------
// Input
// ---------------------------------------------------------------------------
function bindInput() {
  window.addEventListener('keydown', (e) => {
    const code = e.code;
    const t = e.target instanceof Element ? e.target : null;
    if (t && (t.isContentEditable || t.matches('input,textarea,select'))) return;
    if (e.isComposing || e.ctrlKey || e.metaKey || e.altKey || code === 'Tab') return;
    if (t && t.closest('button,a,[role="button"]') && (code === 'Enter' || code === 'NumpadEnter' || code === 'Space')) return;
    if (code === 'Space' || code === 'ArrowUp' || code === 'ArrowDown' || code === 'ArrowLeft' || code === 'ArrowRight') {
      if (e.preventDefault) e.preventDefault();
    }
    if (code === 'F3') {
      if (e.preventDefault) e.preventDefault();
      if (!e.repeat && typeof uiTogglePerfHud === 'function') uiTogglePerfHud();
      return;
    }
    if (MP.active && MP.leaveOpen) {
      if (!e.repeat) handleKeyDown(code, e);
      return;
    }
    INPUT.keys[code] = true;
    if (e.repeat) return;
    handleKeyDown(code, e);
  });
  window.addEventListener('keyup', (e) => { INPUT.keys[e.code] = false; });
  window.addEventListener('blur', () => { INPUT.keys = {}; });
  // Wardrobe showcase orbit: drag on the 3D area left of the drawer.
  const titleEl = $id('title');
  if (titleEl) {
    titleEl.addEventListener('pointerdown', _wdOrbitPointerDown);
    titleEl.addEventListener('pointermove', _wdOrbitPointerMove);
    titleEl.addEventListener('pointerup', _wdOrbitPointerEnd);
    titleEl.addEventListener('pointercancel', _wdOrbitPointerEnd);
    titleEl.addEventListener('lostpointercapture', _wdOrbitPointerEnd);
  }
  window.addEventListener('pointerup', _wdOrbitPointerEnd);
  window.addEventListener('pointercancel', _wdOrbitPointerEnd);
  document.addEventListener('visibilitychange', () => {
    if (MP.active) {
      if (MP.role === 'guest' && document.hidden) mpGuestStopInput();
      if (MP.role === 'host' && (G.state === 'race' || G.state === 'countdown' || G.state === 'finish')) {
        MP.hostHidden = document.hidden;
        mpHostBroadcast({ t: 'wait', on: MP.hostHidden });
      }
      return;
    }
    if (document.hidden && (G.state === 'race' || G.state === 'countdown')) pauseGame();
  });
}

const KONAMI_SEQ = ['ArrowUp', 'ArrowUp', 'ArrowDown', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ArrowLeft', 'ArrowRight', 'KeyB', 'KeyA', 'KeyB', 'KeyA'];
const _konamiBuf = [];

// ---------------------------------------------------------------------------
// Wardrobe showcase orbit camera state & pointer controls
// ---------------------------------------------------------------------------
const WD_ORBIT_YAW_PER_PX = 0.009;
const WD_ORBIT_PITCH_PER_PX = 0.0065;
const WD_ORBIT_KEY_YAW_SPEED = 1.8;
const WD_ORBIT_KEY_PITCH_SPEED = 1.1;
const WD_ORBIT_PITCH_MIN = -0.12;
const WD_ORBIT_PITCH_MAX = 0.82;

function _wdOrbitState() {
  if (!G._wdOrbit) {
    G._wdOrbit = {
      yaw: 0, pitch: 0, targetYaw: 0, targetPitch: 0,
      dragging: false, pointerId: null, lastX: 0, lastY: 0,
      userControlled: false, autoBlend: 1,
    };
  }
  return G._wdOrbit;
}

function wdOrbitReset() {
  if (typeof G === 'undefined' || !G) return;
  const orbit = _wdOrbitState();
  if (orbit.pointerId !== null) {
    const titleEl = $id('title');
    if (titleEl && titleEl.releasePointerCapture) {
      try { titleEl.releasePointerCapture(orbit.pointerId); } catch (e) { /* ignore */ }
    }
  }
  orbit.yaw = 0; orbit.pitch = 0; orbit.targetYaw = 0; orbit.targetPitch = 0;
  orbit.dragging = false; orbit.pointerId = null; orbit.lastX = 0; orbit.lastY = 0;
  orbit.userControlled = false; orbit.autoBlend = 1;
  if (typeof INPUT !== 'undefined' && INPUT && INPUT.keys) {
    for (const k of ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'KeyA', 'KeyD', 'KeyW', 'KeyS']) INPUT.keys[k] = false;
  }
  const titleEl = $id('title');
  if (titleEl) titleEl.classList.remove('wd-dragging');
}

function wdOrbitKeyDown(e) {
  const code = e && e.code;
  if (!code) return false;
  if (!(code === 'ArrowLeft' || code === 'ArrowRight' || code === 'ArrowUp' || code === 'ArrowDown' || code === 'KeyA' || code === 'KeyD' || code === 'KeyW' || code === 'KeyS')) return false;
  if (!_wdOrbitCanDrag()) return false;
  if (e.preventDefault) e.preventDefault();
  INPUT.keys[code] = true;
  return true;
}

function _wdOrbitCanDrag() {
  if (typeof G === 'undefined' || !G || G.state !== 'title') return false;
  if (typeof uiIsWardrobeOpen !== 'function' || !uiIsWardrobeOpen()) return false;
  if (typeof MP !== 'undefined' && MP && (MP.active || MP.uiOpen)) return false;
  const modal = $id('wd-save-modal');
  if (modal && !modal.classList.contains('hidden')) return false;
  return true;
}

function _wdOrbitPointerDown(e) {
  if (!_wdOrbitCanDrag()) return;
  if (e.pointerType === 'mouse' && e.button !== 0) return;
  const target = e.target instanceof Element ? e.target : null;
  if (target && target.closest('#wardrobe-drawer, button, a, input, textarea, select, [role="button"]')) return;
  const drawer = $id('wardrobe-drawer');
  if (drawer) {
    const r = drawer.getBoundingClientRect();
    if (e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom) return;
  }
  const orbit = _wdOrbitState();
  if (orbit.dragging) return;
  orbit.dragging = true;
  orbit.pointerId = e.pointerId;
  orbit.lastX = e.clientX;
  orbit.lastY = e.clientY;
  orbit.userControlled = true;
  const titleEl = $id('title');
  if (titleEl) {
    titleEl.classList.add('wd-dragging');
    if (titleEl.setPointerCapture && e.pointerId !== undefined) {
      try { titleEl.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
    }
  }
  if (e.preventDefault) e.preventDefault();
}

function _wdOrbitPointerMove(e) {
  if (!_wdOrbitCanDrag()) return;
  const orbit = _wdOrbitState();
  if (!orbit.dragging || (orbit.pointerId !== null && e.pointerId !== orbit.pointerId)) return;
  const dx = e.clientX - orbit.lastX;
  const dy = e.clientY - orbit.lastY;
  orbit.lastX = e.clientX;
  orbit.lastY = e.clientY;
  if (dx) orbit.targetYaw += dx * WD_ORBIT_YAW_PER_PX;
  if (dy) orbit.targetPitch = clamp(orbit.targetPitch - dy * WD_ORBIT_PITCH_PER_PX, WD_ORBIT_PITCH_MIN, WD_ORBIT_PITCH_MAX);
  if (e.preventDefault) e.preventDefault();
}

function _wdOrbitPointerEnd(e) {
  if (typeof G === 'undefined' || !G) return;
  const orbit = G._wdOrbit;
  if (!orbit || !orbit.dragging) return;
  if (e && orbit.pointerId !== null && e.pointerId !== undefined && e.pointerId !== orbit.pointerId) return;
  orbit.dragging = false;
  if (orbit.pointerId !== null) {
    const titleEl = $id('title');
    if (titleEl && titleEl.releasePointerCapture) {
      try { titleEl.releasePointerCapture(orbit.pointerId); } catch (err) { /* ignore */ }
    }
  }
  orbit.pointerId = null;
  const titleEl = $id('title');
  if (titleEl) titleEl.classList.remove('wd-dragging');
}

function handleKeyDown(code) {
  if (_simulating) return;
  const state = G.state;
  // mute anywhere
  if (code === 'KeyM') {
    if (!AUDIO.ready) SFX.init();
    const m = SFX.toggleMute();
    uiUpdateMute(m);
    return;
  }
  if (MP.leaveOpen) {
    if (code === 'Escape' || code === 'KeyP' || code === 'Enter') mpCloseLeave();
    return;
  }
  if (state === 'title') {
    if (MP.active || MP.uiOpen) return;
    const tag = document.activeElement && document.activeElement.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    // Title-screen Konami cheat: ↑↑↓↓←→←→BABA
    _konamiBuf.push(code);
    if (_konamiBuf.length > KONAMI_SEQ.length) _konamiBuf.shift();
    if (_konamiBuf.length === KONAMI_SEQ.length && _konamiBuf.every((v, i) => v === KONAMI_SEQ[i])) {
      _konamiBuf.length = 0;
      const active = (typeof achToggleCheatUnlockAll === 'function')
        ? achToggleCheatUnlockAll()
        : ((typeof achActivateCheatUnlockAll === 'function') ? achActivateCheatUnlockAll() : true);
      if (active === true) {
        if (typeof SFX !== 'undefined' && SFX) {
          SFX.init();
          if (typeof SFX.achievement === 'function') SFX.achievement(true);
        }
        fxFlash(0.45); fxGlitch(0.45);
        fxBurstAtPlayer(36, [1.0, 0.78, 0.25], 18, G.player);
        fxRingAtPlayer(2.6, [1.0, 0.35, 0.2], 0.95, 0.7, 44, G.player);
        if (typeof uiShowAchToast === 'function') uiShowAchToast({ id: '__cheat__', name: '秘籍激活 · 全资源解锁', desc: '全部 31 件装饰与特效已开放装备', hellOnly: true, rewardId: 'back_inferno_wings' });
      } else {
        if (typeof SFX !== 'undefined' && SFX) {
          SFX.init();
          if (typeof SFX.equip === 'function') SFX.equip();
        }
        fxFlash(0.18);
        fxRingAtPlayer(2.0, [0.35, 0.85, 1.0], 0.8, 0.45, 30, G.player);
        if (typeof uiShowAchToast === 'function') uiShowAchToast({ id: '__cheat_off__', name: '秘籍已关闭 · 恢复正常解锁', desc: '未真实解锁的装扮已还原，成就与生涯进度保留', hellOnly: false, rewardId: null });
      }
      if (typeof uiRefreshWardrobe === 'function') uiRefreshWardrobe();
      return;
    }
    // Wardrobe drawer captures title keys while open
    if (typeof uiIsWardrobeOpen === 'function' && uiIsWardrobeOpen()) {
      if (code === 'Escape' && typeof uiCloseWardrobe === 'function') uiCloseWardrobe();
      return;
    }
    if (code === 'Enter' || code === 'NumpadEnter' || code === 'Space') { SFX.init(); startRace(); }
    else if (code === 'KeyA' || code === 'ArrowLeft') selectBike(G.bikeIdx - 1);
    else if (code === 'KeyD' || code === 'ArrowRight') selectBike(G.bikeIdx + 1);
    else if (code === 'Digit1') selectBike(0);
    else if (code === 'Digit2') selectBike(1);
    else if (code === 'Digit3') selectBike(2);
    else if (code === 'KeyQ') cycleMap(-1);
    else if (code === 'KeyE') cycleMap(1);
    return;
  }
  if (state === 'countdown') {
    if (code === 'Escape' || code === 'KeyP') { if (MP.active) mpOpenLeave(); else pauseGame(); }
    return;
  }
  if (state === 'race') {
    if (code === 'KeyQ' || code === 'KeyJ') { if (MP.active && MP.role === 'guest') mpGuestAct(-1); else playerAttack(G.player, -1); }
    else if (code === 'KeyE' || code === 'KeyL') { if (MP.active && MP.role === 'guest') mpGuestAct(1); else playerAttack(G.player, 1); }
    else if (code === 'KeyF') { if (MP.active && MP.role === 'guest') mpGuestUseItem(); else if (typeof useActiveItem === 'function') useActiveItem(G.player); }
    else if (code === 'Escape' || code === 'KeyP') { if (MP.active) mpOpenLeave(); else pauseGame(); }
    return;
  }
  if (state === 'paused') {
    if (code === 'Escape' || code === 'KeyP' || code === 'Enter') resumeGame();
    return;
  }
  if (state === 'finish') {
    if (code === 'Escape' && MP.active) { mpOpenLeave(); return; }
    if ((code === 'Enter' || code === 'Space') && G.finishT > 0.7) { enterResults(); }
    return;
  }
  if (state === 'results') {
    if (MP.active) {
      if ((code === 'Enter' || code === 'KeyR' || code === 'NumpadEnter') && MP.role === 'host') { if (uiResultsReady()) { SFX.init(); startRace(); } }
      else if (code === 'Escape') mpOpenLeave();
      return;
    }
    if (code === 'Enter' || code === 'KeyR' || code === 'NumpadEnter') { if (uiResultsReady()) { SFX.init(); startRace(); } }
    else if (code === 'Escape') { SFX.click(); returnToTitle(); }
    return;
  }
}

// ---------------------------------------------------------------------------
// Simulation flow per frame
// ---------------------------------------------------------------------------
function _decayFxLights(dtVisual) {
  const f = G.fx;
  const lights = f && f.lights;
  if (!lights) return;
  const k = Math.exp(-dtVisual * 10);
  for (let i = 0; i < lights.length; i++) {
    const L = lights[i];
    if (L.life > 0) {
      if (L.env > 0.5) {
        // Combat hit: exponential envelope with hard zero at maxLife (~90ms).
        L.age = (L.age || 0) + dtVisual;
        L.life = L.maxLife - L.age;
        if (L.life <= 0.0005) { L.life = 0; L.age = 0; L.env = 0; }
      } else {
        L.life *= k;
        if (L.life < 0.0005) L.life = 0;
      }
    }
  }
}

function _decayFX(dt, dtVisual) {
  const f = G.fx;
  const vdt = dtVisual === undefined ? dt : dtVisual;
  f.shake = Math.max(0, f.shake * Math.exp(-dt * 4.6) - dt * 0.35);
  f.shakeDx = (f.shakeDx || 0) + (f.shakeVx || 0) * dt;
  f.shakeDy = (f.shakeDy || 0) + (f.shakeVy || 0) * dt;
  const shDecay = Math.exp(-dt * 7.5);
  f.shakeVx = (f.shakeVx || 0) * shDecay;
  f.shakeVy = (f.shakeVy || 0) * shDecay;
  f.shakeDx *= Math.exp(-dt * 8.0);
  f.shakeDy *= Math.exp(-dt * 8.0);
  _decayFxLights(vdt);
  f.hitFlash *= Math.exp(-dt * 9.5);
  f.flash *= Math.exp(-dt * 5.2);
  f.glitch *= Math.exp(-dt * 4.2);
  f.chroma *= Math.exp(-dt * 4.4);
  f.camKick = Math.max(0, f.camKick - dt * 3.8);
  f.damageFlash = Math.max(0, f.damageFlash - dt * 3.4);
  if ((currentMap().atmosphere?.rain ?? 1) > 0.05) {
    f.lightningNext -= dt;
    const envSky = (typeof envFxProfile === 'function' && envFxProfile().sky) || {};
    if (f.lightningNext <= 0) {
      // deterministic schedule + pre-dip frame; no random single white flash
      f.lightningSeed = ((f.lightningSeed || 0) + 1) | 0;
      const sh = Math.sin(f.lightningSeed * 12.9898 + 78.233) * 43758.5453;
      const sfrac = sh - Math.floor(sh);
      f.lightningNext = 5.5 + sfrac * 9.5;
      f.lightningPhase = 1; f.lightningTimer = 0; f.lightning = 0;
    } else if ((f.lightningPhase || 0) > 0) {
      f.lightningTimer = (f.lightningTimer || 0) + dt;
      const gain = Number.isFinite(envSky.flashGain) ? envSky.flashGain : 0.8;
      const gap = (Number.isFinite(envSky.doublePulseMs) ? envSky.doublePulseMs : 55) / 1000;
      const tail = Number.isFinite(envSky.afterglow) ? envSky.afterglow : 0.30;
      if (f.lightningPhase === 1 && f.lightningTimer >= 0.016) {
        f.lightningPhase = 2; f.lightningTimer = 0; f.lightning = gain;
      } else if (f.lightningPhase === 2 && f.lightningTimer >= 0.028) {
        f.lightningPhase = 3; f.lightningTimer = 0; f.lightning *= 0.32;
      } else if (f.lightningPhase === 3 && f.lightningTimer >= gap) {
        f.lightningPhase = 4; f.lightningTimer = 0; f.lightning = gain;
      } else if (f.lightningPhase === 4 && f.lightningTimer >= 0.034) {
        f.lightningPhase = 5; f.lightningTimer = 0;
      } else if (f.lightningPhase === 5 && f.lightningTimer >= tail) {
        f.lightningPhase = 0; f.lightningTimer = 0; f.lightning = 0;
      }
    }
  } else { f.lightning = 0; f.lightningPhase = 0; f.lightningTimer = 0; }
  f.lightning = Math.max(0, f.lightning - dt * 3.0);
  f.letterbox = damp(f.letterbox, (G.state === 'finish' || G.state === 'results') ? 1 : 0, 4.5, dt);
}

function updateFlow(dtReal) {
  const f = G.fx;
  const state = G.state;
  const raceHitStop = state === 'race' && f.hitStop > 0;
  const visDt = raceHitStop ? dtReal * 0.15 : dtReal;
  _decayFX(dtReal, visDt);
  if (state === 'paused') return;
  if (MP.active && MP.role === 'guest' && MP.waiting) return;
  if (MP.active && MP.role === 'host' && MP.hostHidden) return;
  if (state === 'title') {
    updateTitle(dtReal);
    updateParticles(dtReal);
    SFX.engineIdle(0.04);
    f.boostVis = damp(f.boostVis, 0, 4, dtReal);
    f.overdriveFlash = damp(f.overdriveFlash, 0, 4, dtReal);
    f.slowVis = damp(f.slowVis, 0, 4, dtReal);
    return;
  }
  if (state === 'countdown') {
    updateCountdown(dtReal);
    updateParticles(dtReal);
    SFX.engineIdle(0.16 + 0.74 * clamp(G.countdownT / 2.85, 0, 1));
    f.boostVis = damp(f.boostVis, 0, 4, dtReal);
    f.overdriveFlash = damp(f.overdriveFlash, 0, 4, dtReal);
    f.slowVis = damp(f.slowVis, 0, 4, dtReal);
    return;
  }
  const p = G.player;
  if (state === 'race') {
    f.boostVis = damp(f.boostVis, (p.boosting || p.overdriveT > 0) ? 1 : 0, 6, dtReal);
    f.overdriveFlash = damp(f.overdriveFlash, p.overdriveT > 0 ? 1 : 0, 4, dtReal);
    f.slowVis = damp(f.slowVis, f.slowMo > 0 ? 0.58 : 0, 9, dtReal);
    if (MP.active && MP.role === 'guest') { mpGuestFrame(dtReal); return; }
    if (G.autoPilot && !_simulating) autoPilotInput(dtReal);
    let dtSim = dtReal;
    if (f.hitStop > 0) {
      f.hitStop -= dtReal;
      dtSim = 0;
      updateParticles(visDt);
    } else {
      let ts = 1;
      if (f.slowMo > 0) { ts = 0.36; f.slowMo = Math.max(0, f.slowMo - dtReal); }
      dtSim = dtReal * ts;
      G.time += dtSim;
      updateRace(dtSim);
      updateParticles(dtSim);
    }
    if (G.state === 'race') mpHostTick(dtSim);
    if (G.state === 'race') { /* keep going */ }
  }
  if (G.state === 'finish') {
    updateFinish(dtReal);
    updateParticles(dtReal * 0.32);
    f.boostVis = damp(f.boostVis, 0, 4, dtReal);
    f.overdriveFlash = damp(f.overdriveFlash, 0, 4, dtReal);
    f.slowVis = damp(f.slowVis, 0.62, 5, dtReal);
    SFX.engineIdle(0.22 * Math.max(0, 1 - G.finishT / 2.2));
  } else if (G.state === 'results') {
    updateResults(dtReal);
    updateParticles(dtReal * 0.32);
    f.boostVis = damp(f.boostVis, 0, 4, dtReal);
    f.overdriveFlash = damp(f.overdriveFlash, 0, 4, dtReal);
    f.slowVis = damp(f.slowVis, 0.42, 5, dtReal);
    SFX.engineIdle(0, true);
  }
}

// Simple autopilot used only by debug/balance simulations
function autoPilotInput(_dt) {
  const p = G.player, K = INPUT.keys;
  K.KeyW = true; K.KeyS = false; K.Space = false; K.KeyA = false; K.KeyD = false; K.ShiftLeft = false;
  if (!p.alive || p.crashTimer > 0) return;
  const horizon = Math.max(52, p.speed * 1.6 + 18);
  // preferred lane: nearby useful pickups, else gently toward the middle
  let desired = p.lat * 0.6 + 0.7;
  let bestPk = null, bestDz = 1e9;
  for (const pk of G.pickups) {
    if (pk.taken || (pk.nodeId != null && p.pickedNodes && p.pickedNodes.has(pk.nodeId))) continue;
    const dz = pk.z - p.z;
    const wanted = pk.type === 'nitro' || pk.type === 'shield' || pk.type === 'weapon' || pk.type === 'ram' || pk.type === 'emp' || (pk.type === 'health' && p.health < p.maxHealth * 0.82);
    if (dz > 6 && dz < 95 && dz < bestDz && wanted) { bestDz = dz; bestPk = pk; }
  }
  if (bestPk) desired = bestPk.lat;
  // choose the safest lane for the next horizon metres
  const cands = [desired, -6.3, -5.4, -3.6, -1.8, 0, 1.8, 3.6, 5.4, 6.3, p.lat];
  let target = p.lat, bestScore = 1e9;
  const scan = (cand, lat, z, clear) => {
    const dz = z - p.z;
    if (dz < -6 || dz > horizon) return 0;
    const dl = Math.abs(lat - cand);
    if (dl >= clear) return 0;
    if (dz < 2.5) return 30;
    const u = 1.0 - dz / horizon;
    return u * u * 32 + (dz < 20 ? 24 : 0);
  };
  for (let ci = 0; ci < cands.length; ci++) {
    const cand = clamp(cands[ci], -6.7, 6.7);
    let risk = 0;
    for (let i = 0; i < G.hazards.length; i++) {
      const h = G.hazards[i];
      if (h.broken) continue;
      if (h.z > p.z + horizon + 2) continue;
      risk += scan(cand, h.lat, h.z, h.w * 0.5 + 1.45);
    }
    for (let i = 0; i < G.traffic.length; i++) {
      const car = G.traffic[i];
      if (car.curZ > p.z + horizon + 2) continue;
      risk += scan(cand, car.lat, car.curZ, TRAFFIC_DIMS[car.def.type].hw + 1.5);
    }
    const score = risk * 12 + Math.abs(cand - desired) * 0.8 + Math.abs(cand - p.lat) * 0.8;
    if (score < bestScore) { bestScore = score; target = cand; }
  }
  target = clamp(target, -6.6, 6.6);
  const diff = target - p.lat;
  G._bot = { target, diff, desired, lv: p.latVel, z: p.z, lat: p.lat };
  if (diff > 0.25) K.KeyD = true;
  else if (diff < -0.25) K.KeyA = true;
  // brake if the current lane is about to hit something and we haven't cleared it yet
  let danger = 1e9;
  for (let i = 0; i < G.hazards.length; i++) {
    const h = G.hazards[i]; const dz = h.z - p.z;
    if (h.broken) continue;
    if (dz > 1.5 && dz < 30 && Math.abs(h.lat - p.lat) < h.w * 0.5 + 1.25) danger = Math.min(danger, dz);
  }
  for (let i = 0; i < G.traffic.length; i++) {
    const car = G.traffic[i]; const dz = car.curZ - p.z;
    if (dz > 1.2 && dz < 30 && Math.abs(car.lat - p.lat) < TRAFFIC_DIMS[car.def.type].hw + 1.2) danger = Math.min(danger, dz);
  }
  const brakeSpeed = danger < Math.max(15, p.speed * 0.62) && Math.abs(p.lat - target) > 0.6;
  if (brakeSpeed) { K.KeyS = true; K.KeyW = false; }
  if (p.nitro > 22 && !brakeSpeed && danger > 34 && Math.abs(diff) < 1.4 && p.speed > 30) K.Space = true;
  // incoming attacks: detect before deciding to swing so we can guard in time
  let incoming = null, threatSoon = 1e9;
  for (const ai of G.ais) {
    if (!ai.alive || !ai.atk) continue;
    const dx = p.lat - ai.lat, dz = p.z - ai.z;
    if (Math.abs(dz) > ai.atk.def.range + 5.5 || Math.abs(dx) > ai.atk.def.range + 5.5) continue;
    for (let hi = 0; hi < ai.atk.hitTimes.length; hi++) {
      const tt = ai.atk.hitTimes[hi] - ai.atk.t;
      if (tt >= -0.02) {
        if (tt < threatSoon) threatSoon = tt;
        if (tt < 0.17 && Math.abs(dz) < ai.atk.def.range + 0.6 && Math.abs(dx) < ai.atk.def.range + 0.9) incoming = tt;
        break;
      }
    }
  }
  // attack nearest rival (skip if a strike is about to land, so we can parry)
  if (!p.attackAnim && !p.blocking && threatSoon > 0.52) {
    let best = null, bs = 1e9;
    for (const ai of G.ais) {
      if (!ai.alive || ai.finished) continue;
      const dz = ai.z - p.z, dx = ai.lat - p.lat;
      if (Math.abs(dz) < 2.65 && Math.abs(dx) < 2.95) {
        const s = Math.abs(dz) * 1.2 + Math.abs(dx) * 0.4;
        if (s < bs) { bs = s; best = ai; }
      }
    }
    if (best && !best.atk) playerAttack(p, best.lat < p.lat ? -1 : 1);
  }
  if (incoming !== null && incoming < 0.15) {
    if (p.blocking && p.blockT > 0.17) { K.ShiftLeft = false; p.blocking = false; p.blockT = 0; }
    K.ShiftLeft = true;
  }
}

// ---------------------------------------------------------------------------
// Camera
// ---------------------------------------------------------------------------
function buildCamera(dtReal) {
  const state = G.state;
  if (state === 'paused') return;
  const p = G.player;
  let ex, ey, ez, lx, ly, lz, fov = 68, roll = 0;
  const pvStudio = PREVIEW.enabled && (PREVIEW.layer === 'fx' || PREVIEW.layer === 'cosmetic') && PREVIEW.carrier && PREVIEW.carrier !== 'none';
  if (pvStudio) {
    // Preview-only studio framing: centered on the real player bike/rider/weapon.
    const wz = p.z;
    const wx = centerX(wz) - p.lat;
    const wy = roadY(wz, p.lat) + 0.9;
    const isWeapon = PREVIEW.carrier === 'weapon';
    ex = wx + (isWeapon ? 1.8 : 2.8);
    ey = wy + (isWeapon ? 1.3 : 1.55);
    ez = wz - (isWeapon ? 3.5 : 5.8);
    lx = wx; ly = wy + 0.05; lz = wz;
    fov = isWeapon ? 38 : 44;
    roll = 0;
    if (PREVIEW.target === 'fx.ai.exhaust-glow') {
      // Frame both the real player bike and the real AI bike ahead-left so the
      // AI tail-pipe glow reads clearly in the archive shot.
      ex = wx + 2.5; ey = wy + 1.45; ez = wz - 6.5;
      lx = wx - 1.25; ly = wy + 0.12; lz = wz + 0.6;
      fov = 44;
    } else if (PREVIEW.target === 'fx.crash.player-wreck') {
      // Pull back and look higher so the wrecked bike and flying ragdoll both
      // fit in frame with the impact sparks instead of clipping at the top.
      ex = wx + 2.5; ey = wy + 1.85; ez = wz - 6.9;
      lx = wx; ly = wy + 0.4; lz = wz + 0.9;
      fov = 42;
    }
  } else if (state === 'title') {
    const t = G.titleT;
    const a = t * 0.2;
    const anchorZ = START_Z, anchorLat = 1.8;
    const tz = anchorZ + 4.0, tlat = anchorLat;
    ez = anchorZ - 6.1 - 0.5 * Math.sin(a * 0.6);
    const elat = 1.4 + 2.1 * Math.sin(a * 0.55);
    ex = centerX(ez) - elat; ey = roadY(ez, elat) + 1.75 + 0.35 * Math.sin(a * 0.9);
    lz = tz + 2.5; lx = centerX(tz) - tlat + 0.1; ly = roadY(anchorZ, anchorLat) + 1.25;
    fov = 57;
    roll = 0.015 * Math.sin(a * 0.4);
    // Smooth Wardrobe showcase close-up: bike sits in the left ~52% beside the drawer.
    G._wdCamMix = damp(G._wdCamMix || 0, (typeof uiIsWardrobeOpen === 'function' && uiIsWardrobeOpen()) ? 1 : 0, 6.5, dtReal || 0);
    if (G._wdCamMix > 0.001) {
      const k = clamp(G._wdCamMix, 0, 1);
      const orbit = _wdOrbitState();
      const odt = Math.max(0, dtReal || 0);
      if (_wdOrbitCanDrag()) {
        const K = INPUT.keys || {};
        const kyaw = (K.ArrowRight || K.KeyD ? 1 : 0) - (K.ArrowLeft || K.KeyA ? 1 : 0);
        const kpitch = (K.ArrowUp || K.KeyW ? 1 : 0) - (K.ArrowDown || K.KeyS ? 1 : 0);
        if (kyaw || kpitch) {
          const kdt = Math.min(odt, 0.05);
          if (kyaw) { orbit.userControlled = true; orbit.targetYaw += kyaw * WD_ORBIT_KEY_YAW_SPEED * kdt; }
          if (kpitch) { orbit.userControlled = true; orbit.targetPitch = clamp(orbit.targetPitch + kpitch * WD_ORBIT_KEY_PITCH_SPEED * kdt, WD_ORBIT_PITCH_MIN, WD_ORBIT_PITCH_MAX); }
        }
        orbit.yaw = damp(orbit.yaw, orbit.targetYaw, 14, odt);
        orbit.pitch = clamp(damp(orbit.pitch, orbit.targetPitch, 14, odt), WD_ORBIT_PITCH_MIN, WD_ORBIT_PITCH_MAX);
        orbit.autoBlend = damp(orbit.autoBlend === undefined ? 1 : orbit.autoBlend, orbit.userControlled ? 0 : 1, 6, odt);
      }
      const autoBlend = orbit.autoBlend === undefined ? 1 : orbit.autoBlend;
      const wo = t * 0.36;
      // Gentle idle showcase sway; fades out once the player takes over the camera.
      const wcz = anchorZ - 0.7 + 0.22 * autoBlend * Math.cos(wo * 0.5);
      const wclat = anchorLat + 4.5 + 0.22 * autoBlend * Math.sin(wo * 0.5);
      const wex0 = centerX(wcz) - wclat;
      const wey0 = roadY(wcz, wclat) + 1.9;
      const wez0 = wcz;
      const wlz0 = anchorZ + 2.35 + 0.15 * autoBlend * Math.sin(wo);
      const wllat = anchorLat - 0.2; // side showcase, look target shifted so rider + full blade stay left of drawer
      const wlx0 = centerX(wlz0) - wllat;
      const wly = roadY(anchorZ, anchorLat) + 1.1;
      // Orbit the camera + look rig around the rider/bike pivot. yaw=0/pitch=0
      // reproduces the default framing; yaw is unbounded (full 360° turntable).
      const pvX = centerX(anchorZ) - anchorLat;
      const pvY = roadY(anchorZ, anchorLat) + 1.1;
      const pvZ = anchorZ;
      const camOx = wex0 - pvX, camOy = wey0 - pvY, camOz = wez0 - pvZ;
      const radius = Math.hypot(camOx, camOy, camOz) || 0.001;
      const baseYaw = Math.atan2(camOx, camOz);
      const basePitch = Math.asin(clamp(camOy / radius, -1, 1));
      const yawA = baseYaw + orbit.yaw;
      const pitchA = clamp(basePitch + orbit.pitch, WD_ORBIT_PITCH_MIN, WD_ORBIT_PITCH_MAX);
      const horiz = Math.cos(pitchA) * radius;
      const wex = pvX + Math.sin(yawA) * horiz;
      const wez = pvZ + Math.cos(yawA) * horiz;
      const wey = pvY + Math.sin(pitchA) * radius;
      const cosY = Math.cos(orbit.yaw), sinY = Math.sin(orbit.yaw);
      const lookOx = wlx0 - pvX, lookOz = wlz0 - pvZ;
      const wlx = pvX + lookOx * cosY + lookOz * sinY;
      const wlz = pvZ + lookOz * cosY - lookOx * sinY;
      const wfov = 46;
      const wroll = 0.012 * autoBlend * Math.sin(wo * 0.6);
      ex = lerp(ex, wex, k); ey = lerp(ey, wey, k); ez = lerp(ez, wez, k);
      lx = lerp(lx, wlx, k); ly = lerp(ly, wly, k); lz = lerp(lz, wlz, k);
      fov = lerp(fov, wfov, k); roll = lerp(roll, wroll, k);
    }
  } else if (state === 'countdown') {
    const k = clamp(G.countdownT / 2.85, 0, 1);
    const cz = p.z - 6.6 - 0.4 * k;
    const clat = p.lat * 0.86 + Math.sin(G.time * 0.7) * 0.3;
    ex = centerX(cz) - clat; ey = roadY(cz, clat) + 2.35 + 0.12 * k; ez = cz;
    lz = p.z + 11; lx = centerX(lz) - (p.lat * 0.55); ly = roadY(p.z + 4, 0) + 1.45;
    fov = 60;
    roll = 0.01 * Math.sin(G.time * 0.6);
  } else if (PREVIEW.enabled && PREVIEW.target === 'fx.firework.celebration' && (state === 'finish' || state === 'results')) {
    // Preview-only celebration framing: tilt the finish camera up so the real
    // fireworks bursts sit in the upper frame together with the rider.
    const cz = p.z - 8.5;
    ex = centerX(cz) - p.lat * 0.3; ey = roadY(cz, p.lat) + 2.4; ez = cz;
    lx = centerX(p.z + 14) - p.lat; ly = roadY(p.z, p.lat) + 5.2; lz = p.z + 14;
    fov = 60;
    roll = 0.01 * Math.sin(G.time * 0.5);
  } else if (state === 'finish' || state === 'results') {
    const t = state === 'finish' ? G.finishT : 3.35 + G.resultsT;
    const a = state === 'finish' ? 0.55 + t * 0.58 : 2.49 + G.resultsT * 0.34;
    const rad = state === 'finish' ? 9.6 - Math.min(1.6, t * 0.45) : 7.2;
    const tz = p.z + 0.6, tlat = p.lat * 0.9 + 0.15;
    const cz = tz - Math.cos(a) * rad;
    const clat = tlat + Math.sin(a) * rad * 0.5;
    ex = centerX(cz) - clat; ey = roadY(cz, clat) + 2.35 + Math.sin(a * 0.6) * 0.75; ez = cz;
    lx = centerX(tz) - tlat; ly = roadY(tz, tlat) + 1.35; lz = tz;
    fov = 53;
    roll = -0.035 + 0.028 * Math.sin(a * 0.5);
  } else { // race
    const spd = p.speed || 0;
    const boosting = p.boosting || p.overdriveT > 0;
    if (G.camLat === undefined) G.camLat = p.lat;
    if (G.camDist === undefined) G.camDist = 7.6;
    const poseLock = PREVIEW.enabled && PREVIEW.poseLocked && PREVIEW.pose;
    const wantLat = p.lat * 0.84 + p.latVel * 0.055;
    G.camLat = poseLock ? poseLock.camLat : damp(G.camLat, wantLat, 5.5, dtReal);
    const wantDist = G.camDist === undefined ? 6.5 : 6.4 + spd * 0.0115 + (boosting ? 0.5 : 0) + (p.overdriveT > 0 ? 0.25 : 0);
    G.camDist = poseLock ? poseLock.camDist : damp(G.camDist, wantDist, 3.0, dtReal);
    const cz = p.z - G.camDist;
    const clat = G.camLat;
    ex = centerX(cz) - clat; ey = roadY(cz, clat) + 2.62 + spd * 0.0058 + (boosting ? 0.1 : 0); ez = cz;
    lz = p.z + 9.6 + spd * 0.055;
    const llat = p.lat * 0.66 + p.latVel * 0.04 + (p.steerVis || 0) * 0.45;
    lx = centerX(lz) - llat; ly = roadY(p.z + 3, p.lat * 0.6) + 1.42 + spd * 0.004; lz = lz;
    const wantFov = 63 + clamp(spd / 52, 0, 1.32) * 8 + (boosting ? 9.5 : 0) + (p.overdriveT > 0 ? 2.5 : 0);
    G.camFov = poseLock ? poseLock.camFov : damp(G.camFov === undefined ? wantFov : G.camFov, wantFov, 5.5, dtReal);
    fov = G.camFov;
    roll = -(p.lean || 0) * 0.05 - (p.steerVis || 0) * 0.012;
  }
  fov += (G.fx.camKick || 0) * 2.6;
  // shake
  const sh = G.fx.shake;
  if (sh > 0.001) {
    const tt = G.time * 1000 + 3.1;
    ex += (Math.sin(tt * 0.073) + Math.sin(tt * 0.031 + 1.7)) * 0.10 * sh + (G.fx.shakeDx || 0) * 0.35;
    ey += (Math.sin(tt * 0.091 + 0.6) + Math.sin(tt * 0.043)) * 0.085 * sh + (G.fx.shakeDy || 0) * 0.35;
    lx += Math.sin(tt * 0.057 + 2.1) * 0.15 * sh;
    ly += Math.sin(tt * 0.083 + 0.2) * 0.13 * sh;
    roll += Math.sin(tt * 0.087 + 1.1) * 0.018 * sh;
  }
  // basis
  let fxw = lx - ex, fyw = ly - ey, fzw = lz - ez;
  let l = 1 / Math.hypot(fxw, fyw, fzw); fxw *= l; fyw *= l; fzw *= l;
  // unrolled s,u for roll application
  let sx = fyw * 0 - fzw * 1, sy = 0, sz = fxw; // cross(F, up)
  l = 1 / Math.hypot(sx, sz); sx *= l; sz *= l;
  const ux0 = sy * fzw - sz * fyw, uy0 = sz * fxw - sx * fzw, uz0 = sx * fyw - sy * fxw;
  const cr = Math.cos(roll), sr = Math.sin(roll);
  // rolled up = u*cos - s*sin
  _camUpRoll[0] = ux0 * cr - sx * sr; _camUpRoll[1] = uy0 * cr - sy * sr; _camUpRoll[2] = uz0 * cr - sz * sr;
  m4.lookAt(CAM.view, ex, ey, ez, ex + fxw, ey + fyw, ez + fzw, _camUpRoll[0], _camUpRoll[1], _camUpRoll[2]);
  CAM.aspect = R.cssW / R.cssH;
  m4.perspective(CAM.proj, fov * Math.PI / 180, CAM.aspect, 0.22, 950);
  m4.mul(CAM.vp, CAM.proj, CAM.view);
  // extract basis from view
  CAM.pos[0] = ex; CAM.pos[1] = ey; CAM.pos[2] = ez;
  CAM.right[0] = CAM.view[0]; CAM.right[1] = CAM.view[4]; CAM.right[2] = CAM.view[8];
  CAM.up[0] = CAM.view[1]; CAM.up[1] = CAM.view[5]; CAM.up[2] = CAM.view[9];
  CAM.forward[0] = -CAM.view[2]; CAM.forward[1] = -CAM.view[6]; CAM.forward[2] = -CAM.view[10];
  CAM.fov = fov;
  G.camVP = CAM.vp;
}

// Exhaust FX runs during updateFlow, one step before renderFrame() rebuilds the chase camera.
// Predict the current frame's camera pose with buildCamera(dtReal) without committing the
// smoothing state (renderFrame recomputes the identical pose), so jet anchoring/projection
// uses the same camera as the frame that draws it.
function primeCameraForFx(dtReal) {
  if (!G || G.state !== 'race' || PREVIEW.enabled) return;
  const lat = G.camLat, dist = G.camDist, fov = G.camFov;
  buildCamera(dtReal);
  G.camLat = lat; G.camDist = dist; G.camFov = fov;
}

// ---------------------------------------------------------------------------
// Rendering
// ---------------------------------------------------------------------------
const _trainRoot = m4.create();
function railBasis(z, lat, yOff, out) {
  const dx = centerXd(z), dy = baseElevD(z);
  let fx = dx, fy = dy, fz = 1; const l = 1 / Math.hypot(fx, fy, fz); fx *= l; fy *= l; fz *= l;
  let rx = -fz, rz = fx; const rl = 1 / Math.hypot(rx, rz); rx *= rl; rz *= rl;
  const ux = -rz * fy, uy = rz * fx - rx * fz, uz = rx * fy;
  return m4.basis(out, rx, 0, rz, ux, uy, uz, fx, fy, fz, centerX(z) - lat, baseElev(z) + yOff, z);
}

const _shMat = m4.create();
const _shTri = [0, 0, 0, 0, 0, 0];
function _shadowQuad(z, lat, w, l) {
  if (R.shadowCount >= 48) return;
  roadFlatBasis(z, lat, 0.055, _shMat);
  const m = _shMat, data = R.shadowData;
  let o = R.shadowCount * 30;
  const put = (lx, lz, u, v) => {
    const y = 0.0;
    data[o++] = m[0] * lx + m[4] * y + m[8] * lz + m[12];
    data[o++] = m[1] * lx + m[5] * y + m[9] * lz + m[13];
    data[o++] = m[2] * lx + m[6] * y + m[10] * lz + m[14];
    data[o++] = u; data[o++] = v;
  };
  const hw = w * 0.5, hl = l * 0.5;
  put(-hw, -hl, -1, -1); put(hw, -hl, 1, -1); put(hw, hl, 1, 1);
  put(-hw, -hl, -1, -1); put(hw, hl, 1, 1); put(-hw, hl, -1, 1);
  R.shadowCount++;
}
function collectShadows(cam, dynCull) {
  R.shadowCount = 0;
  const camZ = cam.pos[2];
  const aheadZ = (typeof dynCull === 'number' && dynCull > 0) ? dynCull : 235;
  for (let i = 0; i < G.traffic.length; i++) {
    const car = G.traffic[i];
    if (car.curZ < camZ - 12 || car.curZ > camZ + aheadZ) continue;
    const dims = TRAFFIC_DIMS[car.def.type];
    _shadowQuad(car.curZ - 0.2, car.lat, dims.hw * 3.0, dims.hl * 2.6);
  }
  for (let i = 0; i < G.hazards.length; i++) {
    const h = G.hazards[i];
    if (h.broken || h.z < camZ - 10 || h.z > camZ + aheadZ) continue;
    _shadowQuad(h.z, h.lat, h.w * 1.9, 2.0);
  }
  const p = G.player;
  if (stateShowsPlayer()) _shadowQuad(p.z + 0.1, p.lat, 1.45, 3.2);
  for (let i = 0; i < G.humans.length; i++) {
    const h = G.humans[i];
    if (h === p || !h.alive) continue;
    if (G.state !== 'title' && G.state !== 'countdown' && (h.z < camZ - 12 || h.z > camZ + aheadZ)) continue;
    _shadowQuad(h.z + 0.1, h.lat, 1.45, 3.2);
  }
  for (let i = 0; i < G.ais.length; i++) {
    const ai = G.ais[i];
    if (!ai.alive) continue;
    if (G.state !== 'title' && (ai.z < camZ - 12 || ai.z > camZ + aheadZ)) continue;
    _shadowQuad(ai.z + 0.1, ai.lat, 1.45, 3.2);
  }
  for (let i = 0; i < G.wrecks.length; i++) {
    const w = G.wrecks[i];
    if (w.z < camZ - 20 || w.z > camZ + aheadZ) continue;
    const latGuess = centerX(w.z) - w.x;
    _shadowQuad(w.z, latGuess, 1.7, 3.4);
  }
}

function drawDynamicOpaque(cam, fxU, _cMin, _cMax, dynCull) {
  const gl = R.gl, p = R.programs.scene;
  gl.useProgram(p.program);
  setSceneGlobals(p, cam, fxU);
  u3f(p, 'uTint', [1, 1, 1]); u1f(p, 'uEmisBoost', fxU.emisBoost);
  gl.enable(gl.CULL_FACE); gl.cullFace(gl.BACK); gl.disable(gl.BLEND); gl.depthMask(true);
  const camZ = cam.pos[2], pz = G.player.z, time = G.time;
  const aheadZ = (typeof dynCull === 'number' && dynCull > 0) ? dynCull : 235;
  // --- traffic ---
  for (let i = 0; i < G.traffic.length; i++) {
    const car = G.traffic[i];
    if (car.curZ < camZ - 14 || car.curZ > camZ + aheadZ) continue;
    const mesh = TRAFFIC_MESHES[car.def.type][car.def.colorIdx];
    drawTrafficCar(car, mesh, p, fxU, time);
  }
  // --- hazards ---
  for (let i = 0; i < G.hazards.length; i++) {
    const h = G.hazards[i];
    if (h.broken || h.z < camZ - 12 || h.z > camZ + aheadZ) continue;
    drawObstacle(h, p, fxU, time);
  }
  // --- pickups ---
  for (let i = 0; i < G.pickups.length; i++) {
    const pk = G.pickups[i];
    if (pk.taken || pk.z < camZ - 8 || pk.z > camZ + aheadZ) continue;
    drawPickup(pk, p, fxU, time);
  }
  // --- maglev train alongside on the skyway ---
  if (pz > 1150 && pz < 2880) {
    const baseZ = pz + 26 + 15 * Math.sin(time * 0.085);
    for (let i = 0; i < 7; i++) {
      const cz = baseZ + (i - 2) * 19.1;
      if (cz < 1342 || cz > 2672) continue;
      railBasis(cz, 23.5, 6.95, _trainRoot);
      drawMesh(p, WORLD.trainCar, _trainRoot, [1, 1, 1], fxU.emisBoost);
    }
  }
  // --- racers ---
  const player = G.player;
  if (stateShowsPlayer()) drawRacer(player, p, cam, fxU, time);
  for (let i = 0; i < G.humans.length; i++) {
    const h = G.humans[i];
    if (h === player || !h.alive) continue;
    if (G.state !== 'title' && G.state !== 'countdown' && (h.z < camZ - 16 || h.z > camZ + aheadZ)) continue;
    drawRacer(h, p, cam, fxU, time);
  }
  for (let i = 0; i < G.ais.length; i++) {
    const ai = G.ais[i];
    if (!ai.alive) continue;
    if (G.state !== 'title' && (ai.z < camZ - 16 || ai.z > camZ + aheadZ)) continue;
    drawRacer(ai, p, cam, fxU, time);
  }
  // --- wrecks ---
  for (let i = 0; i < G.wrecks.length; i++) {
    const w = G.wrecks[i];
    if (w.z < camZ - 25 || w.z > camZ + aheadZ) continue;
    drawWreck(w, p, fxU, time);
  }
}
function stateShowsPlayer() {
  const s = G.state, p = G.player;
  if (s === 'title' || s === 'countdown') return true;
  if (s === 'paused') return p.alive && p.crashTimer <= 0;
  return p.alive && p.crashTimer <= 0;
}

function drawPreviewCarrier(cam, fxU) {
  if (!PREVIEW.enabled || !PREVIEW.carrier || PREVIEW.carrier === 'none') return;
  const gl = R.gl, p = R.programs.scene;
  gl.useProgram(p.program);
  setSceneGlobals(p, cam, fxU);
  u3f(p, 'uTint', [1, 1, 1]); u1f(p, 'uEmisBoost', fxU.emisBoost ?? 1.0);
  gl.enable(gl.CULL_FACE); gl.cullFace(gl.BACK); gl.disable(gl.BLEND); gl.depthMask(true);
  if (stateShowsPlayer()) drawRacer(G.player, p, cam, fxU, G.time);
  // Wrecked bikes/ragdolls are regular world geometry; crash previews show them
  // so the real playerCrash() wreck stays readable behind the impact FX.
  for (let i = 0; i < G.wrecks.length; i++) drawWreck(G.wrecks[i], p, fxU, G.time);
  if (PREVIEW.target === 'fx.ai.exhaust-glow') {
    const ai = PREVIEW._previewAi || _ptAi();
    if (ai && ai.alive) drawRacer(ai, p, cam, fxU, G.time);
  }
}

function drawPreviewMaglev(cam, fxU) {
  const pz = G.player.z;
  if (!(pz > 1150 && pz < 2880)) return;
  const gl = R.gl, p = R.programs.scene;
  gl.useProgram(p.program); setSceneGlobals(p, cam, fxU);
  u3f(p, 'uTint', [1, 1, 1]); u1f(p, 'uEmisBoost', fxU.emisBoost ?? 1.0);
  gl.enable(gl.CULL_FACE); gl.cullFace(gl.BACK); gl.disable(gl.BLEND); gl.depthMask(true);
  const baseZ = pz + 26 + 15 * Math.sin(G.time * 0.085);
  for (let i = 0; i < 7; i++) {
    const cz = baseZ + (i - 2) * 19.1;
    if (cz < 1342 || cz > 2672) continue;
    railBasis(cz, 23.5, 6.95, _trainRoot);
    drawMesh(p, WORLD.trainCar, _trainRoot, [1, 1, 1], fxU.emisBoost);
  }
}

function renderFrame(dtReal, _nowMs) {
  R.stats.calls = 0;
  if (typeof fxResetFrameStats === 'function') fxResetFrameStats();
  resetScarves();
  // quality tier drives chunk view distance and dynamic draw cull distance
  let viewDist = 460;
  if (typeof getQualityPreset === 'function') {
    const qp = getQualityPreset();
    if (qp && typeof qp.viewDist === 'number' && qp.viewDist > 0) viewDist = qp.viewDist;
  }
  const dynCull = viewDist <= 360 ? 170 : 235;
  const cam = CAM;
  const p = G.player, state = G.state, f = G.fx;
  const zRef = clamp(p.z, 0, TRACK_LEN - 1);
  const edgeA = districtBlend(zRef, 'a'), edgeB = districtBlend(zRef, 'b'), fog = districtBlend(zRef, 'fog');
  const tunnel = tunnelFactor(zRef);
  const di = districtAt(zRef);
  const atm = currentMap().atmosphere || {};
  let skyMix = Array.isArray(atm.skyMix)
    ? (atm.skyMix[di] ?? atm.skyMix[atm.skyMix.length - 1] ?? 0.5)
    : di === 1 ? 0.82 : di === 2 ? 0.55 : di === 4 ? 0.16 : di === 3 ? 0.25 : 0.22;
  // smooth sky mix at transitions lightly
  if (G._skyMix === undefined) G._skyMix = skyMix;
  G._skyMix = damp(G._skyMix, skyMix, 1.5, dtReal);
  const speedNorm = clamp((p.speed || 0) / 63, 0, 1.35);
  const flick = 0.75 + 0.25 * Math.sin(G.time * 73.0 + Math.sin(G.time * 31.0) * 3.0);
  const skyFlash = f.lightning * (0.55 + 0.45 * flick);
  const fxU = {
    time: G.time,
    fogColor: mulc(fog, 0.62),
    fogDensity: clamp((atm.fogBase ?? 0.00185) + tunnel * (atm.fogTunnel ?? 0.0012), 0.0014, 0.0034),
    edgeA: tunnel > 0.4 ? (atm.tunnelEdgeA || [1.0, 0.36, 0.1]) : edgeA,
    edgeB: tunnel > 0.4 ? (atm.tunnelEdgeB || [1.0, 0.1, 0.16]) : edgeB,
    tunnel,
    flash: f.flash * 0.35 + skyFlash * 0.12,
    skyFlash,
    skyMix: G._skyMix,
    emisBoost: 0.70 + f.overdriveFlash * 0.18 + f.hitFlash * 0.22,
    holoBoost: 1.0 + f.overdriveFlash * 0.12 + f.boostVis * 0.05,
    rainAmount: (atm.rain ?? 1.0) * (1.0 - tunnel * (atm.tunnelDry ?? 0.93)) * (state === 'paused' ? 0.5 : 1.0),
    rainColor: atm.rainColor || [0.36, 0.48, 0.78],
    speed: speedNorm,
  };
  // Batch 4: map fxProfile scales weather, sky flash and landmark emissive budgets.
  if (typeof envFxProfile === 'function') {
    const envP = envFxProfile();
    const sw = envP.weather || {};
    fxU.rainAmount *= Number.isFinite(sw.rainGain) ? sw.rainGain : 1;
    fxU.rainStreakGain = Number.isFinite(sw.streakGain) ? sw.streakGain : 1;
    fxU.fogDensity = clamp(fxU.fogDensity * (Number.isFinite(sw.fogGain) ? sw.fogGain : 1), 0.0014, 0.0045);
    if (envP.sky && Number.isFinite(envP.sky.flashGain)) {
      fxU.skyFlash *= envP.sky.flashGain;
      fxU.flash = f.flash * 0.35 + fxU.skyFlash * 0.12;
    }
    fxU.emisBoost *= (typeof envGlowScale === 'function') ? envGlowScale(envP) : 1;
  }
  // scene
  const previewLayer = PREVIEW.enabled ? PREVIEW.layer : '';
  if (previewLayer === 'ui') {
    const gl = R.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, R.dw, R.dh);
    gl.disable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE); gl.disable(gl.BLEND);
    gl.clearColor(0.09, 0.098, 0.108, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    return;
  }
  const camZ = cam.pos[2];
  if (typeof pumpChunks === 'function') pumpChunks(R.gl, camZ, 1.5, viewDist);
  beginScene();
  const cMin = clamp(_chunkForZ(camZ - 24), 0, CHUNK_COUNT - 1);
  const cMax = clamp(_chunkForZ(camZ + viewDist), 0, CHUNK_COUNT - 1);
  if (previewLayer === 'post') {
    if (PREVIEW.background) drawPreviewPlate();
    else drawPreviewBackdrop(0);
  } else if (previewLayer === 'env') {
    if (PREVIEW.background) drawPreviewPlate();
    else drawPreviewBackdrop(1);
    drawPreviewEnvStage(cam, fxU, cMin, cMax);
    if ((PREVIEW.components || []).includes('maglev') && !previewProbeOff('maglev')) drawPreviewMaglev(cam, fxU);
  } else if (previewLayer === 'fx' || previewLayer === 'cosmetic') {
    if (PREVIEW.background) drawPreviewPlate();
    else drawPreviewBackdrop(2);
    drawPreviewCarrier(cam, fxU);
    drawScarves(cam, fxU);
    drawParticles(cam);
  } else {
    drawSky(cam, fxU);
    drawWorldOpaque(cam, fxU, cMin, cMax);
    collectShadows(cam, dynCull);
    drawShadowBatch(cam);
    drawDynamicOpaque(cam, fxU, cMin, cMax, dynCull);
    drawWorldTransparent(cam, fxU, cMin, cMax, 1.0);
    drawScarves(cam, fxU);
    drawParticles(cam);
    drawRain(cam, fxU);
  }
  // HUD threat arrow side etc handled in uiUpdateHUD after camera build
  // post
  let post;
  if (previewLayer === 'post') {
    post = previewPostParams();
  } else {
    const healthFrac = clamp(p.health / Math.max(1, p.maxHealth), 0, 1);
    const lowHealthPulse = healthFrac < 0.32 ? (0.3 + 0.2 * Math.sin(G.time * 8.0)) : 0;
    const inRun = state === 'race' || state === 'finish' || state === 'results';
    post = {
      time: G.time,
      speed: inRun || state === 'countdown' ? speedNorm : 0.22,
      boost: clamp(f.boostVis + f.overdriveFlash * 0.25, 0, 1.25),
      hit: clamp(f.hitFlash + (f.hitStop > 0 ? 0.06 : 0), 0, 1.0),
      flash: clamp(f.flash * 0.38 + skyFlash * 0.03, 0, 0.72),
      damage: clamp((f.damageFlash * 0.9 + lowHealthPulse + (1 - healthFrac) * 0.15) * (inRun ? 1 : 0), 0, 0.9),
      glitch: clamp(f.glitch * 0.85, 0, 0.85),
      letterbox: f.letterbox,
      slowMo: f.slowVis || 0,
      chroma: clamp(f.chroma * 0.8, 0, 0.95),
      exposure: (previewLayer === 'env' && !PREVIEW.background)
        ? ((PREVIEW.components || []).includes('rain')
          ? 2.8
          : ((PREVIEW.components || []).every(c => ['sky', 'clouds', 'moon', 'stars', 'lightning', 'theme', 'atmosphere'].includes(c)) ? 0.95 : 2.1))
        : 0.95,
      fade: f.fade || 0,
      bloomThreshold: 1.08,
      streakBoost: clamp(f.boostVis * 0.42 + f.overdriveFlash * 0.24, 0, 0.9),
    };
  }
  runPost(cam, post);
}

// ---------------------------------------------------------------------------
// Frame loop
// ---------------------------------------------------------------------------
function _frame(nowMs) {
  requestAnimationFrame(_frame);
  const hasPerf = typeof performance !== 'undefined' && !!performance.now;
  const jsStart = hasPerf ? performance.now() : 0;
  if (!_lastNow) _lastNow = nowMs;
  let dt = (nowMs - _lastNow) / 1000;
  _lastNow = nowMs;
  const rawDt = dt > 0 ? dt : 1 / 60;
  if (!(dt > 0)) dt = 1 / 60;
  if (dt > 0.05) dt = 0.05;
  try {
    if (!G.frozen) {
      if (PREVIEW.enabled && PREVIEW.simFrozen) previewUpdateFlow(dt);
      else updateFlow(dt);
    }
    buildCamera((G.frozen || (PREVIEW.enabled && PREVIEW.simFrozen)) ? 0 : dt);
    renderFrame(dt, nowMs);
    if (G.state !== 'title') uiUpdateHUD();
    _updatePerf(dt, rawDt);
    if (hasPerf) {
      const jsMs = performance.now() - jsStart;
      if (jsMs >= 0 && jsMs < 1000) G._jsMs = G._jsMs > 0 ? (G._jsMs * 0.9 + jsMs * 0.1) : jsMs;
      G._jsMs = Math.round((G._jsMs || 0) * 100) / 100;
    }
  } catch (err) {
    console.error(err);
    if (!window.__loopErr) { window.__loopErr = String(err && err.stack || err); }
    showFatal(err);
  }
  if (typeof uiUpdatePerfHud === 'function') uiUpdatePerfHud(nowMs);
}

function _updatePerf(dt, rawDt) {
  const sample = (typeof rawDt === 'number' && rawDt > 0) ? Math.min(rawDt, 0.5) : dt;
  // smooth rolling FPS / frame time for the F3 perf monitor
  if (!(G._ftEma > 0)) G._ftEma = sample * 1000;
  else G._ftEma += (sample * 1000 - G._ftEma) * 0.12;
  G._ft = Math.round(G._ftEma * 10) / 10;
  G._fps = Math.round(1000 / Math.max(0.001, G._ftEma));
  _perfAcc += sample; _perfFrames++; _perfTimer += sample;
  _perfWarm += sample;
  if (sample > 0.024) _perfSlow++;
  if (_perfScaleCd > 0) _perfScaleCd = Math.max(0, _perfScaleCd - sample);
  if (_perfTimer < 1.5) return;
  const avg = _perfAcc / Math.max(1, _perfFrames);
  const slowRatio = _perfSlow / Math.max(1, _perfFrames);
  const slow = _perfSlow;
  _perfAcc = 0; _perfFrames = 0; _perfTimer = 0; _perfSlow = 0;
  if (_simulating || _perfWarm < 3.0) return;
  if (!_perfBase) _perfBase = avg;
  else if (R.renderScale >= 1 - 1e-6 && avg > 0.006) _perfBase = Math.min(_perfBase, avg);
  // avoid reacting to tab-switch spikes
  _perfBad = (avg > _perfBase * 1.18 || slowRatio > 0.08) ? _perfBad + 1 : 0;
  // stabilized adaptive resolution: sustained slowdown (4 windows = 6s) + 10s cooldown between target rebuilds
  const floor = (R.quality === 'ultra') ? 0.75 : 0.55;
  if (R.renderScale < floor - 1e-6 && _perfScaleCd <= 0) {
    setRenderScale(floor);
    _perfBad = 0;
    _perfScaleCd = 10;
  } else if (_perfBad >= 4 && _perfScaleCd <= 0 && R.renderScale > floor + 1e-6) {
    setRenderScale(Math.max(floor, R.renderScale - 0.1));
    _perfBad = 0;
    _perfScaleCd = 10;
  } else if (avg <= _perfBase * 1.08 && slow === 0 && _perfScaleCd <= 0 && R.renderScale < 1.0 - 1e-6) {
    setRenderScale(Math.min(1.0, Math.max(floor, R.renderScale + 0.05)));
    _perfBad = 0;
    _perfScaleCd = 10;
  }
}

// ---------------------------------------------------------------------------
// Preview-stage debug controller (used only by tools/workbench)
// ---------------------------------------------------------------------------
function previewSafeSelector(sel) {
  if (typeof sel !== 'string') return '';
  const out = sel.trim();
  if (!out) return '';
  if (!/^[#.A-Za-z0-9_\-\s,>\[\]="':]+$/.test(out) || out.includes('<')) {
    throw new Error('unsafe preview selector: ' + out);
  }
  return out;
}

function previewApplyDomStage() {
  const html = document.documentElement;
  let style = $id('wb-preview-stage-style');
  let plateImg = $id('wb-preview-plate');
  html.classList.remove('wb-pv-stage', 'wb-pv-bg-off', 'wb-pv-bg-on', 'wb-pv-ui');
  if (!PREVIEW.enabled) {
    if (style) style.remove();
    if (plateImg) plateImg.remove();
    delete html.dataset.wbStage; delete html.dataset.wbBg; delete html.dataset.wbTarget;
    return;
  }
  html.classList.add('wb-pv-stage');
  html.classList.add(PREVIEW.background ? 'wb-pv-bg-on' : 'wb-pv-bg-off');
  html.classList.toggle('wb-pv-ui', PREVIEW.layer === 'ui');
  html.dataset.wbStage = PREVIEW.layer || '';
  html.dataset.wbBg = PREVIEW.background ? '1' : '0';
  html.dataset.wbTarget = PREVIEW.target || '';
  if (!style) {
    style = document.createElement('style');
    style.id = 'wb-preview-stage-style';
    document.head.appendChild(style);
  }
  let css = '';
  if (PREVIEW.layer === 'ui') {
    const ctx = PREVIEW.contextSelector;
    const tgt = PREVIEW.targetSelector;
    css += 'html.wb-pv-stage #gl { visibility:hidden !important; }\n';
    css += 'html.wb-pv-stage.wb-pv-ui #ui { visibility:visible !important; }\n';
    css += 'html.wb-pv-stage.wb-pv-ui #ui > * { visibility:hidden !important; }\n';
    if (ctx) css += `html.wb-pv-stage.wb-pv-ui ${ctx} { visibility:visible !important; }\n`;
    if (tgt) css += `html.wb-pv-stage.wb-pv-ui ${tgt} { visibility:visible !important; }\n`;
    if (PREVIEW.target === 'ui.hud.progress-down') {
      // Preview spotlight: enlarge/colour the genuine knocked-off marker so the
      // separated down indicator reads clearly beside the player marker.
      css += 'html.wb-pv-stage.wb-pv-ui #progress-markers .pmark.down { width:15px !important; height:15px !important; opacity:1 !important; filter:none !important; background:#ff4d5e !important; box-shadow:0 0 12px #ff4d5e, 0 0 0 2px rgba(255,77,94,.35) !important; border:1px solid #fff !important; animation:none !important; }\n';
    }
    if (PREVIEW.target === 'ui.hud.threat-arrow') {
      // The 320ms opacity transition can still be near zero at capture time;
      // keep the real .on trigger authoritative but render it at full opacity.
      css += 'html.wb-pv-stage.wb-pv-ui #threat-right.on, html.wb-pv-stage.wb-pv-ui #threat-left.on { opacity:1 !important; transition:none !important; }\n';
    }
    if (PREVIEW.target === 'ui.wardrobe.fx-fire') {
      // Freeze the real wdFxFire keyframes at their 35% brightness peak so the
      // firing state stays readable during any capture wait.
      css += 'html.wb-pv-stage.wb-pv-ui #wd-fx-bar .wd-fx-btn.firing { animation-play-state:paused !important; animation-delay:calc(var(--fx-dur-heavy) * -0.35) !important; border-color:#24f0ff !important; box-shadow:0 0 16px rgba(36,240,255,.85), inset 0 0 10px rgba(36,240,255,.45) !important; }\n';
    }
    if (PREVIEW.background) {
      css += 'html.wb-pv-stage.wb-pv-ui.wb-pv-bg-on body { background:#101216 !important; }\n';
      css += 'html.wb-pv-stage.wb-pv-ui.wb-pv-bg-on #wb-preview-plate { display:block; position:fixed; inset:0; width:100vw; height:100vh; object-fit:cover; z-index:1; pointer-events:none; visibility:visible !important; }\n';
      css += 'html.wb-pv-stage.wb-pv-ui.wb-pv-bg-on #ui { z-index:5 !important; }\n';
      if (PREVIEW.plateUrl && PREVIEW.plateLoaded) {
        if (!plateImg) {
          plateImg = document.createElement('img');
          plateImg.id = 'wb-preview-plate';
          plateImg.alt = '';
          plateImg.setAttribute('aria-hidden', 'true');
          document.body.insertBefore(plateImg, document.body.firstChild);
        }
        if (plateImg.getAttribute('src') !== PREVIEW.plateUrl) plateImg.src = PREVIEW.plateUrl;
        const eff = previewPlateStyleEffective();
        plateImg.style.filter = eff === 'raw' ? 'none' : eff === 'clean' ? 'brightness(0.46) saturate(0.32) contrast(0.86) blur(1.3px)' : 'brightness(0.68) saturate(0.68) contrast(0.96)';
      } else if (plateImg) {
        plateImg.remove();
      }
    } else {
      css += 'html.wb-pv-stage.wb-pv-ui.wb-pv-bg-off body { background:#181a1e !important; }\n';
      if (plateImg) plateImg.remove();
    }
  } else {
    css += 'html.wb-pv-stage #gl { visibility:visible !important; }\n';
    css += 'html.wb-pv-stage #ui { visibility:hidden !important; }\n';
    if (!PREVIEW.background) css += 'html.wb-pv-stage.wb-pv-bg-off body { background:#181a1e !important; }\n';
    if (plateImg) plateImg.remove();
  }
  style.textContent = css;
}

function previewApplyMuteGain() {
  if (typeof AUDIO === 'undefined' || !AUDIO) return;
  AUDIO.muted = !!PREVIEW.muted;
  if (AUDIO.ctx && AUDIO.master && AUDIO.master.gain) {
    try {
      AUDIO.master.gain.setTargetAtTime(AUDIO.muted ? 0.0001 : 0.8, AUDIO.ctx.currentTime, 0.03);
    } catch (e) { /* gain automation unavailable */ }
  }
}

function previewSettlePlateWaiters(ok, message) {
  const list = PREVIEW.plateWaiters;
  PREVIEW.plateWaiters = [];
  for (const w of list) {
    if (w.timer) clearTimeout(w.timer);
    if (ok) w.resolve({ ok: true });
    else w.reject(new Error('plate load failed: ' + (message || 'unknown error')));
  }
}

function previewClearPlate(deleteTexture) {
  PREVIEW.plateReqId++;
  PREVIEW.plateLoading = false;
  PREVIEW.plateLoaded = false;
  PREVIEW.plateError = '';
  PREVIEW.plateUrl = '';
  PREVIEW.plateId = '';
  if (deleteTexture && PREVIEW.plateTex && R.gl) {
    try { R.gl.deleteTexture(PREVIEW.plateTex); } catch (e) { /* ignore texture cleanup */ }
    PREVIEW.plateTex = null;
  }
  previewSettlePlateWaiters(true);
}

function previewStartPlateLoad(url, id) {
  PREVIEW.plateReqId++;
  const reqId = PREVIEW.plateReqId;
  PREVIEW.plateUrl = url;
  PREVIEW.plateId = id;
  PREVIEW.plateLoaded = false;
  PREVIEW.plateLoading = true;
  PREVIEW.plateError = '';
  const fail = (message) => {
    if (reqId !== PREVIEW.plateReqId || !PREVIEW.enabled || !PREVIEW.background || PREVIEW.plateUrl !== url) return;
    PREVIEW.plateLoading = false;
    PREVIEW.plateLoaded = false;
    PREVIEW.plateError = message;
    previewApplyDomStage();
    previewSettlePlateWaiters(false, message);
  };
  const img = new Image();
  img.decoding = 'async';
  img.onload = function () {
    if (reqId !== PREVIEW.plateReqId || !PREVIEW.enabled || !PREVIEW.background || PREVIEW.plateUrl !== url) return;
    try {
      const tex = previewUploadPlateImage(img);
      if (!tex) throw new Error('texture upload failed');
      const old = PREVIEW.plateTex;
      PREVIEW.plateTex = tex;
      if (old && old !== tex && R.gl) {
        try { R.gl.deleteTexture(old); } catch (e) { /* ignore texture cleanup */ }
      }
      PREVIEW.plateLoading = false;
      PREVIEW.plateLoaded = true;
      PREVIEW.plateError = '';
      previewApplyDomStage();
      previewSettlePlateWaiters(true);
    } catch (err) {
      fail(String(err && err.message || err));
    }
  };
  img.onerror = function () {
    fail('failed to load ' + url);
  };
  try {
    img.src = url;
  } catch (err) {
    fail(String(err && err.message || err));
  }
}

function previewWaitPlate(timeoutMs = 6000) {
  if (!PREVIEW.enabled || !PREVIEW.background || !PREVIEW.plateUrl) return Promise.resolve({ ok: true });
  if (PREVIEW.plateLoaded && !PREVIEW.plateLoading) return Promise.resolve({ ok: true });
  if (PREVIEW.plateError) return Promise.reject(new Error('plate load failed: ' + PREVIEW.plateError));
  if (!PREVIEW.plateLoading) return Promise.resolve({ ok: true });
  return new Promise((resolve, reject) => {
    const waiter = { resolve, reject, timer: null };
    waiter.timer = setTimeout(() => {
      const idx = PREVIEW.plateWaiters.indexOf(waiter);
      if (idx >= 0) PREVIEW.plateWaiters.splice(idx, 1);
      reject(new Error('plate load failed: timeout'));
    }, Math.max(100, Number(timeoutMs) || 6000));
    PREVIEW.plateWaiters.push(waiter);
  });
}

function previewFreezeSim(v) {
  if (!PREVIEW.enabled) return previewStageState();
  PREVIEW.simFrozen = !!v;
  // Frozen stages keep boost/overdrive emitters via player timers, but drop the
  // sustained boost screen visuals so they do not leak into unrelated targets.
  if (PREVIEW.simFrozen && G.fx) {
    G.fx.boostVis = 0;
    G.fx.overdriveFlash = 0;
  }
  return previewStageState();
}

function previewSetEmitterEnabled(v) {
  if (!PREVIEW.enabled) return previewStageState();
  PREVIEW.emittersOn = v !== false;
  return previewStageState();
}

function previewStageState() {
  return {
    enabled: !!PREVIEW.enabled,
    isolated: !!PREVIEW.enabled,
    layer: PREVIEW.layer || '',
    target: PREVIEW.target || '',
    background: !!PREVIEW.background,
    carrier: PREVIEW.carrier || 'none',
    components: Array.isArray(PREVIEW.components) ? PREVIEW.components.slice() : [],
    context: PREVIEW.context || '',
    targetSelector: PREVIEW.targetSelector || '',
    contextSelector: PREVIEW.contextSelector || '',
    muted: !!(typeof AUDIO !== 'undefined' && AUDIO && AUDIO.muted),
    paused: !!(G && G.frozen),
    state: G ? G.state : null,
    parts: (typeof PARTS !== 'undefined' && PARTS) ? PARTS.count : 0,
    plateId: PREVIEW.plateId || '',
    plateUrl: PREVIEW.plateUrl || '',
    plateStyle: PREVIEW.plateStyle || 'dim',
    plateStyleEffective: previewPlateStyleEffective(),
    plateLoaded: !!(PREVIEW.enabled && PREVIEW.background && PREVIEW.plateLoaded && !PREVIEW.plateLoading),
    plateError: PREVIEW.plateError || '',
    postMode: PREVIEW.postMode || 'pulse',
    pulseLoopMs: PREVIEW.pulseLoopMs || 2000,
    pulse: PREVIEW.layer === 'post' ? PREVIEW.pulseT : 0,
    compare: !!(PREVIEW.enabled && PREVIEW.layer === 'post' && PREVIEW.postMode === 'compare'),
    simFrozen: !!(PREVIEW.enabled && PREVIEW.simFrozen),
    poseLocked: !!(PREVIEW.enabled && PREVIEW.poseLocked),
    pose: PREVIEW.pose ? { ...PREVIEW.pose } : null,
    emittersOn: PREVIEW.emittersOn !== false,
    probeDisabled: Array.isArray(PREVIEW.probeDisabled) ? PREVIEW.probeDisabled.slice() : [],
    speedLines: !PREVIEW.enabled || (PREVIEW.layer === 'post' && PREVIEW.target === 'post.speed-lines'),
  };
}

function previewStage(cfg) {
  if (cfg == null || cfg.enabled === false) {
    PREVIEW.enabled = false;
    previewClearPlate(true);
    PREVIEW.layer = ''; PREVIEW.target = ''; PREVIEW.background = false;
    PREVIEW.carrier = 'none'; PREVIEW.components = []; PREVIEW.context = ''; PREVIEW.targetSelector = ''; PREVIEW.contextSelector = '';
    PREVIEW.muted = false; PREVIEW.postMode = 'pulse'; PREVIEW.pulseLoopMs = 2000; PREVIEW.pulseT = 0; PREVIEW.simFrozen = false;
      PREVIEW.emittersOn = true; PREVIEW.probeDisabled = []; PREVIEW.poseLocked = false; PREVIEW.pose = null;
    PREVIEW.plateStyle = 'dim';
    previewApplyMuteGain();
    previewApplyDomStage();
    return previewStageState();
  }
  if (typeof cfg !== 'object' || Array.isArray(cfg)) throw new Error('previewStage config must be an object');
  const layer = cfg.layer;
  if (!['post', 'fx', 'cosmetic', 'env', 'ui'].includes(layer)) throw new Error('previewStage invalid layer: ' + String(layer));
  if (layer === 'env' && (!Array.isArray(cfg.components) || cfg.components.length === 0)) {
    throw new Error('previewStage env requires non-empty components');
  }
  let ctx = '', tgt = '';
  if (layer === 'ui') {
    if (!cfg.contextSelector) throw new Error('previewStage ui requires contextSelector');
    ctx = previewSafeSelector(cfg.contextSelector);
    if (!ctx) throw new Error('previewStage ui has invalid contextSelector');
    tgt = cfg.targetSelector ? previewSafeSelector(cfg.targetSelector) : '';
  }
  let postMode = cfg.postMode;
  if (postMode === undefined || postMode === null) postMode = PREVIEW.postMode || 'pulse';
  if (postMode !== 'pulse' && postMode !== 'compare') throw new Error('previewStage invalid postMode: ' + String(postMode));
  let pulseLoopMs = cfg.pulseLoopMs;
  if (pulseLoopMs === undefined || pulseLoopMs === null) {
    pulseLoopMs = (cfg.loopMs !== undefined && cfg.loopMs !== null) ? cfg.loopMs : (PREVIEW.pulseLoopMs || 2000);
  }
  if (typeof pulseLoopMs !== 'number' || !Number.isFinite(pulseLoopMs) || pulseLoopMs < 300 || pulseLoopMs > 10000) {
    throw new Error('previewStage invalid pulseLoopMs: ' + String(pulseLoopMs));
  }
  let plateUrl = '', plateId = '', plateStyle = PREVIEW.plateStyle || 'dim';
  if (cfg.plate !== undefined && cfg.plate !== null) {
    if (typeof cfg.plate !== 'object' || Array.isArray(cfg.plate)) throw new Error('previewStage plate must be an object');
    if (cfg.plate.url !== undefined) {
      if (typeof cfg.plate.url !== 'string') throw new Error('previewStage invalid plate.url');
      if (cfg.plate.url) {
        if (!/^\/api\/plates\/(post|env|hud)\/[a-z0-9-]+\.webp$/.test(cfg.plate.url)) throw new Error('previewStage invalid plate.url: ' + cfg.plate.url);
        plateUrl = cfg.plate.url;
      }
    }
    if (cfg.plate.id !== undefined) {
      if (typeof cfg.plate.id !== 'string' || (cfg.plate.id && !/^[a-z0-9][a-z0-9._-]{0,79}$/.test(cfg.plate.id))) throw new Error('previewStage invalid plate.id: ' + String(cfg.plate.id));
      plateId = cfg.plate.id;
    }
    if (cfg.plate.style !== undefined) {
      if (!['raw', 'dim', 'clean'].includes(cfg.plate.style)) throw new Error('previewStage invalid plate.style: ' + String(cfg.plate.style));
      plateStyle = cfg.plate.style;
    }
  }
  const target = String(cfg.target || '');
  const sameTarget = !!(PREVIEW.enabled && PREVIEW.layer === layer && PREVIEW.target === target);
  PREVIEW.enabled = true;
  PREVIEW.layer = layer;
  PREVIEW.target = target;
  PREVIEW.background = !!cfg.background;
  PREVIEW.carrier = ['none', 'rider', 'weapon', 'rider+weapon'].includes(cfg.carrier) ? cfg.carrier : 'none';
  PREVIEW.components = Array.isArray(cfg.components) ? cfg.components.map(String) : [];
  PREVIEW.context = String(cfg.context || '');
  PREVIEW.targetSelector = tgt;
  PREVIEW.contextSelector = ctx;
  PREVIEW.postMode = postMode;
  PREVIEW.pulseLoopMs = pulseLoopMs;
  PREVIEW.plateStyle = plateStyle;
  if (!sameTarget) {
    PREVIEW.pulseT = 0;
    PREVIEW.simFrozen = false;
    PREVIEW.poseLocked = false;
    PREVIEW.pose = null;
    PREVIEW.emittersOn = true;
    PREVIEW._holdAdv = 0;
    PREVIEW.probeDisabled = [];
  }
  if (typeof cfg.muted === 'boolean') {
    PREVIEW.muted = cfg.muted;
    previewApplyMuteGain();
  }
  if (!PREVIEW.background || !plateUrl) {
    previewClearPlate(true);
  } else {
    const urlChanged = plateUrl !== PREVIEW.plateUrl;
    PREVIEW.plateUrl = plateUrl;
    PREVIEW.plateId = plateId;
    if (urlChanged || PREVIEW.plateError || (!PREVIEW.plateLoaded && !PREVIEW.plateLoading)) {
      previewStartPlateLoad(plateUrl, plateId);
    }
  }
  previewApplyDomStage();
  return previewStageState();
}

function previewSetMuted(v) {
  const muted = !!v;
  PREVIEW.muted = muted;
  previewApplyMuteGain();
  return previewStageState();
}

function previewResetEffect(opts) {
  PREVIEW.probeDisabled = [];
  PREVIEW._keepT = 0; PREVIEW._emitT = 0; PREVIEW._holdAdv = 0;
  PREVIEW._titleFxT = 0; PREVIEW._fwT = 0; PREVIEW._fwIdx = 0;
  if (typeof PARTS !== 'undefined' && PARTS) PARTS.count = 0;
  if (typeof fxResetFrameStats === 'function') fxResetFrameStats();
  if (typeof fxResetRateAcc === 'function') fxResetRateAcc();
  if (typeof fxGroundSigilReset === 'function') fxGroundSigilReset();
  if (typeof fxShieldAuraReset === 'function') fxShieldAuraReset();
  if (typeof fxArcaneSigilReset === 'function') fxArcaneSigilReset();
  const f = G.fx;
  if (f) {
    f.shake = 0; f.hitFlash = 0; f.flash = 0; f.glitch = 0; f.chroma = 0; f.camKick = 0;
    f.damageFlash = 0; f.slowMo = 0; f.hitStop = 0; f.lightning = 0; f.lightningPhase = 0; f.lightningTimer = 0; f.boostVis = 0; f.overdriveFlash = 0;
    f.shakeDx = 0; f.shakeDy = 0; f.shakeVx = 0; f.shakeVy = 0;
    if (f.lights) for (let i = 0; i < f.lights.length; i++) { const L = f.lights[i]; L.x = 0; L.y = 0; L.z = 0; L.r = 0; L.g = 0; L.b = 0; L.radius = 0; L.life = 0; L.maxLife = 0; L.age = 0; L.env = 0; }
    if (G.state !== 'finish' && G.state !== 'results') f.letterbox = 0;
  }
  const p = G.player;
  if (p && opts && (opts.layer === 'fx' || opts.layer === 'cosmetic')) {
    p._previewBoostT = 0; p._previewAuraT = 0; p.attackAnim = null;
    p._flameAcc = 0; p._auraAcc = 0; p._auraPulseT = 0; p._auraOrbitT = 0; p._auraPillarT = 0;
    p._plumeT = 0; p._plumeOffT = 0; p._plumeOnT = 0; p._smokeAcc = 0; p._sprayAcc = 0;
  }
  if (PREVIEW.enabled && PREVIEW.layer === 'post' && PREVIEW.postMode !== 'compare') PREVIEW.pulseT = 0;
  return previewStageState();
}

function previewPose(pose) {
  if (!PREVIEW.enabled || PREVIEW.layer !== 'env') throw new Error('previewPose requires active env preview stage');
  if (pose == null || typeof pose !== 'object' || Array.isArray(pose)) throw new Error('previewPose config must be an object');
  const p = G.player;
  if (!p) throw new Error('previewPose requires G.player');
  const num = (key) => {
    if (pose[key] === undefined) return undefined;
    if (typeof pose[key] !== 'number' || !Number.isFinite(pose[key])) throw new Error('previewPose invalid ' + key);
    return pose[key];
  };
  const speed = num('speed');
  const z = num('z');
  const lat = num('lat');
  const latVel = num('latVel');
  const lean = num('lean');
  const steerVis = num('steerVis');
  const time = num('time');
  const lightning = num('lightning');
  const camLat = num('camLat');
  const camDist = num('camDist');
  const camFov = num('camFov');
  const health = num('health');
  if (z !== undefined) {
    p.z = clamp(z, START_Z, FINISH_Z - 25);
    G.nextSectorIdx = 0;
    while (G.nextSectorIdx < SECTORS.length && SECTORS[G.nextSectorIdx] <= p.z - 5) G.nextSectorIdx++;
    if (typeof ensureChunkWindow === 'function') ensureChunkWindow(R.gl, p.z - 80, p.z + 560);
  }
  if (lat !== undefined) p.lat = clamp(lat, -6.5, 6.5);
  if (latVel !== undefined) p.latVel = latVel;
  if (lean !== undefined) p.lean = lean;
  if (steerVis !== undefined) p.steerVis = steerVis;
  if (health !== undefined) p.health = clamp(health, 0, p.maxHealth || 100);
  if (speed !== undefined) p.speed = clamp(speed, 0, 140);
  p.boosting = false; p.overdriveT = 0;
  if (time !== undefined) G.time = time;
  if (lightning !== undefined && G.fx) G.fx.lightning = clamp(lightning, 0, 2);
  const fixedSpeed = p.speed || 0;
  const boosting = p.boosting || p.overdriveT > 0;
  const wantLat = p.lat * 0.84 + (p.latVel || 0) * 0.055;
  const wantDist = 6.4 + fixedSpeed * 0.0115 + (boosting ? 0.5 : 0) + (p.overdriveT > 0 ? 0.25 : 0);
  const wantFov = 63 + clamp(fixedSpeed / 52, 0, 1.32) * 8 + (boosting ? 9.5 : 0) + (p.overdriveT > 0 ? 2.5 : 0);
  G.camLat = camLat !== undefined ? camLat : wantLat;
  G.camDist = camDist !== undefined ? camDist : wantDist;
  G.camFov = camFov !== undefined ? camFov : wantFov;
  G._skyMix = undefined;
  if (G.fx) {
    G.fx.shake = 0; G.fx.shakeDx = 0; G.fx.shakeDy = 0; G.fx.camKick = 0;
    G.fx.hitFlash = 0; G.fx.flash = 0; G.fx.glitch = 0; G.fx.chroma = 0;
    G.fx.damageFlash = 0; G.fx.slowMo = 0; G.fx.hitStop = 0;
    if (lightning !== undefined) G.fx.lightning = clamp(lightning, 0, 2);
  }
  PREVIEW.poseLocked = true;
  PREVIEW.pose = { speed: fixedSpeed, z: p.z, lat: p.lat, latVel: p.latVel || 0, lean: p.lean || 0, steerVis: p.steerVis || 0,
    camLat: G.camLat, camDist: G.camDist, camFov: G.camFov, time: G.time, lightning: G.fx ? G.fx.lightning : 0 };
  return previewStageState();
}

function _ptAi() {
  const ais = G && G.ais ? G.ais : [];
  for (let i = 0; i < ais.length; i++) if (ais[i] && !ais[i].boss) return ais[i];
  return ais[0] || null;
}

function _ptResetAi(ai) {
  if (!ai) return;
  if (ai.atk && typeof clearAIAttack === 'function') clearAIAttack(ai);
  ai.alive = true; ai.finished = false; ai.crashTimer = 0; ai.eliminated = false;
  ai.invuln = 0; ai.stunT = 0; ai.hitFlinch = 0; ai.attackAnim = null;
  ai.boosting = false; ai.latVel = 0; ai.nitroT = 0; ai.nitroCd = 99; ai.nitroKind = '';
  ai.speed = Math.max(ai.speed || 0, 34);
  ai.healthMax = Math.max(ai.healthMax || 100, 100);
  ai.maxHealth = Math.max(ai.maxHealth || 0, ai.healthMax);
  ai.health = ai.healthMax;
  ai.dmgMult = 1;
  ai.bubbleText = ''; ai.bubbleT = 0; ai.bubbleTone = ''; ai.bubbleMaxT = 0;
}

function _ptResetPlayer() {
  const p = G && G.player;
  if (!p) return null;
  p.alive = true; p.crashTimer = 0; p.invuln = 0; p.shieldT = 0;
  p.blocking = false; p.blockT = 0; p.parryLock = 0;
  p.guard = p.guardMax || 100;
  p.health = p.maxHealth || p.health || 100;
  p.attackAnim = null; p.attackCooldown = 0;
  p.boosting = false; p.drafting = false; p.draftT = 1.35; p.draftCharge = 0;
  p.speed = Math.max(p.speed || 0, 42);
  return p;
}

// Preview-only readability curation for the discrete impact FX. The real
// specs stay untouched in gameplay; preview frames shrink the full-screen
// shock ring / star flare and damp the extra screen flash/glitch so the rider
// (or wreck) and the signature colours stay legible in a 1440x810 capture.
function _previewTuneFx(id) {
  if (!PREVIEW.enabled || PREVIEW.layer !== 'fx') return;
  const f = G.fx || {};
  const tune = (kind, sizeMul, growMul) => {
    for (let i = 0; i < PARTS.count; i++) {
      if (PARTS.kind[i] !== kind) continue;
      PARTS.sx[i] *= sizeMul; PARTS.sy[i] *= sizeMul;
      PARTS.gx[i] *= growMul; PARTS.gy[i] *= growMul;
    }
  };
  if (id === 'fx.crash.player-wreck') {
    tune(3, 0.40, 1); tune(2, 0.50, 0.28);
    f.glitch = Math.min(f.glitch, 0.16); f.flash = Math.min(f.flash, 0.12);
    f.chroma = Math.min(f.chroma, 0.34); f.shake = Math.min(f.shake, 0.32); f.camKick = Math.min(f.camKick, 0.22);
  } else if (id === 'fx.combat.parry') {
    tune(3, 0.62, 1); tune(2, 0.55, 0.26);
    f.flash = Math.min(f.flash, 0.12); f.chroma = Math.min(f.chroma, 0.34);
  } else if (id === 'fx.shield.break') {
    tune(3, 0.42, 1); tune(2, 0.35, 0.10);
    f.flash = Math.min(f.flash, 0.08); f.chroma = Math.min(f.chroma, 0.20);
  }
}

function _ptFlare(p) {
  if (typeof fxFlare !== 'function') return;
  const x = centerX(p.z) - p.lat;
  const y = roadY(p.z, p.lat) + 1.55;
  const z = p.z + 1.3;
  fxFlare(x, y, z, 0.95, [0.58, 0.9, 1.0], 0.95, 0.34, { kind: 3, rot: 0.4, rotVel: 2.6, endScale: 0.35 });
  fxFlare(x - 0.35, y + 0.15, z - 0.2, 0.55, [0.85, 0.95, 1.0], 0.85, 0.28, { kind: 3, rot: 1.3, rotVel: -3.1, endScale: 0.3 });
  fxFlare(x + 0.4, y - 0.1, z, 0.45, [0.35, 0.75, 1.0], 0.8, 0.26, { kind: 3, rot: 2.2, rotVel: 3.6, endScale: 0.3 });
}

const PREVIEW_UI_KEEPALIVE = /^(ui\.hud\.combo-|ui\.hud\.near-gain-|ui\.wardrobe\.fx-fire)/;
// Preview-only capture holds: discrete hit/shield effects freeze at their peak
// instead of decaying away before the screenshot; continuous emitters keep a
// fixed pose clock so a control frame (emitters muted) differs only by the FX.
const PREVIEW_HOLD_FX = /^(fx\.combat\.parry|fx\.combat\.block|fx\.combat\.hurt|fx\.crash\.player-wreck|fx\.shield\.break)$/;
// Per-target freeze ages: crash holds very early so the wreck/sparks stay
// legible; parry advances far enough for the cyan slash fan to fan out;
// shield.break opens into a right-edge shard burst without the giant ring.
const PREVIEW_HOLD_ADV = {
  'fx.crash.player-wreck': 0.022,
  'fx.combat.parry': 0.045,
  'fx.shield.break': 0.075,
};
const PREVIEW_FX_FREEZE_TIME = /^(fx\.ai\.exhaust-glow|fx\.emitter\.flare|fx\.particle\.streamline-ribbon|fx\.streamline\.ribbons)$/;

// Real runtime trigger hooks for the 22 previously image-only catalog entries.
// Each branch drives the genuine gameplay / HUD / wardrobe code paths with real
// state instead of painting a static placeholder; preview-only and unused during
// normal play.
function previewTrigger(action) {
  const p = G && G.player;
  if (!p) return false;
  const id = String(action || '');

  if (id === 'fx.ai.exhaust-glow') {
    const ai = _ptAi(); if (!ai) return false;
    _ptResetPlayer(); p.speed = 48; p.alive = true;
    _ptResetAi(ai);
    ai.z = p.z + 0.6; ai.lat = Math.max(-5.8, Math.min(5.8, p.lat + 2.4));
    ai.speed = 46; ai.boss = false;
    ai.nitroT = 4; ai.nitroCd = 0; ai.nitroKind = 'nitro'; ai.boosting = true;
    PREVIEW._previewAi = ai;
    if (typeof emitAIBikeGlow === 'function') emitAIBikeGlow(ai, 0.18);
    return true;
  }
  if (id === 'fx.combat.parry' || id === 'fx.combat.block' || id === 'fx.combat.hurt') {
    const ai = _ptAi(); if (!ai) return false;
    _ptResetPlayer();
    _ptResetAi(ai);
    ai.z = p.z + 2.4; ai.lat = Math.max(-5.8, Math.min(5.8, p.lat - 1.6));
    const def = (typeof ATTACK_DEFS !== 'undefined' && ATTACK_DEFS && ATTACK_DEFS.jab) ? ATTACK_DEFS.jab : null;
    if (!def || !def.hits || !def.hits.length) return false;
    if (id === 'fx.combat.parry') { p.blocking = true; p.guard = p.guardMax || 100; p.blockT = 0.1; p.parryLock = 0; }
    else if (id === 'fx.combat.block') { p.blocking = true; p.guard = p.guardMax || 100; p.blockT = 0.45; p.parryLock = 0; }
    else { p.blocking = false; p.guard = 0; p.blockT = 0; p.parryLock = 0; }
    if (typeof damageHuman !== 'function') return false;
    damageHuman(p, def, ai, def.hits[0], 1);
    _previewTuneFx(id);
    return true;
  }
  if (id === 'fx.crash.player-wreck') {
    _ptResetPlayer();
    p.speed = 30;
    if (Array.isArray(G.wrecks)) G.wrecks.length = 0;
    if (typeof playerCrash !== 'function') return false;
    // Preview-only deterministic seed around spawnWreck()/particle emission so
    // control and retrigger frames show the same wreck pose and spark pattern.
    const rng0 = Math.random; let seed = 0x51f15e1d >>> 0;
    Math.random = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
    try { playerCrash(p, '撞上护栏', false); } finally { Math.random = rng0; }
    _previewTuneFx(id);
    return true;
  }
  if (id === 'fx.shield.break') {
    _ptResetPlayer(); p.shieldT = 1;
    // Break at the rider's right shield rim (screen right) so the shard burst
    // reads as a rim break rather than another centred shock ring.
    const x = centerX(p.z) - p.lat - 1.45, y = roadY(p.z, p.lat) + 1.3, z = p.z + 0.35;
    if (typeof breakShield !== 'function') return false;
    breakShield(p, '抵挡敌方攻击', x, y, z);
    _previewTuneFx(id);
    return true;
  }
  if (id === 'fx.emitter.flare') {
    _ptResetPlayer(); p.speed = 55;
    _ptFlare(p);
    return true;
  }
  if (id === 'fx.particle.streamline-ribbon' || id === 'fx.streamline.ribbons') {
    _ptResetPlayer(); p.speed = 63; p.drafting = true; p.draftT = 1.35; p.draftCharge = 1;
    if (id === 'fx.streamline.ribbons') {
      const ai = _ptAi();
      if (ai) { _ptResetAi(ai); ai.z = p.z + 11; ai.lat = p.lat; ai.speed = 49; }
    }
    if (typeof fxStreamlineAt !== 'function') return false;
    fxStreamlineAt(p);
    return true;
  }
  if (id === 'ui.hud.combo-pulse' || id === 'ui.hud.combo-bump') {
    p.combo = Math.max(3, p.combo || 0); p.comboTime = 3.2;
    if (typeof uiUpdateHUD === 'function') uiUpdateHUD();
    if (typeof uiPulseCombo === 'function') uiPulseCombo();
    return true;
  }
  if (id === 'ui.hud.near-gain-pulse' || id === 'ui.hud.near-gain-flash') {
    p.nitro = Math.max(p.nitro || 0, (p.nitroMax || 100) * 0.72);
    p.overdrive = Math.max(p.overdrive || 0, 62);
    if (typeof uiUpdateHUD === 'function') uiUpdateHUD();
    if (typeof uiPulseNearGain === 'function') uiPulseNearGain(true, true);
    return true;
  }
  if (id === 'ui.hud.item-slot-ram' || id === 'ui.hud.item-slot-emp') {
    p.itemSlot = id.endsWith('ram') ? 'ram' : 'emp';
    if (typeof uiUpdateHUD === 'function') uiUpdateHUD();
    return true;
  }
  if (id === 'ui.hud.progress-down') {
    const ai = _ptAi(); if (!ai) return false;
    _ptResetAi(ai);
    ai.z = Math.min(FINISH_Z - 120, Math.max(p.z + 40, FINISH_Z * 0.58));
    if (typeof knockOffAI === 'function') knockOffAI(ai, '撞击路障', 1, false);
    else { ai.alive = false; ai.crashTimer = 2.4; }
    if (typeof uiUpdateHUD === 'function') uiUpdateHUD();
    return true;
  }
  if (id === 'ui.world.windup-alert' || id === 'ui.hud.threat-arrow') {
    const ai = _ptAi(); if (!ai) return false;
    _ptResetAi(ai);
    ai.z = p.z + 8.5; ai.lat = Math.max(-5.8, Math.min(5.8, p.lat + 2.2));
    ai.speed = 40;
    if (typeof setAIAttack !== 'function') return false;
    setAIAttack(ai, id === 'ui.world.windup-alert' ? 'pipe' : 'jab', p);
    if (typeof uiUpdateHUD === 'function') uiUpdateHUD();
    return true;
  }
  if (id === 'ui.radio.off-screen-callout') {
    const ai = _ptAi(); if (!ai) return false;
    _ptResetAi(ai);
    ai.z = p.z + 78; ai.lat = Math.max(-5.8, Math.min(5.8, p.lat - 2.4)); ai.speed = 36;
    if (typeof setAIBubble !== 'function') return false;
    setAIBubble(ai, '别挡我的路！', 'angry', 5.0, true, false);
    if (typeof uiUpdateHUD === 'function') uiUpdateHUD();
    return true;
  }
  if (id === 'ui.world.speech-bubble') {
    const ai = _ptAi(); if (!ai) return false;
    _ptResetAi(ai);
    ai.z = p.z + 9.0; ai.lat = Math.max(-5.8, Math.min(5.8, p.lat + 1.5)); ai.speed = 40;
    if (typeof setAIBubble !== 'function') return false;
    setAIBubble(ai, '这就送你上墙！', 'angry', 5.0, true, false);
    if (typeof uiUpdateHUD === 'function') uiUpdateHUD();
    return true;
  }
  if (id === 'ui.wardrobe.fx-fire') {
    if (typeof UI === 'undefined' || !UI) return false;
    if (!UI.wardrobeOpen && typeof uiOpenWardrobe === 'function') uiOpenWardrobe('cos');
    const bar = $id('wd-fx-bar');
    const btn = bar && bar.querySelector('.wd-fx-btn');
    if (!btn) return false;
    btn.click();
    return true;
  }
  if (id === 'fx.overdrive.activation') {
    _ptResetPlayer(); p.speed = 55; p.alive = true;
    p.overdriveT = 0; p.overdrive = 0; p.boosting = false; p._wasBoost = false;
    if (typeof activateOverdrive !== 'function') return false;
    activateOverdrive(p);
    _previewTuneFx(id);
    return true;
  }
  if (id === 'fx.particle.star-flare') {
    _ptResetPlayer();
    if (typeof fxGlow !== 'function') return false;
    const cx = centerX(p.z) - p.lat, cy = roadY(p.z, p.lat);
    const accent = (p.palette && p.palette.accent) || [1.0, 0.62, 0.22];
    for (let i = 0; i < 8; i++) {
      const a = i * 0.785 + 0.3;
      fxGlow(cx + Math.cos(a) * 1.4, cy + 0.45 + (i % 4) * 0.34, p.z + Math.sin(a) * 1.5, 0.55, accent, 0.85, 0.55, { kind: 3, vy: 0.6, rotVel: 1, endScale: 0.3 });
    }
    return true;
  }
  if (id === 'fx.firework.celebration') {
    if (typeof spawnFirework !== 'function') return false;
    const slots = [[16, -7, 11], [27, 8, 15], [10, 6, 13], [38, -5, 18]];
    for (const s of slots) spawnFirework(p.z + s[0], p.lat + s[1], s[2], 1.2);
    return true;
  }
  if (id === 'fx.particle.shock-ring') {
    _ptResetPlayer(); p.speed = 46;
    if (typeof fxPurpleLightningAt !== 'function') return false;
    fxPurpleLightningAt(p.z + 12, p.lat);
    return true;
  }
  if (id === 'ui.wardrobe.cheat-pulse') {
    if (typeof achActivateCheatUnlockAll === 'function') achActivateCheatUnlockAll();
    if (typeof UI !== 'undefined' && UI && (!UI.wardrobeOpen || UI.wdTab !== 'ach')) {
      if (typeof uiOpenWardrobe === 'function') uiOpenWardrobe('ach');
    } else if (typeof uiRefreshWardrobe === 'function') {
      uiRefreshWardrobe();
    }
    const summary = $id('wd-ach-summary');
    return !!(summary && summary.querySelector('.wd-cheat-badge'));
  }
  return false;
}

function previewRetriggerStage(stage) {
  const id = (stage && (stage.target || stage.id)) || PREVIEW.target || '';
  if (PREVIEW.layer !== 'ui') return previewStageState();
  if (PREVIEW_UI_KEEPALIVE.test(id) || id === 'ui.radio.off-screen-callout' || id === 'ui.world.speech-bubble' || id === 'ui.world.windup-alert' || id === 'ui.hud.thumb-arrow' || id === 'ui.hud.threat-arrow' || id === 'ui.hud.item-slot-ram' || id === 'ui.hud.item-slot-emp' || id === 'ui.hud.progress-down' || id === 'ui.wardrobe.cheat-pulse') {
    previewTrigger(id);
    if (id === 'ui.wardrobe.fx-fire') {
      const sel = stage && stage.targetSelector ? stage.targetSelector : null;
      if (sel) { try { for (const el of document.querySelectorAll(sel)) { if (!el || !el.style) continue; el.style.animation = 'none'; void el.offsetWidth; el.style.animation = ''; } } catch (e) { /* ignore */ } }
    }
    return previewStageState();
  }
  const restartSel = (sel) => {
    if (!sel) return;
    let els = [];
    try { els = Array.from(document.querySelectorAll(sel)); } catch (e) { els = []; }
    for (const el of els) {
      if (!el || !el.style) continue;
      el.style.animation = 'none'; void el.offsetWidth; el.style.animation = '';
    }
  };
  if (id === 'ui.banner.show' || id === 'ui.banner.line-grow') {
    if (typeof uiBanner === 'function') uiBanner('霓虹街市', '预览循环', 'sector', 1, 'NEON');
    return previewStageState();
  }
  if (id.startsWith('ui.feed.')) {
    const f = $id('feed'); if (f) f.innerHTML = '';
    if (typeof addFeed === 'function') addFeed('预览循环', 'info');
    return previewStageState();
  }
  if (id.startsWith('ui.pop.')) {
    const wu = $id('world-ui'); if (wu) for (const el of wu.querySelectorAll('.pop')) el.remove();
    if (typeof worldPop === 'function') {
      const p = G.player;
      worldPop('+100', centerX(p.z) - p.lat, roadY(p.z, p.lat) + 2.0, p.z + 0.5, 'hit');
    }
    return previewStageState();
  }
  if (id.startsWith('ui.achievement.toast')) {
    if (typeof uiClearAchToasts === 'function') uiClearAchToasts();
    if (typeof achReset === 'function') achReset();
    if (typeof achUnlock === 'function') achUnlock('first_run');
    return previewStageState();
  }
  if (id === 'ui.wardrobe.dot-pulse') {
    if (typeof uiClearAchToasts === 'function') uiClearAchToasts();
    if (typeof achReset === 'function') achReset();
    if (typeof achUnlock === 'function') achUnlock('first_run');
    restartSel('#wardrobe-dot');
    return previewStageState();
  }
  if (id.startsWith('ui.countdown.')) {
    G.state = 'countdown'; G.countdownT = 0;
    if (typeof uiEnterCountdown === 'function') uiEnterCountdown();
    if (typeof uiSetCountdown === 'function') uiSetCountdown('3', '引擎点火');
    return previewStageState();
  }
  if (id.startsWith('ui.finish.')) {
    G.finishT = 0;
    if (typeof uiEnterFinish === 'function') uiEnterFinish(1, G.raceTime || 12.34);
    return previewStageState();
  }
  if (id.startsWith('ui.results.')) {
    const v = G.verdict || (typeof computeVerdict === 'function' ? computeVerdict(G.player) : null);
    if (v && typeof uiEnterResults === 'function') uiEnterResults(v);
    return previewStageState();
  }
  if (id.startsWith('ui.wardrobe.')) {
    restartSel(stage && stage.targetSelector ? stage.targetSelector : '#wardrobe-drawer');
    return previewStageState();
  }
  restartSel((stage && stage.targetSelector) || PREVIEW.targetSelector || PREVIEW.contextSelector || 'body');
  return previewStageState();
}

function previewUpdateFlow(dt) {
  const f = G.fx;
  const p = G.player;
  const state = G.state;
  if (!f || !p) return;
  const compare = PREVIEW.layer === 'post' && PREVIEW.postMode === 'compare';
  if (compare) return;
  // deterministic sky preview: poseLocked holds player/camera/time/lightning
  // fixed after recipe previewPose so live key-hold timing cannot drift shots.
  if (PREVIEW.poseLocked && PREVIEW.layer === 'env') {
    if ((PREVIEW.components || []).includes('lightning') && f.lightning < 0.65) f.lightning = 0.65;
    return;
  }
  const tgt0 = PREVIEW.target || '';
  // Frozen discrete hit/shield FX advance a short fixed window after each
  // trigger (so particles spread off the muzzle at their visual peak), then
  // hold that frame for the whole capture window (no further decay/re-emit).
  if (PREVIEW.simFrozen && PREVIEW.layer === 'fx' && PREVIEW_HOLD_FX.test(tgt0)) {
    const adv = PREVIEW._holdAdv || 0;
    const holdAdvMax = PREVIEW_HOLD_ADV[tgt0] || 0.05;
    if (adv >= holdAdvMax) return;
    dt = Math.min(dt, holdAdvMax - adv);
    PREVIEW._holdAdv = adv + dt;
  }
  if (!(PREVIEW.simFrozen && PREVIEW.layer === 'fx' && PREVIEW_FX_FREEZE_TIME.test(tgt0))) G.time += dt;
  // Visual clock: mirrors hitstop/slow-mo so particle decay and the combat point-light
  // envelope share one timescale and hitstop never stretches the impact animation.
  const visDt = dt * (f.hitStop > 0 ? 0.15 : (f.slowMo > 0 ? 0.36 : 1));
  if (PREVIEW.layer === 'post' && PREVIEW.postMode !== 'compare') {
    const loop = Math.max(300, PREVIEW.pulseLoopMs || 2000);
    PREVIEW.pulseT = (PREVIEW.pulseT + dt * 1000 / loop) % 1;
  }
  // deterministic visual-only decay; never touches gameplay state
  f.shake *= Math.exp(-dt * 3.0);
  f.shakeDx = (f.shakeDx || 0) * Math.exp(-dt * 3.0);
  f.shakeDy = (f.shakeDy || 0) * Math.exp(-dt * 3.0);
  _decayFxLights(visDt);
  f.hitFlash *= Math.exp(-dt * 4.2);
  f.flash *= Math.exp(-dt * 5.0);
  f.glitch *= Math.exp(-dt * 4.2);
  f.chroma *= Math.exp(-dt * 4.4);
  f.camKick = Math.max(0, f.camKick - dt * 3.8);
  f.damageFlash = Math.max(0, f.damageFlash - dt * 3.4);
  if (f.hitStop > 0) f.hitStop = Math.max(0, f.hitStop - dt);
  if (f.slowMo > 0) f.slowMo = Math.max(0, f.slowMo - dt);
  f.lightning *= Math.exp(-dt * 3.0);
  if (f.lightning < 1e-4) f.lightning = 0;
  f.boostVis *= Math.exp(-dt * 6.0);
  f.overdriveFlash *= Math.exp(-dt * 4.0);
  if (Math.abs(f.boostVis) < 1e-4) f.boostVis = 0;
  if (Math.abs(f.overdriveFlash) < 1e-4) f.overdriveFlash = 0;
  if (Math.abs(f.shake) < 1e-4) f.shake = 0;
  if (Math.abs(f.hitFlash) < 1e-4) f.hitFlash = 0;
  if (Math.abs(f.flash) < 1e-4) f.flash = 0;
  if (Math.abs(f.glitch) < 1e-4) f.glitch = 0;
  if (Math.abs(f.chroma) < 1e-4) f.chroma = 0;
  if (PREVIEW.layer === 'env' && (PREVIEW.components || []).includes('lightning')) f.lightning = Math.max(f.lightning, 0.65);
  f.letterbox = damp(f.letterbox, (state === 'finish' || state === 'results') ? 1 : 0, 4.5, dt);
  if (PREVIEW.layer === 'fx' || PREVIEW.layer === 'cosmetic') {
    const tgt = PREVIEW.target || '';
    if (p.attackAnim) {
      p.attackAnim.t += dt;
      if (typeof _attackPhaseOfAnim === 'function') p.attackAnim.phase = _attackPhaseOfAnim(p.attackAnim);
      if (p.attackAnim.t >= p.attackAnim.dur) p.attackAnim = null;
    }
    if (p._previewBoostT > 0) p._previewBoostT = Math.max(0, p._previewBoostT - dt);
    if (p._previewAuraT > 0) p._previewAuraT = Math.max(0, p._previewAuraT - dt);
    if (/^(cos\.boost\.|fx\.nitro\.flame-plume|fx\.particle\.flame-blob)/.test(tgt)) p._previewBoostT = Math.max(p._previewBoostT, 0.8);
    if (/^(cos\.aura\.|fx\.particle\.shard-diamond)/.test(tgt)) p._previewAuraT = Math.max(p._previewAuraT, 0.8);
    const emitOn = PREVIEW.emittersOn !== false;
    if (emitOn && p.alive) emitRiderFX(p, dt, true);
    if (emitOn && tgt === 'fx.ai.exhaust-glow') {
      const ai = PREVIEW._previewAi || _ptAi();
      if (ai && ai.alive && !ai.finished) {
        if (!ai.boosting) { ai.nitroT = 4; ai.nitroKind = 'nitro'; ai.boosting = true; }
        // Preview-only 3x emitter throughput so the real cyan exhaust stream
        // reads densely at the frozen capture pose (same emitter/spec/anchor).
        if (typeof emitAIBikeGlow === 'function') emitAIBikeGlow(ai, dt * 3);
      }
    } else if (emitOn && tgt === 'fx.emitter.flare') {
      PREVIEW._emitT = (PREVIEW._emitT || 0) + dt;
      if (PREVIEW._emitT >= 0.085) { PREVIEW._emitT = 0; _ptFlare(p); }
    } else if (emitOn && (tgt === 'fx.particle.streamline-ribbon' || tgt === 'fx.streamline.ribbons')) {
      PREVIEW._emitT = (PREVIEW._emitT || 0) + dt;
      if (PREVIEW._emitT >= 0.12) { PREVIEW._emitT = 0; if (typeof fxStreamlineAt === 'function') fxStreamlineAt(p); }
    } else if (emitOn && tgt === 'fx.particle.star-flare') {
      // Title updateFlow pauses while the preview sim is frozen; keep the real
      // parked-bike fxGlow emitter running at the on-screen title orbit so the
      // hold frame shows persistent sparks around the bike.
      PREVIEW._titleFxT = (PREVIEW._titleFxT || 0) + dt;
      if (PREVIEW._titleFxT >= 0.1) {
        PREVIEW._titleFxT = 0;
        if (typeof fxGlow === 'function') {
          const cx = centerX(p.z) - p.lat, cy = roadY(p.z, p.lat);
          const accent = (p.palette && p.palette.accent) || [1.0, 0.62, 0.22];
          for (let i = 0; i < 2; i++) {
            const a = Math.random() * Math.PI * 2;
            fxGlow(cx + Math.cos(a) * 1.4, cy + 0.3 + Math.random() * 1.6, p.z + Math.sin(a) * 1.5, 0.55, accent, 0.85, 0.55, { kind: 3, vy: 0.6, rotVel: 1, endScale: 0.3 });
          }
        }
      }
    } else if (emitOn && tgt === 'fx.firework.celebration' && (state === 'finish' || state === 'results')) {
      // updateFinish spawns fireworks far around the racer and pauses while the
      // sim is frozen; anchor the same real spawnFirework bursts inside the
      // finish-camera framing so the celebration stays readable during the hold.
      PREVIEW._fwT = (PREVIEW._fwT || 0) - dt;
      if (PREVIEW._fwT <= 0) {
        PREVIEW._fwT = 0.11;
        const slots = [[16, -7, 11], [27, 8, 15], [10, 6, 13], [38, -5, 18]];
        const s = slots[(PREVIEW._fwIdx = (PREVIEW._fwIdx || 0) + 1) % slots.length];
        if (typeof spawnFirework === 'function') spawnFirework(p.z + s[0], p.lat + s[1], s[2], 1.2);
      }
    }
  }
  if (PREVIEW.layer === 'ui') {
    const tgt = PREVIEW.target || '';
    if (PREVIEW_UI_KEEPALIVE.test(tgt)) {
      PREVIEW._keepT = (PREVIEW._keepT || 0) + dt;
      if (PREVIEW._keepT >= 0.26) { PREVIEW._keepT = 0; previewTrigger(tgt); }
    }
  }
  updateParticles(visDt);
}

function previewPostParams() {
  const f = G.fx || {};
  const p = G.player || {};
  const state = G.state;
  const speedNorm = clamp((p.speed || 0) / 63, 0, 1.35);
  const inRun = state === 'race' || state === 'finish' || state === 'results';
  const target = String(PREVIEW.target || '').replace(/^post\./, '');
  const compare = PREVIEW.layer === 'post' && PREVIEW.postMode === 'compare';
  const env = compare ? 0 : previewPulseEnv(PREVIEW.pulseT);
  const post = {
    time: G.time || 0,
    speed: inRun || state === 'countdown' ? speedNorm : 0.22,
    boost: clamp((f.boostVis || 0) + (f.overdriveFlash || 0) * 0.25, 0, 1.25),
    hit: clamp((f.hitFlash || 0) + (f.hitStop > 0 ? 0.06 : 0), 0, 1.0),
    flash: clamp((f.flash || 0) * 0.4, 0, 0.85),
    damage: clamp((f.damageFlash || 0) * 0.9, 0, 0.9),
    glitch: clamp((f.glitch || 0) * 0.85, 0, 0.85),
    letterbox: f.letterbox || 0,
    slowMo: f.slowVis || 0,
    chroma: clamp((f.chroma || 0) * 0.8, 0, 0.95),
    exposure: 0.95,
    fade: f.fade || 0,
    bloomThreshold: 1.08,
    streakBoost: clamp((f.boostVis || 0) * 0.42 + (f.overdriveFlash || 0) * 0.24, 0, 0.9),
    previewCompare: compare,
    previewSplit: 0.5,
  };
  if (PREVIEW.layer === 'post') {
    switch (target) {
      case 'bloom':
        post.bloomAmt = 0.52 + 1.55 * env;
        post.bloomThreshold = 1.08 - 0.45 * env;
        break;
      case 'streak':
        post.streakBoost = Math.max(post.streakBoost, 0.18 + 0.55 * env);
        post.streakAmt = 0.22 + 0.9 * env;
        break;
      case 'motion-blur':
        post.speed = Math.max(post.speed, 0.55 + 0.55 * env);
        post.boost = Math.max(post.boost, 0.18 + 0.35 * env);
        break;
      case 'speed-lines':
        post.speed = Math.max(post.speed, 0.3);
        post.boost = Math.max(post.boost, 0.42 + 0.85 * env);
        break;
      case 'aces-grade':
        post.exposure = 0.95 + 0.38 * env;
        post.satAmt = 1.16 + 0.5 * env;
        break;
      case 'vignette':
        post.vignetteAmt = 0.5 + 1.15 * env;
        break;
      case 'grain-scanlines':
        post.grainAmt = 0.04 + 0.24 * env;
        break;
      case 'letterbox':
        post.letterbox = Math.max(post.letterbox || 0, 0.32 + 0.9 * env);
        break;
      case 'chromatic-aberration':
        post.chroma = Math.max(post.chroma, 0.12 + 1.05 * env);
        break;
      case 'glitch-slices':
        post.glitch = Math.max(post.glitch, 0.08 + 0.78 * env);
        break;
      case 'damage-edge':
        post.damage = Math.max(post.damage, 0.10 + 1.0 * env);
        break;
      case 'slowmo-grade':
        post.slowMo = Math.max(post.slowMo, 0.10 + 0.95 * env);
        break;
      case 'hit-flash':
        post.hit = Math.max(post.hit, 0.12 + 0.85 * env);
        post.flash = Math.max(post.flash, 0.14 + 0.42 * env);
        break;
      case 'camera-shake':
        post.previewShake = (0.004 + 0.028 * env) * (0.35 + 0.65 * Math.sin((G.time || 0) * 73.0));
        break;
      case 'fov-kick':
        post.previewFovKick = 0.65 + 1.2 * env;
        break;
      default:
        break;
    }
  }
  return post;
}

// ---------------------------------------------------------------------------
// Debug / test hooks
// ---------------------------------------------------------------------------
let _pvProbeA = null, _pvProbeB = null;
function previewEnvProbeDiff(a, b, w, h, pixelDelta) {
  const n = w * h;
  let changed = 0, minX = w, minY = h, maxX = -1, maxY = -1, maxDelta = 0;
  let sumAbs = 0, controlSum = 0, controlMax = 0, enabledSum = 0;
  for (let i = 0, j = 0; i < n; i++, j += 4) {
    const dr = Math.abs(a[j] - b[j]);
    const dg = Math.abs(a[j + 1] - b[j + 1]);
    const db = Math.abs(a[j + 2] - b[j + 2]);
    const d = Math.max(dr, dg, db);
    if (d > maxDelta) maxDelta = d;
    sumAbs += d;
    const cl = (b[j] + b[j + 1] + b[j + 2]) / 3;
    controlSum += cl; if (cl > controlMax) controlMax = cl;
    enabledSum += (a[j] + a[j + 1] + a[j + 2]) / 3;
    if (d > pixelDelta) {
      changed++;
      const x = i % w, y = (i - x) / w;
      if (x < minX) minX = x; if (x > maxX) maxX = x;
      if (y < minY) minY = y; if (y > maxY) maxY = y;
    }
  }
  return {
    changedPixels: changed,
    diffPct: +(changed / n * 100).toFixed(4),
    bbox: changed ? { x: minX, y: h - 1 - maxY, w: maxX - minX + 1, h: maxY - minY + 1 } : { x: 0, y: 0, w: 0, h: 0 },
    maxDelta,
    meanDeltaAll: +(sumAbs / n).toFixed(3),
    controlMean: +(controlSum / n).toFixed(2),
    controlMax: +controlMax.toFixed(1),
    enabledMean: +(enabledSum / n).toFixed(2),
  };
}

function previewEnvBodyProbe(rgba, w, h, cfg) {
  const c = cfg && typeof cfg === 'object' ? cfg : {};
  const threshold = Number.isFinite(c.lumaThreshold) ? c.lumaThreshold : 150;
  const minBrightPixels = Number.isFinite(c.minBrightPixels) ? c.minBrightPixels : 800;
  const minWidth = Number.isFinite(c.minWidth) ? c.minWidth : 24;
  const minHeight = Number.isFinite(c.minHeight) ? c.minHeight : 24;
  const requiredMargin = Number.isFinite(c.requiredMargin) ? c.requiredMargin : 4;
  const minComponentPixels = Number.isFinite(c.minComponentPixels) ? c.minComponentPixels : (c.kind === 'brightDisc' ? minBrightPixels : 0);
  const n = w * h;
  const mask = new Uint8Array(n);
  let bright = 0, maxLuma = 0, minX = w, minY = h, maxX = -1, maxY = -1;
  for (let i = 0, j = 0; i < n; i++, j += 4) {
    const l = 0.2126 * rgba[j] + 0.7152 * rgba[j + 1] + 0.0722 * rgba[j + 2];
    if (l > maxLuma) maxLuma = l;
    if (l >= threshold) {
      mask[i] = 1; bright++;
      const x = i % w, y = (i - x) / w;
      if (x < minX) minX = x; if (x > maxX) maxX = x;
      if (y < minY) minY = y; if (y > maxY) maxY = y;
    }
  }
  let largest = 0, largestMinX = 0, largestMaxX = -1, largestMinY = 0, largestMaxY = -1, componentCount = 0;
  const seen = new Uint8Array(n);
  const stack = [];
  for (let i = 0; i < n; i++) {
    if (!mask[i] || seen[i]) continue;
    componentCount++;
    let count = 0, cMinX = w, cMaxX = -1, cMinY = h, cMaxY = -1;
    stack.length = 0; stack.push(i); seen[i] = 1;
    while (stack.length) {
      const q = stack.pop();
      const x = q % w, y = (q - x) / w;
      count++;
      if (x < cMinX) cMinX = x; if (x > cMaxX) cMaxX = x;
      if (y < cMinY) cMinY = y; if (y > cMaxY) cMaxY = y;
      for (let k = 0; k < 4; k++) {
        const nx = x + (k === 0 ? 1 : k === 1 ? -1 : 0);
        const ny = y + (k === 2 ? 1 : k === 3 ? -1 : 0);
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const j = ny * w + nx;
        if (mask[j] && !seen[j]) { seen[j] = 1; stack.push(j); }
      }
    }
    if (count > largest) { largest = count; largestMinX = cMinX; largestMaxX = cMaxX; largestMinY = cMinY; largestMaxY = cMaxY; }
  }
  const hasBox = bright > 0;
  const bbox = hasBox ? { x: minX, y: h - 1 - maxY, w: maxX - minX + 1, h: maxY - minY + 1 } : { x: 0, y: 0, w: 0, h: 0 };
  const margin = hasBox ? { left: bbox.x, top: bbox.y, right: w - (bbox.x + bbox.w), bottom: h - (bbox.y + bbox.h) } : { left: 0, top: 0, right: 0, bottom: 0 };
  const sizeOk = hasBox && bbox.w >= minWidth && bbox.h >= minHeight;
  const countOk = bright >= minBrightPixels && largest >= minComponentPixels;
  const marginOk = !hasBox ? false : margin.left >= requiredMargin && margin.top >= requiredMargin && margin.right >= requiredMargin && margin.bottom >= requiredMargin;
  const pass = hasBox && countOk && sizeOk && marginOk;
  const reason = pass ? 'body region visible'
    : !hasBox ? 'no body pixels above luma threshold'
      : !countOk ? `body pixels/components below threshold (bright=${bright}, largest=${largest})`
        : !sizeOk ? `body bbox too small (${bbox.w}x${bbox.h})`
          : 'body bbox violates required edge margin';
  return {
    kind: c.kind || 'brightDisc', lumaThreshold: threshold, brightPixels: bright, crescentPixels: bright,
    maxLuma: +maxLuma.toFixed(1), bbox, largestComponentPixels: largest,
    largestComponentBbox: largest > 0 ? { x: largestMinX, y: h - 1 - largestMaxY, w: largestMaxX - largestMinX + 1, h: largestMaxY - largestMinY + 1 } : { x: 0, y: 0, w: 0, h: 0 },
    componentCount, margin, minBrightPixels, minWidth, minHeight, requiredMargin, minComponentPixels,
    pass, reason,
  };
}

function previewEnvTargetProbes(probes) {
  if (!PREVIEW.enabled || PREVIEW.layer !== 'env') throw new Error('previewEnvTargetProbes requires active env preview stage');
  if (!Array.isArray(probes) || probes.length === 0) throw new Error('previewEnvTargetProbes requires non-empty probes');
  const gl = R.gl, w = R.dw, h = R.dh;
  if (!_pvProbeA || _pvProbeA.length !== w * h * 4) _pvProbeA = new Uint8Array(w * h * 4);
  if (!_pvProbeB || _pvProbeB.length !== w * h * 4) _pvProbeB = new Uint8Array(w * h * 4);
  const results = [];
  try {
    for (const probe of probes) {
      if (!probe || typeof probe !== 'object') throw new Error('invalid env probe');
      const pixelDelta = Number.isFinite(probe.pixelDelta) ? probe.pixelDelta : 8;
      const minChangedPixels = Number.isFinite(probe.minChangedPixels) ? probe.minChangedPixels : 100;
      const minDiffPct = Number.isFinite(probe.minDiffPct) ? probe.minDiffPct : 0.02;
      PREVIEW.probeDisabled = [];
      renderFrame(0, performance.now());
      renderFrame(0, performance.now());
      gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, _pvProbeA);
      PREVIEW.probeDisabled = Array.isArray(probe.disabledComponents) ? probe.disabledComponents.slice() : [];
      renderFrame(0, performance.now());
      renderFrame(0, performance.now());
      gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, _pvProbeB);
      const diff = previewEnvProbeDiff(_pvProbeA, _pvProbeB, w, h, pixelDelta);
      const diffPass = diff.changedPixels >= minChangedPixels && diff.diffPct >= minDiffPct;
      const body = probe.bodyProbe && typeof probe.bodyProbe === 'object' ? previewEnvBodyProbe(_pvProbeA, w, h, probe.bodyProbe) : null;
      const pass = diffPass && (!body || body.pass);
      const reason = pass ? 'target pixels changed'
        : !diffPass ? 'target pixels not detected'
          : 'target body not visible: ' + body.reason;
      results.push({ ...probe, pixelDelta, minChangedPixels, minDiffPct, ...diff, body, bodyPass: body ? body.pass : null, targetRegionPass: body ? body.pass : true, crescentPixels: body ? body.brightPixels : undefined, bodyBbox: body ? body.bbox : undefined, pass, reason });
    }
  } finally {
    PREVIEW.probeDisabled = [];
    renderFrame(0, performance.now());
    renderFrame(0, performance.now());
  }
  const first = results[0] || {};
  return {
    version: 1,
    algorithm: 'disabled-component-control-diff-v1',
    width: w, height: h,
    threshold: { pixelDelta: first.pixelDelta, minChangedPixels: first.minChangedPixels, minDiffPct: first.minDiffPct },
    probes: results,
    pass: results.length > 0 && results.every(r => r.pass),
  };
}

function exposeDebug() {
  const dbg = window.__game = {
    G, MP, R, CAM, INPUT, AUDIO, SFX, WORLD, PARTS, uiUpdateHUD,
    ACH, COSMETICS, COSMETIC_SLOTS, COSMETIC_SETS, ACH_DEFS,
    mapInfo() {
      const m = currentMap();
      return { id: m.id, name: m.name, length: m.length, sectors: m.sectors.slice(), districts: DISTRICTS.map(d => d.name), roster: G.ais.map(a => a.name), traffic: G.traffic.length, hazards: G.hazards.length, pickups: G.pickups.length, best: G.best ? { grade: G.best.grade, score: G.best.score, title: G.best.title } : null };
    },
    start(bike) {
      if (bike !== undefined) selectBike(bike, true);
      SFX.init(); SFX.setMusicMode('race');
      startRace();
    },
    skipCountdown() {
      if (G.state === 'countdown') {
        G.state = 'race'; G.raceTime = 0; G.player.invuln = 1.1;
        G.player.speed = 20;
        for (const ai of G.ais) ai.speed = ai.speedMax * (0.35 + Math.random() * 0.1);
        const cd = $id('countdown'); if (cd) cd.classList.add('hidden');
        uiShowHud(true);
        uiBanner(DISTRICTS[0].name, DISTRICTS[0].tagline + ' // 第 01 赛段', 'sector', DISTRICTS[0].index, DISTRICTS[0].en);
      }
    },
    warp(z, lat, spread) {
      const p = G.player;
      z = clamp(z, START_Z, FINISH_Z - 25);
      const dz = z - p.z;
      p.z = z; if (lat !== undefined) p.lat = clamp(lat, -6.5, 6.5);
      p.speed = Math.max(p.speed, 45);
      if (spread !== 0) {
        for (const ai of G.ais) { if (ai.alive && !ai.finished) ai.z = Math.max(12, ai.z + dz); }
      }
      G.nextSectorIdx = 0;
      while (G.nextSectorIdx < SECTORS.length && SECTORS[G.nextSectorIdx] <= z - 5) G.nextSectorIdx++;
      if (lat !== undefined) { G.camLat = p.lat; }
      G._skyMix = undefined;
      if (typeof ensureChunkWindow === 'function') ensureChunkWindow(R.gl, z - 80, z + 560);
      return { z: p.z, nextSector: G.nextSectorIdx };
    },
    auto(v) { G.autoPilot = !!v; },
    freeze(v) { G.frozen = !!v; },
    dbgPick(aiIdx, lat, hz) { const ai = G.ais[aiIdx]; return { target: ai.aiTargetLat, safe: pickSafeAILat(ai, lat === undefined ? ai.lat : lat, hz || 63), near: nearestBlockerDz(ai, lat === undefined ? ai.lat : lat, hz || 63) }; },
    dbgTraffic(z) { return G.traffic.filter(c => Math.abs(c.curZ - z) < 30).map(c => ({ z: +c.curZ.toFixed(1), lat: +c.lat.toFixed(2), type: c.def.type, hw: TRAFFIC_DIMS[c.def.type].hw })); },
    sim(seconds) {
      if (G.state === 'countdown') this.skipCountdown();
      if (G.state !== 'race') return { state: G.state };
      _simulating = true;
      const prevMuted = AUDIO.muted;
      AUDIO.muted = true;
      const steps = Math.round(seconds * 60);
      for (let i = 0; i < steps && G.state === 'race'; i++) {
        if (G.autoPilot) autoPilotInput(1 / 60);
        const hs = G.fx.hitStop; if (hs > 0) G.fx.hitStop = 0;
        G.fx.slowMo = 0;
        G.time += 1 / 60;
        updateRace(1 / 60);
        updateParticles(1 / 60);
      }
      AUDIO.muted = prevMuted;
      _simulating = false;
      return { state: G.state, z: G.player.z, speed: G.player.speed, hp: G.player.health, rank: G.rank, drafting: !!G.player.drafting, stats: JSON.parse(JSON.stringify(G.stats)), score: JSON.parse(JSON.stringify(G.score)), verdict: G.verdict ? { grade: G.verdict.grade, score: G.verdict.score, title: G.verdict.title, perf: G.verdict.perf } : null, ais: G.ais.map(a => ({ n: a.name, alive: a.alive, fin: a.finished, z: Math.round(a.z), hp: Math.round(a.health), respawns: a.respawns || 0, summonCount: a.summonCount || 0, boosting: !!a.boosting, nitroKind: a.nitroKind || '', drafting: !!a.drafting, bubbleText: a.bubbleText || '', crashTimer: +(a.crashTimer || 0).toFixed(2), eliminated: !!a.eliminated, bossRecallUsed: !!a.bossRecallUsed, lightningRes: a.lightningRes || 0, lightningSlowT: +(a.lightningSlowT || 0).toFixed(2) })) };
    },
    finishNow() {
      if (G.state === 'countdown') this.skipCountdown();
      if (G.state !== 'race') return G.state;
      const p = G.player;
      p.z = FINISH_Z - 1; p.speed = 55; p.invuln = 99; p.alive = true; p.crashTimer = 0;
      updateRace(0.05);
      return G.state;
    },
    results() { if (G.state === 'finish') enterResults(); return { state: G.state, verdict: G.verdict && { grade: G.verdict.grade, score: G.verdict.score, title: G.verdict.title, difficulty: G.verdict.difficulty, diffBonus: G.verdict.diffBonus, difficultyName: G.verdict.difficultyName } }; },
    setTime(sec) { G.raceTime = sec; },
    setHP(v) { G.player.health = v; },
    setScore(cat, v) { G.score[cat] = v; G.score.total = G.score.combat + G.score.style + G.score.sector + G.score.finish; },
    attack(side) { playerAttack(G.player, side); },
    playerAttack: (rider, side) => playerAttack(rider || G.player, side),
    unlockAch(id, opts) { return (typeof achUnlock === 'function') ? achUnlock(id, opts) : false; },
    unlockAllAch() { return (typeof achDebugUnlockAll === 'function') ? achDebugUnlockAll() : 0; },
    resetAch() { if (typeof achReset === 'function') achReset(); },
    achGetEquipped() { return (typeof achGetEquipped === 'function') ? achGetEquipped() : null; },
    achGetEffectiveLoadout() { return (typeof achGetEffectiveLoadout === 'function') ? achGetEffectiveLoadout() : null; },
    achIsUnlocked(id) { return (typeof achIsUnlocked === 'function') ? achIsUnlocked(id) : false; },
    achIsItemUnlocked(id) { return (typeof achIsItemUnlocked === 'function') ? achIsItemUnlocked(id) : false; },
    achExportJson() { return (typeof achExportJson === 'function') ? achExportJson() : '{}'; },
    achImportJson(text) { return (typeof achImportJson === 'function') ? achImportJson(text) : { ok: false, error: 'unavailable' }; },
    achReset() { if (typeof achReset === 'function') achReset(); },
    achSetPreview(slot, id) { return (typeof achSetPreview === 'function') ? achSetPreview(slot, id) : false; },
    achClearPreview() { if (typeof achClearPreview === 'function') achClearPreview(); },
    achPreviewSet(setId) { return (typeof achPreviewSet === 'function') ? achPreviewSet(setId) : false; },
    achRecordEvent(type, payload) { if (typeof achRecordEvent === 'function') achRecordEvent(type, payload); },
    achSyncRunStats(p) { if (typeof achSyncRunStats === 'function') achSyncRunStats(p || G.player); },
    clearAchToasts() { if (typeof uiClearAchToasts === 'function') uiClearAchToasts(); },
    returnToTitle() { returnToTitle(); },
    equipCosmetic(slot, id) { return (typeof achEquip === 'function') ? achEquip(slot, id) : false; },
    previewSet(setId) { return (typeof achPreviewSet === 'function') ? achPreviewSet(setId) : false; },
    openWardrobe(tab, slot) { return (typeof uiOpenWardrobe === 'function') ? uiOpenWardrobe(tab, slot) : false; },
    closeWardrobe() { return (typeof uiCloseWardrobe === 'function') ? uiCloseWardrobe() : false; },
    previewRiderFx(kind) { if (typeof previewRiderFx === 'function') previewRiderFx(kind); },
    previewFx(kind) { if (typeof previewRiderFx === 'function') previewRiderFx(kind); },
    vl(z) { return { cx: centerX(z), y: roadY(z, 0), elev: baseElev(z) }; },
    // AI pacing / summon / LAN sync inspection hooks used by test-ai-pacing.mjs
    maxSummonsForAI,
    maxRespawnsForAI,
    triggerPurpleLightning,
    findRaceLeader,
    aiAnchorHuman,
    leadingHuman,
    pickAIDialogue,
    aiDialogue: AI_DIALOGUE,
    mpPackHuman,
    mpPackAI,
    mpPackAnim,
    mpUnpackAnim,
    heldWeaponState: (r) => (typeof heldWeaponState === 'function' ? heldWeaponState(r || G.player) : null),
    mpBuildSnap,
    mpGuestApplyMeta,
    mpGuestHandleEvent,
    mpGuestFrame,
    interruptAINitro,
    triggerAISummon,
    DIFFICULTY_PRESETS,
    QUALITY_PRESETS: (typeof QUALITY_PRESETS !== 'undefined' ? QUALITY_PRESETS : null),
    getQuality: () => (typeof getQualityId === 'function' ? getQualityId() : 'high'),
    setQuality: (id, opts) => (typeof setQualityTier === 'function' ? setQualityTier(id, opts) : false),
    ensureAllChunks: () => (typeof ensureAllChunks === 'function' ? ensureAllChunks(R.gl) : 0),
    togglePerfHud: (v) => (typeof uiTogglePerfHud === 'function' ? uiTogglePerfHud(v) : false),
    renderOnce: () => renderFrame(1 / 60, performance.now()),
    previewStage,
    previewStageState,
    previewPose,
    previewSkyMasks,
    previewRoadMasks,
    previewCityMasks,
    previewBoardMode,
    previewEnvTargetProbes,
    previewWaitPlate,
    previewFreezeSim,
    previewSetEmitterEnabled,
    previewSetMuted,
    previewPostParams,
    previewResetEffect,
    __fxStats: () => (typeof fxGetStats === 'function' ? fxGetStats() : null),
    __fxAnchors: () => (typeof FX_ANCHORS !== 'undefined' ? FX_ANCHORS : null),
    __fxExhaustRig: (typeof _fxBikeExhaustSetup === 'function') ? (r, time, sym) => { _fxBikeExhaustSetup(r, time, sym); return { ml: _fxJetMouthL.slice(), mr: _fxJetMouthR.slice(), dl: _fxJetDirL.slice(), dr: _fxJetDirR.slice() }; } : null,
    __fxSetExhaustAnchor: (typeof fxSetExhaustAnchor === 'function' ? fxSetExhaustAnchor : null),
    __fxUpdateParticles: (typeof updateParticles === 'function' ? updateParticles : null),
    __fxGroundSigils: () => (typeof _fxGroundSigils !== 'undefined' ? _fxGroundSigils : []),
    __fxShieldAuras: () => (typeof _fxShieldAuras !== 'undefined' ? _fxShieldAuras : []),
    __fxArcaneSigils: () => (typeof _fxArcaneSigils !== 'undefined' ? _fxArcaneSigils : []),
    __fxArcaneRays: () => (typeof _fxArcaneRays !== 'undefined' ? Array.from(_fxArcaneRays) : []),
    __fxSpecs: (() => {
      if (typeof FX_SPECS === 'undefined') return null;
      const out = Object.assign({}, FX_SPECS);
      const combatIds = ['combat_thunder', 'combat_crimson_lotus', 'combat_golden_stamp', 'combat_abyss_tide', 'combat_hell_shatter'];
      for (const cid of combatIds) {
        const c = (typeof COSMETICS !== 'undefined' && COSMETICS) ? COSMETICS[cid] : null;
        if (c && c.fx) {
          out['cos.combat.' + cid] = c.fx;
          out['cos.fxCombat.' + cid] = c.fx;
          out['fx.combat.' + cid.replace(/^combat_/, '')] = c.fx;
        }
      }
      return out;
    })(),
    weaponFxState: (r) => (typeof debugWeaponFxState === 'function' ? debugWeaponFxState(r || G.player) : null),
    __fxWeaponSlash: (side, kind, r) => { if (typeof fxWeaponSlash === 'function') fxWeaponSlash(r || G.player, side ?? 1, kind || 'bat'); return true; },
    __fxWeaponAirSwing: (side, kind, r) => { if (typeof emitPlayerSlashFx === 'function') emitPlayerSlashFx(side ?? 1, kind || 'bat', r || G.player, null); return true; },
    __fxAISlash: (aiIndex, side, hyper) => {
      const ai = G.ais[aiIndex | 0];
      if (!ai || typeof emitAISlashFx !== 'function') return false;
      emitAISlashFx(ai, { kind: 'weapon', range: 3.2, color: [1.0, 0.5, 0.2], hyper: !!hyper }, side | 0 || 1);
      return true;
    },
    __fxWeaponHit: (side, targetSpeed, r) => {
      const p = r || G.player;
      if (!p || typeof _emitWeaponHitFx !== 'function') return false;
      const z = p.z + 0.5;
      _emitWeaponHitFx(centerX(z) - p.lat, roadY(z, p.lat) + 1.5, z, side ?? 1, p, targetSpeed ?? p.speed ?? 0);
      return true;
    },
    previewTrigger,
    previewRetriggerStage,
    perfStats: () => ({ fps: G._fps || 0, ft: G._ft || 0, jsMs: G._jsMs || 0, calls: R.stats.calls || 0, parts: PARTS.count ?? PARTS.list.length, chunksBuilt: WORLD.builtCount ?? WORLD.chunks.length, chunksTotal: WORLD.chunks.length, quality: typeof getQualityId === 'function' ? getQualityId() : 'high', renderScale: R.renderScale, msaa: R.msaaSamples, useMSAA: R.useMSAA }),
    resetAdaptiveScale: () => {
      _perfBad = 0; _perfScaleCd = 0; _perfTimer = 0; _perfAcc = 0; _perfFrames = 0; _perfSlow = 0; _perfBase = 0;
      if (typeof setRenderScale === 'function') setRenderScale(1);
      return R.renderScale;
    },
    getDifficulty: getDifficultyId,
    getDifficultyId,
    getDifficultyPreset,
    getPendingDifficultyId,
    setDifficulty: (id, opts) => { const ok = setDifficulty(id, opts); return ok ? G.difficulty : false; },
    applyHostDifficulty,
    bestRecordKey,
  };
  // dev URL params help screenshots / automated checks
  try {
    const q = new URLSearchParams(location.search);
    if (q.get('state') === 'race') {
      dbg.start(parseInt(q.get('bike') || '0', 10));
      dbg.skipCountdown();
      if (q.get('z')) dbg.warp(parseFloat(q.get('z')), q.get('lat') !== null ? parseFloat(q.get('lat')) : undefined, q.get('pack') === '1' ? undefined : 0);
      if (q.get('auto') === '1') dbg.auto(true);
      if (q.get('over') === '1') { G.player.overdrive = 100; }
      if (q.get('boost') === '1') INPUT.keys.Space = true;
      if (q.get('invuln') === '1') { G.player.invuln = 3.2; }
      if (q.get('w') === '1') INPUT.keys.KeyW = true;
      if (q.get('boss') === '1') { for (const ai of G.ais) if (!ai.boss) { ai.alive = false; } const b = G.ais[G.ais.length - 1]; b.z = G.player.z + 2; b.lat = G.player.lat - 2.2; }
    } else if (q.get('state') === 'finish') {
      dbg.start(parseInt(q.get('bike') || '0', 10));
      dbg.skipCountdown();
      G.stats.placement = 1; G.stats.takedowns = 7; G.stats.maxCombo = 16; G.stats.parries = 4; G.stats.nearMisses = 12; G.stats.time = 161.2; G.stats.healthLeft = 86; G.stats.topSpeed = 86; G.stats.bossDefeated = true; G.stats.overdrives = 3;
      G.score.combat = 8420; G.score.style = 3760; G.score.sector = 2000; G.score.total = 14180;
      dbg.finishNow(); enterResults();
    }
  } catch (e) { console.warn('debug params failed', e); }
}

// ============================================================================
// LAN multiplayer — manual WebRTC signaling, host-authoritative simulation
// ============================================================================
const MP = {
  active: false, role: null, joined: false, uiOpen: false,
  conn: null, connDc: null, peers: [], invites: [],
  seat: -1, guestName: '', guestBike: 0, hostName: '房主',
  snapPrev: null, snapCur: null, tPrev: 0, tCur: 0, metaSnap: null,
  inputAcc: 0, snapAcc: 0, waiting: false, hostHidden: false, leaveOpen: false,
  evq: [], soloPlayer: null, roster: [], ownFinishedSeen: false, nextMapId: null, nextDifficulty: null,
};

function mpCleanName(v, fallback) {
  const s = String(v == null ? '' : v).replace(/[\uD800-\uDFFF]/gu, '').replace(/[\u0000-\u001f<>]/g, '').trim();
  return Array.from(s).slice(0, 12).join('') || (fallback || '宾客');
}
function mpClosePc(pc) { try { if (pc) pc.close(); } catch (e) { /* ignore */ } }
function mpWaitIce(pc) {
  return new Promise(resolve => {
    if (pc.iceGatheringState === 'complete') { resolve(); return; }
    let done = false, timer = 0;
    const finish = () => { if (done) return; done = true; clearTimeout(timer); pc.removeEventListener('icegatheringstatechange', check); resolve(); };
    const check = () => { if (pc.iceGatheringState === 'complete') finish(); };
    timer = setTimeout(finish, 2500);
    pc.addEventListener('icegatheringstatechange', check);
  });
}
// Keep only the SDP fields WebRTC needs; rebuild a minimal valid SDP on decode.
function mpPackSdp(sdp, sid, isOffer) {
  let ufrag = '', pwd = '', fp = '', setup = '', mid = '', sctp = '', maxmsg = '';
  const cands = [];
  for (const line of String(sdp || '').split(/\r?\n/)) {
    if (!line.startsWith('a=')) continue;
    const i = line.indexOf(':');
    if (i < 0) continue;
    const k = line.slice(2, i), v = line.slice(i + 1);
    if (k === 'ice-ufrag') ufrag = v;
    else if (k === 'ice-pwd') pwd = v;
    else if (k === 'fingerprint') fp = v;
    else if (k === 'setup') setup = v;
    else if (k === 'mid') mid = v;
    else if (k === 'sctp-port') sctp = v;
    else if (k === 'max-message-size') maxmsg = v;
    else if (k === 'candidate') cands.push(mpCompactCandidate(v));
  }
  let fpAlgo = '', fpHex = '';
  const si = fp.indexOf(' ');
  if (si > 0) { fpAlgo = fp.slice(0, si); fpHex = fp.slice(si + 1); } else fpHex = fp;
  fpHex = fpHex.replace(/:/g, '');
  if (fpAlgo === 'sha-256') fpAlgo = '';
  if (setup === (isOffer ? 'actpass' : 'active')) setup = '';
  if (mid === '0') mid = '';
  if (sctp === '5000') sctp = '';
  if (maxmsg === '262144') maxmsg = '';
  return [1, sid || '', ufrag, pwd, fpAlgo, fpHex, setup, mid, sctp, maxmsg, cands];
}
function mpCompactCandidate(line) {
  const t = String(line).split(' ');
  const ti = t.indexOf('typ');
  if (ti < 0) return String(line);
  const out = t.slice(0, ti + 2);
  for (let i = ti + 2; i < t.length; i += 2) {
    const k = t[i], v = t[i + 1] === undefined ? '' : t[i + 1];
    if (k === 'generation' || k === 'network-cost' || k === 'network-id') continue;
    out.push(k, v);
  }
  return out.join(' ');
}
function mpExpandSdp(p, type) {
  if (!Array.isArray(p) || p[0] !== 1) throw new Error('连接码版本不兼容');
  for (const i of [1, 2, 3, 4, 5, 6, 7, 8, 9]) if (typeof p[i] !== 'string') throw new Error('连接码内容不完整');
  if (!p[2] || !p[3] || !p[5] || !Array.isArray(p[10])) throw new Error('连接码内容不完整');
  const isOffer = type === 'offer';
  const mid = p[7] || '0';
  const fp = (p[4] || 'sha-256') + ' ' + p[5].replace(/:/g, '').replace(/(..)(?!$)/g, '$1:');
  const lines = [
    'v=0', 'o=- 0 0 IN IP4 127.0.0.1', 's=-', 't=0 0', 'a=group:BUNDLE ' + mid,
    'm=application 9 UDP/DTLS/SCTP webrtc-datachannel', 'c=IN IP4 0.0.0.0',
    'a=ice-ufrag:' + p[2], 'a=ice-pwd:' + p[3], 'a=ice-options:trickle',
    'a=fingerprint:' + fp, 'a=setup:' + (p[6] || (isOffer ? 'actpass' : 'active')), 'a=mid:' + mid,
    'a=sctp-port:' + (p[8] || '5000'), 'a=max-message-size:' + (p[9] || '262144'),
  ];
  for (const c of p[10]) if (typeof c === 'string' && c) lines.push('a=candidate:' + c);
  return { type, sdp: lines.join('\r\n') + '\r\n', sid: p[1] };
}
async function mpEncode(isOffer, obj) {
  const payload = mpPackSdp(obj && obj.sdp, obj && obj.sid, isOffer);
  let data = new TextEncoder().encode(JSON.stringify(payload));
  const comp = typeof CompressionStream === 'function' && typeof DecompressionStream === 'function';
  if (comp) {
    const cs = new CompressionStream('deflate-raw');
    const ab = await new Response(new Blob([data]).stream().pipeThrough(cs)).arrayBuffer();
    data = new Uint8Array(ab);
  }
  let bin = '';
  for (let i = 0; i < data.length; i += 0x8000) bin += String.fromCharCode.apply(null, data.subarray(i, i + 0x8000));
  return (comp ? 'RRZ' : 'RR') + (isOffer ? '1.' : '0.') + btoa(bin);
}
async function mpDecode(text) {
  const clean = String(text == null ? '' : text).trim().replace(/\s+/g, '');
  const m = /^(RRZ|RR)([01])\.([A-Za-z0-9+/=]+)$/.exec(clean);
  if (!m) throw new Error('连接码格式不对');
  let bin;
  try { bin = atob(m[3]); } catch (e) { throw new Error('连接码损坏'); }
  let data = Uint8Array.from(bin, c => c.charCodeAt(0));
  if (m[1] === 'RRZ') {
    if (typeof DecompressionStream !== 'function') throw new Error('当前浏览器不支持解压连接码');
    const ds = new DecompressionStream('deflate-raw');
    data = new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(ds)).arrayBuffer());
  }
  let obj;
  try { obj = JSON.parse(new TextDecoder().decode(data)); } catch (e) { throw new Error('连接码损坏'); }
  if (Array.isArray(obj)) return mpExpandSdp(obj, m[2] === '1' ? 'offer' : 'answer');
  return obj;
}
function mpReadIp(elId) {
  const el = $id(elId);
  const ip = el ? el.value.trim() : '';
  if (!ip) return '';
  const parts = ip.split('.');
  if (parts.length !== 4 || !parts.every(x => /^\d{1,3}$/.test(x) && Number(x) <= 255)) {
    throw new Error('本机 IP 格式不对，请填 IPv4 地址，如 192.168.1.8');
  }
  return ip;
}
// Chrome hides host candidates behind .local mDNS names; swapping in the LAN IPv4 avoids mDNS entirely.
function mpSdpWithIp(sdp, ip) {
  if (!ip) return sdp;
  return String(sdp).replace(/^(a=candidate:\S+ \d+ \S+ \d+ )\S+\.local( \d+ )/gm, '$1' + ip + '$2');
}
function mpCopyText(text) {
  const s = String(text || '');
  try {
    if (navigator.clipboard && window.isSecureContext) { navigator.clipboard.writeText(s); return; }
  } catch (e) { /* fall through */ }
  const ta = document.createElement('textarea');
  ta.value = s; ta.style.position = 'fixed'; ta.style.left = '-9999px';
  document.body.appendChild(ta); ta.select();
  try { document.execCommand('copy'); } catch (e) { /* ignore */ }
  ta.remove();
}
function mpUiShowViews(view) {
  for (const [id, name] of [['lan-choice', 'choice'], ['lan-host', 'host'], ['lan-guest', 'guest'], ['lan-guest-lobby', 'guest-lobby']]) {
    const el = $id(id);
    if (el) el.classList.toggle('hidden', name !== view);
  }
  if (typeof uiSyncDifficulty === 'function') uiSyncDifficulty();
}
function mpUiHideLan() {
  for (const id of ['lan', 'mp-wait', 'mp-leave']) {
    const el = $id(id);
    if (el) el.classList.add('hidden');
  }
}
const MP_PROFILE_KEY = 'baoli_moto_mp_profile_v1';
function mpLoadProfile() {
  try {
    const p = JSON.parse(localStorage.getItem(MP_PROFILE_KEY) || '{}');
    if (!p || typeof p !== 'object' || Array.isArray(p)) return {};
    const out = {};
    for (const k of ['hostName', 'guestName', 'hostIp', 'guestIp']) if (typeof p[k] === 'string') out[k] = p[k];
    return out;
  } catch (e) { return {}; }
}
function mpSaveProfileField(key, value) {
  if (!['hostName', 'guestName', 'hostIp', 'guestIp'].includes(key)) return;
  try { const p = mpLoadProfile(); p[key] = String(value == null ? '' : value); localStorage.setItem(MP_PROFILE_KEY, JSON.stringify(p)); } catch (e) { /* ignore */ }
}
function mpUiInit() {
  const sel = $id('lan-bike');
  if (sel) {
    sel.innerHTML = '';
    BIKE_SPECS.forEach((spec, i) => {
      const o = document.createElement('option');
      o.value = String(i);
      o.textContent = spec.name + ' · ' + spec.cls;
      sel.appendChild(o);
    });
  }
  const nameEl = $id('lan-name');
  if (nameEl) nameEl.setAttribute('placeholder', '宾客2 / 宾客3 / 宾客4');
  const profile = mpLoadProfile();
  for (const [id, key] of [['lan-host-name', 'hostName'], ['lan-name', 'guestName'], ['lan-host-ip', 'hostIp'], ['lan-guest-ip', 'guestIp']]) {
    const el = $id(id);
    if (!el) continue;
    if (typeof profile[key] === 'string') el.value = profile[key];
    el.addEventListener('input', () => {
      mpSaveProfileField(key, el.value);
      if (key === 'hostName') {
        MP.hostName = mpCleanName(el.value, '房主');
        if (MP.active && MP.role === 'host' && G.state === 'title') {
          G.player.name = MP.hostName;
          mpRenderHostUI();
          mpHostBroadcastRoster();
        }
      }
    });
  }
  $id('btn-lan-host').addEventListener('click', mpHostOpenRoom);
  $id('btn-lan-guest').addEventListener('click', mpShowGuestView);
  $id('btn-lan-choice-back').addEventListener('click', () => { SFX.click(); mpCloseLanUi(); });
  $id('btn-lan-close').addEventListener('click', () => { SFX.click(); mpLeaveMatch(); });
  $id('btn-lan-start').addEventListener('click', mpHostStartFromLobby);
  $id('btn-lan-join').addEventListener('click', () => { SFX.init(); SFX.click(); mpGuestJoinFromInvite(); });
  $id('btn-lan-copy-answer').addEventListener('click', () => mpCopyText($id('lan-answer').value));
  $id('btn-lan-guest-back').addEventListener('click', () => { SFX.click(); mpGuestBackToChoice(); });
  $id('btn-lan-leave').addEventListener('click', () => { SFX.click(); mpLeaveMatch(); });
  $id('btn-mp-stay').addEventListener('click', () => { SFX.click(); mpCloseLeave(); });
  $id('btn-mp-leave').addEventListener('click', () => { SFX.click(); mpLeaveMatch(); });
}
function mpOpenLanUI() {
  if (MP.active || MP.uiOpen) return;
  MP.uiOpen = true;
  for (const id of ['lan', 'mp-wait', 'mp-leave']) { const el = $id(id); if (el) el.classList.add('hidden'); }
  $id('lan').classList.remove('hidden');
  $id('lan-msg').textContent = '';
  $id('lan-guest-answer').classList.add('hidden');
  mpUiShowViews('choice');
  refreshMapSelector();
  if (typeof uiSyncDifficulty === 'function') uiSyncDifficulty();
}
function mpCloseLanUi() {
  if (MP.active) { mpLeaveMatch(); return; }
  MP.uiOpen = false;
  mpUiHideLan();
  const btn = $id('btn-lan-join'); if (btn) btn.disabled = false;
  refreshMapSelector();
  if (typeof uiSyncDifficulty === 'function') uiSyncDifficulty();
}
function mpShowGuestView() {
  $id('lan-msg').textContent = '';
  $id('lan-guest-answer').classList.add('hidden');
  mpUiShowViews('guest');
  if (typeof uiSyncDifficulty === 'function') uiSyncDifficulty();
}
function mpGuestBackToChoice() {
  if (MP.active && MP.role === 'host') return;
  if (MP.active) {
    mpResetToSolo();
    MP.uiOpen = true;
    SFX.setMusicMode('title');
    setupTitleScene();
  }
  MP.uiOpen = true;
  const lan = $id('lan'); if (lan) lan.classList.remove('hidden');
  for (const id of ['mp-wait', 'mp-leave']) { const el = $id(id); if (el) el.classList.add('hidden'); }
  $id('lan-msg').textContent = '';
  $id('lan-guest-answer').classList.add('hidden');
  $id('lan-answer').value = '';
  const btn = $id('btn-lan-join'); if (btn) btn.disabled = false;
  mpUiShowViews('choice');
}
function mpOpenLeave() {
  if (!MP.active || MP.leaveOpen) return;
  MP.leaveOpen = true;
  INPUT.keys = {};
  mpGuestStopInput();
  $id('mp-leave').classList.remove('hidden');
  SFX.click();
}
function mpGuestStopInput() {
  if (!(MP.active && MP.role === 'guest' && MP.joined)) return;
  INPUT.keys = {};
  const dc = MP.connDc;
  if (dc && dc.readyState === 'open') {
    try { dc.send(JSON.stringify({ t: 'in', k: [0, 0, 0, 0, 0, 0] })); } catch (e) { /* ignore */ }
  }
}
function mpCloseLeave() {
  if (!MP.leaveOpen) return;
  MP.leaveOpen = false;
  $id('mp-leave').classList.add('hidden');
}
function mpLeaveMatch() {
  if (MP.active && MP.role === 'host') mpHostBroadcast({ t: 'bye', reason: '房主关闭了房间' });
  if (MP.active && MP.role === 'guest' && MP.connDc && MP.connDc.readyState === 'open') {
    try { MP.connDc.send(JSON.stringify({ t: 'bye' })); } catch (e) { /* ignore */ }
  }
  mpUiHideLan();
  MP.uiOpen = false; MP.leaveOpen = false;
  mpResetToSolo();
  SFX.setMusicMode('title');
  setupTitleScene();
}
function mpResetToSolo() {
  const wasGuest = MP.role === 'guest';
  const oldConns = [];
  if (MP.conn) oldConns.push(MP.conn);
  for (const inv of MP.invites) if (inv.pc) oldConns.push(inv.pc);
  for (const p of MP.peers) if (p.pc) oldConns.push(p.pc);
  MP.invites = []; MP.peers = [];
  MP.conn = null; MP.connDc = null;
  MP.active = false; MP.role = null; MP.joined = false; MP.seat = -1;
  MP.snapPrev = null; MP.snapCur = null; MP.metaSnap = null; MP.tPrev = 0; MP.tCur = 0;
  MP.inputAcc = 0; MP.snapAcc = 0; MP.waiting = false; MP.hostHidden = false; MP.leaveOpen = false;
  MP.evq = []; MP.ownFinishedSeen = false; MP.roster = []; MP.nextMapId = null; MP.nextDifficulty = null;
  MP.uiOpen = false;
  if (wasGuest && MP.soloPlayer) {
    G.player = MP.soloPlayer;
    G.player.isPlayer = true; G.player.seat = 0; G.player.scarfSlot = 0; G.player.name = '房主';
    G.humans = [G.player];
    G.bikeIdx = G.player.bikeIdx || 0;
    bindStats(G.player);
  }
  if (G.player) selectHumanBike(G.player, G.player.bikeIdx || 0, true);
  if (G.player && typeof achGetEquipped === 'function') G.player.cosmetics = achGetEquipped();
  MP.soloPlayer = null;
  G.difficulty = loadDifficultySelection();
  G.best = loadBestRecord();
  for (const pc of oldConns) mpClosePc(pc);
  for (const id of ['mp-wait', 'mp-leave']) { const el = $id(id); if (el) el.classList.add('hidden'); }
  const btn = $id('btn-lan-join'); if (btn) btn.disabled = false;
  refreshMapSelector();
  if (typeof uiSyncDifficulty === 'function') uiSyncDifficulty();
}
function mpNextSeat() {
  for (let s = 1; s <= 3; s++) if (!G.humans.some(h => h.seat === s)) return s;
  return 4;
}
function mpRoster() {
  return G.humans.map(h => ({
    seat: h.seat, name: h.name || '宾客', bike: h.bikeIdx || 0, host: h === G.player,
    cos: (typeof sanitizeLoadout === 'function') ? sanitizeLoadout(h.cosmetics || (h === G.player && typeof achGetEquipped === 'function' ? achGetEquipped() : null)) : null,
    connected: !!h.connected && !h.dropped, dropped: !!h.dropped,
  }));
}
function mpLanRow(row) {
  const d = document.createElement('div');
  const off = !!row.dropped || row.connected === false;
  d.className = 'lan-row' + (row.host ? ' host' : '') + (off ? ' off' : '');
  const chip = document.createElement('i');
  chip.className = 'seat-chip';
  chip.style.setProperty('--sc', seatColor(row.seat).css);
  d.appendChild(chip);
  const spec = BIKE_SPECS[clamp(parseInt(row.bike, 10) || 0, 0, BIKE_SPECS.length - 1)];
  const txt = document.createElement('span');
  txt.textContent = (row.host ? '房主 · ' : '') + (row.name || '宾客') + ' · ' + spec.name + (off ? '（掉线）' : '');
  d.appendChild(txt);
  return d;
}
function mpRenderRoster(elId, roster) {
  const el = $id(elId);
  if (!el) return;
  el.innerHTML = '';
  for (const row of roster || []) el.appendChild(mpLanRow(row));
}
function mpGuestRenderRoster() { mpRenderRoster('lan-guest-roster', MP.roster || []); }
function mpRenderHostUI() {
  mpRenderRoster('lan-host-roster', mpRoster());
  const btn = $id('btn-lan-start');
  if (btn) btn.disabled = !MP.peers.some(p => p.human && p.dc && p.dc.readyState === 'open');
  const msg = $id('lan-host-msg');
  if (msg) msg.textContent = btn && btn.disabled ? '至少等待一位宾客加入' : '';
}
function mpHostBroadcast(obj) {
  if (!MP.active || MP.role !== 'host') return;
  let s;
  try { s = JSON.stringify(obj); } catch (e) { return; }
  for (const p of MP.peers) {
    if (p.dc && p.dc.readyState === 'open') { try { p.dc.send(s); } catch (e) { /* ignore */ } }
  }
}
function mpHostBroadcastRoster() { mpHostBroadcast({ t: 'roster', roster: mpRoster(), difficulty: G.difficulty }); }
function mpHostOpenRoom() {
  if (MP.active || G.state !== 'title') return;
  MP.uiOpen = true; MP.active = true; MP.role = 'host'; MP.joined = true; MP.seat = 0;
  MP.hostName = mpCleanName($id('lan-host-name') ? $id('lan-host-name').value : '', '房主');
  mpSaveProfileField('hostName', $id('lan-host-name') ? $id('lan-host-name').value : '');
  mpSaveProfileField('hostIp', $id('lan-host-ip') ? $id('lan-host-ip').value.trim() : '');
  G.humans = [G.player];
  G.player.isPlayer = true; G.player.seat = 0; G.player.scarfSlot = 0; G.player.name = MP.hostName;
  G.player.connected = true; G.player.dropped = false;
  selectHumanBike(G.player, G.bikeIdx || 0, true);
  MP.invites = [0, 1, 2].map(id => ({ id, pc: null, dc: null, code: '', state: 'working', status: '', human: null, peer: null, answerDraft: '' }));
  MP.peers = []; MP.evq = []; MP.snapAcc = 0; MP.hostHidden = false; MP.nextDifficulty = null;
  $id('lan-host-msg').textContent = '';
  mpUiShowViews('host');
  $id('lan').classList.remove('hidden');
  mpRenderHostInvites();
  mpRenderHostUI();
  if (typeof uiSyncDifficulty === 'function') uiSyncDifficulty();
  for (const slot of MP.invites) mpCreateInvite(slot);
}
async function mpCreateInvite(slot) {
  if (!MP.active || MP.role !== 'host' || !slot || !MP.invites.includes(slot)) return;
  if (slot.state === 'connected') return;
  let ip = '';
  try { ip = mpReadIp('lan-host-ip'); } catch (e) {
    slot.state = 'empty'; slot.status = e.message; slot.code = '';
    mpRenderHostInvites();
    return;
  }
  if (slot.pc) {
    if (slot.dc) { slot.dc.onopen = null; slot.dc.onmessage = null; slot.dc.onclose = null; }
    if (slot.pc) slot.pc.onconnectionstatechange = null;
    mpClosePc(slot.pc);
  }
  slot.peer = null; slot.human = null; slot.pc = null; slot.dc = null; slot.code = ''; slot.sid = '';
  slot.answerDraft = '';
  slot.state = 'working'; slot.status = '生成连接码中…';
  mpRenderHostInvites();
  let pc = null;
  try {
    if (typeof RTCPeerConnection !== 'function') throw new Error('当前浏览器不支持 WebRTC');
    pc = new RTCPeerConnection({ iceServers: [] });
    slot.pc = pc;
    const dc = pc.createDataChannel('rr', { ordered: true });
    slot.dc = dc;
    dc.onopen = () => {
      if (slot.dc !== dc || MP.role !== 'host') return;
      if (slot.state === 'answer') { slot.status = '已连接，等待宾客握手…'; mpRenderHostInvites(); }
    };
    dc.onclose = () => { if (slot.dc === dc) mpHostChannelLost(slot, dc); };
    dc.onmessage = (ev) => { if (slot.dc === dc) mpHostOnMessage(slot, ev.data); };
    pc.onconnectionstatechange = () => {
      if (slot.pc !== pc) return;
      if (pc.connectionState === 'failed' && (slot.state === 'answer' || slot.state === 'connected')) mpHostChannelLost(slot, dc);
    };
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    await mpWaitIce(pc);
    if (!MP.active || MP.role !== 'host' || slot.pc !== pc) return;
    slot.sid = Math.random().toString(36).slice(2, 10);
    slot.code = await mpEncode(true, { v: 1, type: 'offer', sdp: mpSdpWithIp(pc.localDescription.sdp, ip), sid: slot.sid });
    slot.state = 'offer'; slot.status = '';
    mpRenderHostInvites();
  } catch (e) {
    if (slot.pc === pc && MP.role === 'host') {
      if (slot.dc) { slot.dc.onopen = null; slot.dc.onclose = null; slot.dc.onmessage = null; }
      slot.dc = null; slot.pc = null; slot.state = 'empty'; slot.code = '';
      slot.status = '生成失败：' + ((e && e.message) || e);
      if (pc) { pc.onconnectionstatechange = null; mpClosePc(pc); }
      mpRenderHostInvites();
    }
  }
}
function mpRenderHostInvites() {
  const wrap = $id('lan-invites');
  if (!wrap) return;
  for (const slot of MP.invites) {
    const old = $id('lan-ans-' + slot.id);
    if (old) slot.answerDraft = old.value;
  }
  wrap.innerHTML = '';
  for (const slot of MP.invites) {
    const box = document.createElement('div');
    box.className = 'lan-slot';
    const head = document.createElement('div');
    head.textContent = '邀请席位 ' + (slot.id + 1);
    box.appendChild(head);
    const st = document.createElement('div');
    st.className = 'lan-status';
    const defStatus = { empty: '未生成', offer: '把邀请码发给宾客，再粘贴回传的答复码', answer: '等对方完成连接…', working: '生成连接码中…', connected: '已加入' };
    st.textContent = slot.status || defStatus[slot.state] || '';
    box.appendChild(st);
    if (slot.state === 'connected' && slot.human) {
      box.appendChild(mpLanRow({ seat: slot.human.seat, name: slot.human.name, bike: slot.human.bikeIdx, connected: true, dropped: false, host: false }));
    } else if (slot.state === 'offer' || slot.state === 'answer') {
      const codeRow = document.createElement('div');
      codeRow.className = 'lan-code-row';
      const ta = document.createElement('textarea');
      ta.className = 'lan-code'; ta.readOnly = true; ta.value = slot.code;
      codeRow.appendChild(ta);
      const copy = document.createElement('button');
      copy.className = 'ghost-btn'; copy.textContent = '复制';
      copy.addEventListener('click', () => mpCopyText(slot.code));
      codeRow.appendChild(copy);
      box.appendChild(codeRow);
      if (slot.state === 'offer') {
        const ans = document.createElement('textarea');
        ans.className = 'lan-code'; ans.id = 'lan-ans-' + slot.id;
        ans.placeholder = '粘贴宾客回传的答复码';
        ans.value = slot.answerDraft || '';
        ans.addEventListener('input', () => { slot.answerDraft = ans.value; });
        box.appendChild(ans);
        const acc = document.createElement('button');
        acc.className = 'ghost-btn'; acc.textContent = '接受答复';
        acc.addEventListener('click', () => mpHostAcceptAnswer(slot));
        box.appendChild(acc);
        const regen = document.createElement('button');
        regen.className = 'ghost-btn'; regen.textContent = '重新生成邀请码';
        regen.addEventListener('click', () => mpCreateInvite(slot));
        box.appendChild(regen);
      }
    } else if (slot.state === 'empty' || slot.state === 'working') {
      const gen = document.createElement('button');
      gen.className = 'ghost-btn';
      gen.textContent = slot.state === 'working' ? '生成中…' : '生成邀请码';
      gen.disabled = slot.state === 'working';
      gen.addEventListener('click', () => mpCreateInvite(slot));
      box.appendChild(gen);
    }
    wrap.appendChild(box);
  }
}
async function mpHostAcceptAnswer(slot) {
  if (!MP.active || MP.role !== 'host' || !slot || !slot.pc) return;
  if (slot.state !== 'offer' && slot.state !== 'answer') return;
  const ta = $id('lan-ans-' + slot.id);
  const text = ta ? ta.value : '';
  if (!text.trim()) { slot.status = '请先粘贴答复码'; mpRenderHostInvites(); return; }
  try {
    const obj = await mpDecode(text);
    if (!obj || obj.type !== 'answer' || typeof obj.sdp !== 'string' || !obj.sdp.includes('v=0')) throw new Error('不是有效的答复码');
    let target = slot;
    if (slot.sid && obj.sid !== slot.sid) {
      target = obj.sid ? MP.invites.find(s => s.sid === obj.sid && s.pc && (s.state === 'offer' || s.state === 'answer')) : null;
      if (!target) throw new Error('答复码与本邀请码不匹配或已失效，请让宾客用最新邀请码重新生成');
    }
    await target.pc.setRemoteDescription({ type: 'answer', sdp: obj.sdp });
    target.state = 'answer'; target.status = '答复已接受，正在建立连接…';
    mpRenderHostInvites();
  } catch (e) {
    slot.status = '答复码无效：' + ((e && e.message) || e);
    mpRenderHostInvites();
  }
}
function mpRejectSlot(slot, reason) {
  const dc = slot.dc, pc = slot.pc;
  try { if (dc && dc.readyState === 'open') dc.send(JSON.stringify({ t: 'reject', reason })); } catch (e) { /* ignore */ }
  if (dc) { dc.onopen = null; dc.onmessage = null; dc.onclose = null; }
  if (pc) pc.onconnectionstatechange = null;
  slot.dc = null; slot.pc = null; slot.peer = null; slot.human = null;
  slot.state = 'empty'; slot.code = ''; slot.status = '已拒绝：' + reason;
  setTimeout(() => mpClosePc(pc), 250);
  mpRenderHostInvites();
}
function mpHostAcceptHello(slot, msg) {
  if (!MP.active || MP.role !== 'host' || slot.peer) return;
  if (G.state !== 'title') { mpRejectSlot(slot, '对局进行中，无法加入'); return; }
  if (G.humans.length >= 4 || MP.peers.length >= 3) { mpRejectSlot(slot, '房间已满（最多 4 名真人）'); return; }
  const seat = mpNextSeat();
  const bike = clamp(parseInt(msg.bike, 10) || 0, 0, BIKE_SPECS.length - 1);
  const name = mpCleanName(msg.name, '宾客' + (seat + 1));
  const human = makeHuman(seat, name, bike);
  human.cosmetics = (typeof sanitizeLoadout === 'function') ? sanitizeLoadout(msg.cos) : null;
  human.connected = true; human.dropped = false; human.input = {};
  G.humans.push(human);
  const peer = { slot, pc: slot.pc, dc: slot.dc, human };
  slot.peer = peer; slot.human = human; slot.state = 'connected'; slot.status = '';
  MP.peers.push(peer);
  try { slot.dc.send(JSON.stringify({ t: 'welcome', v: 1, seat, hostName: G.player.name || '房主', roster: mpRoster(), difficulty: G.difficulty })); } catch (e) { /* ignore */ }
  mpHostBroadcastRoster();
  mpRenderHostUI();
}
function mpHostChannelLost(slot, dc) {
  if (!MP.active || MP.role !== 'host') return;
  if (slot.dc !== dc) return;
  if (slot.peer) { mpHostGuestLeave(slot.peer, '连接断开'); return; }
  const pc = slot.pc;
  slot.dc = null; slot.pc = null; slot.peer = null; slot.human = null;
  slot.state = 'empty'; slot.code = ''; slot.status = '连接已断开，可重新生成邀请码';
  if (pc) { pc.onconnectionstatechange = null; setTimeout(() => mpClosePc(pc), 150); }
  mpRenderHostInvites();
}
function mpHostGuestLeave(peer, reason) {
  const idx = MP.peers.indexOf(peer);
  if (idx < 0) return;
  MP.peers.splice(idx, 1);
  const slot = peer.slot;
  if (slot) {
    const pc = slot.pc, dc = slot.dc;
    slot.peer = null; slot.human = null;
    slot.state = 'empty'; slot.code = ''; slot.status = reason || '宾客已离开';
    slot.pc = null; slot.dc = null;
    if (dc) { dc.onopen = null; dc.onmessage = null; dc.onclose = null; try { dc.close(); } catch (e) { /* ignore */ } }
    if (pc) { pc.onconnectionstatechange = null; setTimeout(() => mpClosePc(pc), 150); }
  }
  const human = peer.human;
  if (human) {
    human.connected = false; human.input = null;
    if (G.state === 'title') {
      G.humans = G.humans.filter(h => h !== human);
      mpHostBroadcastRoster();
      mpRenderHostUI();
    } else {
      human.dropped = true;
      addFeed((human.name || '宾客') + ' 掉线', 'info');
      if (G.state === 'race' && G.humans.every(h => h.finished || h.dropped || !h.connected)) beginFinishSequence();
    }
  }
  if (G.state === 'title') mpRenderHostInvites();
}
function mpHostPrepareStart() {
  if (!MP.active || MP.role !== 'host') return;
  const keepPeers = [];
  for (const p of MP.peers) {
    if (p.dc && p.dc.readyState === 'open' && p.human && p.human.connected && !p.human.dropped) { keepPeers.push(p); continue; }
    if (p.slot) {
      const slot = p.slot, pc = slot.pc;
      slot.peer = null; slot.human = null; slot.state = 'empty'; slot.code = ''; slot.status = '宾客已离开';
      slot.pc = null; slot.dc = null;
      if (pc) { pc.onconnectionstatechange = null; mpClosePc(pc); }
    }
  }
  MP.peers = keepPeers;
  if (!keepPeers.length) { mpResetToSolo(); return; }
  const humans = [G.player].concat(keepPeers.map(p => p.human)).sort((a, b) => a.seat - b.seat);
  G.humans = humans;
  humans.forEach(h => {
    h.scarfSlot = h.seat; h.connected = true; h.dropped = false;
    h.isPlayer = (h === G.player);
    if (h !== G.player) h.input = {};
    selectHumanBike(h, h.bikeIdx || 0, true);
  });
  MP.hostName = mpCleanName($id('lan-host-name') ? $id('lan-host-name').value : MP.hostName, '房主');
  G.player.isPlayer = true; G.player.seat = 0; G.player.scarfSlot = 0; G.player.name = MP.hostName;
  G.player.cosmetics = (typeof achGetEquipped === 'function') ? achGetEquipped() : G.player.cosmetics;
  MP.evq = []; MP.snapAcc = 0; MP.hostHidden = false; MP.uiOpen = false;
  const roster = mpRoster();
  for (const p of keepPeers) {
    if (p.dc && p.dc.readyState === 'open') {
      try { p.dc.send(JSON.stringify({ t: 'start', you: p.human.seat, roster, map: activeMapId, difficulty: G.difficulty })); } catch (e) { /* ignore */ }
    }
  }
  mpRenderHostUI();
}
function mpHostApplyNextDifficulty() {
  if (!MP.active || MP.role !== 'host' || !MP.nextDifficulty || !isKnownDifficulty(MP.nextDifficulty)) return false;
  G.difficulty = MP.nextDifficulty;
  MP.nextDifficulty = null;
  saveDifficultySelection(G.difficulty);
  G.best = loadBestRecord();
  if (typeof uiRefreshBest === 'function') uiRefreshBest();
  if (typeof uiSyncDifficulty === 'function') uiSyncDifficulty();
  return true;
}
function applyHostDifficulty(id, isNext) {
  if (!isKnownDifficulty(id)) return false;
  if (isNext) {
    MP.nextDifficulty = id;
  } else {
    G.difficulty = id;
    MP.nextDifficulty = null;
    G.best = loadBestRecord();
  }
  if (typeof uiRefreshBest === 'function') uiRefreshBest();
  if (typeof uiSyncDifficulty === 'function') uiSyncDifficulty();
  return true;
}
function mpHostStartFromLobby() {
  if (!MP.active || MP.role !== 'host' || G.state !== 'title') return;
  const count = MP.peers.filter(p => p.human && p.dc && p.dc.readyState === 'open').length;
  if (!count) { $id('lan-host-msg').textContent = '至少等待一位宾客加入'; return; }
  SFX.init(); SFX.click();
  startRace();
}
function mpHostOnMessage(slot, raw) {
  if (!MP.active || MP.role !== 'host') return;
  let msg;
  try { msg = JSON.parse(raw); } catch (e) { return; }
  if (!msg || typeof msg.t !== 'string') return;
  if (msg.t === 'hello') { mpHostAcceptHello(slot, msg); return; }
  if (!slot.peer || !slot.peer.human) return;
  const h = slot.peer.human;
  if (msg.t === 'bye') { mpHostGuestLeave(slot.peer, '宾客已离开'); return; }
  if (msg.t === 'in') {
    if (G.state !== 'race' || !h.connected) return;
    const k = Array.isArray(msg.k) ? msg.k : [];
    h.input = { KeyW: !!k[0], KeyS: !!k[1], KeyA: !!k[2], KeyD: !!k[3], ShiftLeft: !!k[4], Space: !!k[5] };
  } else if (msg.t === 'act') {
    if (G.state === 'race' && h.connected && !h.finished && msg.a === 'atk') playerAttack(h, msg.side < 0 ? -1 : 1);
  } else if (msg.t === 'item') {
    if (G.state === 'race' && h.connected && !h.finished && typeof useActiveItem === 'function') useActiveItem(h);
  }
}
function mpHostEvent(seat, ev) {
  if (!MP.active || MP.role !== 'host' || G.state !== 'race' || !ev) return;
  let anyOpen = false;
  for (const p of MP.peers) {
    if (p.human && p.dc && p.dc.readyState === 'open') { anyOpen = true; break; }
  }
  if (!anyOpen) return;
  MP.evq.push(Object.assign({ s: typeof seat === 'number' ? seat : -1 }, ev));
}
function mpPackAnim(a) {
  if (!a) return null;
  const hitAt = a.hitAt != null ? a.hitAt : a.dur;
  const pose = a.pose ? [
    a.pose.ampY || 0, a.pose.ampZ || 0, a.pose.ampX || 0,
    a.pose.twist || 0, a.pose.lean || 0, a.pose.roll || 0,
  ] : null;
  return [
    a.kind, a.side, +(a.t || 0).toFixed(3), +(a.dur || 0).toFixed(3), +(a.windup || 0).toFixed(3), +hitAt.toFixed(3),
    a.animKind || a.kind || '', a.attackClass || '', a.profile || '', a.setId || '', a.style || '',
    a.swingState || '', a.socket || '', a.upperBodyOnly ? 1 : 0,
    pose, Number.isFinite(a.lunge) ? a.lunge : 0.55, a.phase || '',
  ];
}
function mpUnpackAnim(_rider, aa) {
  if (!aa) return null;
  const hitAt = aa[5] != null ? aa[5] : aa[3];
  const out = { kind: aa[0], side: aa[1], t: aa[2], dur: aa[3], windup: aa[4], hitAt, hitDone: aa[2] >= hitAt };
  if (aa[6] != null && aa[6] !== '') out.animKind = aa[6];
  if (aa[7]) out.attackClass = aa[7];
  if (aa[8]) out.profile = aa[8];
  if (aa[9]) out.setId = aa[9];
  if (aa[10]) out.style = aa[10];
  if (aa[11]) out.swingState = aa[11];
  if (aa[12]) out.socket = aa[12];
  if (aa[13]) out.upperBodyOnly = true;
  if (Array.isArray(aa[14]) && aa[14].length >= 6) {
    out.pose = { ampY: aa[14][0], ampZ: aa[14][1], ampX: aa[14][2], twist: aa[14][3], lean: aa[14][4], roll: aa[14][5] };
  }
  if (Number.isFinite(aa[15])) out.lunge = aa[15];
  if (aa[16]) out.phase = aa[16];
  if (out.animKind && out.animKind.indexOf('weaponSwing') === 0) {
    out.upperBodyOnly = true;
    out.swingState = out.swingState || (out.animKind === 'weaponSwingLeft' ? 'swingLeft' : 'swingRight');
    out.socket = out.socket || (out.animKind === 'weaponSwingLeft' ? 'handL' : 'handR');
    if (!out.attackClass) out.attackClass = 'weapon';
  }
  if (!out.animKind && out.kind) out.animKind = out.kind;
  return out;
}
function mpPackHuman(h) {
  return [
    h.seat, +(h.z || 0).toFixed(2), +(h.lat || 0).toFixed(2), +(h.speed || 0).toFixed(2), +(h.lean || 0).toFixed(3), +(h.steerVis || 0).toFixed(3), +(h.wheelAngle || 0).toFixed(2),
    h.alive ? 1 : 0, +(h.crashTimer || 0).toFixed(2), +(h.invuln || 0).toFixed(2), h.blocking ? 1 : 0, +(h.blockT || 0).toFixed(2), +(h.parryLock || 0).toFixed(2), +(h.hitFlinch || 0).toFixed(2),
    mpPackAnim(h.attackAnim), h.combo || 0, +(h.comboTime || 0).toFixed(2), h.maxCombo || 0, +(h.overdrive || 0).toFixed(1), +(h.overdriveT || 0).toFixed(2),
    +(h.nitro || 0).toFixed(1), +(h.health || 0).toFixed(1), +(h.guard || 0).toFixed(1), +(h.guardMax || 0).toFixed(1),
    h.boosting ? 1 : 0, h.finished ? 1 : 0, h.finishOrder || 0, +(h.finishTime || 0).toFixed(2), h.placement || 0, h.rank || 0, h.dropped ? 1 : 0,
    h.itemSlot || '', +(h.shieldT || 0).toFixed(2), +(h.weaponT || 0).toFixed(2), h.weaponCharges || 0, +(h.ramT || 0).toFixed(2), +(h.empSlowT || 0).toFixed(2),
    (h.drafting || h.draftT > 0) ? 1 : 0,
    +(h.lightningSlowT || 0).toFixed(2),
  ];
}
function mpPackAI(a) {
  return [
    +(a.z || 0).toFixed(2), +(a.lat || 0).toFixed(2), +(a.speed || 0).toFixed(2), +(a.lean || 0).toFixed(3), +(a.steerVis || 0).toFixed(3), +(a.wheelAngle || 0).toFixed(2),
    a.alive ? 1 : 0, a.finished ? 1 : 0, +(a.finishTime || 0).toFixed(2), a.finishOrder || 0, +(a.health || 0).toFixed(1), a.blocking ? 1 : 0, +(a.hitFlinch || 0).toFixed(2),
    mpPackAnim(a.attackAnim), +(a.stunT || 0).toFixed(2),
    a.atk ? [a.atk.key, a.atk.side, +(a.atk.t || 0).toFixed(2), +(a.atk.windupT || 0).toFixed(2), +(a.atk.dur || 0).toFixed(2)] : null,
    +(a.crashTimer || 0).toFixed(2),
    +(a.invuln || 0).toFixed(2),
    a.boosting ? 1 : 0,
    a.nitroKind === 'summon' ? 2 : (a.boosting ? 1 : 0),
    a.eliminated ? 1 : 0,
    +(a.lightningSlowT || 0).toFixed(2),
  ];
}
function mpBuildSnap(forHuman, ev) {
  return {
    t: 'snap', rt: +G.raceTime.toFixed(2),
    hs: G.humans.map(mpPackHuman),
    ais: G.ais.map(mpPackAI),
    tr: G.traffic.map(c => [+c.curZ.toFixed(2), +c.lat.toFixed(2), +c.wobble.toFixed(2), c.passed ? 1 : 0]),
    pk: G.pickups.map(p => p.taken ? 1 : 0),
    hz: G.hazards.map(h => h.broken ? 1 : 0),
    ev: ev || [], st: forHuman.stats, sc: forHuman.score, you: forHuman.seat,
  };
}
function mpHostTick(dt) {
  if (!MP.active || MP.role !== 'host') return;
  if (G.state !== 'race' || MP.hostHidden) { MP.snapAcc = 0; return; }
  MP.snapAcc += dt;
  if (MP.snapAcc < 0.05) return;
  MP.snapAcc = MP.snapAcc % 0.05;
  if (!MP.peers.length) { MP.evq.length = 0; return; }
  const ev = MP.evq.splice(0, MP.evq.length);
  for (const p of MP.peers) {
    if (!p.dc || p.dc.readyState !== 'open' || !p.human) continue;
    try { p.dc.send(JSON.stringify(mpBuildSnap(p.human, ev))); } catch (e) { /* ignore */ }
  }
}
function mpRaceFinished() {
  if (!MP.active || MP.role !== 'host') return;
  const ev = MP.evq.splice(0, MP.evq.length);
  for (const p of MP.peers) {
    if (!p.dc || p.dc.readyState !== 'open' || !p.human) continue;
    try {
      p.dc.send(JSON.stringify(mpBuildSnap(p.human, ev)));
      p.dc.send(JSON.stringify({ t: 'finishSeq' }));
    } catch (e) { /* ignore */ }
  }
}
function mpGuestAttachChannel(pc, dc) {
  MP.connDc = dc;
  dc.onopen = () => {
    if (MP.conn !== pc || MP.role !== 'guest') return;
    try { dc.send(JSON.stringify({ t: 'hello', v: 1, name: MP.guestName, bike: MP.guestBike, cos: (typeof achGetEquipped === 'function') ? achGetEquipped() : null })); } catch (e) { /* ignore */ }
    const m = $id('lan-msg'); if (m) m.textContent = '已连接，等待房主确认…';
  };
  dc.onmessage = (ev) => mpGuestOnMessage(ev.data);
  dc.onclose = () => {
    if (MP.conn !== pc) return;
    if (MP.joined) mpRemoteEnded('房主已断开连接，联机结束');
    else mpGuestFail('与房主的连接已关闭');
  };
}
async function mpGuestJoinFromInvite() {
  if (MP.active || MP.joined) return;
  const inviteEl = $id('lan-invite'), msgEl = $id('lan-msg');
  const nameEl = $id('lan-name'), bikeEl = $id('lan-bike');
  const inviteText = inviteEl ? inviteEl.value.trim() : '';
  if (!inviteText) { msgEl.textContent = '请先粘贴房主发来的邀请码'; return; }
  let ip = '';
  try { ip = mpReadIp('lan-guest-ip'); } catch (e) { msgEl.textContent = e.message; return; }
  if (typeof RTCPeerConnection !== 'function') { msgEl.textContent = '当前浏览器不支持 WebRTC，请使用新版 Chrome / Edge'; return; }
  MP.uiOpen = true; MP.active = true; MP.role = 'guest'; MP.joined = false; MP.seat = -1;
  MP.guestName = mpCleanName(nameEl ? nameEl.value : '', '');
  mpSaveProfileField('guestName', nameEl ? nameEl.value : '');
  mpSaveProfileField('guestIp', $id('lan-guest-ip') ? $id('lan-guest-ip').value.trim() : '');
  MP.guestBike = clamp(parseInt(bikeEl ? bikeEl.value : '0', 10) || 0, 0, BIKE_SPECS.length - 1);
  MP.roster = []; MP.soloPlayer = G.player;
  MP.snapPrev = null; MP.snapCur = null; MP.metaSnap = null; MP.tPrev = 0; MP.tCur = 0; MP.evq = [];
  MP.waiting = false; MP.ownFinishedSeen = false; MP.inputAcc = 0;
  const joinBtn = $id('btn-lan-join'); if (joinBtn) joinBtn.disabled = true;
  $id('lan-guest-answer').classList.add('hidden');
  $id('lan-answer').value = '';
  msgEl.textContent = '正在解析邀请码…';
  let pc = null;
  try {
    const obj = await mpDecode(inviteText);
    if (!obj || obj.type !== 'offer' || typeof obj.sdp !== 'string' || !obj.sdp.includes('v=0')) throw new Error('不是有效的邀请码');
    pc = new RTCPeerConnection({ iceServers: [] });
    MP.conn = pc;
    pc.ondatachannel = (ev) => {
      if (MP.conn !== pc) return;
      MP.connDc = ev.channel;
      mpGuestAttachChannel(pc, ev.channel);
    };
    pc.onconnectionstatechange = () => {
      if (MP.conn !== pc) return;
      if (pc.connectionState === 'failed') {
        if (MP.joined) mpRemoteEnded('与房主的连接失败');
        else mpGuestFail('连接失败，请检查是否在同一局域网后重试');
      }
    };
    await pc.setRemoteDescription({ type: 'offer', sdp: obj.sdp });
    const ans = await pc.createAnswer();
    await pc.setLocalDescription(ans);
    await mpWaitIce(pc);
    if (MP.conn !== pc) return;
    const code = await mpEncode(false, { v: 1, type: 'answer', sdp: mpSdpWithIp(pc.localDescription.sdp, ip), sid: obj.sid || '' });
    if (MP.conn !== pc) return;
    $id('lan-answer').value = code;
    $id('lan-guest-answer').classList.remove('hidden');
    msgEl.textContent = '把答复码发回房主，等待房主接受答复…';
  } catch (e) {
    if (MP.role === 'guest' && !MP.joined) mpGuestFail('加入失败：' + ((e && e.message) || e));
    else if (pc) mpClosePc(pc);
  }
}
function mpGuestFail(text) {
  mpResetToSolo();
  MP.uiOpen = true;
  const lan = $id('lan'); if (lan) lan.classList.remove('hidden');
  for (const id of ['mp-wait', 'mp-leave']) { const el = $id(id); if (el) el.classList.add('hidden'); }
  mpUiShowViews('guest');
  $id('lan-guest-answer').classList.add('hidden');
  $id('lan-answer').value = '';
  const btn = $id('btn-lan-join'); if (btn) btn.disabled = false;
  $id('lan-msg').textContent = text;
}
function mpRemoteEnded(reason) {
  if (!MP.active || MP.role !== 'guest') return;
  mpUiHideLan();
  MP.uiOpen = false; MP.leaveOpen = false;
  mpResetToSolo();
  SFX.setMusicMode('title');
  setupTitleScene();
  addFeed(reason || '联机结束', 'bad');
  uiBanner('联机结束', reason || '房主已离开房间', 'small');
}
function mpGuestOnMessage(raw) {
  let msg;
  try { msg = JSON.parse(raw); } catch (e) { return; }
  if (!msg || typeof msg.t !== 'string') return;
  if (msg.t === 'welcome') { mpGuestOnWelcome(msg); return; }
  if (msg.t === 'reject') { if (!MP.joined) mpGuestFail('加入被拒绝：' + (msg.reason || '房间不可用')); return; }
  if (!MP.active || MP.role !== 'guest' || !MP.joined) return;
  if (msg.t === 'diff') { applyHostDifficulty(msg.difficulty, !!msg.next); return; }
  if (msg.t === 'roster') {
    MP.roster = Array.isArray(msg.roster) ? msg.roster : [];
    if (msg.difficulty) applyHostDifficulty(msg.difficulty, false);
    mpGuestRenderRoster();
    return;
  }
  if (msg.t === 'start') { mpGuestOnStart(msg); return; }
  if (msg.t === 'snap') { mpGuestOnSnap(msg); return; }
  if (msg.t === 'finishSeq') {
    if (MP.snapCur && MP.metaSnap !== MP.snapCur) mpGuestApplyMeta(MP.snapCur);
    if (G.state === 'race') beginFinishSequence();
    return;
  }
  if (msg.t === 'wait') {
    if (G.state === 'race' || G.state === 'countdown' || G.state === 'finish') {
      MP.waiting = !!msg.on;
      const w = $id('mp-wait'); if (w) w.classList.toggle('hidden', !MP.waiting);
      if (MP.waiting) mpGuestStopInput();
    }
    return;
  }
  if (msg.t === 'bye') { mpRemoteEnded(msg.reason || '房主关闭了房间'); return; }
}
function mpBuildGuestHumans(roster, seat) {
  const humans = [];
  for (const row of roster || []) {
    const s = parseInt(row.seat, 10);
    if (!(s >= 0)) continue;
    const bike = clamp(parseInt(row.bike, 10) || 0, 0, BIKE_SPECS.length - 1);
    const h = makeHuman(s, mpCleanName(row.name, '宾客' + (s + 1)), bike);
    h.seat = s; h.scarfSlot = s;
    h.cosmetics = (typeof sanitizeLoadout === 'function') ? sanitizeLoadout(row.cos || (s === seat && typeof achGetEquipped === 'function' ? achGetEquipped() : null)) : null;
    h.connected = true; h.dropped = !!row.dropped; h.input = null;
    h.isPlayer = false;
    humans.push(h);
  }
  humans.sort((a, b) => a.seat - b.seat);
  let own = humans.find(h => h.seat === seat);
  if (!own) {
    own = makeHuman(seat >= 0 ? seat : 1, mpCleanName(MP.guestName, '宾客'), MP.guestBike);
    own.seat = seat >= 0 ? seat : 1; own.scarfSlot = own.seat;
    own.cosmetics = (typeof sanitizeLoadout === 'function') ? sanitizeLoadout(typeof achGetEquipped === 'function' ? achGetEquipped() : null) : null;
    humans.push(own); humans.sort((a, b) => a.seat - b.seat);
  }
  for (const h of humans) { h.isHuman = true; h.isPlayer = (h === own); }
  G.humans = humans;
  G.player = own;
  G.bikeIdx = own.bikeIdx;
  bindStats(own);
  uiOnBikeChange(own.bikeIdx);
  return own;
}
function mpGuestOnWelcome(msg) {
  if (!MP.active || MP.role !== 'guest' || MP.joined) return;
  if (!Array.isArray(msg.roster)) return;
  MP.joined = true;
  MP.seat = parseInt(msg.seat, 10);
  if (!(MP.seat >= 0)) { mpRemoteEnded('加入失败：房主返回的座位无效'); return; }
  MP.hostName = msg.hostName || '房主';
  MP.roster = msg.roster;
  MP.waiting = false; MP.uiOpen = true;
  if (!MP.soloPlayer) MP.soloPlayer = G.player;
  mpBuildGuestHumans(msg.roster, MP.seat);
  if (msg.difficulty) applyHostDifficulty(msg.difficulty, false);
  setupTitleScene();
  mpUiShowViews('guest-lobby');
  $id('lan').classList.remove('hidden');
  $id('mp-wait').classList.add('hidden'); $id('mp-leave').classList.add('hidden');
  mpGuestRenderRoster();
  const gm = $id('lan-guest-msg'); if (gm) gm.textContent = '等待房主开始对局…';
  const btn = $id('btn-lan-join'); if (btn) btn.disabled = false;
}
function mpGuestOnStart(msg) {
  if (!MP.active || MP.role !== 'guest' || !MP.joined) return;
  if (!Array.isArray(msg.roster)) return;
  const seat = parseInt(msg.you, 10);
  if (!(seat >= 0)) return;
  MP.seat = seat; MP.roster = msg.roster;
  MP.leaveOpen = false; MP.waiting = false;
  $id('mp-leave').classList.add('hidden'); $id('mp-wait').classList.add('hidden');
  $id('lan').classList.add('hidden');
  MP.uiOpen = false;
  if (!MP.soloPlayer) MP.soloPlayer = G.player;
  applyHostMap(msg.map);
  mpBuildGuestHumans(msg.roster, seat);
  MP.nextDifficulty = null;
  applyHostDifficulty(msg.difficulty || 'normal', false);
  MP.snapPrev = null; MP.snapCur = null; MP.metaSnap = null; MP.tPrev = 0; MP.tCur = 0;
  MP.evq = []; MP.inputAcc = 0; MP.ownFinishedSeen = false;
  G.verdict = null;
  startRace();
}
function mpGuestOnSnap(msg) {
  if (!MP.active || MP.role !== 'guest' || !MP.joined) return;
  const now = performance.now();
  if (!MP.snapCur) {
    MP.snapPrev = msg; MP.snapCur = msg; MP.tPrev = now; MP.tCur = now;
  } else {
    MP.snapPrev = MP.snapCur; MP.tPrev = MP.tCur; MP.snapCur = msg; MP.tCur = now;
  }
  MP.metaSnap = null;
  if (G.state === 'race') { mpGuestApplyMeta(msg); mpGuestVisual(now); }
}
const MP_PICKUP_FX = {
  health: { rgb: [0.3, 1.0, 0.65], pop: '+28 生命', cls: 'heal', feed: '维修包 · 生命 +28', kind: 'heal' },
  nitro: { rgb: [0.25, 0.8, 1.0], pop: '+31 氮气', cls: 'nitro', feed: '高能氮气罐 · 氮气 +31', kind: 'cyan' },
  shield: { rgb: [0.25, 0.9, 1.0], pop: '能量护盾', cls: 'shield', feed: '能量护盾 · 激活防护', kind: 'cyan' },
  weapon: { rgb: [1.0, 0.28, 0.72], pop: '棒球棒 ×3', cls: 'weapon', feed: '暴走球棒 · Q/E 双侧挥棒 (3次命中)', kind: 'magenta' },
  ram: { rgb: [1.0, 0.52, 0.18], pop: '重装冲撞', cls: 'ram', feed: '重装冲撞 · 已就绪', kind: 'gold' },
  emp: { rgb: [0.68, 0.38, 1.0], pop: '电磁脉冲', cls: 'emp', feed: '电磁脉冲 · 已就绪', kind: 'cyan' },
  lightning: { rgb: [0.76, 0.22, 1.0], pop: '天罚紫雷', cls: 'lightning', feed: '天罚紫雷 · 锁定榜首', kind: 'gold' },
};
function mpGuestHandleEvent(ev) {
  if (!ev) return;
  const me = G.humans.find(x => x.seat === MP.seat) || G.player || { z: 0, lat: 0 };
  const who = typeof ev.who === 'number' ? ev.who : ev.s;
  const tgt = typeof ev.tgt === 'number' ? ev.tgt : -1;
  const actorH = (who >= 0) ? G.humans.find(x => x.seat === who) : null;
  const tgtH = (tgt >= 0) ? G.humans.find(x => x.seat === tgt) : null;
  const actorLocal = MP.seat >= 0 && who === MP.seat;
  const targetLocal = MP.seat >= 0 && tgt === MP.seat;
  const ez = typeof ev.z === 'number' ? ev.z : me.z;
  const elat = typeof ev.lat === 'number' ? ev.lat : me.lat;
  const near = Math.abs(ez - me.z) <= 60 && fxInView(ez, elat, 75);
  const side = ev.side < 0 ? -1 : 1;
  switch (ev.e) {
    case 'hit':
      if (actorLocal) {
        combatHitFxAt(side, ev.attackClass || ev.kind, !!ev.over, ez, elat, ev.dmg || 0, true, actorH);
        if (actorH && typeof fxWeaponSlash === 'function') fxWeaponSlash(actorH, side, ev.attackClass || ev.kind || 'punch');
        comboMilestone(ev.combo || 0);
        uiPulseCombo();
      } else if (near) {
        combatHitFxAt(side, ev.attackClass || ev.kind, !!ev.over, ez, elat, ev.dmg || 0, false, actorH);
        if (actorH && typeof fxWeaponSlash === 'function') fxWeaponSlash(actorH, side, ev.attackClass || ev.kind || 'punch');
      }
      break;
    case 'hurt':
      if (targetLocal || near) hurtFxAt(side, ez, elat, ev.d || 0, !!ev.heavy, targetLocal);
      if (targetLocal) addFeed((ev.attackerName || '对手') + ' · ' + (ev.label || '命中') + ' 命中 你', 'bad');
      break;
    case 'blocked':
      if (actorLocal) { guardFxAt(side, ez, elat, 0, false); SFX.block(); fxHitStop(0.03); fxShake(0.16); fxHitFlash(0.1); }
      else if (near) guardFxAt(side, ez, elat, 0, false);
      break;
    case 'block':
      if (targetLocal || near) guardFxAt(side, ez, elat, ev.dmg || 0, targetLocal);
      break;
    case 'parry':
      if (targetLocal || near) parryFxAt(side, ez, elat, ev.pts || 0, ev.name, targetLocal, tgtH);
      break;
    case 'takedown': {
      const tier = ev.tier || 0, boss = !!ev.boss;
      const personal = actorLocal && ev.credited;
      if (personal) {
        wreckFxAt(tier, boss, ez, elat, actorH || me);
        if (typeof achRecordEvent === 'function') {
          if (boss) achRecordEvent('boss_ko', { mapId: activeMapId });
          if (ev.cause === 'parry') achRecordEvent('parry_ko');
        }
        if (typeof achSyncRunStats === 'function') achSyncRunStats(me);
        SFX.takedown(tier, boss);
        fxHitStop(tier >= 3 ? 0.14 : 0.09);
        fxShake(tier >= 3 ? 1.0 : 0.7);
        fxHitFlash(tier >= 3 ? 0.32 : 0.26);
        fxGlitch(tier >= 3 ? 0.5 : 0.34);
        fxChroma(0.74);
        fxCameraKick(tier >= 3 ? 0.7 : 0.45);
        addFeed((ev.label || ('击飞 · ' + (ev.name || '对手'))) + (ev.pts ? '  +' + fmtNum(ev.pts) : ''), tier >= 3 ? 'gold' : 'good');
        worldPop('击飞 +' + fmtNum(ev.pts || 0), centerX(ez) - elat, roadY(ez, elat) + 3.9, ez, 'kill');
        uiPulseCombo();
        if (boss && ev.firstBossDown !== false) {
          G.stats.bossDefeated = true;
          uiBanner((ev.name || mapBossName()) + ' · 陨落', mapBossSub(), 'boss');
          fxFlash(0.32); fxGlitch(0.8); fxChroma(1.0); fxSlowMo(0.9); fxShake(1.3); fxHitStop(0.18);
          fxRingAtPlayer(3.2, [1.0, 0.6, 0.2], 0.95, 0.8, 50, me);
          fxBurst(centerX(ez) - elat, roadY(ez, elat) + 1.5, ez, 38, [1.0, 0.72, 0.25], 24, { life: 1.2, up: 5 });
          addFeed((ev.name || mapBossName()) + '陨落  +2,200', 'boss');
          SFX.bossDown();
        }
      } else {
        if (near) {
          wreckFxAt(tier, boss, ez, elat, actorH);
          fxShake(tier >= 3 ? 0.25 : 0.15);
          SFX.takedown(tier, boss);
          if (ev.credited && ev.pts) addFeed((ev.label || ('击飞 · ' + (ev.name || '对手'))) + '  +' + fmtNum(ev.pts), tier >= 3 ? 'gold' : 'good');
          else if (!ev.credited) {
            if (boss) addFeed('翻车 · ' + (ev.name || mapBossName()), 'info');
            else addFeed('出局 · ' + (ev.name || '对手'), 'info');
          }
        }
      }
      break;
    }
    case 'crash': {
      const personal = targetLocal || actorLocal;
      if (personal || near) {
        const x = centerX(ez) - elat, y = roadY(ez, elat) + 1.2, wz = ez;
        fxBurst(x, y, wz, 24, [1.0, 0.45, 0.15], 18, { life: 0.85, up: 3 });
        fxBurst(x, y, wz, 12, [0.4, 0.85, 1.0], 14, { life: 0.6, up: 2 });
        fxGlow(x, y, wz, 2.1, [1.0, 0.6, 0.25], 0.72, 0.24, { kind: 3, rotVel: 5 });
        fxRing(x, y, wz, 1.0, [1.0, 0.5, 0.2], 0.85, 0.45, 34);
        fxSmoke(x, y, wz, 14, [0.22, 0.16, 0.32], 1.1, 5);
        worldPop('翻车', x, y + 2.2, wz, 'bigbad');
        if (personal) {
          G.fx.damageFlash = 1;
          fxShake(1.15); fxHitFlash(0.4); fxGlitch(0.42); fxChroma(0.8); fxSlowMo(0.6); fxHitStop(0.06); fxFlash(0.06);
          SFX.crash();
          addFeed('翻车 · ' + (ev.reason || ''), 'bad');
        } else {
          fxShake(0.25); SFX.crashSmall();
        }
      }
      break;
    }
    case 'respawn':
      if (targetLocal) {
        fxFlash(0.16); fxInvulnFx(me);
        uiBanner('重新上车', 'KEEP RIDING // 无敌 2 秒', 'small');
        addFeed('重新上车 · 继续暴走', 'info'); SFX.respawn();
      } else if (near) fxInvulnFx({ z: ez, lat: elat });
      break;
    case 'over':
      if (actorLocal) {
        uiBanner('超频暴走', 'OVERDRIVE // 伤害 ×1.6 · 氮气减半 · 极速提升', 'overdrive');
        fxFlash(0.22); fxHitFlash(0.2); fxGlitch(0.42); fxChroma(0.75); fxShake(0.48); fxSlowMo(0.35);
        if (typeof _overdriveBurstFx === 'function') _overdriveBurstFx(me.z, me.lat, actorH || me);
        else { fxRingAtPlayer(2.7, [1.0, 0.45, 0.1], 0.85, 0.6, 40, me); fxBurstAtPlayer(22, [1.0, 0.55, 0.15], 15, me); }
        SFX.overdrive(); addFeed('超频暴走 · OVERDRIVE', 'gold');
      } else if (near) {
        if (typeof _overdriveBurstFx === 'function') _overdriveBurstFx(ez, elat, actorH);
        else { fxRingAtPlayer(2.7, [1.0, 0.45, 0.1], 0.85, 0.6, 40, { z: ez, lat: elat }); fxBurstAtPlayer(22, [1.0, 0.55, 0.15], 15, { z: ez, lat: elat }); }
      }
      break;
    case 'overEnd':
      if (targetLocal) uiBanner('超频结束', 'OVERDRIVE COOLDOWN // 继续攒能量', 'small');
      break;
    case 'sector': {
      const d = DISTRICTS[(ev.i || 0) + 1];
      if (d && (targetLocal || actorLocal)) {
        uiBanner(d.name, '赛段突破 +500 // ' + d.tagline, 'sector', d.index, d.en);
        fxFlash(0.26); fxGlitch(0.32); fxChroma(0.5);
        addFeed('赛段突破 · ' + d.name + '  +500', 'good');
        SFX.sector(ev.i);
      } else if (d && near) {
        fxRingAtPlayer(2.4, d.a, 0.75, 0.5, 36, { z: ez, lat: elat });
      }
      break;
    }
    case 'pickup': {
      const ptype = MP_PICKUP_FX[ev.type] ? ev.type : 'nitro';
      const pfx = MP_PICKUP_FX[ptype];
      let popText = pfx.pop, feedText = pfx.feed;
      if (ptype === 'weapon') {
        // Cosmetic weapon equipped by the local player replaces the default bat text.
        const localP = G.player;
        const wpnName = (localP && typeof _weaponEquippedName === 'function') ? _weaponEquippedName(localP) : null;
        if (wpnName) {
          popText = wpnName + ' ×3';
          feedText = wpnName + ' · Q/E 双侧挥击强化 (3次命中)';
        }
      }
      if (targetLocal || near) {
        const x = centerX(ez) - elat, y = roadY(ez, elat) + 1.2, wz = ez;
        fxBurst(x, y, wz, 14, pfx.rgb, 9, { life: 0.5 });
        fxGlow(x, y, wz, 2.0, pfx.rgb, 0.9, 0.2, { kind: 3 });
        fxRing(x, y, wz, 0.6, pfx.rgb, 0.9, 0.32, 22);
        if (targetLocal) {
          SFX.pickup(ev.type);
          worldPop(popText, x, y + 1.1, wz, pfx.cls);
          addFeed(feedText, pfx.kind);
          const p = G.player;
          if (p) {
            if (!p.pickedNodes) p.pickedNodes = new Set();
            let bestPk = null, bestD = 1e9;
            for (let i = 0; i < G.pickups.length; i++) {
              const pk = G.pickups[i];
              if (pk.nodeId == null || pk.type !== ptype) continue;
              const dz = pk.z - ez, dl = pk.lat - elat;
              const d = dz * dz + dl * dl;
              if (d < bestD) { bestD = d; bestPk = pk; }
            }
            if (bestPk && bestD <= 9) p.pickedNodes.add(bestPk.nodeId);
          }
        }
      }
      break;
    }
    case 'itemUse': {
      if (ev.type === 'ram') {
        if (targetLocal || near) {
          const x = centerX(ez) - elat, y = roadY(ez, elat) + 1.2, wz = ez;
          fxBurst(x, y, wz, 26, [1.0, 0.55, 0.18], 18, { life: 0.7, up: 3 });
          fxRing(x, y, wz, 1.0, [1.0, 0.5, 0.15], 0.85, 0.45, 34);
          fxGlow(x, y, wz, 2.2, [1.0, 0.55, 0.2], 0.8, 0.24, { kind: 3, rotVel: 4 });
        }
        if (targetLocal) {
          SFX.itemUse('ram');
          fxShake(0.4);
          uiBanner('重装冲撞', 'JUGGERNAUT RAM // 无畏撞飞车流与路障 6s', 'small');
          addFeed('释放重装冲撞 · 6s 无畏冲锋', 'gold');
        }
      } else if (ev.type === 'emp') {
        if (targetLocal || near) {
          const x = centerX(ez) - elat, y = roadY(ez, elat) + 1.2, wz = ez;
          fxRing(x, y, wz, 1.2, [0.68, 0.35, 1.0], 0.9, 0.6, 55);
          fxRing(x, y, wz, 0.8, [0.85, 0.6, 1.0], 0.7, 0.45, 42);
          fxBurst(x, y, wz, 30, [0.68, 0.35, 1.0], 20, { life: 0.8, up: 2.5 });
          fxSparks(x, y, wz, 0, 0.6, 0, 24, [0.75, 0.45, 1.0], 16);
          SFX.itemUse('emp');
          fxShake(0.4);
        }
        if (targetLocal) {
          fxFlash(0.2);
          addFeed('释放电磁脉冲 · 清场震晕周围对手', 'cyan');
        }
      }
      break;
    }
    case 'shieldBreak': {
      if (targetLocal || near) {
        const x = centerX(ez) - elat, y = roadY(ez, elat) + 1.2, wz = ez;
        fxBurst(x, y, wz, 22, [0.25, 0.9, 1.0], 15, { life: 0.65, up: 2.5 });
        fxRing(x, y, wz, 0.9, [0.25, 0.9, 1.0], 0.9, 0.45, 30);
        fxGlow(x, y, wz, 2.0, [0.3, 0.9, 1.0], 0.85, 0.22, { kind: 3, rotVel: 4 });
      }
      if (targetLocal) {
        SFX.shieldBreak();
        fxShake(0.45);
        fxFlash(0.14);
        worldPop('护盾抵挡', centerX(ez) - elat, roadY(ez, elat) + 3.1, ez, 'shield');
        addFeed('能量护盾 · ' + (ev.reason || '抵挡撞击'), 'cyan');
      }
      break;
    }
    case 'ramSmash': {
      if (targetLocal || near) {
        const x = centerX(ez) - elat, y = roadY(ez, elat) + 1.2, wz = ez;
        fxSparks(x, y, wz, 0, 0.5, 0, 22, [1.0, 0.55, 0.18], 16);
        fxBurst(x, y, wz, 20, [1.0, 0.5, 0.15], 16, { life: 0.65, up: 2.5 });
        fxRing(x, y, wz, 0.8, [1.0, 0.5, 0.15], 0.8, 0.4, 28);
      }
      if (targetLocal) {
        SFX.itemUse('ramSmash');
        fxShake(0.4);
        worldPop(ev.kind === 'hazard' ? '冲撞粉碎' : '撞飞目标', centerX(ez) - elat, roadY(ez, elat) + 2.6, ez, 'ram');
      }
      break;
    }
    case 'empHit': {
      if (targetLocal || near) {
        const x = centerX(ez) - elat, y = roadY(ez, elat) + 1.2, wz = ez;
        fxSparks(x, y, wz, 0, 0.6, 0, 20, [0.7, 0.4, 1.0], 14);
      }
      if (targetLocal) {
        fxGlitch(0.45);
        fxChroma(0.6);
        fxShake(0.45);
        worldPop('EMP 减速', centerX(ez) - elat, roadY(ez, elat) + 2.8, ez, 'emp');
        addFeed('遭到电磁脉冲干扰 · 减速', 'bad');
      }
      break;
    }
    case 'near': {
      const nitroGain = Number(ev.nitro) || 0;
      const odGain = Number(ev.od) || 0;
      const newFx = ev.nitro !== undefined || ev.od !== undefined;
      if (targetLocal || near) {
        const x = centerX(ez) - elat, y = roadY(ez, elat) + 2.3, wz = ez;
        fxGlow(x, y - 0.7, wz, 0.8, [0.5, 0.85, 1.0], 0.5, 0.18, { kind: 2, rotVel: 3 });
        if (!newFx) worldPop(ev.text || ('闪避 +' + (ev.dodge || 85)), x, y, wz, 'dodge');
        if (newFx) fxSparks(x, y - 0.7, wz, 0, 0.5, -1, 12, [0.38, 0.8, 1.0], 9);
        if (targetLocal) {
          SFX.whoosh(newFx ? 1.35 : 1);
          if (newFx) {
            uiPulseNearGain(nitroGain > 0, odGain > 0);
            fxCameraKick(0.26);
            G.fx.boostVis = Math.max(G.fx.boostVis, 0.6);
            fxStreamlineAt(G.player);
          }
        }
      }
      break;
    }
    case 'windup':
      if (targetLocal) {
        if (ev.heavy) SFX.warn(side, !!ev.urgent); else SFX.enemyWindup(side);
      }
      break;
    case 'boost':
      if (targetLocal) SFX.nitro(!!ev.a);
      break;
    case 'aiRespawn':
      if (near) fxInvulnFx({ z: ez, lat: elat });
      break;
    case 'aiBubble': {
      const a = G.ais[ev.ai];
      if (a) {
        a.bubbleText = ev.text;
        a.bubbleTone = ev.tone;
        a.bubbleT = ev.dur || 3.0;
        a.bubbleMaxT = ev.dur || 3.0;
        a.bubbleId = ++G.bubbleSeq;
        if (ev.summon) {
          SFX.radioCall(!!ev.boss);
          addFeed(a.name + ' 呼叫支援！', ev.boss ? 'boss' : 'gold');
        }
      }
      break;
    }
    case 'aiNitro':
      if (near) SFX.aiNitro();
      break;
    case 'lightningTaunt': {
      const name = ev.name || '领跑者';
      const line = ev.text || '';
      uiBanner(name + '：' + line, '', 'lightning');
      addFeed('⚡ ' + name + '：' + line, 'gold');
      SFX.lightningTaunt();
      if (near) {
        const x = centerX(ez) - elat, y = roadY(ez, elat) + 1.2, wz = ez;
        const vcol = [0.76, 0.22, 1.0];
        fxRing(x, y, wz, 0.9, vcol, 0.9, 0.45, 34);
        fxRing(x, y, wz, 0.55, [0.96, 0.88, 1.0], 0.75, 0.32, 24);
        fxGlow(x, y + 1.0, wz, 0.65, vcol, 0.85, 0.5, { sizeY: 3.4, kind: 0, fadePow: 1.4 });
        fxBurst(x, y, wz, 20, vcol, 12, { life: 0.65, up: 3 });
        worldPop(line, centerX(ez) - elat, roadY(ez, elat) + 2.4, ez, 'lightning');
      }
      break;
    }
    case 'lightningStrike': {
      fxPurpleLightningAt(ez, elat);
      SFX.purpleLightning(targetLocal || near);
      const pstacks = Number(ev.prevStacks) || 0;
      const resTag = pstacks > 0 ? ' (抗性×' + pstacks + ')' : '';
      const pdmg = Number(ev.dmg) || 0;
      const tname = ev.targetName || '对手';
      const px = centerX(ez) - elat, py = roadY(ez, elat) + 2.2;
      if (ev.shieldBlocked) {
        addFeed('⚡ 紫色闪电劈碎 ' + tname + ' 护盾！', 'gold');
        worldPop('紫雷破盾', px, py, ez, 'lightning');
      } else {
        addFeed('⚡ 紫色闪电命中榜首 ' + tname + ' -' + pdmg + resTag, 'gold');
        worldPop('⚡紫雷 -' + pdmg + resTag, px, py, ez, 'lightning');
      }
      if (targetLocal && !ev.shieldBlocked) {
        G.fx.damageFlash = Math.max(G.fx.damageFlash, 0.85);
        fxGlitch(0.45); fxChroma(0.65); fxShake(0.65);
      }
      if (actorLocal) { fxShake(0.35); fxFlash(0.12); }
      break;
    }
  }
}
function mpGuestApplyMeta(msg) {
  if (!MP.active || MP.role !== 'guest' || !msg) return;
  const hs = msg.hs || [];
  const mySeat = typeof msg.you === 'number' ? msg.you : MP.seat;
  if (mySeat >= 0) MP.seat = mySeat;
  for (let i = 0; i < hs.length; i++) {
    const r = hs[i];
    const h = G.humans.find(x => x.seat === r[0]);
    if (!h) continue;
    const wasAlive = h.alive;
    h.alive = !!r[7];
    if (wasAlive && !h.alive) spawnWreck(h);
    h.crashTimer = r[8]; h.invuln = r[9]; h.blocking = !!r[10]; h.blockT = r[11]; h.parryLock = r[12]; h.hitFlinch = r[13];
    h.attackAnim = mpUnpackAnim(h, r[14]);
    h.combo = r[15]; h.comboTime = r[16]; h.maxCombo = r[17]; h.overdrive = r[18]; h.overdriveT = r[19];
    h.nitro = r[20]; h.health = r[21]; h.guard = r[22]; h.guardMax = r[23];
    h.boosting = !!r[24]; h.finished = !!r[25]; h.finishOrder = r[26]; h.finishTime = r[27];
    h.placement = r[28]; h.rank = r[29]; h.dropped = !!r[30]; h.connected = !h.dropped;
    h.itemSlot = r[31] || null;
    h.shieldT = r[32] || 0;
    h.weaponT = r[33] || 0;
    h.weaponCharges = r[34] || 0;
    h.ramT = r[35] || 0;
    h.empSlowT = r[36] || 0;
    h.drafting = !!r[37];
    h.draftT = r[37] ? 0.5 : 0;
    h.lightningSlowT = r[38] || 0;
    if (r[0] === MP.seat) {
      if (msg.st) h.stats = msg.st;
      if (msg.sc) h.score = msg.sc;
      bindStats(h);
      G.bikeIdx = h.bikeIdx;
    }
  }
  const ais = msg.ais || [];
  for (let i = 0; i < ais.length && i < G.ais.length; i++) {
    const r = ais[i], a = G.ais[i];
    const wasAlive = a.alive;
    a.alive = !!r[6];
    if (wasAlive && !a.alive) spawnWreck(a);
    a.finished = !!r[7]; a.finishTime = r[8]; a.finishOrder = r[9]; a.health = r[10];
    a.blocking = !!r[11]; a.hitFlinch = r[12];
    a.attackAnim = mpUnpackAnim(a, r[13]);
    a.stunT = r[14];
    if (r[15]) {
      const def = ATTACK_DEFS[r[15][0]];
      if (def) a.atk = { key: r[15][0], def, side: r[15][1], t: r[15][2], windupT: r[15][3], dur: r[15][4], hitTimes: [r[15][3]], nextHit: 0, missAwarded: false, target: null };
      else a.atk = null;
    } else a.atk = null;
    a.crashTimer = r[16] || 0;
    a.invuln = r[17] || 0;
    a.boosting = !!r[18];
    a.nitroKind = r[19] === 2 ? 'summon' : (r[19] === 1 ? 'nitro' : '');
    a.eliminated = !!r[20];
    a.lightningSlowT = r[21] || 0;
  }
  const tr = msg.tr || [];
  for (let i = 0; i < tr.length && i < G.traffic.length; i++) {
    const r = tr[i], car = G.traffic[i];
    car.wobble = r[2]; car.passed = !!r[3];
  }
  const pk = msg.pk || [];
  for (let i = 0; i < pk.length && i < G.pickups.length; i++) G.pickups[i].taken = !!pk[i];
  const hz = msg.hz || [];
  for (let i = 0; i < hz.length && i < G.hazards.length; i++) G.hazards[i].broken = !!hz[i];
  if (typeof msg.rt === 'number') G.raceTime = msg.rt;
  const evs = msg.ev || [];
  for (let i = 0; i < evs.length; i++) {
    const ev = evs[i];
    if (ev) mpGuestHandleEvent(ev);
  }
  const own = G.humans.find(x => x.seat === MP.seat);
  if (own) {
    G.player = own; own.isPlayer = true;
    bindStats(own);
    G.rank = own.rank || 1;
    if (typeof achSyncRunStats === 'function') achSyncRunStats(own);
    if (own.finished && !MP.ownFinishedSeen) {
      MP.ownFinishedSeen = true;
      if (G.state === 'race') uiBanner('冲线完成', 'FINISHED // 等待其他车手完赛', 'small');
    }
  }
  MP.metaSnap = msg;
}
function mpGuestVisual(now) {
  const A = MP.snapPrev, B = MP.snapCur;
  if (!B) return;
  let k = 1;
  if (A && A !== B && MP.tCur > MP.tPrev) k = clamp((((now - 50) - MP.tPrev) / (MP.tCur - MP.tPrev)), 0, 1);
  const hs = B.hs || [];
  for (let i = 0; i < hs.length; i++) {
    const rb = hs[i];
    const h = G.humans.find(x => x.seat === rb[0]);
    if (!h) continue;
    const ra = (A && A !== B && A.hs) ? A.hs.find(x => x[0] === rb[0]) : null;
    const p = ra || rb;
    h.z = p[1] + (rb[1] - p[1]) * k;
    h.lat = p[2] + (rb[2] - p[2]) * k;
    h.speed = p[3] + (rb[3] - p[3]) * k;
    h.lean = p[4] + (rb[4] - p[4]) * k;
    h.steerVis = p[5] + (rb[5] - p[5]) * k;
    h.wheelAngle = p[6] + (rb[6] - p[6]) * k;
  }
  const aisB = B.ais || [];
  const aisA = (A && A !== B) ? A.ais : null;
  for (let i = 0; i < aisB.length && i < G.ais.length; i++) {
    const rb = aisB[i], a = G.ais[i];
    const ra = (aisA && aisA[i]) ? aisA[i] : rb;
    a.z = ra[0] + (rb[0] - ra[0]) * k;
    a.lat = ra[1] + (rb[1] - ra[1]) * k;
    a.speed = ra[2] + (rb[2] - ra[2]) * k;
    a.lean = ra[3] + (rb[3] - ra[3]) * k;
    a.steerVis = ra[4] + (rb[4] - ra[4]) * k;
    a.wheelAngle = ra[5] + (rb[5] - ra[5]) * k;
  }
  const trB = B.tr || [];
  const trA = (A && A !== B) ? A.tr : null;
  for (let i = 0; i < trB.length && i < G.traffic.length; i++) {
    const rb = trB[i], car = G.traffic[i];
    const ra = (trA && trA[i]) ? trA[i] : rb;
    car.curZ = ra[0] + (rb[0] - ra[0]) * k;
    car.lat = ra[1] + (rb[1] - ra[1]) * k;
    car.wobble = ra[2] + (rb[2] - ra[2]) * k;
  }
}
function mpGuestFrame(dtReal) {
  if (!MP.active || MP.role !== 'guest') return;
  const now = performance.now();
  if (MP.snapCur && MP.metaSnap !== MP.snapCur) mpGuestApplyMeta(MP.snapCur);
  const frozen = G.fx.hitStop > 0;
  const activeSlowMo = !frozen && G.fx.slowMo > 0;
  const visDt = frozen ? dtReal * 0.15 : (activeSlowMo ? dtReal * 0.36 : dtReal);
  if (MP.snapCur && !frozen) mpGuestVisual(now);
  if (G.fx.hitStop > 0) G.fx.hitStop = Math.max(0, G.fx.hitStop - dtReal);
  if (G.fx.slowMo > 0) G.fx.slowMo = Math.max(0, G.fx.slowMo - dtReal);
  G.time += frozen ? 0 : visDt;
  if (!frozen) {
    updateWrecks(visDt);
    if (G.player && G.player.alive) emitRiderFX(G.player, visDt, true);
    for (const ai of G.ais) {
      if (ai.alive) emitAIBikeGlow(ai, visDt);
    }
    updateParticles(visDt);
  } else updateParticles(visDt);
  // Bubble countdown is UI timing; keep it ticking during local hitstop so guest tags expire on real time.
  for (const ai of G.ais) ai.bubbleT = Math.max(0, (ai.bubbleT || 0) - dtReal);
  SFX.engine(G.player, dtReal);
  if (MP.leaveOpen || MP.waiting) return;
  MP.inputAcc += dtReal;
  if (MP.inputAcc > 0.2) MP.inputAcc = 0.2;
  if (MP.inputAcc >= 1 / 30) {
    MP.inputAcc = MP.inputAcc % (1 / 30);
    if (MP.connDc && MP.connDc.readyState === 'open') {
      const K = INPUT.keys;
      const pack = [
        (K.KeyW || K.ArrowUp) ? 1 : 0,
        (K.KeyS || K.ArrowDown) ? 1 : 0,
        (K.KeyA || K.ArrowLeft) ? 1 : 0,
        (K.KeyD || K.ArrowRight) ? 1 : 0,
        (K.ShiftLeft || K.ShiftRight) ? 1 : 0,
        K.Space ? 1 : 0,
      ];
      try { MP.connDc.send(JSON.stringify({ t: 'in', k: pack })); } catch (e) { /* ignore */ }
    }
  }
}
function mpGuestAct(side) {
  if (!MP.active || MP.role !== 'guest' || MP.leaveOpen || MP.waiting) return;
  if (G.state !== 'race' || !MP.joined) return;
  if (G.player && G.player.alive && !G.player.attackAnim && !G.player.blocking) SFX.swing((G.player.weaponCharges || 0) > 0 ? 'bat' : (side < 0 ? 'punch' : 'kick'));
  if (MP.connDc && MP.connDc.readyState === 'open') {
    try { MP.connDc.send(JSON.stringify({ t: 'act', a: 'atk', side: side < 0 ? -1 : 1 })); } catch (e) { /* ignore */ }
  }
}
function mpGuestUseItem() {
  if (!MP.active || MP.role !== 'guest' || MP.leaveOpen || MP.waiting) return;
  if (G.state !== 'race' || !MP.joined) return;
  if (MP.connDc && MP.connDc.readyState === 'open') {
    try { MP.connDc.send(JSON.stringify({ t: 'item' })); } catch (e) { /* ignore */ }
  }
}
