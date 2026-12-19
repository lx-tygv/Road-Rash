// Road Rash Workbench — shared preview-stage controller (zero dependencies).
// Used by the detail-page preview (app.js) and standalone preview.html.

import {
  buildGameUrl,
  validateRecipe,
  validateStage,
  runRecipe,
  runRecipeSteps,
} from '/recipe.js';

export const PREVIEW_PREFS_KEY = 'workbench.preview';
export const PREVIEW_DEFAULT_PREFS = Object.freeze({ background: false, loop: true, sound: false });

export function normalizePrefs(raw) {
  const out = { ...PREVIEW_DEFAULT_PREFS };
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    if (typeof raw.background === 'boolean') out.background = raw.background;
    if (typeof raw.loop === 'boolean') out.loop = raw.loop;
    if (typeof raw.sound === 'boolean') out.sound = raw.sound;
  }
  return out;
}

export function loadPreviewPrefs() {
  try {
    const raw = localStorage.getItem(PREVIEW_PREFS_KEY);
    if (!raw) return { ...PREVIEW_DEFAULT_PREFS };
    return normalizePrefs(JSON.parse(raw));
  } catch {
    return { ...PREVIEW_DEFAULT_PREFS };
  }
}

export function savePreviewPrefs(prefs) {
  try {
    localStorage.setItem(PREVIEW_PREFS_KEY, JSON.stringify(normalizePrefs(prefs)));
  } catch {
    /* storage unavailable */
  }
}

function stageConfig(entry, background, soundOn) {
  const st = entry && entry.preview && entry.preview.stage ? entry.preview.stage : {};
  return {
    layer: entry.layer,
    target: st.target || entry.id,
    background: !!background,
    carrier: st.carrier || 'none',
    components: Array.isArray(st.components) ? st.components.slice() : [],
    context: st.context || '',
    targetSelector: st.targetSelector || '',
    contextSelector: st.contextSelector || '',
    muted: !soundOn,
  };
}

function navigateFrame(frame, url, signal, maxMs) {
  return new Promise((resolve) => {
    let done = false;
    let timer = null;
    const finish = () => {
      if (done) return;
      done = true;
      if (timer !== null) clearTimeout(timer);
      frame.removeEventListener('load', finish);
      if (signal) signal.removeEventListener('abort', finish);
      resolve();
    };
    frame.addEventListener('load', finish);
    if (signal) signal.addEventListener('abort', finish, { once: true });
    timer = setTimeout(finish, maxMs);
    frame.src = url;
  });
}

async function loadFrame(frame, url, signal) {
  const current = frame.getAttribute('src') || '';
  if (current && current !== 'about:blank') {
    await navigateFrame(frame, 'about:blank', signal, 400);
  }
  if (signal && signal.aborted) {
    const err = new Error('preview aborted');
    err.name = 'AbortError';
    throw err;
  }
  await navigateFrame(frame, url, signal, 12000);
  if (signal && signal.aborted) {
    const err = new Error('preview aborted');
    err.name = 'AbortError';
    throw err;
  }
}

function isAbort(err) {
  return !!(err && err.name === 'AbortError');
}

function errMsg(err) {
  return err && err.message ? err.message : String(err);
}

export class PreviewSession {
  /**
   * opts: { frame, entry, onUpdate?, prefs?, forcePrefs? }
   * forcePrefs: values from preview.html URL params (not persisted).
   */
  constructor({ frame, entry, onUpdate, prefs, forcePrefs } = {}) {
    this.frame = frame;
    this.entry = entry;
    this.onUpdate = typeof onUpdate === 'function' ? onUpdate : null;
    this.prefs = normalizePrefs(prefs || loadPreviewPrefs());
    if (forcePrefs) Object.assign(this.prefs, normalizePrefs({ ...this.prefs, ...forcePrefs }));
    this.preview = entry && entry.preview && typeof entry.preview === 'object' ? entry.preview : {};
    this.stage = this.preview.stage && typeof this.preview.stage === 'object' ? this.preview.stage : null;
    this.loopMs = this.stage && Number.isFinite(this.stage.loopMs) ? this.stage.loopMs : 2000;
    this.controller = null;
    this.runToken = 0;
    this.destroyed = false;
    this.fallback = false;
    this.fallbackReason = '';
    this.paused = false;
    this.started = false;
    this.stageActive = false;
    this.iterations = 0;
    this.status = 'loading';
    this.message = '';
    this.loopTimer = null;
    this.cycling = false;
    this.pauseStyle = null;
    this.appliedBackground = null;
  }

