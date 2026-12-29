// Zero-dependency headless Chrome + CDP client for visual-evidence capture.
// Mirrors the built-in test harness (no npm packages, Chrome/Edge via CHROME_PATH).

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export const DEFAULT_CHROME = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
// Workbench capture viewport. 1280x720 keeps the desktop HUD breakpoint
// (style.css hides .hud-bc at max-width:980px) active for UI stages.
export const CAPTURE_WIDTH = 1280;
export const CAPTURE_HEIGHT = 720;
export const sleep = ms => new Promise(r => setTimeout(r, ms));

export function mkdirp(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

export function readJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; }
}

export function writeJson(file, obj) {
  mkdirp(path.dirname(file));
  fs.writeFileSync(file, JSON.stringify(obj, null, 2) + '\n');
}

export async function waitFor(fn, ms, label) {
  const t0 = Date.now();
  let last;
  while (Date.now() - t0 < ms) {
    try { last = await fn(); if (last) return last; } catch (e) { last = e.message; }
    await sleep(80);
  }
  throw new Error('timeout ' + label + ' last=' + JSON.stringify(last));
}

export class CDP {
  constructor(ws) {
    this.ws = ws;
    this.id = 0;
    this.pending = new Map();
    this.handlers = new Map();
    this.errors = [];
    this.frames = [];
    this.screencastOn = false;
    ws.addEventListener('message', ev => {
      const m = JSON.parse(ev.data);
      if (m.id) {
        const p = this.pending.get(m.id);
        if (!p) return;
        this.pending.delete(m.id);
        if (m.error) p.reject(new Error(JSON.stringify(m.error)));
        else p.resolve(m.result);
        return;
      }
      if (m.method === 'Runtime.exceptionThrown') {
        this.errors.push(m.params.exceptionDetails?.exception?.description || m.params.exceptionDetails?.text || 'exception');
      } else if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') {
        this.errors.push((m.params.args || []).map(a => a.value ?? a.description ?? '').join(' '));
      } else if (m.method === 'Page.screencastFrame') {
        const f = m.params;
        this.send('Page.screencastFrameAck', { sessionId: f.sessionId }).catch(() => {});
        if (this.screencastOn) this.frames.push({ data: f.data, metadata: f.metadata || {} });
      }
      const list = this.handlers.get(m.method);
      if (list) for (const fn of list) { try { fn(m.params); } catch { /* ignore */ } }
    });
  }
  on(method, fn) {
    if (!this.handlers.has(method)) this.handlers.set(method, []);
    this.handlers.get(method).push(fn);
  }
  send(method, params = {}, timeoutMs = 30000) {
    return new Promise((resolve, reject) => {
      const id = ++this.id;
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`CDP timeout ${method} (${timeoutMs}ms)`));
      }, timeoutMs);
      const done = (fn, value) => { clearTimeout(timer); fn(value); };
      this.pending.set(id, { resolve: v => done(resolve, v), reject: e => done(reject, e) });
      try { this.ws.send(JSON.stringify({ id, method, params })); }
      catch (err) { clearTimeout(timer); this.pending.delete(id); reject(err); }
    });
  }
  async eval(expression, timeoutMs = 30000) {
    const r = await this.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true }, timeoutMs);
    if (r.exceptionDetails) throw new Error('EVAL: ' + (r.exceptionDetails.exception?.description || JSON.stringify(r.exceptionDetails)));
    return r.result?.value;
  }
  async setViewport(w, h) {
    await this.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false, screenWidth: w, screenHeight: h });
  }
  async screenshot(file) {
    const png = await this.send('Page.captureScreenshot', { format: 'png', fromSurface: true, captureBeyondViewport: false });
    mkdirp(path.dirname(file));
    fs.writeFileSync(file, Buffer.from(png.data, 'base64'));
  }
  async navigate(url) {
    await this.send('Page.navigate', { url }, 15000);
    await sleep(120);
  }
  async navigateHTML(file) {
    const url = pathToFileURL(file).href;
    await this.navigate(url);
    await waitFor(() => this.eval(`document.readyState === 'complete'`), 8000, 'html ready ' + path.basename(file));
    await sleep(180);
  }
  async ensureGameBoot(htmlPath, label = 'current') {
    const url = pathToFileURL(htmlPath).href;
    if (this.currentGameUrl === url) return;
    await this.navigate(url);
    await waitFor(() => this.eval(`!!(window.__game && window.__game.G && typeof window.__game.previewStage === 'function')`), 25000, 'boot ' + label);
    await sleep(420);
    await this.eval(`(() => {
      const dbg = window.__game;
      try { dbg.resetAch && dbg.resetAch(); } catch (e) {}
      try { dbg.unlockAllAch && dbg.unlockAllAch(); } catch (e) {}
      if (dbg.G && dbg.G.state !== 'title') { try { dbg.returnToTitle && dbg.returnToTitle(); } catch (e) {} }
      return true;
    })()`);
    await sleep(160);
    this.currentGameUrl = url;
    this.currentGameLabel = label;
    this.gameActive = true;
  }
  resetErrors() {
    this.errors = [];
  }
}

