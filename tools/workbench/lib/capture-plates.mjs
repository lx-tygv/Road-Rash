// Road Rash visualization workbench — static context plate capture.
// Drives headless Chromium over CDP against the real game and writes
// tools/workbench/data/plates/<layer>/<scene-key>.webp (960x540 WebP q78).
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { startServer } from '../server.mjs';
import { discoverBrowser } from './shots.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const MANIFEST_REL = 'tools/workbench/data/plates.json';
const PLATES_REL = 'tools/workbench/data/plates';
const VIEWPORT = { width: 960, height: 540 };
const WEBP_QUALITY = 78;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const ENV_COMPONENTS = [
  'sky', 'clouds', 'moon', 'stars', 'road', 'road-puddles', 'road-lane', 'road-tunnel',
  'road-finish', 'city', 'city-windows', 'city-shop', 'city-neon', 'signs', 'boards', 'holo',
  'props', 'maglev',
];
const HUD_HIDE_CSS = '#banner,#feed,#world-ui,#ach-toast-stack,#boss-bar,#countdown,#finish,#results,#wardrobe-drawer,#purchase,#shop,.pop,.ach-toast,#lightning-banner,#pause-overlay,#fatal,.district-now{display:none !important;}';

class CDP {
  constructor(ws) {
    this.ws = ws;
    this.id = 0;
    this.pending = new Map();
    this.exceptions = [];
    this.console = [];
    ws.addEventListener('message', (ev) => {
      const m = JSON.parse(ev.data);
      if (m.id) {
        const p = this.pending.get(m.id);
        if (!p) return;
        this.pending.delete(m.id);
        if (m.error) p.reject(new Error(JSON.stringify(m.error)));
        else p.resolve(m.result);
      } else if (m.method === 'Runtime.exceptionThrown') {
        this.exceptions.push(m.params.exceptionDetails);
      } else if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') {
        this.console.push((m.params.args || []).map((a) => a.value ?? a.description ?? '').join(' '));
      }
    });
  }
  send(method, params = {}) {
    return new Promise((resolve, reject) => {
      const id = ++this.id;
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  async eval(expression) {
    const r = await this.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true });
    if (r.exceptionDetails) throw new Error('EVAL: ' + (r.exceptionDetails.exception?.description || JSON.stringify(r.exceptionDetails)));
    return r.result?.value;
  }
  errors() {
    return this.exceptions.map((e) => e.exception?.description || e.text).concat(this.console);
  }
}

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const port = srv.address().port;
      srv.close(() => resolve(port));
    });
  });
}

async function waitFor(fn, timeoutMs, label) {
  const start = Date.now();
  let last = null;
  while (Date.now() - start < timeoutMs) {
    try {
      const value = await fn();
      if (value) return value;
      last = value;
    } catch (err) {
      last = err.message || String(err);
    }
    await sleep(100);
  }
  throw new Error(`timeout waiting for ${label}${last != null ? ': ' + (typeof last === 'string' ? last : JSON.stringify(last)) : ''}`);
}

function parseArgs(argv) {
  const opts = { ids: [], help: false };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') opts.help = true;
    else if (arg === '--id') {
      const next = argv[i + 1];
      if (!next || next.startsWith('-')) throw new Error('--id requires a scene key');
      opts.ids.push(...next.split(',').map((s) => s.trim()).filter(Boolean));
      i++;
    } else if (arg.startsWith('--id=')) {
      opts.ids.push(...arg.slice('--id='.length).split(',').map((s) => s.trim()).filter(Boolean));
    } else {
      throw new Error(`unknown option: ${arg}`);
    }
  }
  return opts;
}

function plateFileName(sceneKey) {
  return `${String(sceneKey).replace(/\./g, '-')}.webp`;
}

function validateWebp(buf, label) {
  if (buf.length < 500) throw new Error(`plate too small (${label}): ${buf.length} bytes`);
  if (buf.subarray(0, 4).toString('latin1') !== 'RIFF') throw new Error(`plate RIFF header missing: ${label}`);
  if (buf.subarray(8, 12).toString('latin1') !== 'WEBP') throw new Error(`plate WEBP header missing: ${label}`);
  const chunk = buf.subarray(12, 16).toString('latin1');
  if (chunk !== 'VP8 ' && chunk !== 'VP8L' && chunk !== 'VP8X') throw new Error(`plate VP8 chunk missing (${label}): ${JSON.stringify(chunk)}`);
}

