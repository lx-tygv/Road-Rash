import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { isValidSourcePath } from './extract.mjs';
import { diffSnapshots } from './diff.mjs';
import { buildSnapshot, readDiskSnapshot, computeFingerprint } from './snapshot.mjs';

// Kept local (same repo-relative paths as snapshot.mjs) to avoid a top-level
// value import across the snapshot <-> git module cycle.
const SNAPSHOT_PATH = 'tools/workbench/data/vfx.snapshot.json';
const CHANGELOG_PATH = 'tools/workbench/data/changelog.md';
const MEDIA_PATH = 'tools/workbench/data/media';
const GIT_MAX_BUFFER = 32 * 1024 * 1024;

function codedError(code, message) {
  const err = new Error(message);
  err.code = code;
  return err;
}

export function validateRev(rev) {
  if (typeof rev !== 'string') {
    throw codedError('INVALID_REV', `invalid revision: ${JSON.stringify(rev)}`);
  }
  if (rev === 'HEAD' || rev === 'work') return rev;
  if (/^[0-9a-fA-F]{4,40}$/.test(rev)) return rev.toLowerCase();
  throw codedError('INVALID_REV', `invalid revision '${rev}' (allowed: HEAD, work, or 4-40 hex SHA)`);
}

function runGit(root, args) {
  return execFileSync('git', args, {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: GIT_MAX_BUFFER,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

function isGitAvailable(root) {
  try {
    return runGit(root, ['rev-parse', '--is-inside-work-tree']).trim() === 'true';
  } catch {
    return false;
  }
}

function tryGitShow(root, spec) {
  try {
    return runGit(root, ['show', spec]);
  } catch {
    return null;
  }
}

function sha256Hex(text) {
  return crypto.createHash('sha256').update(text, 'utf8').digest('hex');
}

function splitLines(text) {
  if (text === '') return [];
  const lines = text.split('\n');
  if (text.endsWith('\n')) lines.pop();
  return lines;
}

function parseSnapshotJson(raw) {
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed) || !parsed.entries || typeof parsed.entries !== 'object' || Array.isArray(parsed.entries)) {
    return null;
  }
  if (typeof parsed.fingerprint !== 'string' || !parsed.fingerprint.startsWith('sha256:')) {
    try {
      parsed.fingerprint = computeFingerprint(parsed);
    } catch {
      // leave as-is; caller treats missing fingerprint as null where needed
    }
  }
  return parsed;
}

export function getGitInfo(root) {
  try {
    if (!isGitAvailable(root)) {
      return { available: false, branch: null, head: null, shortHead: null, dirty: false };
    }
    let branch = null;
    let head = null;
    let shortHead = null;
    let dirty = false;
    try { branch = runGit(root, ['rev-parse', '--abbrev-ref', 'HEAD']).trim() || null; } catch { branch = null; }
    try { head = runGit(root, ['rev-parse', 'HEAD']).trim() || null; } catch { head = null; }
    try { shortHead = runGit(root, ['rev-parse', '--short', 'HEAD']).trim() || null; } catch { shortHead = null; }
    try { dirty = runGit(root, ['status', '--porcelain']).trim().length > 0; } catch { dirty = false; }
    return { available: true, branch, head, shortHead, dirty };
  } catch {
    return { available: false, branch: null, head: null, shortHead: null, dirty: false };
  }
}

export function readSnapshotAtRev(root, rev) {
  const resolved = validateRev(rev);
  if (resolved === 'work') return buildSnapshot(root);
  if (!isGitAvailable(root)) {
    if (resolved === 'HEAD') return readDiskSnapshot(root);
    return null;
  }
  const raw = tryGitShow(root, `${resolved}:${SNAPSHOT_PATH}`);
  if (raw === null) return null;
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (e) {
    throw codedError('CORRUPT_SNAPSHOT', `corrupt snapshot JSON at ${resolved}: ${e.message}`);
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed) || !parsed.entries || typeof parsed.entries !== 'object' || Array.isArray(parsed.entries)) {
    throw codedError('CORRUPT_SNAPSHOT', `invalid snapshot structure at ${resolved}`);
  }
  if (typeof parsed.fingerprint !== 'string' || !parsed.fingerprint.startsWith('sha256:')) {
    try { parsed.fingerprint = computeFingerprint(parsed); } catch { /* leave */ }
  }
  return parsed;
}

