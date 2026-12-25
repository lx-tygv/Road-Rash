// Road Rash visualization workbench — on-demand WebP thumbnail capture.
// Starts the workbench HTTP server on a free port, drives headless Chromium over CDP,
// and writes data/media/<fingerprint-hex>/<entryId>.webp for live preview entries.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { startServer } from '../server.mjs';
import * as snapshotLib from './snapshot.mjs';
import * as gitLib from './git.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const MEDIA_REL_FALLBACK = 'tools/workbench/data/media';
const ID_RE = /^(post|fx|cos|env|ui)(\.[a-z0-9][a-z0-9_-]*)+$/;
const VIEWPORT = { width: 960, height: 540 };
const WEBP_QUALITY = 78;
const SETTLE_MS = 150;
const CHROME_STARTUP_TIMEOUT_MS = 15000;
const MAX_PREVIEW_TIMEOUT_MS = 120000;

const HELP = `Usage: node tools/workbench/lib/shots.mjs [options]
Options:
  --changed         Capture live entries added/changed since HEAD snapshot (default)
  --all             Capture all live entries
  --id <id[,id...]> Capture specific entry IDs (repeatable, comma-separated)
  --scene           Capture static-backdrop scene (requires loaded plate, no fallback) instead of isolated effect stage
  --help            Show this help
Environment:
  CHROME_PATH       Override Chromium/Chrome/Edge executable path`;

const PREVIEW_STATUS_EXPR = `(() => {
  const root = document.documentElement;
  const ds = root && root.dataset ? root.dataset : {};
  const status = ds.previewStatus || null;
  const ps = window.__previewState || null;
  let engine = null;
  try {
    const frame = document.getElementById('preview-frame');
    const game = frame && frame.contentWindow && frame.contentWindow.__game;
    if (game && typeof game.previewStageState === 'function') engine = game.previewStageState();
  } catch { engine = null; }
  return {
    href: String(location.href),
    readyState: document.readyState,
    status: status || null,
    stageMode: ds.previewMode || null,
    background: ds.previewBackground || null,
    fallback: ds.previewFallback === '1',
    iterations: Number(ds.previewIterations || 0),
    previewPlate: ds.previewPlate || null,
    previewStyle: ds.previewStyle || null,
    previewPostMode: ds.previewPostMode || null,
    engine: engine ? {
      enabled: engine.enabled === true,
      layer: engine.layer || '',
      target: engine.target || '',
      background: engine.background === true,
      isolated: engine.isolated === true,
      plateId: engine.plateId || '',
      plateUrl: engine.plateUrl || '',
      plateStyle: engine.plateStyle || '',
      plateStyleEffective: engine.plateStyleEffective || '',
      plateLoaded: engine.plateLoaded === true,
      plateError: engine.plateError || '',
      postMode: engine.postMode || '',
      pulseLoopMs: Number(engine.pulseLoopMs || 0),
      compare: engine.compare === true,
      simFrozen: engine.simFrozen === true,
    } : null,
    state: ps ? {
      id: ps.id || null,
      mode: ps.mode || null,
      status: ps.status || null,
      message: ps.message || null,
      stageMode: ps.stageMode || null,
      stageActive: ps.stageActive === true,
      effectiveBackground: ps.effectiveBackground === true,
      fallback: ps.fallback === true,
      fallbackReason: ps.fallbackReason || '',
      paused: ps.paused === true,
      iterations: Number(ps.iterations || 0),
      platePreset: ps.platePreset || '',
      platePresets: Array.isArray(ps.platePresets) ? ps.platePresets.slice() : [],
      style: ps.style || '',
      postMode: ps.postMode || '',
      plateLayer: ps.plateLayer || '',
      simFrozen: ps.simFrozen === true,
    } : null,
  };
})()`;

function errorMessage(err) {
  if (err && typeof err.message === 'string' && err.message) return err.message;
  return String(err);
}

