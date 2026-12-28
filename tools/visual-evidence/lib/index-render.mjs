// Static offline Game VFX Visual Regression Workbench renderer.
// Renders every release into its own pane (`data-release-pane`), preserving
// all relative asset links and DOM contracts verified by verifyEvidence().

import fs from 'node:fs';
import path from 'node:path';
import {
  escapeHtml, normalizeRel, resolveOutPath, loadDefaultCatalog,
  catalogCategoryInfo, imageOnlyReason, collectReleaseCoverage, CATALOG_CATEGORY_ORDER, REPO_ROOT,
} from './manifest.mjs';
import { RACE_SCENARIOS, SEQ_SPECS } from './scenarios.mjs';
import { INDEX_STYLE } from './index-styles.mjs';
import { INDEX_CLIENT_JS } from './index-client.mjs';

const MAX_INLINE_REVIEW_BYTES = 512 * 1024;

// Safe relative path sanitizer for HTML src/href attributes.
// Rejects dangerous URI schemes (javascript:, vbscript:, data:, etc.) and protocol-relative //.
function safeAssetUrl(raw) {
  if (raw == null) return '';
  const s = normalizeRel(raw).trim();
  if (!s) return '';
  if (s.startsWith('//')) return '';
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(s)) return '';
  return s;
}

// ---------- Inline SVG Icons (zero external dependencies) ----------
const ICON = {
  sidebar: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><rect x="3" y="4" width="18" height="16" rx="2"/><line x1="9" y1="4" x2="9" y2="20"/></svg>',
  chevDown: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1"><polyline points="6 9 12 15 18 9"/></svg>',
  search: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>',
  expand: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="15 3 21 3 21 9"/><polyline points="9 21 3 21 3 15"/><line x1="21" y1="3" x2="14" y2="10"/><line x1="3" y1="21" x2="10" y2="14"/></svg>',
  sun: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="4"/><line x1="12" y1="2" x2="12" y2="5"/><line x1="12" y1="19" x2="12" y2="22"/><line x1="4.9" y1="4.9" x2="7" y2="7"/><line x1="17" y1="17" x2="19.1" y2="19.1"/><line x1="2" y1="12" x2="5" y2="12"/><line x1="19" y1="12" x2="22" y2="12"/><line x1="4.9" y1="19.1" x2="7" y2="17"/><line x1="17" y1="7" x2="19.1" y2="4.9"/></svg>',
  copy: '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>',
  help: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><path d="M9.1 9a3 3 0 0 1 5.8 1c0 2-3 3-3 3"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>',
  play: '<svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor"><polygon points="6 4 20 12 6 20 6 4"/></svg>',
};

// ---------- Metadata & Formatting Helpers ----------
function sideLabel(rel, side) {
  const part = side === 'before' ? rel.from : rel.to;
  const commit = part && part.commit ? ` [${part.commit}]` : '';
  const dirty = part && part.dirty ? ' (dirty)' : '';
  const label = part && part.label ? part.label : (side === 'before' ? '上一版' : '当前版');
  return `${side === 'before' ? 'BEFORE' : 'AFTER'} · ${label}${commit}${dirty}`;
}

function shortSideBadge(rel, side, asset) {
  const part = side === 'before' ? rel.from : rel.to;
  const commit = (asset && asset.commit) || (part && part.commit) || '';
  const dirty = (side === 'after' && part && part.dirty) ? ' (dirty)' : '';
  const inh = (side === 'before' && asset && asset.inheritedFrom) ? ` · 继承自 ${asset.inheritedFrom} 的 after` : '';
  return `${side === 'before' ? 'BEFORE' : 'AFTER'}${commit ? ' ' + commit : ''}${dirty}${inh}`;
}

function inheritedNote(asset, side) {
  if (side === 'before' && asset && asset.inheritedFrom) return ` · 继承自 ${asset.inheritedFrom} 的 after`;
  return '';
}

function commitRangeText(rel) {
  const from = (rel.from && rel.from.commit) || '?';
  const to = (rel.to && rel.to.commit) || '?';
  return `${from} → ${to}`;
}

function scopeShortLabel(rel) {
  const scope = rel.scope || {};
  if (scope.kind === 'baseline') return '基线全量';
  if (scope.fullSweep) return '全量巡检';
  const count = (scope.affectedEntries || []).length;
  return `增量 · ${count} 条`;
}

function extractNamespace(entryId) {
  const s = String(entryId || '');
  const cleaned = s.replace(/^(?:pilot-[a-z]+__|batch\d+__|preset__|auto__)/i, '');
  const parts = cleaned.split('.');
  if (parts.length >= 3 && parts[0] === 'cos') return `${parts[0]}.${parts[1]}.${parts[2]}`;
  if (parts.length >= 2) return `${parts[0]}.${parts[1]}`;
  return parts[0] || 'other';
}

function extractEntryTarget(id, spec) {
  if (spec && spec.target) return spec.target;
  if (spec && spec.entryId) return spec.entryId;
  return String(id || '').replace(/^(?:pilot-[a-z]+__|batch\d+__|preset__|auto__)/i, '');
}

function hasAssetWarning(asset) {
  if (!asset) return false;
  if (asset.glError != null && asset.glError !== 0) return true;
  if (Array.isArray(asset.glErrors) && asset.glErrors.length > 0) return true;
  if (Array.isArray(asset.errors) && asset.errors.length > 0) return true;
  const st = asset.fxStats;
  if (st) {
    if ((st.overflowEvictions || 0) > 0) return true;
    if ((st.vboRebuilds || 0) > 0) return true;
  }
  return false;
}

function computeReleaseHealth(rel) {
  let glErrors = 0;
  let errors = 0;
  let overflow = 0;
  let overflowEntries = 0;
  let vboRebuilds = 0;
  let warnCards = 0;

  const inspectPair = (pair) => {
    const a = pair && pair.after;
    if (!a) return;
    let cardWarn = false;
    if (a.glError != null && a.glError !== 0) { glErrors += 1; cardWarn = true; }
    if (Array.isArray(a.glErrors) && a.glErrors.length) { glErrors += a.glErrors.length; cardWarn = true; }
    if (Array.isArray(a.errors) && a.errors.length) { errors += a.errors.length; cardWarn = true; }
    if (a.fxStats) {
      const ov = Number(a.fxStats.overflowEvictions || 0);
      if (ov > 0) { overflow += ov; overflowEntries += 1; cardWarn = true; }
      const vb = Number(a.fxStats.vboRebuilds || 0);
      if (vb > 0) { vboRebuilds += vb; cardWarn = true; }
    }
    if (cardWarn) warnCards += 1;
  };

  for (const shot of Object.values((rel.stages && rel.stages.shots) || {})) inspectPair(shot);
  for (const pair of Object.values((rel.mapPairs && rel.mapPairs.pairs) || {})) inspectPair(pair);
  return { glErrors, errors, overflow, overflowEntries, vboRebuilds, warnCards };
}

function isFiniteNum(v) {
  return typeof v === 'number' && Number.isFinite(v);
}

function formatDelta(beforeVal, afterVal, kind = 'neutral') {
  if (!isFiniteNum(beforeVal) || !isFiniteNum(afterVal)) return '';
  const d = afterVal - beforeVal;
  if (d === 0) return '';
  const sign = d > 0 ? '+' : '';
  let cls = d > 0 ? 'delta-up' : 'delta-down';
  if (kind === 'bad-up') cls = d > 0 ? 'delta-err' : 'delta-down';
  return `<span class="from">${beforeVal}→</span><span class="${cls}">${sign}${d}</span>`;
}

function renderMetricChip(label, val, extra = '', level = '') {
  const cls = level ? `metric-chip ${level}` : 'metric-chip';
  return `<span class="${cls}"><span class="k">${escapeHtml(label)}</span><span class="v">${escapeHtml(val)}</span>${extra}</span>`;
}

