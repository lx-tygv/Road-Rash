// Static offline gallery for the visual evidence archive.
// Renders every release into its own pane, with a release selector/timeline
// so old and new versions stay browsable from one index.html.

import fs from 'node:fs';
import path from 'node:path';
import { escapeHtml, normalizeRel } from './manifest.mjs';
import { RACE_SCENARIOS, SEQ_SPECS } from './scenarios.mjs';

const STYLE = `
  *{box-sizing:border-box} body{margin:0;background:#070b10;color:#d9e5f2;font-family:'Segoe UI',system-ui,'Microsoft YaHei',sans-serif}
  header{padding:22px 28px 14px;background:radial-gradient(circle at 40% 0%,#13253a 0%,#070b10 70%);border-bottom:1px solid #1c2d40}
  h1{margin:0 0 6px;font-size:24px} h2{margin:28px 0 10px;font-size:18px;color:#7fe0ff;border-bottom:1px solid #1d3349;padding-bottom:6px}
  h3{margin:0 0 8px;font-size:14px;font-weight:600;color:#d6e4f4} h3 small{font-weight:400;color:#8ba2ba;font-size:12px;margin-left:10px}
  .layout{display:flex} nav{width:230px;flex:none;padding:16px 14px 40px;border-right:1px solid #172738;position:sticky;top:0;height:100vh;overflow:auto;background:#090f16}
  nav a{display:block;color:#9cb3ca;text-decoration:none;font-size:12px;padding:5px 4px;border-radius:3px} nav a:hover{background:#132335;color:#e6f2ff}
  nav .top{color:#7fe0ff;font-weight:600;margin-top:10px} main{flex:1;padding:14px 24px 60px;max-width:1900px}
  .pair{background:#0c121a;border:1px solid #1b2c3d;border-radius:8px;padding:12px 14px;margin:0 0 14px}
  .two{display:grid;grid-template-columns:1fr 1fr;gap:12px}
  .shot{margin:0;background:#05080c;border:1px solid #203247;border-radius:6px;overflow:hidden}
  .shot img{display:block;width:100%;height:auto}
  .shot .missing{display:flex;align-items:center;justify-content:center;min-height:220px;color:#7590a8;font-size:12px;background:repeating-linear-gradient(135deg,#081019 0 12px,#0b141e 12px 24px)}
  figcaption{padding:6px 8px;font-size:11.5px;color:#a4b8cc;background:#0a1119;line-height:1.4} figcaption a{color:#7fd9ff;text-decoration:none}
  .meta{font:11.5px Consolas,monospace;color:#7d94aa;margin:8px 0 0;line-height:1.55}
  header p{font-size:12.5px;color:#9eb4ca;margin:4px 0;line-height:1.5} header a{color:#7fd9ff}
  ul{font-size:12.5px;line-height:1.7} code{background:#111c28;padding:1px 4px;border-radius:3px;color:#9fd8ff}
  .pill{display:inline-block;background:#123048;border:1px solid #2b638b;color:#9fe2ff;border-radius:99px;padding:1px 8px;font-size:11px;margin-right:6px}
  .release-bar{display:flex;flex-wrap:wrap;gap:10px;align-items:center;margin:10px 0 2px}
  .release-bar select{background:#0e1c2a;color:#dff2ff;border:1px solid #2b638b;border-radius:5px;padding:5px 8px;font-size:12.5px}
  .release-cards{display:flex;flex-wrap:wrap;gap:8px}
  .rel-btn{background:#0c1824;border:1px solid #1e3950;border-radius:6px;color:#9fb8cf;padding:5px 9px;font-size:11.5px;cursor:pointer;text-align:left;line-height:1.35}
  .rel-btn:hover{border-color:#2b638b;color:#e2f3ff}
  .rel-btn.active{background:#123048;border-color:#3b82ad;color:#e8f8ff}
  .rel-btn b{color:#7fe0ff;font-family:Consolas,monospace}
  .rel-btn .rel-path{display:block;font-family:Consolas,monospace;font-size:10.5px;color:#8ba6bd}
  .release-pane[hidden]{display:none!important}
  .release-summary{background:#0b141e;border:1px solid #1c3448;border-radius:8px;padding:12px 14px;margin:12px 0 6px}
  .release-summary h2{margin:0 0 8px;border-bottom:none;padding-bottom:0;font-size:17px}
  .release-summary p{margin:5px 0;font-size:12.5px;color:#a9bfd4;line-height:1.55}
  .release-summary .chips{display:flex;flex-wrap:wrap;gap:4px;margin-top:6px}
  .chip{display:inline-block;background:#101f2e;border:1px solid #24445e;border-radius:4px;padding:1px 5px;font:10.5px Consolas,monospace;color:#9cc2dc}
  .chip.removed{border-color:#6b3a3a;color:#e0a3a3}
  .scope-kv{display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:6px 14px;margin-top:8px}
  .scope-kv div{font-size:11.5px;color:#90a9c0} .scope-kv b{color:#cfe6f7;font-weight:600}
  .seqgrid{display:grid;grid-template-columns:repeat(3,1fr);gap:8px} .seqgrid img{width:100%;border-radius:4px;border:1px solid #1e3146}
  .muted{color:#7d94aa;font-size:12px}
  @media(max-width:1050px){nav{display:none}.two{grid-template-columns:1fr}}
`;