function fatalError(message) {
  const err = new Error(message);
  err.fatal = true;
  return err;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitFor(fn, timeoutMs, label) {
  const start = Date.now();
  let last = null;
  while (Date.now() - start < timeoutMs) {
    try {
      const value = await fn();
      if (value) return value;
      last = value;
    } catch (err) {
      if (err && err.fatal) throw err;
      last = errorMessage(err);
    }
    await sleep(100);
  }
  throw new Error(`timeout waiting for ${label}${last != null ? `: ${typeof last === 'string' ? last : JSON.stringify(last)}` : ''}`);
}

function stableCanonical(value, key = null) {
  if (value === undefined) return 'undefined';
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) {
    const items = value.map((item) => stableCanonical(item, null));
    if (key === 'tags' || key === 'related') items.sort();
    return `[${items.join(',')}]`;
  }
  const keys = Object.keys(value).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableCanonical(value[k], k)}`).join(',')}}`;
}

function parseArgs(argv) {
  const opts = { all: false, changed: false, scene: false, ids: [], help: false };
  const addIds = (raw) => {
    const parts = String(raw).split(',').map((s) => s.trim()).filter(Boolean);
    if (!parts.length) throw new Error('--id requires at least one entry id');
    opts.ids.push(...parts);
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--all') {
      opts.all = true;
    } else if (arg === '--changed') {
      opts.changed = true;
    } else if (arg === '--scene') {
      opts.scene = true;
    } else if (arg === '--id') {
      const next = argv[i + 1];
      if (next == null || next.startsWith('-')) throw new Error('--id requires a value');
      addIds(next);
      i++;
    } else if (arg.startsWith('--id=')) {
      addIds(arg.slice('--id='.length));
    } else if (arg === '--help' || arg === '-h') {
      opts.help = true;
    } else {
      throw new Error(`unknown option: ${arg}`);
    }
  }
  return opts;
}

function mediaDirHex(fingerprint) {
  if (typeof snapshotLib.mediaDirName === 'function') {
    try {
      const hex = snapshotLib.mediaDirName(fingerprint);
      if (typeof hex === 'string' && hex) return hex.toLowerCase();
    } catch { /* fall through to manual strip */ }
  }
  return String(fingerprint || '').replace(/^sha256:/, '').toLowerCase();
}

function mediaRel() {
  return typeof snapshotLib.MEDIA_REL === 'string' && snapshotLib.MEDIA_REL ? snapshotLib.MEDIA_REL : MEDIA_REL_FALLBACK;
}

function browserCandidates() {
  const list = [];
  if (process.env.CHROME_PATH) list.push(process.env.CHROME_PATH);
  if (process.platform === 'win32') {
    list.push('C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe');
    list.push('C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe');
    if (process.env.LOCALAPPDATA) list.push(path.join(process.env.LOCALAPPDATA, 'Google', 'Chrome', 'Application', 'chrome.exe'));
    list.push('C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe');
    list.push('C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe');
    if (process.env.LOCALAPPDATA) list.push(path.join(process.env.LOCALAPPDATA, 'Microsoft', 'Edge', 'Application', 'msedge.exe'));
  } else if (process.platform === 'darwin') {
    list.push('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome');
    list.push('/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge');
    list.push('/Applications/Chromium.app/Contents/MacOS/Chromium');
  } else {
    list.push('/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/microsoft-edge');
  }
  return [...new Set(list.filter(Boolean))];
}

export function discoverBrowser() {
  const candidates = browserCandidates();
  for (const candidate of candidates) {
    try {
      if (fs.statSync(candidate).isFile()) return candidate;
    } catch { /* try next candidate */ }
  }
  throw new Error(`no Chromium browser found (set CHROME_PATH). Checked: ${candidates.join(', ')}`);
}

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.once('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const address = srv.address();
      const port = address && typeof address === 'object' ? address.port : 0;
      srv.close(() => resolve(port));
    });
  });
}

function recipeTimeoutMs(entry) {
  const steps = entry && entry.preview && Array.isArray(entry.preview.steps) ? entry.preview.steps : [];
  let total = 15000;
  for (const step of steps) {
    if (!step || typeof step !== 'object') continue;
    if (step.op === 'wait') total += Number(step.ms) || 0;
    else if (step.op === 'keys') total += Number(step.holdMs) || 0;
    else if (step.op === 'waitReady') total += Number(step.timeoutMs) || 10000;
    else if (step.op === 'waitState') total += Number(step.timeoutMs) || 5000;
    else total += 500;
  }
  return Math.max(15000, Math.min(MAX_PREVIEW_TIMEOUT_MS, total + 5000));
}