function renderTelemetry(rel, before, after) {
  const chips = [];
  const b = before || null;
  const a = after || null;
  const primary = a || b;
  const bs = (b && b.fxStats) || null;
  const as = (a && a.fxStats) || null;
  const ps = as || bs;

  if (primary && (primary.parts != null || (b && b.parts != null))) {
    const pv = a && a.parts != null ? a.parts : (b && b.parts != null ? b.parts : '-');
    const delta = formatDelta(b && b.parts, a && a.parts);
    chips.push(renderMetricChip('parts', pv, delta));
  }

  if (ps) {
    if (ps.coreCount != null || ps.secondaryCount != null || ps.ambientCount != null) {
      const triple = `${ps.coreCount ?? '-'}/${ps.secondaryCount ?? '-'}/${ps.ambientCount ?? '-'}`;
      const bTriple = bs && (bs.coreCount != null || bs.secondaryCount != null || bs.ambientCount != null)
        ? `${bs.coreCount ?? '-'}/${bs.secondaryCount ?? '-'}/${bs.ambientCount ?? '-'}`
        : '';
      let deltaHtml = '';
      if (bs && as) {
        const dc = isFiniteNum(bs.coreCount) && isFiniteNum(as.coreCount) ? as.coreCount - bs.coreCount : null;
        const ds = isFiniteNum(bs.secondaryCount) && isFiniteNum(as.secondaryCount) ? as.secondaryCount - bs.secondaryCount : null;
        const da = isFiniteNum(bs.ambientCount) && isFiniteNum(as.ambientCount) ? as.ambientCount - bs.ambientCount : null;
        if ((dc && dc !== 0) || (ds && ds !== 0) || (da && da !== 0)) {
          const fmt = (n) => (n == null ? '-' : (n > 0 ? `+${n}` : String(n)));
          const sum = (dc || 0) + (ds || 0) + (da || 0);
          deltaHtml = `<span class="from">${escapeHtml(bTriple)}→</span><span class="${sum > 0 ? 'delta-up' : 'delta-down'}">${fmt(dc)}/${fmt(ds)}/${fmt(da)}</span>`;
        }
      }
      const tip = bTriple && bTriple !== triple ? ` title="before: ${escapeHtml(bTriple)}"` : '';
      chips.push(`<span class="metric-chip"${tip}><span class="k">core/sec/amb</span><span class="v">${escapeHtml(triple)}</span>${deltaHtml}</span>`);
    }
    if (ps.activeLights != null) {
      chips.push(renderMetricChip('lights', ps.activeLights, formatDelta(bs && bs.activeLights, as && as.activeLights)));
    }
    if (ps.distortionCount != null) {
      chips.push(renderMetricChip('distort', ps.distortionCount, formatDelta(bs && bs.distortionCount, as && as.distortionCount)));
    }
    if (ps.postPasses != null) {
      chips.push(renderMetricChip('postPasses', ps.postPasses, formatDelta(bs && bs.postPasses, as && as.postPasses)));
    }
    if (ps.overflowEvictions != null) {
      const ov = Number(ps.overflowEvictions);
      chips.push(renderMetricChip('overflow', ov, formatDelta(bs && bs.overflowEvictions, as && as.overflowEvictions, 'bad-up'), ov > 0 ? 'err' : ''));
    }
    if (ps.vboRebuilds != null) {
      const vb = Number(ps.vboRebuilds);
      chips.push(renderMetricChip('vboRebuilds', vb, formatDelta(bs && bs.vboRebuilds, as && as.vboRebuilds, 'bad-up'), vb > 0 ? 'warn' : ''));
    }
    if (ps.drawCalls != null) {
      chips.push(renderMetricChip('drawCalls', ps.drawCalls, formatDelta(bs && bs.drawCalls, as && as.drawCalls)));
    }
    if (ps.particleDrawCalls != null) {
      chips.push(renderMetricChip('partDC', ps.particleDrawCalls, formatDelta(bs && bs.particleDrawCalls, as && as.particleDrawCalls)));
    }
  }

  if (a && a.glError != null) {
    const isErr = a.glError !== 0;
    chips.push(renderMetricChip('glError', a.glError, '', isErr ? 'err' : ''));
  }
  if (a && Array.isArray(a.glErrors) && a.glErrors.length) {
    chips.push(renderMetricChip('glErrors', a.glErrors.join(','), '', 'err'));
  }
  if (a && Array.isArray(a.errors) && a.errors.length) {
    chips.push(renderMetricChip('errors', a.errors.length, '', 'err'));
  }
  if (primary && primary.dom) {
    const domStr = `sparks ${primary.dom.sparks ?? '-'} / confetti ${primary.dom.confetti ?? '-'}`;
    chips.push(renderMetricChip('dom', domStr));
  }
  if (!chips.length) {
    chips.push('<span class="metric-chip"><span class="k">stats</span><span class="v">—</span></span>');
  }

  const fromLabel = `${(rel.from && rel.from.commit) || '?'}${b && b.inheritedFrom ? ` (继承自 ${b.inheritedFrom} 的 after)` : ''}`;
  const toLabel = `${(rel.to && rel.to.commit) || '?'}${rel.to && rel.to.dirty ? ' (dirty)' : ''}`;
  const quality = ps && ps.quality ? ` · ${ps.quality}` : '';

  return `<div class="telemetry-strip mono">
    <div class="metrics-row">${chips.join('')}</div>
    <span class="inherit-note">BEFORE: ${escapeHtml(fromLabel)} → AFTER: ${escapeHtml(toLabel)}${escapeHtml(quality)}</span>
  </div>`;
}

// ---------- Card & Section Builders ----------
function imgFigure(rel, asset, side) {
  const label = sideLabel(rel, side) + inheritedNote(asset, side);
  const badge = shortSideBadge(rel, side, asset);
  if (!asset || !asset.file) {
    return `<figure class="frame-box empty">
      <div class="frame-missing">无${side === 'before' ? '上一版' : '当前版'}画面（新增条目或未变更）</div>
      <span class="frame-badge mono ${side}" title="${escapeHtml(label)}">${escapeHtml(badge)}</span>
    </figure>`;
  }
  const fileRaw = safeAssetUrl(asset.file);
  if (!fileRaw) {
    return `<figure class="frame-box empty">
      <div class="frame-missing">无效或缺失画面路径</div>
      <span class="frame-badge mono ${side}" title="${escapeHtml(label)}">${escapeHtml(badge)}</span>
    </figure>`;
  }
  const file = escapeHtml(fileRaw);
  return `<figure class="frame-box" data-open-lb>
    <img src="${file}" loading="lazy" alt="${escapeHtml(rel.id + ' ' + side)}">
    <div class="crosshair"><div class="crosshair-x"></div><div class="crosshair-y"></div></div>
    <span class="frame-badge mono ${side}" title="${escapeHtml(label)}">${escapeHtml(badge)}</span>
    <span class="frame-sub-badge mono">点击全屏检视</span>
  </figure>`;
}

function renderDiffCard(rel, opts) {
  const { id, before, after, badgeHtml, extraBadgeHtml = '', desc = '', ns = '', searchExtra = '', isFresh = false, title = '' } = opts;
  const beforeFile = before && before.file ? safeAssetUrl(before.file) : '';
  const afterFile = after && after.file ? safeAssetUrl(after.file) : '';
  const beforeLabel = shortSideBadge(rel, 'before', before);
  const afterLabel = shortSideBadge(rel, 'after', after);
  const warn = hasAssetWarning(after);
  const searchText = [id, title, desc, ns, searchExtra].filter(Boolean).join(' ');

  return `<article class="diff-card" id="card-${escapeHtml(rel.id)}-${escapeHtml(id.replace(/[^a-zA-Z0-9_-]/g, '_'))}" data-card-id="${escapeHtml(id)}" data-ns="${escapeHtml(ns)}" data-search="${escapeHtml(searchText)}" data-has-warning="${warn ? 'true' : 'false'}" data-is-fresh="${isFresh ? 'true' : 'false'}" data-mode="sbs" data-before-file="${escapeHtml(beforeFile)}" data-after-file="${escapeHtml(afterFile)}" data-before-label="${escapeHtml(beforeLabel)}" data-after-label="${escapeHtml(afterLabel)}">
    <div class="card-header">
      <div class="card-meta">
        ${title ? `<div class="card-title" title="${escapeHtml(title)}">${escapeHtml(title)}</div>` : ''}
        <button type="button" class="entry-id-btn mono" data-copy="${escapeHtml(id)}" title="点击复制条目 ID">${escapeHtml(id)}${ICON.copy}</button>
        ${badgeHtml}
        ${isFresh ? '<span class="tag-badge fresh">本版新增</span>' : ''}
        ${warn ? '<span class="tag-badge warn">存在告警</span>' : ''}
        ${extraBadgeHtml}
        ${desc ? `<span class="card-desc">${escapeHtml(desc)}</span>` : ''}
      </div>
      <div class="card-tools">
        <div class="seg-group card-mode-group" role="group" aria-label="单卡对比模式">
          <button type="button" class="seg-btn active" data-mode="sbs">并排</button>
          <button type="button" class="seg-btn" data-mode="slider">卷帘</button>
          <button type="button" class="seg-btn" data-mode="blink">A/B</button>
          <button type="button" class="seg-btn" data-mode="diff">差值</button>
        </div>
        <button type="button" class="btn-ghost btn-icon-sm card-exposure-btn" title="暗部提亮 / 曝光预览">${ICON.sun}</button>
        <button type="button" class="btn-ghost btn-icon-sm card-lightbox-btn" title="全屏灯箱检视">${ICON.expand}</button>
        <button type="button" class="qa-btn pass" data-qa="pass">✓ 通过</button>
        <button type="button" class="qa-btn flag" data-qa="flag">⚑ 标记</button>
      </div>
    </div>
    <div class="stage-wrap">
      <div class="view-pane view-sbs active" data-view="sbs">${imgFigure(rel, before, 'before')}${imgFigure(rel, after, 'after')}</div>
    </div>
    ${renderTelemetry(rel, before, after)}
  </article>`;
}

