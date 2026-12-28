import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export const CATALOG_REL = 'tools/workbench/data/vfx.catalog.json';
export const PLATE_MANIFEST_REL = 'tools/workbench/data/plates.json';
export const PLATES_DIR_REL = 'tools/workbench/data/plates';
export const PLATE_LAYERS = Object.freeze(['post', 'env', 'hud']);
export const PLATE_MAPS = Object.freeze(['neon', 'yunque', 'chixiu', 'youchao']);
export const PLATE_SCENE_RE = /^[a-z0-9]+(\.[a-z0-9-]+)+$/;
export const PLATE_FILE_RE = /^[a-z0-9-]+\.webp$/;

export const RECIPE_OPS = Object.freeze([
  'waitReady', 'wait', 'setQuality', 'start', 'skipCountdown', 'warp', 'unlockAll', 'equip',
  'previewRiderFx', 'lightning', 'finishNow', 'results', 'keys', 'setFx', 'setPlayer', 'waitState',
  'openWardrobe', 'closeWardrobe', 'unlockAch', 'resetAch', 'clearAchToasts', 'previewTrigger',
  'previewPose',
]);

export const PREVIEW_TRIGGER_ACTIONS = Object.freeze([
  'fx.ai.exhaust-glow', 'fx.combat.parry', 'fx.combat.block', 'fx.combat.hurt',
  'fx.crash.player-wreck', 'fx.emitter.flare', 'fx.particle.streamline-ribbon',
  'fx.shield.break', 'fx.streamline.ribbons',
  'ui.hud.combo-pulse', 'ui.hud.combo-bump', 'ui.hud.near-gain-pulse', 'ui.hud.near-gain-flash',
  'ui.hud.item-slot-ram', 'ui.hud.item-slot-emp', 'ui.hud.threat-arrow', 'ui.hud.progress-down',
  'ui.radio.off-screen-callout', 'ui.world.speech-bubble', 'ui.world.windup-alert',
  'ui.wardrobe.fx-fire', 'ui.wardrobe.cheat-pulse',
]);

export const RECIPE_FX_KEYS = Object.freeze([
  'shake', 'hitStop', 'slowMo', 'flash', 'hitFlash', 'glitch', 'chroma', 'letterbox',
  'fade', 'damageFlash', 'lightning', 'camKick', 'boostVis', 'overdriveFlash',
]);

export const RECIPE_PLAYER_KEYS = Object.freeze([
  'overdriveT', 'overdrive', 'health', 'nitro', 'ramT', 'shieldT', 'weaponT', 'weaponCharges',
]);

export const RECIPE_KEY_CODES = Object.freeze([
  'KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE', 'KeyF', 'ShiftLeft', 'ShiftRight', 'Space',
]);