async function prepareSelection(root, opts) {
  let snapshot;
  try {
    snapshot = await snapshotLib.buildSnapshot(root);
  } catch (err) {
    throw new Error(`failed to build current snapshot: ${errorMessage(err)}`);
  }
  if (!snapshot || !snapshot.entries || typeof snapshot.entries !== 'object') {
    throw new Error('current snapshot has no entries');
  }
  const entries = snapshot.entries;
  const knownIds = Object.keys(entries);
  const live = [];
  const skipped = [];
  const failures = [];

  if (opts.ids.length > 0) {
    const seen = new Set();
    for (const id of opts.ids) {
      if (seen.has(id)) continue;
      seen.add(id);
      if (!ID_RE.test(id)) {
        failures.push({ id, message: 'invalid entry id' });
        continue;
      }
      const entry = entries[id];
      if (!entry) {
        failures.push({ id, message: 'unknown entry id' });
        continue;
      }
      if (entry.preview && entry.preview.mode === 'live') live.push({ id, entry });
      else skipped.push({ id, reason: (entry.preview && entry.preview.mode) || 'image-only' });
    }
    return { snapshot, live, skipped, failures };
  }

  let candidateIds = knownIds;
  const useChanged = !opts.all;
  if (useChanged) {
    let head = null;
    try {
      const info = await gitLib.getGitInfo(root);
      if (info && info.available) {
        const headSnap = await gitLib.readSnapshotAtRev(root, 'HEAD');
        if (headSnap && headSnap.entries && typeof headSnap.entries === 'object') head = headSnap;
      }
    } catch {
      head = null;
    }
    if (head) {
      const changed = [];
      for (const id of knownIds) {
        const cur = entries[id];
        const prev = head.entries[id];
        if (!prev) {
          changed.push(id);
          continue;
        }
        const previewChanged = stableCanonical(cur.preview, 'preview') !== stableCanonical(prev.preview, 'preview');
        const extractedChanged = stableCanonical(cur.extracted, 'extracted') !== stableCanonical(prev.extracted, 'extracted');
        if (previewChanged || extractedChanged) changed.push(id);
      }
      candidateIds = changed;
    }
    // No HEAD snapshot (or git unavailable): fall back to all live entries.
  }

  for (const id of candidateIds) {
    const entry = entries[id];
    if (!entry) continue;
    if (entry.preview && entry.preview.mode === 'live') live.push({ id, entry });
    else skipped.push({ id, reason: (entry.preview && entry.preview.mode) || 'image-only' });
  }
  return { snapshot, live, skipped, failures };
}

class CDP {
  constructor(ws) {
    this.ws = ws;
    this.nextId = 0;
    this.pending = new Map();
    this.waiters = new Set();
    this.exceptions = [];
    this.consoleErrors = [];
    ws.addEventListener('message', (ev) => {
      let msg;
      try {
        msg = JSON.parse(ev.data);
      } catch {
        return;
      }
      if (msg && msg.id) {
        const pending = this.pending.get(msg.id);
        if (!pending) return;
        this.pending.delete(msg.id);
        if (msg.error) pending.reject(new Error(msg.error.message || JSON.stringify(msg.error)));
        else pending.resolve(msg.result);
        return;
      }
      if (!msg || !msg.method) return;
      if (msg.method === 'Runtime.exceptionThrown') {
        const details = msg.params && msg.params.exceptionDetails;
        this.exceptions.push((details && details.exception && details.exception.description) || (details && details.text) || 'exception');
      } else if (msg.method === 'Runtime.consoleAPICalled' && msg.params && msg.params.type === 'error') {
        const text = (msg.params.args || []).map((a) => (a && (a.value ?? a.description)) ?? '').join(' ');
        this.consoleErrors.push(text);
      }
      for (const waiter of [...this.waiters]) {
        if (waiter.method === msg.method) {
          clearTimeout(waiter.timer);
          this.waiters.delete(waiter);
          waiter.resolve(msg.params);
        }
      }
    });
  }