function collectStageEntries(rel) {
  const stages = rel.stages || {};
  const specs = Array.isArray(stages.specs) ? stages.specs : [];
  const shots = stages.shots || {};
  const entries = [];
  const seen = new Set();

  for (const spec of specs) {
    const shot = shots[spec.id];
    if (!shot || (!shot.before && !shot.after)) continue;
    seen.add(spec.id);
    entries.push({ id: spec.id, spec, before: shot.before || null, after: shot.after || null, group: spec.group || '其他' });
  }
  for (const [id, shot] of Object.entries(shots)) {
    if (seen.has(id) || !shot || (!shot.before && !shot.after)) continue;
    entries.push({ id, spec: null, before: shot.before || null, after: shot.after || null, group: '其他' });
  }
  return entries;
}

function renderStages(rel, stageEntries) {
  if (!stageEntries.length) {
    return '<div class="empty-state">本版本未收录工作台独立舞台截图。</div>';
  }
  const groups = new Map();
  for (const item of stageEntries) {
    if (!groups.has(item.group)) groups.set(item.group, []);
    const isAuto = Boolean((item.spec && item.spec.auto) || item.id.startsWith('auto__'));
    const target = extractEntryTarget(item.id, item.spec);
    const badgeHtml = isAuto
      ? '<span class="tag-badge auto">自动收录</span>'
      : '<span class="tag-badge preset">预置舞台</span>';
    const isFresh = Boolean(item.after && !item.before);
    groups.get(item.group).push(renderDiffCard(rel, {
      id: item.id,
      before: item.before,
      after: item.after,
      badgeHtml,
      title: (item.spec && item.spec.title) || '',
      desc: (item.spec && item.spec.note) || '',
      ns: extractNamespace(target),
      searchExtra: `${item.group} ${target} ${(item.spec && (item.spec.presetName || item.spec.preset)) || ''} ${isAuto ? 'auto' : 'preset'}`,
      isFresh,
    }));
  }
  return [...groups.entries()]
    .map(([group, cards]) => `<div class="batch-group"><div class="batch-label">${escapeHtml(group)} <span class="section-count-pill mono">${cards.length}</span></div>${cards.join('')}</div>`)
    .join('');
}

function scenarioLookup(rel) {
  const map = new Map();
  for (const sc of RACE_SCENARIOS) map.set(sc.id, sc);
  for (const sc of (rel.mapPairs && rel.mapPairs.scenarios) || []) if (sc && sc.id) map.set(sc.id, sc);
  return map;
}

function collectMapEntries(rel) {
  const pairs = (rel.mapPairs && rel.mapPairs.pairs) || {};
  const scenarioMap = scenarioLookup(rel);
  const entries = [];
  for (const [id, pair] of Object.entries(pairs)) {
    if (!pair || (!pair.before && !pair.after)) continue;
    const sc = scenarioMap.get(id) || {};
    entries.push({ id, sc, before: pair.before || null, after: pair.after || null, group: sc.group || '其他' });
  }
  return entries;
}

function renderMaps(rel, mapEntries) {
  if (!mapEntries.length) {
    return '<div class="empty-state">本版本未收录实机 / 对应地图对照。</div>';
  }
  const groups = new Map();
  for (const item of mapEntries) {
    if (!groups.has(item.group)) groups.set(item.group, []);
    const sc = item.sc;
    const mapId = sc.map || (item.after && item.after.map) || '?';
    const coords = `z=${sc.z != null ? sc.z : '-'} lat=${sc.lat != null ? sc.lat : '-'}`;
    const exactList = (sc.covers && Array.isArray(sc.covers.exact)) ? sc.covers.exact.join(' ') : '';
    const ns = (sc.covers && Array.isArray(sc.covers.exact) && sc.covers.exact[0])
      ? extractNamespace(sc.covers.exact[0])
      : `map.${mapId}`;
    const isFresh = Boolean(item.after && !item.before);
    groups.get(item.group).push(renderDiffCard(rel, {
      id: item.id,
      before: item.before,
      after: item.after,
      badgeHtml: `<span class="tag-badge map">实机地图 · ${escapeHtml(mapId)}</span>`,
      extraBadgeHtml: `<span class="tag-badge mono">${escapeHtml(coords)}</span>`,
      desc: sc.note || '',
      ns,
      searchExtra: `${item.group} ${mapId} ${coords} ${exactList}`,
      isFresh,
    }));
  }
  return [...groups.entries()]
    .map(([group, cards]) => `<div class="batch-group"><div class="batch-label">${escapeHtml(group)} <span class="section-count-pill mono">${cards.length}</span></div>${cards.join('')}</div>`)
    .join('');
}

function renderSeqSide(rel, id, side, it) {
  const label = sideLabel(rel, side) + inheritedNote(it, side);
  const badge = shortSideBadge(rel, side, it);
  if (!it || !it.contactPng) {
    return `<div class="seq-side">
      <div class="seq-side-head"><span class="seq-side-pill mono ${side}" title="${escapeHtml(label)}">${escapeHtml(badge)}</span></div>
      <div class="seq-thumb" style="min-height:180px;display:flex;align-items:center;justify-content:center"><div class="frame-missing">无${side === 'before' ? '上一版' : '当前版'}帧序列</div></div>
      <div class="seq-side-body"><span class="inherit-note">${escapeHtml(label)}</span></div>
    </div>`;
  }
  const playerUrl = escapeHtml(safeAssetUrl(it.playerHtml));
  const contactUrl = escapeHtml(safeAssetUrl(it.contactHtml));
  const contactPng = escapeHtml(safeAssetUrl(it.contactPng));
  const metaUrl = escapeHtml(safeAssetUrl(it.metaJson));
  const frameChip = `<span class="tag-badge mono">${escapeHtml(it.frameCount ?? '-')} 帧 / raw ${escapeHtml(it.rawFrameCount ?? '-')}</span>`;
  return `<div class="seq-side">
    <div class="seq-side-head">
      <span class="seq-side-pill mono ${side}" title="${escapeHtml(label)}">${escapeHtml(badge)}</span>
      ${frameChip}
    </div>
    <a class="seq-thumb" href="${playerUrl}" title="打开逐帧播放器">
      <img src="${contactPng}" loading="lazy" alt="${escapeHtml(id + ' ' + side)}">
    </a>
    <div class="seq-side-body">
      <div class="seq-meta-row">
        <span class="mono" style="color:var(--text-muted)">3×3 接触表 · 源帧 1280×720</span>
        ${it.inheritedFrom ? `<span class="inherit-note mono">继承自 ${escapeHtml(it.inheritedFrom)} 的 after</span>` : '<span class="inherit-note mono">本版采样</span>'}
      </div>
      <div class="seq-actions">
        <a class="btn-primary-sm" href="${playerUrl}">${ICON.play} 逐帧播放器 player.html</a>
        <a class="btn-ghost btn-sm" href="${contactUrl}">contact.html</a>
        <a class="btn-ghost btn-sm mono" href="${metaUrl}">meta.json</a>
      </div>
    </div>
  </div>`;
}

function renderSequences(rel) {
  const items = (rel.sequences && rel.sequences.items) || {};
  const seqMap = new Map(SEQ_SPECS.map(s => [s.id, s]));
  const blocks = [];
  for (const [id, byKey] of Object.entries(items)) {
    if (!byKey || (!byKey.before && !byKey.after)) continue;
    const spec = seqMap.get(id) || { title: id, phaseNote: '' };
    blocks.push(`<article class="seq-card" data-seq-card="${escapeHtml(id)}" data-seq-search="${escapeHtml([id, spec.title, spec.phaseNote].filter(Boolean).join(' '))}">
      <div class="seq-card-head">
        <div>
          <div class="seq-title">${escapeHtml(spec.title)} <span class="tag-badge mono" style="margin-left:6px">${escapeHtml(id)}</span></div>
          ${spec.phaseNote ? `<div class="seq-phase">${escapeHtml(spec.phaseNote)}</div>` : ''}
        </div>
        <span class="tag-badge mono">ultra 档多帧采样</span>
      </div>
      <div class="seq-sides">
        ${renderSeqSide(rel, id, 'before', byKey.before)}
        ${renderSeqSide(rel, id, 'after', byKey.after)}
      </div>
    </article>`);
  }
  return blocks.join('') || '<div class="empty-state">本版本未收录试点三段节奏帧序列。</div>';
}

