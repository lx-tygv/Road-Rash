import { spawn, spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const artifactRoot = path.join(root, 'artifacts', 'workbench');
const fixtureRoot = path.join(artifactRoot, 'fixture');
const shotsDir = path.join(artifactRoot, 'screenshots');
const evidencePath = path.join(artifactRoot, 'e2e-evidence.json');
const port = Number(process.env.RR_WB_PORT || 9441);
const cdpPort = Number(process.env.RR_WB_CDP_PORT || 9442);
const base = `http://127.0.0.1:${port}`;
const sleep = ms => new Promise(r => setTimeout(r, ms));

const evidence = {
  startedAt: new Date().toISOString(),
  fixture: null,
  builds: null,
  api: null,
  ui: null,
  live: null,
  imageOnly: null,
  themeToggle: null,
  screenshots: [],
  pageErrors: [],
};

class CDP {
  constructor(ws) {
    this.ws = ws;
    this.id = 0;
    this.pending = new Map();
    this.ex = [];
    this.console = [];
    this.ignoredConsole = [];
    ws.addEventListener('message', ev => {
      const m = JSON.parse(ev.data);
      if (m.id) {
        const p = this.pending.get(m.id);
        if (!p) return;
        this.pending.delete(m.id);
        if (m.error) p.reject(new Error(JSON.stringify(m.error))); else p.resolve(m.result);
      } else if (m.method === 'Runtime.exceptionThrown') {
        this.ex.push(m.params.exceptionDetails);
      } else if (m.method === 'Runtime.consoleAPICalled') {
        if (m.params.type !== 'error') return;
        const txt = (m.params.args || []).map(a => a.value ?? a.description ?? '').join(' ');
        const frameUrl = m.params.stackTrace?.callFrames?.[0]?.url || '';
        const argUrl = (m.params.args || []).map(a => a.value).find(v => typeof v === 'string' && v.includes('favicon.ico')) || '';
        const url = frameUrl || argUrl;
        if (/favicon\.ico/i.test(url) || /favicon\.ico/i.test(txt)) this.ignoredConsole.push({ text: txt, url });
        else this.console.push({ text: txt, url });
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
    return this.ex.map(e => e.exception?.description || e.text)
      .concat(this.console.map(c => c.text + (c.url ? ' @ ' + c.url : '')));
  }
}

async function waitFor(fn, ms, label) {
  const t = Date.now();
  let last;
  while (Date.now() - t < ms) {
    try { last = await fn(); if (last) return last; } catch (e) { last = e.message; }
    await sleep(60);
  }
  throw new Error('timeout: ' + label + ' last=' + JSON.stringify(last));
}

async function getJson(url, opts) {
  const res = await fetch(url, opts);
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch {}
  return { status: res.status, ok: res.ok, headers: res.headers, text, json };
}

function assertJsonError(res, label, expectedStatus) {
  if (expectedStatus !== undefined) assert.equal(res.status, expectedStatus, label + ' status (body=' + res.text.slice(0, 200) + ')');
  else assert(res.status >= 400, label + ' expected >=400, got ' + res.status + ' body=' + res.text.slice(0, 200));
  assert(res.json && res.json.error && typeof res.json.error.code === 'string' && res.json.error.code.length > 0, label + ' missing error.code: ' + res.text.slice(0, 200));
  assert(typeof res.json.error.message === 'string' && res.json.error.message.length > 0, label + ' missing error.message');
}

function findBrowser() {
  const candidates = [
    process.env.CHROME_PATH,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
  ].filter(Boolean);
  for (const c of candidates) {
    try { if (fs.existsSync(c)) return c; } catch {}
  }
  throw new Error('No Chromium browser found. Set CHROME_PATH to Chrome or Edge.');
}

function tokensFromParams(params) {
  const out = [];
  const seen = new Set();
  const add = v => {
    const s = String(v);
    if (s.length >= 2 && s.length <= 80 && !seen.has(s)) { seen.add(s); out.push(s); }
  };
  const walk = (obj, depth) => {
    if (!obj || typeof obj !== 'object' || out.length >= 16) return;
    for (const [k, v] of Object.entries(obj)) {
      if (out.length >= 16) break;
      if (k.length >= 2) add(k);
      if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') add(v);
      else if (v && typeof v === 'object' && depth < 2) walk(v, depth + 1);
    }
  };
  walk(params, 0);
  return out;
}

function plateFileUrl(layer, sceneKey) {
  return '/api/plates/' + layer + '/' + String(sceneKey).replace(/\./g, '-') + '.webp';
}

function simFrozenDataset(raw) {
  return raw === '1' || raw === 'true';
}

function tweakTextSource(snapshot, fixture) {
  const candidates = [];
  for (const [id, e] of Object.entries(snapshot.entries)) {
    const params = e.extracted && e.extracted.params;
    const src = e.extracted && e.extracted.sources && e.extracted.sources[0];
    if (params && typeof params.$text === 'string' && src && /^src\//.test(src.file) && src.startLine < src.endLine) {
      candidates.push({ id, src });
    }
  }
  const withSlice = c => {
    const file = path.join(fixture, c.src.file);
    const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
    return lines.slice(Math.max(0, c.src.startLine - 1), Math.min(lines.length, c.src.endLine)).join('\n');
  };
  const chosen = candidates.find(c => c.id === 'env.neon.atmosphere')
    || candidates.find(c => c.src.file.endsWith('.css'))
    || candidates.find(c => /#version|`/.test(withSlice(c)))
    || candidates[0];
  if (!chosen) return null;
  const file = path.join(fixture, chosen.src.file);
  const raw = fs.readFileSync(file, 'utf8');
  const eol = raw.includes('\r\n') ? '\r\n' : '\n';
  const lines = raw.split(/\r?\n/);
  const marker = 'workbench-fixture-diff-line';
  const comment = file.endsWith('.css') ? `/* ${marker} */` : `// ${marker}`;
  lines.splice(chosen.src.startLine, 0, comment);
  fs.writeFileSync(file, lines.join(eol));
  return { id: chosen.id, file: chosen.src.file, startLine: chosen.src.startLine, endLine: chosen.src.endLine, marker };
}

function isErrorStatus(txt, cls, data) {
  if (/error|fail/i.test(String(cls || ''))) return true;
  if (/error|fail/i.test(String(data || ''))) return true;
  const t = String(txt || '').trim();
  if (!t) return false;
  if (/(^|\b)(error|failed?|failure|timeout)(\b|$)/i.test(t)) return true;
  if (/(运行失败|执行失败|预览失败|加载失败|失败：|失败:|错误：|错误:|异常|超时)/.test(t)) return true;
  return false;
}

function isReadyStatus(txt, cls, data) {
  if (isErrorStatus(txt, cls, data)) return false;
  const t = String(txt || '');
  const busy = /(loading|running|starting|pending|executing|waiting|加载中|运行中|执行中|等待中|正在|准备中)/i.test(t);
  const ready = /(ready|done|success|successful|complete|completed|finished|\bran\b|\bok\b|就绪|完成|成功|已运行|已执行|运行完毕|预览正常)/i.test(t);
  const clsReady = /\b(ready|done|success|ok)\b/i.test(String(cls || ''));
  const dataReady = /^(ready|done|success|ok|complete|completed)$/i.test(String(data || ''));
  return (ready && !busy) || clsReady || dataReady;
}

const LIVE_POLL_EXPR = `(() => {
  const f = document.getElementById('preview-frame');
  const statusEl = document.getElementById('preview-status');
  const statusText = statusEl ? (statusEl.textContent || '').trim() : '';
  const statusClass = statusEl ? String(statusEl.className || '') : '';
  const statusData = statusEl ? String((statusEl.dataset && (statusEl.dataset.status || statusEl.dataset.state)) || '') : '';
  const ph = document.getElementById('preview-placeholder');
  const phVisible = !!(ph && ph.getBoundingClientRect().width > 0 && ph.getBoundingClientRect().height > 0 && getComputedStyle(ph).display !== 'none');
  const out = { hasFrame: !!f, frameSrc: f ? (f.src || '') : '', statusText, statusClass, statusData, placeholder: phVisible, boot: false, loopErr: null };
  if (f && f.contentWindow) {
    const w = f.contentWindow;
    out.loopErr = w.__loopErr || null;
    let g = null;
    try { g = w.__game; } catch (e) {}
    if (g && g.G) {
      out.boot = true;
      const G = g.G;
      const p = G.player || {};
      out.state = G.state;
      out.quality = typeof g.getQuality === 'function' ? g.getQuality() : null;
      try { out.equipped = g.achGetEquipped(); } catch (e) {}
      try { out.effective = g.achGetEffectiveLoadout(); } catch (e) {}
      try { const parts = g.PARTS; out.parts = typeof parts.count === 'number' ? parts.count : (parts.list && parts.list.length) || 0; } catch (e) { out.parts = 0; }
      try { out.unlockedIds = { ...((g.ACH && g.ACH.data && g.ACH.data.unlocked) || {}) }; } catch (e) { out.unlockedIds = {}; }
      try { const d = w.document.getElementById('wardrobe-drawer'); out.drawerVisible = !!(d && !d.classList.contains('hidden') && d.getBoundingClientRect().width > 0); } catch (e) { out.drawerVisible = false; }
      try { out.mapId = w.document.documentElement.dataset.map || ''; } catch (e) { out.mapId = ''; }
      out.markerBoost = (p._previewBoostT || 0) > 0;
      out.markerAura = (p._previewAuraT || 0) > 0;
      out.markerAttack = !!p.attackAnim;
      out.z = p.z;
      out.speed = p.speed;
      out.fx = {
        shake: G.fx.shake, hitStop: G.fx.hitStop, slowMo: G.fx.slowMo, flash: G.fx.flash, hitFlash: G.fx.hitFlash,
        glitch: G.fx.glitch, chroma: G.fx.chroma, letterbox: G.fx.letterbox, fade: G.fx.fade, damageFlash: G.fx.damageFlash,
        lightning: G.fx.lightning, camKick: G.fx.camKick, boostVis: G.fx.boostVis, overdriveFlash: G.fx.overdriveFlash
      };
      out.player = {
        overdriveT: p.overdriveT, overdrive: p.overdrive, health: p.health, nitro: p.nitro,
        ramT: p.ramT, shieldT: p.shieldT, weaponT: p.weaponT, weaponCharges: p.weaponCharges
      };
    }
  }
  return out;
})()`;

let server = null;
let browserProc = null;
let page = null;
let userDir = null;
const serverOut = { stdout: '', stderr: '' };

try {
  if (!fs.existsSync(path.join(root, 'tools', 'workbench'))) {
    throw new Error('tools/workbench is missing at repo root; run tests/features/workbench.mjs after workbench integration');
  }
  fs.mkdirSync(shotsDir, { recursive: true });
  fs.rmSync(fixtureRoot, { recursive: true, force: true });
  fs.mkdirSync(fixtureRoot, { recursive: true });

  // ---------- Isolated fixture repo ----------
  const copyFiles = ['build.mjs', 'package.json', 'README.md', '.gitignore'];
  const copyDirs = ['src', 'tools/workbench', 'docs'];
  for (const dir of copyDirs) {
    const srcDir = path.join(root, dir);
    if (!fs.existsSync(srcDir)) throw new Error('missing repo path for fixture: ' + dir);
    fs.cpSync(srcDir, path.join(fixtureRoot, dir), { recursive: true });
  }
  for (const file of copyFiles) {
    const srcFile = path.join(root, file);
    if (fs.existsSync(srcFile)) fs.copyFileSync(srcFile, path.join(fixtureRoot, file));
  }
  const fixturePlatesManifestPath = path.join(fixtureRoot, 'tools', 'workbench', 'data', 'plates.json');
  const fixturePlatesDir = path.join(fixtureRoot, 'tools', 'workbench', 'data', 'plates');
  assert(fs.existsSync(fixturePlatesManifestPath), 'fixture plates.json missing after copy');
  assert(fs.existsSync(fixturePlatesDir), 'fixture data/plates directory missing after copy');
  const snapPath = path.join(fixtureRoot, 'tools', 'workbench', 'data', 'vfx.snapshot.json');
  const catalogPath = path.join(fixtureRoot, 'tools', 'workbench', 'data', 'vfx.catalog.json');
  fs.rmSync(snapPath, { force: true });
  assert(fs.existsSync(catalogPath), 'fixture catalog missing after copy');

  const git = (args, extraEnv = {}) => {
    const r = spawnSync('git', ['-C', fixtureRoot, ...args], { encoding: 'utf8', env: { ...process.env, ...extraEnv } });
    if (r.error) throw r.error;
    if (r.status !== 0) throw new Error('git ' + args.join(' ') + ' failed: ' + (r.stderr || r.stdout));
    return (r.stdout || '').trim();
  };
  const commitEnv = date => ({ GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date });
  const runBuild = (args, label) => {
    const r = spawnSync(process.execPath, ['build.mjs', ...args], { cwd: fixtureRoot, encoding: 'utf8', timeout: 120000 });
    if (r.error) throw r.error;
    if (r.status !== 0) throw new Error(label + ' failed (' + r.status + '): ' + (r.stdout || '') + '\n' + (r.stderr || ''));
    return { stdout: r.stdout || '', stderr: r.stderr || '' };
  };

  git(['init', '-q', '--initial-branch=master']);
  git(['config', 'user.name', 'Workbench Fixture']);
  git(['config', 'user.email', 'workbench-fixture@example.invalid']);
  git(['config', 'core.autocrlf', 'false']);

  evidence.builds = {};
  // 1) Default build creates the snapshot.
  const build1 = runBuild([], 'first default build');
  evidence.builds.first = build1.stdout.trim();
  assert(fs.existsSync(snapPath), 'default build did not create vfx.snapshot.json');
  assert(!/workbench snapshot: unchanged/i.test(build1.stdout), 'first build should write snapshot; output=' + JSON.stringify(build1.stdout));
  const snap1Raw = fs.readFileSync(snapPath);
  const snap1 = JSON.parse(snap1Raw.toString('utf8'));
  assert.equal(snap1.schemaVersion, 1, 'snapshot schemaVersion');
  assert(/^sha256:[0-9a-f]{64}$/.test(snap1.fingerprint || ''), 'snapshot fingerprint: ' + snap1.fingerprint);
  assert(snap1.entries && Object.keys(snap1.entries).length > 0, 'snapshot entries empty');
  for (const layer of ['post', 'fx', 'cosmetic', 'env', 'ui']) assert(snap1.coverage?.layers?.[layer] > 0, 'snapshot coverage layer ' + layer);
  assert.deepEqual(snap1.coverage?.cosmeticPresets, { expected: 26, mapped: 26 }, 'snapshot cosmeticPresets');
  let snapPlatedLive = 0;
  for (const [id, e] of Object.entries(snap1.entries)) {
    assert.equal(e.validation?.ok, true, 'snapshot validation failed: ' + id + ' ' + JSON.stringify(e.validation?.warnings));
    if (e.preview?.mode === 'live') {
      assert(e.preview.plate && typeof e.preview.plate === 'object' && !Array.isArray(e.preview.plate), 'snapshot live entry missing preview.plate: ' + id);
      assert(typeof e.preview.plate.default === 'string' && Array.isArray(e.preview.plate.presets) && e.preview.plate.presets.includes(e.preview.plate.default), 'snapshot live entry invalid preview.plate: ' + id + ' ' + JSON.stringify(e.preview.plate));
      snapPlatedLive++;
    } else {
      assert(e.preview?.plate === undefined, 'snapshot image-only entry must not have preview.plate: ' + id);
    }
  }
  assert.equal(snapPlatedLive, 191, 'snapshot live plated count 191: ' + snapPlatedLive);
  evidence.builds.snapshotPlatedLive = snapPlatedLive;

  // 2) Repeat default build does not rewrite snapshot (content + mtime stable).
  const mtimeBefore = fs.statSync(snapPath).mtimeMs;
  const bytesBefore = fs.readFileSync(snapPath);
  const build2 = runBuild([], 'repeat default build');
  evidence.builds.repeat = build2.stdout.trim();
  assert(/workbench snapshot: unchanged/.test(build2.stdout), 'repeat build should print "workbench snapshot: unchanged"; output=' + JSON.stringify(build2.stdout));
  assert(bytesBefore.equals(fs.readFileSync(snapPath)), 'repeat build changed snapshot content');
  assert.equal(fs.statSync(snapPath).mtimeMs, mtimeBefore, 'repeat build rewrote snapshot (mtime changed)');

  // 3) --only / --out builds must not touch the snapshot.
  fs.mkdirSync(path.join(fixtureRoot, 'artifacts'), { recursive: true });
  const buildOnly = runBuild(['--only', 'neon', '--out', 'artifacts/fixture-only.html'], '--only/--out build');
  evidence.builds.only = buildOnly.stdout.trim();
  const tmpOnly = path.join(fixtureRoot, 'artifacts', 'fixture-only.html');
  assert(fs.existsSync(tmpOnly) && fs.statSync(tmpOnly).size > 1000, '--only/--out did not write temp html');
  assert(bytesBefore.equals(fs.readFileSync(snapPath)), '--only/--out changed snapshot content');
  assert.equal(fs.statSync(snapPath).mtimeMs, mtimeBefore, '--only/--out rewrote snapshot');
  const buildOut = runBuild(['--out', 'artifacts/fixture-out.html'], '--out build');
  evidence.builds.out = buildOut.stdout.trim();
  const tmpOut = path.join(fixtureRoot, 'artifacts', 'fixture-out.html');
  assert(fs.existsSync(tmpOut) && fs.statSync(tmpOut).size > 1000, '--out did not write temp html');
  assert(bytesBefore.equals(fs.readFileSync(snapPath)), '--out changed snapshot content');
  assert.equal(fs.statSync(snapPath).mtimeMs, mtimeBefore, '--out rewrote snapshot');
  fs.rmSync(path.join(fixtureRoot, 'artifacts'), { recursive: true, force: true });

  // Commit 1: base snapshot.
  git(['add', '-A']);
  assert(git(['ls-files', 'tools/workbench/data/vfx.snapshot.json']).length > 0, 'snapshot not staged in fixture commit 1');
  git(['commit', '-q', '-m', 'fixture: base snapshot'], commitEnv('2026-12-18T10:00:00+00:00'));
  const commit1 = git(['rev-parse', 'HEAD']);

  // 4) Commit 2: change catalog semantic field + a $text source anchor for non-empty diff.
  const catalog = JSON.parse(fs.readFileSync(catalogPath, 'utf8'));
  const textTweak = tweakTextSource(snap1, fixtureRoot);
  assert(textTweak, 'fixture requires at least one multi-line $text anchor entry');
  const targetEntryId = textTweak.id;
  const targetCatalogEntry = catalog.entries.find(e => e.id === targetEntryId);
  assert(targetCatalogEntry, 'tweaked source entry not present in catalog: ' + targetEntryId);
  const summaryMarker = '[fixture-diff-summary]';
  targetCatalogEntry.summary = String(targetCatalogEntry.summary || '') + ' ' + summaryMarker;
  fs.writeFileSync(catalogPath, JSON.stringify(catalog, null, 2) + '\n');

  const build3 = runBuild([], 'changed default build');
  evidence.builds.changed = build3.stdout.trim();
  assert(!/workbench snapshot: unchanged/i.test(build3.stdout), 'changed build should update snapshot; output=' + JSON.stringify(build3.stdout));
  const snap2 = JSON.parse(fs.readFileSync(snapPath, 'utf8'));
  assert.notEqual(snap2.fingerprint, snap1.fingerprint, 'changed build did not change fingerprint');
  assert(String(snap2.entries[targetEntryId]?.summary || '').includes(summaryMarker), 'changed snapshot missing summary marker');
  assert(snap2.entries[targetEntryId]?.validation?.ok === true, 'changed snapshot target validation failed: ' + JSON.stringify(snap2.entries[targetEntryId]?.validation));
  assert.equal(git(['rev-parse', 'HEAD']), commit1, 'build must not auto-commit');

  // Synthetic WebP served directly by /api/media under a non-snapshot fingerprint dir.
  const fakeHex = 'ab'.repeat(32);
  const syntheticDir = path.join(fixtureRoot, 'tools', 'workbench', 'data', 'media', fakeHex);
  fs.mkdirSync(syntheticDir, { recursive: true });
  const syntheticWebp = Buffer.from('UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA', 'base64');
  assert.equal(syntheticWebp.subarray(0, 4).toString('latin1'), 'RIFF');
  assert.equal(syntheticWebp.subarray(8, 12).toString('latin1'), 'WEBP');
  fs.writeFileSync(path.join(syntheticDir, targetEntryId + '.webp'), syntheticWebp);

  git(['add', '-A']);
  git(['commit', '-q', '-m', 'fixture: tweak summary and source line'], commitEnv('2026-12-19T10:00:00+00:00'));
  const commit2 = git(['rev-parse', 'HEAD']);
  assert.notEqual(commit1, commit2, 'fixture commits must differ');
  const cleanStatus = git(['status', '--porcelain']);
  assert.equal(cleanStatus, '', 'fixture working tree should be clean: ' + cleanStatus);

  // Fixture strict check: plates manifest/assets must validate with the catalog and snapshot.
  const fixtureCheck = spawnSync(process.execPath, [path.join(fixtureRoot, 'tools', 'workbench', 'lib', 'check.mjs')], { cwd: fixtureRoot, encoding: 'utf8', timeout: 120000 });
  assert.equal(fixtureCheck.status, 0, 'fixture workbench:check failed (' + fixtureCheck.status + '): ' + (fixtureCheck.stdout || '') + '\n' + (fixtureCheck.stderr || ''));
  assert(/plates:\s*191\/191 live plated/.test(fixtureCheck.stdout), 'check summary missing "plates: 191/191 live plated": ' + fixtureCheck.stdout);
  assert(/stages:\s*191\/191 live staged/.test(fixtureCheck.stdout), 'check summary missing "stages: 191/191 live staged": ' + fixtureCheck.stdout);
  evidence.builds.check = fixtureCheck.stdout.trim().split('\n').filter(l => /^(plates|stages|snapshot|result):/.test(l));
  evidence.builds.checkExit = fixtureCheck.status;

  evidence.fixture = {
    root: path.relative(root, fixtureRoot).replace(/\\/g, '/'),
    commits: [commit1, commit2],
    fingerprints: { v1: snap1.fingerprint, v2: snap2.fingerprint },
    textTweak,
    marker: summaryMarker,
  };

  // ---------- Real workbench server on fixture repo ----------
  server = spawn(process.execPath, ['tools/workbench/server.mjs', '--port', String(port)], {
    cwd: fixtureRoot,
    env: { ...process.env, WB_PORT: String(port) },
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });
  server.stdout.on('data', d => { serverOut.stdout += String(d); });
  server.stderr.on('data', d => { serverOut.stderr += String(d); });
  {
    const t0 = Date.now();
    let ready = false;
    let lastErr = '';
    while (Date.now() - t0 < 15000) {
      if (server.exitCode !== null) throw new Error('workbench server exited early (' + server.exitCode + '): ' + serverOut.stderr + serverOut.stdout);
      try {
        const r = await fetch(base + '/api/overview');
        if (r.ok) { ready = true; break; }
        lastErr = 'status ' + r.status;
      } catch (e) { lastErr = e.message; }
      await sleep(100);
    }
    if (!ready) throw new Error('workbench server not ready: ' + lastErr + ' stderr=' + serverOut.stderr);
  }

  // ---------- Server / API contract tests ----------
  const apiEvidence = evidence.api = {};

  for (const [p, type] of [['/', 'text/html'], ['/app.js', 'javascript'], ['/style.css', 'css'], ['/recipe.js', 'javascript'], ['/preview.html', 'text/html'], ['/game/', 'text/html'], ['/game/Road%20Rash.html', 'text/html']]) {
    const res = await fetch(base + p);
    assert.equal(res.status, 200, 'GET ' + p + ' status ' + res.status);
    const ct = (res.headers.get('content-type') || '').toLowerCase();
    assert(ct.includes(type), 'GET ' + p + ' content-type ' + ct);
    const body = await res.text();
    assert(body.length > 100, 'GET ' + p + ' body too short: ' + body.length);
    if (p === '/') assert(/<html/i.test(body), '/ should serve workbench html');
    if (p.startsWith('/game/')) assert(body.includes('<canvas id="gl">'), p + ' should serve built game html');
  }
  assert((await fetch(base + '/game/nope.html')).status >= 400, '/game/nope.html should fail');
  assert((await fetch(base + '/does-not-exist')).status >= 400, 'unknown static path should fail');

  for (const [method, p] of [['POST', '/api/overview'], ['PUT', '/api/snapshot'], ['DELETE', '/'], ['PATCH', '/api/diff'], ['POST', '/api/plates'], ['PUT', '/api/plates/post/neon-bazaar.webp']]) {
    const res = await getJson(base + p, { method });
    assertJsonError(res, method + ' ' + p, 405);
  }

  const traversalPaths = [
    '/..%2fpackage.json',
    '/%2e%2e/package.json',
    '/app.js/..%2f..%2fpackage.json',
    '/api/..%2fpackage.json',
    '/api/media/..%2f..%2fpackage.json',
    '/game/..%2fpackage.json',
    '/game/Road%20Rash.html/..%2fpackage.json',
    '/%2e%2e%2f%2e%2e%2fRoad%20Rash.html',
    '/api/source?file=' + encodeURIComponent('../package.json') + '&start=1&end=2',
    '/api/source?file=' + encodeURIComponent('src/../package.json') + '&start=1&end=2',
    '/api/source?file=' + encodeURIComponent('src\\engine\\main.js') + '&start=1&end=2',
    '/api/source?file=src/engine/main.js&start=1&end=2%00',
  ];
  for (const p of traversalPaths) {
    const res = await fetch(base + p);
    const body = await res.text();
    assert(res.status >= 400, 'traversal not rejected: ' + p + ' -> ' + res.status);
    assert(!body.includes('"test:smoke"') && !body.includes('<canvas id="gl">'), 'traversal leaked file content: ' + p);
  }
  apiEvidence.traversal = traversalPaths.length;

  // /api/overview
  const overviewRes = await getJson(base + '/api/overview');
  assert.equal(overviewRes.status, 200, '/api/overview status ' + overviewRes.text.slice(0, 200));
  const overview = overviewRes.json;
  assert.equal(overview.project?.name, 'road-rash', 'overview project.name');
  assert(typeof overview.project?.description === 'string' && overview.project.description.length > 0, 'overview project.description');
  assert.equal(overview.git?.available, true, 'overview git.available');
  assert.equal(overview.git?.head, commit2, 'overview git.head');
  assert.equal(overview.git?.shortHead, commit2.slice(0, 7), 'overview git.shortHead');
  assert(typeof overview.git?.branch === 'string' && overview.git.branch.length > 0, 'overview git.branch');
  assert.equal(overview.git?.dirty, false, 'overview git.dirty');
  assert.equal(overview.snapshot?.status, 'clean', 'overview snapshot.status: ' + overview.snapshot?.status);
  assert(typeof overview.snapshot?.label === 'string' && overview.snapshot.label.length > 0, 'overview snapshot.label');
  assert(/^sha256:[0-9a-f]{64}$/.test(overview.snapshot?.fingerprint || ''), 'overview snapshot.fingerprint');
  assert.equal(overview.snapshot?.fingerprint, overview.snapshot?.diskFingerprint, 'overview fingerprint equals disk');
  assert.equal(overview.snapshot?.outdated, false, 'overview outdated');
  assert.equal(overview.snapshot?.workingTree, false, 'overview workingTree');
  assert.equal(overview.snapshot?.error, null, 'overview error');
  assert(/^\d{4}-\d{2}-\d{2}/.test(overview.snapshot?.updatedAt || ''), 'overview updatedAt: ' + overview.snapshot?.updatedAt);
  assert.equal(overview.snapshot?.cosmeticPresets?.expected, 26, 'overview cosmetic expected');
  assert.equal(overview.snapshot?.cosmeticPresets?.mapped, 26, 'overview cosmetic mapped');
  assert.equal(overview.snapshot?.mapsAtmosphere?.expected, 5, 'overview atmosphere expected');
  assert.equal(overview.snapshot?.mapsAtmosphere?.mapped, 5, 'overview atmosphere mapped');
  assert.deepEqual((overview.maps || []).map(m => m.id), ['neon', 'yunque', 'chixiu', 'youchao', 'ashen'], 'overview maps ids');
  for (const m of overview.maps) {
    assert(typeof m.name === 'string' && m.name.length > 0, 'map name ' + m.id);
    assert(Number.isFinite(m.length) && m.length > 0, 'map length ' + m.id);
    assert(Number.isFinite(m.districts) && m.districts > 0, 'map districts ' + m.id);
    assert(Number.isFinite(m.sectors) && m.sectors > 0, 'map sectors ' + m.id);
  }
  assert(Array.isArray(overview.scripts) && overview.scripts.some(s => s.name === 'build' && /node build\.mjs/.test(s.command || '')), 'overview scripts build');
  assert(Array.isArray(overview.recentCommits) && overview.recentCommits.length >= 1, 'overview recentCommits');
  const rc0 = overview.recentCommits[0];
  assert(rc0.rev === commit2 || commit2.startsWith(rc0.rev || '') || rc0.shortHash === commit2.slice(0, 7), 'overview recentCommits newest: ' + JSON.stringify(rc0));
  assert(Array.isArray(overview.recentChangelog) && overview.recentChangelog.length >= 1, 'overview recentChangelog');
  apiEvidence.overview = {
    branch: overview.git.branch, head: overview.git.head, status: overview.snapshot.status,
    entryCount: overview.snapshot.entryCount, coverage: overview.snapshot.coverage,
    maps: overview.maps.map(m => ({ id: m.id, length: m.length, districts: m.districts, sectors: m.sectors })),
  };

  // /api/plates manifest + static plate assets.
  const platesRes = await getJson(base + '/api/plates');
  assert.equal(platesRes.status, 200, '/api/plates status ' + platesRes.status + ' ' + platesRes.text.slice(0, 200));
  assert((platesRes.headers.get('cache-control') || '').includes('no-store'), '/api/plates cache-control: ' + platesRes.headers.get('cache-control'));
  const plates = platesRes.json;
  assert(plates && plates.schemaVersion === 1, '/api/plates schemaVersion: ' + JSON.stringify(plates && plates.schemaVersion));
  assert(plates.scenes && typeof plates.scenes === 'object' && !Array.isArray(plates.scenes), '/api/plates scenes object');
  assert(plates.layers && typeof plates.layers === 'object' && !Array.isArray(plates.layers), '/api/plates layers object');
  const plateSceneKeys = Object.keys(plates.scenes);
  assert.equal(plateSceneKeys.length, 14, '/api/plates scenes count 14: ' + plateSceneKeys.length);
  assert.deepEqual(Object.keys(plates.layers).sort(), ['env', 'hud', 'post'], '/api/plates layers keys: ' + JSON.stringify(Object.keys(plates.layers)));
  const plateSceneKeyRe = /^[a-z0-9]+(\.[a-z0-9-]+)+$/;
  for (const [key, sc] of Object.entries(plates.scenes)) {
    assert(plateSceneKeyRe.test(key), '/api/plates scene key regex: ' + key);
    assert(sc && ['neon', 'yunque', 'chixiu', 'youchao'].includes(sc.map), '/api/plates scene map: ' + key + ' ' + JSON.stringify(sc && sc.map));
    assert(typeof sc.label === 'string' && sc.label.length > 0, '/api/plates scene label: ' + key);
    assert(typeof sc.en === 'string' && sc.en.length > 0, '/api/plates scene en: ' + key);
    assert(Number.isFinite(sc.z) && sc.z >= 0, '/api/plates scene z: ' + key + ' ' + JSON.stringify(sc.z));
  }
  assert.deepEqual([...plates.layers.post].sort(), ['neon.axis', 'neon.bazaar', 'neon.finale', 'neon.skyway', 'neon.tunnel'], '/api/plates post scenes');
  assert.deepEqual([...plates.layers.hud].sort(), ['neon.axis', 'neon.bazaar', 'neon.finale', 'neon.skyway', 'neon.tunnel'], '/api/plates hud scenes');
  assert.equal(plates.layers.env.length, 14, '/api/plates env scenes count: ' + plates.layers.env.length);
  for (const layer of ['post', 'env', 'hud']) {
    assert(Array.isArray(plates.layers[layer]), '/api/plates layer array ' + layer);
    assert(plates.layers[layer].length > 0, '/api/plates layer empty ' + layer);
    for (const key of plates.layers[layer]) assert(plates.scenes[key], '/api/plates layer unknown scene ' + layer + ': ' + key);
  }
  const platesEvidence = { scenes: plateSceneKeys.length, layers: { post: plates.layers.post.length, env: plates.layers.env.length, hud: plates.layers.hud.length }, files: [], badPaths: 0 };
  for (const layer of ['post', 'env', 'hud']) {
    for (const key of plates.layers[layer]) {
      const u = plateFileUrl(layer, key);
      const r = await fetch(base + u);
      assert.equal(r.status, 200, 'plate fetch ' + u + ' status ' + r.status);
      assert((r.headers.get('content-type') || '').toLowerCase().includes('image/webp'), 'plate content-type ' + u + ': ' + r.headers.get('content-type'));
      const buf = Buffer.from(await r.arrayBuffer());
      assert(buf.length > 500, 'plate file too small ' + u + ': ' + buf.length);
      assert.equal(buf.subarray(0, 4).toString('latin1'), 'RIFF', 'plate RIFF ' + u);
      assert.equal(buf.subarray(8, 12).toString('latin1'), 'WEBP', 'plate WEBP ' + u);
      platesEvidence.files.push({ url: u, bytes: buf.length });
    }
  }
  assert.equal(platesEvidence.files.length, 24, 'plate files served count 24: ' + platesEvidence.files.length);
  const plateBadPaths = [
    '/api/plates/post/neon-nope.webp',
    '/api/plates/hud/yunque-cloud.webp',
    '/api/plates/post/yunque-cloud.webp',
    '/api/plates/hud/yunque-lighthouse.webp',
    '/api/plates/bogus/neon-bazaar.webp',
    '/api/plates/env/neon-bazaar.png',
    '/api/plates/env/Neon-Bazaar.webp',
    '/api/plates/env/..%2f..%2fpackage.json',
    '/api/plates/..%2fplates.json',
    '/api/plates/env/..%2fpost%2fneon-bazaar.webp',
    '/api/plates/env/neon-bazaar.webp%00',
  ];
  for (const p of plateBadPaths) {
    const r = await fetch(base + p);
    const body = await r.text();
    assert(r.status === 400 || r.status === 404, 'plate invalid path status ' + p + ' -> ' + r.status);
    assert(!body.includes('"test:smoke"') && !body.includes('"schemaVersion"') && !body.includes('<canvas id="gl">'), 'plate invalid path leaked content: ' + p);
    platesEvidence.badPaths++;
  }
  apiEvidence.plates = platesEvidence;

  // /api/catalog
  const catalogRes = await getJson(base + '/api/catalog');
  assert.equal(catalogRes.status, 200, '/api/catalog status ' + catalogRes.text.slice(0, 200));
  const catalogPayload = catalogRes.json;
  assert.equal(catalogPayload.schemaVersion, 1, 'catalog schemaVersion');
  assert(Array.isArray(catalogPayload.entries) && catalogPayload.entries.length > 0, 'catalog entries empty');
  assert(/^sha256:[0-9a-f]{64}$/.test(catalogPayload.snapshot?.fingerprint || ''), 'catalog snapshot fingerprint');
  assert.equal(catalogPayload.snapshot?.status, 'clean', 'catalog snapshot status');
  assert.equal(catalogPayload.snapshot?.entryCount, catalogPayload.entries.length, 'catalog snapshot entryCount');
  assert(catalogPayload.media && typeof catalogPayload.media === 'object', 'catalog media object');
  const layerRank = { post: 0, fx: 1, cosmetic: 2, env: 3, ui: 4 };
  const layerCounts = { post: 0, fx: 0, cosmetic: 0, env: 0, ui: 0 };
  const cosmeticGroupCounts = { fxBoost: 0, fxCombat: 0, fxAura: 0, weapon: 0 };
  const cosmeticSourceIds = new Set();
  const idRe = /^(post|fx|cos|env|ui)(\.[a-z0-9][a-z0-9_-]*)+$/;
  let prevRank = -1;
  for (const e of catalogPayload.entries) {
    assert(typeof e.id === 'string' && idRe.test(e.id), 'catalog id regex: ' + e.id);
    assert(e.layer in layerRank, 'catalog layer: ' + e.id + ' ' + e.layer);
    assert(layerRank[e.layer] >= prevRank, 'catalog entries not sorted by layer at ' + e.id);
    prevRank = layerRank[e.layer];
    layerCounts[e.layer]++;
    for (const k of ['group', 'name', 'en', 'summary', 'trigger', 'status']) {
      assert(typeof e[k] === 'string' && e[k].length > 0, `catalog ${k} missing for ${e.id}`);
    }
    assert(Array.isArray(e.tags), 'catalog tags array ' + e.id);
    assert(['active', 'deprecated', 'experimental'].includes(e.status), 'catalog status enum ' + e.id + ': ' + e.status);
    assert(e.qualityNotes && ['ultra', 'high', 'fast'].every(k => typeof e.qualityNotes[k] === 'string' && e.qualityNotes[k].length > 0), 'qualityNotes ' + e.id);
    assert(e.preview && ['live', 'image-only'].includes(e.preview.mode), 'preview.mode ' + e.id);
    if (e.preview.mode === 'live') {
      assert(typeof e.preview.url === 'string', 'live preview.url ' + e.id);
      assert(Array.isArray(e.preview.steps) && e.preview.steps.length > 0, 'live preview.steps ' + e.id);
      const st = e.preview.stage;
      assert(st && typeof st === 'object' && !Array.isArray(st), 'live preview.stage missing ' + e.id);
      assert(['discrete', 'continuous'].includes(st.kind), 'preview.stage.kind ' + e.id + ': ' + st.kind);
      assert.equal(st.target, e.id, 'preview.stage.target mismatch ' + e.id);
      if (st.loopMs !== undefined) assert(typeof st.loopMs === 'number' && st.loopMs >= 300 && st.loopMs <= 10000, 'preview.stage.loopMs range ' + e.id + ': ' + st.loopMs);
      if (st.carrier !== undefined) assert(['none', 'rider', 'weapon', 'rider+weapon'].includes(st.carrier), 'preview.stage.carrier ' + e.id + ': ' + st.carrier);
      if (e.layer === 'env') {
        assert(Array.isArray(st.components) && st.components.length > 0, 'env preview.stage.components ' + e.id);
      } else {
        assert(st.components === undefined, 'non-env stage components ' + e.id);
      }
      if (e.layer === 'ui') {
        assert(typeof st.context === 'string' && st.context.length > 0, 'ui preview.stage.context ' + e.id);
        assert(typeof st.targetSelector === 'string' && st.targetSelector.length > 0, 'ui preview.stage.targetSelector ' + e.id);
        assert(typeof st.contextSelector === 'string' && st.contextSelector.length > 0, 'ui preview.stage.contextSelector ' + e.id);
        assert(!/[<>]/.test(st.targetSelector + st.contextSelector), 'ui stage selector unsafe chars ' + e.id);
      } else {
        assert(st.context === undefined && st.targetSelector === undefined && st.contextSelector === undefined, 'non-ui stage ui fields ' + e.id);
      }
      const plate = e.preview.plate;
      assert(plate && typeof plate === 'object' && !Array.isArray(plate), 'live preview.plate missing ' + e.id);
      assert(Array.isArray(plate.presets) && plate.presets.length >= 3 && plate.presets.length <= 5, 'preview.plate.presets length 3..5 ' + e.id + ': ' + JSON.stringify(plate.presets));
      assert.equal(new Set(plate.presets).size, plate.presets.length, 'preview.plate.presets not unique ' + e.id + ': ' + JSON.stringify(plate.presets));
      assert(typeof plate.default === 'string' && plate.presets.includes(plate.default), 'preview.plate.default not in presets ' + e.id + ': ' + JSON.stringify(plate));
      const layerPlateSet = e.layer === 'post' ? 'post' : e.layer === 'ui' ? 'hud' : 'env';
      const allowedPlateScenes = new Set(plates.layers[layerPlateSet] || []);
      assert(allowedPlateScenes.size > 0, 'plates manifest layer empty for ' + e.id + ': ' + layerPlateSet);
      for (const key of plate.presets) {
        assert(plates.scenes[key], 'preview.plate preset unknown scene ' + e.id + ': ' + key);
        assert(allowedPlateScenes.has(key), 'preview.plate preset not allowed in ' + layerPlateSet + ' for ' + e.id + ': ' + key);
      }
    } else {
      assert(e.preview.stage === undefined, 'image-only preview.stage must be absent ' + e.id);
      assert(e.preview.plate === undefined, 'image-only preview.plate must be absent ' + e.id);
    }
    assert(e.extracted && e.extracted.params && typeof e.extracted.params === 'object', 'extracted.params ' + e.id);
    assert(Array.isArray(e.extracted.sources) && e.extracted.sources.length > 0, 'extracted.sources ' + e.id);
    for (const s of e.extracted.sources) {
      assert(/^src\//.test(s.file) && !s.file.includes('..') && !s.file.includes('\\'), 'source file ' + e.id + ': ' + s.file);
      assert(Number.isInteger(s.startLine) && s.startLine >= 1 && Number.isInteger(s.endLine) && s.endLine >= s.startLine, 'source lines ' + e.id);
      assert(/^[0-9a-f]{64}$/.test(s.sha256), 'source sha256 ' + e.id);
    }
    assert(e.validation && typeof e.validation.ok === 'boolean' && Array.isArray(e.validation.warnings), 'validation object ' + e.id);
    assert.equal(e.validation.ok, true, 'catalog entry validation ok failed: ' + e.id + ' ' + JSON.stringify(e.validation.warnings));
    assert(Object.prototype.hasOwnProperty.call(catalogPayload.media, e.id), 'catalog media missing key ' + e.id);
    const murl = catalogPayload.media[e.id];
    assert(murl === null || typeof murl === 'string', 'catalog media value ' + e.id + ': ' + murl);
    if (typeof murl === 'string') assert(/^\/api\/media\/[0-9a-f]{64}\/[^/]+\.webp$/.test(murl), 'catalog media URL ' + e.id + ': ' + murl);
    if (e.layer === 'cosmetic') {
      assert(/^cos\.(boost|combat|aura|weapon)\./.test(e.id), 'cosmetic id prefix ' + e.id);
      assert(e.group in cosmeticGroupCounts, 'cosmetic group unexpected ' + e.id + ': ' + e.group);
      if (e.group in cosmeticGroupCounts) cosmeticGroupCounts[e.group]++;
      assert(typeof e.sourceId === 'string' && e.sourceId.length > 0, 'cosmetic sourceId missing ' + e.id);
      if (typeof e.sourceId === 'string') cosmeticSourceIds.add(e.sourceId);
    }
  }
  for (const k of Object.keys(layerCounts)) assert(layerCounts[k] > 0, 'catalog layer empty ' + k);
  assert.equal(layerCounts.cosmetic, 26, 'catalog cosmetic count');
  assert.deepEqual(cosmeticGroupCounts, { fxBoost: 8, fxCombat: 6, fxAura: 5, weapon: 7 }, 'cosmetic group counts 8/6/5/7');
  assert.equal(cosmeticSourceIds.size, 26, 'unique cosmetic sourceIds 26');
  for (const k of Object.keys(layerCounts)) assert.equal(catalogPayload.snapshot.coverage?.layers?.[k], layerCounts[k], 'snapshot coverage count ' + k);
  for (const id of ['env.neon.atmosphere', 'env.yunque.atmosphere', 'env.chixiu.atmosphere', 'env.youchao.atmosphere', 'env.ashen.atmosphere']) {
    assert(catalogPayload.entries.some(e => e.id === id), 'catalog missing exact atmosphere id ' + id);
  }
  const byId = new Map(catalogPayload.entries.map(e => [e.id, e]));
  const targetEntry = byId.get(targetEntryId);
  assert(targetEntry && targetEntry.summary.includes(summaryMarker), 'catalog overlay missing modified summary for ' + targetEntryId);
  const stageCounts = { post: 0, fx: 0, cosmetic: 0, env: 0, ui: 0 };
  const stageKinds = { discrete: 0, continuous: 0 };
  const plateLayerCounts = { post: 0, env: 0, hud: 0 };
  for (const e of catalogPayload.entries) {
    if (e.preview.mode !== 'live') continue;
    stageCounts[e.layer]++;
    stageKinds[e.preview.stage.kind]++;
    plateLayerCounts[e.layer === 'post' ? 'post' : e.layer === 'ui' ? 'hud' : 'env']++;
  }
  const plateExpect = [
    ['post.bloom', 'neon.bazaar', 4],
    ['post.streak', 'neon.tunnel', 4],
    ['post.letterbox', 'neon.finale', 4],
    ['cos.boost.boost_hellfire', 'neon.axis', 4],
    ['fx.combat.hit', 'neon.bazaar', 4],
    ['fx.nitro.flame-plume', 'neon.bazaar', 4],
    ['env.neon.atmosphere', 'neon.bazaar', 4],
    ['env.neon.maglev-train', 'neon.skyway', 4],
    ['env.neon.tunnel', 'neon.tunnel', 4],
    ['env.yunque.cloud-sea', 'yunque.cloud', 3],
    ['env.chixiu.pumpjacks', 'chixiu.tarwells', 3],
    ['env.chixiu.bone-ribs', 'chixiu.sunfall', 3],
    ['env.youchao.lighthouse', 'youchao.lighthouse', 3],
    ['env.youchao.shipwrecks', 'youchao.dock', 3],
    ['ui.banner.show', 'neon.bazaar', 4],
    ['ui.finish.rank-reveal', 'neon.finale', 4],
    ['ui.results.grade-slam', 'neon.finale', 4],
    ['ui.wardrobe.slide-in', 'neon.bazaar', 4],
  ];
  for (const [id, expectedDefault, expectedLen] of plateExpect) {
    const pe = byId.get(id);
    assert(pe && pe.preview && pe.preview.plate, 'plate expectation entry missing: ' + id);
    assert.equal(pe.preview.plate.default, expectedDefault, 'preview.plate.default mismatch for ' + id + ': ' + pe.preview.plate.default);
    assert.equal(pe.preview.plate.presets.length, expectedLen, 'preview.plate.presets length mismatch for ' + id + ': ' + JSON.stringify(pe.preview.plate.presets));
  }
  const liveCount = catalogPayload.entries.filter(e => e.preview.mode === 'live').length;
  const imageOnlyCount = catalogPayload.entries.filter(e => e.preview.mode === 'image-only').length;
  assert.equal(liveCount, 191, 'live entries count 191: ' + liveCount);
  assert.equal(imageOnlyCount, 0, 'image-only entries count 0: ' + imageOnlyCount);
  assert.deepEqual(stageCounts, { post: 15, fx: 43, cosmetic: 26, env: 61, ui: 46 }, 'stage coverage by layer');
  const LIVE_REQUIRED_IDS = [
    'fx.ai.exhaust-glow', 'fx.combat.parry', 'fx.combat.block', 'fx.combat.hurt',
    'fx.crash.player-wreck', 'fx.emitter.flare', 'fx.particle.streamline-ribbon',
    'fx.shield.break', 'fx.streamline.ribbons',
    'ui.hud.combo-pulse', 'ui.hud.combo-bump', 'ui.hud.near-gain-pulse', 'ui.hud.near-gain-flash',
    'ui.hud.item-slot-ram', 'ui.hud.item-slot-emp', 'ui.hud.threat-arrow', 'ui.hud.progress-down',
    'ui.radio.off-screen-callout', 'ui.world.speech-bubble', 'ui.world.windup-alert',
    'ui.wardrobe.fx-fire', 'ui.wardrobe.cheat-pulse',
  ];
  for (const id of LIVE_REQUIRED_IDS) {
    const le = byId.get(id);
    assert(le && le.preview && le.preview.mode === 'live', 'required live entry missing/not live: ' + id);
    assert(le.preview.stage && le.preview.stage.target === id, 'required live entry missing stage: ' + id);
    assert(le.preview.plate && typeof le.preview.plate.default === 'string', 'required live entry missing plate: ' + id);
    assert(Array.isArray(le.preview.steps) && le.preview.steps.some(st => st.op === 'previewTrigger' && st.action === id), 'required live entry missing previewTrigger step: ' + id);
    assert(le.preview.stage.retrigger && le.preview.stage.retrigger.some(st => st.op === 'previewTrigger' && st.action === id), 'required live entry missing retrigger: ' + id);
  }
  apiEvidence.catalog = {
    entries: catalogPayload.entries.length,
    layers: layerCounts,
    cosmeticGroups: cosmeticGroupCounts,
    mediaMapped: Object.values(catalogPayload.media).filter(Boolean).length,
    live: liveCount,
    imageOnly: imageOnlyCount,
    stages: { live: liveCount, layers: stageCounts, kinds: stageKinds },
    plates: { live: liveCount, layers: plateLayerCounts },
  };

  // /api/history
  const histRes = await getJson(base + '/api/history');
  assert.equal(histRes.status, 200, '/api/history status ' + histRes.text.slice(0, 200));
  const history = histRes.json;
  assert.equal(history.available, true, 'history available');
  assert(Array.isArray(history.commits) && history.commits.length >= 2, 'history commits >=2: ' + (history.commits || []).length);
  const revMatches = (rev, full) => rev === full || full.startsWith(rev || '') || (rev || '').startsWith(full.slice(0, 7));
  assert(revMatches(history.commits[0].rev, commit2), 'history newest commit first: ' + JSON.stringify(history.commits[0]));
  assert(history.commits.some(c => revMatches(c.rev, commit1)), 'history missing commit1');
  assert(history.commits.some(c => revMatches(c.rev, commit2)), 'history missing commit2');
  for (const c of history.commits.slice(0, 2)) {
    assert(typeof c.shortHash === 'string' && c.shortHash.length >= 4, 'history shortHash');
    assert(typeof c.date === 'string' && /^\d{4}-\d{2}-\d{2}/.test(c.date), 'history date ' + c.date);
    assert(typeof c.subject === 'string' && c.subject.length > 0, 'history subject');
    assert.equal(c.hasSnapshot, true, 'history hasSnapshot for ' + c.rev);
    assert(/^sha256:[0-9a-f]{64}$/.test(c.fingerprint || ''), 'history fingerprint ' + c.rev);
    assert(Number.isInteger(c.entryCount) && c.entryCount > 0, 'history entryCount ' + c.rev);
    assert('changeSummary' in c && 'changelogSummary' in c, 'history summary fields ' + c.rev);
  }
  if (history.workingTree !== null && history.workingTree !== undefined) assert.equal(history.workingTree.rev, 'work', 'history workingTree.rev');
  apiEvidence.history = { commits: history.commits.slice(0, 2).map(c => ({ shortHash: c.shortHash, date: c.date, subject: c.subject, entryCount: c.entryCount })) };

  // /api/snapshot HEAD / work / commit1 / invalid
  const snapHeadRes = await getJson(base + '/api/snapshot?rev=HEAD');
  assert.equal(snapHeadRes.status, 200, '/api/snapshot?rev=HEAD status ' + snapHeadRes.text.slice(0, 200));
  const snapHead = snapHeadRes.json;
  assert.equal(snapHead.source, 'git', 'snapshot HEAD source');
  assert.equal(snapHead.fingerprint, snap2.fingerprint, 'snapshot HEAD fingerprint');
  assert(String(snapHead.snapshot?.entries?.[targetEntryId]?.summary || '').includes(summaryMarker), 'HEAD snapshot missing summary marker');
  assert(snapHead.media && typeof snapHead.media === 'object', 'HEAD snapshot media object');
  assert(snapHead.snapshot?.entries?.[targetEntryId]?.preview?.plate && Array.isArray(snapHead.snapshot.entries[targetEntryId].preview.plate.presets), 'HEAD snapshot target entry missing preview.plate');
  assert(typeof snapHead.resolvedRev === 'string' && snapHead.resolvedRev.length >= 7, 'HEAD resolvedRev');

  const snapDefRes = await getJson(base + '/api/snapshot');
  assert.equal(snapDefRes.status, 200, '/api/snapshot default status');
  assert.equal(snapDefRes.json.fingerprint, snap2.fingerprint, 'default rev should be HEAD');

  const snapWorkRes = await getJson(base + '/api/snapshot?rev=work');
  assert.equal(snapWorkRes.status, 200, '/api/snapshot?rev=work status');
  const snapWork = snapWorkRes.json;
  assert.equal(snapWork.source, 'working', 'snapshot work source');
  assert.equal(snapWork.fingerprint, snap2.fingerprint, 'snapshot work fingerprint equals HEAD when clean');
  assert.deepEqual(Object.keys(snapWork.snapshot.entries).sort(), Object.keys(snap2.entries).sort(), 'snapshot work entries keys');

  const snapC1Res = await getJson(base + '/api/snapshot?rev=' + commit1);
  assert.equal(snapC1Res.status, 200, '/api/snapshot?rev=commit1 status');
  assert.equal(snapC1Res.json.fingerprint, snap1.fingerprint, 'commit1 snapshot fingerprint');
  assert(!String(snapC1Res.json.snapshot?.entries?.[targetEntryId]?.summary || '').includes(summaryMarker), 'commit1 snapshot should not have marker');

  assertJsonError(await getJson(base + '/api/snapshot?rev=not-a-rev'), 'snapshot invalid rev', 400);
  apiEvidence.snapshot = { head: snapHead.fingerprint, work: snapWork.fingerprint, old: snapC1Res.json.fingerprint };

  // /api/diff
  const diffRes = await getJson(base + '/api/diff?a=' + commit1 + '&b=' + commit2);
  assert.equal(diffRes.status, 200, '/api/diff status ' + diffRes.text.slice(0, 200));
  const diff = diffRes.json;
  assert.equal(diff.a?.fingerprint, snap1.fingerprint, 'diff a fingerprint');
  assert.equal(diff.b?.fingerprint, snap2.fingerprint, 'diff b fingerprint');
  assert(diff.summary && diff.summary.modified >= 1, 'diff summary modified: ' + JSON.stringify(diff.summary));
  assert(Array.isArray(diff.modified) && diff.modified.length >= 1, 'diff modified entries');
  const modEntry = diff.modified.find(m => m.id === targetEntryId);
  assert(modEntry, 'diff modified missing target ' + targetEntryId + '; ids=' + JSON.stringify(diff.modified.map(m => m.id).slice(0, 10)));
  assert(Array.isArray(modEntry.changes) && modEntry.changes.length >= 1, 'diff target changes');
  const summaryChange = modEntry.changes.find(c => c.path === 'summary' || String(c.path || '').endsWith('.summary'));
  assert(summaryChange, 'diff missing summary change: ' + JSON.stringify(modEntry.changes.map(c => c.path)));
  assert.equal(summaryChange.kind, 'changed', 'summary change kind');
  assert(!String(summaryChange.before || '').includes(summaryMarker), 'summary before should be old');
  assert(String(summaryChange.after || '').includes(summaryMarker), 'summary after should include marker');
  const lineChange = modEntry.changes.find(c => Array.isArray(c.lineDiff) && c.lineDiff.length > 0);
  assert(lineChange, 'diff missing lineDiff change: ' + JSON.stringify(modEntry.changes.map(c => ({ path: c.path, lineDiff: !!c.lineDiff }))));
  assert(lineChange.lineDiff.some(l => l.type === 'add' && String(l.text || '').includes(textTweak.marker)), 'lineDiff missing inserted marker: ' + JSON.stringify(lineChange.lineDiff).slice(0, 400));
  assert(diff.coverage && diff.coverage.before && diff.coverage.after, 'diff coverage before/after');
  assertJsonError(await getJson(base + '/api/diff?a=' + commit1), 'diff missing b', 400);
  assertJsonError(await getJson(base + '/api/diff'), 'diff missing a/b', 400);
  assertJsonError(await getJson(base + '/api/diff?a=not-a-rev&b=' + commit2), 'diff invalid rev', 400);
  apiEvidence.diff = {
    summary: diff.summary,
    targetChanges: modEntry.changes.map(c => c.path),
    lineDiffAdds: lineChange.lineDiff.filter(l => l.type === 'add').map(l => l.text).slice(0, 5),
  };

  // /api/changelog
  const clRes = await getJson(base + '/api/changelog');
  assert.equal(clRes.status, 200, '/api/changelog status ' + clRes.text.slice(0, 200));
  const changelog = clRes.json;
  assert.equal(changelog.schemaVersion, 1, 'changelog schemaVersion');
  assert(Array.isArray(changelog.entries) && changelog.entries.length >= 1, 'changelog entries empty');
  for (const entry of changelog.entries) {
    assert(typeof entry.date === 'string' && entry.date.length > 0, 'changelog entry date');
    assert(typeof entry.title === 'string' && entry.title.length > 0, 'changelog entry title');
    assert(Array.isArray(entry.sections), 'changelog entry sections');
    assert(Array.isArray(entry.ids), 'changelog entry ids');
  }
  const changelogIds = new Set(changelog.entries.flatMap(e => e.ids || []));
  assert(changelogIds.size > 0, 'changelog should reference at least one entry id');
  assert([...changelogIds].some(id => byId.has(id)), 'no changelog id exists in catalog: ' + JSON.stringify([...changelogIds].slice(0, 10)));
  apiEvidence.changelog = { entries: changelog.entries.length, ids: [...changelogIds].slice(0, 10) };

  // /api/source
  const tweakSource2 = snap2.entries[targetEntryId].extracted.sources[0];
  const srcHeadRes = await getJson(base + '/api/source?file=' + encodeURIComponent(tweakSource2.file) + '&start=' + tweakSource2.startLine + '&end=' + tweakSource2.endLine);
  assert.equal(srcHeadRes.status, 200, '/api/source work status ' + srcHeadRes.text.slice(0, 200));
  const srcHead = srcHeadRes.json;
  assert.equal(srcHead.file, tweakSource2.file, 'source file echo');
  assert.equal(srcHead.startLine, tweakSource2.startLine, 'source startLine');
  assert.equal(srcHead.endLine, tweakSource2.endLine, 'source endLine');
  assert.equal(srcHead.truncated, false, 'source truncated');
  assert.equal(srcHead.sha256, tweakSource2.sha256, 'source sha256 matches snapshot');
  assert(typeof srcHead.text === 'string' && srcHead.text.includes(textTweak.marker), 'source work text missing tweak marker');

  const tweakSource1 = snap1.entries[targetEntryId].extracted.sources[0];
  const srcOldRes = await getJson(base + '/api/source?file=' + encodeURIComponent(tweakSource1.file) + '&start=' + tweakSource1.startLine + '&end=' + tweakSource1.endLine + '&rev=' + commit1);
  assert.equal(srcOldRes.status, 200, '/api/source commit1 status');
  assert.equal(srcOldRes.json.sha256, tweakSource1.sha256, 'source commit1 sha256');
  assert(!srcOldRes.json.text.includes(textTweak.marker), 'source commit1 should not include tweak marker');

  const srcBig = await getJson(base + '/api/source?file=src/engine/main.js&start=1&end=600&rev=work');
  assertJsonError(srcBig, 'source range too large', 413);
  assert.equal(srcBig.json.error.code, 'RANGE_TOO_LARGE', 'source range error code');
  assertJsonError(await getJson(base + '/api/source?file=package.json&start=1&end=2'), 'source file outside src', 400);
  assertJsonError(await getJson(base + '/api/source?file=' + encodeURIComponent('src/../package.json') + '&start=1&end=2'), 'source traversal query', 400);
  assertJsonError(await getJson(base + '/api/source?file=src/engine/main.js&start=0&end=2'), 'source start 0', 400);
  assertJsonError(await getJson(base + '/api/source?file=src/engine/main.js&start=5&end=2'), 'source end<start', 400);
  assertJsonError(await getJson(base + '/api/source?file=src/engine/does-not-exist.js&start=1&end=2'), 'source missing file', 404);
  assertJsonError(await getJson(base + '/api/source?file=src/engine/main.js&start=1&end=2&rev=bogus'), 'source bad rev', 400);
  apiEvidence.source = { file: tweakSource2.file, startLine: tweakSource2.startLine, endLine: tweakSource2.endLine, sha256: srcHead.sha256 };

  // /api/media
  const mediaFakeRes = await fetch(base + '/api/media/' + fakeHex + '/' + targetEntryId + '.webp');
  assert.equal(mediaFakeRes.status, 200, 'synthetic media status ' + mediaFakeRes.status);
  assert((mediaFakeRes.headers.get('content-type') || '').toLowerCase().includes('image/webp'), 'synthetic media content-type');
  const mediaBuf = Buffer.from(await mediaFakeRes.arrayBuffer());
  assert.equal(mediaBuf.subarray(0, 4).toString('latin1'), 'RIFF', 'synthetic media RIFF');
  assert.equal(mediaBuf.subarray(8, 12).toString('latin1'), 'WEBP', 'synthetic media WEBP');
  assert(mediaBuf.equals(syntheticWebp), 'synthetic media bytes mismatch');

  let realMedia = null;
  const mappedMedia = Object.entries(catalogPayload.media).filter(([, u]) => typeof u === 'string' && u.length > 0);
  if (mappedMedia.length) {
    const [mid, murl] = mappedMedia[0];
    const r = await fetch(base + murl);
    assert.equal(r.status, 200, 'catalog media URL status ' + murl);
    assert((r.headers.get('content-type') || '').toLowerCase().includes('image/webp'), 'catalog media URL content-type');
    const buf = Buffer.from(await r.arrayBuffer());
    assert.equal(buf.subarray(0, 4).toString('latin1'), 'RIFF', 'catalog media RIFF');
    assert.equal(buf.subarray(8, 12).toString('latin1'), 'WEBP', 'catalog media WEBP');
    realMedia = { id: mid, url: murl, bytes: buf.length };
  }
  assertJsonError(await getJson(base + '/api/media/' + fakeHex + '/' + targetEntryId + '-missing.webp'), 'media missing', 404);
  assertJsonError(await getJson(base + '/api/media/' + fakeHex + '/not-webp.png'), 'media bad extension');
  assertJsonError(await getJson(base + '/api/media/' + 'g'.repeat(64) + '/' + targetEntryId + '.webp'), 'media bad hex');
  assertJsonError(await getJson(base + '/api/does-not-exist'), 'unknown api', 404);
  apiEvidence.media = { synthetic: fakeHex, real: realMedia };

  // ---------- Browser E2E ----------
  const browserPath = findBrowser();
  userDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rr-wb-'));
  browserProc = spawn(browserPath, [
    '--headless=new', `--remote-debugging-port=${cdpPort}`, `--user-data-dir=${userDir}`,
    '--no-first-run', '--no-default-browser-check',
    '--disable-background-timer-throttling', '--disable-backgrounding-occluded-windows',
    '--disable-renderer-backgrounding', '--autoplay-policy=no-user-gesture-required',
    '--mute-audio',
    '--window-size=1280,800', 'about:blank',
  ], { stdio: 'ignore' });

  await waitFor(async () => {
    try { return (await fetch(`http://127.0.0.1:${cdpPort}/json/version`)).ok; } catch { return false; }
  }, 15000, 'chrome cdp');
  const targets = await (await fetch(`http://127.0.0.1:${cdpPort}/json/list`)).json();
  const target = targets.find(t => t.type === 'page');
  assert(target && target.webSocketDebuggerUrl, 'no page target from chrome');
  page = new CDP(new WebSocket(target.webSocketDebuggerUrl));
  await new Promise((res, rej) => {
    page.ws.addEventListener('open', res, { once: true });
    page.ws.addEventListener('error', rej, { once: true });
  });
  await page.send('Runtime.enable');
  await page.send('Page.enable');
  await page.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false, screenWidth: 1280, screenHeight: 800 });
  await page.send('Page.navigate', { url: base + '/' });
  await waitFor(() => page.eval(`location.href.startsWith(${JSON.stringify(base)}) && document.readyState === 'complete'`), 15000, 'workbench load');

  const shot = async name => {
    const png = await page.send('Page.captureScreenshot', { format: 'png', fromSurface: true, captureBeyondViewport: false });
    const file = path.join(shotsDir, name + '.png');
    fs.writeFileSync(file, Buffer.from(png.data, 'base64'));
    evidence.screenshots.push(path.relative(root, file).replace(/\\/g, '/'));
    return file;
  };

  // Page-side helpers for filters / visibility.
  await page.eval(`(() => {
    const norm = v => String(v == null ? '' : v).toLowerCase();
    const isVisible = el => {
      if (!el) return false;
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      return r.width > 0 && r.height > 0 && cs.display !== 'none' && cs.visibility !== 'hidden';
    };
    const setSelect = (el, value) => {
      const opts = [...el.options];
      const t = opts.find(o => o.value === value) || opts.find(o => norm(o.value) === norm(value));
      if (!t) return { ok: false, reason: 'no option ' + value, options: opts.map(o => o.value) };
      el.value = t.value;
      el.dispatchEvent(new Event('change', { bubbles: true }));
      return { ok: true, value: t.value };
    };
    const setFilter = (sel, values) => {
      const el = document.querySelector(sel);
      if (!el) return { ok: false, reason: 'missing ' + sel };
      if (el.tagName === 'SELECT') {
        for (const v of values) {
          const r = setSelect(el, v);
          if (r.ok) return r;
        }
        return { ok: false, reason: 'no option in ' + JSON.stringify(values), options: [...el.options].map(o => o.value) };
      }
      if (el.tagName === 'INPUT') {
        if (el.type === 'checkbox' || el.type === 'radio') {
          el.checked = true;
          el.dispatchEvent(new Event('change', { bubbles: true }));
          return { ok: true, value: true };
        }
        for (const v of values) {
          el.value = v;
          el.dispatchEvent(new Event('input', { bubbles: true }));
          el.dispatchEvent(new Event('change', { bubbles: true }));
          if (v !== '' && v !== 'all') return { ok: true, value: v };
        }
        return { ok: true, value: el.value };
      }
      const pool = [el, ...el.querySelectorAll('button,input,label,[data-value],[data-filter-value],[data-layer],[data-status],[data-preview],[data-tag],[data-mode]')];
      for (const v of values) {
        const t = norm(v);
        const hit = pool.find(n => norm(n.value) === t || norm(n.dataset && (n.dataset.value || n.dataset.filterValue || n.dataset.layer || n.dataset.status || n.dataset.preview || n.dataset.tag || n.dataset.mode)) === t || (n.textContent && norm(n.textContent.trim()) === t));
        if (hit) {
          if (hit.tagName === 'INPUT') {
            if (hit.type === 'checkbox' || hit.type === 'radio') hit.checked = true;
            else hit.value = String(v);
            hit.dispatchEvent(new Event('change', { bubbles: true }));
          } else hit.click();
          return { ok: true, tag: hit.tagName, matched: v };
        }
      }
      return { ok: false, reason: 'no control matched ' + JSON.stringify(values), html: el.outerHTML.slice(0, 300) };
    };
    const resetFilter = sel => {
      const el = document.querySelector(sel);
      if (!el) return { ok: false, reason: 'missing ' + sel };
      if (el.tagName === 'SELECT') {
        const opts = [...el.options];
        const t = opts.find(o => norm(o.value) === '' || norm(o.value) === 'all' || /全部|all|不限/i.test(o.textContent || ''));
        if (!t) return { ok: false, reason: 'no reset option', options: opts.map(o => o.value + ':' + o.textContent.trim()) };
        el.value = t.value;
        el.dispatchEvent(new Event('change', { bubbles: true }));
        return { ok: true, value: t.value };
      }
      if (el.tagName === 'INPUT') {
        if (el.type === 'checkbox') {
          if (el.checked) { el.checked = false; el.dispatchEvent(new Event('change', { bubbles: true })); }
          return { ok: true };
        }
        el.value = '';
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
        return { ok: true, value: '' };
      }
      return setFilter(sel, ['', 'all', '全部']);
    };
    const visibleEntryIds = () => [...document.querySelectorAll('#entry-list [data-entry-id]')].filter(isVisible).map(el => el.dataset.entryId);
    window.__wbE2E = { isVisible, setFilter, resetFilter, visibleEntryIds };
  })()`);

  const nav = async route => {
    await page.eval(`(() => {
      const btn = document.querySelector('[data-route=${JSON.stringify(route)}]');
      if (!btn) throw new Error('missing nav route ' + ${JSON.stringify(route)});
      btn.click();
    })()`);
    await waitFor(() => page.eval(`(() => {
      const active = document.getElementById('view-${route}');
      if (!active) return false;
      const visible = !active.hidden && !active.classList.contains('hidden') && getComputedStyle(active).display !== 'none';
      if (!visible) return false;
      return ['overview', 'catalog', 'history', 'changelog'].filter(r => r !== ${JSON.stringify(route)}).every(r => {
        const v = document.getElementById('view-' + r);
        return !v || v.hidden || v.classList.contains('hidden') || getComputedStyle(v).display === 'none';
      });
    })()`), 8000, 'view-' + route);
  };

  const setInput = async (sel, value) => page.eval(`(() => {
    const el = document.querySelector(${JSON.stringify(sel)});
    if (!el) return { ok: false, reason: 'missing' };
    el.focus();
    el.value = ${JSON.stringify(value)};
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    return { ok: true, value: el.value };
  })()`);

  const detailShows = (id, name) => page.eval(`(() => {
    const d = document.getElementById('entry-detail');
    if (!d) return false;
    const r = d.getBoundingClientRect();
    if (!(r.width > 0 && r.height > 0) || getComputedStyle(d).display === 'none' || d.hidden || d.classList.contains('hidden')) return false;
    const txt = d.textContent || '';
    return txt.includes(${JSON.stringify(id)}) || txt.includes(${JSON.stringify(name)});
  })()`);

  const clickCardForEntry = id => page.eval(`(() => {
    const id = ${JSON.stringify(id)};
    const card = document.querySelector('#entry-list [data-entry-id="' + id + '"]');
    if (!card) return { ok: false, reason: 'no-card' };
    const det = card.closest('details');
    if (det && !det.open) det.open = true;
    let el = card.parentElement;
    for (let guard = 0; el && el.id !== 'entry-list' && guard < 6; guard++, el = el.parentElement) {
      if (!window.__wbE2E.isVisible(card)) {
        const toggles = [...el.querySelectorAll('button[aria-expanded="false"], [data-group-toggle], summary, .group-header')].filter(t => !t.contains(card));
        for (const t of toggles) { if (window.__wbE2E.isVisible(card)) break; t.click(); }
      }
    }
    card.scrollIntoView({ block: 'center' });
    const clickable = card.matches('button,a,[role="button"]') ? card : (card.querySelector('button,a,[role="button"]') || card);
    clickable.click();
    return { ok: true, tag: clickable.tagName };
  })()`);

  const selectEntry = async (id, name) => {
    await nav('catalog');
    const clicked = await clickCardForEntry(id);
    if (clicked && clicked.ok) {
      try {
        await waitFor(() => detailShows(id, name), 5000, 'card select ' + id);
        return 'card';
      } catch {}
    }
    await page.eval(`location.hash = '#/catalog?entry=' + encodeURIComponent(${JSON.stringify(id)})`);
    await waitFor(() => detailShows(id, name), 8000, 'hash select ' + id);
    return 'hash';
  };

  // Topbar / overview.
  const topbar = await waitFor(async () => {
    const v = await page.eval(`(() => {
      const t = id => (document.getElementById(id)?.textContent || '').trim();
      const view = document.getElementById('view-overview');
      const visible = !!(view && !view.hidden && !view.classList.contains('hidden') && getComputedStyle(view).display !== 'none');
      return { status: t('wb-status'), head: t('wb-head'), branch: t('wb-branch'), count: t('wb-entry-count'), updated: t('wb-last-updated'), summary: t('overview-summary'), overviewVisible: visible };
    })()`);
    if (!v.status || !v.head || !v.branch || !v.count || !v.updated || !v.summary || !v.overviewVisible) return null;
    if (!/clean/i.test(v.status)) return null;
    if (!v.count.includes(String(catalogPayload.entries.length))) return null;
    return v;
  }, 20000, 'topbar + overview');
  evidence.ui = { topbar, overview: null, catalog: null, history: null, changelog: null };
  evidence.ui.topbar = topbar;
  assert(!/outdated|error/i.test(topbar.status), 'topbar status should be clean: ' + topbar.status);
  assert(topbar.head.toLowerCase().includes(commit2.slice(0, 7).toLowerCase()), 'topbar head missing commit2 ' + commit2.slice(0, 7) + ': ' + topbar.head);
  assert(topbar.branch.length > 0, 'topbar branch empty');

  const overviewInfo = await page.eval(`(() => {
    const txt = id => (document.getElementById(id)?.textContent || '');
    const ids = ['overview-summary', 'overview-maps', 'overview-scripts', 'overview-coverage', 'overview-recent'];
    const exists = {};
    for (const id of ids) exists[id] = !!document.getElementById(id);
    return { summary: txt('overview-summary'), maps: txt('overview-maps'), scripts: txt('overview-scripts'), coverage: txt('overview-coverage'), recent: txt('overview-recent'), exists };
  })()`);
  for (const id of ['overview-summary', 'overview-maps', 'overview-scripts', 'overview-coverage', 'overview-recent']) {
    assert(overviewInfo.exists[id], 'missing overview hook #' + id);
    assert(overviewInfo[id.replace('overview-', '')].trim().length > 0, 'empty overview hook #' + id);
  }
  for (const m of overview.maps) assert(overviewInfo.maps.includes(m.id) || overviewInfo.maps.includes(m.name), 'overview maps missing ' + m.id + '/' + m.name);
  assert(overviewInfo.scripts.includes('build') && overviewInfo.scripts.includes('node build.mjs'), 'overview scripts missing build command');
  for (const layer of Object.keys(overview.snapshot.coverage)) {
    assert(overviewInfo.coverage.includes(String(overview.snapshot.coverage[layer])), 'overview coverage missing count for ' + layer + '=' + overview.snapshot.coverage[layer]);
  }
  const recentTokens = [overview.recentCommits[0]?.shortHash, overview.recentCommits[0]?.subject, overview.recentChangelog[0]?.title].filter(Boolean);
  assert(recentTokens.some(t => overviewInfo.recent.includes(t)), 'overview recent missing commit/changelog: tokens=' + JSON.stringify(recentTokens) + ' text=' + overviewInfo.recent.slice(0, 200));
  evidence.ui.overview = { summary: overviewInfo.summary.slice(0, 200), maps: overviewInfo.maps.slice(0, 200), scripts: overviewInfo.scripts.slice(0, 200), coverage: overviewInfo.coverage.slice(0, 200), recent: overviewInfo.recent.slice(0, 200) };
  await sleep(150);
  await shot('01-overview');

  // Optional theme toggle.
  const themeSel = await page.eval(`(() => {
    const explicit = document.querySelector('[data-theme-toggle], #theme-toggle, #wb-theme-toggle, #theme-btn, #theme-switch');
    const byLabel = [...document.querySelectorAll('button, [role="button"]')].find(el => /主题|theme/i.test((el.getAttribute('aria-label') || '') + ' ' + (el.getAttribute('title') || '')));
    const byText = [...document.querySelectorAll('button, [role="button"]')].find(el => /^(主题|明暗|切换主题|theme)$/i.test((el.textContent || '').trim()));
    const hit = explicit || byLabel || byText;
    if (!hit) return { found: false };
    const beforeTheme = localStorage.getItem('workbench.theme');
    const beforeData = document.documentElement.dataset.theme || '';
    hit.click();
    return { found: true, id: hit.id || null, text: (hit.textContent || '').trim().slice(0, 30), beforeTheme, beforeData };
  })()`);
  await sleep(200);
  if (themeSel.found) {
    const after = await page.eval(`({ stored: localStorage.getItem('workbench.theme'), dataTheme: document.documentElement.dataset.theme || '', cls: document.documentElement.className || '' })`);
    evidence.themeToggle = { ...themeSel, ...after };
    assert(after.stored !== null && after.stored !== undefined && after.stored !== '', 'theme toggle did not persist workbench.theme');
  } else {
    evidence.themeToggle = { found: false };
  }

  // Catalog detail entry choice: prefer live cosmetic entries.
  const liveEntries = catalogPayload.entries.filter(e => e.preview.mode === 'live');
  const liveCos = liveEntries.filter(e => e.layer === 'cosmetic');
  const liveCandidates = [];
  for (const id of ['cos.boost.boost_hellfire', 'cos.boost.boost_default']) {
    const e = liveEntries.find(x => x.id === id);
    if (e && !liveCandidates.includes(e)) liveCandidates.push(e);
  }
  for (const e of [...liveCos, ...liveEntries]) if (!liveCandidates.includes(e)) liveCandidates.push(e);
  assert(liveCandidates.length > 0, 'catalog has no live preview entries');
  const detailEntry = liveCandidates.find(e => e.layer === 'cosmetic') || liveCandidates[0];

  await nav('catalog');
  const hooks = await page.eval(`(() => {
    const ids = ['catalog-search', 'filter-layer', 'filter-tag', 'filter-status', 'filter-preview', 'filter-changed', 'entry-list', 'entry-detail'];
    const out = {};
    for (const id of ids) out[id] = !!document.getElementById(id);
    return out;
  })()`);
  for (const [id, ok] of Object.entries(hooks)) assert(ok, 'missing catalog hook #' + id);

  // Search + card click + detail.
  await setInput('#catalog-search', detailEntry.id);
  const searchPredicate = id => {
    const e = byId.get(id);
    if (!e) return false;
    const q = detailEntry.id.toLowerCase();
    return [e.id, e.name, e.en, e.trigger, e.sourceId || ''].some(v => String(v || '').toLowerCase().includes(q))
      || (e.tags || []).some(t => String(t).toLowerCase().includes(q));
  };
  const searchIds = await waitFor(async () => {
    const ids = await page.eval('window.__wbE2E.visibleEntryIds()');
    return ids.includes(detailEntry.id) && ids.every(searchPredicate) ? ids : null;
  }, 8000, 'catalog search');
  assert(searchIds.length >= 1, 'search result empty');
  const searchMode = await (async () => {
    const clicked = await clickCardForEntry(detailEntry.id);
    assert(clicked && clicked.ok, 'search card not clickable: ' + JSON.stringify(clicked));
    await waitFor(() => detailShows(detailEntry.id, detailEntry.name), 6000, 'detail after search click');
    return 'card';
  })();
  await setInput('#catalog-search', '');

  // Detail sections.
  const detailInfo = await page.eval(`(() => {
    const root = document.getElementById('entry-detail');
    const q = id => {
      const el = document.getElementById(id);
      return { exists: !!el, text: el ? (el.textContent || '') : '', visible: !!(el && el.getBoundingClientRect().width > 0 && el.getBoundingClientRect().height > 0) };
    };
    return { text: root ? (root.textContent || '') : '', params: q('detail-params'), source: q('detail-source'), quality: q('detail-quality'), history: q('detail-history'), preview: q('detail-preview') };
  })()`);
  for (const k of ['preview', 'params', 'source', 'quality', 'history']) assert(detailInfo[k].exists, 'missing #detail-' + k);
  const detailText = detailInfo.text;
  const probe = (s, n = 10) => String(s || '').trim().slice(0, Math.min(n, String(s || '').trim().length));
  assert(detailText.includes(detailEntry.name), 'detail missing name ' + detailEntry.id);
  assert(detailText.includes(detailEntry.en), 'detail missing en ' + detailEntry.id);
  assert(detailText.includes(probe(detailEntry.summary, 12)), 'detail missing summary for ' + detailEntry.id);
  assert(detailText.includes(probe(detailEntry.trigger, 12)), 'detail missing trigger for ' + detailEntry.id);
  assert(detailText.includes(detailEntry.status), 'detail missing status for ' + detailEntry.id);
  assert((detailEntry.tags || []).some(t => detailText.includes(t)), 'detail missing tags for ' + detailEntry.id);
  if (detailEntry.sourceId) assert(detailText.includes(detailEntry.sourceId), 'detail missing sourceId for ' + detailEntry.id);
  if (detailEntry.notes) assert(detailText.includes(probe(detailEntry.notes, 10)), 'detail missing notes for ' + detailEntry.id);

  assert(detailInfo.params.text.trim().length > 0, 'empty #detail-params for ' + detailEntry.id);
  const paramTokens = tokensFromParams(detailEntry.extracted.params);
  if (paramTokens.length) {
    assert(paramTokens.some(t => detailInfo.params.text.includes(t)), 'detail params missing expected tokens ' + JSON.stringify(paramTokens.slice(0, 6)) + '; text=' + detailInfo.params.text.slice(0, 250));
  }

  const detailSrc = detailEntry.extracted.sources[0];
  assert(detailInfo.source.text.includes(detailSrc.file), 'detail source missing file ' + detailSrc.file);
  const detailSrcRes = await getJson(base + '/api/source?file=' + encodeURIComponent(detailSrc.file) + '&start=' + detailSrc.startLine + '&end=' + detailSrc.endLine + '&rev=work');
  assert.equal(detailSrcRes.status, 200, 'detail source API status for ' + detailEntry.id);
  const detailSrcLines = String(detailSrcRes.json.text || '').split(/\r?\n/).map(s => s.trim()).filter(s => s.length >= 8);
  const srcProbe = detailSrcLines.find(s => s.length <= 120 && !s.startsWith('//') && !s.startsWith('/*')) || detailSrcLines[0] || '';
  if (srcProbe) {
    const already = await page.eval(`(document.getElementById('detail-source')?.textContent || '').includes(${JSON.stringify(srcProbe)})`);
    if (!already) {
      await page.eval(`(() => {
        const s = document.getElementById('detail-source');
        if (!s) return;
        const cands = [...s.querySelectorAll('button, summary, [role="button"], a, [data-action], .source-toggle')];
        const hit = cands.find(b => /展开|查看|加载|显示|源码|source|show|expand/i.test((b.textContent || '') + ' ' + (b.getAttribute('aria-label') || '') + ' ' + (b.getAttribute('data-action') || ''))) || cands[0];
        if (hit) hit.click();
      })()`);
      await waitFor(() => page.eval(`(document.getElementById('detail-source')?.textContent || '').includes(${JSON.stringify(srcProbe)})`), 8000, 'detail source excerpt');
    }
  }

  const qualityText = detailInfo.quality.text;
  for (const k of ['ultra', 'high', 'fast']) {
    const note = detailEntry.qualityNotes[k];
    assert(qualityText.toLowerCase().includes(k), 'detail quality missing label ' + k + ' for ' + detailEntry.id);
    assert(qualityText.includes(note.trim().slice(0, Math.min(8, note.trim().length))), 'detail quality missing note text ' + k + ' for ' + detailEntry.id);
  }
  evidence.ui.catalog = {
    detailEntry: detailEntry.id,
    searchIds,
    selectionMode: searchMode,
    paramsPreview: detailInfo.params.text.slice(0, 200),
    qualityPreview: qualityText.slice(0, 200),
    sourceFile: detailSrc.file,
    sourceProbe: srcProbe.slice(0, 80),
  };
  await sleep(120);
  await shot('02-catalog-detail');

  // Filters: reset, layer, status, preview, tag (best-effort), changed control exists.
  const resetAllFilters = async () => {
    for (const sel of ['#filter-layer', '#filter-tag', '#filter-status', '#filter-preview']) {
      const r = await page.eval(`window.__wbE2E.resetFilter(${JSON.stringify(sel)})`);
      assert(r && r.ok, 'reset filter ' + sel + ' failed: ' + JSON.stringify(r));
    }
    const r = await page.eval(`(() => {
      const el = document.getElementById('filter-changed');
      if (!el) return { ok: false, reason: 'missing' };
      if (el.type === 'checkbox') {
        if (el.checked) { el.checked = false; el.dispatchEvent(new Event('change', { bubbles: true })); }
        return { ok: true };
      }
      if (el.tagName === 'SELECT') {
        const o = [...el.options].find(x => x.value === '' || x.value === 'all');
        if (o) { el.value = o.value; el.dispatchEvent(new Event('change', { bubbles: true })); return { ok: true }; }
      }
      return { ok: false, tag: el.tagName, html: el.outerHTML.slice(0, 200) };
    })()`);
    assert(r && r.ok, 'reset filter-changed failed: ' + JSON.stringify(r));
    await sleep(80);
  };
  await resetAllFilters();
  const waitIds = (pred, label, ms = 8000) => waitFor(async () => {
    const ids = await page.eval('window.__wbE2E.visibleEntryIds()');
    return ids.length > 0 && pred(ids) ? ids : null;
  }, ms, label);

  assert((await page.eval(`window.__wbE2E.setFilter('#filter-layer', ['cosmetic'])`)).ok, 'set layer filter failed');
  const layerIds = await waitIds(ids => ids.every(id => byId.get(id)?.layer === 'cosmetic'), 'layer filter cosmetic');
  assert(layerIds.some(id => byId.get(id)?.status !== 'deprecated'), 'layer filter shows no active cosmetic entry');

  assert((await page.eval(`window.__wbE2E.setFilter('#filter-status', ['active'])`)).ok, 'set status filter failed');
  const statusIds = await waitIds(ids => ids.every(id => byId.get(id)?.layer === 'cosmetic' && byId.get(id)?.status === 'active'), 'status filter active + cosmetic');

  await resetAllFilters();
  assert((await page.eval(`window.__wbE2E.setFilter('#filter-preview', ['image-only'])`)).ok, 'set preview filter failed');
  const imageOnlyEntries = catalogPayload.entries.filter(e => e.preview.mode === 'image-only');
  assert.equal(imageOnlyEntries.length, 0, 'catalog must contain zero image-only entries');
  const imageOnlyEntry = null;
  await sleep(80);

  // Tag filter: required control; exercise when possible.
  let tagCheck = null;
  const tagCandidates = [];
  for (const e of catalogPayload.entries) for (const t of e.tags || []) if (!tagCandidates.includes(t)) tagCandidates.push(t);
  await resetAllFilters();
  for (const tag of tagCandidates.slice(0, 3)) {
    const setRes = await page.eval(`window.__wbE2E.setFilter('#filter-tag', [${JSON.stringify(tag)}])`);
    if (!setRes || !setRes.ok) { tagCheck = { tag, skipped: setRes }; await resetAllFilters(); continue; }
    try {
      const ids = await waitIds(list => list.every(id => (byId.get(id)?.tags || []).includes(tag)), 'tag filter ' + tag, 4000);
      tagCheck = { tag, ok: true, count: ids.length };
    } catch (e) {
      tagCheck = { tag, ok: false, error: e.message };
    }
    await resetAllFilters();
    break;
  }
  evidence.ui.catalog.filters = { layerCount: layerIds.length, statusActiveCount: statusIds.length, previewImageOnlyCount: imageOnlyEntries.length, tagCheck };

  // History view / A-B diff.
  await nav('history');
  await waitFor(() => page.eval(`(() => {
    const a = document.getElementById('diff-a'), b = document.getElementById('diff-b');
    if (!a || !b || a.options.length < 2 || b.options.length < 2) return false;
    const sum = document.getElementById('diff-summary');
    const list = document.getElementById('diff-list');
    const txt = list ? list.textContent : '';
    return !!(sum && sum.textContent.trim().length > 0 && txt && (txt.includes(${JSON.stringify(targetEntryId)}) || txt.includes(${JSON.stringify(targetEntry.name)})));
  })()`), 15000, 'history default diff');

  const diffControls = await page.eval(`(() => {
    const optVals = sel => [...document.querySelector(sel).options].map(o => ({ value: o.value, text: (o.textContent || '').trim() }));
    return {
      a: optVals('#diff-a'), b: optVals('#diff-b'),
      av: document.getElementById('diff-a').value, bv: document.getElementById('diff-b').value,
      timeline: [...document.querySelectorAll('#history-timeline .history-node')].map(n => n.dataset.rev || ''),
      summary: (document.getElementById('diff-summary')?.textContent || '').trim(),
      list: (document.getElementById('diff-list')?.textContent || '').trim(),
    };
  })()`);
  assert(diffControls.timeline.length >= 2, 'history timeline nodes <2: ' + JSON.stringify(diffControls.timeline));
  assert(diffControls.av && diffControls.bv, 'diff selects empty');
  assert.equal(diffControls.bv, 'work', 'default diff B should be work, got ' + diffControls.bv);
  const optValFor = (options, full) => options.map(o => o.value).find(v => v === full || v === full.slice(0, 7) || (v.length >= 4 && full.startsWith(v))) || null;
  const av1 = optValFor(diffControls.a, commit1);
  const bv2 = optValFor(diffControls.b, commit2);
  assert(av1, 'diff-a options missing commit1: ' + JSON.stringify(diffControls.a.map(o => o.value)));
  assert(bv2, 'diff-b options missing commit2: ' + JSON.stringify(diffControls.b.map(o => o.value)));
  assert(diffControls.b.some(o => o.value === 'work') && diffControls.a.some(o => o.value === 'work'), 'diff selects missing work option');
  assert(diffControls.list.includes(targetEntryId) || diffControls.list.includes(targetEntry.name), 'default diff list missing modified entry ' + targetEntryId);
  assert(diffControls.summary.length > 0, 'diff summary empty');

  // Explicit A/B selection commit1 -> commit2.
  await page.eval(`(() => {
    const a = document.getElementById('diff-a'), b = document.getElementById('diff-b');
    a.value = ${JSON.stringify(av1)}; a.dispatchEvent(new Event('change', { bubbles: true }));
    b.value = ${JSON.stringify(bv2)}; b.dispatchEvent(new Event('change', { bubbles: true }));
  })()`);
  await waitFor(() => page.eval(`(() => {
    const a = document.getElementById('diff-a'), b = document.getElementById('diff-b');
    const list = document.getElementById('diff-list');
    const txt = list ? list.textContent : '';
    return a.value === ${JSON.stringify(av1)} && b.value === ${JSON.stringify(bv2)} && !!(txt && txt.trim().length > 0 && (txt.includes(${JSON.stringify(targetEntryId)}) || txt.includes(${JSON.stringify(targetEntry.name)})));
  })()`), 20000, 'diff explicit A/B');

  // Click modified entry -> field-level + line diff.
  const diffClick = await page.eval(`(() => {
    const list = document.getElementById('diff-list');
    const id = ${JSON.stringify(targetEntryId)};
    const name = ${JSON.stringify(targetEntry.name)};
    let el = null;
    for (const sel of ['[data-entry-id="' + id + '"]', '[data-diff-id="' + id + '"]', '[data-id="' + id + '"]', '[data-entry="' + id + '"]']) {
      el = list.querySelector(sel);
      if (el) break;
    }
    if (!el) {
      const all = [...list.querySelectorAll('button,a,li,details,summary,[role="button"],.diff-item,.diff-entry,.diff-row')];
      el = all.find(n => (n.textContent || '').includes(id)) || all.find(n => (n.textContent || '').includes(name));
    }
    if (!el) return { ok: false, html: list.innerHTML.slice(0, 400) };
    const clickable = el.matches('button,a,summary,[role="button"]') ? el : (el.querySelector('button,a,summary,[role="button"]') || el);
    clickable.click();
    return { ok: true, tag: clickable.tagName };
  })()`);
  assert(diffClick.ok, 'diff list entry not clickable: ' + JSON.stringify(diffClick));
  const diffDetailText = await waitFor(async () => {
    const t = await page.eval(`(document.getElementById('diff-detail')?.textContent || '')`);
    if (!t.includes(summaryMarker) || !t.includes(textTweak.marker)) return null;
    return t;
  }, 8000, 'diff detail field + line diff');
  assert(diffDetailText.includes(summaryMarker), 'diff detail missing summary field change');
  assert(diffDetailText.includes(textTweak.marker), 'diff detail missing line diff inserted marker');

  // Thumbnails or placeholders.
  await page.eval(`(() => { const a = document.getElementById('diff-shot-a'); if (a) a.scrollIntoView({ block: 'center' }); })()`);
  await sleep(250);
  const inspectShotsExpr = `(() => {
    const insp = id => {
      const el = document.getElementById(id);
      if (!el) return null;
      const img = el.querySelector('img');
      const r = el.getBoundingClientRect();
      return {
        exists: true,
        visible: r.width > 0 && r.height > 0 && getComputedStyle(el).display !== 'none',
        htmlLength: el.innerHTML.trim().length,
        text: (el.textContent || '').trim().slice(0, 120),
        hasImg: !!img,
        imgSrc: img ? (img.getAttribute('src') || '') : null,
        imgLoaded: img ? (img.complete && img.naturalWidth > 0) : null,
      };
    };
    return {
      a: insp('diff-shot-a'), b: insp('diff-shot-b'),
      workingNote: document.getElementById('diff-working-note') ? (document.getElementById('diff-working-note').textContent || '').trim() : null,
      hasWorkingNote: !!document.getElementById('diff-working-note'),
    };
  })()`;
  let shotInfo = await page.eval(inspectShotsExpr);
  if ((shotInfo.a && shotInfo.a.hasImg && !shotInfo.a.imgLoaded) || (shotInfo.b && shotInfo.b.hasImg && !shotInfo.b.imgLoaded)) {
    await waitFor(async () => {
      shotInfo = await page.eval(inspectShotsExpr);
      return !(shotInfo.a && shotInfo.a.hasImg && !shotInfo.a.imgLoaded) && !(shotInfo.b && shotInfo.b.hasImg && !shotInfo.b.imgLoaded);
    }, 3000, 'diff thumbnails load').catch(() => {});
  }
  assert(shotInfo.a && shotInfo.b, 'missing #diff-shot-a/#diff-shot-b');
  assert(shotInfo.hasWorkingNote, 'missing #diff-working-note');
  for (const [side, info] of [['a', shotInfo.a], ['b', shotInfo.b]]) {
    assert(info.visible, 'diff-shot-' + side + ' not visible');
    const ok = (info.hasImg && info.imgLoaded) || (!info.hasImg && info.htmlLength > 0) || (info.text.length > 0);
    assert(ok, 'diff-shot-' + side + ' has neither loaded img nor placeholder: ' + JSON.stringify(info));
  }
  evidence.ui.history = {
    timeline: diffControls.timeline,
    defaultA: diffControls.av, defaultB: diffControls.bv,
    explicitA: av1, explicitB: bv2,
    summary: diffControls.summary.slice(0, 250),
    diffDetail: diffDetailText.slice(0, 500),
    shots: { a: shotInfo.a, b: shotInfo.b }, workingNote: shotInfo.workingNote,
  };
  await sleep(150);
  await shot('03-history-diff');

  // Changelog view + entry link navigation.
  await nav('changelog');
  await waitFor(() => page.eval(`document.querySelectorAll('#changelog-list .changelog-entry').length >= 1`), 8000, 'changelog list');
  const changelogUi = await page.eval(`(() => {
    const entries = [...document.querySelectorAll('#changelog-list .changelog-entry')];
    const links = [...document.querySelectorAll('#changelog-list a[data-entry-link]')].map(a => ({ id: a.dataset.entryLink || '', text: (a.textContent || '').trim() }));
    return { count: entries.length, firstText: (entries[0]?.textContent || '').trim().slice(0, 300), links };
  })()`);
  assert(changelogUi.count >= 1, 'changelog entries not rendered');
  const linkTarget = changelogUi.links.find(l => byId.has(l.id) && changelogIds.has(l.id)) || changelogUi.links.find(l => byId.has(l.id));
  assert(linkTarget, 'no entry link in changelog UI; links=' + JSON.stringify(changelogUi.links.slice(0, 8)));
  const linkEntry = byId.get(linkTarget.id);
  await sleep(120);
  await shot('04-changelog');
  const clickedLink = await page.eval(`(() => {
    const a = [...document.querySelectorAll('#changelog-list a[data-entry-link]')].find(x => (x.dataset.entryLink || '') === ${JSON.stringify(linkTarget.id)});
    if (!a) return false;
    a.click();
    return true;
  })()`);
  assert(clickedLink, 'changelog link not found to click');
  await waitFor(async () => {
    const active = await page.eval(`(() => { const v = document.getElementById('view-catalog'); return !!(v && !v.hidden && !v.classList.contains('hidden') && getComputedStyle(v).display !== 'none'); })()`);
    return active && await detailShows(linkTarget.id, linkEntry.name);
  }, 8000, 'changelog link navigation');
  const linkHash = await page.eval('location.hash');
  assert(/\/catalog/.test(linkHash) && /entry=/.test(linkHash), 'changelog link did not update hash: ' + linkHash);
  evidence.ui.changelog = { count: changelogUi.count, linkTarget: linkTarget.id, hash: linkHash, firstText: changelogUi.firstText.slice(0, 200) };

  // Image-only fallback is intentionally absent: every catalog entry is live.
  assert.equal(imageOnlyEntry, null, 'image-only entry should not exist');
  evidence.imageOnly = null;

  // Live recipe entry: pick preferred boost cosmetic, verify recipe ran inside iframe.
  const liveAttempts = [];
  evidence.live = { candidates: liveCandidates.slice(0, 5).map(e => e.id), attempts: liveAttempts };
  let liveSuccess = null;

  for (let attemptIndex = 0; attemptIndex < liveCandidates.length && attemptIndex < 5 && !liveSuccess; attemptIndex++) {
    const entry = liveCandidates[attemptIndex];
    const steps = entry.preview.steps || [];
    const attempt = { id: entry.id, layer: entry.layer, ok: false, steps: steps.map(s => s.op) };
    liveAttempts.push(attempt);
    try {
      const prevStatus = await page.eval(`(document.getElementById('preview-status')?.textContent || '').trim()`);
      attempt.selection = await selectEntry(entry.id, entry.name);
      await sleep(200);
      if (attemptIndex > 0 && prevStatus) {
        await waitFor(async () => {
          const st = await page.eval(`(() => {
            const s = document.getElementById('preview-status');
            const f = document.getElementById('preview-frame');
            const txt = s ? (s.textContent || '').trim() : '';
            const boot = !!(f && f.contentWindow && f.contentWindow.__game && f.contentWindow.__game.G && f.contentWindow.__game.G.state);
            return { txt, boot };
          })()`);
          return st.boot && st.txt !== prevStatus;
        }, 3000, 'preview status reset for ' + entry.id).catch(() => {});
      }
      await waitFor(async () => {
        const st = await page.eval(`(() => {
          const s = document.getElementById('preview-status');
          const f = document.getElementById('preview-frame');
          const txt = s ? (s.textContent || '').trim() : '';
          const cls = s ? String(s.className || '') : '';
          const data = s ? String((s.dataset && (s.dataset.status || s.dataset.state)) || '') : '';
          const boot = !!(f && f.contentWindow && f.contentWindow.__game && f.contentWindow.__game.G && f.contentWindow.__game.G.state);
          return { boot, txt, cls, data };
        })()`);
        return st.boot || isErrorStatus(st.txt, st.cls, st.data);
      }, 15000, 'iframe boot/error for ' + entry.id);

      const expectedFx = steps.filter(s => s.op === 'setFx');
      const expectedPlayer = steps.filter(s => s.op === 'setPlayer');
      const minDuration = steps.reduce((sum, s) => sum + (s.op === 'wait' ? (Number(s.ms) || 0) : s.op === 'keys' ? (Number(s.holdMs) || 0) : 0), 0) + 500;
      const obs = {
        maxParts: 0, markers: { boost: false, aura: false, attack: false },
        fx: {}, player: {}, lightning: [], qualities: new Set(), states: new Set(), maps: new Set(),
        unlocked: new Set(), equipments: [], drawer: false, minZ: Infinity, maxZ: -Infinity,
      };
      let initialSnap = null;
      const absorb = cur => {
        if (!cur || !cur.boot) return;
        if (!initialSnap) initialSnap = cur;
        if (typeof cur.parts === 'number') obs.maxParts = Math.max(obs.maxParts, cur.parts);
        if (cur.markerBoost) obs.markers.boost = true;
        if (cur.markerAura) obs.markers.aura = true;
        if (cur.markerAttack) obs.markers.attack = true;
        if (cur.state) obs.states.add(cur.state);
        if (cur.quality) obs.qualities.add(cur.quality);
        if (cur.mapId) obs.maps.add(cur.mapId);
        if (cur.drawerVisible) obs.drawer = true;
        if (typeof cur.z === 'number') { obs.minZ = Math.min(obs.minZ, cur.z); obs.maxZ = Math.max(obs.maxZ, cur.z); }
        if (cur.equipped) obs.equipments.push({ ...cur.equipped });
        if (cur.unlockedIds) for (const k of Object.keys(cur.unlockedIds)) obs.unlocked.add(k);
        if (cur.fx && typeof cur.fx.lightning === 'number') obs.lightning.push(cur.fx.lightning);
        for (const s of expectedFx) {
          if (!obs.fx[s.key]) obs.fx[s.key] = [];
          if (cur.fx && typeof cur.fx[s.key] === 'number') obs.fx[s.key].push(cur.fx[s.key]);
        }
        for (const s of expectedPlayer) {
          if (!obs.player[s.key]) obs.player[s.key] = [];
          if (cur.player && typeof cur.player[s.key] === 'number') obs.player[s.key].push(cur.player[s.key]);
        }
      };
      const stableProof = cur => {
        if (!cur || !cur.boot) return false;
        const eq = steps.filter(s => s.op === 'equip');
        const un = steps.filter(s => s.op === 'unlockAch');
        const q = steps.filter(s => s.op === 'setQuality');
        const ws = steps.filter(s => s.op === 'waitState');
        for (const s of eq) { const e = cur.effective || cur.equipped || {}; if (e[s.slot] !== s.id) return false; }
        for (const s of un) if (!(cur.unlockedIds && cur.unlockedIds[s.id])) return false;
        for (const s of q) if (cur.quality !== s.id) return false;
        for (const s of ws) if (cur.state !== s.state) return false;
        return eq.length + un.length + q.length + ws.length > 0;
      };

      const loopStart = Date.now();
      let ready = false;
      let last = null;
      const timeoutMs = 32000;
      while (Date.now() - loopStart < timeoutMs) {
        const cur = await page.eval(LIVE_POLL_EXPR);
        last = cur;
        if (cur.loopErr) throw new Error('iframe __loopErr: ' + cur.loopErr);
        absorb(cur);
        if (isErrorStatus(cur.statusText, cur.statusClass, cur.statusData)) {
          throw new Error('preview status error: text=' + JSON.stringify(cur.statusText) + ' class=' + cur.statusClass + ' data=' + cur.statusData);
        }
        const readyByStatus = isReadyStatus(cur.statusText, cur.statusClass, cur.statusData);
        const statusBusy = /(loading|running|starting|pending|executing|waiting|加载中|运行中|执行中|等待中|正在|准备中)/i.test(cur.statusText || '');
        const fallbackReady = !statusBusy && Date.now() - loopStart >= minDuration && stableProof(cur);
        if (cur.boot && (readyByStatus || fallbackReady)) {
          ready = true;
          await sleep(120);
          last = await page.eval(LIVE_POLL_EXPR);
          if (last.loopErr) throw new Error('iframe __loopErr after ready: ' + last.loopErr);
          absorb(last);
          break;
        }
        await sleep(60);
      }
      if (!ready) {
        throw new Error('preview not ready in ' + timeoutMs + 'ms: status=' + JSON.stringify(last?.statusText) + ' class=' + last?.statusClass + ' data=' + last?.statusData + ' state=' + last?.state);
      }
      const final = last;
      const proof = [];
      const failures = [];
      for (const s of steps.filter(x => x.op === 'equip')) {
        const eq = final.equipped || {};
        const eff = final.effective || {};
        const seen = obs.equipments.map(x => x[s.slot]);
        if (eq[s.slot] === s.id || eff[s.slot] === s.id || seen.includes(s.id)) proof.push('equip:' + s.slot + '=' + s.id);
        else failures.push('equip ' + s.slot + '=' + s.id + ' not applied (equipped=' + JSON.stringify(eq) + ', effective=' + JSON.stringify(eff) + ', seen=' + JSON.stringify(seen) + ')');
      }
      for (const s of steps.filter(x => x.op === 'unlockAch')) {
        const ok = (final.unlockedIds && final.unlockedIds[s.id]) || obs.unlocked.has(s.id);
        if (ok) proof.push('unlockAch:' + s.id); else failures.push('unlockAch ' + s.id + ' not unlocked');
      }
      for (const s of steps.filter(x => x.op === 'setQuality')) {
        if (final.quality === s.id || obs.qualities.has(s.id)) proof.push('quality:' + s.id);
        else failures.push('setQuality ' + s.id + ' not observed (final=' + final.quality + ', seen=' + JSON.stringify([...obs.qualities]) + ')');
      }
      const waitStates = steps.filter(x => x.op === 'waitState');
      for (const s of waitStates) {
        if (final.state === s.state || obs.states.has(s.state)) proof.push('state:' + s.state);
        else failures.push('waitState ' + s.state + ' not reached (final=' + final.state + ', seen=' + JSON.stringify([...obs.states]) + ')');
      }
      if (steps.some(x => x.op === 'start' || x.op === 'skipCountdown') && waitStates.length === 0) {
        const seenState = ['countdown', 'race', 'finish', 'results'].some(st => obs.states.has(st) || final.state === st);
        if (seenState) proof.push('start:state=' + final.state);
        else failures.push('start/skipCountdown did not leave title (final=' + final.state + ', seen=' + JSON.stringify([...obs.states]) + ')');
      }
      if (steps.some(x => x.op === 'warp')) {
        const moved = (initialSnap && typeof initialSnap.z === 'number' && final.z !== undefined && final.z !== initialSnap.z) || obs.minZ !== obs.maxZ;
        if (moved) proof.push('warp:z=' + final.z);
        else failures.push('warp did not change z (initial=' + (initialSnap && initialSnap.z) + ', final=' + final.z + ')');
      }
      for (const s of expectedFx) {
        const arr = obs.fx[s.key] || [];
        const initVal = initialSnap && initialSnap.fx ? initialSnap.fx[s.key] : undefined;
        const finalVal = final.fx ? final.fx[s.key] : undefined;
        const tol = Math.max(1e-3, Math.abs(s.value) * 0.35);
        const near = arr.some(v => typeof v === 'number' && Math.abs(v - s.value) <= tol);
        const changed = arr.some(v => typeof v === 'number' && (typeof initVal !== 'number' || Math.abs(v - initVal) > 1e-6));
        const finalNear = typeof finalVal === 'number' && Math.abs(finalVal - s.value) <= tol;
        if (near || changed || finalNear) proof.push('setFx:' + s.key + '=' + s.value);
        else failures.push('setFx ' + s.key + '=' + s.value + ' not observed (seen=' + JSON.stringify(arr) + ', initial=' + initVal + ', final=' + finalVal + ')');
      }
      for (const s of expectedPlayer) {
        const arr = obs.player[s.key] || [];
        const initVal = initialSnap && initialSnap.player ? initialSnap.player[s.key] : undefined;
        const finalVal = final.player ? final.player[s.key] : undefined;
        const tol = Math.max(1e-2, Math.abs(s.value) * 0.35);
        const near = arr.some(v => typeof v === 'number' && Math.abs(v - s.value) <= tol);
        const changed = arr.some(v => typeof v === 'number' && (typeof initVal !== 'number' || Math.abs(v - initVal) > 1e-3));
        const finalNear = typeof finalVal === 'number' && Math.abs(finalVal - s.value) <= tol;
        if (near || changed || finalNear) proof.push('setPlayer:' + s.key + '=' + s.value);
        else failures.push('setPlayer ' + s.key + '=' + s.value + ' not observed (seen=' + JSON.stringify(arr) + ', initial=' + initVal + ', final=' + finalVal + ')');
      }
      for (const s of steps.filter(x => x.op === 'previewRiderFx')) {
        if (s.kind === 'boost' && obs.markers.boost) proof.push('previewRiderFx:boost');
        else if (s.kind === 'aura' && obs.markers.aura) proof.push('previewRiderFx:aura');
        else if (s.kind === 'weapon' && obs.markers.attack) proof.push('previewRiderFx:weapon');
        else if (s.kind === 'combat' && (obs.maxParts > ((initialSnap && initialSnap.parts) || 0) + 1 || obs.markers.attack)) proof.push('previewRiderFx:combat');
        else failures.push('previewRiderFx ' + s.kind + ' not observed (markers=' + JSON.stringify(obs.markers) + ', parts=' + (initialSnap && initialSnap.parts) + '->' + obs.maxParts + ')');
      }
      const initialParts = (initialSnap && initialSnap.parts) || 0;
      if (obs.maxParts > initialParts + 2) proof.push('particles:' + initialParts + '->' + obs.maxParts);
      if (steps.some(x => x.op === 'lightning')) {
        if (obs.lightning.some(v => v > 0) || (final.fx && final.fx.lightning > 0)) proof.push('lightning');
        else failures.push('lightning not observed in G.fx.lightning');
      }
      const wardrobeSteps = steps.filter(x => x.op === 'openWardrobe' || x.op === 'closeWardrobe');
      const lastWardrobe = wardrobeSteps[wardrobeSteps.length - 1];
      if (lastWardrobe) {
        if (lastWardrobe.op === 'openWardrobe') {
          if (final.drawerVisible || obs.drawer) proof.push('openWardrobe:visible');
          else failures.push('openWardrobe drawer not visible');
        } else {
          if (!final.drawerVisible) proof.push('closeWardrobe:hidden');
          else failures.push('closeWardrobe drawer still visible');
        }
        if (steps.some(x => x.op === 'openWardrobe') && obs.drawer) proof.push('openWardrobe:observed');
      }
      if (steps.some(x => x.op === 'results')) {
        if (final.state === 'results' || obs.states.has('results')) proof.push('results');
        else failures.push('results not reached (final=' + final.state + ')');
      }
      if (steps.some(x => x.op === 'finishNow')) {
        if (final.state === 'finish' || final.state === 'results' || obs.states.has('finish') || obs.states.has('results')) proof.push('finishNow');
        else failures.push('finishNow not reached (final=' + final.state + ')');
      }
      if (steps.some(x => x.op === 'keys')) {
        const mapCycled = obs.maps.size > 1 || (initialSnap && initialSnap.mapId && final.mapId && final.mapId !== initialSnap.mapId);
        if (mapCycled) proof.push('keys:map=' + final.mapId);
      }
      if (final.placeholder) failures.push('live preview shows visible placeholder');
      let srcPath = '';
      try { srcPath = decodeURIComponent(new URL(final.frameSrc || '', base).pathname); } catch { failures.push('bad iframe src ' + final.frameSrc); }
      if (srcPath && srcPath !== '/game/Road Rash.html' && srcPath !== '/game/') failures.push('unexpected iframe src path ' + srcPath + ' (' + final.frameSrc + ')');
      const proofSet = [...new Set(proof)];
      if (failures.length) throw new Error('recipe verification failed: ' + failures.join('; '));
      if (!proofSet.length) throw new Error('recipe produced no observable game-state change (status=' + JSON.stringify(final.statusText) + ', state=' + final.state + ', parts=' + initialParts + '->' + obs.maxParts + ')');

      Object.assign(attempt, {
        ok: true,
        proof: proofSet,
        statusText: final.statusText,
        statusClass: final.statusClass,
        frameSrc: final.frameSrc,
        state: final.state,
        quality: final.quality,
        equipped: final.equipped,
        parts: { initial: initialParts, max: obs.maxParts },
        markers: obs.markers,
        states: [...obs.states],
        unlockCount: obs.unlocked.size,
        iframeLoopErr: final.loopErr || null,
      });
      liveSuccess = { entry, attempt, final, obs };
      await page.eval(`document.getElementById('detail-preview')?.scrollIntoView({ block: 'start' })`);
      await sleep(150);
      await shot('06-live-preview');
    } catch (e) {
      attempt.error = e.message || String(e);
      attempt.statusText = await page.eval(`(document.getElementById('preview-status')?.textContent || '').trim()`).catch(() => '');
      attempt.iframeLoopErr = await page.eval(`(() => { const f = document.getElementById('preview-frame'); return (f && f.contentWindow && f.contentWindow.__loopErr) || null; })()`).catch(() => null);
    }
  }
  assert(liveSuccess, 'live preview verification failed for all candidates: ' + liveAttempts.map(a => a.id + ' -> ' + a.error).join(' | '));

  // Preview controls exist on the live detail.
  const previewControls = await page.eval(`(() => {
    const ids = ['preview-frame', 'preview-run', 'preview-reset', 'preview-open', 'preview-status', 'preview-bg', 'preview-loop', 'preview-play', 'preview-sound', 'preview-click-layer', 'preview-stage-summary', 'preview-fallback-badge', 'preview-plate-preset', 'preview-bg-style', 'preview-post-mode'];
    const out = {};
    for (const id of ids) out[id] = !!document.getElementById(id);
    return out;
  })()`);
  for (const [id, ok] of Object.entries(previewControls)) assert(ok, 'live detail missing hook #' + id);

  // --- Stage isolation, controls, loop/click retrigger, seamless background, sound & fallback ---
  const liveStage = liveSuccess.entry.preview.stage;
  const livePlate = liveSuccess.entry.preview.plate;
  assert(livePlate && Array.isArray(livePlate.presets), 'live entry preview.plate missing for stage test: ' + liveSuccess.entry.id);
  const readPreviewUi = () => page.eval(`(() => {
    const status = document.getElementById('preview-status');
    const frame = document.getElementById('preview-frame');
    const win = frame && frame.contentWindow;
    const game = win && win.__game;
    let engineState = null;
    try { engineState = game && typeof game.previewStageState === 'function' ? game.previewStageState() : null; } catch (e) { engineState = { error: String(e) }; }
    const bg = document.getElementById('preview-bg');
    const loop = document.getElementById('preview-loop');
    const sound = document.getElementById('preview-sound');
    const play = document.getElementById('preview-play');
    const badge = document.getElementById('preview-fallback-badge');
    const note = document.getElementById('preview-note');
    const click = document.getElementById('preview-click-layer');
    const wrap = document.getElementById('preview-frame-wrap');
    const plateSel = document.getElementById('preview-plate-preset');
    const styleSel = document.getElementById('preview-bg-style');
    const postSel = document.getElementById('preview-post-mode');
    const optVals = el => el ? [...el.options].map(o => o.value) : [];
    const selInfo = el => el ? { value: el.value, disabled: !!el.disabled, options: optVals(el) } : null;
    const html = win && win.document ? win.document.documentElement : null;
    const eng = engineState && !engineState.error ? engineState : null;
    return {
      statusText: (status?.textContent || '').trim(),
      statusState: status?.dataset.state || '',
      stage: status?.dataset.stage || '',
      fallback: status?.dataset.fallback || '',
      paused: status?.dataset.paused || '',
      iterations: Number(status?.dataset.iterations || 0),
      statusPlate: status?.dataset.plate || '',
      statusStyle: status?.dataset.style || '',
      statusPostMode: status?.dataset.postMode || '',
      statusSimFrozen: status?.dataset.simFrozen || '',
      bgChecked: !!bg?.checked, loopChecked: !!loop?.checked, soundChecked: !!sound?.checked,
      plateSelect: selInfo(plateSel), bgStyleSelect: selInfo(styleSel), postModeSelect: selInfo(postSel),
      playText: (play?.textContent || '').trim(),
      badgeHidden: !!badge?.classList.contains('hidden'),
      badgeText: (badge?.textContent || '').trim(),
      noteText: (note?.textContent || '').trim(),
      clickVisible: !!(click && !click.classList.contains('hidden') && click.getBoundingClientRect().width > 0),
      wrapVisible: !!(wrap && !wrap.classList.contains('hidden') && wrap.getBoundingClientRect().width > 0),
      overlayVisible: !!((() => { const fb = document.getElementById('preview-fallback'); return fb && !fb.classList.contains('hidden') && fb.getBoundingClientRect().width > 0; })()),
      errorText: (document.getElementById('preview-fallback')?.textContent || '').trim(),
      muted: !!(game && game.AUDIO && game.AUDIO.muted),
      engine: engineState,
      plateId: eng ? (eng.plateId || '') : '',
      plateUrl: eng ? (eng.plateUrl || '') : '',
      plateStyle: eng ? (eng.plateStyle || '') : '',
      plateStyleEffective: eng ? (eng.plateStyleEffective || '') : '',
      plateLoaded: !!(eng && eng.plateLoaded), plateError: eng ? (eng.plateError || '') : '',
      postMode: eng ? (eng.postMode || '') : '', pulse: eng ? eng.pulse : null,
      compare: !!(eng && eng.compare), simFrozen: !!(eng && eng.simFrozen),
      isolated: !!(eng && eng.isolated), background: !!(eng && eng.background),
      htmlClass: html ? html.className : '',
      wbStage: html && html.dataset ? html.dataset.wbStage || '' : '',
      wbBg: html && html.dataset ? html.dataset.wbBg || '' : '',
      timeOrigin: win ? win.performance.timeOrigin : null,
      gameTime: game && game.G ? game.G.time : null,
      loopErr: (win && win.__loopErr) || null,
      storage: (() => { try { return JSON.parse(localStorage.getItem('workbench.preview') || 'null'); } catch { return null; } })(),
    };
  })()`);
  const setSelectValue = (sel, value) => page.eval(`(() => {
    const el = document.querySelector(${JSON.stringify(sel)});
    if (!el) return { ok: false, reason: 'missing ' + ${JSON.stringify(sel)} };
    const opt = [...el.options].find(o => o.value === ${JSON.stringify(value)});
    if (!opt) return { ok: false, reason: 'no option ' + ${JSON.stringify(value)}, options: [...el.options].map(o => o.value) };
    el.value = opt.value;
    el.dispatchEvent(new Event('change', { bubbles: true }));
    return { ok: true, value: el.value, disabled: !!el.disabled };
  })()`);

  const stageInitial = await readPreviewUi();
  assert.equal(stageInitial.statusState, 'ready', 'initial stage status: ' + stageInitial.statusText);
  assert.equal(stageInitial.stage, '1', 'initial stageActive dataset');
  assert.equal(stageInitial.fallback, '0', 'initial fallback flag');
  assert(stageInitial.engine && stageInitial.engine.enabled === true && stageInitial.engine.isolated === true, 'initial engine stage not isolated: ' + JSON.stringify(stageInitial.engine));
  assert.equal(stageInitial.engine.layer, liveSuccess.entry.layer, 'stage layer mismatch');
  assert.equal(stageInitial.engine.target, liveSuccess.entry.id, 'stage target mismatch');
  assert.equal(stageInitial.engine.background, false, 'stage background should default off');
  assert.equal(stageInitial.isolated, true, 'initial stage should be isolated');
  assert.equal(stageInitial.simFrozen, true, 'initial stage should freeze simulation: ' + JSON.stringify(stageInitial.engine));
  assert.equal(stageInitial.engine.simFrozen, true, 'initial engine simFrozen');
  assert.equal(stageInitial.plateLoaded, false, 'background off should clear plate state');
  assert.equal(stageInitial.postMode, 'pulse', 'initial postMode should be pulse');
  assert.equal(stageInitial.compare, false, 'initial compare should be false');
  assert.equal(stageInitial.engine.carrier, liveStage.carrier || 'none', 'stage carrier mismatch');
  if (liveSuccess.entry.layer === 'env') assert.deepEqual(stageInitial.engine.components, liveStage.components || [], 'stage env components mismatch');
  if (liveSuccess.entry.layer === 'ui') assert.equal(stageInitial.engine.contextSelector, liveStage.contextSelector || '', 'stage ui contextSelector mismatch');
  assert(stageInitial.muted, 'preview should default to muted');
  assert.equal(stageInitial.bgChecked, false, 'background checkbox default off');
  assert.equal(stageInitial.loopChecked, true, 'loop checkbox default on');
  assert.equal(stageInitial.soundChecked, false, 'sound checkbox default off');
  assert.equal(stageInitial.badgeHidden, true, 'fallback badge should be hidden initially');
  assert(stageInitial.clickVisible, 'click-to-restart layer should be visible');
  assert(stageInitial.noteText.includes('独立特效舞台'), 'stage note missing isolated label: ' + stageInitial.noteText);
  assert(stageInitial.htmlClass.includes('wb-pv-stage') && stageInitial.htmlClass.includes('wb-pv-bg-off'), 'stage html classes missing: ' + stageInitial.htmlClass);
  assert.equal(stageInitial.wbStage, liveSuccess.entry.layer, 'wbStage dataset mismatch');
  assert.equal(stageInitial.wbBg, '0', 'wbBg dataset mismatch');
  assert(stageInitial.plateSelect, 'missing #preview-plate-preset');
  assert.deepEqual(stageInitial.plateSelect.options, livePlate.presets, 'detail preset options mismatch: ' + JSON.stringify(stageInitial.plateSelect.options));
  assert.equal(stageInitial.plateSelect.value, livePlate.default, 'detail preset default mismatch: ' + stageInitial.plateSelect.value);
  assert.equal(stageInitial.plateSelect.disabled, false, 'detail preset select should be enabled');
  assert(stageInitial.bgStyleSelect, 'missing #preview-bg-style');
  assert.deepEqual(stageInitial.bgStyleSelect.options, ['raw', 'dim', 'clean'], 'detail style options mismatch: ' + JSON.stringify(stageInitial.bgStyleSelect.options));
  assert.equal(stageInitial.bgStyleSelect.value, 'dim', 'default style should be dim');
  assert.equal(stageInitial.bgStyleSelect.disabled, false, 'non-post style select should be enabled');
  assert(stageInitial.postModeSelect, 'missing #preview-post-mode');
  assert.deepEqual(stageInitial.postModeSelect.options, ['pulse', 'compare'], 'detail postMode options mismatch: ' + JSON.stringify(stageInitial.postModeSelect.options));
  assert.equal(stageInitial.postModeSelect.value, 'pulse', 'default postMode should be pulse');
  assert.equal(stageInitial.postModeSelect.disabled, true, 'non-post postMode select should be disabled');
  assert.equal(stageInitial.statusPlate, livePlate.default, 'status dataset plate mismatch: ' + stageInitial.statusPlate);
  assert.equal(stageInitial.statusStyle, 'dim', 'status dataset style mismatch: ' + stageInitial.statusStyle);
  assert.equal(stageInitial.statusPostMode, 'pulse', 'status dataset postMode mismatch: ' + stageInitial.statusPostMode);
  assert(simFrozenDataset(stageInitial.statusSimFrozen), 'status dataset simFrozen mismatch: ' + stageInitial.statusSimFrozen);
  assert.equal(previewControls['preview-bg'], true, 'missing #preview-bg');
  assert.equal(previewControls['preview-loop'], true, 'missing #preview-loop');
  assert.equal(previewControls['preview-play'], true, 'missing #preview-play');
  assert.equal(previewControls['preview-sound'], true, 'missing #preview-sound');
  assert.equal(previewControls['preview-click-layer'], true, 'missing #preview-click-layer');
  assert.equal(previewControls['preview-plate-preset'], true, 'missing #preview-plate-preset');
  assert.equal(previewControls['preview-bg-style'], true, 'missing #preview-bg-style');
  assert.equal(previewControls['preview-post-mode'], true, 'missing #preview-post-mode');

  // Simulation stays frozen after ready: gameplay state unchanged while visual time/target animates.
  const readStageFrozen = () => page.eval(`(() => {
    const frame = document.getElementById('preview-frame');
    const win = frame && frame.contentWindow;
    const game = win && win.__game;
    if (!game || !game.G) return null;
    const G = game.G;
    let parts = 0;
    try { const p = game.PARTS; parts = typeof p.count === 'number' ? p.count : (p.list && p.list.length) || 0; } catch (e) { parts = 0; }
    const eng = typeof game.previewStageState === 'function' ? game.previewStageState() : null;
    return {
      time: G.time, state: G.state, raceTime: G.raceTime,
      playerZ: G.player ? G.player.z : null,
      aiCount: G.ais ? G.ais.length : 0,
      aiZ: G.ais && G.ais[0] ? G.ais[0].z : null,
      trafficCount: G.traffic ? G.traffic.length : 0,
      trafficZ: G.traffic && G.traffic[0] ? G.traffic[0].curZ : null,
      scoreTotal: G.score ? G.score.total : null,
      parts,
      stage: eng ? { simFrozen: !!eng.simFrozen, isolated: !!eng.isolated, background: !!eng.background, plateLoaded: !!eng.plateLoaded } : null,
    };
  })()`);
  const frozenStart = await readStageFrozen();
  assert(frozenStart, 'failed to read frozen simulation probe');
  const frozenShotA = await page.send('Page.captureScreenshot', { format: 'png', fromSurface: true, captureBeyondViewport: false });
  await sleep(380);
  const frozenEnd = await readStageFrozen();
  assert(frozenEnd, 'failed to read frozen simulation probe after wait');
  const frozenShotB = await page.send('Page.captureScreenshot', { format: 'png', fromSurface: true, captureBeyondViewport: false });
  assert(frozenEnd.time > frozenStart.time + 0.15, 'frozen stage G.time did not advance: ' + frozenStart.time + ' -> ' + frozenEnd.time);
  assert.equal(frozenEnd.state, frozenStart.state, 'frozen stage state changed: ' + frozenStart.state + ' -> ' + frozenEnd.state);
  assert(Math.abs((frozenEnd.playerZ ?? 0) - (frozenStart.playerZ ?? 0)) < 1e-6, 'frozen stage player.z changed: ' + frozenStart.playerZ + ' -> ' + frozenEnd.playerZ);
  assert(Math.abs((frozenEnd.raceTime ?? 0) - (frozenStart.raceTime ?? 0)) < 1e-4, 'frozen stage raceTime changed: ' + frozenStart.raceTime + ' -> ' + frozenEnd.raceTime);
  if (frozenStart.aiCount > 0) assert(Math.abs(frozenEnd.aiZ - frozenStart.aiZ) < 1e-6, 'frozen stage AI z changed: ' + frozenStart.aiZ + ' -> ' + frozenEnd.aiZ);
  if (frozenStart.trafficCount > 0) assert(Math.abs(frozenEnd.trafficZ - frozenStart.trafficZ) < 1e-6, 'frozen stage traffic curZ changed: ' + frozenStart.trafficZ + ' -> ' + frozenEnd.trafficZ);
  assert(Math.abs((frozenEnd.scoreTotal ?? 0) - (frozenStart.scoreTotal ?? 0)) < 1e-6, 'frozen stage score changed: ' + frozenStart.scoreTotal + ' -> ' + frozenEnd.scoreTotal);
  assert(frozenStart.stage && frozenStart.stage.simFrozen === true && frozenStart.stage.isolated === true && frozenStart.stage.background === false, 'frozen probe stage state unexpected: ' + JSON.stringify(frozenStart.stage));
  assert(frozenEnd.parts > 0 || frozenEnd.parts !== frozenStart.parts, 'frozen stage target particles/carrier not active: parts=' + frozenStart.parts + '->' + frozenEnd.parts);
  const frozenFrameDiffers = !Buffer.from(frozenShotA.data, 'base64').equals(Buffer.from(frozenShotB.data, 'base64'));
  assert(frozenFrameDiffers, 'frozen stage canvas did not animate between frames');
  const frozenEvidence = {
    timeStart: frozenStart.time, timeEnd: frozenEnd.time,
    playerZ: [frozenStart.playerZ, frozenEnd.playerZ], raceTime: [frozenStart.raceTime, frozenEnd.raceTime],
    aiZ: [frozenStart.aiZ, frozenEnd.aiZ], trafficZ: [frozenStart.trafficZ, frozenEnd.trafficZ],
    score: [frozenStart.scoreTotal, frozenEnd.scoreTotal], parts: [frozenStart.parts, frozenEnd.parts],
    aiCount: frozenStart.aiCount, trafficCount: frozenStart.trafficCount, frameAnimates: frozenFrameDiffers,
  };

  // Pause freezes the game time and resume advances it again.
  await page.eval(`document.getElementById('preview-play').click()`);
  const pausedState = await waitFor(async () => {
    const s = await readPreviewUi();
    return s.paused === '1' && s.engine && s.engine.paused === true ? s : null;
  }, 3000, 'preview pause');
  assert.equal(pausedState.statusText, 'paused', 'paused status text');
  assert.equal(pausedState.playText, '继续', 'paused play button label');
  const pausedTime = pausedState.gameTime;
  await sleep(350);
  const pausedAfter = await readPreviewUi();
  assert(Math.abs((pausedAfter.gameTime || 0) - (pausedTime || 0)) < 0.05, 'game time advanced while paused: ' + pausedTime + ' -> ' + pausedAfter.gameTime);
  await page.eval(`document.getElementById('preview-play').click()`);
  const resumedState = await waitFor(async () => {
    const s = await readPreviewUi();
    return s.paused === '0' && s.statusState === 'ready' && s.engine && s.engine.paused === false ? s : null;
  }, 3000, 'preview resume');
  assert.equal(resumedState.statusText, 'ready', 'resumed status text');
  const resumedTime = resumedState.gameTime;
  await sleep(260);
  const resumedAfter = await readPreviewUi();
  assert((resumedAfter.gameTime || 0) > (resumedTime || 0) + 0.05, 'game time did not advance after resume: ' + resumedTime + ' -> ' + resumedAfter.gameTime);

  // Discrete stage auto-loop retriggers in place (same iframe, iterations++).
  let loopStageInfo = { kind: liveStage.kind, iterationsBefore: resumedAfter.iterations, iterationsAfter: resumedAfter.iterations, partsAfter: resumedAfter.engine ? resumedAfter.engine.parts : 0 };
  if (liveStage.kind === 'discrete') {
    const targetIter = resumedAfter.iterations + 1;
    const looped = await waitFor(async () => {
      const s = await readPreviewUi();
      return s.iterations >= targetIter ? s : null;
    }, 8000, 'stage loop retrigger');
    assert.equal(looped.timeOrigin, resumedAfter.timeOrigin, 'loop retrigger reloaded the iframe');
    assert.equal(looped.loopErr, null, 'iframe loop error after stage loop');
    loopStageInfo = {
      kind: liveStage.kind, loopMs: liveStage.loopMs || 2000,
      iterationsBefore: resumedAfter.iterations, iterationsAfter: looped.iterations,
      partsAfter: looped.engine ? looped.engine.parts : 0,
    };
  }

  // Click-to-restart layer increments iterations without reloading.
  const beforeClick = await readPreviewUi();
  await page.eval(`document.getElementById('preview-click-layer').click()`);
  const afterClick = await waitFor(async () => {
    const s = await readPreviewUi();
    return s.iterations >= beforeClick.iterations + 1 ? s : null;
  }, 6000, 'click-to-restart retrigger');
  assert.equal(afterClick.timeOrigin, beforeClick.timeOrigin, 'click restart reloaded the iframe');
  assert.equal(afterClick.loopErr, null, 'iframe loop error after click restart');

  // Loop off stops auto-retrigger; click-to-restart still works; re-enable loop.
  await page.eval(`(() => { const el = document.getElementById('preview-loop'); el.checked = false; el.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  const loopOff = await waitFor(async () => {
    const s = await readPreviewUi();
    return s.loopChecked === false && s.storage && s.storage.loop === false ? s : null;
  }, 3000, 'loop off');
  const loopOffIterations = loopOff.iterations;
  await sleep((liveStage.loopMs || 2000) + 350);
  const loopOffAfterWait = await readPreviewUi();
  assert.equal(loopOffAfterWait.iterations, loopOffIterations, 'loop off still auto-retriggered stage');
  assert.equal(loopOffAfterWait.loopErr, null, 'iframe loop error while loop off');
  await page.eval(`document.getElementById('preview-click-layer').click()`);
  const clickWithLoopOff = await waitFor(async () => {
    const s = await readPreviewUi();
    return s.iterations >= loopOffIterations + 1 ? s : null;
  }, 4000, 'click retrigger with loop off');
  assert.equal(clickWithLoopOff.loopErr, null, 'iframe loop error after click with loop off');

  // Background toggle now shows a static context plate; isolation and sim freeze stay on, seamless.
  const livePlateLayer = liveSuccess.entry.layer === 'post' ? 'post' : liveSuccess.entry.layer === 'ui' ? 'hud' : 'env';
  const beforeBg = await readPreviewUi();
  await page.eval(`(() => { const el = document.getElementById('preview-bg'); el.checked = true; el.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  const bgOn = await waitFor(async () => {
    const s = await readPreviewUi();
    return s.engine && s.background === true && s.plateLoaded === true && s.wbBg === '1' && s.noteText.includes('静态底图') && s.statusState === 'ready' ? s : null;
  }, 6000, 'background on static plate');
  assert.equal(bgOn.timeOrigin, beforeBg.timeOrigin, 'background toggle reloaded iframe');
  assert(bgOn.gameTime >= beforeBg.gameTime - 0.02, 'background toggle reset game progress: ' + beforeBg.gameTime + ' -> ' + bgOn.gameTime);
  assert.equal(bgOn.iterations, beforeBg.iterations, 'background toggle reset iterations: ' + beforeBg.iterations + ' -> ' + bgOn.iterations);
  assert.equal(bgOn.isolated, true, 'background on should stay isolated');
  assert.equal(bgOn.engine.isolated, true, 'background on engine isolated should stay true');
  assert.equal(bgOn.simFrozen, true, 'background on should stay sim frozen');
  assert.equal(bgOn.engine.simFrozen, true, 'background on engine simFrozen should stay true');
  assert.equal(bgOn.engine.background, true, 'background on engine background');
  assert.equal(bgOn.plateLoaded, true, 'background on plateLoaded');
  assert(!bgOn.plateError, 'background on plateError: ' + bgOn.plateError);
  assert.equal(bgOn.plateId, livePlate.default, 'background on plateId mismatch: ' + bgOn.plateId);
  assert.equal(bgOn.plateUrl, plateFileUrl(livePlateLayer, livePlate.default), 'background on plateUrl mismatch: ' + bgOn.plateUrl);
  assert.equal(bgOn.plateStyle, 'dim', 'background on requested plateStyle: ' + bgOn.plateStyle);
  assert.equal(bgOn.plateStyleEffective, liveSuccess.entry.layer === 'post' ? 'raw' : 'dim', 'background on effective plate style: ' + bgOn.plateStyleEffective);
  assert.equal(bgOn.postMode, 'pulse', 'background on postMode: ' + bgOn.postMode);
  assert.equal(bgOn.bgChecked, true, 'background checkbox should be checked');
  assert.equal(bgOn.storage && bgOn.storage.background, true, 'background preference not persisted');
  assert.equal(bgOn.statusState, 'ready', 'status after background toggle');
  assert.equal(bgOn.statusPlate, livePlate.default, 'status dataset plate after background on: ' + bgOn.statusPlate);
  assert.equal(bgOn.statusStyle, 'dim', 'status dataset style after background on: ' + bgOn.statusStyle);
  assert.equal(bgOn.statusPostMode, 'pulse', 'status dataset postMode after background on: ' + bgOn.statusPostMode);
  assert(simFrozenDataset(bgOn.statusSimFrozen), 'status dataset simFrozen after background on: ' + bgOn.statusSimFrozen);
  assert.equal(bgOn.plateSelect && bgOn.plateSelect.value, livePlate.default, 'preset select value after background on');
  assert.equal(bgOn.bgStyleSelect && bgOn.bgStyleSelect.value, 'dim', 'style select value after background on');
  assert.equal(bgOn.postModeSelect && bgOn.postModeSelect.disabled, true, 'non-post postMode select should stay disabled');

  // Style switch (dim -> clean -> dim) is seamless and updates engine state.
  const beforeStyle = await readPreviewUi();
  const styleSetClean = await setSelectValue('#preview-bg-style', 'clean');
  assert(styleSetClean && styleSetClean.ok, 'set style clean failed: ' + JSON.stringify(styleSetClean));
  const styleClean = await waitFor(async () => {
    const s = await readPreviewUi();
    return s.plateStyle === 'clean' && s.plateStyleEffective === 'clean' && s.statusStyle === 'clean' && s.plateLoaded === true && s.storage && s.storage.style === 'clean' ? s : null;
  }, 6000, 'style clean');
  assert.equal(styleClean.timeOrigin, beforeStyle.timeOrigin, 'style switch reloaded iframe');
  assert(styleClean.gameTime >= beforeStyle.gameTime - 0.02, 'style switch reset game progress: ' + beforeStyle.gameTime + ' -> ' + styleClean.gameTime);
  assert.equal(styleClean.iterations, beforeStyle.iterations, 'style switch reset iterations');
  assert.equal(styleClean.plateId, beforeStyle.plateId, 'style switch changed plate preset');
  assert.equal(styleClean.plateUrl, beforeStyle.plateUrl, 'style switch changed plate url');
  assert.equal(styleClean.isolated, true, 'style switch isolated');
  assert.equal(styleClean.simFrozen, true, 'style switch simFrozen');
  assert.equal(styleClean.bgStyleSelect && styleClean.bgStyleSelect.value, 'clean', 'style select value after clean');
  const styleSetDim = await setSelectValue('#preview-bg-style', 'dim');
  assert(styleSetDim && styleSetDim.ok, 'set style dim failed: ' + JSON.stringify(styleSetDim));
  const styleDim = await waitFor(async () => {
    const s = await readPreviewUi();
    return s.plateStyle === 'dim' && s.plateStyleEffective === 'dim' && s.statusStyle === 'dim' && s.plateLoaded === true && s.storage && s.storage.style === 'dim' ? s : null;
  }, 6000, 'style dim');
  assert.equal(styleDim.timeOrigin, beforeStyle.timeOrigin, 'style dim switch reloaded iframe');
  assert(styleDim.gameTime >= styleClean.gameTime - 0.02, 'style dim switch reset game progress');
  assert.equal(styleDim.iterations, beforeStyle.iterations, 'style dim switch reset iterations');

  // Preset switch is seamless: plate id/url changes, playback preserved, not persisted.
  const secondPreset = livePlate.presets.find(p => p !== livePlate.default);
  assert(secondPreset, 'entry plate presets need a non-default candidate: ' + JSON.stringify(livePlate.presets));
  const beforePreset = await readPreviewUi();
  const presetSet = await setSelectValue('#preview-plate-preset', secondPreset);
  assert(presetSet && presetSet.ok, 'set preset failed: ' + JSON.stringify(presetSet));
  const presetSwitched = await waitFor(async () => {
    const s = await readPreviewUi();
    return s.plateId === secondPreset && s.plateUrl && s.plateUrl !== beforePreset.plateUrl && s.plateLoaded === true && s.statusPlate === secondPreset && s.plateSelect && s.plateSelect.value === secondPreset ? s : null;
  }, 6000, 'preset switch');
  assert.equal(presetSwitched.timeOrigin, beforePreset.timeOrigin, 'preset switch reloaded iframe');
  assert(presetSwitched.gameTime >= beforePreset.gameTime - 0.02, 'preset switch reset game progress: ' + beforePreset.gameTime + ' -> ' + presetSwitched.gameTime);
  assert.equal(presetSwitched.iterations, beforePreset.iterations, 'preset switch reset iterations: ' + beforePreset.iterations + ' -> ' + presetSwitched.iterations);
  assert.equal(presetSwitched.plateUrl, plateFileUrl(livePlateLayer, secondPreset), 'preset switch plateUrl mismatch: ' + presetSwitched.plateUrl);
  assert.equal(presetSwitched.plateStyle, 'dim', 'preset switch preserved style');
  assert.equal(presetSwitched.plateStyleEffective, 'dim', 'preset switch preserved effective style');
  assert.equal(presetSwitched.isolated, true, 'preset switch isolated');
  assert.equal(presetSwitched.simFrozen, true, 'preset switch simFrozen');
  assert(!(presetSwitched.storage && Object.prototype.hasOwnProperty.call(presetSwitched.storage, 'platePreset')), 'platePreset must not be persisted: ' + JSON.stringify(presetSwitched.storage));

  await page.eval(`(() => { const el = document.getElementById('preview-bg'); el.checked = false; el.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  const bgOff = await waitFor(async () => {
    const s = await readPreviewUi();
    return s.engine && s.background === false && s.wbBg === '0' && s.noteText.includes('独立特效舞台') && s.statusState === 'ready' && s.plateLoaded === false ? s : null;
  }, 5000, 'background off');
  assert.equal(bgOff.timeOrigin, beforeBg.timeOrigin, 'background off reloaded iframe');
  assert(bgOff.gameTime >= presetSwitched.gameTime - 0.02, 'background off reset game progress');
  assert.equal(bgOff.iterations, beforeBg.iterations, 'background off reset iterations');
  assert.equal(bgOff.isolated, true, 'background off should restore isolation');
  assert.equal(bgOff.simFrozen, true, 'background off should keep sim frozen');
  assert.equal(bgOff.storage && bgOff.storage.background, false, 'background-off preference not persisted');
  assert.equal(bgOff.bgStyleSelect && bgOff.bgStyleSelect.disabled, false, 'style select should stay enabled when background off');

  // Re-enable loop for remaining controls before sound/fallback checks.
  await page.eval(`(() => { const el = document.getElementById('preview-loop'); el.checked = true; el.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  const loopBackOn = await waitFor(async () => {
    const s = await readPreviewUi();
    return s.loopChecked === true && s.storage && s.storage.loop === true ? s : null;
  }, 3000, 'loop back on');
  assert.equal(loopBackOn.loopErr, null, 'iframe loop error after loop re-enabled');

  // Sound toggle controls AUDIO.muted immediately and persists.
  await page.eval(`(() => { const el = document.getElementById('preview-sound'); el.checked = true; el.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  const soundOn = await waitFor(async () => {
    const s = await readPreviewUi();
    return s.muted === false && s.storage && s.storage.sound === true ? s : null;
  }, 3000, 'sound on');
  assert.equal(soundOn.soundChecked, true, 'sound checkbox should be checked');
  await page.eval(`(() => { const el = document.getElementById('preview-sound'); el.checked = false; el.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  const soundOff = await waitFor(async () => {
    const s = await readPreviewUi();
    return s.muted === true && s.storage && s.storage.sound === false ? s : null;
  }, 3000, 'sound off');
  assert.equal(soundOff.soundChecked, false, 'sound checkbox should be unchecked');
  await shot('06b-stage-controls');

  // Forced stage failure falls back to the full-scene recipe with a visible notice.
  await page.eval(`(() => {
    const frame = document.getElementById('preview-frame');
    frame.contentWindow.__game.previewStage = () => { throw new Error('forced stage failure'); };
    const el = document.getElementById('preview-bg'); el.checked = true; el.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  })()`);
  const fallbackState = await waitFor(async () => {
    const s = await readPreviewUi();
    return s.statusState === 'ready' && s.fallback === '1' && !s.badgeHidden && s.wrapVisible ? s : null;
  }, 25000, 'stage fallback to full scene');
  assert.equal(fallbackState.statusText, 'ready', 'fallback status text');
  assert(fallbackState.badgeText.includes('已回退完整场景'), 'fallback badge text missing: ' + fallbackState.badgeText);
  assert(fallbackState.noteText.includes('forced stage failure'), 'fallback reason missing: ' + fallbackState.noteText);
  assert.equal(fallbackState.stage, '0', 'fallback stage dataset');
  assert(fallbackState.engine && fallbackState.engine.enabled === false, 'fallback should disable stage hook');
  assert.equal(fallbackState.engine.simFrozen, false, 'fallback should reset simFrozen false: ' + JSON.stringify(fallbackState.engine));
  assert.equal(fallbackState.simFrozen, false, 'fallback snapshot simFrozen should be false');
  assert.equal(fallbackState.muted, true, 'fallback should remain muted');
  assert.equal(fallbackState.loopErr, null, 'iframe loop error after fallback');

  // Fallback loop replays the full-scene recipe in place (no iframe reload).
  const fallbackLoop = await waitFor(async () => {
    const s = await readPreviewUi();
    return s.statusState === 'ready' && s.fallback === '1' && s.iterations >= fallbackState.iterations + 1 ? s : null;
  }, 7000, 'fallback in-place loop');
  assert.equal(fallbackLoop.timeOrigin, fallbackState.timeOrigin, 'fallback loop reloaded iframe');
  assert.equal(fallbackLoop.loopErr, null, 'fallback loop iframe error');
  assert.equal(fallbackLoop.badgeHidden, false, 'fallback loop badge hidden');
  await page.eval(`(() => { const el = document.getElementById('preview-loop'); el.checked = false; el.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  const fallbackLoopOff = await waitFor(async () => {
    const s = await readPreviewUi();
    return s.loopChecked === false && s.storage && s.storage.loop === false ? s : null;
  }, 3000, 'fallback loop off');
  assert.equal(fallbackLoopOff.loopErr, null, 'fallback loop-off iframe error');
  await page.eval(`(() => { const el = document.getElementById('preview-bg'); el.checked = false; el.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  const fallbackBgOff = await waitFor(async () => {
    const s = await readPreviewUi();
    return s.bgChecked === false && s.storage && s.storage.background === false ? s : null;
  }, 3000, 'fallback background pref off');
  assert.equal(fallbackBgOff.fallback, '1', 'fallback state should persist while background pref toggles');

  // Detail-page error + UI retry: recipe failure must show error overlay (not fake ready) and recover visibly.
  const injectedFail = await page.send('Page.addScriptToEvaluateOnNewDocument', {
    source: `(() => {
      let game = null;
      try {
        Object.defineProperty(window, '__game', {
          configurable: true,
          enumerable: true,
          get() { return game; },
          set(v) {
            game = v;
            if (v && typeof v.previewRiderFx === 'function') {
              v.previewRiderFx = () => { throw new Error('forced recipe failure'); };
            }
          },
        });
      } catch (e) { /* property define unavailable */ }
    })();`,
  });
  let uiErrorState = null;
  try {
    await page.eval(`document.getElementById('preview-run').click()`);
    uiErrorState = await waitFor(async () => {
      const s = await readPreviewUi();
      return s.statusState === 'error' && s.overlayVisible && !s.wrapVisible && s.errorText.includes('forced recipe failure') ? s : null;
    }, 20000, 'detail UI recipe error');
  } finally {
    await page.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: injectedFail.identifier });
  }
  assert.equal(uiErrorState.statusState, 'error', 'UI error state');
  assert(uiErrorState.errorText.includes('重新运行'), 'UI error overlay missing retry hint: ' + uiErrorState.errorText.slice(0, 200));
  assert.equal(uiErrorState.fallback, '1', 'UI error should remain in fallback context');
  await page.eval(`document.getElementById('preview-run').click()`);
  const uiRecovered = await waitFor(async () => {
    const s = await readPreviewUi();
    return s.statusState === 'ready' && s.stage === '1' && s.fallback === '0' && s.wrapVisible && s.clickVisible && !s.overlayVisible ? s : null;
  }, 25000, 'detail UI retry recovery');
  assert.equal(uiRecovered.badgeHidden, true, 'recovered UI should hide fallback badge');
  assert(uiRecovered.engine && uiRecovered.engine.enabled === true && uiRecovered.engine.isolated === true, 'recovered UI stage not active: ' + JSON.stringify(uiRecovered.engine));
  assert.equal(uiRecovered.muted, true, 'recovered UI should remain muted');
  assert.equal(uiRecovered.simFrozen, true, 'recovered UI stage should freeze simulation');
  assert.equal(uiRecovered.loopErr, null, 'recovered UI iframe error');

  // Post-layer detail controls: style disabled (post fixed raw), post-mode enabled; compare/pulse + raw plate.
  const postEntry = byId.get('post.bloom');
  assert(postEntry && postEntry.preview && postEntry.preview.plate, 'post.bloom entry missing preview.plate');
  const postPlate = postEntry.preview.plate;
  await selectEntry(postEntry.id, postEntry.name);
  const postInitial = await waitFor(async () => {
    const s = await readPreviewUi();
    return s.statusState === 'ready' && s.stage === '1' && s.engine && s.engine.enabled === true && s.engine.simFrozen === true && s.simFrozen === true ? s : null;
  }, 25000, 'post detail stage ready');
  assert.equal(postInitial.background, false, 'post detail default background off');
  assert.equal(postInitial.isolated, true, 'post detail isolated');
  assert.equal(postInitial.plateLoaded, false, 'post detail bg off plate cleared');
  assert.equal(postInitial.postMode, 'pulse', 'post detail default postMode');
  assert.equal(postInitial.compare, false, 'post detail default compare');
  assert(postInitial.bgStyleSelect, 'post detail missing #preview-bg-style');
  assert.equal(postInitial.bgStyleSelect.disabled, true, 'post style select must be disabled: ' + JSON.stringify(postInitial.bgStyleSelect));
  assert.equal(postInitial.bgStyleSelect.value, 'dim', 'post style select default value');
  assert.deepEqual(postInitial.bgStyleSelect.options, ['raw', 'dim', 'clean'], 'post style select options');
  assert(postInitial.postModeSelect, 'post detail missing #preview-post-mode');
  assert.equal(postInitial.postModeSelect.disabled, false, 'post postMode select must be enabled');
  assert.deepEqual(postInitial.postModeSelect.options, ['pulse', 'compare'], 'post postMode select options');
  assert.equal(postInitial.postModeSelect.value, 'pulse', 'post postMode default value');
  assert.equal(postInitial.plateSelect && postInitial.plateSelect.disabled, false, 'post preset select enabled');
  assert.deepEqual(postInitial.plateSelect && postInitial.plateSelect.options, postPlate.presets, 'post preset select options');
  assert.equal(postInitial.plateSelect && postInitial.plateSelect.value, postPlate.default, 'post preset select default');
  assert.equal(postInitial.statusPostMode, 'pulse', 'post status dataset postMode');
  assert.equal(postInitial.statusStyle, 'dim', 'post status dataset style');
  assert(simFrozenDataset(postInitial.statusSimFrozen), 'post status dataset simFrozen: ' + postInitial.statusSimFrozen);

  // Compare mode: engine.compare true, dataset compare, static playback, no reload.
  const beforeCompare = await readPreviewUi();
  const compareSet = await setSelectValue('#preview-post-mode', 'compare');
  assert(compareSet && compareSet.ok, 'set postMode compare failed: ' + JSON.stringify(compareSet));
  const compareState = await waitFor(async () => {
    const s = await readPreviewUi();
    return s.compare === true && s.engine && s.engine.compare === true && s.postMode === 'compare' && s.statusPostMode === 'compare' && s.postModeSelect && s.postModeSelect.value === 'compare' && s.statusState === 'ready' ? s : null;
  }, 5000, 'post compare mode');
  assert.equal(compareState.timeOrigin, beforeCompare.timeOrigin, 'compare mode reloaded iframe');
  assert.equal(compareState.iterations, beforeCompare.iterations, 'compare mode reset iterations');
  assert(compareState.gameTime >= beforeCompare.gameTime - 0.02, 'compare mode reset game time');
  assert.equal(compareState.isolated, true, 'compare mode isolated');
  assert.equal(compareState.simFrozen, true, 'compare mode simFrozen');
  assert.equal(compareState.storage && compareState.storage.postMode, 'compare', 'compare preference not persisted');

  // Switch back to pulse, verify phase advances and click restart resets it.
  const pulseSet = await setSelectValue('#preview-post-mode', 'pulse');
  assert(pulseSet && pulseSet.ok, 'set postMode pulse failed: ' + JSON.stringify(pulseSet));
  await waitFor(async () => {
    const s = await readPreviewUi();
    return s.compare === false && s.postMode === 'pulse' && s.statusPostMode === 'pulse' && s.postModeSelect && s.postModeSelect.value === 'pulse' && s.statusState === 'ready' ? s : null;
  }, 5000, 'post pulse mode');
  const pulseBefore = await waitFor(async () => {
    const s = await readPreviewUi();
    return typeof s.pulse === 'number' && s.pulse >= 0.35 && s.pulse <= 0.8 ? s : null;
  }, 4000, 'post pulse phase advance');
  await page.eval(`document.getElementById('preview-click-layer').click()`);
  const pulseAfterClick = await waitFor(async () => {
    const s = await readPreviewUi();
    return s.iterations >= pulseBefore.iterations + 1 ? s : null;
  }, 6000, 'post pulse restart');
  assert.equal(pulseAfterClick.timeOrigin, pulseBefore.timeOrigin, 'pulse restart reloaded iframe');
  assert(typeof pulseAfterClick.pulse === 'number', 'pulse value missing after restart: ' + JSON.stringify(pulseAfterClick));
  assert(pulseAfterClick.pulse < pulseBefore.pulse, 'pulse restart did not reset phase: ' + pulseBefore.pulse + ' -> ' + pulseAfterClick.pulse);

  // Post background on uses static post plate with effective raw style even when requested dim.
  const beforePostBg = await readPreviewUi();
  await page.eval(`(() => { const el = document.getElementById('preview-bg'); el.checked = true; el.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  const postBgOn = await waitFor(async () => {
    const s = await readPreviewUi();
    return s.background === true && s.plateLoaded === true && s.plateStyleEffective === 'raw' && s.statusState === 'ready' && s.noteText.includes('静态底图') ? s : null;
  }, 6000, 'post detail background plate');
  assert.equal(postBgOn.timeOrigin, beforePostBg.timeOrigin, 'post bg on reloaded iframe');
  assert.equal(postBgOn.iterations, beforePostBg.iterations, 'post bg on reset iterations');
  assert(postBgOn.gameTime >= beforePostBg.gameTime - 0.02, 'post bg on reset game time');
  assert.equal(postBgOn.isolated, true, 'post bg on isolated');
  assert.equal(postBgOn.simFrozen, true, 'post bg on simFrozen');
  assert.equal(postBgOn.plateLoaded, true, 'post bg on plateLoaded');
  assert(!postBgOn.plateError, 'post bg on plateError: ' + postBgOn.plateError);
  assert.equal(postBgOn.plateStyle, 'dim', 'post bg requested style should stay dim');
  assert.equal(postBgOn.plateStyleEffective, 'raw', 'post bg effective style should be raw');
  assert.equal(postBgOn.plateId, postPlate.default, 'post bg plateId mismatch: ' + postBgOn.plateId);
  assert.equal(postBgOn.plateUrl, plateFileUrl('post', postPlate.default), 'post bg plateUrl mismatch: ' + postBgOn.plateUrl);
  assert.equal(postBgOn.bgStyleSelect && postBgOn.bgStyleSelect.disabled, true, 'post bg style select should stay disabled');
  assert.equal(postBgOn.statusStyle, 'dim', 'post bg statusStyle dataset');
  assert.equal(postBgOn.statusPlate, postPlate.default, 'post bg statusPlate dataset');
  assert.equal(postBgOn.statusPostMode, 'pulse', 'post bg statusPostMode dataset');

  // Restore background off for subsequent standalone/prefs checks.
  await page.eval(`(() => { const el = document.getElementById('preview-bg'); el.checked = false; el.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  await waitFor(async () => {
    const s = await readPreviewUi();
    return s.background === false && s.engine && s.engine.background === false && s.statusState === 'ready' ? s : null;
  }, 5000, 'post detail bg off restore');

  // Standalone preview.html: controls, URL params, isolated vs full-scene (bg=1).
  const standalone = await page.eval(`(async () => {
    const ifr = document.createElement('iframe');
    ifr.id = 'wb-standalone-test';
    ifr.style.cssText = 'position:fixed;left:0;top:0;width:800px;height:450px;border:0;z-index:99999;';
    document.body.appendChild(ifr);
    const load = (src) => new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('preview.html load timeout')), 15000);
      ifr.addEventListener('load', () => { clearTimeout(timer); resolve(); }, { once: true });
      ifr.src = src;
    });
    const waitReady = async () => {
      const deadline = Date.now() + 20000;
      while (Date.now() < deadline) {
        const st = ifr.contentWindow && ifr.contentWindow.__previewState;
        if (st && st.status === 'ready') return st;
        if (st && st.status === 'error' && st.message !== 'image-only') throw new Error('preview.html error: ' + st.message);
        await new Promise(r => setTimeout(r, 80));
      }
      throw new Error('timeout waiting preview.html ready');
    };
    await load('/preview.html?id=post.bloom&controls=1&bg=0&loop=0&sound=0');
    const st1 = await waitReady();
    const doc1 = ifr.contentDocument; const win1 = ifr.contentWindow;
    const inner1 = doc1.getElementById('preview-frame').contentWindow;
    const ctrlIds = ['preview-bg','preview-loop','preview-play','preview-restart','preview-sound','preview-status','preview-fallback-badge','preview-click-layer','preview-preset','preview-style','preview-post-mode'];
    const exists = {}; for (const id of ctrlIds) exists[id] = !!doc1.getElementById(id);
    const eng1 = inner1.__game.previewStageState();
    const first = {
      status: st1.status, fallback: st1.fallback, stageActive: st1.stageActive, effectiveBackground: st1.effectiveBackground, stageMode: st1.stageMode,
      exists, statusText: (doc1.getElementById('preview-status').textContent || '').trim(),
      pbarHidden: doc1.getElementById('pbar').classList.contains('hidden'),
      muted: !!(inner1.__game.AUDIO && inner1.__game.AUDIO.muted), engine: eng1,
      previewMode: doc1.documentElement.dataset.previewMode || '',
      previewBackground: doc1.documentElement.dataset.previewBackground || '',
      previewFallback: doc1.documentElement.dataset.previewFallback || '',
      bgChecked: !!doc1.getElementById('preview-bg').checked,
      loopChecked: !!doc1.getElementById('preview-loop').checked,
      soundChecked: !!doc1.getElementById('preview-sound').checked,
      clickCursor: win1.getComputedStyle(doc1.getElementById('preview-click-layer')).cursor,
    };
    await load('/preview.html?id=post.bloom&controls=0&bg=1&loop=0&sound=0&preset=neon.tunnel&style=clean&postmode=compare');
    const st2 = await waitReady();
    const doc2 = ifr.contentDocument; const win2 = ifr.contentWindow;
    const inner2 = doc2.getElementById('preview-frame').contentWindow;
    const eng2 = inner2.__game.previewStageState();
    const scene = {
      status: st2.status, fallback: st2.fallback, stageActive: st2.stageActive, effectiveBackground: st2.effectiveBackground, stageMode: st2.stageMode,
      pbarHidden: doc2.getElementById('pbar').classList.contains('hidden'),
      muted: !!(inner2.__game.AUDIO && inner2.__game.AUDIO.muted), engine: eng2,
      previewMode: doc2.documentElement.dataset.previewMode || '',
      previewBackground: doc2.documentElement.dataset.previewBackground || '',
      previewFallback: doc2.documentElement.dataset.previewFallback || '',
      wbBg: inner2.document.documentElement.dataset.wbBg || '',
      statusText: (doc2.getElementById('preview-status').textContent || '').trim(),
      presetValue: doc2.getElementById('preview-preset').value || '',
      styleValue: doc2.getElementById('preview-style').value || '',
      postModeValue: doc2.getElementById('preview-post-mode').value || '',
    };
    ifr.remove();
    return { first, scene };
  })()`);
  assert.equal(standalone.first.status, 'ready', 'standalone preview status');
  assert.equal(standalone.first.fallback, false, 'standalone preview stage fallback');
  assert.equal(standalone.first.stageActive, true, 'standalone preview stageActive');
  assert.equal(standalone.first.effectiveBackground, false, 'standalone preview effective background');
  assert.equal(standalone.first.stageMode, 'post', 'standalone preview stageMode');
  for (const id of ['preview-bg','preview-loop','preview-play','preview-restart','preview-sound','preview-status','preview-fallback-badge','preview-click-layer','preview-preset','preview-style','preview-post-mode']) {
    assert.equal(standalone.first.exists[id], true, 'preview.html missing control #' + id);
  }
  assert.equal(standalone.first.pbarHidden, false, 'preview.html controls should be visible with controls=1');
  assert(standalone.first.statusText.includes('独立舞台'), 'preview.html status should mention isolated stage: ' + standalone.first.statusText);
  assert.equal(standalone.first.muted, true, 'preview.html default muted');
  assert.equal(standalone.first.engine.enabled, true, 'preview.html engine stage not enabled');
  assert.equal(standalone.first.engine.isolated, true, 'preview.html engine stage not isolated');
  assert.equal(standalone.first.engine.layer, 'post', 'preview.html stage layer');
  assert.equal(standalone.first.bgChecked, false, 'preview.html bg URL override');
  assert.equal(standalone.first.loopChecked, false, 'preview.html loop URL override');
  assert.equal(standalone.first.soundChecked, false, 'preview.html sound URL override');
  assert.equal(standalone.first.previewFallback, '0', 'preview.html fallback dataset');
  assert.equal(standalone.scene.status, 'ready', 'preview.html scene status');
  assert.equal(standalone.scene.effectiveBackground, true, 'preview.html scene effectiveBackground');
  assert.equal(standalone.scene.stageActive, true, 'preview.html scene stageActive');
  assert.equal(standalone.scene.engine.background, true, 'preview.html scene engine background');
  assert.equal(standalone.scene.engine.isolated, true, 'preview.html scene engine isolated (static plate stage)');
  assert.equal(standalone.scene.pbarHidden, true, 'preview.html controls should be hidden with controls=0');
  assert.equal(standalone.scene.muted, true, 'preview.html scene should be muted');
  assert.equal(standalone.scene.previewBackground, '1', 'preview.html scene previewBackground dataset');
  assert.equal(standalone.scene.wbBg, '1', 'preview.html scene wbBg dataset');
  assert.equal(standalone.scene.statusText, 'ready · 静态底图', 'preview.html static plate status text: ' + standalone.scene.statusText);
  assert.equal(standalone.scene.engine.plateId, 'neon.tunnel', 'preview.html preset URL param');
  assert.equal(standalone.scene.engine.plateStyle, 'clean', 'preview.html style URL param requested');
  assert.equal(standalone.scene.engine.plateStyleEffective, 'raw', 'preview.html post effective raw style');
  assert.equal(standalone.scene.engine.postMode, 'compare', 'preview.html postmode URL param');
  assert.equal(standalone.scene.engine.compare, true, 'preview.html compare engine flag');
  assert.equal(standalone.scene.presetValue, 'neon.tunnel', 'preview.html preset select value');
  assert.equal(standalone.scene.styleValue, 'clean', 'preview.html style select value');
  assert.equal(standalone.scene.postModeValue, 'compare', 'preview.html postmode select value');

  // Speed-line isolation: boost/overdrive previews keep their target visuals but
  // never inherit the 58-sector speed-line overlay; only post.speed-lines draws it.
  const speedIsolation = await page.eval(`(async () => {
    const ifr = document.createElement('iframe');
    ifr.id = 'wb-speed-isolation';
    ifr.style.cssText = 'position:fixed;left:0;top:0;width:800px;height:450px;border:0;z-index:99999;';
    document.body.appendChild(ifr);
    const ids = ['post.motion-blur', 'post.speed-lines', 'fx.overdrive.activation', 'fx.nitro.flame-plume'];
    const out = {};
    for (const id of ids) {
      await new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('speed-isolation load timeout: ' + id)), 15000);
        ifr.addEventListener('load', () => { clearTimeout(timer); resolve(); }, { once: true });
        ifr.src = '/preview.html?id=' + encodeURIComponent(id) + '&controls=0&bg=0&loop=0&sound=0';
      });
      const deadline = Date.now() + 25000;
      let st = null;
      for (;;) {
        st = ifr.contentWindow && ifr.contentWindow.__previewState;
        if (st && st.status === 'ready') break;
        if (st && st.status === 'error') throw new Error('speed-isolation preview error (' + id + '): ' + st.message);
        if (Date.now() >= deadline) throw new Error('speed-isolation ready timeout: ' + id);
        await new Promise(r => setTimeout(r, 80));
      }
      const inner = ifr.contentDocument.getElementById('preview-frame').contentWindow;
      const game = inner.__game;
      const eng = game.previewStageState();
      const post = typeof game.previewPostParams === 'function' ? game.previewPostParams() : null;
      const parts = game.PARTS && typeof game.PARTS.count === 'number' ? game.PARTS.count : 0;
      out[id] = {
        status: st.status,
        layer: eng.layer,
        target: eng.target,
        simFrozen: !!eng.simFrozen,
        speedLines: !!eng.speedLines,
        boostVis: game.G.fx.boostVis,
        overdriveFlash: game.G.fx.overdriveFlash,
        boosting: !!game.G.player.boosting,
        overdriveT: game.G.player.overdriveT,
        postBoost: post ? post.boost : null,
        postSpeed: post ? post.speed : null,
        parts,
        loopErr: inner.__loopErr || null,
      };
    }
    ifr.remove();
    return out;
  })()`);
  for (const [id, r] of Object.entries(speedIsolation)) {
    assert.equal(r.status, 'ready', 'speed isolation preview not ready: ' + id);
    assert.equal(r.loopErr, null, 'speed isolation loop error: ' + id);
    assert.equal(r.simFrozen, true, 'speed isolation not simFrozen: ' + id);
    assert.equal(r.boostVis, 0, 'speed isolation boostVis leaked in ' + id + ': ' + r.boostVis);
    assert.equal(r.overdriveFlash, 0, 'speed isolation overdriveFlash leaked in ' + id + ': ' + r.overdriveFlash);
  }
  assert.equal(speedIsolation['post.motion-blur'].speedLines, false, 'post.motion-blur must not draw speed lines');
  assert(speedIsolation['post.motion-blur'].postSpeed > 0.5, 'post.motion-blur speed param missing: ' + speedIsolation['post.motion-blur'].postSpeed);
  assert(speedIsolation['post.motion-blur'].postBoost > 0.01, 'post.motion-blur radial blur boost param missing: ' + speedIsolation['post.motion-blur'].postBoost);
  assert.equal(speedIsolation['post.speed-lines'].speedLines, true, 'post.speed-lines must draw speed lines');
  assert(speedIsolation['post.speed-lines'].postBoost > 0.4, 'post.speed-lines boost param missing: ' + speedIsolation['post.speed-lines'].postBoost);
  assert.equal(speedIsolation['fx.overdrive.activation'].speedLines, false, 'overdrive activation must not draw speed lines');
  assert(speedIsolation['fx.overdrive.activation'].overdriveT > 0, 'overdrive activation target state missing: ' + speedIsolation['fx.overdrive.activation'].overdriveT);
  assert.equal(speedIsolation['fx.nitro.flame-plume'].speedLines, false, 'nitro flame plume must not draw speed lines');
  assert.equal(speedIsolation['fx.nitro.flame-plume'].boosting, true, 'nitro flame plume boost state missing');
  assert(speedIsolation['fx.nitro.flame-plume'].parts > 0, 'nitro flame plume particles missing: ' + speedIsolation['fx.nitro.flame-plume'].parts);
  evidence.speedIsolation = speedIsolation;

  // Preview trigger regressions: title star-flare emission while frozen,
  // overdrive activation burst retriggering, lightning shock ring at the
  // preview player, finish fireworks advance/visibility, and 1280px HUD.
  const previewFixRegression = await page.eval(`(async () => {
    const ifr = document.createElement('iframe');
    ifr.id = 'wb-preview-fix-regression';
    ifr.style.cssText = 'position:fixed;left:0;top:0;width:1280px;height:720px;border:0;z-index:99999;background:#181a1e;';
    document.body.appendChild(ifr);
    const sleep = ms => new Promise(r => setTimeout(r, ms));
    const waitReady = async (id) => {
      const deadline = Date.now() + 25000;
      for (;;) {
        const st = ifr.contentWindow && ifr.contentWindow.__previewState;
        if (st && st.status === 'ready') return st;
        if (st && st.status === 'error') throw new Error('preview fix regression error (' + id + '): ' + st.message);
        if (Date.now() >= deadline) throw new Error('preview fix regression ready timeout: ' + id);
        await sleep(80);
      }
    };
    const load = async (id) => {
      await new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('preview fix regression load timeout: ' + id)), 15000);
        ifr.addEventListener('load', () => { clearTimeout(timer); resolve(); }, { once: true });
        ifr.src = '/preview.html?id=' + encodeURIComponent(id) + '&controls=0&bg=0&loop=0&sound=0';
      });
      await waitReady(id);
      return ifr.contentDocument.getElementById('preview-frame').contentWindow;
    };
    const partsOf = (inner) => inner.__game && inner.__game.PARTS && typeof inner.__game.PARTS.count === 'number' ? inner.__game.PARTS.count : -1;
    const out = {};
    {
      const inner = await load('fx.particle.star-flare');
      await sleep(750);
      out.starFlare = { parts: partsOf(inner), state: inner.__game.G.state, target: inner.__game.previewStageState().target };
    }
    {
      const inner = await load('fx.overdrive.activation');
      await ifr.contentWindow.__previewSession.retriggerTarget();
      await sleep(180);
      const first = partsOf(inner);
      await ifr.contentWindow.__previewSession.retriggerTarget();
      await sleep(120);
      out.overdrive = { first, second: partsOf(inner), target: inner.__game.previewStageState().target };
    }
    {
      const inner = await load('fx.particle.shock-ring');
      await ifr.contentWindow.__previewSession.retriggerTarget();
      await sleep(110);
      out.shockRing = { parts: partsOf(inner), target: inner.__game.previewStageState().target };
    }
    {
      const inner = await load('fx.firework.celebration');
      await sleep(650);
      out.firework = { parts: partsOf(inner), state: inner.__game.G.state, target: inner.__game.previewStageState().target };
    }
    {
      const inner = await load('ui.hud.combo-pulse');
      await ifr.contentWindow.__previewSession.retriggerTarget();
      await sleep(140);
      const doc = inner.document;
      const el = doc.querySelector('#combo-box');
      const num = doc.querySelector('#combo-box .combo-num');
      const cs = inner.getComputedStyle(el);
      const r = el.getBoundingClientRect();
      out.combo = {
        display: cs.display, visibility: cs.visibility, opacity: cs.opacity,
        width: r.width, height: r.height, intersects: r.right > 0 && r.bottom > 0 && r.left < inner.innerWidth && r.top < inner.innerHeight,
        num: num ? num.textContent.trim() : '',
        viewport: [inner.innerWidth, inner.innerHeight],
        target: inner.__game.previewStageState().target,
      };
    }
    ifr.remove();
    return out;
  })()`);
  assert.equal(previewFixRegression.starFlare.state, 'title', 'star-flare preview should hold title state');
  assert(previewFixRegression.starFlare.parts > 0, 'star-flare title emitter should emit during frozen preview wait: ' + previewFixRegression.starFlare.parts);
  assert.equal(previewFixRegression.overdrive.target, 'fx.overdrive.activation', 'overdrive preview target');
  assert(previewFixRegression.overdrive.first > 10, 'overdrive activation burst missing after retrigger: ' + previewFixRegression.overdrive.first);
  assert(previewFixRegression.overdrive.second > 10, 'overdrive activation burst missing after second retrigger: ' + previewFixRegression.overdrive.second);
  assert.equal(previewFixRegression.shockRing.target, 'fx.particle.shock-ring', 'shock-ring preview target');
  assert(previewFixRegression.shockRing.parts > 20, 'shock-ring should spawn a visible ring/bolt at the preview player: ' + previewFixRegression.shockRing.parts);
  assert.equal(previewFixRegression.firework.state, 'finish', 'firework preview should hold finish state');
  assert(previewFixRegression.firework.parts > 50, 'firework preview should keep bursts alive while frozen: ' + previewFixRegression.firework.parts);
  assert.equal(previewFixRegression.combo.target, 'ui.hud.combo-pulse', 'combo preview target');
  assert.equal(previewFixRegression.combo.display, 'block', 'combo HUD must stay visible at 1280px capture viewport: ' + JSON.stringify(previewFixRegression.combo));
  assert(previewFixRegression.combo.width > 40 && previewFixRegression.combo.height > 10, 'combo HUD has no layout box: ' + JSON.stringify(previewFixRegression.combo));
  assert.equal(previewFixRegression.combo.intersects, true, 'combo HUD must intersect viewport: ' + JSON.stringify(previewFixRegression.combo));
  assert.deepEqual(previewFixRegression.combo.viewport, [1280, 720], 'preview HUD regression viewport');
  evidence.previewFixRegression = previewFixRegression;

  // Five-layer isolated stage verification (post/fx/cosmetic/env/ui real entries).
  const layerChecks = [];
  const layerEntries = [
    { layer: 'post', id: 'post.bloom' },
    { layer: 'fx', id: 'fx.combat.hit' },
    { layer: 'env', id: 'env.neon.sky' },
    { layer: 'ui', id: 'ui.wardrobe.slide-in' },
  ];
  for (const { layer, id } of layerEntries) {
    const layerEntry = byId.get(id);
    assert(layerEntry && layerEntry.preview && layerEntry.preview.stage, 'five-layer entry missing stage: ' + id);
    const stageMeta = layerEntry.preview.stage;
    await page.eval(`(async () => {
      const old = document.getElementById('wb-layer-test');
      if (old) old.remove();
      const ifr = document.createElement('iframe');
      ifr.id = 'wb-layer-test';
      ifr.style.cssText = 'position:fixed;left:0;top:0;width:800px;height:450px;border:0;z-index:99999;background:#181a1e;';
      document.body.appendChild(ifr);
      await new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('layer preview load timeout: ' + ${JSON.stringify(id)})), 15000);
        ifr.addEventListener('load', () => { clearTimeout(timer); resolve(); }, { once: true });
        ifr.src = '/preview.html?id=' + encodeURIComponent(${JSON.stringify(id)}) + '&controls=0&bg=0&loop=0&sound=0';
      });
      const deadline = Date.now() + 25000;
      for (;;) {
        const st = ifr.contentWindow && ifr.contentWindow.__previewState;
        if (st && st.status === 'ready') return true;
        if (st && st.status === 'error') throw new Error('layer preview error: ' + st.message);
        if (Date.now() >= deadline) throw new Error('layer preview ready timeout: ' + ${JSON.stringify(id)});
        await new Promise(r => setTimeout(r, 80));
      }
    })()`);
    await sleep(260);
    const png = await page.send('Page.captureScreenshot', {
      format: 'png', fromSurface: true, captureBeyondViewport: false,
      clip: { x: 0, y: 0, width: 800, height: 450, scale: 1 },
    });
    const shotFile = path.join(shotsDir, 'layer-' + layer + '.png');
    fs.writeFileSync(shotFile, Buffer.from(png.data, 'base64'));
    evidence.screenshots.push(path.relative(root, shotFile).replace(/\\/g, '/'));
    const info = await page.eval(`(() => {
      const ifr = document.getElementById('wb-layer-test');
      const doc = ifr.contentDocument, win = ifr.contentWindow;
      const inner = doc.getElementById('preview-frame').contentWindow;
      const idoc = inner.document;
      const game = inner.__game;
      const eng = game.previewStageState();
      const vis = (el) => el ? inner.getComputedStyle(el).visibility : null;
      const rect = (el) => el ? el.getBoundingClientRect() : null;
      const target = ${JSON.stringify(stageMeta.targetSelector || '')} ? idoc.querySelector(${JSON.stringify(stageMeta.targetSelector || '')}) : null;
      const ctx = ${JSON.stringify(stageMeta.contextSelector || '')} ? idoc.querySelector(${JSON.stringify(stageMeta.contextSelector || '')}) : null;
      const tr = rect(target), cr = rect(ctx);
      return {
        layer: eng.layer, target: eng.target, isolated: eng.isolated, background: eng.background,
        carrier: eng.carrier, components: eng.components, context: eng.context,
        targetSelector: eng.targetSelector, contextSelector: eng.contextSelector,
        status: win.__previewState && win.__previewState.status,
        fallback: !!(win.__previewState && win.__previewState.fallback),
        stageActive: !!(win.__previewState && win.__previewState.stageActive),
        muted: !!(game.AUDIO && game.AUDIO.muted),
        wbStage: idoc.documentElement.dataset.wbStage || '',
        wbBg: idoc.documentElement.dataset.wbBg || '',
        htmlClass: idoc.documentElement.className,
        glVis: vis(idoc.getElementById('gl')), uiVis: vis(idoc.getElementById('ui')),
        targetVis: vis(target), ctxVis: vis(ctx),
        targetRect: tr ? { w: tr.width, h: tr.height } : null,
        ctxRect: cr ? { w: cr.width, h: cr.height } : null,
        loopErr: inner.__loopErr || null,
      };
    })()`);
    assert.equal(info.status, 'ready', 'five-layer status ' + layer);
    assert.equal(info.fallback, false, 'five-layer fallback ' + layer);
    assert.equal(info.stageActive, true, 'five-layer stageActive ' + layer);
    assert.equal(info.layer, layer, 'five-layer layer mismatch ' + layer);
    assert.equal(info.target, id, 'five-layer target mismatch ' + layer);
    assert.equal(info.isolated, true, 'five-layer isolated ' + layer);
    assert.equal(info.background, false, 'five-layer background ' + layer);
    assert.equal(info.muted, true, 'five-layer muted ' + layer);
    assert.equal(info.wbStage, layer, 'five-layer wbStage ' + layer);
    assert.equal(info.wbBg, '0', 'five-layer wbBg ' + layer);
    assert(info.htmlClass.includes('wb-pv-stage') && info.htmlClass.includes('wb-pv-bg-off'), 'five-layer html classes ' + layer + ': ' + info.htmlClass);
    assert.equal(info.loopErr, null, 'five-layer iframe loop error ' + layer);
    if (layer === 'ui') {
      assert.equal(info.glVis, 'hidden', 'ui isolated should hide #gl');
      assert.equal(info.uiVis, 'visible', 'ui isolated should show #ui');
      assert.equal(info.context, stageMeta.context, 'ui context mismatch');
      assert.equal(info.targetSelector, stageMeta.targetSelector, 'ui targetSelector mismatch');
      assert.equal(info.contextSelector, stageMeta.contextSelector, 'ui contextSelector mismatch');
      assert.equal(info.targetVis, 'visible', 'ui target node should be visible');
      assert.equal(info.ctxVis, 'visible', 'ui context node should be visible');
      assert(info.targetRect && info.targetRect.w > 0 && info.ctxRect && info.ctxRect.h > 0, 'ui target/context not visible in layout: ' + JSON.stringify({ targetRect: info.targetRect, ctxRect: info.ctxRect }));
    } else {
      assert.equal(info.uiVis, 'hidden', layer + ' isolated should hide #ui');
      assert.equal(info.glVis, 'visible', layer + ' isolated should show #gl');
      if (layer === 'fx') assert.equal(info.carrier, stageMeta.carrier || 'none', 'fx carrier mismatch');
      if (layer === 'env') assert.deepEqual(info.components, stageMeta.components || [], 'env components mismatch');
    }
    layerChecks.push({
      layer, id, isolated: info.isolated, carrier: info.carrier, components: info.components,
      context: info.context, targetSelector: info.targetSelector, contextSelector: info.contextSelector,
      glVis: info.glVis, uiVis: info.uiVis, targetVis: info.targetVis, screenshot: path.basename(shotFile),
    });
    await page.eval(`document.getElementById('wb-layer-test')?.remove()`);
  }
  layerChecks.push({
    layer: 'cosmetic', id: liveSuccess.entry.id, isolated: stageInitial.engine.isolated,
    carrier: stageInitial.engine.carrier, components: stageInitial.engine.components,
    context: stageInitial.engine.context, glVis: 'visible', uiVis: 'hidden', screenshot: '06-live-preview.png',
  });

  // Regression checks for ui.wardrobe.mythic-shimmer (stage CSS vs openWardrobe check) and fx.scarf.lightband (drawScarves).
  const extraStages = [];
  for (const [id, kind] of [['ui.wardrobe.mythic-shimmer', 'mythic'], ['fx.scarf.lightband', 'scarf']]) {
    const extraEntry = byId.get(id);
    assert(extraEntry && extraEntry.preview && extraEntry.preview.stage, 'extra stage entry missing: ' + id);
    await page.eval(`(async () => {
      const old = document.getElementById('wb-extra-stage'); if (old) old.remove();
      const ifr = document.createElement('iframe');
      ifr.id = 'wb-extra-stage';
      ifr.style.cssText = 'position:fixed;left:0;top:0;width:800px;height:450px;border:0;z-index:99999;background:#181a1e;';
      document.body.appendChild(ifr);
      await new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('extra preview load timeout: ' + ${JSON.stringify(id)})), 15000);
        ifr.addEventListener('load', () => { clearTimeout(timer); resolve(); }, { once: true });
        ifr.src = '/preview.html?id=' + encodeURIComponent(${JSON.stringify(id)}) + '&controls=0&bg=0&loop=0&sound=0';
      });
      const deadline = Date.now() + 25000;
      for (;;) {
        const st = ifr.contentWindow && ifr.contentWindow.__previewState;
        if (st && st.status === 'ready') return true;
        if (st && st.status === 'error') throw new Error('extra preview error: ' + st.message);
        if (Date.now() >= deadline) throw new Error('extra preview timeout: ' + ${JSON.stringify(id)});
        await new Promise(r => setTimeout(r, 80));
      }
    })()`);
    await sleep(220);
    const info = await page.eval(`(() => {
      const ifr = document.getElementById('wb-extra-stage');
      const doc = ifr.contentDocument, win = ifr.contentWindow;
      const inner = doc.getElementById('preview-frame').contentWindow;
      const g = inner.__game;
      const eng = g.previewStageState();
      const vis = (el) => el ? inner.getComputedStyle(el).visibility : null;
      const drawer = inner.document.getElementById('wardrobe-drawer');
      const banner = inner.document.getElementById('wd-hell-banner');
      const br = banner ? banner.getBoundingClientRect() : null;
      return {
        status: win.__previewState.status, fallback: !!win.__previewState.fallback, stageActive: !!win.__previewState.stageActive,
        layer: eng.layer, target: eng.target, isolated: eng.isolated, carrier: eng.carrier, muted: !!g.AUDIO.muted,
        drawerClass: drawer ? drawer.className : '', drawerHiddenClass: !!(drawer && drawer.classList.contains('hidden')),
        bannerVis: vis(banner), bannerRect: br ? { w: br.width, h: br.height } : null,
        glVis: vis(inner.document.getElementById('gl')), uiVis: vis(inner.document.getElementById('ui')),
        loopErr: inner.__loopErr || null,
      };
    })()`);
    assert.equal(info.status, 'ready', 'extra stage status ' + id);
    assert.equal(info.fallback, false, 'extra stage unexpectedly fell back ' + id + ': engine=' + JSON.stringify(info));
    assert.equal(info.stageActive, true, 'extra stage not active ' + id);
    assert.equal(info.layer, extraEntry.layer, 'extra stage layer ' + id);
    assert.equal(info.target, id, 'extra stage target ' + id);
    assert.equal(info.isolated, true, 'extra stage isolated ' + id);
    assert.equal(info.muted, true, 'extra stage muted ' + id);
    assert.equal(info.loopErr, null, 'extra stage loop error ' + id);
    if (kind === 'mythic') {
      assert.equal(info.drawerHiddenClass, false, 'mythic wardrobe drawer should be open');
      assert.equal(info.bannerVis, 'visible', 'mythic #wd-hell-banner should be visible');
      assert(info.bannerRect && info.bannerRect.w > 0 && info.bannerRect.h > 0, 'mythic banner layout missing: ' + JSON.stringify(info.bannerRect));
      assert.equal(info.uiVis, 'visible', 'mythic #ui should be visible');
      assert.equal(info.glVis, 'hidden', 'mythic #gl should be hidden');
    } else {
      assert.equal(info.carrier, 'rider', 'scarf stage carrier');
      assert.equal(info.glVis, 'visible', 'scarf #gl should be visible');
      assert.equal(info.uiVis, 'hidden', 'scarf #ui should be hidden');
    }
    const png = await page.send('Page.captureScreenshot', {
      format: 'png', fromSurface: true, captureBeyondViewport: false,
      clip: { x: 0, y: 0, width: 800, height: 450, scale: 1 },
    });
    const shotFile = path.join(shotsDir, 'layer-' + kind + '.png');
    fs.writeFileSync(shotFile, Buffer.from(png.data, 'base64'));
    evidence.screenshots.push(path.relative(root, shotFile).replace(/\\/g, '/'));
    extraStages.push({ id, kind, ...info, screenshot: path.basename(shotFile) });
    await page.eval(`document.getElementById('wb-extra-stage')?.remove()`);
  }

  // Continuous stage keeps playing with loop=1 (no discrete hard retrigger).
  const continuousState = await page.eval(`(async () => {
    const old = document.getElementById('wb-layer-test'); if (old) old.remove();
    const ifr = document.createElement('iframe');
    ifr.id = 'wb-layer-test';
    ifr.style.cssText = 'position:fixed;left:0;top:0;width:640px;height:360px;border:0;z-index:99999;';
    document.body.appendChild(ifr);
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('continuous preview load timeout')), 15000);
      ifr.addEventListener('load', () => { clearTimeout(timer); resolve(); }, { once: true });
      ifr.src = '/preview.html?id=post.bloom&controls=1&bg=0&loop=1&sound=0';
    });
    const deadline = Date.now() + 20000;
    for (;;) {
      const st = ifr.contentWindow && ifr.contentWindow.__previewState;
      if (st && st.status === 'ready') break;
      if (st && st.status === 'error') throw new Error('continuous preview error: ' + st.message);
      if (Date.now() >= deadline) throw new Error('continuous preview ready timeout');
      await new Promise(r => setTimeout(r, 80));
    }
    const doc = ifr.contentDocument, win = ifr.contentWindow;
    const inner = doc.getElementById('preview-frame').contentWindow;
    const first = { iterations: win.__previewState.iterations, gameTime: inner.__game.G.time, loop: win.__previewState.loop, stageKind: win.__previewState.stageKind, loopMs: win.__previewState.loopMs, loopChecked: doc.getElementById('preview-loop').checked };
    await new Promise(r => setTimeout(r, 2300));
    const second = { iterations: win.__previewState.iterations, gameTime: inner.__game.G.time, status: win.__previewState.status, loopErr: inner.__loopErr || null };
    ifr.remove();
    return { first, second };
  })()`);
  assert.equal(continuousState.first.stageKind, 'continuous', 'post.bloom stage should be continuous');
  assert.equal(continuousState.first.loop, true, 'continuous preview loop pref should be on');
  assert.equal(continuousState.first.loopChecked, true, 'continuous preview loop checkbox should be checked');
  assert.equal(continuousState.first.iterations, 1, 'continuous preview initial iterations');
  assert.equal(continuousState.second.iterations, 1, 'continuous preview should not hard-retrigger with loop=1: ' + JSON.stringify(continuousState));
  assert(continuousState.second.gameTime > continuousState.first.gameTime + 1.0, 'continuous preview animation time did not advance: ' + JSON.stringify(continuousState));
  assert.equal(continuousState.second.status, 'ready', 'continuous preview status after wait');
  assert.equal(continuousState.second.loopErr, null, 'continuous preview loop error');

  // Preferences persist across preview.html reloads and clear back to defaults.
  const prefsPersist = await page.eval(`(async () => {
    const old = document.getElementById('wb-layer-test'); if (old) old.remove();
    localStorage.setItem('workbench.preview', JSON.stringify({ background: true, loop: false, sound: true }));
    const ifr = document.createElement('iframe');
    ifr.id = 'wb-layer-test';
    ifr.style.cssText = 'position:fixed;left:0;top:0;width:640px;height:360px;border:0;z-index:99999;';
    document.body.appendChild(ifr);
    const load = (src) => new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('prefs preview load timeout')), 15000);
      ifr.addEventListener('load', () => { clearTimeout(timer); resolve(); }, { once: true });
      ifr.src = src;
    });
    const waitReady = async () => {
      const deadline = Date.now() + 20000;
      for (;;) {
        const st = ifr.contentWindow && ifr.contentWindow.__previewState;
        if (st && st.status === 'ready') return st;
        if (st && st.status === 'error') throw new Error('prefs preview error: ' + st.message);
        if (Date.now() >= deadline) throw new Error('prefs preview ready timeout');
        await new Promise(r => setTimeout(r, 80));
      }
    };
    const readState = () => {
      const doc = ifr.contentDocument, win = ifr.contentWindow;
      const inner = doc.getElementById('preview-frame').contentWindow;
      const eng = inner.__game.previewStageState();
      return {
        bgChecked: doc.getElementById('preview-bg').checked,
        loopChecked: doc.getElementById('preview-loop').checked,
        soundChecked: doc.getElementById('preview-sound').checked,
        engine: eng,
        muted: !!(inner.__game.AUDIO && inner.__game.AUDIO.muted),
        status: win.__previewState.status,
      };
    };
    await load('/preview.html?id=post.bloom&controls=1');
    await waitReady();
    const stored = readState();
    localStorage.removeItem('workbench.preview');
    await load('/preview.html?id=post.bloom&controls=1');
    await waitReady();
    const cleared = readState();
    ifr.remove();
    return { stored, cleared };
  })()`);
  assert.equal(prefsPersist.stored.bgChecked, true, 'stored background pref not applied');
  assert.equal(prefsPersist.stored.loopChecked, false, 'stored loop pref not applied');
  assert.equal(prefsPersist.stored.soundChecked, true, 'stored sound pref not applied');
  assert.equal(prefsPersist.stored.engine.background, true, 'stored background pref did not enable background');
  assert.equal(prefsPersist.stored.muted, false, 'stored sound pref did not unmute');
  assert.equal(prefsPersist.cleared.bgChecked, false, 'default background should be off');
  assert.equal(prefsPersist.cleared.loopChecked, true, 'default loop should be on');
  assert.equal(prefsPersist.cleared.soundChecked, false, 'default sound should be off');
  assert.equal(prefsPersist.cleared.engine.background, false, 'cleared prefs did not restore isolated default');
  assert.equal(prefsPersist.cleared.muted, true, 'cleared prefs did not restore mute default');

  // Recipe failure after fallback reports error (never fake ready) and retry can recover.
  const errorRecovery = await page.eval(`(async () => {
    const mod = await import('/preview-controller.js');
    const old = document.getElementById('wb-layer-test'); if (old) old.remove();
    const ifr = document.createElement('iframe');
    ifr.id = 'wb-layer-test';
    ifr.style.cssText = 'position:fixed;left:0;top:0;width:640px;height:360px;border:0;z-index:99999;';
    document.body.appendChild(ifr);
    const entry = ${JSON.stringify(postEntry)};
    entry.preview.steps = [{ op: 'waitReady' }, { op: 'waitState', state: 'results', timeoutMs: 120 }];
    let last = null;
    const session = new mod.PreviewSession({
      frame: ifr, entry, forcePrefs: { background: false, loop: false, sound: false },
      onUpdate: (s) => { last = s; },
    });
    await session.start();
    const failed = { status: session.status, message: session.message, fallback: session.fallback, snapshotStatus: last && last.status, snapshotMessage: last && last.message, loopErr: ifr.contentWindow && ifr.contentWindow.__loopErr || null };
    entry.preview.steps = [{ op: 'waitReady' }, { op: 'setQuality', id: 'fast' }, { op: 'wait', ms: 10 }];
    await session.restart();
    const recovered = { status: session.status, fallback: session.fallback, stageActive: session.stageActive, message: session.message, iterations: session.iterations };
    session.destroy();
    ifr.remove();
    return { failed, recovered };
  })()`);
  assert.equal(errorRecovery.failed.status, 'error', 'recipe failure should end in error status: ' + JSON.stringify(errorRecovery));
  assert(/waitState/.test(errorRecovery.failed.message) && /timed out/.test(errorRecovery.failed.message), 'recipe error message missing reason: ' + errorRecovery.failed.message);
  assert(errorRecovery.failed.snapshotStatus === 'error', 'recipe failure emitted non-error status: ' + JSON.stringify(errorRecovery));
  assert.equal(errorRecovery.recovered.status, 'ready', 'retry after recipe error did not recover: ' + JSON.stringify(errorRecovery));
  assert.equal(errorRecovery.recovered.fallback, false, 'recovered retry should use stage again');
  assert.equal(errorRecovery.recovered.stageActive, true, 'recovered retry stageActive');

  evidence.stage = {
    id: liveSuccess.entry.id,
    kind: liveStage.kind,
    frozen: frozenEvidence,
    initial: { engine: stageInitial.engine, muted: stageInitial.muted, note: stageInitial.noteText },
    pause: { pausedTime, pausedAfterTime: pausedAfter.gameTime, resumedTime, resumedAfterTime: resumedAfter.gameTime },
    loop: loopStageInfo,
    click: { iterationsBefore: beforeClick.iterations, iterationsAfter: afterClick.iterations, sameDocument: afterClick.timeOrigin === beforeClick.timeOrigin },
    background: { onIterations: bgOn.iterations, offIterations: bgOff.iterations, sameDocument: bgOn.timeOrigin === beforeBg.timeOrigin && bgOff.timeOrigin === beforeBg.timeOrigin, persisted: bgOff.storage },
    sound: { mutedDefault: true, unmutedOnToggle: !soundOn.muted, mutedOffToggle: soundOff.muted, persisted: soundOff.storage },
    fallback: { badge: fallbackState.badgeText, note: fallbackState.noteText, enabled: fallbackState.engine.enabled },
    fallbackLoop: { beforeIterations: fallbackState.iterations, afterIterations: fallbackLoop.iterations, sameDocument: fallbackLoop.timeOrigin === fallbackState.timeOrigin, loopOffIterations: fallbackLoopOff.iterations },
    uiErrorRecovery: { errorText: uiErrorState.errorText.slice(0, 200), errorFallback: uiErrorState.fallback, recovered: { statusState: uiRecovered.statusState, stage: uiRecovered.stage, fallback: uiRecovered.fallback, wrapVisible: uiRecovered.wrapVisible, clickVisible: uiRecovered.clickVisible } },
    standalone: { first: standalone.first, scene: standalone.scene },
    layers: layerChecks,
    extraStages,
    loopOff: { iterations: loopOffIterations, afterWait: loopOffAfterWait.iterations, clickWithLoopOff: clickWithLoopOff.iterations },
    continuous: continuousState,
    prefsPersist,
    errorRecovery,
  };

  // Final loop error / console error assertions.
  const mainLoopErr = await page.eval('window.__loopErr || null');
  assert.equal(mainLoopErr, null, 'workbench window.__loopErr present: ' + mainLoopErr);
  const iframeLoopErr = await page.eval(`(() => {
    const f = document.getElementById('preview-frame');
    if (!f || !f.contentWindow) return null;
    return f.contentWindow.__loopErr || null;
  })()`);
  assert.equal(iframeLoopErr, null, 'iframe __loopErr present: ' + iframeLoopErr);

  const pageErrors = page.errors();
  evidence.pageErrors = pageErrors;
  assert.equal(pageErrors.length, 0, 'page/console errors:\n' + pageErrors.join('\n'));

  // shots CLI: help text, isolated stage vs --scene, and --changed selection on the isolated fixture.
  const shotsHelp = spawnSync(process.execPath, [path.join(root, 'tools/workbench/lib/shots.mjs'), '--help'], { encoding: 'utf8', timeout: 30000 });
  assert.equal(shotsHelp.status, 0, 'shots --help exit: ' + shotsHelp.stderr);
  assert(/--scene/.test(shotsHelp.stdout), 'shots help missing --scene: ' + shotsHelp.stdout);
  assert(/--changed/.test(shotsHelp.stdout), 'shots help missing --changed: ' + shotsHelp.stdout);
  const runFixtureShots = (args) => spawnSync(process.execPath, [path.join(fixtureRoot, 'tools/workbench/lib/shots.mjs'), ...args], {
    cwd: fixtureRoot, encoding: 'utf8', timeout: 120000, env: { ...process.env },
  });
  const fixtureSnap = JSON.parse(fs.readFileSync(path.join(fixtureRoot, 'tools/workbench/data/vfx.snapshot.json'), 'utf8'));
  const fixtureHex = String(fixtureSnap.fingerprint || '').replace(/^sha256:/, '');
  const fixtureBloomWebp = path.join(fixtureRoot, 'tools/workbench/data/media', fixtureHex, 'post.bloom.webp');
  fs.rmSync(fixtureBloomWebp, { force: true });
  const stageShot = runFixtureShots(['--id', 'post.bloom']);
  assert.equal(stageShot.status, 0, 'shots default stage failed: ' + stageShot.stdout + '\n' + stageShot.stderr);
  assert(/generated .*post\.bloom\.webp/.test(stageShot.stdout), 'shots default log missing generated post.bloom: ' + stageShot.stdout);
  assert(fs.existsSync(fixtureBloomWebp), 'shots default did not write post.bloom.webp');
  const stageBuf = fs.readFileSync(fixtureBloomWebp);
  assert.equal(stageBuf.subarray(0, 4).toString('latin1'), 'RIFF', 'stage webp RIFF');
  assert.equal(stageBuf.subarray(8, 12).toString('latin1'), 'WEBP', 'stage webp WEBP');
  const sceneShot = runFixtureShots(['--id', 'post.bloom', '--scene']);
  assert.equal(sceneShot.status, 0, 'shots --scene failed: ' + sceneShot.stdout + '\n' + sceneShot.stderr);
  assert(/generated .*· scene/.test(sceneShot.stdout), 'shots --scene log missing scene marker: ' + sceneShot.stdout);
  const sceneBuf = fs.readFileSync(fixtureBloomWebp);
  assert(sceneBuf.length > 1000, 'scene capture too small: ' + sceneBuf.length);
  assert(!sceneBuf.equals(stageBuf), 'shots --scene produced identical bytes to isolated stage');
  const fixtureCatalogPath = path.join(fixtureRoot, 'tools/workbench/data/vfx.catalog.json');
  const originalCatalogRaw = fs.readFileSync(fixtureCatalogPath, 'utf8');
  const fixtureCatalog = JSON.parse(originalCatalogRaw);
  const fixtureBloom = fixtureCatalog.entries.find(e => e.id === 'post.bloom');
  assert(fixtureBloom && fixtureBloom.preview && fixtureBloom.preview.stage, 'fixture post.bloom stage missing');
  fixtureBloom.preview.stage.loopMs = 2100;
  fs.writeFileSync(fixtureCatalogPath, JSON.stringify(fixtureCatalog, null, 2) + '\n');
  let changedShot;
  try {
    changedShot = runFixtureShots(['--changed']);
  } finally {
    fs.writeFileSync(fixtureCatalogPath, originalCatalogRaw);
  }
  assert.equal(changedShot.status, 0, 'shots --changed failed: ' + changedShot.stdout + '\n' + changedShot.stderr);
  assert(/generated .*post\.bloom\.webp/.test(changedShot.stdout), 'shots --changed did not capture changed live entry: ' + changedShot.stdout);
  assert(!/generated .*cos\.boost/.test(changedShot.stdout), 'shots --changed captured unrelated entry: ' + changedShot.stdout);
  evidence.shots = {
    helpHasScene: /--scene/.test(shotsHelp.stdout),
    helpHasChanged: /--changed/.test(shotsHelp.stdout),
    stageBytes: stageBuf.length,
    sceneBytes: sceneBuf.length,
    stageLog: stageShot.stdout.trim().split('\n').slice(-2),
    sceneLog: sceneShot.stdout.trim().split('\n').slice(-2),
    changedLog: changedShot.stdout.trim().split('\n'),
  };

  evidence.ok = true;
  evidence.ui.live = {
    id: liveSuccess.entry.id,
    proof: liveSuccess.attempt.proof,
    statusText: liveSuccess.attempt.statusText,
    state: liveSuccess.attempt.state,
    parts: liveSuccess.attempt.parts,
    markers: liveSuccess.attempt.markers,
    selectedMode: liveSuccess.attempt.selection,
    controls: previewControls,
  };
  console.log(JSON.stringify({
    fixtureCommits: evidence.fixture.commits,
    builds: { first: evidence.builds.first, repeat: evidence.builds.repeat, changed: evidence.builds.changed },
    catalog: evidence.api.catalog,
    diff: evidence.api.diff,
    live: { id: liveSuccess.entry.id, proof: liveSuccess.attempt.proof, statusText: liveSuccess.attempt.statusText, parts: liveSuccess.attempt.parts },
    stage: { kind: evidence.stage.kind, loop: evidence.stage.loop, click: evidence.stage.click, fallback: evidence.stage.fallback.badge, layers: evidence.stage.layers.map(l => l.layer + ':' + l.id) },
    shots: evidence.shots ? { stageBytes: evidence.shots.stageBytes, sceneBytes: evidence.shots.sceneBytes, changed: evidence.shots.changedLog.slice(-2) } : null,
    imageOnly: evidence.imageOnly,
    screenshots: evidence.screenshots,
    pageErrors,
  }, null, 2));
} catch (err) {
  evidence.ok = false;
  evidence.error = err && err.stack || String(err);
  console.error('WORKBENCH E2E FAILED:', err && err.stack || err);
  if (page) {
    try { console.error('page errors:', page.errors()); } catch {}
  }
  process.exitCode = 1;
} finally {
  if (page) {
    try { evidence.pageErrors = page.errors(); } catch {}
    try { page.ws.close(); } catch {}
  }
  if (browserProc) { try { browserProc.kill(); } catch {} }
  if (server) { try { server.kill(); } catch {} }
  if (userDir) {
    await sleep(300);
    try { fs.rmSync(userDir, { recursive: true, force: true }); } catch {}
  }
  evidence.server = { port, stdout: serverOut.stdout.slice(-2000), stderr: serverOut.stderr.slice(-2000) };
  evidence.finishedAt = new Date().toISOString();
  try {
    fs.mkdirSync(artifactRoot, { recursive: true });
    fs.writeFileSync(evidencePath, JSON.stringify(evidence, null, 2));
  } catch {}
}

if (process.exitCode) console.error('see ' + path.relative(root, evidencePath));
else console.log('WORKBENCH E2E OK');