  send(method, params = {}) {
    return new Promise((resolve, reject) => {
      const id = ++this.nextId;
      this.pending.set(id, { resolve, reject });
      try {
        this.ws.send(JSON.stringify({ id, method, params }));
      } catch (err) {
        this.pending.delete(id);
        reject(err);
      }
    });
  }

  async eval(expression) {
    const result = await this.send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
      userGesture: true,
    });
    if (result.exceptionDetails) {
      const desc = (result.exceptionDetails.exception && result.exceptionDetails.exception.description)
        || result.exceptionDetails.text
        || JSON.stringify(result.exceptionDetails);
      throw new Error(`EVAL: ${desc}`);
    }
    return result.result ? result.result.value : undefined;
  }

  waitForEvent(method, timeoutMs) {
    return new Promise((resolve, reject) => {
      const waiter = { method, resolve, reject, timer: null };
      waiter.timer = setTimeout(() => {
        this.waiters.delete(waiter);
        reject(new Error(`timeout waiting for CDP event ${method}`));
      }, timeoutMs);
      this.waiters.add(waiter);
    });
  }

  errors() {
    return [...this.exceptions, ...this.consoleErrors];
  }

  close() {
    try { this.ws.close(); } catch { /* ignore */ }
  }
}

async function captureEntry(page, baseUrl, root, snapshot, entry, id, opts = {}) {
  const hex = mediaDirHex(snapshot.fingerprint);
  if (!/^[0-9a-f]{64}$/.test(hex)) {
    throw new Error(`invalid snapshot fingerprint: ${snapshot.fingerprint ?? '(missing)'}`);
  }
  const expectedQuery = `id=${encodeURIComponent(id)}`;
  let previewQuery;
  if (opts.scene) {
    const plate = entry && entry.preview && entry.preview.plate && typeof entry.preview.plate === 'object' ? entry.preview.plate : null;
    const preset = plate && typeof plate.default === 'string' ? plate.default : '';
    if (!preset) throw new Error('entry has no preview.plate.default for --scene capture');
    previewQuery = `${expectedQuery}&controls=0&bg=1&loop=0&sound=0&preset=${encodeURIComponent(preset)}`;
  } else {
    previewQuery = `${expectedQuery}&controls=0&bg=0&loop=0&sound=0&capture=1&style=dim&postmode=pulse`;
  }
  const previewUrl = `${baseUrl}/preview.html?${previewQuery}`;
  const onExpectedPage = (state) => state && typeof state.href === 'string'
    && state.href.includes('/preview.html') && state.href.includes(expectedQuery);

  const loadWaiter = page.waitForEvent('Page.loadEventFired', CHROME_STARTUP_TIMEOUT_MS);
  loadWaiter.catch(() => {});
  let navigation;
  try {
    navigation = await page.send('Page.navigate', { url: previewUrl });
  } catch (err) {
    throw new Error(`navigation failed: ${errorMessage(err)}`);
  }
  if (navigation && navigation.errorText) throw new Error(`navigation failed: ${navigation.errorText}`);
  try {
    await loadWaiter;
  } catch { /* polling below still verifies the page and status */ }

  const timeoutMs = recipeTimeoutMs(entry);
  const deadline = Date.now() + timeoutMs;
  let last = null;
  let lastError = null;
  let ready = false;
  while (Date.now() < deadline) {
    try {
      last = await page.eval(PREVIEW_STATUS_EXPR);
      lastError = null;
    } catch (err) {
      lastError = errorMessage(err);
      await sleep(100);
      continue;
    }
    if (onExpectedPage(last)) {
      if (last.status === 'ready') {
        const ps = last.state || {};
        const eng = last.engine || {};
        if (ps.fallback === true) {
          throw new Error(`preview fell back to full scene: ${ps.fallbackReason || 'stage unavailable'}`);
        }
        if (opts.scene) {
          if (eng.plateError) throw new Error(`plate load failed: ${eng.plateError}`);
          if (ps.stageActive === true && ps.effectiveBackground === true
            && eng.enabled === true && eng.background === true
            && eng.plateLoaded === true && !eng.plateError) {
            ready = true;
            break;
          }
          lastError = `static plate scene not ready (effectiveBackground=${ps.effectiveBackground === true}, stageActive=${ps.stageActive === true}, plateLoaded=${eng.plateLoaded === true}, plateError=${eng.plateError || 'none'})`;
        } else {
          if (ps.stageActive === true && ps.effectiveBackground !== true && ps.stageMode && ps.stageMode !== 'scene') {
            ready = true;
            break;
          }
          lastError = `stage mode not active (stageMode=${last.stageMode || ps.stageMode || 'none'})`;
        }
        await sleep(50);
        continue;
      }
      if (last.status === 'error') {
        const message = last.state && last.state.message ? last.state.message : 'preview reported error';
        throw new Error(`preview error: ${message}`);
      }
    }
    await sleep(100);
  }
  if (!ready) {
    const statusText = last && last.status ? last.status : 'none';
    const detail = (last && last.state && last.state.message) || lastError || '';
    throw new Error(`timeout waiting for preview ready (status=${statusText}${detail ? `, ${detail}` : ''})`);
  }

  await sleep(SETTLE_MS);
  const shot = await page.send('Page.captureScreenshot', {
    format: 'webp',
    quality: WEBP_QUALITY,
    fromSurface: true,
    captureBeyondViewport: false,
  });
  const base64 = shot && shot.data;
  if (typeof base64 !== 'string' || !base64) {
    throw new Error('Page.captureScreenshot returned no image data');
  }
  const buffer = Buffer.from(base64, 'base64');
  if (buffer.length < 12
    || buffer.toString('latin1', 0, 4) !== 'RIFF'
    || buffer.toString('latin1', 8, 12) !== 'WEBP') {
    throw new Error('captured screenshot is not a valid WebP (missing RIFF/WEBP header)');
  }
  const outDir = path.join(root, mediaRel(), hex);
  fs.mkdirSync(outDir, { recursive: true });
  const file = path.join(outDir, `${id}.webp`);
  fs.writeFileSync(file, buffer);
  const rel = path.relative(root, file).split(path.sep).join('/');
  return { file, rel, size: buffer.length };
}