  snapshot() {
    return {
      id: this.entry ? this.entry.id : '',
      mode: 'live',
      status: this.status,
      message: this.message,
      background: this.prefs.background,
      effectiveBackground: this.effectiveBackground(),
      loop: this.prefs.loop,
      paused: this.paused,
      sound: this.prefs.sound,
      fallback: this.fallback,
      fallbackReason: this.fallbackReason,
      stageActive: this.stageActive,
      stageMode: this.stageActive ? (this.entry ? this.entry.layer : '') : 'scene',
      isolated: this.stageActive && !this.effectiveBackground(),
      iterations: this.iterations,
      loopMs: this.loopMs,
      stageKind: this.stage ? this.stage.kind : '',
      layer: this.entry ? this.entry.layer : '',
    };
  }

  effectiveBackground() {
    return this.fallback ? true : !!this.prefs.background;
  }

  emit() {
    if (this.onUpdate) {
      try { this.onUpdate(this.snapshot()); } catch { /* UI callback must not break playback */ }
    }
  }

  setStatus(status, message = '') {
    this.status = status;
    this.message = message == null ? '' : String(message);
    this.emit();
  }

  clearLoopTimer() {
    if (this.loopTimer !== null) {
      clearTimeout(this.loopTimer);
      this.loopTimer = null;
    }
  }

  freezeGame(frozen) {
    try {
      const win = this.frame && this.frame.contentWindow;
      if (win && win.__game && typeof win.__game.freeze === 'function') win.__game.freeze(!!frozen);
    } catch { /* ignore */ }
  }

  applyPauseCss(paused) {
    try {
      const win = this.frame && this.frame.contentWindow;
      const doc = win && win.document;
      if (!doc) return;
      if (paused) {
        if (!this.pauseStyle) {
          this.pauseStyle = doc.createElement('style');
          this.pauseStyle.id = 'wb-preview-pause-style';
          this.pauseStyle.textContent = 'html.wb-pv-paused *, html.wb-pv-paused *::before, html.wb-pv-paused *::after { animation-play-state: paused !important; }';
          doc.head.appendChild(this.pauseStyle);
        }
        doc.documentElement.classList.add('wb-pv-paused');
      } else {
        doc.documentElement.classList.remove('wb-pv-paused');
        if (this.pauseStyle && this.pauseStyle.parentNode) this.pauseStyle.parentNode.removeChild(this.pauseStyle);
        this.pauseStyle = null;
      }
    } catch { /* ignore */ }
  }

  setPaused(paused) {
    if (!this.started || this.destroyed) return;
    const next = !!paused;
    if (this.paused === next) return;
    this.paused = next;
    if (next) {
      this.clearLoopTimer();
      this.freezeGame(true);
      this.applyPauseCss(true);
    } else {
      this.freezeGame(false);
      this.applyPauseCss(false);
      if (this.prefs.loop && this.stage && this.stage.kind !== 'continuous') {
        if (this.fallback) this.scheduleFallbackLoop();
        else this.scheduleLoop();
      }
    }
    this.emit();
  }

  togglePause() {
    this.setPaused(!this.paused);
  }

  syncMuted() {
    try {
      const win = this.frame && this.frame.contentWindow;
      const game = win && win.__game;
      if (!game) return;
      if (typeof game.previewSetMuted === 'function') game.previewSetMuted(!this.prefs.sound);
      else if (game.AUDIO) game.AUDIO.muted = !this.prefs.sound;
    } catch { /* ignore */ }
  }

  async applyStage(background) {
    const win = this.frame && this.frame.contentWindow;
    const game = win && win.__game;
    if (!game || typeof game.previewStage !== 'function') {
      throw new Error('preview stage hook unavailable');
    }
    const cfg = stageConfig(this.entry, background, this.prefs.sound);
    const state = game.previewStage(cfg);
    if (!state || state.enabled !== true) throw new Error('preview stage did not activate');
    if (typeof game.previewSetMuted === 'function') game.previewSetMuted(!this.prefs.sound);
    if (this.entry.layer === 'ui' && state.layer !== 'ui') throw new Error('preview stage layer mismatch');
    this.appliedBackground = !!background;
  }

  async setBackground(background) {
    this.prefs.background = !!background;
    savePreviewPrefs(this.prefs);
    if (!this.started || this.destroyed || this.status === 'error') {
      this.emit();
      return;
    }
    if (this.fallback) {
      this.emit();
      return;
    }
    try {
      // Seamless: mutate stage mask in the same iframe; do not reload or reset playback.
      await this.applyStage(this.prefs.background);
      this.emit();
    } catch (err) {
      await this.handleStageFailure(err);
    }
  }

  setLoop(loop) {
    this.prefs.loop = !!loop;
    savePreviewPrefs(this.prefs);
    if (this.started && !this.destroyed && !this.paused) {
      if (this.prefs.loop) {
        if (this.fallback) this.scheduleFallbackLoop();
        else this.scheduleLoop();
      } else this.clearLoopTimer();
    }
    this.emit();
  }