// Exact-only mapping from catalog ID to real card. Cosmetic presets are only
// ever resolved through their own dedicated stage card; no prefix matching.
function buildEntryCardIndex(stageEntries, mapEntries) {
  const byTarget = new Map();
  for (const st of stageEntries) {
    const t = extractEntryTarget(st.id, st.spec);
    if (t && !byTarget.has(t)) byTarget.set(t, st.id);
    byTarget.set(st.id, st.id);
  }
  const byExact = mapEntries.map(m => ({
    cardId: m.id,
    exact: (m.sc.covers && Array.isArray(m.sc.covers.exact)) ? m.sc.covers.exact : [],
  })).filter(m => m.exact.length);
  return (entryId) => {
    if (byTarget.has(entryId)) return byTarget.get(entryId);
    if (String(entryId || '').startsWith('cos.')) return null;
    for (const m of byExact) if (m.exact.includes(entryId)) return m.cardId;
    return null;
  };
}

function reasonBadge(reasons, removed) {
  if (removed) return '<span class="reason-badge rem">removed</span>';
  if (!reasons || !reasons.length) return '';
  const hasNew = reasons.some(r => r === 'new-entry' || r === 'snapshot:new');
  const hasSnap = reasons.some(r => r.startsWith('snapshot'));
  const hasSrc = reasons.some(r => r.startsWith('source:'));
  const hasCat = reasons.some(r => r.startsWith('catalog'));
  const tags = [];
  if (hasNew) tags.push('<span class="reason-badge new">new</span>');
  else if (hasSnap) tags.push('<span class="reason-badge snap">snapshot</span>');
  if (hasSrc) tags.push('<span class="reason-badge src">source</span>');
  if (hasCat && !hasNew && !hasSnap) tags.push('<span class="reason-badge">catalog</span>');
  if (!tags.length) tags.push(`<span class="reason-badge">${escapeHtml(reasons[0].split(':')[0])}</span>`);
  return tags.slice(0, 2).join('');
}

function renderScopeBrief(rel, stageEntries, mapEntries, seqCount) {
  const scope = rel.scope || {};
  const affected = scope.affectedEntries || [];
  const health = computeReleaseHealth(rel);
  const scopeKindLabel = scope.kind === 'baseline' ? '基线整体对照' : (scope.fullSweep ? '完整巡检 (--all)' : '自动检测增量');
  const healthPill = (health.glErrors || health.errors || health.overflow)
    ? `<span class="kpi-pill alert">⚠ glErrors <strong>${health.glErrors}</strong> · errors <strong>${health.errors}</strong> · overflow <strong>${health.overflow}</strong>${health.overflowEntries ? ` (${health.overflowEntries} 条)` : ''}</span>`
    : (health.vboRebuilds > 0
      ? `<span class="kpi-pill warn">⚠ glErrors <strong>0</strong> · vboRebuilds <strong>${health.vboRebuilds}</strong></span>`
      : '<span class="kpi-pill healthy">✓ glErrors <strong>0</strong> · errors <strong>0</strong> · overflow <strong>0</strong></span>');

  const findCard = buildEntryCardIndex(stageEntries, mapEntries);
  const nsGroups = new Map();
  for (const a of affected) {
    const ns = extractNamespace(a.id);
    if (!nsGroups.has(ns)) nsGroups.set(ns, []);
    nsGroups.get(ns).push(a);
  }
  const affectedMarkup = affected.length
    ? `<div class="affected-groups">${[...nsGroups.entries()].map(([ns, list]) => {
      const chips = list.map(a => {
        const cardId = findCard(a.id);
        const fullReasons = (a.reasons || []).join(', ');
        const tip = [a.name || '', fullReasons ? `原因: ${fullReasons}` : '', cardId ? `点击定位到卡片: ${cardId}` : '无对应截图（image-only 或未捕获）'].filter(Boolean).join(' | ');
        const noImg = a.hasStage === false && !cardId;
        const inner = `${escapeHtml(a.id)}${reasonBadge(a.reasons, a.removed)}${noImg ? '<span class="reason-badge">image-only</span>' : ''}`;
        if (cardId) {
          return `<button type="button" class="entry-chip mono${a.removed ? ' removed' : ''}" data-jump-card="${escapeHtml(cardId)}" title="${escapeHtml(tip)}">${inner}</button>`;
        }
        return `<span class="entry-chip no-capture mono${a.removed ? ' removed' : ''}" title="${escapeHtml(tip)}">${inner}</span>`;
      }).join('');
      return `<div class="affected-ns-row"><span class="affected-ns-label mono">${escapeHtml(ns)}</span>${chips}</div>`;
    }).join('')}</div>`
    : '<p class="section-note" style="margin-bottom:6px">—（初始整体基线对照，无增量受影响条目清单）</p>';

  const notes = (rel.notes || []).map(n => `<li>${escapeHtml(n)}</li>`).join('');
  const genericCount = (scope.genericEntries && scope.genericEntries.length) || 0;

  return `<div class="release-brief" data-section="summary">
    <div class="brief-kpi-row">
      <div class="brief-title-block">
        <h2 class="brief-title">${escapeHtml(rel.id)} · ${escapeHtml(rel.label || '')}</h2>
        <span class="brief-sub mono">${escapeHtml((rel.createdAt || '').slice(0, 19).replace('T', ' '))} · ${escapeHtml(scopeKindLabel)}</span>
      </div>
      <div class="kpi-strip mono">
        <span class="kpi-pill">受影响 <strong>${affected.length}</strong>${genericCount ? ` (自动舞台 ${genericCount})` : ''}</span>
        <span class="kpi-pill">捕获 <strong>舞台 ${stageEntries.length} · 实景 ${mapEntries.length} · 序列 ${seqCount}</strong></span>
        ${healthPill}
      </div>
    </div>
    <div class="brief-collapsible">
      <button type="button" class="brief-toggle-bar" data-brief-toggle aria-expanded="false">
        <span>受影响条目索引 (${affected.length}) 与变更说明 — 点击条目标签自动展开分类并定位</span>
        <span class="brief-toggle-lbl mono">展开 ▾</span>
      </button>
      <div class="brief-details">
        ${affectedMarkup}
        ${notes ? `<ul class="notes-list">${notes}</ul>` : ''}
      </div>
    </div>
  </div>`;
}

function renderCollapsibleSection({ key, idx, title, countLabel, desc, noteHtml = '', bodyHtml, sectionId = '' }) {
  const idAttr = sectionId ? ` id="${escapeHtml(sectionId)}"` : '';
  return `<section class="section-block"${idAttr} data-section="${escapeHtml(key)}" data-collapsible-section>
    <button type="button" class="section-head-btn" aria-expanded="true">
      <div class="section-head-left">
        <h2 class="section-title"><span class="section-idx mono">${escapeHtml(idx)}</span>${escapeHtml(title)}</h2>
        <span class="section-count-pill mono">${escapeHtml(countLabel)}</span>
      </div>
      <div class="section-head-right">
        ${desc ? `<span class="section-desc mono">${escapeHtml(desc)}</span>` : ''}
        <span class="section-chevron">${ICON.chevDown}</span>
      </div>
    </button>
    <div class="section-body">
      ${noteHtml}
      ${bodyHtml}
    </div>
  </section>`;
}

function renderStageOutlinePane(rel, isLatest, stageEntries) {
  const groups = new Map();
  for (const st of stageEntries) {
    if (!groups.has(st.group)) groups.set(st.group, []);
    const label = (st.spec && st.spec.title) || st.id.replace(/^(?:pilot-[a-z]+__|batch\d+__|preset__|auto__)/i, '');
    groups.get(st.group).push({ id: st.id, label });
  }
  const groupHtml = [...groups.entries()].map(([g, items]) => {
    const startCollapsed = items.length > 5;
    const links = items.map(it => `<a class="nav-item-link mono" href="#top" data-jump-card="${escapeHtml(it.id)}" data-outline-card="${escapeHtml(it.id)}" title="${escapeHtml(it.label + ' · ' + it.id)}"><span class="lbl">${escapeHtml(it.label)}</span><span class="status-dot"></span></a>`).join('');
    return `<div class="nav-subgroup${startCollapsed ? ' collapsed' : ''}"><button type="button" class="nav-subgroup-btn"><span class="sg-title">${escapeHtml(g)} (${items.length})</span><span class="sg-chev">▾</span></button><div class="nav-subgroup-items">${links}</div></div>`;
  }).join('');
  return `<div class="nav-outline-pane" data-stage-outline-pane="${escapeHtml(rel.id)}"${isLatest ? '' : ' hidden'}>
    ${groupHtml ? `<div class="nav-sublist">${groupHtml}</div>` : ''}
  </div>`;
}

function renderSeqOutlinePane(rel, isLatest) {
  const items = (rel.sequences && rel.sequences.items) || {};
  const seqMap = new Map(SEQ_SPECS.map(s => [s.id, s]));
  const rows = [];
  for (const [id, byKey] of Object.entries(items)) {
    if (!byKey || (!byKey.before && !byKey.after)) continue;
    const spec = seqMap.get(id) || { title: id };
    rows.push(`<a class="nav-item-link mono" href="#top" data-jump-seq="${escapeHtml(id)}" data-outline-seq="${escapeHtml(id)}" data-seq-search="${escapeHtml([id, spec.title].filter(Boolean).join(' '))}" title="${escapeHtml(spec.title)}"><span class="lbl">${escapeHtml(id)}</span></a>`);
  }
  return `<div class="nav-outline-pane" data-seq-outline-pane="${escapeHtml(rel.id)}"${isLatest ? '' : ' hidden'}>
    ${rows.length ? `<div class="nav-sublist">${rows.join('')}</div>` : ''}
  </div>`;
}