const HELP = `Usage: node tools/workbench/lib/capture-plates.mjs [options]
Options:
  --id <scene[,scene...]>  Capture only these scene keys (default: all manifest scenes)
  --help                   Show this help
Environment:
  CHROME_PATH              Override Chromium/Chrome/Edge executable path`;

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) { console.log(HELP); return; }
  const browserPath = discoverBrowser();
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, MANIFEST_REL), 'utf8'));
  const scenes = manifest.scenes || {};
  const layers = manifest.layers || {};
  const wanted = opts.ids.length ? new Set(opts.ids) : null;
  if (wanted) {
    for (const id of wanted) {
      if (!scenes[id]) throw new Error(`unknown scene id: ${id}`);
    }
  }
  const jobs = [];
  for (const layer of ['post', 'env', 'hud']) {
    for (const sceneKey of layers[layer] || []) {
      if (wanted && !wanted.has(sceneKey)) continue;
      jobs.push({ layer, sceneKey, scene: scenes[sceneKey] });
    }
  }
  if (!jobs.length) throw new Error('no plate capture jobs selected');

  let server = null;
  let proc = null;
  let page = null;
  let userDir = null;
  const results = [];
  try {
    server = await startServer({ root: ROOT, port: 0 });
    const base = server.url;
    const cdpPort = await getFreePort();
    userDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rr-plates-'));
    proc = spawn(browserPath, [
      '--headless=new', `--remote-debugging-port=${cdpPort}`, `--user-data-dir=${userDir}`,
      '--no-first-run', '--no-default-browser-check', '--hide-scrollbars',
      '--disable-background-timer-throttling', '--disable-backgrounding-occluded-windows',
      '--disable-renderer-backgrounding', '--autoplay-policy=no-user-gesture-required',
      '--mute-audio',
      `--window-size=${VIEWPORT.width},${VIEWPORT.height}`, 'about:blank',
    ], { stdio: 'ignore' });
    await waitFor(async () => {
      try { return (await fetch(`http://127.0.0.1:${cdpPort}/json/version`)).ok; } catch { return false; }
    }, 15000, 'chrome cdp');
    const targets = await (await fetch(`http://127.0.0.1:${cdpPort}/json/list`)).json();
    const target = targets.find((t) => t.type === 'page');
    if (!target) throw new Error('no page target from Chrome');
    page = new CDP(new WebSocket(target.webSocketDebuggerUrl));
    await new Promise((resolve, reject) => {
      page.ws.addEventListener('open', resolve, { once: true });
      page.ws.addEventListener('error', reject, { once: true });
    });
    await page.send('Runtime.enable');
    await page.send('Page.enable');
    await page.send('Emulation.setDeviceMetricsOverride', {
      width: VIEWPORT.width, height: VIEWPORT.height, deviceScaleFactor: 1, mobile: false,
      screenWidth: VIEWPORT.width, screenHeight: VIEWPORT.height,
    });

    const navigate = async (url, label) => {
      await page.send('Page.navigate', { url });
      await waitFor(() => page.eval(`document.readyState === 'complete'`), 20000, label);
    };
    const setMapStorage = async (mapId) => {
      await navigate(base + '/api/plates', 'storage origin');
      await page.eval(`(() => { try { localStorage.setItem('baoli_moto_map_v1', ${JSON.stringify(mapId)}); } catch (e) {} return true; })()`);
    };
    const openGame = async (query, mapId, label) => {
      await setMapStorage(mapId);
      await navigate(`${base}/game/Road%20Rash.html?${query}`, label);
      await waitFor(() => page.eval(`(() => {
        const g = window.__game;
        return !!(g && g.G && g.G.state === 'race' && g.G.player);
      })()`), 25000, label + ' race ready');
    };
    const injectCss = async (css) => {
      await page.eval(`(() => {
        let st = document.getElementById('plate-capture-style');
        if (!st) { st = document.createElement('style'); st.id = 'plate-capture-style'; document.head.appendChild(st); }
        st.textContent = ${JSON.stringify(css)};
        return true;
      })()`);
    };
    const clearActors = async () => {
      await page.eval(`(() => {
        const g = window.__game;
        if (g.G.ais) g.G.ais.length = 0;
        if (g.G.traffic) g.G.traffic.length = 0;
        if (g.G.hazards) g.G.hazards.length = 0;
        if (g.G.pickups) g.G.pickups.length = 0;
        if (g.G.wrecks) g.G.wrecks.length = 0;
        if (g.PARTS) g.PARTS.count = 0;
        return true;
      })()`);
    };
    const zeroFx = async () => {
      await page.eval(`(() => {
        const f = window.__game.G.fx;
        if (!f) return false;
        for (const k of ['shake','hitStop','slowMo','flash','hitFlash','glitch','chroma','letterbox','fade','damageFlash','lightning','camKick','boostVis','overdriveFlash']) f[k] = 0;
        return true;
      })()`);
    };
    const captureWebp = async (outFile) => {
      await page.eval(`(() => { try { window.__game.renderOnce(); } catch (e) {} return true; })()`);
      await sleep(80);
      const shot = await page.send('Page.captureScreenshot', { format: 'webp', quality: WEBP_QUALITY, fromSurface: true, captureBeyondViewport: false });
      const buf = Buffer.from(shot.data, 'base64');
      validateWebp(buf, outFile);
      fs.mkdirSync(path.dirname(outFile), { recursive: true });
      fs.writeFileSync(outFile, buf);
      return buf.length;
    };

    for (const job of jobs) {
      const { layer, sceneKey, scene } = job;
      const label = `${layer}/${sceneKey}`;
      if (layer === 'env') {
        const query = `state=race&invuln=1&z=${scene.z}&w=1`;
        await openGame(query, scene.map, label);
        await page.eval(`(() => {
          const g = window.__game;
          g.setQuality('ultra', { persist: false });
          return true;
        })()`);
        await clearActors();
        await injectCss('#ui{display:none !important;}');
        await page.eval(`(() => {
          const g = window.__game;
          g.previewStage({
            layer: 'env', target: 'plate.env', background: false,
            components: ${JSON.stringify(ENV_COMPONENTS)},
            context: '', targetSelector: '', contextSelector: '', carrier: 'none', muted: true,
          });
          g.freeze(true);
          return true;
        })()`);
        await sleep(420);
        const outFile = path.join(ROOT, PLATES_REL, layer, plateFileName(sceneKey));
        const bytes = await captureWebp(outFile);
        results.push({ layer, sceneKey, file: path.relative(ROOT, outFile).replace(/\\/g, '/'), bytes });
        console.log(`captured ${label} -> ${plateFileName(sceneKey)} (${bytes} bytes)`);
      } else if (layer === 'post') {
        const query = `state=race&invuln=1&z=${scene.z}&w=1&boost=1`;
        await openGame(query, scene.map, label);
        await page.eval(`(() => {
          const g = window.__game;
          g.setQuality('ultra', { persist: false });
          return true;
        })()`);
        await clearActors();
        await injectCss('#ui{display:none !important;}');
        await sleep(350);
        await page.eval(`(() => { window.__game.freeze(true); return true; })()`);
        await sleep(320);
        const outFile = path.join(ROOT, PLATES_REL, layer, plateFileName(sceneKey));
        const bytes = await captureWebp(outFile);
        results.push({ layer, sceneKey, file: path.relative(ROOT, outFile).replace(/\\/g, '/'), bytes });
        console.log(`captured ${label} -> ${plateFileName(sceneKey)} (${bytes} bytes)`);
      } else if (layer === 'hud') {
        const query = `state=race&invuln=1&z=${scene.z}&w=1`;
        await openGame(query, scene.map, label);
        await page.eval(`(() => {
          const g = window.__game;
          g.setQuality('high', { persist: false });
          return true;
        })()`);
        await clearActors();
        await zeroFx();
        await injectCss(HUD_HIDE_CSS);
        await page.eval(`(() => { window.__game.freeze(true); return true; })()`);
        await sleep(340);
        const outFile = path.join(ROOT, PLATES_REL, layer, plateFileName(sceneKey));
        const bytes = await captureWebp(outFile);
        results.push({ layer, sceneKey, file: path.relative(ROOT, outFile).replace(/\\/g, '/'), bytes });
        console.log(`captured ${label} -> ${plateFileName(sceneKey)} (${bytes} bytes)`);
      }
    }

    const pageErrors = page.errors();
    if (pageErrors.length) throw new Error('page errors during plate capture: ' + pageErrors.join(' | '));
    const totalBytes = results.reduce((sum, r) => sum + r.bytes, 0);
    console.log(`plates captured: ${results.length} files, ${(totalBytes / 1024).toFixed(1)} KiB total, pageErrors=0`);
  } finally {
    try { page?.ws.close(); } catch { /* ignore */ }
    try { proc?.kill(); } catch { /* ignore */ }
    try { await server?.close(); } catch { /* ignore */ }
    await sleep(150);
    try { if (userDir) fs.rmSync(userDir, { recursive: true, force: true }); } catch { /* ignore */ }
  }
}

main().catch((err) => {
  console.error(err && err.stack || err);
  process.exitCode = 1;
});