  setSound(soundOn) {
    this.prefs.sound = !!soundOn;
    savePreviewPrefs(this.prefs);
    this.syncMuted();
    this.emit();
  }

  async start() {
    if (this.destroyed) return;
    this.clearLoopTimer();
    if (this.controller) {
      try { this.controller.abort(); } catch { /* ignore */ }
    }
    this.controller = new AbortController();
    this.runToken++;
    this.paused = false;
    this.fallback = false;
    this.fallbackReason = '';
    this.stageActive = false;
    this.iterations = 0;
    this.started = false;
    this.status = 'loading';
    this.message = '';
    this.emit();
    await this.attempt(false, this.runToken, this.controller.signal);
  }

  async attempt(isFallback, token, signal) {
    const frame = this.frame;
    if (!frame) return;
    const recipe = this.preview;
    const validation = validateRecipe(recipe);
    if (!validation.ok) {
      this.setStatus('error', 'recipe 校验失败：' + validation.errors.join('；'));
      return;
    }
    let url;
    try {
      url = buildGameUrl(recipe.url);
    } catch (err) {
      this.setStatus('error', 'preview.url 无效：' + errMsg(err));
      return;
    }
    if (!isFallback) {
      const stageValidation = validateStage(this.stage, this.entry);
      if (!stageValidation.ok) {
        this.fallback = true;
        this.fallbackReason = '独立舞台配置无效：' + stageValidation.errors.join('；');
        isFallback = true;
      }
    }
    this.setStatus('running', isFallback ? '回退完整场景…' : (this.prefs.background ? 'running…' : '准备独立舞台…'));
    try {
      await loadFrame(frame, url, signal);
      if (token !== this.runToken || signal.aborted) return;
      await runRecipe(frame, recipe, {
        signal,
        beforeSteps: async () => {
          if (isFallback) this.syncMuted();
          else await this.applyStage(this.prefs.background);
        },
        onStep: (step, index, total) => {
          if (token === this.runToken) this.setStatus('running', `running ${index + 1}/${total} · ${step.op}`);
        },
      });
      if (token !== this.runToken || signal.aborted) return;
      const win = frame.contentWindow;
      if (win && win.__loopErr) throw new Error('游戏循环错误：' + String(win.__loopErr).split('\n')[0]);
      if (!isFallback && this.stage && this.appliedBackground !== this.prefs.background) {
        // Background preference changed while the recipe was running; sync in place before reporting ready.
        await this.applyStage(this.prefs.background);
        if (token !== this.runToken || signal.aborted) return;
      }
      this.started = true;
      this.paused = false;
      this.freezeGame(false);
      this.applyPauseCss(false);
      if (isFallback) {
        this.fallback = true;
        this.stageActive = false;
        if (!this.fallbackReason) this.fallbackReason = '独立舞台不可用';
      } else {
        this.fallback = false;
        this.stageActive = true;
      }
      this.iterations = 1;
      this.setStatus('ready', '');
      if (!this.fallback && this.prefs.loop && this.stage && this.stage.kind !== 'continuous') this.scheduleLoop();
      else if (this.fallback && this.prefs.loop && this.stage && this.stage.kind !== 'continuous') this.scheduleFallbackLoop();
    } catch (err) {
      if (isAbort(err)) return;
      if (token !== this.runToken || signal.aborted) return;
      if (!isFallback) {
        await this.handleStageFailure(err, token, signal);
      } else {
        this.setStatus('error', errMsg(err));
      }
    }
  }

  async handleStageFailure(err, token = this.runToken, signal = this.controller && this.controller.signal) {
    if (this.fallback) {
      this.setStatus('error', errMsg(err));
      return;
    }
    this.fallback = true;
    this.fallbackReason = errMsg(err);
    this.clearLoopTimer();
    this.freezeGame(false);
    this.applyPauseCss(false);
    this.paused = false;
    try {
      const win = this.frame && this.frame.contentWindow;
      if (win && win.__game && typeof win.__game.previewStage === 'function') win.__game.previewStage(null);
    } catch { /* ignore */ }
    // Keep the frame muted until the fallback reload replaces it.
    this.syncMuted();
    if (this.destroyed || token !== this.runToken) return;
    await this.attempt(true, token, signal);
  }

  scheduleLoop() {
    this.clearLoopTimer();
    if (this.destroyed || this.paused || !this.prefs.loop || !this.started || this.fallback) return;
    if (!this.stage || this.stage.kind === 'continuous') return;
    this.loopTimer = setTimeout(() => {
      this.loopTimer = null;
      this.runCycle().catch((err) => {
        if (err && err.name === 'AbortError') return;
        this.handleStageFailure(err).catch(() => {});
      });
    }, this.loopMs);
  }