function renderMapOutlinePane(rel, isLatest, mapEntries) {
  if (!mapEntries.length) {
    return `<div class="nav-outline-pane" data-map-outline-pane="${escapeHtml(rel.id)}"${isLatest ? '' : ' hidden'}></div>`;
  }
  const links = mapEntries.map(m => `<a class="nav-item-link mono" href="#top" data-jump-card="${escapeHtml(m.id)}" data-outline-card="${escapeHtml(m.id)}" title="${escapeHtml(m.id)}"><span class="lbl">${escapeHtml(m.id)}</span><span class="status-dot"></span></a>`).join('');
  return `<div class="nav-outline-pane" data-map-outline-pane="${escapeHtml(rel.id)}"${isLatest ? '' : ' hidden'}>
    <div class="nav-sublist">${links}</div>
  </div>`;
}

function renderReviewOutlineItems(orderedReviews) {
  if (!orderedReviews.length) return '';
  const links = orderedReviews.map((r, i) => {
    const res = String(r.result || '').toUpperCase();
    const isPass = res === 'PASS';
    const roundLabel = r.round != null ? `Round ${r.round}` : (r.out ? path.basename(r.out) : `Review ${i + 1}`);
    const badge = res ? `<span class="nav-review-badge mono ${isPass ? 'pass' : 'fix'}">${escapeHtml(res.replace(/_/g, ' '))}</span>` : '';
    return `<a class="nav-item-link" href="#reviews-global" data-jump-review="rv-${i}" title="${escapeHtml(r.out || roundLabel)}"><span class="lbl">${escapeHtml(roundLabel)}</span>${badge}</a>`;
  }).join('');
  return `<div class="nav-sublist">${links}</div>`;
}

function readReviewText(outRoot, relPath) {
  if (!outRoot || !relPath) return null;
  try {
    const abs = resolveOutPath(outRoot, relPath);
    if (!fs.existsSync(abs)) return null;
    const stat = fs.statSync(abs);
    if (stat.size > MAX_INLINE_REVIEW_BYTES) return null;
    return fs.readFileSync(abs, 'utf8');
  } catch {
    return null;
  }
}

function renderReviewsSection(manifest, outRoot) {
  const rawItems = (manifest.reviews && Array.isArray(manifest.reviews.items)) ? manifest.reviews.items : [];
  const ordered = [...rawItems].sort((a, b) => (Number(b.round || 0) - Number(a.round || 0)));
  if (!ordered.length) {
    return renderCollapsibleSection({
      key: 'reviews',
      idx: '4',
      title: '原始独立评审存档（常驻只读）',
      countLabel: '0 轮',
      desc: 'reviews/ · 原始内容未改写',
      bodyHtml: '<div class="empty-state">尚未复制原始独立评审输出。</div>',
      sectionId: 'reviews-global',
    });
  }

  const tabs = ordered.map((r, i) => {
    const res = String(r.result || '').toUpperCase();
    const isPass = res === 'PASS';
    const shaShort = r.sha256 ? `sha256: ${String(r.sha256).slice(0, 16)}…` : '';
    const roundLabel = r.round != null ? `Round ${r.round}` : (r.out ? path.basename(r.out) : `Review ${i + 1}`);
    return `<button type="button" class="review-tab${i === 0 ? ' active' : ''}" data-review-tab="rv-${i}" data-sha-short="${escapeHtml(shaShort)}">${escapeHtml(roundLabel)}${res ? ` <span class="review-status ${isPass ? 'pass' : 'fix'}">${escapeHtml(res.replace(/_/g, ' '))}</span>` : ''}</button>`;
  }).join('');

  const firstSha = ordered[0].sha256 ? `sha256: ${String(ordered[0].sha256).slice(0, 16)}…` : '';
  const panes = ordered.map((r, i) => {
    const relOut = safeAssetUrl(r.out || '');
    const content = readReviewText(outRoot, relOut);
    const metaInfo = [
      relOut ? `<a href="${escapeHtml(relOut)}" style="color:var(--accent);text-decoration:none">${escapeHtml(relOut)}</a>` : '',
      r.bytes != null ? `${escapeHtml(r.bytes)} bytes` : '',
      r.sha256 ? `<span title="${escapeHtml(r.sha256)}">sha256 ${escapeHtml(String(r.sha256).slice(0, 16))}…</span>` : '',
    ].filter(Boolean).join(' · ');
    const body = content != null
      ? `<pre class="review-content">${escapeHtml(content)}</pre>`
      : `<div class="empty-state" style="margin:12px">离线预览文本未内联（点击上方链接查看原始文件 <a href="${escapeHtml(relOut)}" style="color:var(--accent)">${escapeHtml(relOut)}</a>）。</div>`;
    return `<div class="review-pane${i === 0 ? ' active' : ''}" data-review-pane="rv-${i}">
      <div class="review-pane-meta mono"><span>${metaInfo}</span><span>原始文件未改写 · 只读存档</span></div>
      ${body}
    </div>`;
  }).join('');

  const noteHtml = manifest.reviews && manifest.reviews.note
    ? `<p class="section-note">${escapeHtml(manifest.reviews.note)}</p>`
    : '';

  return renderCollapsibleSection({
    key: 'reviews',
    idx: '4',
    title: '原始独立评审存档（常驻只读）',
    countLabel: `${ordered.length} 轮评审`,
    desc: 'reviews/ · 原始内容未改写 · 附 sha256',
    noteHtml,
    bodyHtml: `<div class="reviews-box">
      <div class="review-tabs">
        <div class="review-tab-list">${tabs}</div>
        <span class="mono" id="reviewSha" style="font-size:11px;color:var(--text-muted)">${escapeHtml(firstSha)}</span>
      </div>
      ${panes}
    </div>`,
    sectionId: 'reviews-global',
  });
}

function renderHelpModal(manifest, releases, affectedTotal) {
  const baseline = manifest.baselineCommit || '—';
  const current = manifest.currentCommit || '—';
  return `<div class="modal-backdrop" id="helpModal" role="dialog" aria-modal="true" aria-label="CLI 命令与口径说明">
    <div class="help-modal">
      <div class="modal-head">
        <strong>CLI 命令、口径与工具说明</strong>
        <button type="button" class="btn-ghost btn-icon-sm" id="closeHelpBtn" aria-label="关闭">✕</button>
      </div>
      <div class="modal-body">
        <p style="margin:0;color:var(--text-secondary);font-size:12px;line-height:1.6">
          本面板对应 <code>docs/VFX_UPGRADE.md</code> §4 / §7 0.3 / §8，由 <code>tools/visual-evidence/</code> 生成，产物位于已忽略目录 <code>artifacts/visual-evidence/</code>（不提交至 Git），纯离线单文件可直接打开。每次特效更新追加一个新 release，保留历史版本与“上一版 → 新版”对照。
        </p>
        <div class="help-meta-grid">
          <div class="help-meta-card"><b>版本范围</b><span class="mono">共 ${releases.length} 版 · 基线 ${escapeHtml(baseline)} → 当前 ${escapeHtml(current)} · 累计受影响 ${affectedTotal} 条</span></div>
          <div class="help-meta-card"><b>捕获档位与分辨率</b><span class="mono">实景 high / 序列 ultra · 1280×720</span></div>
          <div class="help-meta-card"><b>证据清单与文档</b><a href="manifest.json" class="mono">manifest.json</a> · <code>tools/visual-evidence/README.md</code></div>
        </div>
        <div style="display:grid;gap:7px">
          <div class="cmd-row"><div><code>npm run visual:update</code><div style="font-size:11px;color:var(--text-muted)">自动检测变更并追加一个新 release（推荐日常使用）</div></div><button type="button" class="btn-ghost btn-sm" data-copy="npm run visual:update">复制</button></div>
          <div class="cmd-row"><div><code>npm run visual:update:all</code><div style="font-size:11px;color:var(--text-muted)">完整巡检：全部预置场景 + 所有 live catalog 通用舞台</div></div><button type="button" class="btn-ghost btn-sm" data-copy="npm run visual:update:all">复制</button></div>
          <div class="cmd-row"><div><code>npm run visual:index</code><div style="font-size:11px;color:var(--text-muted)">仅基于 manifest.json 重建 index.html 面板</div></div><button type="button" class="btn-ghost btn-sm" data-copy="npm run visual:index">复制</button></div>
          <div class="cmd-row"><div><code>npm run visual:verify</code><div style="font-size:11px;color:var(--text-muted)">校验 manifest、序列帧、index.html 相对链接与版本面板完整性</div></div><button type="button" class="btn-ghost btn-sm" data-copy="npm run visual:verify">复制</button></div>
        </div>
        <div style="font-size:11.5px;color:var(--text-muted);border-top:1px solid var(--border-subtle);padding-top:10px;line-height:1.8">
          快捷键：<span class="kbd">/</span> 聚焦搜索 · 卷帘获得焦点后 <span class="kbd">←</span>/<span class="kbd">→</span> 微调（<span class="kbd">Shift</span> 步进 10%） · 灯箱内 <span class="kbd">1</span> 并排 / <span class="kbd">2</span> 卷帘 / <span class="kbd">3</span> A-B / <span class="kbd">4</span> 差值 · <span class="kbd">Space</span> 按住瞬切 BEFORE · <span class="kbd">←</span>/<span class="kbd">→</span> 切换卡片 · 滚轮缩放 100%–400% + 拖拽平移 · <span class="kbd">Esc</span> 关闭。
        </div>
      </div>
    </div>
  </div>`;
}