function sideLabel(rel, side) {
  const part = side === 'before' ? rel.from : rel.to;
  const commit = part && part.commit ? ` [${part.commit}]` : '';
  const dirty = part && part.dirty ? ' (dirty)' : '';
  const label = part && part.label ? part.label : (side === 'before' ? '上一版' : '当前版');
  return `${side === 'before' ? 'BEFORE' : 'AFTER'} · ${label}${commit}${dirty}`;
}

function inheritedNote(asset, side) {
  if (side === 'before' && asset && asset.inheritedFrom) return ` · 继承自 ${asset.inheritedFrom} 的 after`;
  return '';
}

function imgFigure(rel, asset, side, extraCaption = '') {
  const label = sideLabel(rel, side) + inheritedNote(asset, side);
  if (!asset || !asset.file) {
    return `<figure class="shot empty"><div class="missing">无${side === 'before' ? '上一版' : '当前版'}画面（新增条目或未变更）</div><figcaption>${escapeHtml(label)}${extraCaption ? ' · ' + escapeHtml(extraCaption) : ''}</figcaption></figure>`;
  }
  const file = escapeHtml(normalizeRel(asset.file));
  return `<figure class="shot"><img src="${file}" loading="lazy" alt="${escapeHtml(rel.id + ' ' + side)}"><figcaption>${escapeHtml(label)}${extraCaption ? ' · ' + escapeHtml(extraCaption) : ''}</figcaption></figure>`;
}

function fxSummary(stats) {
  if (!stats) return 'stats=-';
  const parts = [];
  if (stats.coreCount != null) parts.push(`core/sec/amb=${stats.coreCount}/${stats.secondaryCount ?? '-'}/${stats.ambientCount ?? '-'}`);
  if (stats.activeLights != null) parts.push(`lights=${stats.activeLights}`);
  if (stats.distortionCount != null) parts.push(`distort=${stats.distortionCount}`);
  if (stats.postPasses != null) parts.push(`postPasses=${stats.postPasses}`);
  if (stats.overflowEvictions != null) parts.push(`overflow=${stats.overflowEvictions}`);
  if (stats.vboRebuilds != null) parts.push(`vboRebuilds=${stats.vboRebuilds}`);
  return parts.join(' · ') || 'stats=-';
}