  scheduleFallbackLoop() {
    this.clearLoopTimer();
    if (this.destroyed || this.paused || !this.prefs.loop || !this.started || !this.fallback) return;
    if (!this.stage || this.stage.kind === 'continuous') return;
    this.loopTimer = setTimeout(() => {
      this.loopTimer = null;
      if (this.destroyed || this.paused || !this.prefs.loop || !this.fallback) return;
      this.runFallbackCycle().catch((err) => {
        if (err && err.name === 'AbortError') return;
        if (this.destroyed) return;
        this.setStatus('error', errMsg(err));
      });
    }, this.loopMs);
  }

  async runFallbackCycle() {
    if (this.destroyed || this.paused || !this.prefs.loop || this.cycling || !this.started || !this.fallback) return;
    this.cycling = true;
    const token = this.runToken;
    const signal = this.controller && this.controller.signal;
    try {
      const validation = validateRecipe(this.preview);
      if (!validation.ok) throw new Error('recipe 校验失败：' + validation.errors.join('；'));
      this.setStatus('running', '回退完整场景循环…');
      await runRecipe(this.frame, this.preview, {
        signal,
        beforeSteps: async () => { this.syncMuted(); },
      });
      if (this.destroyed || token !== this.runToken || (signal && signal.aborted)) return;
      const win = this.frame && this.frame.contentWindow;
      if (win && win.__loopErr) throw new Error('游戏循环错误：' + String(win.__loopErr).split('\n')[0]);
      if (this.paused || !this.prefs.loop) return;
      this.iterations++;
      this.status = 'ready';
      this.message = '';
      this.emit();
    } catch (err) {
      if (isAbort(err)) return;
      if (this.destroyed || token !== this.runToken) return;
      this.setStatus('error', errMsg(err));
      return;
    } finally {
      this.cycling = false;
    }
    if (!this.destroyed && !this.paused && this.prefs.loop && this.fallback) this.scheduleFallbackLoop();
  }

  async retriggerTarget() {
    const win = this.frame && this.frame.contentWindow;
    const game = win && win.__game;
    if (!game) throw new Error('game unavailable in preview iframe');
    if (this.entry.layer === 'ui') {
      if (typeof game.previewResetEffect === 'function') game.previewResetEffect({ layer: 'ui', target: this.stage.target });
      if (typeof game.previewRetriggerStage !== 'function') throw new Error('previewRetriggerStage unavailable');
      game.previewRetriggerStage(this.stage);
      return;
    }
    if (typeof game.previewResetEffect === 'function') {
      game.previewResetEffect({ layer: this.entry.layer, target: this.stage.target });
    }
    const steps = Array.isArray(this.stage.retrigger) ? this.stage.retrigger : [];
    if (steps.length) {
      await runRecipeSteps(this.frame, steps, { signal: this.controller && this.controller.signal });
    }
  }

  async runCycle() {
    if (this.destroyed || this.paused || !this.prefs.loop || this.cycling || !this.started) return;
    if (this.fallback) {
      await this.restart();
      return;
    }
    this.cycling = true;
    try {
      await this.retriggerTarget();
      if (this.destroyed || this.paused || !this.prefs.loop) return;
      this.iterations++;
      this.status = 'ready';
      this.message = '';
      this.emit();
    } finally {
      this.cycling = false;
    }
    if (!this.destroyed && !this.paused && this.prefs.loop) this.scheduleLoop();
  }

  async restart() {
    if (this.destroyed) return;
    if (!this.started || this.status === 'error') {
      await this.start();
      return;
    }
    if (this.fallback) {
      const keepFallback = true;
      this.runToken++;
      this.clearLoopTimer();
      if (this.controller) { try { this.controller.abort(); } catch { /* ignore */ } }
      this.controller = new AbortController();
      this.paused = false;
      this.iterations = 0;
      this.emit();
      await this.attempt(keepFallback, this.runToken, this.controller.signal);
      return;
    }
    if (this.paused) {
      this.paused = false;
      this.freezeGame(false);
      this.applyPauseCss(false);
    }
    this.clearLoopTimer();
    try {
      await this.retriggerTarget();
      this.iterations++;
      this.status = 'ready';
      this.message = '';
      this.emit();
      if (this.prefs.loop && this.stage && this.stage.kind !== 'continuous') this.scheduleLoop();
    } catch (err) {
      if (isAbort(err)) return;
      await this.handleStageFailure(err);
    }
  }

  destroy() {
    this.destroyed = true;
    this.clearLoopTimer();
    this.runToken++;
    if (this.controller) {
      try { this.controller.abort(); } catch { /* ignore */ }
      this.controller = null;
    }
    this.applyPauseCss(false);
    try {
      if (this.frame) this.frame.src = 'about:blank';
    } catch { /* ignore */ }
    this.started = false;
    this.emit();
  }
}


