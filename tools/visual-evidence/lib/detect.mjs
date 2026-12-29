// Automatic change detection for VFX updates.
// Compares the previous release's commit against the current worktree using
// vfx.catalog.json, vfx.snapshot.json and anchor source files, then maps the
// affected catalog entries onto configured stage/map/sequence scenarios.

import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { readJson } from './browser.mjs';
import { STAGE_SPECS, RACE_SCENARIOS, SEQ_SPECS } from './scenarios.mjs';

export const CATALOG_REL = 'tools/workbench/data/vfx.catalog.json';
export const SNAPSHOT_REL = 'tools/workbench/data/vfx.snapshot.json';

function git(root, args) {
  return execFileSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] });
}

export function gitShowText(root, ref, relPath) {
  try {
    return git(root, ['show', `${ref}:${relPath}`]);
  } catch {
    return null;
  }
}

export function getHeadInfo(root) {
  let commit = 'unknown';
  let dirty = false;
  let branch = '';
  try { commit = git(root, ['rev-parse', '--short', 'HEAD']).trim(); } catch { /* ignore */ }
  try { branch = git(root, ['branch', '--show-current']).trim(); } catch { /* ignore */ }
  try {
    const st = git(root, ['status', '--porcelain', '--untracked-files=no']);
    dirty = st.trim().length > 0;
  } catch { /* ignore */ }
  // A release capture itself writes only ignored artifacts; source/tool/docs edits make the tree dirty.
  // Hash the tracked diff plus relevant untracked source files so a dirty capture still
  // identifies exactly which worktree source state was rendered.
  let sourceTreeHash = '';
  try {
    const h = createHash('sha256');
    h.update(git(root, ['rev-parse', 'HEAD']));
    h.update(git(root, ['ls-tree', '-r', 'HEAD', '--', 'src', 'tools', 'docs', 'tests', 'Road Rash.html']));
    h.update(git(root, ['diff', 'HEAD', '--', 'src', 'tools', 'docs', 'tests', 'Road Rash.html']));
    const status = git(root, ['status', '--porcelain', '--untracked-files=all']);
    for (const line of status.split(/\r?\n/)) {
      if (!line.startsWith('?? ')) continue;
      const rel = line.slice(3).trim();
      if (!/^(src|tools|docs|tests)\//.test(rel) || rel.startsWith('artifacts/')) continue;
      try { h.update(rel); h.update(fs.readFileSync(path.join(root, rel))); } catch { /* ignore */ }
    }
    sourceTreeHash = h.digest('hex').slice(0, 16);
  } catch { /* ignore */ }
  return { commit, dirty, branch, sourceTreeHash };
}

function canonical(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  const keys = Object.keys(value).sort();
  return '{' + keys.map(k => JSON.stringify(k) + ':' + canonical(value[k])).join(',') + '}';
}

function sameJson(a, b) {
  return canonical(a) === canonical(b);
}

function parseJsonText(text) {
  if (!text) return null;
  try { return JSON.parse(text); } catch { return null; }
}

function changedFilesFrom(root, ref) {
  const set = new Set();
  try {
    const out = git(root, ['diff', '--name-only', ref, '--']);
    for (const line of out.split(/\r?\n/)) if (line.trim()) set.add(line.trim());
  } catch { /* ignore */ }
  return set;
}

function collectAnchorFiles(entry, snapEntry) {
  const files = new Set();
  for (const a of (entry && entry.anchors) || []) if (a && a.file) files.add(a.file);
  for (const s of (snapEntry && snapEntry.extracted && snapEntry.extracted.sources) || []) if (s && s.file) files.add(s.file);
  return files;
}

function catalogReasons(prevEntry, curEntry) {
  const reasons = [];
  if (!prevEntry) return ['new-entry'];
  if (sameJson(prevEntry, curEntry)) return reasons;
  if (!sameJson(prevEntry.preview, curEntry.preview)) reasons.push('catalog:preview');
  if (!sameJson(prevEntry.anchors, curEntry.anchors)) reasons.push('catalog:anchors');
  if (!sameJson(prevEntry.qualityNotes, curEntry.qualityNotes)) reasons.push('catalog:quality-notes');
  if (!reasons.length) reasons.push('catalog:meta');
  return reasons;
}

function snapshotReasons(prevSnap, curSnap) {
  const reasons = [];
  if (!prevSnap && curSnap) return ['snapshot:new'];
  if (!curSnap && prevSnap) return ['snapshot:removed'];
  if (prevSnap && curSnap && !sameJson(prevSnap, curSnap)) {
    reasons.push('snapshot');
    if (!sameJson(prevSnap.extracted, curSnap.extracted)) reasons.push('snapshot:extracted');
    if (!sameJson(prevSnap.preview, curSnap.preview)) reasons.push('snapshot:preview');
  }
  return reasons;
}

export function loadCatalog(root) {
  const cur = readJson(path.join(root, CATALOG_REL), null);
  return cur && Array.isArray(cur.entries) ? cur : { schemaVersion: 1, entries: [] };
}

export function detectAffectedEntries(root, fromRef) {
  const prevCatalog = parseJsonText(gitShowText(root, fromRef, CATALOG_REL)) || { entries: [] };
  const curCatalog = loadCatalog(root);
  const prevSnapshot = parseJsonText(gitShowText(root, fromRef, SNAPSHOT_REL)) || { entries: {} };
  const curSnapshot = readJson(path.join(root, SNAPSHOT_REL), { entries: {} });
  const changedFiles = changedFilesFrom(root, fromRef);

  const prevCatById = new Map((prevCatalog.entries || []).map(e => [e.id, e]));
  const prevSnapEntries = prevSnapshot.entries || {};
  const curSnapEntries = curSnapshot.entries || {};
  const affected = [];
  const seen = new Set();

  for (const entry of curCatalog.entries || []) {
    if (!entry || !entry.id) continue;
    seen.add(entry.id);
    const prevEntry = prevCatById.get(entry.id) || null;
    const reasons = catalogReasons(prevEntry, entry);
    reasons.push(...snapshotReasons(prevSnapEntries[entry.id], curSnapEntries[entry.id]));
    const files = new Set([
      ...collectAnchorFiles(entry, curSnapEntries[entry.id]),
      ...collectAnchorFiles(prevEntry, prevSnapEntries[entry.id]),
    ]);
    for (const f of files) if (changedFiles.has(f)) reasons.push('source:' + f);
    const unique = [...new Set(reasons)];
    if (!unique.length) continue;
    const st = entry.preview && entry.preview.stage;
    affected.push({
      id: entry.id,
      layer: entry.layer || '',
      group: entry.group || '',
      name: entry.name || entry.id,
      status: entry.status || '',
      removed: false,
      reasons: unique,
      hasStage: !!(entry.preview && entry.preview.mode === 'live' && st),
    });
  }
  for (const prevEntry of prevCatalog.entries || []) {
    if (!prevEntry || !prevEntry.id || seen.has(prevEntry.id)) continue;
    affected.push({
      id: prevEntry.id,
      layer: prevEntry.layer || '',
      group: prevEntry.group || '',
      name: prevEntry.name || prevEntry.id,
      status: 'removed',
      removed: true,
      reasons: ['removed-entry'],
      hasStage: false,
    });
  }
  return {
    fromRef,
    changedFiles: [...changedFiles].sort(),
    affected,
    affectedIds: affected.filter(a => !a.removed).map(a => a.id),
  };
}

function coverMatch(sc, ids) {
  const cov = sc.covers || { exact: [], prefixes: [] };
  for (const id of ids) {
    if ((cov.exact || []).includes(id)) return true;
    for (const p of cov.prefixes || []) if (id.startsWith(p)) return true;
  }
  return false;
}

export function planCapture({ affected, catalog, all = false, entriesOverride = null, noGeneric = false }) {
  const catalogById = new Map(((catalog && catalog.entries) || []).map(e => [e.id, e]));
  let affectedList = affected.slice();
  if (entriesOverride && entriesOverride.length) {
    const byId = new Map(affectedList.map(a => [a.id, a]));
    affectedList = entriesOverride.map(id => {
      const existing = byId.get(id);
      const entry = catalogById.get(id);
      if (existing) return { ...existing, reasons: [...new Set([...existing.reasons, 'explicit'])], removed: false };
      const st = entry && entry.preview && entry.preview.stage;
      return {
        id,
        layer: (entry && entry.layer) || '',
        group: (entry && entry.group) || '',
        name: (entry && (entry.name || entry.id)) || id,
        status: (entry && entry.status) || 'unknown',
        removed: !entry,
        reasons: entry ? ['explicit'] : ['explicit:missing-from-catalog'],
        hasStage: !!(entry && entry.preview && entry.preview.mode === 'live' && st),
      };
    });
  }
  const affectedIds = new Set(affectedList.filter(a => !a.removed).map(a => a.id));
  const stageSpecs = STAGE_SPECS.filter(spec => all || affectedIds.has(spec.target));
  const pairScenarios = RACE_SCENARIOS.filter(sc => all || coverMatch(sc, affectedIds));
  const seqSpecs = SEQ_SPECS.filter(spec => all || affectedIds.has(spec.target));
  const configuredStageTargets = new Set(STAGE_SPECS.map(s => s.target));
  const genericEntries = [];
  if (!noGeneric) {
    const candidates = all ? (catalog && catalog.entries) || [] : (catalog && catalog.entries) || [];
    for (const entry of candidates) {
      if (!entry || !entry.id) continue;
      if (!all && !affectedIds.has(entry.id)) continue;
      if (configuredStageTargets.has(entry.id)) continue;
      const st = entry.preview && entry.preview.stage;
      if (!entry.preview || entry.preview.mode !== 'live' || !st) continue;
      if (all && entry.status && entry.status !== 'active') continue;
      genericEntries.push(entry.id);
    }
  }
  return {
    all: !!all,
    noGeneric: !!noGeneric,
    affectedList,
    affectedIds: [...affectedIds],
    stageSpecs,
    pairScenarios,
    seqSpecs,
    genericEntries,
    removedEntries: affectedList.filter(a => a.removed).map(a => a.id),
  };
}

export function summarizePlan(plan) {
  const lines = [];
  lines.push(`scope: ${plan.all ? 'FULL SWEEP (--all)' : 'INCREMENTAL (auto-detected)'}${plan.noGeneric ? ' · generic stages disabled' : ''}`);
  lines.push(`affected entries: ${plan.affectedList.length} (removed ${plan.removedEntries.length})`);
  for (const a of plan.affectedList.slice(0, 40)) {
    lines.push(`  - ${a.id}${a.name && a.name !== a.id ? ' · ' + a.name : ''} [${a.reasons.join(', ')}]`);
  }
  if (plan.affectedList.length > 40) lines.push(`  … ${plan.affectedList.length - 40} more`);
  lines.push(`stages: ${plan.stageSpecs.length} configured · ${plan.genericEntries.length} generic catalog stages`);
  lines.push(`real-map pairs: ${plan.pairScenarios.length} · frame sequences: ${plan.seqSpecs.length}`);
  if (plan.genericEntries.length) lines.push(`generic entries: ${plan.genericEntries.slice(0, 20).join(', ')}${plan.genericEntries.length > 20 ? ' …' : ''}`);
  return lines.join('\n');
}

export function parseEntriesArg(value) {
  if (!value) return null;
  return String(value).split(',').map(s => s.trim()).filter(Boolean);
}

export function assertCatalogEntryExists(catalog, id) {
  return ((catalog && catalog.entries) || []).some(e => e && e.id === id);
}

export function describeFileChanges(root, fromRef) {
  const changed = changedFilesFrom(root, fromRef);
  return [...changed].sort();
}

export { gitShowText as gitShow };
export function fileExists(root, rel) {
  return fs.existsSync(path.join(root, rel));
}
