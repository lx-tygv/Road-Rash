// Road Rash visualization workbench — zero-dependency local HTTP server.
// Read-only GET endpoints: static workbench assets, the built game, and JSON APIs.
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import * as extractLib from './lib/extract.mjs';
import * as snapshotLib from './lib/snapshot.mjs';
import * as diffLib from './lib/diff.mjs';
import * as gitLib from './lib/git.mjs';

export const DEFAULT_HOST = '127.0.0.1';
export const DEFAULT_PORT = 4173;
export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

const CHANGELOG_REL = 'tools/workbench/data/changelog.md';
const MEDIA_REL_FALLBACK = 'tools/workbench/data/media';
const LAYER_ORDER = ['post', 'fx', 'cosmetic', 'env', 'ui'];
const SNAPSHOT_STATUSES = ['clean', 'working tree', 'stale', 'error'];
const ID_RE = /^(post|fx|cos|env|ui)(\.[a-z0-9][a-z0-9_-]*)+$/;
const REV_HEX_RE = /^[0-9a-f]{4,40}$/i;
const PLATES_MANIFEST_REL = 'tools/workbench/data/plates.json';
const PLATES_REL = 'tools/workbench/data/plates';
const PLATE_LAYERS = ['post', 'env', 'hud'];
const PLATE_PATH_RE = /^\/api\/plates\/([a-z0-9-]+)\/([a-z0-9-]+)\.webp$/;
const PLATE_SCENE_KEY_RE = /^[a-z0-9]+(\.[a-z0-9-]+)+$/;
const MEDIA_PATH_RE = /^\/api\/media\/([0-9a-f]{64})\/([^/]+)\.webp$/;
const MAX_SOURCE_LINES = 500;
const MAX_SOURCE_BYTES = 128 * 1024;

const STATIC_FILES = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/app.js': ['app.js', 'text/javascript; charset=utf-8'],
  '/style.css': ['style.css', 'text/css; charset=utf-8'],
  '/recipe.js': ['recipe.js', 'text/javascript; charset=utf-8'],
  '/preview-controller.js': ['preview-controller.js', 'text/javascript; charset=utf-8'],
  '/preview.html': ['preview.html', 'text/html; charset=utf-8'],
};