function renderLightboxModal() {
  return `<div class="modal-backdrop" id="lightboxModal" role="dialog" aria-modal="true" aria-label="全屏灯箱检视器">
    <div class="lightbox">
      <div class="lightbox-top">
        <div class="lightbox-top-left">
          <strong class="mono" id="lbTitle" style="font-size:13px">—</strong>
          <span class="tag-badge mono" id="lbIndexBadge">0 / 0</span>
          <span class="tag-badge mono" id="lbZoomBadge">100%</span>
        </div>
        <div class="lightbox-top-right">
          <div class="seg-group" id="lbModeGroup">
            <button type="button" class="seg-btn" data-lb-mode="sbs">1 并排</button>
            <button type="button" class="seg-btn active" data-lb-mode="slider">2 卷帘</button>
            <button type="button" class="seg-btn" data-lb-mode="blink">3 A/B</button>
            <button type="button" class="seg-btn" data-lb-mode="diff">4 差值</button>
          </div>
          <button type="button" class="btn-ghost btn-sm" id="lbExposureBtn" title="暗部提亮">${ICON.sun} 提亮</button>
          <button type="button" class="btn-ghost btn-sm" id="lbResetZoom">重置缩放</button>
          <button type="button" class="btn-ghost btn-sm" id="lbPrev">← 上一卡</button>
          <button type="button" class="btn-ghost btn-sm" id="lbNext">下一卡 →</button>
          <button type="button" class="btn-ghost btn-icon-sm" id="closeLightboxBtn" aria-label="关闭灯箱">✕</button>
        </div>
      </div>
      <div class="lightbox-stage" id="lbStage">
        <div class="lightbox-zoom-layer" id="lbZoomLayer"></div>
      </div>
      <div class="lightbox-foot">
        <span>滚轮缩放 (100%–400%) · 放大后拖拽平移 · 按住 <span class="kbd">Space</span> 在 A/B 模式瞬切 BEFORE</span>
        <span><span class="kbd">1</span>–<span class="kbd">4</span> 切换模式 · <span class="kbd">←</span> <span class="kbd">→</span> 切换卡片 · <span class="kbd">Esc</span> 关闭灯箱</span>
      </div>
    </div>
  </div>`;
}

function catalogEntrySearchText(entry) {
  const tags = Array.isArray(entry.tags) ? entry.tags : [];
  return [
    entry.id, entry.name, entry.en, entry.summary, entry.trigger, entry.layer, entry.group,
    ...tags, imageOnlyReason(entry), entry.notes || '', entry.qualityNotes ? JSON.stringify(entry.qualityNotes) : '',
  ].filter(Boolean).join(' ');
}

function catalogInitialStatus(entry, cardId) {
  if (entry.preview && entry.preview.mode === 'image-only') return 'placeholder';
  return cardId ? 'captured' : 'uncaptured';
}

function catalogStatusBadgeText(status) {
  if (status === 'captured') return '已捕获';
  if (status === 'placeholder') return '仅占位';
  return '未捕获';
}

function renderCatalogSection(catalog, releases) {
  const entries = Array.isArray(catalog && catalog.entries) ? catalog.entries.filter(e => e && e.id) : [];
  const latestId = releases.length ? releases.at(-1).id : '';
  const coverageByRelease = {};
  for (const r of releases) coverageByRelease[r.id] = collectReleaseCoverage(r, catalog || { entries: [] }).captured;
  const latestCoverage = coverageByRelease[latestId] || {};

  const groups = new Map();
  for (const entry of entries) {
    const cat = catalogCategoryInfo(entry);
    if (!groups.has(cat.key)) groups.set(cat.key, { label: cat.label, entries: [] });
    groups.get(cat.key).entries.push(entry);
  }
  const orderedKeys = [
    ...CATALOG_CATEGORY_ORDER.filter(k => groups.has(k)),
    ...[...groups.keys()].filter(k => !CATALOG_CATEGORY_ORDER.includes(k)),
  ];

  const counts = { captured: 0, placeholder: 0, uncaptured: 0 };
  const categoryCounts = {};
  for (const entry of entries) {
    const cat = catalogCategoryInfo(entry);
    categoryCounts[cat.key] = (categoryCounts[cat.key] || 0) + 1;
    counts[catalogInitialStatus(entry, latestCoverage[entry.id])]++;
  }

  const catButtons = [`<button type="button" class="filter-pill catalog-filter-pill active" data-catalog-cat-filter="all">全部 <span class="mono">${entries.length}</span></button>`]
    .concat(orderedKeys.map(key => `<button type="button" class="filter-pill catalog-filter-pill" data-catalog-cat-filter="${escapeHtml(key)}">${escapeHtml(groups.get(key).label)} <span class="mono">${groups.get(key).entries.length}</span></button>`))
    .join('');
  const statusButtons = ['all', 'captured', 'placeholder', 'uncaptured'].map(st => {
    const label = st === 'all' ? '全部状态' : catalogStatusBadgeText(st);
    const cnt = st === 'all' ? entries.length : counts[st];
    return `<button type="button" class="filter-pill catalog-status-pill${st === 'all' ? ' active' : ''}" data-catalog-status-filter="${st}">${label} <span class="mono" data-catalog-status-count="${st}">${cnt}</span></button>`;
  }).join('');

  const groupsHtml = orderedKeys.map(key => {
    const group = groups.get(key);
    const rows = group.entries.map(entry => {
      const cat = catalogCategoryInfo(entry);
      const mode = (entry.preview && entry.preview.mode) || 'unknown';
      const reason = imageOnlyReason(entry);
      const cardId = latestCoverage[entry.id] || '';
      const status = catalogInitialStatus(entry, cardId);
      const tags = Array.isArray(entry.tags) ? entry.tags : [];
      const summary = entry.summary || '';
      const trigger = entry.trigger || '';
      const jumpHtml = status === 'captured' && cardId
        ? `<button type="button" class="cat-jump-btn" data-catalog-jump="${escapeHtml(cardId)}">查看卡片 →</button>`
        : '<span class="cat-jump-none">无对应卡片</span>';
      const placeholderReason = mode === 'image-only'
        ? `<span class="cat-reason">占位原因：${escapeHtml(reason || '未提供占位原因')}</span>`
        : '';
      return `<li class="catalog-item" id="catalog-${escapeHtml(entry.id.replace(/[^a-zA-Z0-9_-]/g, '_'))}" data-catalog-item data-catalog-id="${escapeHtml(entry.id)}" data-catalog-category="${escapeHtml(cat.key)}" data-catalog-mode="${escapeHtml(mode)}" data-catalog-live="${mode === 'live' ? 'true' : 'false'}" data-catalog-status="${status}" data-catalog-search="${escapeHtml(catalogEntrySearchText(entry))}">
        <div class="cat-row-head">
          <span class="cat-status-badge ${status}" data-catalog-status-badge>${catalogStatusBadgeText(status)}</span>
          <span class="cat-name">${escapeHtml(entry.name || entry.id)}</span>
          <button type="button" class="entry-id-btn mono cat-id-btn" data-copy="${escapeHtml(entry.id)}" title="点击复制条目 ID">${escapeHtml(entry.id)}</button>
          ${entry.en ? `<span class="cat-en mono">${escapeHtml(entry.en)}</span>` : ''}
          <span class="cat-jump-slot" data-catalog-jump-slot>${jumpHtml}</span>
        </div>
        <div class="cat-detail">
          ${summary ? `<span class="cat-summary">${escapeHtml(summary)}</span>` : ''}
          ${trigger ? `<span class="cat-trigger">触发：${escapeHtml(trigger)}</span>` : ''}
          ${tags.length ? `<span class="cat-tags mono">${tags.map(t => `#${escapeHtml(t)}`).join(' ')}</span>` : ''}
        </div>
        <div class="cat-reason-row" data-catalog-reason-row>${placeholderReason}</div>
      </li>`;
    }).join('');
    return `<div class="catalog-group" data-catalog-group="${escapeHtml(key)}">
      <div class="catalog-group-head"><span class="batch-label">${escapeHtml(group.label)}</span><span class="section-count-pill mono">${group.entries.length} 条</span></div>
      <ul class="catalog-list">${rows}</ul>
    </div>`;
  }).join('');

  const stateJson = JSON.stringify({ latestReleaseId: latestId, releases: coverageByRelease }).replace(/</g, '\\u003c');
  return `<section class="section-block catalog-section" id="catalog-section" data-catalog-section>
    <div class="section-head static-head" data-catalog-head>
      <div class="section-head-left">
        <h2 class="section-title"><span class="section-idx mono">★</span>全量特效目录 <span class="mono" style="color:var(--text-muted);font-weight:500">vfx.catalog.json</span></h2>
        <span class="section-count-pill mono" id="catalogTotalCount">${entries.length} 条</span>
      </div>
      <div class="section-head-right">
        <span class="section-desc mono">离线内嵌 · 按真实特效种类分组 · 状态随版本切换计算</span>
      </div>
    </div>
    <div class="section-body">
      <p class="section-note">覆盖 catalog 全部条目：<strong>已捕获</strong>表示当前选中版本有实际卡片/图像（可点击定位）；<strong>仅占位</strong>为 <code>preview.mode=image-only</code>（展示 catalog 给出的占位原因，无截图）；<strong>未捕获</strong>为 live 条目在当前版本没有实际捕获。任意 ID 都能在搜索框中跨分类搜到。</p>
      <div class="catalog-toolbar">
        <div class="catalog-search-wrap">
          <span class="search-icon">${ICON.search}</span>
          <input type="text" id="catalogSearchInput" class="catalog-search-input" placeholder="搜索全部 ${entries.length} 条：ID / 中文名 / en / summary / tags..." aria-label="搜索全量特效目录" autocomplete="off">
          <button type="button" class="mini-link-btn" id="catalogClearBtn">清空搜索</button>
        </div>
        <div class="catalog-filter-row"><span class="catalog-filter-label">分类</span><div class="filter-pills" id="catalogCatFilters">${catButtons}</div></div>
        <div class="catalog-filter-row"><span class="catalog-filter-label">状态</span><div class="filter-pills" id="catalogStatusFilters">${statusButtons}</div></div>
        <div class="catalog-filter-status mono" id="catalogFilterStatus">显示 ${entries.length} / ${entries.length} 条（版本 ${escapeHtml(latestId || '—')}）</div>
      </div>
      <div class="catalog-groups" id="catalogGroups">${groupsHtml || '<div class="empty-state">catalog 为空。</div>'}</div>
    </div>
  </section>
  <script type="application/json" id="veCatalogState">${stateJson}</script>`;
}