const LAYERS = ['post', 'fx', 'cosmetic', 'env', 'ui'];
const LAYER_PREFIX = { post: 'post', fx: 'fx', cosmetic: 'cos', env: 'env', ui: 'ui' };
const STATUSES = ['active', 'deprecated', 'experimental'];
const EXTRACTORS = ['cosmeticFx', 'jsConst', 'shader', 'atmosphere', 'cssBlock', 'range'];
const COSMETIC_KIND_TO_GROUP = { boost: 'fxBoost', combat: 'fxCombat', aura: 'fxAura', weapon: 'weapon' };
const COSMETIC_GROUPS = ['fxBoost', 'fxCombat', 'fxAura', 'weapon'];
const EQUIP_SLOTS = ['head', 'back', 'weapon', 'fxBoost', 'fxCombat', 'fxAura', 'paint', 'scarf', 'title'];
const WARDROBE_SLOTS = ['head', 'back', 'weapon', 'fxBoost', 'fxCombat', 'fxAura'];
const PREVIEW_STATES = ['title', 'countdown', 'race', 'finish', 'results', 'paused'];
const PREVIEW_RIDER_FX_KINDS = ['weapon', 'boost', 'aura', 'combat'];
export const STAGE_KINDS = Object.freeze(['discrete', 'continuous']);
export const STAGE_CARRIERS = Object.freeze(['none', 'rider', 'weapon', 'rider+weapon']);
export const STAGE_ENV_COMPONENTS = Object.freeze([
  'sky', 'stars', 'clouds', 'moon', 'lightning', 'rain', 'road', 'road-puddles', 'road-lane',
  'road-tunnel', 'road-finish', 'city', 'city-windows', 'city-shop', 'city-neon', 'signs',
  'boards', 'board-glitch', 'board-holo', 'board-warning', 'board-ring', 'holo', 'props',
  'maglev', 'atmosphere', 'theme',
]);
export const STAGE_UI_CONTEXTS = Object.freeze([
  'world-pop', 'banner', 'feed', 'hud', 'title', 'countdown', 'finish', 'results', 'toast', 'wardrobe',
]);
const STAGE_FIELDS = ['kind', 'target', 'carrier', 'components', 'context', 'targetSelector', 'contextSelector', 'loopMs', 'retrigger'];
const STAGE_SELECTOR_RE = /^[#.A-Za-z0-9_\-\s,>\[\]="':]+$/;
const PLATE_FIELDS = ['default', 'presets'];
const PLATE_MANIFEST_FIELDS = ['schemaVersion', 'scenes', 'layers'];
const PLATE_SCENE_FIELDS = ['label', 'en', 'map', 'z', 'order'];
const PREVIEW_FIELDS = ['mode', 'url', 'steps', 'stage', 'plate'];
const QUALITY_KEYS = ['ultra', 'high', 'fast'];
const REQUIRED_ENTRY_FIELDS = [
  'id', 'layer', 'group', 'name', 'en', 'summary', 'trigger', 'tags', 'status',
  'anchors', 'qualityNotes', 'preview',
];
const OPTIONAL_ENTRY_FIELDS = ['sourceId', 'notes', 'related'];
const ENTRY_FIELDS = new Set([...REQUIRED_ENTRY_FIELDS, ...OPTIONAL_ENTRY_FIELDS]);
const ANCHOR_FIELDS = ['file', 'extractor', 'symbol', 'start', 'end', 'includeStart', 'includeEnd'];
const COSMETIC_ID_RE = /^cos\.(boost|combat|aura|weapon)\.([a-z0-9][a-z0-9_-]*)$/;
const ID_RE = /^(post|fx|cos|env|ui)(\.[a-z0-9][a-z0-9_-]*)+$/;
const IDENTIFIER_RE = /^[A-Za-z_$][A-Za-z0-9_$]*$/;

function isPlainObject(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function isNonEmptyString(v) {
  return typeof v === 'string' && v.trim().length > 0;
}

function sha256Hex(text) {
  return crypto.createHash('sha256').update(text, 'utf8').digest('hex');
}

function escapeRegExp(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function hasOwn(obj, key) {
  return Object.prototype.hasOwnProperty.call(obj, key);
}

function toLF(text) {
  return String(text).replace(/\r\n?/g, '\n');
}

export function isValidSourcePath(file) {
  if (typeof file !== 'string' || !file.startsWith('src/')) return false;
  if (file.includes('\\') || file.includes('\0')) return false;
  const parts = file.split('/');
  if (parts[0] !== 'src' || parts.length < 2) return false;
  for (let i = 1; i < parts.length; i++) {
    const part = parts[i];
    if (!part || part === '.' || part === '..') return false;
    if (!/^[A-Za-z0-9._-]+$/.test(part)) return false;
  }
  return true;
}

export function normalizeText(text) {
  if (typeof text !== 'string') return '';
  const lines = toLF(text).split('\n').map(line => line.replace(/[ \t]+$/, ''));
  let start = 0;
  let end = lines.length;
  while (start < end && lines[start].trim() === '') start++;
  while (end > start && lines[end - 1].trim() === '') end--;
  const out = [];
  let prevBlank = false;
  for (let i = start; i < end; i++) {
    const line = lines[i];
    const blank = line.trim() === '';
    if (blank) {
      if (!prevBlank) out.push('');
      prevBlank = true;
    } else {
      out.push(line);
      prevBlank = false;
    }
  }
  return out.join('\n');
}

export function lineRangeOfSlice(text, start, end) {
  const s = String(text ?? '');
  const a = Math.max(0, Math.min(s.length, Math.trunc(start) || 0));
  const b = Math.max(a, Math.min(s.length, Math.trunc(end) || 0));
  let startLine = 1;
  for (let i = 0; i < a; i++) if (s.charCodeAt(i) === 10) startLine++;
  let endLine = startLine;
  if (b > a) {
    endLine = 1;
    const last = b - 1;
    for (let i = 0; i <= last; i++) if (s.charCodeAt(i) === 10) endLine++;
  }
  return { startLine, endLine };
}

// ---------------------------------------------------------------------------
// Catalog schema validation
// ---------------------------------------------------------------------------

export function plateLayerForEntryLayer(layer) {
  if (layer === 'post') return 'post';
  if (layer === 'ui') return 'hud';
  if (layer === 'fx' || layer === 'cosmetic' || layer === 'env') return 'env';
  return '';
}

export function plateFileName(sceneKey) {
  return `${String(sceneKey).replace(/\./g, '-')}.webp`;
}

export function plateFileRel(plateLayer, sceneKey) {
  return `${PLATES_DIR_REL}/${plateLayer}/${plateFileName(sceneKey)}`;
}

function plateFileExists(root, rel) {
  const file = path.join(root, ...rel.split('/'));
  try {
    return fs.statSync(file).isFile();
  } catch {
    return false;
  }
}

export function loadPlateManifest(root) {
  const file = path.join(root, ...PLATE_MANIFEST_REL.split('/'));
  let raw;
  try {
    raw = fs.readFileSync(file, 'utf8');
  } catch (e) {
    if (e && e.code === 'ENOENT') throw new Error(`missing ${PLATE_MANIFEST_REL}`);
    throw new Error(`failed to read ${PLATE_MANIFEST_REL}: ${e.message}`);
  }
  try {
    return JSON.parse(raw);
  } catch (e) {
    throw new Error(`corrupt plate manifest JSON in ${PLATE_MANIFEST_REL}: ${e.message}`);
  }
}

export function validatePlateManifest(manifest, opts = {}) {
  const errors = [];
  const warnings = [];
  const missingFiles = [];
  const root = opts && typeof opts.root === 'string' ? opts.root : '';
  if (!isPlainObject(manifest)) {
    errors.push('plates: manifest root must be a JSON object');
    return { ok: false, errors, warnings, missingFiles };
  }
  for (const key of Object.keys(manifest)) {
    if (!PLATE_MANIFEST_FIELDS.includes(key)) warnings.push(`plates: unknown top-level field '${key}' ignored`);
  }
  if (manifest.schemaVersion !== 1) {
    errors.push(`plates: schemaVersion must be 1 (got ${JSON.stringify(manifest.schemaVersion)})`);
  }
  const sceneKeys = [];
  const scenes = manifest.scenes;
  if (!isPlainObject(scenes)) {
    errors.push('plates: scenes must be an object');
  } else {
    const keys = Object.keys(scenes);
    if (keys.length === 0) errors.push('plates: scenes must contain at least one scene');
    for (const key of keys) {
      sceneKeys.push(key);
      if (!PLATE_SCENE_RE.test(key)) errors.push(`plates: invalid scene key '${key}'`);
      const scene = scenes[key];
      if (!isPlainObject(scene)) {
        errors.push(`plates: scene '${key}' must be an object`);
        continue;
      }
      for (const field of Object.keys(scene)) {
        if (!PLATE_SCENE_FIELDS.includes(field)) warnings.push(`plates: scene '${key}' unknown field '${field}' ignored`);
      }
      for (const field of ['label', 'en', 'map']) {
        if (!isNonEmptyString(scene[field])) errors.push(`plates: scene '${key}' ${field} must be a non-empty string`);
      }
      if (isNonEmptyString(scene.map) && !PLATE_MAPS.includes(scene.map)) {
        errors.push(`plates: scene '${key}' map '${scene.map}' must be one of ${PLATE_MAPS.join(', ')}`);
      }
      if (typeof scene.z !== 'number' || !Number.isFinite(scene.z)) {
        errors.push(`plates: scene '${key}' z must be a finite number`);
      }
      if (scene.order !== undefined && (typeof scene.order !== 'number' || !Number.isFinite(scene.order))) {
        errors.push(`plates: scene '${key}' order must be a finite number when present`);
      }
    }
  }
  const sceneSet = new Set(sceneKeys);
  const layers = manifest.layers;
  if (!isPlainObject(layers)) {
    errors.push('plates: layers must be an object');
  } else {
    for (const key of Object.keys(layers)) {
      if (!PLATE_LAYERS.includes(key)) errors.push(`plates: layers contains unknown layer '${key}'`);
    }
    for (const layer of PLATE_LAYERS) {
      const list = layers[layer];
      if (!Array.isArray(list)) {
        errors.push(`plates: layers.${layer} must be an array`);
        continue;
      }
      if (list.length === 0) errors.push(`plates: layers.${layer} must contain at least one scene`);
      const seen = new Set();
      for (const sceneKey of list) {
        if (typeof sceneKey !== 'string' || !sceneSet.has(sceneKey)) {
          errors.push(`plates: layers.${layer} references unknown scene ${JSON.stringify(sceneKey)}`);
          continue;
        }
        if (seen.has(sceneKey)) errors.push(`plates: layers.${layer} contains duplicate scene '${sceneKey}'`);
        seen.add(sceneKey);
        if (root) {
          const rel = plateFileRel(layer, sceneKey);
          if (!plateFileExists(root, rel)) {
            missingFiles.push(rel);
            errors.push(`plates: missing plate file '${rel}'`);
          }
        }
      }
    }
  }
  return { ok: errors.length === 0, errors, warnings, missingFiles };
}

function validatePreviewUrl(url) {
  if (typeof url !== 'string') return 'url must be a string';
  if (url.includes('#')) return 'url must not contain #';
  if (/\s/.test(url)) return 'url must not contain whitespace';
  if (url.includes('://')) return 'url must not contain ://';
  if (url.includes('//')) return 'url must not contain //';
  if (url.startsWith('/')) return 'url must be a relative query string without a leading /';
  if (url.includes('\\')) return 'url must not contain backslash';
  if (url.includes('\0')) return 'url must not contain a null byte';
  return null;
}

function validateNumberField(step, key, prefix, op, errors, opts) {
  const present = hasOwn(step, key) && step[key] !== undefined;
  if (!present) {
    if (opts.required) errors.push(`${prefix} (${op}): missing required parameter '${key}'`);
    return;
  }
  const v = step[key];
  if (typeof v !== 'number' || !Number.isFinite(v)) {
    errors.push(`${prefix} (${op}): '${key}' must be a finite number`);
    return;
  }
  if (opts.integer && !Number.isInteger(v)) {
    errors.push(`${prefix} (${op}): '${key}' must be an integer`);
    return;
  }
  if (opts.min !== undefined && v < opts.min) {
    errors.push(`${prefix} (${op}): '${key}' must be >= ${opts.min}`);
  }
  if (opts.max !== undefined && v > opts.max) {
    errors.push(`${prefix} (${op}): '${key}' must be <= ${opts.max}`);
  }
  if (opts.absMax !== undefined && Math.abs(v) > opts.absMax) {
    errors.push(`${prefix} (${op}): '${key}' absolute value must be <= ${opts.absMax}`);
  }
}

function validateStep(step, idx, prefix) {
  const errors = [];
  const p = `${prefix}.steps[${idx}]`;
  if (!isPlainObject(step)) {
    errors.push(`${p}: step must be an object`);
    return errors;
  }
  const op = step.op;
  if (typeof op !== 'string' || !RECIPE_OPS.includes(op)) {
    errors.push(`${p}: unknown op '${String(op)}'`);
    return errors;
  }
  const allowed = new Set(['op']);
  const addAllowed = keys => keys.forEach(k => allowed.add(k));
  const checkUnknown = () => {
    for (const k of Object.keys(step)) {
      if (!allowed.has(k)) errors.push(`${p} (${op}): unknown parameter '${k}'`);
    }
  };
  const requireString = (key, label) => {
    if (!isNonEmptyString(step[key])) errors.push(`${p} (${op}): '${key}' is required${label ? ` (${label})` : ''}`);
    return step[key];
  };

  switch (op) {
    case 'waitReady':
      addAllowed(['timeoutMs']);
      validateNumberField(step, 'timeoutMs', p, op, errors, { min: 100, max: 10000 });
      break;
    case 'wait':
      addAllowed(['ms']);
      validateNumberField(step, 'ms', p, op, errors, { required: true, min: 0, max: 5000 });
      break;
    case 'setQuality':
      addAllowed(['id']);
      if (!['ultra', 'high', 'fast'].includes(requireString('id'))) {
        errors.push(`${p} (${op}): 'id' must be one of ultra, high, fast`);
      }
      break;
    case 'start':
      addAllowed(['bike']);
      validateNumberField(step, 'bike', p, op, errors, { min: 0, max: 2, integer: true });
      break;
    case 'skipCountdown':
    case 'unlockAll':
    case 'lightning':
    case 'finishNow':
    case 'results':
    case 'closeWardrobe':
    case 'resetAch':
    case 'clearAchToasts':
      break;
    case 'warp':
      addAllowed(['z', 'lat', 'spread']);
      validateNumberField(step, 'z', p, op, errors, { required: true });
      validateNumberField(step, 'lat', p, op, errors, {});
      validateNumberField(step, 'spread', p, op, errors, {});
      break;
    case 'equip':
      addAllowed(['slot', 'id']);
      if (!EQUIP_SLOTS.includes(requireString('slot'))) {
        errors.push(`${p} (${op}): 'slot' must be a game cosmetic slot (${EQUIP_SLOTS.join(', ')})`);
      }
      requireString('id');
      break;
    case 'previewPose':
      addAllowed(['speed', 'z', 'lat', 'latVel', 'lean', 'steerVis', 'camLat', 'camDist', 'camFov', 'time', 'lightning', 'health']);
      validateNumberField(step, 'speed', p, op, errors, { min: 0, max: 140 });
      validateNumberField(step, 'z', p, op, errors, { min: 0, max: 10000 });
      validateNumberField(step, 'lat', p, op, errors, { absMax: 10 });
      validateNumberField(step, 'latVel', p, op, errors, { absMax: 20 });
      validateNumberField(step, 'lean', p, op, errors, { absMax: 1 });
      validateNumberField(step, 'steerVis', p, op, errors, { absMax: 1 });
      validateNumberField(step, 'camLat', p, op, errors, { absMax: 20 });
      validateNumberField(step, 'camDist', p, op, errors, { min: 1, max: 50 });
      validateNumberField(step, 'camFov', p, op, errors, { min: 20, max: 120 });
      validateNumberField(step, 'time', p, op, errors, { min: 0, max: 1000 });
      validateNumberField(step, 'lightning', p, op, errors, { min: 0, max: 2 });
      validateNumberField(step, 'health', p, op, errors, { min: 0, max: 1000 });
      break;
    case 'previewRiderFx':
      addAllowed(['kind']);
      if (!PREVIEW_RIDER_FX_KINDS.includes(requireString('kind'))) {
        errors.push(`${p} (${op}): 'kind' must be one of ${PREVIEW_RIDER_FX_KINDS.join(', ')}`);
      }
      break;
    case 'previewTrigger':
      addAllowed(['action']);
      if (!PREVIEW_TRIGGER_ACTIONS.includes(requireString('action'))) {
        errors.push(`${p} (${op}): 'action' must be one of ${PREVIEW_TRIGGER_ACTIONS.join(', ')}`);
      }
      break;
    case 'keys': {
      addAllowed(['keys', 'holdMs']);
      if (!Array.isArray(step.keys) || step.keys.length < 1 || step.keys.length > 6) {
        errors.push(`${p} (${op}): 'keys' must be an array of 1..6 key codes`);
      } else {
        for (const k of step.keys) {
          if (typeof k !== 'string' || !RECIPE_KEY_CODES.includes(k)) {
            errors.push(`${p} (${op}): invalid key code '${String(k)}'`);
          }
        }
      }
      validateNumberField(step, 'holdMs', p, op, errors, { min: 0, max: 10000 });
      break;
    }
    case 'setFx':
      addAllowed(['key', 'value']);
      if (!RECIPE_FX_KEYS.includes(requireString('key'))) {
        errors.push(`${p} (${op}): 'key' must be one of ${RECIPE_FX_KEYS.join(', ')}`);
      }
      validateNumberField(step, 'value', p, op, errors, { required: true, absMax: 1000 });
      break;
    case 'setPlayer':
      addAllowed(['key', 'value']);
      if (!RECIPE_PLAYER_KEYS.includes(requireString('key'))) {
        errors.push(`${p} (${op}): 'key' must be one of ${RECIPE_PLAYER_KEYS.join(', ')}`);
      }
      validateNumberField(step, 'value', p, op, errors, { required: true, absMax: 1000 });
      break;
    case 'waitState':
      addAllowed(['state', 'timeoutMs']);
      if (!PREVIEW_STATES.includes(requireString('state'))) {
        errors.push(`${p} (${op}): 'state' must be one of ${PREVIEW_STATES.join(', ')}`);
      }
      validateNumberField(step, 'timeoutMs', p, op, errors, { min: 0, max: 10000 });
      break;
    case 'openWardrobe':
      addAllowed(['tab', 'slot']);
      if (hasOwn(step, 'tab') && step.tab !== undefined && !['ach', 'cos'].includes(step.tab)) {
        errors.push(`${p} (${op}): 'tab' must be one of ach, cos`);
      }
      if (hasOwn(step, 'slot') && step.slot !== undefined && !WARDROBE_SLOTS.includes(step.slot)) {
        errors.push(`${p} (${op}): 'slot' must be one of ${WARDROBE_SLOTS.join(', ')}`);
      }
      break;
    case 'unlockAch':
      addAllowed(['id', 'diff']);
      requireString('id');
      if (hasOwn(step, 'diff') && step.diff !== undefined && !['standard', 'hell'].includes(step.diff)) {
        errors.push(`${p} (${op}): 'diff' must be one of standard, hell`);
      }
      break;
    default:
      errors.push(`${p}: unhandled op '${op}'`);
  }
  checkUnknown();
  return errors;
}

function validateStageSelector(value, field, entryLabel, errors) {
  if (!isNonEmptyString(value)) {
    errors.push(`${entryLabel}: preview.stage.${field} must be a non-empty selector string`);
    return;
  }
  if (!STAGE_SELECTOR_RE.test(value.trim()) || value.includes('<')) {
    errors.push(`${entryLabel}: preview.stage.${field} contains unsafe selector characters`);
  }
}

export function validateStage(stage, entry, entryLabel) {
  const errors = [];
  const warnings = [];
  if (!isPlainObject(stage)) {
    errors.push(`${entryLabel}: live preview requires preview.stage object`);
    return { errors, warnings };
  }
  for (const key of Object.keys(stage)) {
    if (!STAGE_FIELDS.includes(key)) errors.push(`${entryLabel}: unknown preview.stage field '${key}'`);
  }
  if (!STAGE_KINDS.includes(stage.kind)) {
    errors.push(`${entryLabel}: preview.stage.kind must be one of ${STAGE_KINDS.join(', ')}`);
  }
  if (!isNonEmptyString(stage.target)) {
    errors.push(`${entryLabel}: preview.stage.target must be a non-empty string`);
  } else if (entry && typeof entry.id === 'string' && stage.target !== entry.id) {
    errors.push(`${entryLabel}: preview.stage.target must equal entry id '${entry.id}'`);
  }
  const layer = entry && typeof entry.layer === 'string' ? entry.layer : '';
  if (stage.carrier !== undefined) {
    if (!STAGE_CARRIERS.includes(stage.carrier)) errors.push(`${entryLabel}: preview.stage.carrier must be one of ${STAGE_CARRIERS.join(', ')}`);
    else if (layer !== 'fx' && layer !== 'cosmetic' && stage.carrier !== 'none') {
      errors.push(`${entryLabel}: preview.stage.carrier is only valid for fx/cosmetic entries`);
    }
  }
  if (stage.loopMs !== undefined) {
    if (typeof stage.loopMs !== 'number' || !Number.isFinite(stage.loopMs)) errors.push(`${entryLabel}: preview.stage.loopMs must be a finite number`);
    else if (stage.loopMs < 300 || stage.loopMs > 10000) errors.push(`${entryLabel}: preview.stage.loopMs must be within 300..10000`);
  }
  if (layer === 'env') {
    if (!Array.isArray(stage.components) || stage.components.length === 0) {
      errors.push(`${entryLabel}: env preview.stage requires non-empty components array`);
    } else {
      for (const comp of stage.components) {
        if (typeof comp !== 'string' || !STAGE_ENV_COMPONENTS.includes(comp)) {
          errors.push(`${entryLabel}: preview.stage.components contains unsupported component ${JSON.stringify(comp)}`);
        }
      }
    }
  } else if (stage.components !== undefined) {
    errors.push(`${entryLabel}: preview.stage.components is only valid for env entries`);
  }
  if (layer === 'ui') {
    if (!STAGE_UI_CONTEXTS.includes(stage.context)) {
      errors.push(`${entryLabel}: preview.stage.context must be one of ${STAGE_UI_CONTEXTS.join(', ')}`);
    }
    validateStageSelector(stage.targetSelector, 'targetSelector', entryLabel, errors);
    validateStageSelector(stage.contextSelector, 'contextSelector', entryLabel, errors);
  } else {
    for (const field of ['context', 'targetSelector', 'contextSelector']) {
      if (stage[field] !== undefined) errors.push(`${entryLabel}: preview.stage.${field} is only valid for ui entries`);
    }
  }
  if (stage.retrigger !== undefined) {
    if (!Array.isArray(stage.retrigger)) {
      errors.push(`${entryLabel}: preview.stage.retrigger must be an array of recipe ops`);
    } else {
      if (stage.retrigger.length > 16) errors.push(`${entryLabel}: preview.stage.retrigger exceeds max 16 steps`);
      for (let i = 0; i < stage.retrigger.length; i++) {
        errors.push(...validateStep(stage.retrigger[i], i, `${entryLabel}: preview.stage.retrigger`));
      }
    }
  }
  return { errors, warnings };
}

export function validatePlate(plate, entry, entryLabel) {
  const errors = [];
  const warnings = [];
  if (!isPlainObject(plate)) {
    errors.push(`${entryLabel}: live preview requires preview.plate object`);
    return { errors, warnings };
  }
  const layer = entry && typeof entry.layer === 'string' ? entry.layer : '';
  if (layer && !plateLayerForEntryLayer(layer)) {
    errors.push(`${entryLabel}: preview.plate requires a known entry layer`);
  }
  for (const key of Object.keys(plate)) {
    if (!PLATE_FIELDS.includes(key)) warnings.push(`${entryLabel}: unknown preview.plate field '${key}' ignored`);
  }
  if (!isNonEmptyString(plate.default)) {
    errors.push(`${entryLabel}: preview.plate.default must be a non-empty scene key`);
  } else if (!PLATE_SCENE_RE.test(plate.default)) {
    errors.push(`${entryLabel}: preview.plate.default must match ${PLATE_SCENE_RE}`);
  }
  if (!Array.isArray(plate.presets)) {
    errors.push(`${entryLabel}: preview.plate.presets must be an array`);
  } else {
    if (plate.presets.length < 3 || plate.presets.length > 5) {
      errors.push(`${entryLabel}: preview.plate.presets must contain 3..5 scenes`);
    }
    const seen = new Set();
    for (const preset of plate.presets) {
      if (!isNonEmptyString(preset)) {
        errors.push(`${entryLabel}: preview.plate.presets must contain non-empty scene keys`);
        continue;
      }
      if (!PLATE_SCENE_RE.test(preset)) {
        errors.push(`${entryLabel}: preview.plate.presets contains invalid scene key '${preset}'`);
      }
      if (seen.has(preset)) {
        errors.push(`${entryLabel}: preview.plate.presets contains duplicate scene '${preset}'`);
      }
      seen.add(preset);
    }
    if (isNonEmptyString(plate.default) && !seen.has(plate.default)) {
      errors.push(`${entryLabel}: preview.plate.default '${plate.default}' must be included in preview.plate.presets`);
    }
  }
  return { errors, warnings };
}

export function validatePreview(preview, entryLabel, entry) {
  const errors = [];
  const warnings = [];
  if (!isPlainObject(preview)) {
    errors.push(`${entryLabel}: preview must be an object`);
    return { errors, warnings };
  }
  for (const key of Object.keys(preview)) {
    if (!PREVIEW_FIELDS.includes(key)) warnings.push(`${entryLabel}: unknown preview field '${key}' ignored`);
  }
  const mode = preview.mode;
  if (mode !== 'live' && mode !== 'image-only') {
    errors.push(`${entryLabel}: preview.mode must be 'live' or 'image-only'`);
    return { errors, warnings };
  }
  if (mode === 'image-only') {
    if (preview.url !== undefined && preview.url !== null) {
      errors.push(`${entryLabel}: image-only preview must omit or null preview.url`);
    }
    if (preview.steps !== undefined && preview.steps !== null) {
      errors.push(`${entryLabel}: image-only preview must omit or null preview.steps`);
    }
    if (preview.stage !== undefined && preview.stage !== null) {
      errors.push(`${entryLabel}: image-only preview must omit preview.stage`);
    }
    if (preview.plate !== undefined && preview.plate !== null) {
      errors.push(`${entryLabel}: image-only preview must omit preview.plate`);
    }
    return { errors, warnings };
  }
  if (typeof preview.url !== 'string') {
    errors.push(`${entryLabel}: live preview requires string preview.url`);
  } else {
    const urlError = validatePreviewUrl(preview.url);
    if (urlError) errors.push(`${entryLabel}: preview.url ${urlError}`);
  }
  if (!Array.isArray(preview.steps)) {
    errors.push(`${entryLabel}: live preview requires preview.steps array`);
  } else {
    if (preview.steps.length === 0) errors.push(`${entryLabel}: live preview requires non-empty preview.steps`);
    if (preview.steps.length > 64) errors.push(`${entryLabel}: preview.steps exceeds max 64 steps`);
    for (let i = 0; i < preview.steps.length; i++) {
      errors.push(...validateStep(preview.steps[i], i, entryLabel));
    }
  }
  const stageResult = validateStage(preview.stage, entry, entryLabel);
  errors.push(...stageResult.errors);
  warnings.push(...stageResult.warnings);
  const plateResult = validatePlate(preview.plate, entry, entryLabel);
  errors.push(...plateResult.errors);
  warnings.push(...plateResult.warnings);
  return { errors, warnings };
}

function validateAnchor(anchor, entryLabel, index) {
  const errors = [];
  const warnings = [];
  const p = `${entryLabel}: anchors[${index}]`;
  if (!isPlainObject(anchor)) {
    errors.push(`${p} must be an object`);
    return { errors, warnings };
  }
  for (const key of Object.keys(anchor)) {
    if (!ANCHOR_FIELDS.includes(key)) warnings.push(`${p}: unknown anchor field '${key}' ignored`);
  }
  if (!isValidSourcePath(anchor.file)) {
    errors.push(`${p}: file must be a repo-relative src/... path without '..' (got ${JSON.stringify(anchor.file)})`);
  }
  if (!EXTRACTORS.includes(anchor.extractor)) {
    errors.push(`${p}: extractor must be one of ${EXTRACTORS.join(', ')}`);
    return { errors, warnings };
  }
  if (anchor.symbol !== undefined && anchor.symbol !== null && typeof anchor.symbol !== 'string') {
    errors.push(`${p}: symbol must be a string`);
  }
  if (hasOwn(anchor, 'includeStart') && anchor.includeStart !== undefined && typeof anchor.includeStart !== 'boolean') {
    errors.push(`${p}: includeStart must be a boolean`);
  }
  if (hasOwn(anchor, 'includeEnd') && anchor.includeEnd !== undefined && typeof anchor.includeEnd !== 'boolean') {
    errors.push(`${p}: includeEnd must be a boolean`);
  }
  if (anchor.extractor === 'range') {
    if (!isNonEmptyString(anchor.start) || !isNonEmptyString(anchor.end)) {
      errors.push(`${p}: range anchor requires non-empty string start and end regex sources`);
    } else {
      for (const field of ['start', 'end']) {
        try {
          new RegExp(anchor[field], 'm');
        } catch (e) {
          errors.push(`${p}: invalid ${field} regex: ${e.message}`);
        }
      }
    }
  } else {
    if (!isNonEmptyString(anchor.symbol)) {
      errors.push(`${p}: extractor '${anchor.extractor}' requires non-empty string symbol`);
    }
    if (anchor.start !== undefined && anchor.start !== null) {
      warnings.push(`${p}: 'start' is only used by range extractor and is ignored`);
    }
    if (anchor.end !== undefined && anchor.end !== null) {
      warnings.push(`${p}: 'end' is only used by range extractor and is ignored`);
    }
  }
  return { errors, warnings };
}

export function validateCatalogSchema(catalog, opts = {}) {
  const errors = [];
  const warnings = [];
  if (!isPlainObject(catalog)) {
    return { ok: false, errors: ['catalog root must be a JSON object'], warnings };
  }
  let root = '';
  if (typeof opts === 'string') root = opts;
  else if (isPlainObject(opts) && typeof opts.root === 'string') root = opts.root;
  let manifest = isPlainObject(opts) && isPlainObject(opts.manifest) ? opts.manifest : null;
  const reportedMissingFiles = new Set();
  if (root && !manifest) {
    try {
      manifest = loadPlateManifest(root);
    } catch (e) {
      errors.push(`plates: ${e.message}`);
    }
  }
  if (manifest) {
    const manifestResult = validatePlateManifest(manifest, root ? { root } : {});
    errors.push(...manifestResult.errors);
    warnings.push(...manifestResult.warnings);
    for (const rel of manifestResult.missingFiles || []) reportedMissingFiles.add(rel);
  }
  for (const key of Object.keys(catalog)) {
    if (key !== 'schemaVersion' && key !== 'entries') warnings.push(`catalog: unknown top-level field '${key}' ignored`);
  }
  if (catalog.schemaVersion !== 1) {
    errors.push(`catalog.schemaVersion must be 1 (got ${JSON.stringify(catalog.schemaVersion)})`);
  }
  if (!Array.isArray(catalog.entries)) {
    errors.push('catalog.entries must be an array');
    return { ok: false, errors, warnings };
  }

  const seenIds = new Set();
  const entryIds = [];
  for (let idx = 0; idx < catalog.entries.length; idx++) {
    const entry = catalog.entries[idx];
    const label = isPlainObject(entry) && typeof entry.id === 'string' ? `entry ${entry.id}` : `entries[${idx}]`;
    if (!isPlainObject(entry)) {
      errors.push(`${label}: entry must be an object`);
      continue;
    }
    for (const key of Object.keys(entry)) {
      if (!ENTRY_FIELDS.has(key)) warnings.push(`${label}: unknown field '${key}' ignored`);
    }
    if (typeof entry.id !== 'string') {
      errors.push(`${label}: id is required`);
    } else {
      if (!ID_RE.test(entry.id)) errors.push(`${label}: id must match ${ID_RE}`);
      if (seenIds.has(entry.id)) errors.push(`${label}: duplicate id`);
      seenIds.add(entry.id);
      entryIds.push(entry.id);
    }
    if (!LAYERS.includes(entry.layer)) {
      errors.push(`${label}: layer must be one of ${LAYERS.join(', ')}`);
    } else if (typeof entry.id === 'string') {
      const prefix = LAYER_PREFIX[entry.layer];
      if (prefix && !entry.id.startsWith(`${prefix}.`)) {
        errors.push(`${label}: layer '${entry.layer}' requires id prefix '${prefix}.'`);
      }
    }
    if (!isNonEmptyString(entry.group)) errors.push(`${label}: group must be a non-empty string`);
    for (const field of ['name', 'en', 'summary', 'trigger']) {
      if (!isNonEmptyString(entry[field])) errors.push(`${label}: ${field} must be a non-empty string`);
    }
    if (!Array.isArray(entry.tags)) {
      errors.push(`${label}: tags must be an array of strings`);
    } else {
      for (const tag of entry.tags) {
        if (!isNonEmptyString(tag)) {
          errors.push(`${label}: tags must contain non-empty strings`);
          break;
        }
      }
    }
    if (!STATUSES.includes(entry.status)) {
      errors.push(`${label}: status must be one of ${STATUSES.join(', ')}`);
    }
    if (!isPlainObject(entry.qualityNotes)) {
      errors.push(`${label}: qualityNotes must be an object with ultra/high/fast strings`);
    } else {
      for (const q of QUALITY_KEYS) {
        if (!isNonEmptyString(entry.qualityNotes[q])) {
          errors.push(`${label}: qualityNotes.${q} must be a non-empty string`);
        }
      }
      for (const key of Object.keys(entry.qualityNotes)) {
        if (!QUALITY_KEYS.includes(key)) warnings.push(`${label}: unknown qualityNotes field '${key}' ignored`);
      }
    }
    const previewResult = validatePreview(entry.preview, label, entry);
    errors.push(...previewResult.errors);
    warnings.push(...previewResult.warnings);
    if (isPlainObject(entry.preview) && entry.preview.mode === 'live' && isPlainObject(entry.preview.plate)) {
      const plate = entry.preview.plate;
      const plateLayer = plateLayerForEntryLayer(entry.layer);
      if (manifest && plateLayer) {
        const layerList = isPlainObject(manifest.layers) && Array.isArray(manifest.layers[plateLayer])
          ? manifest.layers[plateLayer]
          : null;
        const sceneMap = isPlainObject(manifest.scenes) ? manifest.scenes : {};
        if (layerList) {
          const allowed = new Set(layerList);
          const checkScene = (sceneKey, field) => {
            if (typeof sceneKey !== 'string' || !sceneKey) return;
            if (!hasOwn(sceneMap, sceneKey)) {
              errors.push(`${label}: preview.plate.${field} scene '${sceneKey}' is not defined in plates.json`);
            } else if (!allowed.has(sceneKey)) {
              errors.push(`${label}: preview.plate.${field} scene '${sceneKey}' is not allowed for plate layer '${plateLayer}'`);
            }
          };
          checkScene(plate.default, 'default');
          if (Array.isArray(plate.presets)) {
            for (const preset of plate.presets) checkScene(preset, 'presets');
          }
          if (root && Array.isArray(plate.presets)) {
            for (const preset of plate.presets) {
              if (typeof preset !== 'string' || !PLATE_SCENE_RE.test(preset)) continue;
              if (!allowed.has(preset)) continue;
              const rel = plateFileRel(plateLayer, preset);
              if (!plateFileExists(root, rel) && !reportedMissingFiles.has(rel)) {
                reportedMissingFiles.add(rel);
                errors.push(`plates: missing plate file '${rel}' (referenced by ${label})`);
              }
            }
          }
        }
      } else if (root && plateLayer && !manifest) {
        if (Array.isArray(plate.presets)) {
          for (const preset of plate.presets) {
            if (typeof preset !== 'string' || !PLATE_SCENE_RE.test(preset)) continue;
            const rel = plateFileRel(plateLayer, preset);
            if (!plateFileExists(root, rel) && !reportedMissingFiles.has(rel)) {
              reportedMissingFiles.add(rel);
              errors.push(`plates: missing plate file '${rel}' (referenced by ${label})`);
            }
          }
        }
      }
    }

    if (!Array.isArray(entry.anchors) || entry.anchors.length === 0) {
      errors.push(`${label}: anchors must be a non-empty array`);
    } else {
      for (let ai = 0; ai < entry.anchors.length; ai++) {
        const ar = validateAnchor(entry.anchors[ai], label, ai);
        errors.push(...ar.errors);
        warnings.push(...ar.warnings);
      }
    }

    if (entry.sourceId !== undefined) {
      if (!isNonEmptyString(entry.sourceId)) errors.push(`${label}: sourceId must be a non-empty string when present`);
    }
    if (entry.notes !== undefined && typeof entry.notes !== 'string') {
      errors.push(`${label}: notes must be a string when present`);
    }
    if (entry.related !== undefined) {
      if (!Array.isArray(entry.related)) {
        errors.push(`${label}: related must be an array of catalog IDs`);
      } else {
        for (const rel of entry.related) {
          if (!isNonEmptyString(rel)) errors.push(`${label}: related must contain non-empty catalog IDs`);
        }
      }
    }

    if (entry.layer === 'cosmetic') {
      if (!COSMETIC_GROUPS.includes(entry.group)) {
        errors.push(`${label}: cosmetic group must be one of ${COSMETIC_GROUPS.join(', ')}`);
      }
      if (!isNonEmptyString(entry.sourceId)) {
        errors.push(`${label}: cosmetic entry requires sourceId`);
      }
      const m = typeof entry.id === 'string' ? COSMETIC_ID_RE.exec(entry.id) : null;
      if (!m) {
        errors.push(`${label}: cosmetic id must match cos.(boost|combat|aura|weapon).<sourceId>`);
      } else {
        const expectedGroup = COSMETIC_KIND_TO_GROUP[m[1]];
        if (entry.group !== expectedGroup) {
          errors.push(`${label}: cosmetic id kind '${m[1]}' requires group '${expectedGroup}'`);
        }
        if (entry.sourceId !== m[2]) {
          errors.push(`${label}: cosmetic sourceId must equal id suffix '${m[2]}'`);
        }
      }
    }
  }

  const idSet = new Set(entryIds);
  for (let idx = 0; idx < catalog.entries.length; idx++) {
    const entry = catalog.entries[idx];
    if (!isPlainObject(entry) || !Array.isArray(entry.related)) continue;
    const label = typeof entry.id === 'string' ? `entry ${entry.id}` : `entries[${idx}]`;
    for (const rel of entry.related) {
      if (typeof rel === 'string' && rel.trim() && !idSet.has(rel)) {
        errors.push(`${label}: related id '${rel}' does not exist in catalog`);
      }
    }
  }

  return { ok: errors.length === 0, errors, warnings };
}

// ---------------------------------------------------------------------------
// JS / CSS literal and source scanning helpers
// ---------------------------------------------------------------------------

class LiteralParseError extends Error {}
class ExtractFailure extends Error {}

function skipWs(text, i) {
  const len = text.length;
  while (i < len) {
    const c = text[i];
    if (c === ' ' || c === '\t' || c === '\n' || c === '\r' || c === '\f' || c === '\v') { i++; continue; }
    if (c === '/' && text[i + 1] === '/') {
      i += 2;
      while (i < len && text[i] !== '\n') i++;
      continue;
    }
    if (c === '/' && text[i + 1] === '*') {
      i += 2;
      while (i < len && !(text[i] === '*' && text[i + 1] === '/')) i++;
      i = Math.min(len, i + 2);
      continue;
    }
    break;
  }
  return i;
}

function skipQuoted(text, start, quote) {
  let i = start + 1;
  while (i < text.length) {
    const c = text[i];
    if (c === '\\') { i += 2; continue; }
    if (c === quote) return i;
    i++;
  }
  return text.length;
}

function scanTemplateLiteral(text, start) {
  let i = start + 1;
  while (i < text.length) {
    const c = text[i];
    if (c === '\\') { i += 2; continue; }
    if (c === '`') return i;
    if (c === '$' && text[i + 1] === '{') {
      i = skipTemplateExpr(text, i + 2) + 1;
      continue;
    }
    i++;
  }
  return -1;
}

function skipTemplateExpr(text, i) {
  let depth = 1;
  while (i < text.length) {
    const c = text[i];
    if (c === '"' || c === "'") { i = skipQuoted(text, i, c) + 1; continue; }
    if (c === '`') {
      const end = scanTemplateLiteral(text, i);
      if (end < 0) return text.length;
      i = end + 1;
      continue;
    }
    if (c === '/' && text[i + 1] === '/') {
      i += 2;
      while (i < text.length && text[i] !== '\n') i++;
      continue;
    }
    if (c === '/' && text[i + 1] === '*') {
      i += 2;
      while (i < text.length && !(text[i] === '*' && text[i + 1] === '/')) i++;
      i = Math.min(text.length, i + 2);
      continue;
    }
    if (c === '{') { depth++; i++; continue; }
    if (c === '}') { depth--; if (depth === 0) return i; i++; continue; }
    i++;
  }
  return text.length;
}

function findBalanced(text, openIndex, openChar = '{', closeChar = '}') {
  if (text[openIndex] !== openChar) return -1;
  let depth = 0;
  let i = openIndex;
  while (i < text.length) {
    const c = text[i];
    if (c === '"' || c === "'") { i = skipQuoted(text, i, c) + 1; continue; }
    if (c === '`') {
      const end = scanTemplateLiteral(text, i);
      if (end < 0) return -1;
      i = end + 1;
      continue;
    }
    if (c === '/' && text[i + 1] === '/') {
      i += 2;
      while (i < text.length && text[i] !== '\n') i++;
      continue;
    }
    if (c === '/' && text[i + 1] === '*') {
      i += 2;
      while (i < text.length && !(text[i] === '*' && text[i + 1] === '/')) i++;
      i = Math.min(text.length, i + 2);
      continue;
    }
    if (c === openChar) depth++;
    else if (c === closeChar) {
      depth--;
      if (depth === 0) return i;
    }
    i++;
  }
  return -1;
}

function parseLiteralAt(text, startPos, options = {}) {
  const bindings = options.bindings || null;
  const len = text.length;
  let pos = skipWs(text, startPos);

  function fail(msg) {
    throw new LiteralParseError(`${msg} at offset ${pos}`);
  }

  function parseValue() {
    pos = skipWs(text, pos);
    if (pos >= len) fail('unexpected end of literal');
    const c = text[pos];
    if (c === '{') return parseObject();
    if (c === '[') return parseArray();
    if (c === '"' || c === "'") return parseQuotedString(c);
    if (c === '`') return parseTemplateString();
    if (c === '-' || c === '+') {
      const sign = c;
      pos++;
      pos = skipWs(text, pos);
      if (!(text[pos] >= '0' && text[pos] <= '9') && text[pos] !== '.') fail('non-literal unary expression');
      const n = parseNumber();
      return sign === '-' ? -n : n;
    }
    if ((c >= '0' && c <= '9') || (c === '.' && text[pos + 1] >= '0' && text[pos + 1] <= '9')) return parseNumber();
    if (c === 't' && text.startsWith('true', pos) && !/[A-Za-z0-9_$]/.test(text[pos + 4] || '')) { pos += 4; return true; }
    if (c === 'f' && text.startsWith('false', pos) && !/[A-Za-z0-9_$]/.test(text[pos + 5] || '')) { pos += 5; return false; }
    if (c === 'n' && text.startsWith('null', pos) && !/[A-Za-z0-9_$]/.test(text[pos + 4] || '')) { pos += 4; return null; }
    if (/[A-Za-z_$]/.test(c)) {
      let end = pos + 1;
      while (end < len && /[A-Za-z0-9_$]/.test(text[end])) end++;
      const name = text.slice(pos, end);
      if (bindings && hasOwn(bindings, name)) {
        pos = end;
        return bindings[name];
      }
      fail(`non-literal identifier '${name}'`);
    }
    fail(`unexpected token '${c}'`);
  }

  function parseNumber() {
    const rest = text.slice(pos);
    const m = /^(?:0[xX][0-9a-fA-F]+|(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?)/.exec(rest);
    if (!m) fail('invalid number literal');
    pos += m[0].length;
    if (/[A-Za-z0-9_$]/.test(text[pos] || '')) fail('invalid number suffix');
    const n = Number(m[0]);
    if (!Number.isFinite(n)) fail('non-finite number literal');
    return n;
  }

  function parseEscape() {
    if (pos >= len) fail('unterminated escape sequence');
    const e = text[pos++];
    switch (e) {
      case 'n': return '\n';
      case 'r': return '\r';
      case 't': return '\t';
      case 'b': return '\b';
      case 'f': return '\f';
      case 'v': return '\v';
      case '0': return '\0';
      case '\n': return '';
      case '\r': if (text[pos] === '\n') pos++; return '';
      case 'x': {
        const hex = text.slice(pos, pos + 2);
        pos += 2;
        if (!/^[0-9a-fA-F]{2}$/.test(hex)) fail('invalid \\x escape');
        return String.fromCharCode(parseInt(hex, 16));
      }
      case 'u': {
        if (text[pos] === '{') {
          const close = text.indexOf('}', pos + 1);
          if (close < 0) fail('invalid \\u escape');
          const hex = text.slice(pos + 1, close);
          pos = close + 1;
          if (!/^[0-9a-fA-F]{1,6}$/.test(hex)) fail('invalid \\u escape');
          return String.fromCodePoint(parseInt(hex, 16));
        }
        const hex = text.slice(pos, pos + 4);
        pos += 4;
        if (!/^[0-9a-fA-F]{4}$/.test(hex)) fail('invalid \\u escape');
        return String.fromCharCode(parseInt(hex, 16));
      }
      default: return e;
    }
  }

  function parseQuotedString(quote) {
    pos++;
    let out = '';
    while (pos < len) {
      const c = text[pos++];
      if (c === quote) return out;
      if (c === '\\') { out += parseEscape(); continue; }
      if (c === '\n' || c === '\r') fail('newline in string literal');
      out += c;
    }
    fail('unterminated string literal');
  }

  function parseTemplateString() {
    const close = scanTemplateLiteral(text, pos);
    if (close < 0) fail('unterminated template literal');
    const raw = text.slice(pos + 1, close);
    if (raw.includes('${')) fail('template literal with interpolation is not a plain literal');
    let out = '';
    let i = 0;
    while (i < raw.length) {
      const c = raw[i++];
      if (c === '\\') {
        const e = raw[i++];
        switch (e) {
          case 'n': out += '\n'; break;
          case 'r': out += '\r'; break;
          case 't': out += '\t'; break;
          case 'b': out += '\b'; break;
          case 'f': out += '\f'; break;
          case 'v': out += '\v'; break;
          case '0': out += '\0'; break;
          case '\n': break;
          case '\r': if (raw[i] === '\n') i++; break;
          default: out += e;
        }
      } else {
        out += c;
      }
    }
    pos = close + 1;
    return out;
  }

  function parseArray() {
    pos++; // [
    const arr = [];
    pos = skipWs(text, pos);
    if (text[pos] === ']') { pos++; return arr; }
    while (true) {
      arr.push(parseValue());
      pos = skipWs(text, pos);
      if (text[pos] === ',') {
        pos++;
        pos = skipWs(text, pos);
        if (text[pos] === ']') { pos++; return arr; }
        continue;
      }
      if (text[pos] === ']') { pos++; return arr; }
      fail("expected ',' or ']' in array literal");
    }
  }

  function parseObject() {
    pos++; // {
    const obj = {};
    pos = skipWs(text, pos);
    if (text[pos] === '}') { pos++; return obj; }
    while (true) {
      pos = skipWs(text, pos);
      if (text[pos] === '}') { pos++; return obj; }
      let key;
      const c = text[pos];
      if (c === '"' || c === "'") key = parseQuotedString(c);
      else if (/[A-Za-z0-9_$]/.test(c)) {
        let end = pos;
        while (end < len && /[A-Za-z0-9_$]/.test(text[end])) end++;
        key = text.slice(pos, end);
        pos = end;
      } else {
        fail('unsupported object key');
      }
      pos = skipWs(text, pos);
      let value;
      if (text[pos] === ':') {
        pos++;
        value = parseValue();
      } else if (text[pos] === ',' || text[pos] === '}') {
        if (bindings && hasOwn(bindings, key)) value = bindings[key];
        else fail(`non-literal shorthand property '${key}'`);
      } else {
        fail(`expected ':' after key '${key}'`);
      }
      if (key === '__proto__') {
        Object.defineProperty(obj, key, { value, enumerable: true, writable: true, configurable: true });
      } else {
        obj[key] = value;
      }
      pos = skipWs(text, pos);
      if (text[pos] === ',') {
        pos++;
        continue;
      }
      if (text[pos] === '}') { pos++; return obj; }
      fail("expected ',' or '}' in object literal");
    }
  }

  const value = parseValue();
  return { value, end: pos };
}

function checkLiteralTerminator(text, pos) {
  let i = pos;
  while (i < text.length) {
    const c = text[i];
    if (c === ' ' || c === '\t') { i++; continue; }
    if (c === '\r' || c === '\n' || c === ';') return true;
    if (c === '/' && text[i + 1] === '/') return true;
    if (c === '/' && text[i + 1] === '*') {
      let j = i + 2;
      let sawNewline = false;
      while (j < text.length && !(text[j] === '*' && text[j + 1] === '/')) {
        if (text[j] === '\n') sawNewline = true;
        j++;
      }
      if (j >= text.length) return true;
      i = j + 2;
      if (sawNewline) return true;
      continue;
    }
    return false;
  }
  return true;
}

function scanStatementEnd(text, start) {
  let i = start;
  let depth = 0;
  const len = text.length;
  while (i < len) {
    const c = text[i];
    if (c === '"' || c === "'") { i = skipQuoted(text, i, c) + 1; continue; }
    if (c === '`') {
      const end = scanTemplateLiteral(text, i);
      if (end < 0) return len;
      i = end + 1;
      continue;
    }
    if (c === '/' && text[i + 1] === '/') {
      i += 2;
      while (i < len && text[i] !== '\n') i++;
      continue;
    }
    if (c === '/' && text[i + 1] === '*') {
      i += 2;
      while (i < len && !(text[i] === '*' && text[i + 1] === '/')) i++;
      i = Math.min(len, i + 2);
      continue;
    }
    if (c === '(' || c === '[' || c === '{') { depth++; i++; continue; }
    if (c === ')' || c === ']' || c === '}') { if (depth > 0) depth--; i++; continue; }
    if (depth === 0 && c === ';') return i + 1;
    if (depth === 0 && (c === '\n' || c === '\r')) {
      // Continue when the declaration clearly spans the newline.
      let prev = i - 1;
      while (prev >= start && /\s/.test(text[prev])) prev--;
      const prevChar = prev >= start ? text[prev] : '';
      if ('=+-*/%&|^!?:,([{'.includes(prevChar)) {
        i++;
        continue;
      }
      let next = i + 1;
      while (next < len && (text[next] === ' ' || text[next] === '\t' || text[next] === '\r' || text[next] === '\n')) next++;
      const nextChar = text[next] || '';
      if ('+-*/%&|?:,.'.includes(nextChar)) {
        i = next;
        continue;
      }
      return i;
    }
    i++;
  }
  return len;
}

function lineStartAt(text, pos) {
  return text.lastIndexOf('\n', pos - 1) + 1;
}

function buildSource(file, text, start, end, expandLines = true) {
  let a = start;
  let b = end;
  if (expandLines) {
    a = lineStartAt(text, start);
    const last = Math.max(start, end - 1);
    let lineEnd = text.indexOf('\n', last);
    if (lineEnd === -1) lineEnd = text.length;
    b = Math.max(end, lineEnd);
  }
  const rawText = text.slice(a, b);
  const range = lineRangeOfSlice(text, a, b);
  return {
    source: { file, startLine: range.startLine, endLine: range.endLine, sha256: sha256Hex(rawText) },
    rawText,
  };
}

function readSource(root, file) {
  if (!isValidSourcePath(file)) throw new ExtractFailure(`invalid source path: ${file}`);
  const abs = path.join(root, ...file.split('/'));
  let raw;
  try {
    raw = fs.readFileSync(abs, 'utf8');
  } catch {
    throw new ExtractFailure(`source file not found: ${file}`);
  }
  return toLF(raw);
}

function findTopLevelDecl(text, symbol) {
  if (!IDENTIFIER_RE.test(symbol)) throw new ExtractFailure(`invalid identifier symbol '${symbol}'`);
  const re = new RegExp(`^(?:const|let|var)[ \\t]+${escapeRegExp(symbol)}\\b`, 'gm');
  const matches = [];
  let m;
  while ((m = re.exec(text))) matches.push(m);
  if (matches.length === 0) throw new ExtractFailure(`top-level declaration '${symbol}' not found`);
  if (matches.length > 1) throw new ExtractFailure(`top-level declaration '${symbol}' matched ${matches.length} times`);
  const declStart = matches[0].index;
  let i = declStart + matches[0][0].length;
  i = skipWs(text, i);
  return { declStart, declEnd: scanStatementEnd(text, declStart), eqIndex: i };
}

function fallbackTextResult(file, text, start, end, warning, expandLines = true) {
  const built = buildSource(file, text, start, end, expandLines);
  return { ok: true, params: { '$text': normalizeText(built.rawText) }, source: built.source, rawText: built.rawText, warnings: [warning] };
}

function failResult(message) {
  return { ok: false, params: null, source: null, rawText: '', warnings: [message] };
}

// ---------------------------------------------------------------------------
// Extractors
// ---------------------------------------------------------------------------

function extractRange(anchor, text) {
  const file = anchor.file;
  if (!isNonEmptyString(anchor.start) || !isNonEmptyString(anchor.end)) {
    return failResult(`range anchor requires start and end regex sources`);
  }
  const findMatches = src => {
    let re;
    try {
      re = new RegExp(src, 'gm');
    } catch (e) {
      throw new ExtractFailure(`invalid range regex: ${e.message}`);
    }
    const out = [];
    let m;
    while ((m = re.exec(text))) {
      out.push({ index: m.index, length: m[0].length });
      if (m[0].length === 0) re.lastIndex++;
    }
    return out;
  };
  const starts = findMatches(anchor.start);
  const ends = findMatches(anchor.end);
  if (starts.length !== 1) {
    return failResult(`range start pattern must match exactly once (found ${starts.length})`);
  }
  if (ends.length !== 1) {
    return failResult(`range end pattern must match exactly once (found ${ends.length})`);
  }
  const s = starts[0];
  const e = ends[0];
  const spanStart = anchor.includeStart === false ? s.index + s.length : s.index;
  const spanEnd = anchor.includeEnd === false ? e.index : e.index + e.length;
  if (spanEnd < spanStart) {
    return failResult('range end occurs before range start');
  }
  const raw = text.slice(spanStart, spanEnd);
  const built = buildSource(file, text, spanStart, spanEnd, false);
  return {
    ok: true,
    params: { '$text': normalizeText(raw) },
    source: built.source,
    rawText: built.rawText,
    warnings: [],
  };
}

function extractJsConst(anchor, text) {
  const file = anchor.file;
  const symbol = anchor.symbol;
  if (!isNonEmptyString(symbol)) return failResult('jsConst anchor requires symbol');
  let decl;
  try {
    decl = findTopLevelDecl(text, symbol);
  } catch (e) {
    if (e instanceof ExtractFailure) return failResult(e.message);
    throw e;
  }
  if (text[decl.eqIndex] !== '=') {
    return fallbackTextResult(file, text, decl.declStart, decl.declEnd,
      `jsConst ${symbol}: declaration has no literal initializer; using $text fallback`);
  }
  const valueStart = skipWs(text, decl.eqIndex + 1);
  let parsed;
  try {
    parsed = parseLiteralAt(text, valueStart);
  } catch (e) {
    if (e instanceof LiteralParseError) {
      return fallbackTextResult(file, text, decl.declStart, decl.declEnd,
        `jsConst ${symbol}: non-literal initializer; using $text fallback`);
    }
    throw e;
  }
  if (!checkLiteralTerminator(text, parsed.end)) {
    return fallbackTextResult(file, text, decl.declStart, decl.declEnd,
      `jsConst ${symbol}: initializer is not a standalone literal; using $text fallback`);
  }
  const built = buildSource(file, text, decl.declStart, decl.declEnd, true);
  const params = isPlainObject(parsed.value) ? parsed.value : { value: parsed.value };
  return { ok: true, params, source: built.source, rawText: built.rawText, warnings: [] };
}

function extractShader(anchor, text) {
  const file = anchor.file;
  const symbol = anchor.symbol;
  if (!isNonEmptyString(symbol)) return failResult('shader anchor requires symbol');
  let decl;
  try {
    decl = findTopLevelDecl(text, symbol);
  } catch (e) {
    if (e instanceof ExtractFailure) return failResult(e.message);
    throw e;
  }
  if (text[decl.eqIndex] !== '=') {
    return fallbackTextResult(file, text, decl.declStart, decl.declEnd,
      `shader ${symbol}: declaration has no template literal; using $text fallback`);
  }
  const valueStart = skipWs(text, decl.eqIndex + 1);
  if (text[valueStart] !== '`') {
    return fallbackTextResult(file, text, decl.declStart, decl.declEnd,
      `shader ${symbol}: initializer is not a template literal; using $text fallback`);
  }
  const close = scanTemplateLiteral(text, valueStart);
  if (close < 0) {
    return fallbackTextResult(file, text, decl.declStart, decl.declEnd,
      `shader ${symbol}: unterminated template literal; using $text fallback`);
  }
  const content = text.slice(valueStart + 1, close);
  const end = Math.max(decl.declEnd, close + 1);
  const built = buildSource(file, text, decl.declStart, end, true);
  return {
    ok: true,
    params: { '$text': normalizeText(content) },
    source: built.source,
    rawText: built.rawText,
    warnings: [],
  };
}

function splitTopLevelArgs(text, start, end) {
  const args = [];
  let argStart = start;
  let i = start;
  while (i < end) {
    const c = text[i];
    if (c === '"' || c === "'") { i = skipQuoted(text, i, c) + 1; continue; }
    if (c === '`') {
      const t = scanTemplateLiteral(text, i);
      i = t < 0 ? end : t + 1;
      continue;
    }
    if (c === '/' && text[i + 1] === '/') {
      i += 2;
      while (i < end && text[i] !== '\n') i++;
      continue;
    }
    if (c === '/' && text[i + 1] === '*') {
      i += 2;
      while (i < end && !(text[i] === '*' && text[i + 1] === '/')) i++;
      i = Math.min(end, i + 2);
      continue;
    }
    if (c === '{' || c === '[' || c === '(') {
      const closeChar = c === '{' ? '}' : c === '[' ? ']' : ')';
      const close = findBalanced(text, i, c, closeChar);
      i = close < 0 ? end : close + 1;
      continue;
    }
    if (c === ',') {
      args.push(trimRange(text, argStart, i));
      argStart = i + 1;
      i++;
      continue;
    }
    i++;
  }
  const last = trimRange(text, argStart, end);
  if (last.start < last.end) args.push(last);
  return args;
}

function trimRange(text, start, end) {
  let a = start;
  let b = end;
  while (a < b && /\s/.test(text[a])) a++;
  while (b > a && /\s/.test(text[b - 1])) b--;
  return { start: a, end: b };
}

function parseLiteralRange(text, range, options) {
  const parsed = parseLiteralAt(text, range.start, options);
  let tail = parsed.end;
  while (tail < range.end && /\s/.test(text[tail])) tail++;
  if (tail < range.end) {
    // allow trailing comments before closing argument
    if (text[tail] === '/' && (text[tail + 1] === '/' || text[tail + 1] === '*')) {
      const skip = skipWs(text, tail);
      if (skip === range.end) return parsed;
    }
    throw new LiteralParseError('unexpected trailing content in literal argument');
  }
  return parsed;
}

function extractCosmeticFx(anchor, text) {
  const file = anchor.file;
  const symbol = anchor.symbol;
  if (!isNonEmptyString(symbol)) return failResult('cosmeticFx anchor requires symbol');
  const itemRe = new RegExp(`^[ \\t]*(?:['"]${escapeRegExp(symbol)}['"]|${escapeRegExp(symbol)})\\s*:\\s*\\{`, 'gm');
  const itemMatches = [];
  let m;
  while ((m = itemRe.exec(text))) itemMatches.push(m);
  if (itemMatches.length === 0) {
    return failResult(`cosmetic item '${symbol}' not found in ${file}`);
  }
  if (itemMatches.length > 1) {
    return failResult(`cosmetic item '${symbol}' matched ${itemMatches.length} times in ${file}`);
  }
  const itemStart = itemMatches[0].index;
  const itemOpen = itemMatches[0].index + itemMatches[0][0].length - 1;
  const itemClose = findBalanced(text, itemOpen, '{', '}');
  if (itemClose < 0) return failResult(`cosmetic item '${symbol}' object is unbalanced`);
  const itemSpan = { start: itemStart, end: itemClose + 1 };

  let fxMatch = null;
  let fxCount = 0;
  const fxRe = /\bfx\s*:\s*(_make(?:Boost|Combat|Aura|Slash)Fx)\s*\(/g;
  fxRe.lastIndex = itemOpen;
  let fm;
  while ((fm = fxRe.exec(text))) {
    if (fm.index >= itemClose) break;
    fxCount++;
    if (!fxMatch) fxMatch = { index: fm.index, text: fm[0], builder: fm[1] };
  }
  if (fxCount === 0) {
    return fallbackTextResult(file, text, itemSpan.start, itemSpan.end,
      `cosmeticFx ${symbol}: no fx builder call found; using $text fallback`);
  }
  if (fxCount > 1) {
    return failResult(`cosmeticFx ${symbol}: multiple fx builder calls found in item`);
  }
  const builderName = fxMatch.builder;
  const builderStart = fxMatch.index + fxMatch.text.lastIndexOf(builderName);
  const openParen = fxMatch.index + fxMatch.text.length - 1;
  const closeParen = findBalanced(text, openParen, '(', ')');
  if (closeParen < 0) return failResult(`cosmeticFx ${symbol}: fx builder call is unbalanced`);
  const callSpan = { start: builderStart, end: closeParen + 1 };
  const args = splitTopLevelArgs(text, openParen + 1, closeParen);
  if (args.length < 2) {
    return fallbackTextResult(file, text, callSpan.start, callSpan.end,
      `cosmeticFx ${symbol}: fx builder call missing config argument; using $text fallback`);
  }

  let callId;
  try {
    const idParsed = parseLiteralRange(text, args[0]);
    if (typeof idParsed.value !== 'string') throw new LiteralParseError('first fx argument is not a string');
    callId = idParsed.value;
  } catch (e) {
    if (e instanceof LiteralParseError) {
      return fallbackTextResult(file, text, callSpan.start, callSpan.end,
        `cosmeticFx ${symbol}: malformed fx builder id argument; using $text fallback`);
    }
    throw e;
  }
  if (callId !== symbol) {
    return fallbackTextResult(file, text, callSpan.start, callSpan.end,
      `cosmeticFx ${symbol}: fx builder id '${callId}' does not match item; using $text fallback`);
  }

  let cfg;
  try {
    cfg = parseLiteralRange(text, args[1]).value;
  } catch (e) {
    if (e instanceof LiteralParseError) {
      return fallbackTextResult(file, text, callSpan.start, callSpan.end,
        `cosmeticFx ${symbol}: fx config is not a plain object literal; using $text fallback`);
    }
    throw e;
  }
  if (!isPlainObject(cfg)) {
    return fallbackTextResult(file, text, callSpan.start, callSpan.end,
      `cosmeticFx ${symbol}: fx config is not an object literal; using $text fallback`);
  }

  const fnRe = new RegExp(`function\\s+${escapeRegExp(builderName)}\\s*\\([^)]*\\)\\s*\\{`, 'g');
  const fnMatches = [];
  let fnm;
  while ((fnm = fnRe.exec(text))) fnMatches.push(fnm);
  if (fnMatches.length === 0) {
    return fallbackTextResult(file, text, callSpan.start, callSpan.end,
      `cosmeticFx ${symbol}: builder ${builderName} not found in ${file}; using $text fallback`);
  }
  if (fnMatches.length > 1) {
    return failResult(`cosmeticFx ${symbol}: builder ${builderName} matched ${fnMatches.length} times`);
  }
  const bodyOpen = fnMatches[0].index + fnMatches[0][0].length - 1;
  const bodyClose = findBalanced(text, bodyOpen, '{', '}');
  if (bodyClose < 0) return failResult(`cosmeticFx ${symbol}: builder ${builderName} body is unbalanced`);
  const bodyText = text.slice(bodyOpen, bodyClose + 1);
  const baseRel = /\bconst\s+base\s*=\s*\{/.exec(bodyText);
  if (!baseRel) {
    return fallbackTextResult(file, text, callSpan.start, callSpan.end,
      `cosmeticFx ${symbol}: builder ${builderName} base literal not found; using $text fallback`);
  }
  const baseOpen = bodyOpen + baseRel.index + baseRel[0].length - 1;
  const baseClose = findBalanced(text, baseOpen, '{', '}');
  if (baseClose < 0) return failResult(`cosmeticFx ${symbol}: builder ${builderName} base literal is unbalanced`);
  let base;
  try {
    base = parseLiteralRange(text, { start: baseOpen, end: baseClose + 1 }, { bindings: { id: symbol } }).value;
  } catch (e) {
    if (e instanceof LiteralParseError) {
      return fallbackTextResult(file, text, callSpan.start, callSpan.end,
        `cosmeticFx ${symbol}: builder base literal is not plain; using $text fallback`);
    }
    throw e;
  }
  if (!isPlainObject(base)) {
    return fallbackTextResult(file, text, callSpan.start, callSpan.end,
      `cosmeticFx ${symbol}: builder base literal is not an object; using $text fallback`);
  }

  const merged = Object.assign({}, base, cfg);
  merged.colors = Object.assign({}, isPlainObject(base.colors) ? base.colors : {}, isPlainObject(cfg.colors) ? cfg.colors : {});
  delete merged.rgb;
  delete merged.slashColor;
  delete merged.coreColor;
  delete merged.trailColor;

  const built = buildSource(file, text, callSpan.start, callSpan.end, true);
  return { ok: true, params: merged, source: built.source, rawText: built.rawText, warnings: [] };
}

function maskCssComments(text) {
  const out = text.split('');
  let i = 0;
  while (i < text.length) {
    if (text[i] === '/' && text[i + 1] === '*') {
      let j = i + 2;
      while (j < text.length && !(text[j] === '*' && text[j + 1] === '/')) {
        if (out[j] !== '\n') out[j] = ' ';
        j++;
      }
      out[i] = ' ';
      out[i + 1] = ' ';
      if (j < text.length) { out[j] = ' '; out[j + 1] = ' '; }
      i = j + 2;
      continue;
    }
    i++;
  }
  return out.join('');
}

function extractCssBlock(anchor, text) {
  const file = anchor.file;
  const symbol = anchor.symbol;
  if (!isNonEmptyString(symbol)) return failResult('cssBlock anchor requires symbol');
  const masked = maskCssComments(text);
  let ruleStart = -1;
  let ruleKind = null;
  let keyframesName = null;

  const kfExplicit = /^@keyframes\s+([^\s]+)$/.exec(symbol.trim());
  if (kfExplicit) {
    ruleKind = 'keyframes';
    keyframesName = kfExplicit[1];
  } else {
    const selectorRe = new RegExp(`^[ \\t]*${escapeRegExp(symbol.trim())}[ \\t]*(?=[,{])`, 'gm');
    const matches = [];
    let m;
    while ((m = selectorRe.exec(masked))) matches.push(m);
    if (matches.length > 1) {
      return failResult(`cssBlock ${symbol}: selector matched ${matches.length} rules`);
    }
    if (matches.length === 1) {
      const lead = matches[0][0].length - matches[0][0].trimStart().length;
      ruleStart = matches[0].index + lead;
      ruleKind = 'selector';
    } else {
      // Fallback: allow bare keyframes name.
      const bareKfRe = new RegExp(`@keyframes\\s+${escapeRegExp(symbol.trim())}(?![A-Za-z0-9_-])`, 'g');
      const kms = [];
      let km;
      while ((km = bareKfRe.exec(masked))) kms.push(km);
      if (kms.length > 1) return failResult(`cssBlock ${symbol}: @keyframes matched ${kms.length} times`);
      if (kms.length === 1) {
        ruleKind = 'keyframes';
        keyframesName = symbol.trim();
      }
    }
  }

  if (ruleKind === 'keyframes') {
    const kfRe = new RegExp(`@keyframes\\s+${escapeRegExp(keyframesName)}(?![A-Za-z0-9_-])`, 'g');
    const matches = [];
    let m;
    while ((m = kfRe.exec(masked))) matches.push(m);
    if (matches.length === 0) return failResult(`cssBlock: @keyframes ${keyframesName} not found in ${file}`);
    if (matches.length > 1) return failResult(`cssBlock: @keyframes ${keyframesName} matched ${matches.length} times in ${file}`);
    ruleStart = matches[0].index;
  }

  if (ruleStart < 0) return failResult(`cssBlock: rule '${symbol}' not found in ${file}`);
  const openBrace = text.indexOf('{', ruleStart);
  if (openBrace < 0) return failResult(`cssBlock: rule '${symbol}' has no opening brace`);
  const between = text.slice(ruleStart, openBrace);
  if (/[;}]/.test(maskCssComments(between))) {
    return failResult(`cssBlock: rule '${symbol}' selector is malformed`);
  }
  const closeBrace = findBalanced(text, openBrace, '{', '}');
  if (closeBrace < 0) return failResult(`cssBlock: rule '${symbol}' block is unbalanced`);
  const rawBlock = text.slice(ruleStart, closeBrace + 1);
  const built = buildSource(file, text, ruleStart, closeBrace + 1, true);
  return {
    ok: true,
    params: { '$text': normalizeText(rawBlock) },
    source: built.source,
    rawText: built.rawText,
    warnings: [],
  };
}

function scanTopLevelProperties(text, start, end) {
  const props = [];
  const len = end;
  let i = start;
  while (i < len) {
    // skip whitespace, comments, commas
    i = skipWs(text, i);
    while (i < len && text[i] === ',') { i++; i = skipWs(text, i); }
    if (i >= len) break;
    if (text[i] === '}') break;

    let key = null;
    if (text[i] === '"' || text[i] === "'") {
      const close = skipQuoted(text, i, text[i]);
      try {
        const parsed = parseLiteralAt(text, i);
        key = typeof parsed.value === 'string' ? parsed.value : null;
      } catch {
        key = null;
      }
      i = close + 1;
    } else if (/[A-Za-z_$]/.test(text[i])) {
      let j = i;
      while (j < len && /[A-Za-z0-9_$]/.test(text[j])) j++;
      key = text.slice(i, j);
      i = j;
    } else if (text[i] === '[') {
      const close = findBalanced(text, i, '[', ']');
      i = close < 0 ? len : close + 1;
    } else {
      i++;
      continue;
    }
    i = skipWs(text, i);
    if (text[i] !== ':') {
      // skip to next top-level comma
      i = skipValueToComma(text, i, len);
      continue;
    }
    i++;
    const valueStart = skipWs(text, i);
    let j = valueStart;
    let depth = 0;
    while (j < len) {
      const c = text[j];
      if (c === '"' || c === "'") { j = skipQuoted(text, j, c) + 1; continue; }
      if (c === '`') {
        const t = scanTemplateLiteral(text, j);
        j = t < 0 ? len : t + 1;
        continue;
      }
      if (c === '/' && text[j + 1] === '/') {
        j += 2;
        while (j < len && text[j] !== '\n') j++;
        continue;
      }
      if (c === '/' && text[j + 1] === '*') {
        j += 2;
        while (j < len && !(text[j] === '*' && text[j + 1] === '/')) j++;
        j = Math.min(len, j + 2);
        continue;
      }
      if (c === '{' || c === '[' || c === '(') { depth++; j++; continue; }
      if (c === '}' || c === ']' || c === ')') { if (depth > 0) depth--; j++; continue; }
      if (depth === 0 && c === ',') break;
      j++;
    }
    let valueEnd = j;
    while (valueEnd > valueStart && /\s/.test(text[valueEnd - 1])) valueEnd--;
    if (key) props.push({ key, valueStart, valueEnd });
    i = j;
    if (i < len && text[i] === ',') i++;
  }
  return props;
}

function skipValueToComma(text, start, end) {
  let i = start;
  let depth = 0;
  while (i < end) {
    const c = text[i];
    if (c === '"' || c === "'") { i = skipQuoted(text, i, c) + 1; continue; }
    if (c === '`') { const t = scanTemplateLiteral(text, i); i = t < 0 ? end : t + 1; continue; }
    if (c === '{' || c === '[' || c === '(') { depth++; i++; continue; }
    if (c === '}' || c === ']' || c === ')') { if (depth > 0) depth--; i++; continue; }
    if (depth === 0 && c === ',') return i;
    i++;
  }
  return end;
}

function extractAtmosphere(anchor, text) {
  const file = anchor.file;
  const symbol = anchor.symbol;
  if (!isNonEmptyString(symbol)) return failResult('atmosphere anchor requires symbol');
  const defRe = /\bdefineMap\s*\(\s*\{/g;
  const defs = [];
  let dm;
  while ((dm = defRe.exec(text))) defs.push(dm);
  if (defs.length === 0) return failResult(`defineMap({...}) not found in ${file}`);
  const matching = [];
  for (const def of defs) {
    const openBrace = def.index + def[0].length - 1;
    const closeBrace = findBalanced(text, openBrace, '{', '}');
    if (closeBrace < 0) continue;
    const props = scanTopLevelProperties(text, openBrace + 1, closeBrace);
    const idProp = props.find(p => p.key === 'id');
    if (!idProp) continue;
    let idVal = null;
    try {
      const parsed = parseLiteralRange(text, { start: idProp.valueStart, end: idProp.valueEnd });
      if (typeof parsed.value === 'string') idVal = parsed.value;
    } catch {
      idVal = null;
    }
    if (idVal === symbol) matching.push({ openBrace, closeBrace, props });
  }
  if (matching.length === 0) {
    return failResult(`atmosphere map '${symbol}' not found in ${file}`);
  }
  if (matching.length > 1) {
    return failResult(`atmosphere map '${symbol}' matched ${matching.length} defineMap calls in ${file}`);
  }
  const def = matching[0];
  const atms = def.props.filter(p => p.key === 'atmosphere');
  if (atms.length === 0) {
    return failResult(`atmosphere property not found for map '${symbol}' in ${file}`);
  }
  if (atms.length > 1) {
    return failResult(`atmosphere property matched ${atms.length} times for map '${symbol}' in ${file}`);
  }
  const atm = atms[0];
  const valueText = text.slice(atm.valueStart, atm.valueEnd).trim();

  if (valueText.startsWith('{')) {
    let parsed;
    try {
      parsed = parseLiteralRange(text, { start: atm.valueStart, end: atm.valueEnd });
    } catch (e) {
      if (e instanceof LiteralParseError) {
        return fallbackTextResult(file, text, atm.valueStart, atm.valueEnd,
          `atmosphere ${symbol}: inline atmosphere is not a plain literal; using $text fallback`);
      }
      throw e;
    }
    if (!isPlainObject(parsed.value)) {
      return fallbackTextResult(file, text, atm.valueStart, atm.valueEnd,
        `atmosphere ${symbol}: inline atmosphere is not an object; using $text fallback`);
    }
    const built = buildSource(file, text, atm.valueStart, atm.valueEnd, true);
    return { ok: true, params: parsed.value, source: built.source, rawText: built.rawText, warnings: [] };
  }

  if (IDENTIFIER_RE.test(valueText)) {
    let decl;
    try {
      decl = findTopLevelDecl(text, valueText);
    } catch (e) {
      if (e instanceof ExtractFailure) return failResult(`atmosphere ${symbol}: ${e.message}`);
      throw e;
    }
    if (text[decl.eqIndex] !== '=') {
      return fallbackTextResult(file, text, decl.declStart, decl.declEnd,
        `atmosphere ${symbol}: referenced const '${valueText}' has no initializer; using $text fallback`);
    }
    const initStart = skipWs(text, decl.eqIndex + 1);
    let parsed;
    try {
      parsed = parseLiteralAt(text, initStart);
    } catch (e) {
      if (e instanceof LiteralParseError) {
        return fallbackTextResult(file, text, decl.declStart, decl.declEnd,
          `atmosphere ${symbol}: const '${valueText}' is not a plain literal; using $text fallback`);
      }
      throw e;
    }
    if (!isPlainObject(parsed.value)) {
      return fallbackTextResult(file, text, decl.declStart, decl.declEnd,
        `atmosphere ${symbol}: const '${valueText}' is not an object literal; using $text fallback`);
    }
    const built = buildSource(file, text, decl.declStart, decl.declEnd, true);
    return { ok: true, params: parsed.value, source: built.source, rawText: built.rawText, warnings: [] };
  }

  return fallbackTextResult(file, text, atm.valueStart, atm.valueEnd,
    `atmosphere ${symbol}: atmosphere value is not an inline object or identifier const; using $text fallback`);
}

// ---------------------------------------------------------------------------
// Public extraction API
// ---------------------------------------------------------------------------

export function extractAnchor(anchor, root) {
  try {
    if (!isPlainObject(anchor)) return failResult('anchor must be an object');
    const file = anchor.file;
    if (!isValidSourcePath(file)) return failResult(`invalid source path: ${JSON.stringify(file)}`);
    if (!EXTRACTORS.includes(anchor.extractor)) return failResult(`unknown extractor: ${JSON.stringify(anchor.extractor)}`);
    const text = readSource(root, file);
    switch (anchor.extractor) {
      case 'cosmeticFx': return extractCosmeticFx(anchor, text);
      case 'jsConst': return extractJsConst(anchor, text);
      case 'shader': return extractShader(anchor, text);
      case 'atmosphere': return extractAtmosphere(anchor, text);
      case 'cssBlock': return extractCssBlock(anchor, text);
      case 'range': return extractRange(anchor, text);
      default: return failResult(`unknown extractor: ${JSON.stringify(anchor.extractor)}`);
    }
  } catch (e) {
    if (e instanceof ExtractFailure) return failResult(e.message);
    if (e instanceof LiteralParseError) return failResult(`parse error: ${e.message}`);
    return failResult(`hard extraction error: ${e && e.message ? e.message : String(e)}`);
  }
}

export function extractEntry(entry, root) {
  const warnings = [];
  const sources = [];
  const paramParts = [];
  let ok = true;
  const anchors = entry && Array.isArray(entry.anchors) ? entry.anchors : null;
  if (!anchors || anchors.length === 0) {
    return {
      extracted: { params: {}, sources: [] },
      validation: { ok: false, warnings: ['entry has no anchors'] },
    };
  }
  for (let i = 0; i < anchors.length; i++) {
    const anchor = anchors[i];
    const result = extractAnchor(anchor, root);
    if (!result.ok) ok = false;
    if (result.warnings && result.warnings.length) warnings.push(...result.warnings);
    if (result.source) sources.push(result.source);
    if (result.params !== undefined) paramParts.push({ anchor, params: result.params });
  }
  let params;
  if (paramParts.length === 1) {
    params = paramParts[0].params;
  } else if (paramParts.length > 1) {
    params = {};
    for (let i = 0; i < paramParts.length; i++) {
      const anchor = paramParts[i].anchor || {};
      let key = anchor.symbol || anchor.extractor || `anchor${i + 1}`;
      if (hasOwn(params, key)) key = `${key}#${i + 1}`;
      params[key] = paramParts[i].params;
    }
  } else {
    params = {};
  }
  return {
    extracted: { params, sources },
    validation: { ok, warnings },
  };
}

export function loadCatalog(root) {
  const abs = path.join(root, ...CATALOG_REL.split('/'));
  let raw;
  try {
    raw = fs.readFileSync(abs, 'utf8');
  } catch (e) {
    throw new Error(`failed to read ${CATALOG_REL}: ${e.message}`);
  }
  try {
    return JSON.parse(raw);
  } catch (e) {
    throw new Error(`failed to parse ${CATALOG_REL}: ${e.message}`);
  }
}

export function listCosmeticPresets(root) {
  const rel = 'src/engine/cosmetics.js';
  const text = readSource(root, rel);
  const re = /fx\s*:\s*_make(Boost|Combat|Aura|Slash)Fx\s*\(\s*(['"])([^'"]+)\2/g;
  const slotOf = { Boost: 'fxBoost', Combat: 'fxCombat', Aura: 'fxAura', Slash: 'weapon' };
  const out = [];
  const seen = new Set();
  let m;
  while ((m = re.exec(text))) {
    const id = m[3];
    if (seen.has(id)) continue;
    seen.add(id);
    out.push({ id, slot: slotOf[m[1]] });
  }
  return out;
}