class ApiError extends Error {
  constructor(status, code, message) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

function errorMessage(err) {
  if (err && typeof err.message === 'string' && err.message) return err.message;
  return String(err);
}

function normalizeSnapshotStatus(value) {
  return SNAPSHOT_STATUSES.includes(value) ? value : 'error';
}

function normalizeDate(value) {
  if (typeof value !== 'string') return '';
  const m = /^(\d{4}-\d{2}-\d{2})/.exec(value.trim());
  return m ? m[1] : value.trim().slice(0, 10);
}

function toArray(value) {
  return Array.isArray(value) ? value : [];
}

// ---------------------------------------------------------------------------
// Source maps metadata (parsed from src/maps/*.js + registry.js; no hardcoded names/lengths)
// ---------------------------------------------------------------------------

function skipComment(src, i) {
  if (src[i] === '/' && src[i + 1] === '/') {
    let j = i + 2;
    while (j < src.length && src[j] !== '\n') j++;
    return j;
  }
  if (src[i] === '/' && src[i + 1] === '*') {
    const j = src.indexOf('*/', i + 2);
    return j < 0 ? src.length : j + 2;
  }
  return i;
}

function skipSpaceComments(src, i) {
  while (i < src.length) {
    const c = src[i];
    if (c === ' ' || c === '\t' || c === '\n' || c === '\r' || c === '\f' || c === '\v') { i++; continue; }
    if (c === '/' && (src[i + 1] === '/' || src[i + 1] === '*')) {
      const j = skipComment(src, i);
      if (j > i) { i = j; continue; }
    }
    break;
  }
  return i;
}

function skipQuoted(src, i) {
  const q = src[i];
  if (q === '`') return skipTemplate(src, i);
  i++;
  while (i < src.length) {
    const c = src[i];
    if (c === '\\') { i += 2; continue; }
    if (c === q) return i + 1;
    i++;
  }
  return i;
}

function skipTemplate(src, i) {
  i++;
  while (i < src.length) {
    const c = src[i];
    if (c === '\\') { i += 2; continue; }
    if (c === '`') return i + 1;
    if (c === '$' && src[i + 1] === '{') { i = skipBalanced(src, i + 1); continue; }
    i++;
  }
  return i;
}

function skipBalanced(src, i) {
  const open = src[i];
  if (open !== '{' && open !== '[' && open !== '(') return i;
  let depth = 0;
  while (i < src.length) {
    const c = src[i];
    if (c === '/' && (src[i + 1] === '/' || src[i + 1] === '*')) { i = skipComment(src, i); continue; }
    if (c === "'" || c === '"' || c === '`') { i = skipQuoted(src, i); continue; }
    if (c === '{' || c === '[' || c === '(') { depth++; i++; continue; }
    if (c === '}' || c === ']' || c === ')') {
      depth--;
      i++;
      if (depth <= 0) return i;
      continue;
    }
    i++;
  }
  return i;
}

function parseStringLiteral(raw) {
  const s = String(raw || '').trim();
  if (!s) return '';
  const q = s[0];
  if (q !== "'" && q !== '"' && q !== '`') return s;
  const end = skipQuoted(s, 0);
  if (end <= 1) return '';
  const body = s.slice(1, end - 1);
  if (q === '`' && body.includes('${')) return body;
  return body
    .replace(/\\(['"`\\])/g, '$1')
    .replace(/\\n/g, '\n')
    .replace(/\\r/g, '\r')
    .replace(/\\t/g, '\t');
}

function scanValueEnd(src, i) {
  while (i < src.length) {
    const c = src[i];
    if (c === '/' && (src[i + 1] === '/' || src[i + 1] === '*')) {
      const j = skipComment(src, i);
      if (j > i) { i = j; continue; }
    }
    if (c === "'" || c === '"' || c === '`') { i = skipQuoted(src, i); continue; }
    if (c === '{' || c === '[' || c === '(') { i = skipBalanced(src, i); continue; }
    if (c === ',' || c === '}' || c === ']' || c === ')') return i;
    i++;
  }
  return i;
}

function parseObjectProps(inner) {
  const props = Object.create(null);
  let i = 0;
  while (i < inner.length) {
    i = skipSpaceComments(inner, i);
    if (i >= inner.length) break;
    if (inner[i] === ',') { i++; continue; }
    if (inner[i] === '}' || inner[i] === ']' || inner[i] === ')') { i++; continue; }
    let key = null;
    const c = inner[i];
    if (c === "'" || c === '"' || c === '`') {
      const end = skipQuoted(inner, i);
      key = parseStringLiteral(inner.slice(i, end));
      i = end;
    } else {
      const m = /^[A-Za-z_$][A-Za-z0-9_$]*/.exec(inner.slice(i));
      if (!m) { i++; continue; }
      key = m[0];
      i += key.length;
    }
    i = skipSpaceComments(inner, i);
    if (inner[i] !== ':') continue;
    i++;
    i = skipSpaceComments(inner, i);
    const start = i;
    i = scanValueEnd(inner, i);
    if (key) props[key] = inner.slice(start, i).trim();
    if (inner[i] === ',') i++;
  }
  return props;
}

function readDeclarationValue(text, pos) {
  pos = skipSpaceComments(text, pos);
  if (pos >= text.length) return '';
  const c = text[pos];
  if (c === '{' || c === '[' || c === '(') {
    const end = skipBalanced(text, pos);
    return text.slice(pos, end);
  }
  if (c === "'" || c === '"' || c === '`') {
    const end = skipQuoted(text, pos);
    return text.slice(pos, end);
  }
  let end = pos;
  while (end < text.length && text[end] !== ';' && text[end] !== '\n' && text[end] !== '\r') end++;
  return text.slice(pos, end).trim();
}

function resolveIdentifier(name, ctx) {
  if (!ctx || !Array.isArray(ctx.files)) return null;
  const safeName = String(name).replace(/[^A-Za-z0-9_$]/g, '\\$&');
  const re = new RegExp(`(?:^|\\n)[ \\t]*(?:const|let|var)\\s+${safeName}\\s*=`, 'g');
  for (const file of ctx.files) {
    re.lastIndex = 0;
    const m = re.exec(file.text);
    if (!m) continue;
    const eqIndex = m.index + m[0].length - 1;
    const raw = readDeclarationValue(file.text, eqIndex + 1);
    if (raw) return { raw, file: file.file };
  }
  return null;
}

function resolveStringValue(raw, ctx, depth = 0) {
  const s = String(raw || '').trim();
  if (!s || depth > 4) return '';
  if (s[0] === "'" || s[0] === '"' || s[0] === '`') return parseStringLiteral(s);
  if (/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(s)) {
    const decl = resolveIdentifier(s, ctx);
    if (decl) return resolveStringValue(decl.raw, ctx, depth + 1);
  }
  return '';
}

function resolveNumberValue(raw, ctx, depth = 0) {
  const s = String(raw || '').trim();
  if (!s || depth > 4) return 0;
  if (/^-?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/.test(s)) {
    const n = Number(s);
    return Number.isFinite(n) ? n : 0;
  }
  if (/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(s)) {
    const decl = resolveIdentifier(s, ctx);
    if (decl) return resolveNumberValue(decl.raw, ctx, depth + 1);
  }
  return 0;
}

function countArrayElements(arrText) {
  const s = String(arrText || '').trim();
  const open = s.indexOf('[');
  if (open < 0) return 0;
  let count = 0;
  let hasElement = false;
  let depth = 0;
  for (let i = open + 1; i < s.length; i++) {
    const c = s[i];
    if (c === '/' && (s[i + 1] === '/' || s[i + 1] === '*')) {
      const j = skipComment(s, i);
      if (j > i) { i = j - 1; continue; }
    }
    if (c === "'" || c === '"' || c === '`') {
      i = skipQuoted(s, i) - 1;
      hasElement = true;
      continue;
    }
    if (c === '[' || c === '{' || c === '(') { depth++; hasElement = true; continue; }
    if (c === ']') {
      if (depth === 0) break;
      depth--;
      continue;
    }
    if (c === '}' || c === ')') { depth = Math.max(0, depth - 1); continue; }
    if (c === ',' && depth === 0) {
      if (hasElement) count++;
      hasElement = false;
      continue;
    }
    if (c !== ' ' && c !== '\t' && c !== '\n' && c !== '\r' && c !== '\f' && c !== '\v') hasElement = true;
  }
  if (hasElement) count++;
  return count;
}

function resolveCountValue(raw, ctx, depth = 0) {
  const s = String(raw || '').trim();
  if (!s || depth > 4) return 0;
  if (s[0] === '[') return countArrayElements(s);
  if (/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(s)) {
    const decl = resolveIdentifier(s, ctx);
    if (decl) return resolveCountValue(decl.raw, ctx, depth + 1);
  }
  return 0;
}

function parseStringArray(raw) {
  const out = [];
  const re = /'((?:\\.|[^'\\])*)'|"((?:\\.|[^"\\])*)"/g;
  let m;
  while ((m = re.exec(String(raw || '')))) {
    out.push((m[1] !== undefined ? m[1] : m[2]).replace(/\\(['"\\])/g, '$1'));
  }
  return out;
}

function parseDefineMap(text, ctx) {
  const m = /\bdefineMap\s*\(\s*\{/.exec(text);
  if (!m) return null;
  const braceIndex = m.index + m[0].length - 1;
  const end = skipBalanced(text, braceIndex);
  if (end <= braceIndex + 1) return null;
  const inner = text.slice(braceIndex + 1, end - 1);
  const props = parseObjectProps(inner);
  const id = resolveStringValue(props.id, ctx);
  if (!id) return null;
  const name = resolveStringValue(props.name, ctx) || id;
  const en = resolveStringValue(props.en, ctx);
  const length = resolveNumberValue(props.length, ctx);
  const districts = resolveCountValue(props.districts, ctx);
  let sectors = resolveCountValue(props.sectors, ctx);
  if (!sectors && props.segmentCount) sectors = resolveNumberValue(props.segmentCount, ctx);
  return { id, name, en, length, districts, sectors };
}

function parseMaps(root) {
  const mapsDir = path.join(root, 'src', 'maps');
  let files = [];
  try {
    files = fs.readdirSync(mapsDir).filter(f => f.endsWith('.js')).sort();
  } catch {
    return [];
  }
  const mapPool = [];
  for (const file of files) {
    if (file === 'registry.js') continue;
    try {
      mapPool.push({ file: `src/maps/${file}`, text: fs.readFileSync(path.join(mapsDir, file), 'utf8') });
    } catch { /* skip unreadable map file */ }
  }
  const ctxFiles = [...mapPool];
  try {
    const engineDir = path.join(root, 'src', 'engine');
    for (const file of fs.readdirSync(engineDir).filter(f => f.endsWith('.js')).sort()) {
      try {
        ctxFiles.push({ file: `src/engine/${file}`, text: fs.readFileSync(path.join(engineDir, file), 'utf8') });
      } catch { /* skip unreadable engine file */ }
    }
  } catch { /* engine directory optional for map resolution */ }
  const ctx = { files: ctxFiles };

  const parsed = [];
  for (const item of mapPool) {
    const def = parseDefineMap(item.text, ctx);
    if (def) parsed.push(def);
  }

  let registryOrder = [];
  if (files.includes('registry.js')) {
    try {
      const registryText = fs.readFileSync(path.join(mapsDir, 'registry.js'), 'utf8');
      const m = /(?:^|\n)[ \t]*(?:const|let|var)\s+MAP_IDS\s*=/.exec(registryText);
      if (m) {
        const eqIndex = m.index + m[0].length - 1;
        registryOrder = parseStringArray(readDeclarationValue(registryText, eqIndex + 1));
      }
    } catch { /* fall back to file order */ }
  }

  const byId = new Map();
  for (const def of parsed) if (!byId.has(def.id)) byId.set(def.id, def);
  const ordered = [];
  for (const id of registryOrder) {
    const def = byId.get(id);
    if (def) { ordered.push(def); byId.delete(id); }
  }
  for (const def of parsed) {
    if (byId.has(def.id)) { ordered.push(def); byId.delete(def.id); }
  }
  return ordered.map(({ id, name, en, length, districts, sectors }) => ({ id, name, en, length, districts, sectors }));
}

// ---------------------------------------------------------------------------
// Project metadata, scripts, changelog
// ---------------------------------------------------------------------------

function readPackageJson(root) {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
    return pkg && typeof pkg === 'object' ? pkg : null;
  } catch {
    return null;
  }
}

function readProjectMeta(root) {
  const pkg = readPackageJson(root);
  const name = pkg && typeof pkg.name === 'string' && pkg.name.trim() ? pkg.name.trim() : 'road-rash';
  let description = pkg && typeof pkg.description === 'string' ? pkg.description.trim() : '';
  if (!description) {
    try {
      const readme = fs.readFileSync(path.join(root, 'README.md'), 'utf8').replace(/\r\n?/g, '\n');
      for (const rawLine of readme.split('\n')) {
        const line = rawLine.trim();
        if (!line) continue;
        if (line.startsWith('#') || line.startsWith('>') || line.startsWith('```') || line.startsWith('|')
          || line.startsWith('-') || line.startsWith('*') || line.startsWith('<')) continue;
        description = line;
        break;
      }
    } catch { /* README optional */ }
  }
  return { name, description };
}

function readScripts(root) {
  const pkg = readPackageJson(root);
  if (!pkg || !pkg.scripts || typeof pkg.scripts !== 'object') return [];
  return Object.entries(pkg.scripts).map(([name, command]) => ({ name, command: String(command) }));
}

function extractBacktickIds(str) {
  const out = [];
  const re = /`([^`]+)`/g;
  let m;
  while ((m = re.exec(String(str || '')))) {
    const val = m[1].trim();
    if (ID_RE.test(val) && !out.includes(val)) out.push(val);
  }
  return out;
}

function parseChangelogText(text) {
  const lines = String(text || '').replace(/\r\n?/g, '\n').split('\n');
  const entries = [];
  const headingRe = /^##\s+(\d{4}-\d{2}-\d{2})\s*(?:[—–-]\s*)?(.+?)\s*$/;
  let cur = null;
  let section = null;

  const flushSection = () => {
    if (!cur || !section) { section = null; return; }
    const body = section.lines.join('\n').trim();
    if (!body && !section.label) { section = null; return; }
    const ids = extractBacktickIds(body);
    cur.sections.push({ label: section.label, text: body, ids });
    for (const id of ids) if (!cur.ids.includes(id)) cur.ids.push(id);
    section = null;
  };

  const flushEntry = () => {
    flushSection();
    if (!cur) return;
    const first = cur.sections[0];
    let summary = first ? (first.label ? `${first.label}: ${first.text}` : first.text) : '';
    summary = summary.replace(/\s+/g, ' ').trim();
    if (summary.length > 240) summary = summary.slice(0, 237).trimEnd() + '...';
    entries.push({
      date: cur.date,
      title: cur.title,
      commit: cur.commit,
      rawHeading: cur.rawHeading,
      sections: cur.sections,
      ids: cur.ids,
      summary,
    });
    cur = null;
  };

  for (const rawLine of lines) {
    const line = rawLine.replace(/\s+$/, '');
    const trimmed = line.trim();
    const hm = headingRe.exec(trimmed);
    if (hm) {
      flushEntry();
      const date = hm[1];
      let title = hm[2].trim();
      let commit = null;
      const cm = /^(.*?)\s*\(([0-9a-fA-F]{4,40})\)\s*$/.exec(title);
      if (cm) {
        title = cm[1].trim();
        commit = cm[2].toLowerCase();
      }
      cur = { date, title, commit, rawHeading: trimmed, sections: [], ids: [] };
      section = null;
      continue;
    }
    if (!cur) continue;
    if (/^#\s/.test(trimmed)) {
      flushEntry();
      continue;
    }
    const bullet = /^\s*[-*]\s+(.*)$/.exec(line);
    if (bullet) {
      flushSection();
      const rest = bullet[1].trim();
      let label = '';
      let body = rest;
      const colon = rest.indexOf(':');
      if (colon > 0 && colon <= 32) {
        const before = rest.slice(0, colon).trim();
        if (before && !before.includes('`')) {
          label = before;
          body = rest.slice(colon + 1).trim();
        }
      }
      section = { label, lines: [body] };
      continue;
    }
    if (section && trimmed) section.lines.push(trimmed);
  }
  flushEntry();
  return entries;
}