async function cleanupUserDir(userDir) {
  if (!userDir) return;
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      fs.rmSync(userDir, { recursive: true, force: true });
      return;
    } catch {
      await sleep(150);
    }
  }
}

export async function main(argv = process.argv.slice(2)) {
  let opts;
  try {
    opts = parseArgs(argv);
  } catch (err) {
    console.error(`shots: ${errorMessage(err)}`);
    return 1;
  }
  if (opts.help) {
    console.log(HELP);
    return 0;
  }

  const root = ROOT;
  let selection;
  try {
    selection = await prepareSelection(root, opts);
  } catch (err) {
    console.error(`shots: ${errorMessage(err)}`);
    return 1;
  }
  const { snapshot, live, skipped, failures } = selection;

  for (const item of skipped) console.log(`skip ${item.id} (${item.reason})`);
  for (const failure of failures) console.error(`fail ${failure.id}: ${failure.message}`);

  if (live.length === 0) {
    console.log(`shots: generated 0, skipped ${skipped.length} (image-only), failed ${failures.length}`);
    return failures.length > 0 ? 1 : 0;
  }

  let hex;
  try {
    hex = mediaDirHex(snapshot.fingerprint);
    if (!/^[0-9a-f]{64}$/.test(hex)) {
      throw new Error(`invalid snapshot fingerprint: ${snapshot.fingerprint ?? '(missing)'}`);
    }
  } catch (err) {
    console.error(`shots: ${errorMessage(err)}`);
    return 1;
  }

  let browserPath;
  try {
    browserPath = discoverBrowser();
  } catch (err) {
    console.error(`shots: ${errorMessage(err)}`);
    return 1;
  }

  let serverHandle = null;
  let proc = null;
  let page = null;
  let userDir = null;
  const generated = [];

  try {
    serverHandle = await startServer({ root, port: 0 });
    const baseUrl = serverHandle.url;
    const debugPort = await getFreePort();
    userDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rr-wb-shots-'));
    proc = spawn(browserPath, [
      '--headless=new',
      `--remote-debugging-port=${debugPort}`,
      `--user-data-dir=${userDir}`,
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-background-timer-throttling',
      '--disable-backgrounding-occluded-windows',
      '--disable-renderer-backgrounding',
      '--autoplay-policy=no-user-gesture-required',
      '--mute-audio',
      `--window-size=${VIEWPORT.width},${VIEWPORT.height}`,
      'about:blank',
    ], { stdio: 'ignore' });
    let spawnError = null;
    proc.once('error', (err) => { spawnError = err; });

    await waitFor(async () => {
      if (spawnError) throw fatalError(`failed to launch browser: ${errorMessage(spawnError)}`);
      if (proc.exitCode !== null) throw fatalError(`browser process exited early (code ${proc.exitCode})`);
      try {
        const res = await fetch(`http://127.0.0.1:${debugPort}/json/version`);
        return res.ok;
      } catch {
        return false;
      }
    }, CHROME_STARTUP_TIMEOUT_MS, 'Chrome DevTools endpoint');

    const listRes = await fetch(`http://127.0.0.1:${debugPort}/json/list`);
    const targets = await listRes.json();
    const target = Array.isArray(targets)
      ? targets.find((t) => t && t.type === 'page' && t.webSocketDebuggerUrl)
      : null;
    if (!target) throw new Error('no page target found in headless browser');

    page = new CDP(new WebSocket(target.webSocketDebuggerUrl));
    await new Promise((resolve, reject) => {
      page.ws.addEventListener('open', resolve, { once: true });
      page.ws.addEventListener('error', () => reject(new Error('CDP WebSocket connection failed')), { once: true });
    });
    await page.send('Runtime.enable');
    await page.send('Page.enable');
    await page.send('Emulation.setDeviceMetricsOverride', {
      width: VIEWPORT.width,
      height: VIEWPORT.height,
      deviceScaleFactor: 1,
      mobile: false,
      screenWidth: VIEWPORT.width,
      screenHeight: VIEWPORT.height,
    });

    for (const item of live) {
      try {
        const result = await captureEntry(page, baseUrl, root, snapshot, item.entry, item.id, { scene: opts.scene });
        generated.push(result);
        console.log(`generated ${result.rel} (${result.size} bytes${opts.scene ? ' · scene' : ''})`);
      } catch (err) {
        failures.push({ id: item.id, message: errorMessage(err) });
        console.error(`fail ${item.id}: ${errorMessage(err)}`);
        const pageErrors = page.errors();
        if (pageErrors.length) {
          console.error(`  page errors: ${pageErrors.slice(0, 3).join(' | ')}`);
        }
      }
    }
  } catch (err) {
    failures.push({ id: '*', message: errorMessage(err) });
    console.error(`shots: ${errorMessage(err)}`);
  } finally {
    if (page) page.close();
    if (proc) {
      try { proc.kill(); } catch { /* ignore */ }
      await sleep(300);
    }
    if (serverHandle) {
      try { await serverHandle.close(); } catch { /* ignore */ }
    }
    await cleanupUserDir(userDir);
  }

  console.log(`shots: generated ${generated.length}, skipped ${skipped.length} (image-only), failed ${failures.length}`);
  return failures.length > 0 ? 1 : 0;
}

function isDirectRun() {
  if (!process.argv[1]) return false;
  try {
    const script = fs.realpathSync(process.argv[1]);
    const self = fs.realpathSync(fileURLToPath(import.meta.url));
    return process.platform === 'win32'
      ? script.toLowerCase() === self.toLowerCase()
      : script === self;
  } catch {
    return path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
  }
}

if (isDirectRun()) {
  main().then((code) => {
    if (code) process.exitCode = code;
  }).catch((err) => {
    console.error(`shots: ${errorMessage(err)}`);
    process.exitCode = 1;
  });
}