function shotMeta(asset) {
  if (!asset) return '—';
  const bits = [];
  bits.push(`parts=${asset.parts ?? '-'}`);
  bits.push(fxSummary(asset.fxStats));
  if (asset.glError != null) bits.push(`glError=${asset.glError}`);
  if (asset.glErrors && asset.glErrors.length) bits.push(`glErrors=[${asset.glErrors.join(',')}]`);
  if (asset.dom) bits.push(`dom sparks=${asset.dom.sparks ?? '-'} confetti=${asset.dom.confetti ?? '-'}`);
  return bits.join(' · ');
}

function renderStages(rel) {
  const stages = rel.stages || {};
  const specs = Array.isArray(stages.specs) ? stages.specs : [];
  const shots = stages.shots || {};
  const groups = new Map();
  const seen = new Set();
  const add = (group, html) => { if (!groups.has(group)) groups.set(group, []); groups.get(group).push(html); };
  for (const spec of specs) {
    const shot = shots[spec.id];
    if (!shot || (!shot.before && !shot.after)) continue;
    seen.add(spec.id);
    const before = shot.before || null;
    const after = shot.after || null;
    const captionA = `after parts=${after ? after.parts ?? '-' : '-'} · ${fxSummary(after && after.fxStats)}`;
    add(spec.group || '其他', `<div class="pair"><h3>${escapeHtml(spec.id)} <small>${escapeHtml(spec.note || '')}</small></h3><div class="two">${imgFigure(rel, before, 'before')}${imgFigure(rel, after, 'after', captionA)}</div><p class="meta">before: ${escapeHtml(shotMeta(before))}<br>after: ${escapeHtml(shotMeta(after))}</p></div>`);
  }
  for (const [id, shot] of Object.entries(shots)) {
    if (seen.has(id) || !shot) continue;
    add('其他', `<div class="pair"><h3>${escapeHtml(id)}</h3><div class="two">${imgFigure(rel, shot.before, 'before')}${imgFigure(rel, shot.after, 'after', `after parts=${shot.after ? shot.after.parts ?? '-' : '-'}`)}</div><p class="meta">before: ${escapeHtml(shotMeta(shot.before))}<br>after: ${escapeHtml(shotMeta(shot.after))}</p></div>`);
  }
  return [...groups.entries()].map(([group, items]) => `<h2 style="font-size:15px;margin:18px 0 8px;color:#b5d9ef">${escapeHtml(group)}</h2>` + items.join('')).join('') || '<p class="muted">本版本未收录工作台舞台截图。</p>';
}

function scenarioLookup(rel) {
  const map = new Map();
  for (const sc of RACE_SCENARIOS) map.set(sc.id, sc);
  for (const sc of (rel.mapPairs && rel.mapPairs.scenarios) || []) if (sc && sc.id) map.set(sc.id, sc);
  return map;
}

function renderMaps(rel) {
  const pairs = (rel.mapPairs && rel.mapPairs.pairs) || {};
  const scenarioMap = scenarioLookup(rel);
  const groups = new Map();
  const add = (group, html) => { if (!groups.has(group)) groups.set(group, []); groups.get(group).push(html); };
  for (const [id, pair] of Object.entries(pairs)) {
    if (!pair || (!pair.before && !pair.after)) continue;
    const sc = scenarioMap.get(id) || {};
    const mapId = sc.map || (pair.after && pair.after.map) || '?';
    const z = sc.z != null ? sc.z : '-';
    const lat = sc.lat != null ? sc.lat : '-';
    const note = sc.note || '';
    const captionA = `after parts=${pair.after ? pair.after.parts ?? '-' : '-'} · ${fxSummary(pair.after && pair.after.fxStats)}`;
    add(sc.group || '其他', `<div class="pair"><h3>${escapeHtml(id)} · ${escapeHtml(mapId)} z=${escapeHtml(z)} lat=${escapeHtml(lat)} <small>${escapeHtml(note)}</small></h3><div class="two">${imgFigure(rel, pair.before, 'before')}${imgFigure(rel, pair.after, 'after', captionA)}</div><p class="meta">before: ${escapeHtml(shotMeta(pair.before))}<br>after: ${escapeHtml(shotMeta(pair.after))}</p></div>`);
  }
  return [...groups.entries()].map(([group, items]) => `<h2 style="font-size:15px;margin:18px 0 8px;color:#b5d9ef">${escapeHtml(group)}</h2>` + items.join('')).join('') || '<p class="muted">本版本未收录实机/地图对照。</p>';
}

