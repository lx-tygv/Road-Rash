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
  assert.deepEqual(snap1.coverage?.cosmeticPresets, { expected: 24, mapped: 24 }, 'snapshot cosmeticPresets');
  for (const [id, e] of Object.entries(snap1.entries)) assert.equal(e.validation?.ok, true, 'snapshot validation failed: ' + id + ' ' + JSON.stringify(e.validation?.warnings));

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

  for (const [method, p] of [['POST', '/api/overview'], ['PUT', '/api/snapshot'], ['DELETE', '/'], ['PATCH', '/api/diff']]) {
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
  assert.equal(overview.snapshot?.cosmeticPresets?.expected, 24, 'overview cosmetic expected');
  assert.equal(overview.snapshot?.cosmeticPresets?.mapped, 24, 'overview cosmetic mapped');
  assert.equal(overview.snapshot?.mapsAtmosphere?.expected, 4, 'overview atmosphere expected');
  assert.equal(overview.snapshot?.mapsAtmosphere?.mapped, 4, 'overview atmosphere mapped');
  assert.deepEqual((overview.maps || []).map(m => m.id), ['neon', 'yunque', 'chixiu', 'youchao'], 'overview maps ids');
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
  assert.equal(layerCounts.cosmetic, 24, 'catalog cosmetic count');
  assert.deepEqual(cosmeticGroupCounts, { fxBoost: 6, fxCombat: 6, fxAura: 5, weapon: 7 }, 'cosmetic group counts 6/6/5/7');
  assert.equal(cosmeticSourceIds.size, 24, 'unique cosmetic sourceIds 24');
  for (const k of Object.keys(layerCounts)) assert.equal(catalogPayload.snapshot.coverage?.layers?.[k], layerCounts[k], 'snapshot coverage count ' + k);
  for (const id of ['env.neon.atmosphere', 'env.yunque.atmosphere', 'env.chixiu.atmosphere', 'env.youchao.atmosphere']) {
    assert(catalogPayload.entries.some(e => e.id === id), 'catalog missing exact atmosphere id ' + id);
  }
  const byId = new Map(catalogPayload.entries.map(e => [e.id, e]));
  const targetEntry = byId.get(targetEntryId);
  assert(targetEntry && targetEntry.summary.includes(summaryMarker), 'catalog overlay missing modified summary for ' + targetEntryId);
  apiEvidence.catalog = {
    entries: catalogPayload.entries.length,
    layers: layerCounts,
    cosmeticGroups: cosmeticGroupCounts,
    mediaMapped: Object.values(catalogPayload.media).filter(Boolean).length,
    live: catalogPayload.entries.filter(e => e.preview.mode === 'live').length,
    imageOnly: catalogPayload.entries.filter(e => e.preview.mode === 'image-only').length,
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
  assert(imageOnlyEntries.length > 0, 'catalog must contain at least one image-only entry');
  const imageOnlyEntry = imageOnlyEntries.find(e => e.status !== 'deprecated') || imageOnlyEntries[0];
  const previewIds = await waitIds(ids => ids.every(id => byId.get(id)?.preview?.mode === 'image-only'), 'preview filter image-only');
  if (imageOnlyEntry.status === 'deprecated') {
    assert((await page.eval(`window.__wbE2E.setFilter('#filter-status', ['deprecated'])`)).ok, 'set status filter deprecated failed');
    const depIds = await waitIds(ids => ids.every(id => byId.get(id)?.preview?.mode === 'image-only' && byId.get(id)?.status === 'deprecated'), 'preview image-only + deprecated');
    assert(depIds.includes(imageOnlyEntry.id), 'image-only deprecated filter should show ' + imageOnlyEntry.id + '; visible=' + JSON.stringify(depIds));
  } else {
    assert(previewIds.includes(imageOnlyEntry.id), 'image-only filter should show ' + imageOnlyEntry.id + '; visible=' + JSON.stringify(previewIds));
  }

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
  evidence.ui.catalog.filters = { layerCount: layerIds.length, statusActiveCount: statusIds.length, previewImageOnlyCount: previewIds.length, tagCheck };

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
  })()`), 10000, 'diff explicit A/B');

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

  // Image-only entry fallback.
  const imgSelection = await selectEntry(imageOnlyEntry.id, imageOnlyEntry.name);
  await waitFor(() => page.eval(`(() => {
    const ph = document.querySelector('#preview-placeholder[data-mode="image-only"]');
    if (!ph) return false;
    const r = ph.getBoundingClientRect();
    const cs = getComputedStyle(ph);
    return r.width > 0 && r.height > 0 && cs.display !== 'none' && cs.visibility !== 'hidden' && (ph.textContent || '').trim().length > 0;
  })()`), 8000, 'image-only placeholder');
  const imgOnlyInfo = await page.eval(`(() => {
    const ph = document.querySelector('#preview-placeholder[data-mode="image-only"]');
    const frame = document.querySelector('#entry-detail iframe#preview-frame');
    const frameVisible = !!(frame && frame.getBoundingClientRect().width > 0 && frame.getBoundingClientRect().height > 0 && getComputedStyle(frame).display !== 'none' && !frame.hidden);
    return {
      mode: ph ? ph.getAttribute('data-mode') : null,
      reason: (ph?.textContent || '').trim(),
      hasFrame: !!frame,
      frameVisible,
      imgs: [...(ph ? ph.querySelectorAll('img') : [])].map(i => ({ src: i.getAttribute('src') || '', loaded: i.complete && i.naturalWidth > 0 })),
      status: (document.getElementById('preview-status')?.textContent || '').trim(),
    };
  })()`);
  assert.equal(imgOnlyInfo.mode, 'image-only', 'placeholder data-mode');
  assert(imgOnlyInfo.reason.length >= 4, 'image-only placeholder reason empty');
  assert(!imgOnlyInfo.frameVisible, 'image-only entry rendered visible live iframe');
  const imgMappedUrl = catalogPayload.media[imageOnlyEntry.id] || null;
  for (const im of imgOnlyInfo.imgs) {
    if (imgMappedUrl) assert(im.src.includes('/api/media/') || im.src.startsWith('data:'), 'image-only img unexpected src ' + im.src);
    else assert(!/\/api\/media\/|\.webp|\.png|\.jpg/i.test(im.src), 'image-only entry shows fake screenshot img: ' + im.src);
  }
  evidence.imageOnly = {
    id: imageOnlyEntry.id, selection: imgSelection, mode: imgOnlyInfo.mode,
    reason: imgOnlyInfo.reason.slice(0, 250), frameVisible: imgOnlyInfo.frameVisible,
    hasFrame: imgOnlyInfo.hasFrame, imgs: imgOnlyInfo.imgs, mappedUrl: imgMappedUrl,
  };
  await sleep(120);
  await shot('05-image-only');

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
    const ids = ['preview-frame', 'preview-run', 'preview-reset', 'preview-open', 'preview-status'];
    const out = {};
    for (const id of ids) out[id] = !!document.getElementById(id);
    return out;
  })()`);
  for (const [id, ok] of Object.entries(previewControls)) assert(ok, 'live detail missing hook #' + id);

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