export function renderIndexHtml(manifest, options = {}) {
  const outRoot = options.outRoot || null;
  const releases = Array.isArray(manifest.releases) ? manifest.releases : [];
  const latest = releases.at(-1) || null;
  const latestId = latest ? latest.id : '';
  const latestDirty = Boolean(latest && latest.to && latest.to.dirty);
  const affectedTotal = releases.reduce((n, r) => n + ((r.scope && r.scope.affectedEntries) || []).length, 0);

  const selectOptions = releases.toReversed().map(r =>
    `<option value="${escapeHtml(r.id)}"${r.id === latestId ? ' selected' : ''}>${escapeHtml(r.id)} · ${escapeHtml(commitRangeText(r))} · ${escapeHtml(r.label || '')}</option>`
  ).join('');

  const releaseButtons = releases.toReversed().map(r => {
    const scope = r.scope || {};
    const isFull = Boolean(scope.fullSweep || scope.kind === 'baseline');
    const count = (scope.affectedEntries || []).length;
    const scopeTag = scope.kind === 'baseline' ? '基线全量' : (isFull ? '全量' : `增量 · ${count} 条`);
    const date = (r.createdAt || '').slice(0, 10);
    const dirty = Boolean(r.to && r.to.dirty);
    return `<button type="button" class="release-opt${r.id === latestId ? ' active' : ''}" data-release-btn="${escapeHtml(r.id)}" data-commits="${escapeHtml(commitRangeText(r))}" data-scope-label="${escapeHtml(scopeShortLabel(r))}" data-date="${escapeHtml(date)}" data-dirty="${dirty ? 'true' : 'false'}">
      <div class="release-opt-top">
        <span class="rel-title"><span class="mono" style="color:var(--accent)">${escapeHtml(r.id)}</span> · ${escapeHtml(r.label || '')}</span>
        ${dirty ? '<span class="dirty-tag">dirty</span>' : ''}
      </div>
      <div class="release-opt-meta mono">
        <span>${escapeHtml(commitRangeText(r))} · ${escapeHtml(date || '—')}</span>
        <span class="scope-mini${isFull ? ' full' : ''}">${escapeHtml(scopeTag)}</span>
      </div>
    </button>`;
  }).join('');

  const releaseData = releases.map(r => {
    const stageEntries = collectStageEntries(r);
    const mapEntries = collectMapEntries(r);
    const seqCount = Object.values((r.sequences && r.sequences.items) || {}).filter(x => x && (x.before || x.after)).length;
    return { r, stageEntries, mapEntries, seqCount };
  });

  const panes = releaseData.map(({ r, stageEntries, mapEntries, seqCount }) => {
    const hidden = r.id !== latestId ? ' hidden' : '';
    const stageSec = renderCollapsibleSection({
      key: 'stages',
      idx: '1',
      title: '工作台独立舞台（上一版 / 新版）',
      countLabel: `${stageEntries.length} 组对照`,
      desc: 'previewStage · background=false · muted=true · postMode=pulse',
      noteHtml: '<p class="section-note">同 previewStage 配置；新版本只拍摄 after，before 继承自上一版对应条目的最新 after。自动收录条目来自 catalog preview.stage / recipe。</p>',
      bodyHtml: renderStages(r, stageEntries),
    });
    const seqSec = renderCollapsibleSection({
      key: 'sequences',
      idx: '2',
      title: '试点三段节奏（帧序列与接触表）',
      countLabel: `${seqCount} 组序列`,
      desc: 'ultra 档 · 3×3 contact.png + 逐帧播放器',
      bodyHtml: renderSequences(r),
    });
    const mapSec = renderCollapsibleSection({
      key: 'maps',
      idx: '3',
      title: '实机 / 对应地图对照（真实流程）',
      countLabel: `${mapEntries.length} 组实景`,
      desc: 'high 档实机触发 · attack / boost / overdrive / shield / finish',
      noteHtml: '<p class="section-note">真实游戏流程触发（attack/hitEnemy/boost/overdrive/shield/triggerPurpleLightning/finishNow→results）；before 继承上一版对应条目的 after。</p>',
      bodyHtml: renderMaps(r, mapEntries),
    });
    // Keep exact literal `data-release-pane="<id>"` / `data-release-pane="<id>" hidden` order for test regexes.
    return `<section class="release-pane" data-stage-count="${stageEntries.length}" data-seq-count="${seqCount}" data-map-count="${mapEntries.length}" data-release-pane="${escapeHtml(r.id)}"${hidden}>
      ${renderScopeBrief(r, stageEntries, mapEntries, seqCount)}
      ${stageSec}
      ${seqSec}
      ${mapSec}
    </section>`;
  }).join('');

  const stageOutlinePanes = releaseData.map(({ r, stageEntries }) =>
    renderStageOutlinePane(r, r.id === latestId, stageEntries)
  ).join('');
  const seqOutlinePanes = releaseData.map(({ r }) =>
    renderSeqOutlinePane(r, r.id === latestId)
  ).join('');
  const mapOutlinePanes = releaseData.map(({ r, mapEntries }) =>
    renderMapOutlinePane(r, r.id === latestId, mapEntries)
  ).join('');

  const latestData = releaseData.at(-1) || { stageEntries: [], mapEntries: [], seqCount: 0 };
  const rawReviews = (manifest.reviews && Array.isArray(manifest.reviews.items)) ? manifest.reviews.items : [];
  const orderedReviews = [...rawReviews].sort((a, b) => (Number(b.round || 0) - Number(a.round || 0)));
  const reviewCount = orderedReviews.length;
  const reviewOutlineHtml = renderReviewOutlineItems(orderedReviews);
  const baselineText = `${manifest.baselineCommit || '—'} → ${manifest.currentCommit || '—'}`;
  const catChevSvg = '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><polyline points="6 9 12 15 18 9"/></svg>';
  const catalog = options.catalog || loadDefaultCatalog(options.repoRoot || REPO_ROOT);
  const catalogCount = Array.isArray(catalog.entries) ? catalog.entries.filter(e => e && e.id).length : 0;

  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Road Rash VFX · Visual Evidence Workbench</title>
<style>${INDEX_STYLE}</style>
</head>
<body id="top">
  <header class="topbar">
    <div class="topbar-left">
      <button type="button" class="btn-ghost btn-icon" id="toggleSidebarBtn" title="折叠 / 展开左侧导航栏" aria-label="折叠或展开侧边栏">${ICON.sidebar}</button>
      <div class="brand">
        <span class="brand-mark">RR</span>
        <span>Road Rash VFX</span>
        <span class="brand-sub">Visual Evidence</span>
      </div>
      <span class="header-commit-badge mono" title="全量归档基线到当前 commit">
        <span style="color:var(--text-muted)">基线</span>
        <span>${escapeHtml(baselineText)}</span>
      </span>
    </div>

    <div class="topbar-center">
      <div class="release-picker" id="releasePicker">
        <select id="release-select" class="sr-only" aria-label="版本切换">${selectOptions}</select>
        <button type="button" class="release-trigger" id="releaseTrigger" aria-haspopup="listbox" aria-expanded="false">
          <span class="release-id-pill mono" id="activeRelBadge">${escapeHtml(latestId || '—')}</span>
          <span class="commit-range mono" id="activeRelCommits">${escapeHtml(latest ? commitRangeText(latest) : '—')}</span>
          <span class="release-meta-chip mono" id="activeRelMeta">${escapeHtml(latest ? scopeShortLabel(latest) : '0 版')}</span>
          <span class="release-date-pill mono" id="activeRelDate">${escapeHtml(latest ? (latest.createdAt || '').slice(0, 10) : '')}</span>
          <span class="dirty-tag" id="activeRelDirty"${latestDirty ? '' : ' style="display:none"'}>dirty</span>
          ${ICON.chevDown}
        </button>
        <div class="release-menu" id="releaseMenu" role="listbox" aria-label="版本时间线">
          <div class="release-menu-head">
            <span>版本发布时间线 (schema v${escapeHtml(manifest.schema || 2)})</span>
            <span class="mono">共 ${releases.length} 版</span>
          </div>
          ${releaseButtons || '<div class="empty-state">暂无版本记录</div>'}
        </div>
      </div>
    </div>

    <div class="topbar-right">
      <div class="seg-group" id="globalModeGroup" title="全局切换当前版本所有对照卡片的对比模式">
        <button type="button" class="seg-btn active" data-global-mode="sbs">并排</button>
        <button type="button" class="seg-btn" data-global-mode="slider">卷帘</button>
        <button type="button" class="seg-btn" data-global-mode="blink">A/B</button>
        <button type="button" class="seg-btn" data-global-mode="diff">差值</button>
      </div>
      <button type="button" class="btn-ghost btn-sm" id="globalExposureBtn" title="暗部提亮 / 曝光辅助预览">${ICON.sun} 暗部提亮</button>
      <button type="button" class="btn-ghost btn-sm" id="openHelpBtn">${ICON.help} CLI / 帮助</button>
    </div>
  </header>

  <div class="shell" id="appShell">
    <aside class="sidebar" aria-label="工作台导航">
      <div class="search-box">
        <span class="search-icon">${ICON.search}</span>
        <input type="text" id="searchInput" placeholder="搜索 ID / 分组 / 场景..." aria-label="搜索条目">
        <span class="kbd-hint mono">/</span>
      </div>

      <div class="filter-pills" id="quickFilters" role="group" aria-label="快速过滤"></div>
      <div class="filter-status mono" id="filterStatus" hidden>
        <span id="filterStatusText"></span>
        <button type="button" class="mini-link-btn" id="clearFilterBtn">清除</button>
      </div>

      <div class="nav-header-row">
        <span>分类目录</span>
        <div class="nav-collapse-actions">
          <button type="button" class="mini-link-btn" id="expandAllSecBtn">全展开</button>
          <span>·</span>
          <button type="button" class="mini-link-btn" id="collapseAllSecBtn">全折叠</button>
        </div>
      </div>

      <div class="sidebar-scroll">
        <nav class="nav-group" aria-label="四大分类目录">
          <div class="nav-cat${latestData.stageEntries.length ? '' : ' collapsed is-empty'}" data-nav-cat="stages">
            <div class="nav-cat-row active">
              <button type="button" class="nav-cat-toggle" aria-expanded="${latestData.stageEntries.length ? 'true' : 'false'}"${latestData.stageEntries.length ? '' : ' disabled aria-disabled="true"'} aria-label="折叠或展开工作台独立舞台目录">${catChevSvg}</button>
              <a class="nav-section-link active" href="#top" data-jump="stages">
                <span class="nav-cat-label">① 工作台独立舞台</span>
                <span class="nav-count mono" id="navStagesCount">${latestData.stageEntries.length}</span>
              </a>
            </div>
            <div class="nav-cat-children">${stageOutlinePanes}</div>
          </div>

          <div class="nav-cat collapsed${latestData.seqCount ? '' : ' is-empty'}" data-nav-cat="sequences">
            <div class="nav-cat-row">
              <button type="button" class="nav-cat-toggle" aria-expanded="false"${latestData.seqCount ? '' : ' disabled aria-disabled="true"'} aria-label="折叠或展开试点三段节奏目录">${catChevSvg}</button>
              <a class="nav-section-link" href="#top" data-jump="sequences">
                <span class="nav-cat-label">② 试点三段节奏</span>
                <span class="nav-count mono" id="navSeqCount">${latestData.seqCount}</span>
              </a>
            </div>
            <div class="nav-cat-children">${seqOutlinePanes}</div>
          </div>

          <div class="nav-cat collapsed${latestData.mapEntries.length ? '' : ' is-empty'}" data-nav-cat="maps">
            <div class="nav-cat-row">
              <button type="button" class="nav-cat-toggle" aria-expanded="false"${latestData.mapEntries.length ? '' : ' disabled aria-disabled="true"'} aria-label="折叠或展开实机对应地图目录">${catChevSvg}</button>
              <a class="nav-section-link" href="#top" data-jump="maps">
                <span class="nav-cat-label">③ 实机 / 对应地图</span>
                <span class="nav-count mono" id="navMapsCount">${latestData.mapEntries.length}</span>
              </a>
            </div>
            <div class="nav-cat-children">${mapOutlinePanes}</div>
          </div>

          <div class="nav-cat" data-nav-cat="catalog">
            <div class="nav-cat-row">
              <a class="nav-section-link" href="#catalog-section" data-jump="catalog">
                <span class="nav-cat-label">⑤ 全量特效目录</span>
                <span class="nav-count mono" id="navCatalogCount">${catalogCount}</span>
              </a>
            </div>
          </div>

          <div class="nav-cat${reviewCount ? '' : ' collapsed is-empty'}" data-nav-cat="reviews">
            <div class="nav-cat-row">
              <button type="button" class="nav-cat-toggle" aria-expanded="${reviewCount ? 'true' : 'false'}"${reviewCount ? '' : ' disabled aria-disabled="true"'} aria-label="折叠或展开原始独立评审存档目录">${catChevSvg}</button>
              <a class="nav-section-link" href="#reviews-global" data-jump="reviews">
                <span class="nav-cat-label">④ 原始独立评审存档</span>
                <span class="nav-count mono">${reviewCount}</span>
              </a>
            </div>
            <div class="nav-cat-children">${reviewOutlineHtml}</div>
          </div>
        </nav>
      </div>

      <div class="qa-panel">
        <div class="qa-panel-top">
          <span id="qaPanelTitle">本地验收进度 (${escapeHtml(latestId || '—')})</span>
          <span class="mono" id="qaPercent">0%</span>
        </div>
        <div class="qa-bar">
          <div class="qa-bar-pass" id="qaBarPass" style="width:0%"></div>
          <div class="qa-bar-flag" id="qaBarFlag" style="width:0%"></div>
        </div>
        <div class="qa-stats-row mono">
          <span style="color:#86efac">✓ 通过 <b id="qaPassCount">0</b></span>
          <span style="color:#fca5a5">⚑ 标记 <b id="qaFlagCount">0</b></span>
          <span>待审 <b id="qaPendingCount">0</b></span>
        </div>
        <button type="button" class="btn-ghost btn-sm" id="exportQaBtn" style="width:100%;justify-content:center">导出审阅摘要 (Markdown)</button>
      </div>
    </aside>

    <main class="main">
      ${panes || '<div class="empty-state">尚无版本记录。</div>'}
      ${renderCatalogSection(catalog, releases)}
      ${renderReviewsSection(manifest, outRoot)}
    </main>
  </div>

  ${renderHelpModal(manifest, releases, affectedTotal)}
  ${renderLightboxModal()}
  <div class="toast" id="toast" role="status" aria-live="polite"></div>

  <script>${INDEX_CLIENT_JS}</script>
</body>
</html>
`;
}

export function writeIndex(outRoot, manifest, options = {}) {
  const html = renderIndexHtml(manifest, { outRoot, ...options });
  const outPath = path.join(outRoot, 'index.html');
  fs.writeFileSync(outPath, html);
  return outPath;
}