function renderSequences(rel) {
  const items = (rel.sequences && rel.sequences.items) || {};
  const seqMap = new Map(SEQ_SPECS.map(s => [s.id, s]));
  const blocks = [];
  for (const [id, byKey] of Object.entries(items)) {
    if (!byKey || (!byKey.before && !byKey.after)) continue;
    const spec = seqMap.get(id) || { title: id, phaseNote: '' };
    let figs = '';
    for (const side of ['before', 'after']) {
      const it = byKey[side];
      const label = sideLabel(rel, side) + inheritedNote(it, side);
      if (!it || !it.contactPng) {
        figs += `<figure class="shot empty"><div class="missing">无${side === 'before' ? '上一版' : '当前版'}帧序列</div><figcaption>${escapeHtml(label)}</figcaption></figure>`;
        continue;
      }
      const caption = `${label} · 原始帧 ${it.frameCount ?? '-'}（screencast 共 ${it.rawFrameCount ?? '-'}） · <a href="${escapeHtml(normalizeRel(it.playerHtml))}">逐帧播放器 player.html</a> · <a href="${escapeHtml(normalizeRel(it.contactHtml))}">contact.html</a> · <a href="${escapeHtml(normalizeRel(it.metaJson))}">meta.json</a>`;
      figs += `<figure class="shot"><a href="${escapeHtml(normalizeRel(it.playerHtml))}"><img src="${escapeHtml(normalizeRel(it.contactPng))}" loading="lazy" alt="${escapeHtml(id + ' ' + side)}"></a><figcaption>${caption}</figcaption></figure>`;
    }
    blocks.push(`<div class="pair"><h3>${escapeHtml(spec.title)} <small>${escapeHtml(spec.phaseNote)}</small></h3><div class="two">${figs}</div></div>`);
  }
  return blocks.join('') || '<p class="muted">本版本未收录试点帧序列。</p>';
}

function renderScope(rel) {
  const scope = rel.scope || {};
  const affected = scope.affectedEntries || [];
  const affectedChips = affected.length
    ? affected.map(a => `<span class="chip${a.removed ? ' removed' : ''}" title="${escapeHtml((a.reasons || []).join(', '))}">${escapeHtml(a.id)}${a.removed ? ' (removed)' : ''}${a.reasons && a.reasons.length ? ' · ' + escapeHtml(a.reasons.slice(0, 2).join(', ')) : ''}</span>`).join('')
    : '<span class="muted">—（初始整体基线对照）</span>';
  const notes = (rel.notes || []).map(n => `<li>${escapeHtml(n)}</li>`).join('');
  return `<div class="release-summary" data-section="summary">
    <h2>${escapeHtml(rel.id)} · ${escapeHtml(rel.label || '')}</h2>
    <p>${escapeHtml(sideLabel(rel, 'before'))} → ${escapeHtml(sideLabel(rel, 'after'))} · ${escapeHtml((rel.createdAt || '').slice(0, 19).replace('T', ' '))}</p>
    <div class="scope-kv">
      <div><b>范围</b>：${escapeHtml(scope.kind === 'baseline' ? '基线整体对照' : (scope.fullSweep ? '完整巡检（--all）' : '自动检测变更（增量）'))}</div>
      <div><b>受影响条目</b>：${affected.length}${scope.genericEntries && scope.genericEntries.length ? ` · 自动舞台 ${scope.genericEntries.length}` : ''}</div>
      <div><b>捕获</b>：舞台 ${Object.keys((rel.stages && rel.stages.shots) || {}).length} · 实景 ${Object.keys((rel.mapPairs && rel.mapPairs.pairs) || {}).length} · 序列 ${Object.keys((rel.sequences && rel.sequences.items) || {}).length}</div>
    </div>
    <div class="chips">${affectedChips}</div>
    ${notes ? `<ul>${notes}</ul>` : ''}
  </div>`;
}