function readChangelogEntries(root) {
  let text = '';
  try {
    text = fs.readFileSync(path.join(root, CHANGELOG_REL), 'utf8');
  } catch {
    return [];
  }
  return parseChangelogText(text);
}

// ---------------------------------------------------------------------------
// Snapshot / git helpers
// ---------------------------------------------------------------------------

async function safeGitInfo(root) {
  try {
    const info = await gitLib.getGitInfo(root);
    if (!info || typeof info !== 'object') {
      return { available: false, branch: null, head: null, shortHead: null, dirty: false };
    }
    return {
      available: !!info.available,
      branch: info.branch ?? null,
      head: info.head ?? null,
      shortHead: info.shortHead ?? null,
      dirty: !!info.dirty,
    };
  } catch {
    return { available: false, branch: null, head: null, shortHead: null, dirty: false };
  }
}

async function safeHistory(root) {
  try {
    const history = await gitLib.listHistory(root);
    if (!history || typeof history !== 'object') return { available: false, commits: [] };
    return {
      available: !!history.available,
      error: history.error,
      commits: Array.isArray(history.commits) ? history.commits : [],
    };
  } catch (err) {
    return { available: false, error: errorMessage(err), commits: [] };
  }
}

async function safeSnapshotStatus(root) {
  try {
    const info = await snapshotLib.snapshotStatus(root);
    return info && typeof info === 'object' ? info : {};
  } catch (err) {
    return {
      status: 'error',
      label: `error: ${errorMessage(err)}`,
      fingerprint: null,
      diskFingerprint: null,
      outdated: false,
      workingTree: false,
      error: errorMessage(err),
    };
  }
}

function validateRev(raw, defaultRev) {
  let rev;
  if (raw == null || raw === '') {
    if (defaultRev == null) throw new ApiError(400, 'INVALID_REV', 'Missing revision');
    rev = defaultRev;
  } else {
    rev = String(raw).trim();
  }
  if (!rev) {
    if (defaultRev == null) throw new ApiError(400, 'INVALID_REV', 'Missing revision');
    rev = defaultRev;
  }
  if (rev === 'HEAD' || rev === 'work') return rev;
  if (REV_HEX_RE.test(rev)) return rev.toLowerCase();
  throw new ApiError(400, 'INVALID_REV', `Invalid revision: ${rev}`);
}

async function resolveRevInfo(root, revRaw, defaultRev) {
  const requested = validateRev(revRaw, defaultRev);
  if (requested === 'work') return { rev: 'work', resolvedRev: 'work' };
  const git = await safeGitInfo(root);
  if (!git.available) return { rev: requested, resolvedRev: requested };
  if (requested === 'HEAD') return { rev: 'HEAD', resolvedRev: git.head || 'HEAD' };
  const history = await safeHistory(root);
  let resolvedRev = requested;
  if (history.available) {
    const lower = requested.toLowerCase();
    const match = history.commits.find(c => c && typeof c.rev === 'string'
      && (c.rev.toLowerCase() === lower || c.rev.toLowerCase().startsWith(lower)));
    if (match) resolvedRev = match.rev;
  }
  return { rev: requested, resolvedRev };
}

function snapshotReadError(err, label) {
  if (err instanceof ApiError) return err;
  if (err && (err.code === 'ENOENT' || err.code === 'NOT_FOUND' || err.code === 'FILE_NOT_FOUND')) {
    return new ApiError(404, 'SNAPSHOT_NOT_FOUND', `No snapshot found at ${label}`);
  }
  const msg = errorMessage(err);
  if (/not found|does not exist|no such|missing|exists on disk|unknown revision|bad revision|invalid object|ambiguous argument/i.test(msg)) {
    return new ApiError(404, 'SNAPSHOT_NOT_FOUND', `No snapshot found at ${label}: ${msg}`);
  }
  return new ApiError(500, 'SNAPSHOT_READ_FAILED', `Failed to read snapshot at ${label}: ${msg}`);
}