function killTree(proc) {
  if (!proc || !proc.pid) return;
  // Node's TerminateProcess path is synchronous and does not depend on the
  // Windows taskkill/WMI services, which can hang or report critical errors.
  try { proc.kill('SIGKILL'); } catch { /* ignore */ }
  try { if (proc.exitCode === null) proc.unref(); } catch { /* ignore */ }
}

function launchChrome(chrome, port, userDir) {
  // chrome is validated by openBrowser() (absolute path from CHROME_PATH/default); no shell, args are fixed.
  // nosemgrep: javascript.lang.security.detect-child-process.detect-child-process
  return spawn(chrome, [
    '--headless=new',
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${userDir}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-background-timer-throttling',
    '--disable-renderer-backgrounding',
    '--mute-audio',
    '--autoplay-policy=no-user-gesture-required',
    '--allow-file-access-from-files',
    `--window-size=${CAPTURE_WIDTH},${CAPTURE_HEIGHT}`,
    'about:blank',
  ], { stdio: 'ignore' });
}

function freePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.once('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const p = srv.address().port;
      srv.close(() => resolve(p));
    });
  });
}

export async function openBrowser({ chrome = DEFAULT_CHROME } = {}) {
  if (!fs.existsSync(chrome)) throw new Error('Chrome not found at ' + chrome + ' (set CHROME_PATH default)');
  const port = await freePort();
  const userDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rr-visual-evidence-'));
  const proc = launchChrome(chrome, port, userDir);
  try {
    await waitFor(async () => (await fetch(`http://127.0.0.1:${port}/json/version`)).ok, 60000, 'chrome');
  } catch (err) {
    killTree(proc);
    try { fs.rmSync(userDir, { recursive: true, force: true }); } catch { /* ignore */ }
    throw err;
  }
  const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  const target = targets.find(t => t.type === 'page');
  const page = new CDP(new WebSocket(target.webSocketDebuggerUrl));
  await new Promise((res, rej) => {
    page.ws.addEventListener('open', res, { once: true });
    page.ws.addEventListener('error', rej, { once: true });
  });
  await page.send('Runtime.enable');
  await page.send('Page.enable');
  await page.setViewport(CAPTURE_WIDTH, CAPTURE_HEIGHT);
  return {
    page,
    async close() {
      try { await page.send('Browser.close', {}, 1200); } catch { /* ignore */ }
      try { page.ws.close(); } catch { /* ignore */ }
      killTree(proc);
      await sleep(200);
      try {
        await Promise.race([
          fs.promises.rm(userDir, { recursive: true, force: true }),
          sleep(1500),
        ]);
      } catch { /* ignore locked temp profile */ }
    },
  };
}