export function renderIndexHtml(manifest) {
  const releases = Array.isArray(manifest.releases) ? manifest.releases : [];
  const latest = releases.at(-1) || null;
  const latestId = latest ? latest.id : '';
  const options = releases.toReversed().map(r => `<option value="${escapeHtml(r.id)}"${r.id === latestId ? ' selected' : ''}>${escapeHtml(r.id)} · ${escapeHtml(r.from?.commit || '?')} → ${escapeHtml(r.to?.commit || '?')} · ${escapeHtml(r.label || '')}</option>`).join('');
  const cards = releases.toReversed().map(r => {
    const scope = r.scope || {};
    const count = (scope.affectedEntries || []).length;
    return `<button type="button" class="rel-btn${r.id === latestId ? ' active' : ''}" data-release-btn="${escapeHtml(r.id)}"><b>${escapeHtml(r.id)}</b> · ${escapeHtml((r.createdAt || '').slice(0, 10))}<span class="rel-path">${escapeHtml(r.from?.commit || '?')} → ${escapeHtml(r.to?.commit || '?')}${r.to?.dirty ? ' (dirty)' : ''} · ${scope.fullSweep ? 'full' : count + ' entries'}</span></button>`;
  }).join('');
  const panes = releases.map(r => {
    const hidden = r.id !== latestId ? ' hidden' : '';
    return `<section class="release-pane" data-release-pane="${escapeHtml(r.id)}"${hidden}>
      ${renderScope(r)}
      <div data-section="stages"><h2>① 工作台独立舞台（上一版 / 新版）</h2><p class="meta">同 previewStage 配置（layer/target/carrier，background=false，muted=true，postMode=pulse）；新版本只拍摄 after，before 继承自上一版对应条目的最新 after。自动收录条目来自 catalog preview.stage / recipe。</p>${renderStages(r)}</div>
      <div data-section="sequences"><h2>② 试点三段节奏帧序列（多帧采样）</h2>${renderSequences(r)}</div>
      <div data-section="maps"><h2>③ 实机/对应地图对照（真实流程）</h2><p class="meta">真实游戏流程触发（attack/hitEnemy/boost/overdrive/shield/triggerPurpleLightning/finishNow→results）；before 继承上一版对应条目的 after。</p>${renderMaps(r)}</div>
    </section>`;
  }).join('');
  const reviewItems = (manifest.reviews && manifest.reviews.items) || [];
  const reviewHtml = reviewItems.map(r => `<li><a href="${escapeHtml(normalizeRel(r.out))}">${escapeHtml(r.out)}</a> — ${escapeHtml(r.result || '')} · ${escapeHtml(r.bytes ?? '')} bytes · sha256 ${escapeHtml((r.sha256 || '').slice(0, 16))}…</li>`).join('');
  const affectedTotal = releases.reduce((n, r) => n + ((r.scope && r.scope.affectedEntries) || []).length, 0);
  return `<!doctype html><html lang="zh"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Road Rash 特效管理工作面板 — 视觉证据</title>
<style>${STYLE}</style>
<header id="top">
  <h1>Road Rash 特效管理工作面板 — 视觉证据</h1>
  <p><span class="pill">版本 ${escapeHtml(latestId || '—')} / 共 ${releases.length} 版</span><span class="pill">基线 ${escapeHtml(manifest.baselineCommit || '—')} → 当前 ${escapeHtml(manifest.currentCommit || '—')}</span><span class="pill">累计受影响条目 ${affectedTotal}</span><span class="pill">实景 high / 序列 ultra · 960×540</span><span class="pill">artifacts/ 忽略目录，不提交</span></p>
  <p>本面板对应 <code>docs/VFX_UPGRADE.md</code> §4 / §7 0.3 / §8，并作为持续维护的特效视觉管理工作面板：每次特效更新生成一个新 release，保留历史版本与“上一版 → 新版”对照。生成器位于 <code>tools/visual-evidence/</code>。</p>
  <p>更新记录：<code>npm run visual:update</code>（自动检测变更并追加版本）· <code>npm run visual:update:all</code>（完整巡检）· <code>npm run visual:index</code> · <code>npm run visual:verify</code>。清单见 <a href="manifest.json">manifest.json</a>；工具说明见 <code>tools/visual-evidence/README.md</code>。</p>
  <div class="release-bar">
    <label>版本切换 <select id="release-select">${options}</select></label>
    <div class="release-cards">${cards}</div>
  </div>
</header>
<div class="layout">
  <nav>
    <a class="top" href="#top" data-jump="stages">① 工作台独立舞台 对照</a>
    <a class="top" href="#top" data-jump="sequences">② 试点三段节奏 帧序列</a>
    <a class="top" href="#top" data-jump="maps">③ 实机/对应地图 对照</a>
    <a class="top" href="#reviews-global">④ 原始独立评审存档</a>
    <a href="#top" onclick="scrollTo(0,0);return false">↑ 回到顶部</a>
  </nav>
  <main>
    ${panes || '<p class="muted">尚无版本记录。</p>'}
    <section id="reviews-global"><h2>④ 原始独立评审输出（未改写）</h2><ul>${reviewHtml || '<li>尚未复制。</li>'}</ul></section>
  </main>
</div>
<script>
(function(){
  var select = document.getElementById('release-select');
  var panes = Array.prototype.slice.call(document.querySelectorAll('[data-release-pane]'));
  var buttons = Array.prototype.slice.call(document.querySelectorAll('[data-release-btn]'));
  function show(id){
    var target = panes.filter(function(p){ return p.getAttribute('data-release-pane') === id; })[0] || panes[0];
    if (!target) return;
    panes.forEach(function(p){ var on = p === target; p.hidden = !on; });
    if (select) select.value = target.getAttribute('data-release-pane');
    buttons.forEach(function(b){ b.classList.toggle('active', b.getAttribute('data-release-btn') === target.getAttribute('data-release-pane')); });
    try { var u = new URL(location.href); if (u.protocol === 'http:' || u.protocol === 'https:') { u.searchParams.set('release', target.getAttribute('data-release-pane')); history.replaceState(null, '', u); } } catch (e) {}
  }
  if (select) select.addEventListener('change', function(){ show(select.value); });
  buttons.forEach(function(b){ b.addEventListener('click', function(){ show(b.getAttribute('data-release-btn')); }); });
  Array.prototype.forEach.call(document.querySelectorAll('[data-jump]'), function(a){
    a.addEventListener('click', function(ev){
      var pane = panes.filter(function(p){ return !p.hidden; })[0];
      if (!pane) return;
      var key = a.getAttribute('data-jump');
      var sec = pane.querySelector('[data-section="' + key + '"]');
      if (sec) { ev.preventDefault(); sec.scrollIntoView({ behavior: 'smooth', block: 'start' }); }
    });
  });
  var params = new URLSearchParams(location.search);
  if (params.get('release')) show(params.get('release')); else if (select) show(select.value);
})();
</script></html>\n`;
}

export function writeIndex(outRoot, manifest) {
  const html = renderIndexHtml(manifest);
  fs.writeFileSync(path.join(outRoot, 'index.html'), html);
  return path.join(outRoot, 'index.html');
}