async function resolveSnapshotRef(root, revRaw, { defaultRev = 'HEAD' } = {}) {
  const requested = validateRev(revRaw, defaultRev);
  if (requested === 'work') {
    let snapshot = null;
    try {
      snapshot = await snapshotLib.buildSnapshot(root);
    } catch (err) {
      throw new ApiError(500, 'SNAPSHOT_BUILD_FAILED', `Failed to build working snapshot: ${errorMessage(err)}`);
    }
    if (!snapshot) throw new ApiError(404, 'SNAPSHOT_NOT_FOUND', 'No working snapshot available');
    return { rev: 'work', resolvedRev: 'work', source: 'working', snapshot };
  }

  const git = await safeGitInfo(root);
  if (git.available) {
    let resolvedRev = requested === 'HEAD' ? (git.head || 'HEAD') : requested;
    if (requested !== 'HEAD') {
      const history = await safeHistory(root);
      if (history.available) {
        const lower = requested.toLowerCase();
        const match = history.commits.find(c => c && typeof c.rev === 'string'
          && (c.rev.toLowerCase() === lower || c.rev.toLowerCase().startsWith(lower)));
        if (match) resolvedRev = match.rev;
      }
    }
    let snapshot = null;
    try {
      snapshot = await gitLib.readSnapshotAtRev(root, requested);
    } catch (err) {
      throw snapshotReadError(err, requested);
    }
    if (!snapshot) throw new ApiError(404, 'SNAPSHOT_NOT_FOUND', `No snapshot found at ${requested}`);
    return { rev: requested, resolvedRev, source: 'git', snapshot };
  }

  if (requested === 'HEAD') {
    let snapshot = null;
    try {
      snapshot = await gitLib.readSnapshotAtRev(root, 'HEAD');
    } catch (err) {
      throw snapshotReadError(err, requested);
    }
    if (!snapshot) {
      try {
        snapshot = await snapshotLib.readDiskSnapshot(root);
      } catch (err) {
        throw snapshotReadError(err, 'disk');
      }
    }
    if (!snapshot) throw new ApiError(404, 'SNAPSHOT_NOT_FOUND', 'No snapshot at HEAD (git unavailable)');
    return { rev: 'HEAD', resolvedRev: 'HEAD', source: 'disk', snapshot };
  }

  let snapshot = null;
  try {
    snapshot = await gitLib.readSnapshotAtRev(root, requested);
  } catch (err) {
    throw snapshotReadError(err, requested);
  }
  if (!snapshot) throw new ApiError(404, 'SNAPSHOT_NOT_FOUND', `No snapshot found at ${requested}`);
  return { rev: requested, resolvedRev: requested, source: 'disk', snapshot };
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

async function normalizeMediaResult(result, ids) {
  if (typeof result === 'function') {
    const out = {};
    for (const id of ids) {
      let value = null;
      try { value = await result(id); } catch { value = null; }
      out[id] = typeof value === 'string' ? value : null;
    }
    return out;
  }
  if (result && typeof result === 'object') {
    const out = {};
    let hasAny = false;
    const nested = result.media && typeof result.media === 'object' && !Array.isArray(result.media) ? result.media : null;
    for (const id of ids) {
      let found = false;
      let value;
      if (result instanceof Map) {
        if (result.has(id)) { found = true; value = result.get(id); }
      } else if (Object.prototype.hasOwnProperty.call(result, id)) {
        found = true;
        value = result[id];
      } else if (nested && Object.prototype.hasOwnProperty.call(nested, id)) {
        found = true;
        value = nested[id];
      }
      if (found) hasAny = true;
      out[id] = typeof value === 'string' ? value : null;
    }
    return hasAny ? out : null;
  }
  return null;
}

async function buildMediaMap(root, snapshot, opts = {}) {
  const entries = snapshot && snapshot.entries && typeof snapshot.entries === 'object' ? snapshot.entries : {};
  const ids = Object.keys(entries);
  const out = {};
  for (const id of ids) out[id] = null;
  if (!snapshot || !ids.length) return out;

  if (typeof snapshotLib.resolveMedia === 'function') {
    try {
      const result = await snapshotLib.resolveMedia(root, snapshot, opts);
      const normalized = await normalizeMediaResult(result, ids);
      if (normalized) return normalized;
    } catch { /* fall through to local resolver */ }
  }

  const fingerprint = snapshot.fingerprint;
  const mediaRel = typeof snapshotLib.MEDIA_REL === 'string' && snapshotLib.MEDIA_REL ? snapshotLib.MEDIA_REL : MEDIA_REL_FALLBACK;
  const candidates = [];
  const pushCandidate = (value) => {
    const hex = String(value || '').toLowerCase();
    if (/^[0-9a-f]{64}$/.test(hex) && !candidates.includes(hex)) candidates.push(hex);
  };
  pushCandidate(mediaDirHex(fingerprint));

  const history = await safeHistory(root);
  if (history.available && history.commits.length) {
    const commits = history.commits.filter(c => c && typeof c.fingerprint === 'string' && c.fingerprint);
    let idx = -1;
    const requestedRev = opts && opts.rev;
    if (requestedRev && requestedRev !== 'work') {
      const resolved = (opts && opts.resolvedRev) || requestedRev;
      const resolvedLower = String(resolved).toLowerCase();
      idx = commits.findIndex(c => typeof c.rev === 'string'
        && (c.rev === resolved || c.rev.toLowerCase() === resolvedLower));
    }
    if (idx < 0) idx = commits.findIndex(c => c.fingerprint === fingerprint);
    if (idx >= 0) {
      for (let i = idx + 1; i < commits.length; i++) pushCandidate(mediaDirHex(commits[i].fingerprint));
    } else if (!requestedRev || requestedRev === 'work') {
      // Current/uncommitted snapshot: every committed snapshot is older.
      for (const commit of commits) pushCandidate(mediaDirHex(commit.fingerprint));
    }
  }

  for (const id of ids) {
    for (const hex of candidates) {
      const file = path.join(root, mediaRel, hex, `${id}.webp`);
      try {
        if (fs.statSync(file).isFile()) {
          out[id] = `/api/media/${hex}/${id}.webp`;
          break;
        }
      } catch { /* try next candidate */ }
    }
  }
  return out;
}

function layerCounts(snapshot) {
  const layers = { post: 0, fx: 0, cosmetic: 0, env: 0, ui: 0 };
  const covLayers = snapshot && snapshot.coverage && snapshot.coverage.layers;
  const entries = snapshot && snapshot.entries && typeof snapshot.entries === 'object' ? Object.values(snapshot.entries) : null;
  for (const layer of LAYER_ORDER) {
    const covValue = covLayers && typeof covLayers === 'object' ? Number(covLayers[layer]) : NaN;
    if (Number.isFinite(covValue)) {
      layers[layer] = covValue;
    } else if (entries) {
      layers[layer] = entries.filter(e => e && e.layer === layer).length;
    }
  }
  return layers;
}

function cosmeticPresetsSummary(snapshot) {
  const entries = snapshot && snapshot.entries && typeof snapshot.entries === 'object' ? Object.values(snapshot.entries) : [];
  const mappedFallback = entries.filter(e => e && e.layer === 'cosmetic').length;
  const cp = snapshot && snapshot.coverage && snapshot.coverage.cosmeticPresets;
  const expected = cp && Number.isFinite(Number(cp.expected)) ? Number(cp.expected) : 0;
  const mapped = cp && Number.isFinite(Number(cp.mapped)) ? Number(cp.mapped) : mappedFallback;
  return { expected, mapped };
}

function mapsAtmosphereSummary(snapshot, maps) {
  const entries = snapshot && snapshot.entries && typeof snapshot.entries === 'object' ? snapshot.entries : {};
  const mapped = maps.filter(m => m && Object.prototype.hasOwnProperty.call(entries, `env.${m.id}.atmosphere`)).length;
  return { expected: maps.length, mapped };
}

async function buildOverview(root) {
  const project = readProjectMeta(root);
  const git = await safeGitInfo(root);
  const history = await safeHistory(root);
  const maps = (() => {
    try { return parseMaps(root); } catch { return []; }
  })();
  const scripts = readScripts(root);
  const statusInfo = await safeSnapshotStatus(root);

  let temp = null;
  let tempError = null;
  try {
    temp = await snapshotLib.buildSnapshot(root);
  } catch (err) {
    tempError = errorMessage(err);
  }
  let disk = null;
  let diskError = null;
  try {
    disk = await snapshotLib.readDiskSnapshot(root);
  } catch (err) {
    diskError = errorMessage(err);
  }
  const current = temp || disk || null;
  const status = normalizeSnapshotStatus(statusInfo.status);
  let error = statusInfo.error != null ? String(statusInfo.error) : null;
  if (error == null && status === 'error') error = tempError || diskError || 'snapshot status unavailable';
  const fingerprint = typeof statusInfo.fingerprint === 'string'
    ? statusInfo.fingerprint
    : (current && current.fingerprint ? current.fingerprint : null);
  const diskFingerprint = typeof statusInfo.diskFingerprint === 'string'
    ? statusInfo.diskFingerprint
    : (disk && disk.fingerprint ? disk.fingerprint : null);
  const outdated = typeof statusInfo.outdated === 'boolean' ? statusInfo.outdated : status === 'stale';
  const workingTree = typeof statusInfo.workingTree === 'boolean' ? statusInfo.workingTree : status === 'working tree';
  const label = typeof statusInfo.label === 'string' && statusInfo.label ? statusInfo.label : status;

  let updatedAt = '';
  if (history.available) {
    const latest = history.commits.find(c => c && c.hasSnapshot && c.date);
    if (latest) updatedAt = normalizeDate(latest.date);
  }
  if (!updatedAt) {
    try {
      const stat = fs.statSync(path.join(root, snapshotLib.SNAPSHOT_REL || 'tools/workbench/data/vfx.snapshot.json'));
      updatedAt = stat.mtime.toISOString().slice(0, 10);
    } catch { /* snapshot file may not exist */ }
  }
  if (!updatedAt) updatedAt = new Date().toISOString().slice(0, 10);

  const snapshot = {
    status,
    label,
    fingerprint: fingerprint || null,
    diskFingerprint: diskFingerprint || null,
    entryCount: current && current.entries ? Object.keys(current.entries).length : 0,
    coverage: layerCounts(current),
    cosmeticPresets: cosmeticPresetsSummary(current),
    mapsAtmosphere: mapsAtmosphereSummary(current, maps),
    outdated: !!outdated,
    workingTree: !!workingTree,
    error,
    updatedAt,
  };

  const recentCommits = history.available
    ? history.commits.slice(0, 5).map(c => ({
      rev: c.rev ?? null,
      shortHash: c.shortHash ?? null,
      date: normalizeDate(c.date),
      subject: c.subject ?? '',
    }))
    : [];
  const recentChangelog = readChangelogEntries(root).slice(0, 5).map(e => ({
    date: e.date,
    title: e.title,
    commit: e.commit,
  }));

  return {
    project,
    git: {
      available: !!git.available,
      branch: git.branch,
      head: git.head,
      shortHead: git.shortHead,
      dirty: !!git.dirty,
    },
    snapshot,
    maps,
    scripts,
    recentCommits,
    recentChangelog,
  };
}

function overlayCatalogEntry(baseEntry, catalogEntry) {
  if (!catalogEntry) return baseEntry;
  const out = { ...baseEntry };
  for (const key of ['layer', 'group', 'name', 'en', 'summary', 'trigger', 'tags', 'status', 'qualityNotes', 'preview']) {
    if (Object.prototype.hasOwnProperty.call(catalogEntry, key)) out[key] = catalogEntry[key];
  }
  for (const key of ['sourceId', 'notes', 'related']) {
    if (Object.prototype.hasOwnProperty.call(catalogEntry, key)) out[key] = catalogEntry[key];
    else delete out[key];
  }
  return out;
}

function compareCatalogEntries(a, b) {
  const la = LAYER_ORDER.indexOf(a.layer);
  const lb = LAYER_ORDER.indexOf(b.layer);
  const ia = la < 0 ? LAYER_ORDER.length : la;
  const ib = lb < 0 ? LAYER_ORDER.length : lb;
  if (ia !== ib) return ia - ib;
  const ga = String(a.group ?? '');
  const gb = String(b.group ?? '');
  if (ga < gb) return -1;
  if (ga > gb) return 1;
  const ida = String(a.id ?? '');
  const idb = String(b.id ?? '');
  if (ida < idb) return -1;
  if (ida > idb) return 1;
  return 0;
}

function diffIds(diff) {
  const ids = [];
  const push = (id) => {
    if (typeof id === 'string' && !ids.includes(id)) ids.push(id);
  };
  for (const id of toArray(diff && diff.added)) push(id);
  for (const item of toArray(diff && diff.modified)) push(typeof item === 'string' ? item : item && item.id);
  for (const id of toArray(diff && diff.removed)) push(id);
  return ids;
}

async function computeRecentChanges(root, baseSnapshot) {
  const git = await safeGitInfo(root);
  if (!git.available) return null;
  const history = await safeHistory(root);
  if (!history.available) return null;

  let headSnap = null;
  try {
    headSnap = await gitLib.readSnapshotAtRev(root, 'HEAD');
  } catch { headSnap = null; }
  let workSnap = null;
  try {
    workSnap = await snapshotLib.buildSnapshot(root);
  } catch { workSnap = null; }
  const current = workSnap || baseSnapshot;
  if (headSnap && current && headSnap.fingerprint !== current.fingerprint) {
    try {
      const diff = await diffLib.diffSnapshots(headSnap, current);
      const ids = diffIds(diff);
      const hasChanges = ids.length > 0
        || (diff && diff.summary && ((diff.summary.added || 0) + (diff.summary.removed || 0) + (diff.summary.modified || 0) > 0));
      if (hasChanges) return { fromRev: git.head || 'HEAD', toRev: 'work', ids };
    } catch { /* fall through to committed history */ }
  }

  const snapshotCommits = history.commits.filter(c => c && c.hasSnapshot && c.rev);
  if (snapshotCommits.length >= 2) {
    const newer = snapshotCommits[0];
    const older = snapshotCommits[1];
    try {
      const a = await gitLib.readSnapshotAtRev(root, older.rev);
      const b = await gitLib.readSnapshotAtRev(root, newer.rev);
      if (a && b) {
        const diff = await diffLib.diffSnapshots(a, b);
        return { fromRev: older.rev, toRev: newer.rev, ids: diffIds(diff) };
      }
    } catch { /* ignore history diff failure */ }
  }
  return null;
}

async function buildCatalog(root) {
  let catalog = null;
  try {
    catalog = await extractLib.loadCatalog(root);
  } catch { catalog = null; }
  const statusInfo = await safeSnapshotStatus(root);
  let disk = null;
  try {
    disk = await snapshotLib.readDiskSnapshot(root);
  } catch { disk = null; }

  let base = disk;
  let source = 'disk';
  if (!base) {
    try {
      base = await snapshotLib.buildSnapshot(root);
      source = 'work';
    } catch (err) {
      throw new ApiError(500, 'SNAPSHOT_BUILD_FAILED', `Failed to build working snapshot: ${errorMessage(err)}`);
    }
  }
  if (!base || !base.entries || typeof base.entries !== 'object') {
    throw new ApiError(500, 'SNAPSHOT_INVALID', 'Snapshot has no entries object');
  }

  const catalogById = new Map();
  if (catalog && Array.isArray(catalog.entries)) {
    for (const entry of catalog.entries) {
      if (entry && typeof entry.id === 'string') catalogById.set(entry.id, entry);
    }
  }

  const entries = [];
  for (const [id, baseEntry] of Object.entries(base.entries)) {
    if (!baseEntry || typeof baseEntry !== 'object') continue;
    const merged = overlayCatalogEntry(baseEntry, catalogById.get(id));
    if (!merged.id) merged.id = id;
    entries.push(merged);
  }
  entries.sort(compareCatalogEntries);

  const schemaVersionRaw = catalog && catalog.schemaVersion != null ? catalog.schemaVersion : base.schemaVersion;
  const schemaVersion = Number.isFinite(Number(schemaVersionRaw)) ? Number(schemaVersionRaw) : 1;
  const status = catalogueStatus(statusInfo, source);
  const snapshot = {
    fingerprint: base.fingerprint ?? null,
    status,
    coverage: base.coverage && typeof base.coverage === 'object'
      ? base.coverage
      : { layers: layerCounts(base), cosmeticPresets: cosmeticPresetsSummary(base) },
    entryCount: entries.length,
  };
  const media = await buildMediaMap(root, base, { rev: 'work', resolvedRev: 'work', source });
  let recentChanges = null;
  try {
    recentChanges = await computeRecentChanges(root, base);
  } catch { recentChanges = null; }

  return { schemaVersion, source, snapshot, entries, media, recentChanges };
}

function catalogueStatus(statusInfo, source) {
  if (statusInfo && typeof statusInfo.status === 'string') return normalizeSnapshotStatus(statusInfo.status);
  if (source === 'work') return 'error';
  return normalizeSnapshotStatus(undefined);
}

async function buildSnapshotResponse(root, revRaw) {
  const resolved = await resolveSnapshotRef(root, revRaw, { defaultRev: 'HEAD' });
  const media = await buildMediaMap(root, resolved.snapshot, {
    rev: resolved.rev,
    resolvedRev: resolved.resolvedRev,
    source: resolved.source,
  });
  return {
    rev: resolved.rev,
    resolvedRev: resolved.resolvedRev,
    source: resolved.source,
    fingerprint: resolved.snapshot.fingerprint ?? null,
    snapshot: resolved.snapshot,
    media,
  };
}

async function buildHistory(root) {
  const git = await safeGitInfo(root);
  const history = await safeHistory(root);
  if (!history.available) {
    const out = { available: false, commits: [], workingTree: null };
    if (history.error) out.error = String(history.error);
    return out;
  }

  const statusInfo = await safeSnapshotStatus(root);
  const status = normalizeSnapshotStatus(statusInfo.status);
  let fingerprint = typeof statusInfo.fingerprint === 'string' ? statusInfo.fingerprint : null;
  if (!fingerprint) {
    try {
      const temp = await snapshotLib.buildSnapshot(root);
      fingerprint = temp && temp.fingerprint ? temp.fingerprint : null;
    } catch { /* fingerprint stays null */ }
  }
  let dirty = typeof statusInfo.workingTree === 'boolean' ? statusInfo.workingTree : false;
  if (!dirty) {
    try {
      dirty = !!(await gitLib.isSnapshotInputDirty(root));
    } catch { dirty = false; }
  }
  const stale = status === 'stale' || statusInfo.outdated === true;
  const workingTree = { rev: 'work', fingerprint, dirty, stale, status };
  const commits = history.commits.map(c => ({
    rev: c.rev ?? null,
    shortHash: c.shortHash ?? null,
    date: normalizeDate(c.date),
    subject: c.subject ?? '',
    hasSnapshot: !!c.hasSnapshot,
    fingerprint: c.fingerprint ?? null,
    entryCount: Number.isFinite(Number(c.entryCount)) ? Number(c.entryCount) : 0,
    changeSummary: c.changeSummary ?? null,
    changelogSummary: c.changelogSummary ?? null,
  }));
  return {
    available: true,
    branch: git.branch,
    head: git.head,
    commits,
    workingTree,
  };
}

async function diffSideLabel(root, resolved) {
  if (resolved.rev === 'work') return 'working tree';
  if (resolved.rev === 'HEAD') return 'HEAD';
  const history = await safeHistory(root);
  if (history.available) {
    const lower = resolved.rev.toLowerCase();
    const match = history.commits.find(c => c && typeof c.rev === 'string'
      && (c.rev === resolved.resolvedRev || c.rev.toLowerCase() === lower || c.rev.toLowerCase().startsWith(lower)));
    if (match && typeof match.shortHash === 'string' && match.shortHash) return match.shortHash;
  }
  return resolved.rev.slice(0, 7);
}

async function buildDiffResponse(root, aRaw, bRaw) {
  if (aRaw == null || bRaw == null || aRaw === '' || bRaw === '') {
    throw new ApiError(400, 'MISSING_REV', 'Both a and b query parameters are required');
  }
  const a = await resolveSnapshotRef(root, aRaw, { defaultRev: null });
  const b = await resolveSnapshotRef(root, bRaw, { defaultRev: null });
  const mediaA = await buildMediaMap(root, a.snapshot, { rev: a.rev, resolvedRev: a.resolvedRev, source: a.source });
  const mediaB = await buildMediaMap(root, b.snapshot, { rev: b.rev, resolvedRev: b.resolvedRev, source: b.source });
  let diff;
  try {
    diff = await diffLib.diffSnapshots(a.snapshot, b.snapshot);
  } catch (err) {
    throw new ApiError(500, 'DIFF_FAILED', `Failed to diff snapshots: ${errorMessage(err)}`);
  }
  if (!diff || typeof diff !== 'object') throw new ApiError(500, 'DIFF_FAILED', 'diffSnapshots returned no result');
  const labelA = await diffSideLabel(root, a);
  const labelB = await diffSideLabel(root, b);
  return {
    a: {
      rev: a.rev,
      resolvedRev: a.resolvedRev,
      label: labelA,
      fingerprint: a.snapshot.fingerprint ?? null,
      media: mediaA,
    },
    b: {
      rev: b.rev,
      resolvedRev: b.resolvedRev,
      label: labelB,
      fingerprint: b.snapshot.fingerprint ?? null,
      media: mediaB,
    },
    summary: diff.summary ?? { added: 0, removed: 0, modified: 0, unchanged: 0 },
    added: toArray(diff.added),
    removed: toArray(diff.removed),
    modified: toArray(diff.modified),
    coverage: diff.coverage ?? null,
  };
}

// ---------------------------------------------------------------------------
// Source excerpt endpoint
// ---------------------------------------------------------------------------

function validateSourceFile(raw) {
  if (raw == null || raw === '') throw new ApiError(400, 'INVALID_FILE', 'Missing file parameter');
  const file = String(raw);
  if (file.includes('\0') || file.includes('\\')) throw new ApiError(400, 'INVALID_FILE', 'Invalid source file path');
  if (!file.startsWith('src/')) throw new ApiError(400, 'INVALID_FILE', 'Source file must be under src/');
  for (const seg of file.split('/')) {
    if (!seg || seg === '.' || seg === '..') throw new ApiError(400, 'INVALID_FILE', 'Invalid source file path');
  }
  if (!/^src\/[A-Za-z0-9._/-]+$/.test(file)) throw new ApiError(400, 'INVALID_FILE', 'Invalid source file path');
  return file;
}

function parseRangeInt(raw, name) {
  const text = raw == null ? '' : String(raw).trim();
  if (!/^\d+$/.test(text)) throw new ApiError(400, 'INVALID_RANGE', `Invalid ${name}: ${raw ?? '(missing)'}`);
  const n = Number(text);
  if (!Number.isSafeInteger(n) || n < 1) throw new ApiError(400, 'INVALID_RANGE', `Invalid ${name}: ${raw}`);
  return n;
}

function sourceReadError(err, rev, file) {
  if (err instanceof ApiError) return err;
  if (err && (err.code === 'ENOENT' || err.code === 'NOT_FOUND' || err.code === 'FILE_NOT_FOUND')) {
    return new ApiError(404, 'FILE_NOT_FOUND', `Source file not found: ${file} (rev ${rev})`);
  }
  const msg = errorMessage(err);
  if (/not found|does not exist|no such|missing|exists on disk|unknown revision|bad revision|invalid object|ambiguous argument/i.test(msg)) {
    return new ApiError(404, 'FILE_NOT_FOUND', `Source file not found: ${file} (rev ${rev})`);
  }
  return new ApiError(500, 'SOURCE_READ_FAILED', `Failed to read ${file}: ${msg}`);
}

async function buildSourceResponse(root, query) {
  const file = validateSourceFile(query.get('file'));
  const start = parseRangeInt(query.get('start'), 'start');
  const end = parseRangeInt(query.get('end'), 'end');
  if (end < start) throw new ApiError(400, 'INVALID_RANGE', 'end must be greater than or equal to start');
  if (end - start + 1 > MAX_SOURCE_LINES) {
    throw new ApiError(413, 'RANGE_TOO_LARGE', `Requested range exceeds ${MAX_SOURCE_LINES} lines`);
  }
  const revInfo = await resolveRevInfo(root, query.get('rev'), 'work');
  let result = null;
  try {
    result = await gitLib.readFileAtRev(root, revInfo.rev, file, start, end);
  } catch (err) {
    throw sourceReadError(err, revInfo.rev, file);
  }
  if (!result || typeof result.text !== 'string') {
    throw new ApiError(404, 'FILE_NOT_FOUND', `Source file not found: ${file} (rev ${revInfo.rev})`);
  }
  if (result.truncated === true) {
    throw new ApiError(413, 'RANGE_TOO_LARGE', 'Requested source range was truncated by the reader limit');
  }
  const bytes = Buffer.byteLength(result.text, 'utf8');
  if (bytes > MAX_SOURCE_BYTES) {
    throw new ApiError(413, 'RANGE_TOO_LARGE', `Requested source excerpt exceeds ${MAX_SOURCE_BYTES} bytes`);
  }
  const startLine = Number.isFinite(Number(result.startLine)) ? Number(result.startLine) : start;
  const endLine = Number.isFinite(Number(result.endLine)) ? Number(result.endLine) : end;
  return {
    rev: revInfo.rev,
    resolvedRev: revInfo.resolvedRev,
    file,
    startLine,
    endLine,
    sha256: result.sha256 ?? null,
    text: result.text,
    truncated: false,
  };
}

// ---------------------------------------------------------------------------
// HTTP plumbing
// ---------------------------------------------------------------------------

function readPlatesManifest(root) {
  const file = path.join(root, PLATES_MANIFEST_REL);
  let raw;
  try {
    raw = fs.readFileSync(file, 'utf8');
  } catch (err) {
    if (err && err.code === 'ENOENT') {
      throw new ApiError(503, 'PLATES_MANIFEST_MISSING', 'Plate manifest not found: ' + PLATES_MANIFEST_REL);
    }
    throw err;
  }
  let manifest;
  try {
    manifest = JSON.parse(raw);
  } catch {
    throw new ApiError(503, 'PLATES_MANIFEST_INVALID', 'Plate manifest is not valid JSON');
  }
  if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest)
    || !manifest.layers || typeof manifest.layers !== 'object' || Array.isArray(manifest.layers)) {
    throw new ApiError(503, 'PLATES_MANIFEST_INVALID', 'Plate manifest has no layers');
  }
  return manifest;
}