export function readFileAtRev(root, rev, file, startLine, endLine) {
  const resolved = validateRev(rev);
  if (!isValidSourcePath(file)) {
    throw codedError('INVALID_FILE', `invalid source file path: ${JSON.stringify(file)}`);
  }
  if (!Number.isInteger(startLine) || startLine < 1) {
    throw codedError('INVALID_RANGE', `startLine must be a positive integer (got ${JSON.stringify(startLine)})`);
  }
  if (!Number.isInteger(endLine) || endLine < startLine) {
    throw codedError('INVALID_RANGE', `endLine must be an integer >= startLine (got ${JSON.stringify(endLine)})`);
  }
  let raw;
  if (resolved === 'work' || (resolved === 'HEAD' && !isGitAvailable(root))) {
    const abs = path.join(root, ...file.split('/'));
    try {
      raw = fs.readFileSync(abs, 'utf8');
    } catch (e) {
      throw codedError(e && e.code === 'ENOENT' ? 'NOT_FOUND' : 'READ_ERROR', `cannot read ${file}: ${e.message}`);
    }
  } else {
    if (!isGitAvailable(root)) {
      throw codedError('GIT_UNAVAILABLE', 'git is unavailable for this revision');
    }
    const out = tryGitShow(root, `${resolved}:${file}`);
    if (out === null) throw codedError('NOT_FOUND', `file not found at ${resolved}: ${file}`);
    raw = out;
  }
  const text = raw.replace(/\r\n?/g, '\n');
  const lines = splitLines(text);
  const total = lines.length;
  const truncated = endLine > total;
  const effectiveEnd = Math.min(endLine, total);
  const slice = startLine <= effectiveEnd ? lines.slice(startLine - 1, effectiveEnd) : [];
  const excerpt = slice.join('\n');
  return {
    text: excerpt,
    sha256: sha256Hex(excerpt),
    startLine,
    endLine: effectiveEnd,
    truncated,
  };
}

export function isSnapshotInputDirty(root) {
  try {
    if (!isGitAvailable(root)) return false;
    const out = runGit(root, ['status', '--porcelain', '--', 'src', 'tools/workbench/data']);
    return out.trim().length > 0;
  } catch {
    return false;
  }
}

