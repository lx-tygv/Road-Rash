// Road Rash Workbench — preview recipe validator & executor (zero dependencies).
// Shared by the workbench SPA (app.js) and the screenshot preview page (preview.html).
// Only whitelisted operations are supported; no arbitrary JavaScript is evaluated.
// Importable from Node for validation-only checks (no browser globals at top level).

export const GAME_URL = '/game/Road%20Rash.html';
export const RECIPE_MAX_STEPS = 64;

export const RECIPE_KEY_CODES = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE', 'KeyF', 'ShiftLeft', 'ShiftRight', 'Space'];
export const RECIPE_FX_KEYS = ['shake', 'hitStop', 'slowMo', 'flash', 'hitFlash', 'glitch', 'chroma', 'letterbox', 'fade', 'damageFlash', 'lightning', 'camKick', 'boostVis', 'overdriveFlash'];
export const RECIPE_PLAYER_KEYS = ['overdriveT', 'overdrive', 'health', 'nitro', 'ramT', 'shieldT', 'weaponT', 'weaponCharges'];
export const RECIPE_EQUIP_SLOTS = ['head', 'back', 'weapon', 'fxBoost', 'fxCombat', 'fxAura'];
export const RECIPE_WARDROBE_SLOTS = RECIPE_EQUIP_SLOTS;
export const RECIPE_STATES = ['title', 'countdown', 'race', 'finish', 'results', 'paused'];
export const STAGE_KINDS = ['discrete', 'continuous'];
export const STAGE_CARRIERS = ['none', 'rider', 'weapon', 'rider+weapon'];
export const STAGE_ENV_COMPONENTS = [
  'sky', 'stars', 'clouds', 'moon', 'lightning', 'rain', 'road', 'road-puddles', 'road-lane',
  'road-tunnel', 'road-finish', 'city', 'city-windows', 'city-shop', 'city-neon', 'signs',
  'boards', 'board-glitch', 'board-holo', 'board-warning', 'board-ring', 'holo', 'props',
  'maglev', 'atmosphere', 'theme',
];
export const STAGE_UI_CONTEXTS = [
  'world-pop', 'banner', 'feed', 'hud', 'title', 'countdown', 'finish', 'results', 'toast', 'wardrobe',
];
export const PREVIEW_TRIGGER_ACTIONS = [
  'fx.ai.exhaust-glow', 'fx.combat.parry', 'fx.combat.block', 'fx.combat.hurt',
  'fx.crash.player-wreck', 'fx.emitter.flare', 'fx.particle.streamline-ribbon',
  'fx.shield.break', 'fx.streamline.ribbons',
  'ui.hud.combo-pulse', 'ui.hud.combo-bump', 'ui.hud.near-gain-pulse', 'ui.hud.near-gain-flash',
  'ui.hud.item-slot-ram', 'ui.hud.item-slot-emp', 'ui.hud.threat-arrow', 'ui.hud.progress-down',
  'ui.radio.off-screen-callout', 'ui.world.speech-bubble', 'ui.world.windup-alert',
  'ui.wardrobe.fx-fire', 'ui.wardrobe.cheat-pulse',
];
const STAGE_FIELDS = ['kind', 'target', 'carrier', 'components', 'context', 'targetSelector', 'contextSelector', 'loopMs', 'retrigger'];
const STAGE_SELECTOR_RE = /^[#.A-Za-z0-9_\-\s,>\[\]="':]+$/;
export const RECIPE_OPS = [
  'waitReady', 'wait', 'setQuality', 'start', 'skipCountdown', 'warp', 'unlockAll', 'equip',
  'previewRiderFx', 'lightning', 'finishNow', 'results', 'keys', 'setFx', 'setPlayer', 'waitState',
  'openWardrobe', 'closeWardrobe', 'unlockAch', 'resetAch', 'clearAchToasts', 'previewTrigger',
  'previewPose',
];

export class RecipeError extends Error {
  constructor(message) {
    super(message);
    this.name = 'RecipeError';
  }
}

const OP_PARAMS = {
  waitReady: { timeoutMs: { kind: 'number', min: 100, max: 10000 } },
  wait: { ms: { kind: 'number', min: 0, max: 5000, required: true } },
  setQuality: { id: { kind: 'enum', values: ['ultra', 'high', 'fast'], required: true } },
  start: { bike: { kind: 'int', min: 0, max: 2 } },
  skipCountdown: {},
  warp: { z: { kind: 'number', required: true }, lat: { kind: 'number' }, spread: { kind: 'number' } },
  unlockAll: {},
  equip: {
    slot: { kind: 'enum', values: RECIPE_EQUIP_SLOTS, required: true },
    id: { kind: 'string', required: true },
  },
  previewRiderFx: { kind: { kind: 'enum', values: ['weapon', 'boost', 'aura', 'combat'], required: true } },
  lightning: {},
  finishNow: {},
  results: {},
  keys: {
    keys: { kind: 'keyArray', required: true },
    holdMs: { kind: 'number', min: 0, max: 10000 },
  },
  setFx: {
    key: { kind: 'enum', values: RECIPE_FX_KEYS, required: true },
    value: { kind: 'number', required: true, absMax: 1000 },
  },
  setPlayer: {
    key: { kind: 'enum', values: RECIPE_PLAYER_KEYS, required: true },
    value: { kind: 'number', required: true, absMax: 1000 },
  },
  waitState: {
    state: { kind: 'enum', values: RECIPE_STATES, required: true },
    timeoutMs: { kind: 'number', min: 1, max: 10000 },
  },
  openWardrobe: {
    tab: { kind: 'enum', values: ['ach', 'cos'] },
    slot: { kind: 'enum', values: RECIPE_WARDROBE_SLOTS },
  },
  closeWardrobe: {},
  unlockAch: {
    id: { kind: 'string', required: true },
    diff: { kind: 'enum', values: ['standard', 'hell'] },
  },
  resetAch: {},
  clearAchToasts: {},
  previewTrigger: { action: { kind: 'enum', values: PREVIEW_TRIGGER_ACTIONS, required: true } },
  previewPose: {
    speed: { kind: 'number', min: 0, max: 140 },
    z: { kind: 'number', min: 0, max: 10000 },
    lat: { kind: 'number', absMax: 10 },
    latVel: { kind: 'number', absMax: 20 },
    lean: { kind: 'number', absMax: 1 },
    steerVis: { kind: 'number', absMax: 1 },
    time: { kind: 'number', min: 0, max: 1000 },
    lightning: { kind: 'number', min: 0, max: 2 },
    camLat: { kind: 'number', absMax: 20 },
    camDist: { kind: 'number', min: 1, max: 50 },
    camFov: { kind: 'number', min: 20, max: 120 },
    health: { kind: 'number', min: 0, max: 1000 },
  },
};

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function hasOwn(obj, key) {
  return Object.prototype.hasOwnProperty.call(obj, key);
}

// ---------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------

export function validatePreviewUrl(url) {
  if (typeof url !== 'string') return 'preview.url must be a string';
  if (url.length > 2048) return 'preview.url is too long';
  if (/[\s#\\]/.test(url)) return 'preview.url must not contain whitespace, "#" or "\\"';
  if (/[\u0000-\u001f\u007f]/.test(url)) return 'preview.url must not contain control characters';
  if (url.startsWith('/')) return 'preview.url must be a relative query string (no leading "/")';
  if (url.includes('://') || url.includes('//')) return 'preview.url must not contain "://" or "//"';
  return null;
}

export function buildGameUrl(url) {
  const err = validatePreviewUrl(url == null ? '' : url);
  if (err) throw new RecipeError(err);
  let query = typeof url === 'string' ? url : '';
  if (query.startsWith('?')) query = query.slice(1);
  return query ? `${GAME_URL}?${query}` : GAME_URL;
}

function checkParam(value, spec) {
  switch (spec.kind) {
    case 'enum':
      return spec.values.includes(value) ? null : `must be one of ${spec.values.join('|')}`;
    case 'number':
    case 'int': {
      if (typeof value !== 'number' || !Number.isFinite(value)) return 'must be a finite number';
      if (spec.kind === 'int' && !Number.isInteger(value)) return 'must be an integer';
      if (spec.min !== undefined && value < spec.min) return `must be >= ${spec.min}`;
      if (spec.max !== undefined && value > spec.max) return `must be <= ${spec.max}`;
      if (spec.absMax !== undefined && Math.abs(value) > spec.absMax) return `must satisfy abs(value) <= ${spec.absMax}`;
      return null;
    }
    case 'string':
      if (typeof value !== 'string') return 'must be a string';
      if (!value.trim()) return 'must be a non-empty string';
      return null;
    case 'keyArray': {
      if (!Array.isArray(value)) return 'must be an array of key codes';
      if (value.length < 1 || value.length > 6) return 'must contain 1..6 key codes';
      for (const code of value) {
        if (typeof code !== 'string' || !RECIPE_KEY_CODES.includes(code)) {
          return `contains unsupported key code ${JSON.stringify(code)} (allowed: ${RECIPE_KEY_CODES.join(', ')})`;
        }
      }
      return null;
    }
    default:
      return null;
  }
}

function validateStep(step, index, errors) {
  const prefix = `steps[${index}]`;
  if (!isPlainObject(step)) {
    errors.push(`${prefix}: must be an object`);
    return;
  }
  const op = step.op;
  if (typeof op !== 'string') {
    errors.push(`${prefix}: "op" must be a string`);
    return;
  }
  const schema = OP_PARAMS[op];
  if (!schema) {
    errors.push(`${prefix}: unknown op "${op}"`);
    return;
  }
  for (const key of Object.keys(step)) {
    if (key === 'op') continue;
    if (!hasOwn(schema, key)) errors.push(`${prefix} (${op}): unknown parameter "${key}"`);
  }
  for (const [key, spec] of Object.entries(schema)) {
    const present = hasOwn(step, key);
    if (!present) {
      if (spec.required) errors.push(`${prefix} (${op}): missing required parameter "${key}"`);
      continue;
    }
    const problem = checkParam(step[key], spec);
    if (problem) errors.push(`${prefix} (${op}): "${key}" ${problem}`);
  }
}

export function validateRecipe(recipe) {
  const errors = [];
  if (!isPlainObject(recipe)) return { ok: false, errors: ['recipe must be an object'] };
  const mode = recipe.mode;
  if (mode !== 'live' && mode !== 'image-only') {
    return { ok: false, errors: ['recipe.mode must be "live" or "image-only"'] };
  }
  if (mode === 'image-only') {
    // image-only may omit or null url/steps; if present and non-empty they must still be well-formed.
    if (recipe.url !== undefined && recipe.url !== null && recipe.url !== '') {
      const urlError = validatePreviewUrl(recipe.url);
      if (urlError) errors.push(urlError);
    }
    if (recipe.steps !== undefined && recipe.steps !== null) {
      if (!Array.isArray(recipe.steps)) {
        errors.push('preview.steps must be an array when present');
      } else if (recipe.steps.length > 0) {
        if (recipe.steps.length > RECIPE_MAX_STEPS) {
          errors.push(`preview.steps must have at most ${RECIPE_MAX_STEPS} steps (got ${recipe.steps.length})`);
        } else {
          recipe.steps.forEach((step, i) => validateStep(step, i, errors));
        }
      }
    }
    return { ok: errors.length === 0, errors };
  }
  // live
  if (typeof recipe.url !== 'string') {
    errors.push('preview.url is required for live preview and must be a string');
  } else {
    const urlError = validatePreviewUrl(recipe.url);
    if (urlError) errors.push(urlError);
  }
  if (!Array.isArray(recipe.steps)) {
    errors.push('preview.steps is required for live preview and must be an array');
  } else if (recipe.steps.length === 0) {
    errors.push('preview.steps must contain at least 1 step for live preview');
  } else if (recipe.steps.length > RECIPE_MAX_STEPS) {
    errors.push(`preview.steps must have at most ${RECIPE_MAX_STEPS} steps (got ${recipe.steps.length})`);
  } else {
    recipe.steps.forEach((step, i) => validateStep(step, i, errors));
  }
  return { ok: errors.length === 0, errors };
}

// ---------------------------------------------------------------------------
// Executor
// ---------------------------------------------------------------------------

function nowMs() {
  if (typeof performance !== 'undefined' && performance && typeof performance.now === 'function') return performance.now();
  return Date.now();
}

function firstLine(value) {
  const text = value == null ? '' : String(value);
  const idx = text.indexOf('\n');
  return idx >= 0 ? text.slice(0, idx) : text;
}

function abortError() {
  const err = new Error('recipe aborted');
  err.name = 'AbortError';
  return err;
}

function throwIfAborted(signal) {
  if (signal && signal.aborted) throw abortError();
}

function delayMs(ms, signal) {
  if (!(ms > 0)) {
    throwIfAborted(signal);
    return Promise.resolve();
  }
  return new Promise((resolve, reject) => {
    let timer = null;
    const onAbort = () => {
      if (timer !== null) clearTimeout(timer);
      reject(abortError());
    };
    if (signal) {
      if (signal.aborted) {
        onAbort();
        return;
      }
      signal.addEventListener('abort', onAbort, { once: true });
    }
    timer = setTimeout(() => {
      if (signal) signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
  });
}

function waitForCondition(check, timeoutMs, signal) {
  return new Promise((resolve, reject) => {
    let settled = false;
    let interval = null;
    const start = nowMs();
    const cleanup = () => {
      if (interval !== null) {
        clearInterval(interval);
        interval = null;
      }
      if (signal) signal.removeEventListener('abort', onAbort);
    };
    const settle = (ok) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(ok);
    };
    const onAbort = () => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(abortError());
    };
    if (signal) {
      if (signal.aborted) {
        onAbort();
        return;
      }
      signal.addEventListener('abort', onAbort, { once: true });
    }
    const tick = () => {
      let ok = false;
      try {
        ok = !!check();
      } catch {
        ok = false;
      }
      if (ok) {
        settle(true);
        return;
      }
      if (nowMs() - start >= timeoutMs) settle(false);
    };
    tick();
    if (!settled) interval = setInterval(tick, 25);
  });
}

function waitForGame(iframe, timeoutMs, signal) {
  return new Promise((resolve, reject) => {
    let settled = false;
    let interval = null;
    const start = nowMs();
    const cleanup = () => {
      if (interval !== null) {
        clearInterval(interval);
        interval = null;
      }
      if (signal) signal.removeEventListener('abort', onAbort);
    };
    const settle = (fn, value) => {
      if (settled) return;
      settled = true;
      cleanup();
      if (fn === 'resolve') resolve(value);
      else reject(value);
    };
    const onAbort = () => settle('reject', abortError());
    if (signal) {
      if (signal.aborted) {
        onAbort();
        return;
      }
      signal.addEventListener('abort', onAbort, { once: true });
    }
    const check = () => {
      let win = null;
      try {
        win = iframe.contentWindow;
      } catch {
        win = null;
      }
      if (win && win.__loopErr) {
        settle('reject', new RecipeError('game loop error: ' + firstLine(win.__loopErr)));
        return true;
      }
      const game = win && win.__game;
      if (game && game.G && typeof game.G.state === 'string') {
        settle('resolve', win);
        return true;
      }
      return false;
    };
    if (check()) return;
    interval = setInterval(() => {
      if (check()) return;
      if (nowMs() - start >= timeoutMs) {
        let where = '<iframe>';
        try {
          where = iframe.src || (iframe.getAttribute && iframe.getAttribute('src')) || where;
        } catch {
          /* keep generic label */
        }
        settle('reject', new RecipeError(`timed out after ${timeoutMs}ms waiting for game readiness (__game / G.state) in ${where}`));
      }
    }, 25);
  });
}

function getGame(iframe) {
  let win = null;
  try {
    win = iframe && iframe.contentWindow;
  } catch {
    win = null;
  }
  if (!win) throw new RecipeError('preview iframe has no contentWindow');
  const game = win.__game;
  if (!game) throw new RecipeError('__game is not available in the preview iframe (game not ready)');
  if (!game.G) throw new RecipeError('__game.G is not available in the preview iframe');
  return { win, game };
}

function getDoc(iframe) {
  let doc = null;
  try {
    doc = iframe && iframe.contentDocument;
  } catch {
    doc = null;
  }
  if (!doc) throw new RecipeError('preview iframe document is not accessible (same-origin iframe required)');
  return doc;
}

function requireFn(game, name, op) {
  if (typeof game[name] !== 'function') {
    throw new Error(`__game.${name}() is not available (op "${op}")`);
  }
}

function isStageIsolatedUi(doc) {
  const root = doc && doc.documentElement;
  return !!(root && root.classList && root.classList.contains('wb-pv-ui') && root.classList.contains('wb-pv-bg-off'));
}

function isDrawerVisible(doc) {
  if (!doc) return false;
  const el = doc.getElementById('wardrobe-drawer');
  if (!el) return false;
  if (el.classList && el.classList.contains('hidden')) return false;
  const view = doc.defaultView || (el.ownerDocument && el.ownerDocument.defaultView);
  if (view && typeof view.getComputedStyle === 'function') {
    const cs = view.getComputedStyle(el);
    if (cs && cs.display === 'none') return false;
    // Stage isolation hides non-target ancestors with visibility:hidden; the drawer is still logically open.
    if (cs && cs.visibility === 'hidden' && !isStageIsolatedUi(doc)) return false;
  }
  return true;
}

function isDrawerHidden(doc) {
  if (!doc) return false;
  const el = doc.getElementById('wardrobe-drawer');
  if (!el) return true; // no drawer in DOM counts as hidden
  if (el.classList && el.classList.contains('hidden')) return true;
  const view = doc.defaultView || (el.ownerDocument && el.ownerDocument.defaultView);
  if (view && typeof view.getComputedStyle === 'function') {
    const cs = view.getComputedStyle(el);
    if (cs && cs.display === 'none') return true;
    if (cs && cs.visibility === 'hidden' && !isStageIsolatedUi(doc)) return true;
  }
  return false;
}

function keyValueForCode(code) {
  if (code === 'Space') return ' ';
  if (code === 'ShiftLeft' || code === 'ShiftRight') return 'Shift';
  if (code.startsWith('Key')) return code.slice(3).toLowerCase();
  return code;
}

function dispatchKey(win, type, code) {
  const Ctor = win.KeyboardEvent;
  if (typeof Ctor !== 'function') throw new Error('KeyboardEvent is not available in the preview iframe');
  const ev = new Ctor(type, {
    code,
    key: keyValueForCode(code),
    bubbles: true,
    cancelable: true,
    repeat: false,
  });
  win.dispatchEvent(ev);
}

async function runKeys(win, step, signal) {
  const pressed = [];
  try {
    for (const code of step.keys) {
      dispatchKey(win, 'keydown', code);
      pressed.push(code);
    }
    const holdMs = step.holdMs === undefined ? 0 : step.holdMs;
    if (holdMs > 0) await delayMs(holdMs, signal);
  } finally {
    for (let i = pressed.length - 1; i >= 0; i--) {
      try {
        dispatchKey(win, 'keyup', pressed[i]);
      } catch {
        /* keep releasing remaining keys */
      }
    }
  }
}

async function waitState(iframe, targetState, timeoutMs, signal) {
  const start = nowMs();
  for (;;) {
    throwIfAborted(signal);
    let win = null;
    try {
      win = iframe.contentWindow;
    } catch {
      win = null;
    }
    if (win && win.__loopErr) throw new RecipeError('game loop error: ' + firstLine(win.__loopErr));
    const game = win && win.__game;
    const current = game && game.G ? game.G.state : undefined;
    if (current === targetState) return;
    if (nowMs() - start >= timeoutMs) {
      throw new Error(`timed out after ${timeoutMs}ms waiting for state "${targetState}" (current state: "${String(current)}")`);
    }
    await delayMs(25, signal);
  }
}

async function openWardrobe(iframe, game, step, signal) {
  if (game.G.state !== 'title') {
    throw new Error(`openWardrobe requires G.state === "title" (current state: "${String(game.G.state)}")`);
  }
  requireFn(game, 'openWardrobe', step.op);
  const doc = getDoc(iframe);
  const tab = step.tab || 'ach';
  const slot = step.slot || null;
  game.openWardrobe(tab, slot);
  const visible = await waitForCondition(() => isDrawerVisible(doc), 1500, signal);
  if (!visible) {
    const reason = !doc.getElementById('wardrobe-drawer') ? '#wardrobe-drawer not found' : '#wardrobe-drawer remained hidden';
    throw new Error(`openWardrobe(${JSON.stringify(tab)}, ${JSON.stringify(slot)}) did not show the wardrobe drawer within 1500ms (${reason})`);
  }
}

async function closeWardrobe(iframe, game, signal) {
  requireFn(game, 'closeWardrobe', 'closeWardrobe');
  const doc = getDoc(iframe);
  game.closeWardrobe();
  const hidden = await waitForCondition(() => isDrawerHidden(doc), 1500, signal);
  if (!hidden) {
    throw new Error('closeWardrobe() did not hide the wardrobe drawer (#wardrobe-drawer) within 1500ms');
  }
}

async function executeStep(iframe, step, signal) {
  const { win, game } = getGame(iframe);
  if (win.__loopErr) throw new RecipeError('game loop error: ' + firstLine(win.__loopErr));
  switch (step.op) {
    case 'waitReady':
      // Readiness was already awaited before steps started.
      return;
    case 'wait':
      await delayMs(step.ms, signal);
      return;
    case 'setQuality': {
      requireFn(game, 'setQuality', step.op);
      const ok = game.setQuality(step.id);
      if (ok === false) throw new Error(`setQuality(${JSON.stringify(step.id)}) returned false (unknown quality tier)`);
      return;
    }
    case 'start': {
      requireFn(game, 'start', step.op);
      if (step.bike !== undefined) game.start(step.bike);
      else game.start();
      return;
    }
    case 'skipCountdown':
      requireFn(game, 'skipCountdown', step.op);
      game.skipCountdown();
      return;
    case 'warp':
      requireFn(game, 'warp', step.op);
      game.warp(step.z, step.lat, step.spread);
      return;
    case 'unlockAll':
      requireFn(game, 'unlockAllAch', step.op);
      game.unlockAllAch();
      return;
    case 'equip': {
      requireFn(game, 'equipCosmetic', step.op);
      const ok = game.equipCosmetic(step.slot, step.id);
      if (ok !== true) {
        throw new Error(`equipCosmetic(${JSON.stringify(step.slot)}, ${JSON.stringify(step.id)}) returned ${String(ok)}; expected true (item may be locked — call unlockAll first)`);
      }
      return;
    }
    case 'previewRiderFx':
      requireFn(game, 'previewRiderFx', step.op);
      game.previewRiderFx(step.kind);
      return;
    case 'previewTrigger': {
      requireFn(game, 'previewTrigger', step.op);
      const ok = game.previewTrigger(step.action);
      if (ok === false) throw new Error(`previewTrigger(${JSON.stringify(step.action)}) returned false`);
      return;
    }
    case 'lightning': {
      const pst = typeof game.previewStageState === 'function' ? game.previewStageState() : null;
      if (pst && pst.enabled && pst.target === 'fx.particle.shock-ring' && typeof game.previewTrigger === 'function') {
        const ok = game.previewTrigger('fx.particle.shock-ring');
        if (ok === false) throw new Error('previewTrigger("fx.particle.shock-ring") returned false');
        return;
      }
      requireFn(game, 'triggerPurpleLightning', step.op);
      game.triggerPurpleLightning(game.G.player);
      return;
    }
    case 'finishNow':
      requireFn(game, 'finishNow', step.op);
      game.finishNow();
      return;
    case 'results':
      requireFn(game, 'results', step.op);
      game.results();
      return;
    case 'keys':
      return runKeys(win, step, signal);
    case 'setFx': {
      const fx = game.G.fx;
      if (!fx || typeof fx !== 'object') throw new Error('G.fx is not available');
      fx[step.key] = step.value;
      return;
    }
    case 'setPlayer': {
      const player = game.G.player;
      if (!player || typeof player !== 'object') throw new Error('G.player is not available');
      const pst = typeof game.previewStageState === 'function' ? game.previewStageState() : null;
      if (pst && pst.enabled && pst.target === 'fx.overdrive.activation' && step.key === 'overdrive' && typeof game.previewTrigger === 'function') {
        const ok = game.previewTrigger('fx.overdrive.activation');
        if (ok === false) throw new Error('previewTrigger("fx.overdrive.activation") returned false');
        return;
      }
      player[step.key] = step.value;
      return;
    }
    case 'waitState':
      return waitState(iframe, step.state, step.timeoutMs === undefined ? 5000 : step.timeoutMs, signal);
    case 'openWardrobe':
      return openWardrobe(iframe, game, step, signal);
    case 'closeWardrobe':
      return closeWardrobe(iframe, game, signal);
    case 'unlockAch': {
      requireFn(game, 'unlockAch', step.op);
      const diff = step.diff || 'standard';
      const ok = game.unlockAch(step.id, { diff });
      if (ok !== true) {
        throw new Error(`unlockAch(${JSON.stringify(step.id)}, { diff: ${JSON.stringify(diff)} }) returned ${String(ok)}; expected true (invalid id, already unlocked, or hellOnly mismatch)`);
      }
      return;
    }
    case 'resetAch':
      requireFn(game, 'resetAch', step.op);
      game.resetAch();
      return;
    case 'clearAchToasts':
      requireFn(game, 'clearAchToasts', step.op);
      game.clearAchToasts();
      return;
    case 'previewPose': {
      requireFn(game, 'previewPose', step.op);
      const pst = typeof game.previewStageState === 'function' ? game.previewStageState() : null;
      if (!pst || !pst.enabled || pst.layer !== 'env') throw new Error('previewPose requires an active env preview stage');
      game.previewPose(step);
      return;
    }
    default:
      throw new RecipeError(`unsupported op "${step.op}"`);
  }
}

export function validateStage(stage, entry) {
  const errors = [];
  if (!isPlainObject(stage)) return { ok: false, errors: ['preview.stage missing'] };
  for (const key of Object.keys(stage)) {
    if (!STAGE_FIELDS.includes(key)) errors.push(`preview.stage: unknown field "${key}"`);
  }
  if (!STAGE_KINDS.includes(stage.kind)) errors.push(`preview.stage.kind must be one of ${STAGE_KINDS.join('|')}`);
  if (typeof stage.target !== 'string' || !stage.target.trim()) errors.push('preview.stage.target must be a non-empty string');
  else if (entry && typeof entry.id === 'string' && stage.target !== entry.id) errors.push(`preview.stage.target must equal ${entry.id}`);
  const layer = entry && typeof entry.layer === 'string' ? entry.layer : '';
  if (stage.carrier !== undefined) {
    if (!STAGE_CARRIERS.includes(stage.carrier)) errors.push(`preview.stage.carrier must be one of ${STAGE_CARRIERS.join('|')}`);
    else if (layer !== 'fx' && layer !== 'cosmetic' && stage.carrier !== 'none') errors.push('preview.stage.carrier only valid for fx/cosmetic');
  }
  if (stage.loopMs !== undefined) {
    if (typeof stage.loopMs !== 'number' || !Number.isFinite(stage.loopMs)) errors.push('preview.stage.loopMs must be a finite number');
    else if (stage.loopMs < 300 || stage.loopMs > 10000) errors.push('preview.stage.loopMs must be within 300..10000');
  }
  if (layer === 'env') {
    if (!Array.isArray(stage.components) || !stage.components.length) errors.push('env preview.stage requires non-empty components');
    else for (const c of stage.components) if (!STAGE_ENV_COMPONENTS.includes(c)) errors.push(`unsupported env component "${String(c)}"`);
  } else if (stage.components !== undefined) errors.push('preview.stage.components only valid for env');
  if (layer === 'ui') {
    if (!STAGE_UI_CONTEXTS.includes(stage.context)) errors.push(`preview.stage.context must be one of ${STAGE_UI_CONTEXTS.join('|')}`);
    for (const field of ['targetSelector', 'contextSelector']) {
      const v = stage[field];
      if (typeof v !== 'string' || !v.trim()) errors.push(`preview.stage.${field} must be a non-empty selector`);
      else if (!STAGE_SELECTOR_RE.test(v.trim()) || v.includes('<')) errors.push(`preview.stage.${field} contains unsafe selector characters`);
    }
  } else {
    for (const field of ['context', 'targetSelector', 'contextSelector']) {
      if (stage[field] !== undefined) errors.push(`preview.stage.${field} only valid for ui`);
    }
  }
  if (stage.retrigger !== undefined) {
    if (!Array.isArray(stage.retrigger)) errors.push('preview.stage.retrigger must be an array');
    else {
      if (stage.retrigger.length > 16) errors.push('preview.stage.retrigger exceeds max 16 steps');
      const retriggerErrors = [];
      for (let i = 0; i < stage.retrigger.length; i++) validateStep(stage.retrigger[i], i, retriggerErrors);
      for (const msg of retriggerErrors) errors.push(msg.replace(/^steps\[/, 'preview.stage.retrigger['));
    }
  }
  return { ok: errors.length === 0, errors };
}

/**
 * Execute a validated live preview recipe inside a same-origin iframe.
 * Always waits for contentWindow.__game + G.state before running steps.
 * opts: { signal?: AbortSignal, readyTimeoutMs?: number, onStep?: (step, index, total) => void }
 */
export async function runRecipe(iframe, recipe, opts = {}) {
  if (!iframe) throw new RecipeError('runRecipe requires an iframe element');
  const validation = validateRecipe(recipe);
  if (!validation.ok) throw new RecipeError('invalid recipe: ' + validation.errors.join('; '));
  if (recipe.mode !== 'live') throw new RecipeError('only live recipes can be executed');
  const signal = opts && opts.signal ? opts.signal : null;
  throwIfAborted(signal);
  const steps = recipe.steps;
  const first = steps[0];
  let readyTimeout = 10000;
  if (opts && typeof opts.readyTimeoutMs === 'number' && Number.isFinite(opts.readyTimeoutMs)) {
    readyTimeout = opts.readyTimeoutMs;
  } else if (first && first.op === 'waitReady' && typeof first.timeoutMs === 'number' && Number.isFinite(first.timeoutMs)) {
    readyTimeout = first.timeoutMs;
  }
  await waitForGame(iframe, readyTimeout, signal);
  if (opts && typeof opts.beforeSteps === 'function') {
    try {
      await opts.beforeSteps(iframe);
    } catch (err) {
      if (err && err.name === 'AbortError') throw err;
      throw new RecipeError('preview setup failed: ' + (err && err.message ? err.message : String(err)));
    }
  }
  for (let i = 0; i < steps.length; i++) {
    throwIfAborted(signal);
    const step = steps[i];
    if (opts && typeof opts.onStep === 'function') {
      try {
        opts.onStep(step, i, steps.length);
      } catch {
        /* reporting hook must never break the run */
      }
    }
    try {
      await executeStep(iframe, step, signal);
    } catch (err) {
      if (err && err.name === 'AbortError') throw err;
      const detail = err && err.message ? err.message : String(err);
      throw new RecipeError(`step ${i + 1} (${step.op}) failed: ${detail}`);
    }
  }
  return { ok: true, steps: steps.length };
}

/** Execute a validated whitelist step list (used for in-place stage retriggering). */
export async function runRecipeSteps(iframe, steps, opts = {}) {
  if (!iframe) throw new RecipeError('runRecipeSteps requires an iframe element');
  if (!Array.isArray(steps)) throw new RecipeError('steps must be an array');
  const errors = [];
  for (let i = 0; i < steps.length; i++) validateStep(steps[i], i, errors);
  if (errors.length) throw new RecipeError('invalid steps: ' + errors.join('; '));
  const signal = opts && opts.signal ? opts.signal : null;
  throwIfAborted(signal);
  for (let i = 0; i < steps.length; i++) {
    throwIfAborted(signal);
    const step = steps[i];
    if (opts && typeof opts.onStep === 'function') {
      try { opts.onStep(step, i, steps.length); } catch { /* ignore */ }
    }
    try {
      await executeStep(iframe, step, signal);
    } catch (err) {
      if (err && err.name === 'AbortError') throw err;
      const detail = err && err.message ? err.message : String(err);
      throw new RecipeError(`retrigger step ${i + 1} (${step.op}) failed: ${detail}`);
    }
  }
  return { ok: true, steps: steps.length };
}