function sendJson(res, status, payload) {
  if (res.headersSent) {
    try { res.end(); } catch { /* already closed */ }
    return;
  }
  const body = Buffer.from(JSON.stringify(payload), 'utf8');
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': body.length,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(body);
}

function sendError(res, status, code, message) {
  sendJson(res, status, { error: { code: String(code), message: String(message) } });
}

function serveFile(res, filePath, contentType, { notFoundCode = 'NOT_FOUND' } = {}) {
  let stat;
  try {
    stat = fs.statSync(filePath);
  } catch {
    throw new ApiError(404, notFoundCode, 'File not found');
  }
  if (!stat.isFile()) throw new ApiError(404, notFoundCode, 'File not found');
  res.writeHead(200, {
    'Content-Type': contentType,
    'Content-Length': stat.size,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  const stream = fs.createReadStream(filePath);
  stream.on('error', () => {
    try { res.destroy(); } catch { /* ignore */ }
  });
  stream.pipe(res);
}

function parseRequestUrl(req) {
  const rawUrl = typeof req.url === 'string' && req.url ? req.url : '/';
  const rawPath = rawUrl.split(/[?#]/)[0];
  if (rawPath.includes('\0') || rawPath.includes('\\')) {
    throw new ApiError(400, 'BAD_PATH', 'Path contains forbidden characters');
  }
  for (const seg of rawPath.split('/')) {
    if (seg === '.' || seg === '..') throw new ApiError(400, 'BAD_PATH', 'Path traversal is not allowed');
  }
  let url;
  try {
    url = new URL(rawUrl, 'http://127.0.0.1');
  } catch {
    throw new ApiError(400, 'BAD_PATH', 'Malformed request URL');
  }
  let pathname;
  try {
    pathname = decodeURIComponent(url.pathname);
  } catch {
    throw new ApiError(400, 'BAD_PATH', 'Malformed percent-encoding in path');
  }
  if (!pathname.startsWith('/')) throw new ApiError(400, 'BAD_PATH', 'Invalid path');
  if (pathname.includes('\0') || pathname.includes('\\')) {
    throw new ApiError(400, 'BAD_PATH', 'Path contains forbidden characters');
  }
  for (const seg of pathname.split('/')) {
    if (seg === '.' || seg === '..') throw new ApiError(400, 'BAD_PATH', 'Path traversal is not allowed');
  }
  return { pathname, query: url.searchParams };
}

async function handleRequest(req, res, ctx) {
  try {
    if (req.method !== 'GET') {
      res.setHeader('Allow', 'GET');
      sendError(res, 405, 'METHOD_NOT_ALLOWED', `Method ${req.method} is not supported; use GET`);
      return;
    }
    const { pathname, query } = parseRequestUrl(req);
    const { root, publicDir } = ctx;

    if (Object.prototype.hasOwnProperty.call(STATIC_FILES, pathname)) {
      const [relName, contentType] = STATIC_FILES[pathname];
      serveFile(res, path.join(publicDir, relName), contentType, { notFoundCode: 'NOT_FOUND' });
      return;
    }

    if (pathname === '/game/' || pathname === '/game/Road Rash.html') {
      serveFile(res, path.join(root, 'Road Rash.html'), 'text/html; charset=utf-8', { notFoundCode: 'GAME_NOT_FOUND' });
      return;
    }

    if (pathname === '/api/overview') {
      sendJson(res, 200, await buildOverview(root));
      return;
    }
    if (pathname === '/api/catalog') {
      sendJson(res, 200, await buildCatalog(root));
      return;
    }
    if (pathname === '/api/snapshot') {
      sendJson(res, 200, await buildSnapshotResponse(root, query.get('rev')));
      return;
    }
    if (pathname === '/api/history') {
      sendJson(res, 200, await buildHistory(root));
      return;
    }
    if (pathname === '/api/diff') {
      sendJson(res, 200, await buildDiffResponse(root, query.get('a'), query.get('b')));
      return;
    }
    if (pathname === '/api/changelog') {
      sendJson(res, 200, { schemaVersion: 1, entries: readChangelogEntries(root) });
      return;
    }
    if (pathname === '/api/source') {
      sendJson(res, 200, await buildSourceResponse(root, query));
      return;
    }
    if (pathname === '/api/plates') {
      sendJson(res, 200, readPlatesManifest(root));
      return;
    }
    if (pathname.startsWith('/api/plates/')) {
      const match = PLATE_PATH_RE.exec(pathname);
      if (!match) throw new ApiError(400, 'INVALID_PLATE_PATH', 'Invalid plate path');
      const layer = match[1];
      const fileBase = match[2];
      if (!PLATE_LAYERS.includes(layer)) throw new ApiError(404, 'PLATE_NOT_FOUND', 'Plate not found');
      const manifest = readPlatesManifest(root);
      const allowed = Array.isArray(manifest.layers[layer]) ? manifest.layers[layer] : [];
      const allowedFile = allowed.some((key) => typeof key === 'string'
        && PLATE_SCENE_KEY_RE.test(key)
        && key.replace(/\./g, '-') === fileBase);
      if (!allowedFile) throw new ApiError(404, 'PLATE_NOT_FOUND', 'Plate not found');
      serveFile(res, path.join(root, PLATES_REL, layer, `${fileBase}.webp`), 'image/webp', { notFoundCode: 'PLATE_NOT_FOUND' });
      return;
    }
    if (pathname.startsWith('/api/media/')) {
      const match = MEDIA_PATH_RE.exec(pathname);
      if (!match || !ID_RE.test(match[2])) {
        throw new ApiError(400, 'INVALID_MEDIA_PATH', 'Invalid media path');
      }
      const hex = match[1];
      const id = match[2];
      const mediaRel = typeof snapshotLib.MEDIA_REL === 'string' && snapshotLib.MEDIA_REL ? snapshotLib.MEDIA_REL : MEDIA_REL_FALLBACK;
      serveFile(res, path.join(root, mediaRel, hex, `${id}.webp`), 'image/webp', { notFoundCode: 'MEDIA_NOT_FOUND' });
      return;
    }

    if (pathname.startsWith('/api/')) {
      throw new ApiError(404, 'NOT_FOUND', 'Unknown API route');
    }
    throw new ApiError(404, 'NOT_FOUND', 'Not found');
  } catch (err) {
    if (res.headersSent) {
      try { res.destroy(); } catch { /* ignore */ }
      return;
    }
    if (err instanceof ApiError) {
      sendError(res, err.status, err.code, err.message);
    } else {
      sendError(res, 500, 'INTERNAL_ERROR', errorMessage(err));
    }
  }
}

export function createServer({ root = ROOT } = {}) {
  const resolvedRoot = path.resolve(root);
  const publicDir = path.join(resolvedRoot, 'tools', 'workbench', 'public');
  return http.createServer((req, res) => {
    handleRequest(req, res, { root: resolvedRoot, publicDir }).catch((err) => {
      if (!res.headersSent) sendError(res, 500, 'INTERNAL_ERROR', errorMessage(err));
      else {
        try { res.destroy(); } catch { /* ignore */ }
      }
    });
  });
}

export function startServer({ root = ROOT, port = 0, host = DEFAULT_HOST } = {}) {
  const server = createServer({ root });
  return new Promise((resolve, reject) => {
    const onError = (err) => {
      server.removeListener('listening', onListening);
      reject(err);
    };
    const onListening = () => {
      server.removeListener('error', onError);
      const address = server.address();
      const actualPort = address && typeof address === 'object' ? address.port : port;
      resolve({
        server,
        port: actualPort,
        host,
        url: `http://${host}:${actualPort}`,
        close: () => new Promise((res) => {
          if (!server.listening) { res(); return; }
          server.close(() => res());
          if (typeof server.closeAllConnections === 'function') server.closeAllConnections();
        }),
      });
    };
    server.once('error', onError);
    server.once('listening', onListening);
    server.listen(port, host);
  });
}

// ---------------------------------------------------------------------------
// CLI entry
// ---------------------------------------------------------------------------

function parseCliPort(argv, env) {
  let portArg = null;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--port') {
      const next = argv[i + 1];
      if (next == null || next.startsWith('-')) throw new Error('--port requires a value');
      portArg = next;
      i++;
    } else if (arg.startsWith('--port=')) {
      portArg = arg.slice('--port='.length);
    } else if (arg === '--help' || arg === '-h') {
      return { help: true };
    } else {
      throw new Error(`unknown option: ${arg}`);
    }
  }
  const raw = portArg != null ? portArg : (env && env.WB_PORT != null && env.WB_PORT !== '' ? env.WB_PORT : String(DEFAULT_PORT));
  const text = String(raw).trim();
  if (!/^\d+$/.test(text)) throw new Error(`invalid port: ${raw}`);
  const port = Number(text);
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error(`invalid port: ${raw}`);
  return { port };
}

export async function main(argv = process.argv.slice(2), env = process.env) {
  let parsed;
  try {
    parsed = parseCliPort(argv, env);
  } catch (err) {
    console.error(`workbench server: ${errorMessage(err)}`);
    return 1;
  }
  if (parsed.help) {
    console.log('Usage: node tools/workbench/server.mjs [--port <n>]  (WB_PORT overrides default 4173)');
    return 0;
  }
  let handle;
  try {
    handle = await startServer({ root: ROOT, port: parsed.port, host: DEFAULT_HOST });
  } catch (err) {
    if (err && err.code === 'EADDRINUSE') {
      console.error(`workbench server: port ${parsed.port} is already in use`);
    } else {
      console.error(`workbench server: ${errorMessage(err)}`);
    }
    return 1;
  }
  console.log(`Road Rash workbench listening on ${handle.url}`);
  const shutdown = () => {
    handle.close().then(() => { process.exitCode = 0; }, () => { process.exitCode = 0; });
  };
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
  return 0;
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
    console.error(`workbench server: ${errorMessage(err)}`);
    process.exitCode = 1;
  });
}