function parseChangelogSummaries(markdown) {
  const lines = String(markdown).replace(/\r\n?/g, '\n').split('\n');
  const entries = [];
  let current = null;
  for (const line of lines) {
    if (/^##\s+/.test(line)) {
      if (current) entries.push(current);
      const heading = line.replace(/^##\s+/, '').trim();
      let date = null;
      let title = heading;
      let hash = null;
      const m = /^(\d{4}-\d{2}-\d{2})\s*(?:[—–-]\s*)?(.*)$/.exec(heading);
      if (m) {
        date = m[1];
        title = (m[2] || '').trim();
      }
      const hm = /\(([0-9a-fA-F]{4,40})\)\s*$/.exec(title);
      if (hm) {
        hash = hm[1].toLowerCase();
        title = title.slice(0, hm.index).trim();
      }
      current = { heading, date, title, hash };
    }
  }
  if (current) entries.push(current);
  return entries;
}

function changelogSummaryForCommit(markdown, row) {
  const entries = parseChangelogSummaries(markdown);
  if (entries.length === 0) return '';
  const shortLower = String(row.shortHash || '').toLowerCase();
  const fullLower = String(row.rev || '').toLowerCase();
  let match = entries.find(e => e.hash && (fullLower.startsWith(e.hash) || (shortLower && e.hash.startsWith(shortLower))));
  if (!match) match = entries.find(e => e.date && e.date === row.date);
  if (!match) return '';
  return match.title || match.heading;
}

function formatChangeSummary(previousSnapshot, currentSnapshot) {
  if (!previousSnapshot) {
    const count = currentSnapshot && currentSnapshot.entries ? Object.keys(currentSnapshot.entries).length : 0;
    return `added ${count}, removed 0, modified 0`;
  }
  const diff = diffSnapshots(previousSnapshot, currentSnapshot);
  const { added, removed, modified } = diff.summary;
  if (added === 0 && removed === 0 && modified === 0) return 'no entry changes';
  return `added ${added}, removed ${removed}, modified ${modified}`;
}

export function listHistory(root) {
  if (!isGitAvailable(root)) {
    return { available: false, error: 'git unavailable or not a git repository', commits: [] };
  }
  let logOut;
  try {
    logOut = runGit(root, [
      'log',
      '--format=%H%x1f%h%x1f%ad%x1f%s',
      '--date=short',
      '--',
      SNAPSHOT_PATH,
      CHANGELOG_PATH,
      MEDIA_PATH,
    ]);
  } catch (e) {
    return { available: true, error: e && e.message ? e.message : String(e), commits: [] };
  }
  const rows = logOut.split('\n').map(l => l.trim()).filter(Boolean).map(line => {
    const parts = line.split('\x1f');
    return {
      rev: parts[0] || '',
      shortHash: parts[1] || '',
      date: parts[2] || '',
      subject: parts.slice(3).join('\x1f'),
    };
  });

  const commits = [];
  for (const row of rows) {
    const rawSnapshot = tryGitShow(root, `${row.rev}:${SNAPSHOT_PATH}`);
    const snapshot = rawSnapshot === null ? null : parseSnapshotJson(rawSnapshot);
    const hasSnapshot = !!snapshot;
    const fingerprint = snapshot && typeof snapshot.fingerprint === 'string' ? snapshot.fingerprint : null;
    const entryCount = snapshot && snapshot.entries ? Object.keys(snapshot.entries).length : 0;

    let previousSnapshot = null;
    if (hasSnapshot) {
      const rawPrev = tryGitShow(root, `${row.rev}^1:${SNAPSHOT_PATH}`);
      if (rawPrev !== null) previousSnapshot = parseSnapshotJson(rawPrev);
    }
    const snapshotChanged = hasSnapshot && (!previousSnapshot || previousSnapshot.fingerprint !== snapshot.fingerprint);
    const changeSummary = snapshotChanged ? formatChangeSummary(previousSnapshot, snapshot) : '';

    let changelogSummary = '';
    const rawChangelog = tryGitShow(root, `${row.rev}:${CHANGELOG_PATH}`);
    if (rawChangelog !== null) changelogSummary = changelogSummaryForCommit(rawChangelog, row);

    commits.push({
      rev: row.rev,
      shortHash: row.shortHash,
      date: row.date,
      subject: row.subject,
      hasSnapshot,
      fingerprint,
      entryCount,
      changeSummary,
      changelogSummary,
    });
  }
  return { available: true, commits };
}

export function listSnapshotFingerprints(root, rev = 'HEAD') {
  try {
    if (!isGitAvailable(root)) return [];
    const resolved = rev === 'work' ? 'HEAD' : validateRev(rev);
    const logOut = runGit(root, ['log', '--format=%H', resolved, '--', SNAPSHOT_PATH]);
    const shas = logOut.split('\n').map(s => s.trim()).filter(Boolean);
    const out = [];
    for (const sha of shas) {
      const raw = tryGitShow(root, `${sha}:${SNAPSHOT_PATH}`);
      if (raw === null) continue;
      const snapshot = parseSnapshotJson(raw);
      if (snapshot && typeof snapshot.fingerprint === 'string') out.push(snapshot.fingerprint);
    }
    return out;
  } catch {
    return [];
  }
}
