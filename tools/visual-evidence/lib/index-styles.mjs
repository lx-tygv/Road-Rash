// Inline CSS design system for the static offline VFX Visual Evidence Workbench.
// Color-neutral darkroom palette (DCC / Unreal / DaVinci Resolve aesthetic),
// zero external fonts or CDN dependencies.

export const INDEX_STYLE = `
:root {
  --bg-canvas: #0b0c0f;
  --bg-chrome: rgba(17, 19, 24, 0.88);
  --bg-sidebar: #101217;
  --bg-surface: #161920;
  --bg-elevated: #1d212b;
  --bg-well: #08090c;

  --border-subtle: rgba(255, 255, 255, 0.08);
  --border-default: rgba(255, 255, 255, 0.12);
  --border-strong: rgba(255, 255, 255, 0.18);

  --text-primary: #eceff4;
  --text-secondary: #9aa3b2;
  --text-muted: #6c7586;

  --accent: #38bdf8;
  --accent-soft: rgba(56, 189, 248, 0.14);
  --accent-border: rgba(56, 189, 248, 0.36);

  --pass: #22c55e;
  --pass-soft: rgba(34, 197, 94, 0.14);
  --pass-border: rgba(34, 197, 94, 0.36);
  --warn: #f59e0b;
  --warn-soft: rgba(245, 158, 11, 0.14);
  --warn-border: rgba(245, 158, 11, 0.36);
  --danger: #ef4444;
  --danger-soft: rgba(239, 68, 68, 0.15);
  --danger-border: rgba(239, 68, 68, 0.42);
  --purple: #a78bfa;
  --purple-soft: rgba(167, 139, 250, 0.14);
  --purple-border: rgba(167, 139, 250, 0.32);

  --font-sans: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", system-ui, sans-serif;
  --font-mono: ui-monospace, "Cascadia Code", "JetBrains Mono", Menlo, Consolas, monospace;

  --radius-sm: 6px;
  --radius-md: 10px;
  --radius-lg: 12px;
  --header-h: 56px;
  --sidebar-w: 272px;
  --ease: cubic-bezier(0.2, 0, 0, 1);
}

*, *::before, *::after { box-sizing: border-box; }
html { scroll-behavior: smooth; color-scheme: dark; }
body {
  margin: 0;
  background: var(--bg-canvas);
  color: var(--text-primary);
  font-family: var(--font-sans);
  font-size: 13px;
  line-height: 1.5;
  -webkit-font-smoothing: antialiased;
}

.mono {
  font-family: var(--font-mono);
  font-variant-numeric: tabular-nums;
}

.sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  margin: -1px;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  white-space: nowrap;
  border: 0;
}

::-webkit-scrollbar { width: 8px; height: 8px; }
::-webkit-scrollbar-track { background: transparent; }
::-webkit-scrollbar-thumb { background: rgba(255, 255, 255, 0.14); border-radius: 99px; }
::-webkit-scrollbar-thumb:hover { background: rgba(255, 255, 255, 0.24); }

button, input, select { font: inherit; color: inherit; }
button { cursor: pointer; }
button:focus-visible, a:focus-visible, input:focus-visible, [tabindex]:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}

code {
  font-family: var(--font-mono);
  font-variant-numeric: tabular-nums;
  background: rgba(255, 255, 255, 0.06);
  padding: 1px 5px;
  border-radius: 4px;
  font-size: 12px;
  color: #bae6fd;
}

/* =========================================================
   Sticky Top Command Bar (56px)
   ========================================================= */
.topbar {
  position: sticky;
  top: 0;
  z-index: 60;
  height: var(--header-h);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 0 16px;
  background: var(--bg-chrome);
  backdrop-filter: blur(12px);
  -webkit-backdrop-filter: blur(12px);
  border-bottom: 1px solid var(--border-subtle);
}

.topbar-left, .topbar-center, .topbar-right {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}
.topbar-center { flex: 0 1 auto; }

.brand {
  display: flex;
  align-items: center;
  gap: 8px;
  font-weight: 650;
  font-size: 13.5px;
  letter-spacing: -0.01em;
  white-space: nowrap;
}
.brand-mark {
  width: 24px;
  height: 24px;
  border-radius: 6px;
  background: linear-gradient(135deg, #38bdf8, #818cf8);
  display: grid;
  place-items: center;
  color: #08090c;
  font-weight: 800;
  font-size: 11px;
  flex-shrink: 0;
}
.brand-sub {
  color: var(--text-muted);
  font-weight: 500;
  font-size: 12px;
}

.header-commit-badge {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 3px 8px;
  border-radius: var(--radius-sm);
  background: rgba(255, 255, 255, 0.04);
  border: 1px solid var(--border-subtle);
  color: var(--text-secondary);
  font-size: 11px;
  white-space: nowrap;
}
.dirty-tag {
  display: inline-flex;
  align-items: center;
  padding: 1px 5px;
  border-radius: 4px;
  background: var(--warn-soft);
  border: 1px solid var(--warn-border);
  color: #fcd34d;
  font-size: 10px;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.03em;
  line-height: 1.3;
}

/* Unified Release Picker */
.release-picker { position: relative; }
.release-trigger {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  height: 34px;
  padding: 0 11px;
  background: var(--bg-surface);
  border: 1px solid var(--border-default);
  border-radius: var(--radius-sm);
  transition: border-color 150ms var(--ease), background 150ms var(--ease);
  white-space: nowrap;
}
.release-trigger:hover {
  border-color: var(--border-strong);
  background: var(--bg-elevated);
}
.release-id-pill {
  padding: 1px 6px;
  border-radius: 4px;
  background: var(--accent-soft);
  color: var(--accent);
  font-weight: 700;
  font-size: 11.5px;
}
.commit-range { color: var(--text-secondary); font-size: 11.5px; }
.release-meta-chip {
  padding: 1px 6px;
  border-radius: 4px;
  background: rgba(255, 255, 255, 0.06);
  color: var(--text-secondary);
  font-size: 10.5px;
}
.release-date-pill { color: var(--text-muted); font-size: 11px; }

.release-menu {
  position: absolute;
  top: calc(100% + 6px);
  left: 50%;
  transform: translateX(-50%);
  width: min(440px, calc(100vw - 32px));
  max-height: 68vh;
  overflow-y: auto;
  background: var(--bg-elevated);
  border: 1px solid var(--border-strong);
  border-radius: var(--radius-md);
  box-shadow: 0 18px 48px rgba(0, 0, 0, 0.6);
  padding: 6px;
  display: none;
  z-index: 90;
}
.release-menu.open { display: block; }
.release-menu-head {
  padding: 6px 10px 8px;
  font-size: 11px;
  color: var(--text-muted);
  display: flex;
  justify-content: space-between;
  border-bottom: 1px solid var(--border-subtle);
  margin-bottom: 4px;
}
.release-opt {
  width: 100%;
  text-align: left;
  background: transparent;
  border: 1px solid transparent;
  border-radius: var(--radius-sm);
  padding: 8px 10px;
  display: flex;
  flex-direction: column;
  gap: 3px;
  transition: background 120ms var(--ease), border-color 120ms var(--ease);
}
.release-opt:hover { background: rgba(255, 255, 255, 0.05); }
.release-opt.active {
  background: var(--accent-soft);
  border-color: var(--accent-border);
}
.release-opt-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: 12.5px;
  font-weight: 600;
  color: var(--text-primary);
}
.release-opt-top .rel-title {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.release-opt-meta {
  font-size: 11px;
  color: var(--text-secondary);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.scope-mini {
  padding: 0 5px;
  border-radius: 3px;
  background: rgba(255, 255, 255, 0.06);
  color: var(--text-secondary);
  font-size: 10px;
}
.scope-mini.full { color: #c4b5fd; background: var(--purple-soft); }

/* Segmented Controls & Buttons */
.seg-group {
  display: inline-flex;
  background: var(--bg-well);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-sm);
  padding: 2px;
  gap: 2px;
}
.seg-btn {
  border: none;
  background: transparent;
  color: var(--text-secondary);
  padding: 4px 8px;
  border-radius: 4px;
  font-size: 11.5px;
  font-weight: 500;
  transition: all 140ms var(--ease);
  white-space: nowrap;
}
.seg-btn:hover { color: var(--text-primary); }
.seg-btn.active {
  background: var(--bg-elevated);
  color: var(--text-primary);
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.45);
}

.btn-ghost {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 32px;
  padding: 0 10px;
  background: transparent;
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-sm);
  color: var(--text-secondary);
  font-size: 12px;
  transition: all 140ms var(--ease);
  white-space: nowrap;
  text-decoration: none;
}
.btn-ghost:hover {
  color: var(--text-primary);
  background: var(--bg-surface);
  border-color: var(--border-default);
}
.btn-ghost.active {
  color: var(--accent);
  border-color: var(--accent-border);
  background: var(--accent-soft);
}
.btn-icon { width: 30px; height: 30px; padding: 0; justify-content: center; flex-shrink: 0; }
.btn-sm { height: 26px; padding: 0 8px; font-size: 11px; }
.btn-icon-sm { width: 26px; height: 26px; padding: 0; justify-content: center; flex-shrink: 0; }

/* =========================================================
   App Shell Layout (Sidebar + Main Stage)
   ========================================================= */
.shell {
  display: grid;
  grid-template-columns: var(--sidebar-w) minmax(0, 1fr);
  min-height: calc(100vh - var(--header-h));
}
.shell.sidebar-collapsed { grid-template-columns: 0 minmax(0, 1fr); }
.shell.sidebar-collapsed .sidebar { overflow: hidden; padding: 0; border-right: none; opacity: 0; pointer-events: none; }

.sidebar {
  position: sticky;
  top: var(--header-h);
  height: calc(100vh - var(--header-h));
  background: var(--bg-sidebar);
  border-right: 1px solid var(--border-subtle);
  display: flex;
  flex-direction: column;
  overflow: hidden;
  padding: 12px 10px 10px;
  gap: 10px;
  transition: opacity 150ms var(--ease);
}
.sidebar-scroll {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding-right: 2px;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.search-box { position: relative; }
.search-box input {
  width: 100%;
  height: 32px;
  padding: 0 30px 0 30px;
  background: var(--bg-well);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-sm);
  font-size: 12px;
  outline: none;
  transition: border-color 140ms var(--ease);
}
.search-box input:focus { border-color: var(--accent-border); }
.search-box input::placeholder { color: var(--text-muted); }
.search-icon {
  position: absolute;
  left: 9px;
  top: 50%;
  transform: translateY(-50%);
  color: var(--text-muted);
  pointer-events: none;
}
.kbd-hint {
  position: absolute;
  right: 7px;
  top: 50%;
  transform: translateY(-50%);
  font-size: 10px;
  padding: 0 5px;
  line-height: 18px;
  border-radius: 4px;
  background: var(--bg-surface);
  border: 1px solid var(--border-subtle);
  color: var(--text-muted);
}

.filter-pills { display: flex; flex-wrap: wrap; gap: 5px; }
.filter-pill {
  padding: 2px 8px;
  border-radius: 99px;
  font-size: 11px;
  border: 1px solid var(--border-subtle);
  background: transparent;
  color: var(--text-secondary);
  transition: all 130ms var(--ease);
}
.filter-pill:hover { border-color: var(--border-default); color: var(--text-primary); }
.filter-pill.active {
  background: var(--accent-soft);
  border-color: var(--accent-border);
  color: var(--accent);
}
.filter-status {
  font-size: 11px;
  color: var(--text-muted);
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 2px;
}
.filter-status[hidden] { display: none; }

.nav-header-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 2px;
  font-size: 11px;
  color: var(--text-muted);
  border-top: 1px solid var(--border-subtle);
  padding-top: 10px;
}
.nav-collapse-actions { display: inline-flex; gap: 2px; align-items: center; }
.mini-link-btn {
  background: transparent;
  border: none;
  padding: 2px 5px;
  border-radius: 4px;
  color: var(--text-muted);
  font-size: 11px;
}
.mini-link-btn:hover { background: rgba(255, 255, 255, 0.06); color: var(--text-primary); }

.nav-group { display: flex; flex-direction: column; gap: 3px; }
.nav-cat { display: flex; flex-direction: column; }
.nav-cat-row {
  display: flex;
  align-items: center;
  gap: 2px;
  border-radius: var(--radius-sm);
  transition: background 130ms var(--ease);
}
.nav-cat-row:hover { background: rgba(255, 255, 255, 0.04); }
.nav-cat-row.active { background: var(--bg-elevated); }
.nav-cat-toggle {
  width: 22px;
  height: 28px;
  padding: 0;
  border: none;
  border-radius: var(--radius-sm);
  background: transparent;
  color: var(--text-muted);
  display: inline-grid;
  place-items: center;
  flex-shrink: 0;
  transition: color 130ms var(--ease), background 130ms var(--ease);
}
.nav-cat-toggle:hover:not(:disabled) { color: var(--text-primary); background: rgba(255, 255, 255, 0.06); }
.nav-cat-toggle:disabled { opacity: 0.28; cursor: default; }
.nav-cat-toggle svg { transition: transform 160ms var(--ease); }
.nav-cat.collapsed .nav-cat-toggle svg { transform: rotate(-90deg); }
.nav-cat-children { display: block; }
.nav-cat.collapsed .nav-cat-children { display: none; }
.nav-cat.is-empty .nav-cat-children { display: none; }

.nav-section-link {
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 6px 8px 6px 2px;
  border-radius: var(--radius-sm);
  color: var(--text-secondary);
  text-decoration: none;
  font-weight: 550;
  font-size: 12px;
  transition: color 130ms var(--ease);
}
.nav-section-link:hover { color: var(--text-primary); }
.nav-section-link.active { color: var(--text-primary); }
.nav-cat-label { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.nav-review-badge {
  font-size: 9px;
  padding: 0 4px;
  border-radius: 3px;
  font-weight: 700;
  line-height: 1.45;
  flex-shrink: 0;
  letter-spacing: 0.02em;
}
.nav-review-badge.pass { background: var(--pass-soft); color: #86efac; }
.nav-review-badge.fix { background: var(--warn-soft); color: #fcd34d; }
.seq-card.highlight-pulse {
  border-color: var(--accent);
  box-shadow: 0 0 0 2px var(--accent-soft), 0 0 24px rgba(56, 189, 248, 0.22);
}
.nav-count {
  font-size: 10.5px;
  padding: 0 6px;
  border-radius: 99px;
  background: rgba(255, 255, 255, 0.06);
  color: var(--text-secondary);
  flex-shrink: 0;
}

.nav-outline-pane[hidden] { display: none; }
.nav-sublist {
  display: flex;
  flex-direction: column;
  gap: 1px;
  padding-left: 8px;
  margin: 2px 0 6px 10px;
  border-left: 1px solid var(--border-subtle);
}
.nav-subgroup { display: flex; flex-direction: column; gap: 1px; }
.nav-subgroup-btn {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  width: 100%;
  background: transparent;
  border: none;
  padding: 4px 6px;
  border-radius: 4px;
  color: var(--text-secondary);
  font-size: 11px;
  font-weight: 600;
  text-align: left;
}
.nav-subgroup-btn:hover { background: rgba(255, 255, 255, 0.03); color: var(--text-primary); }
.nav-subgroup-btn .sg-title { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.nav-subgroup-btn .sg-chev { color: var(--text-muted); font-size: 9px; flex-shrink: 0; transition: transform 150ms var(--ease); }
.nav-subgroup.collapsed .sg-chev { transform: rotate(-90deg); }
.nav-subgroup.collapsed .nav-subgroup-items { display: none; }
.nav-subgroup-items { display: flex; flex-direction: column; gap: 1px; padding-left: 6px; }

.nav-item-link {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  padding: 3px 6px;
  border-radius: 4px;
  color: var(--text-muted);
  text-decoration: none;
  font-size: 11px;
}
.nav-item-link span.lbl { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.nav-item-link:hover { color: var(--text-primary); background: rgba(255, 255, 255, 0.04); }
.nav-item-link.filtered-out { opacity: 0.3; }
.status-dot {
  width: 6px;
  height: 6px;
  border-radius: 99px;
  flex-shrink: 0;
  background: rgba(255, 255, 255, 0.16);
}
.status-dot.pass { background: var(--pass); }
.status-dot.flag { background: var(--danger); }

.qa-panel {
  margin-top: 4px;
  padding: 10px;
  background: var(--bg-surface);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-md);
  display: flex;
  flex-direction: column;
  gap: 7px;
  flex-shrink: 0;
}
.qa-panel-top {
  display: flex;
  justify-content: space-between;
  align-items: center;
  font-size: 11.5px;
  color: var(--text-secondary);
}
.qa-bar {
  height: 5px;
  border-radius: 99px;
  background: var(--bg-well);
  overflow: hidden;
  display: flex;
}
.qa-bar-pass { background: var(--pass); transition: width 200ms var(--ease); }
.qa-bar-flag { background: var(--danger); transition: width 200ms var(--ease); }
.qa-stats-row {
  display: flex;
  justify-content: space-between;
  font-size: 11px;
  color: var(--text-muted);
}

/* =========================================================
   Main Content & Compact Release Brief
   ========================================================= */
.main {
  padding: 12px 20px 64px;
  max-width: 1680px;
  width: 100%;
  margin: 0 auto;
  min-width: 0;
}

.release-pane[hidden] { display: none !important; }

.release-brief {
  background: var(--bg-surface);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-md);
  margin-bottom: 12px;
  overflow: hidden;
}
.brief-kpi-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 9px 14px;
}
.brief-title-block { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; min-width: 0; }
.brief-title { font-size: 14px; font-weight: 650; margin: 0; color: var(--text-primary); }
.brief-sub { color: var(--text-muted); font-size: 11.5px; }

.kpi-strip { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; }
.kpi-pill {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 3px 8px;
  border-radius: var(--radius-sm);
  background: var(--bg-well);
  border: 1px solid var(--border-subtle);
  font-size: 11px;
  color: var(--text-secondary);
}
.kpi-pill strong { color: var(--text-primary); font-weight: 600; }
.kpi-pill.healthy { border-color: var(--pass-border); background: rgba(34, 197, 94, 0.08); color: #86efac; }
.kpi-pill.warn { border-color: var(--warn-border); background: var(--warn-soft); color: #fcd34d; }
.kpi-pill.alert { border-color: var(--danger-border); background: var(--danger-soft); color: #fca5a5; }

.brief-collapsible {
  border-top: 1px solid var(--border-subtle);
  background: rgba(0, 0, 0, 0.16);
}
.brief-toggle-bar {
  width: 100%;
  background: transparent;
  border: none;
  padding: 6px 14px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  color: var(--text-secondary);
  font-size: 11.5px;
  text-align: left;
}
.brief-toggle-bar:hover { color: var(--text-primary); background: rgba(255, 255, 255, 0.02); }
.brief-details { padding: 4px 14px 12px; display: none; }
.brief-details.open { display: block; }

.affected-groups { display: flex; flex-direction: column; gap: 8px; margin-bottom: 10px; }
.affected-ns-row { display: flex; flex-wrap: wrap; align-items: center; gap: 5px; }
.affected-ns-label {
  font-size: 10.5px;
  color: var(--text-muted);
  min-width: 78px;
  font-weight: 600;
}
.entry-chip {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 2px 7px;
  border-radius: 5px;
  background: var(--bg-surface);
  border: 1px solid var(--border-subtle);
  color: var(--text-primary);
  font-size: 11px;
  text-decoration: none;
  transition: all 130ms var(--ease);
}
button.entry-chip:hover, a.entry-chip:hover {
  border-color: var(--accent-border);
  background: var(--accent-soft);
  color: #e0f2fe;
}
.entry-chip.removed { border-color: var(--danger-border); color: #fca5a5; }
.entry-chip.no-capture { opacity: 0.62; border-style: dashed; cursor: default; }
.reason-badge {
  font-size: 9.5px;
  padding: 0 4px;
  border-radius: 3px;
  background: rgba(255, 255, 255, 0.07);
  color: var(--text-secondary);
  line-height: 1.45;
}
.reason-badge.src { color: #93c5fd; background: rgba(59, 130, 246, 0.16); }
.reason-badge.snap { color: #c4b5fd; background: var(--purple-soft); }
.reason-badge.new { color: #86efac; background: var(--pass-soft); }
.reason-badge.rem { color: #fca5a5; background: var(--danger-soft); }

.notes-list {
  margin: 0;
  padding: 8px 0 0 18px;
  border-top: 1px solid var(--border-subtle);
  color: var(--text-secondary);
  font-size: 11.5px;
  display: grid;
  gap: 3px;
}

/* =========================================================
   Collapsible Major Category Sections (4 Sections)
   ========================================================= */
.section-block {
  margin-bottom: 14px;
  scroll-margin-top: calc(var(--header-h) + 12px);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-lg);
  background: rgba(22, 25, 32, 0.46);
  overflow: hidden;
  transition: border-color 150ms var(--ease);
}
.section-block:hover { border-color: var(--border-default); }

.section-head-btn {
  width: 100%;
  background: rgba(255, 255, 255, 0.02);
  border: none;
  padding: 10px 14px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  text-align: left;
  transition: background 140ms var(--ease);
}
.section-head-btn:hover { background: rgba(255, 255, 255, 0.045); }
.section-head-left {
  display: flex;
  align-items: center;
  gap: 9px;
  min-width: 0;
  flex-wrap: wrap;
}
.section-title {
  margin: 0;
  font-size: 14px;
  font-weight: 650;
  display: inline-flex;
  align-items: center;
  gap: 8px;
  color: var(--text-primary);
}
.section-idx {
  display: inline-grid;
  place-items: center;
  width: 20px;
  height: 20px;
  border-radius: 5px;
  background: var(--bg-elevated);
  border: 1px solid var(--border-default);
  font-size: 11px;
  color: var(--accent);
}
.section-count-pill {
  padding: 1px 7px;
  border-radius: 99px;
  background: var(--bg-elevated);
  border: 1px solid var(--border-subtle);
  font-size: 10.5px;
  color: var(--text-secondary);
}
.section-head-right {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-shrink: 0;
}
.section-desc { color: var(--text-muted); font-size: 11px; }
.section-chevron {
  width: 22px;
  height: 22px;
  border-radius: 5px;
  background: var(--bg-well);
  border: 1px solid var(--border-subtle);
  display: grid;
  place-items: center;
  color: var(--text-secondary);
  transition: transform 180ms var(--ease);
}
.section-block.collapsed .section-chevron { transform: rotate(-90deg); }
.section-block:not(.collapsed) .section-head-btn { border-bottom: 1px solid var(--border-subtle); }

.section-body { padding: 12px 14px 14px; }
.section-block.collapsed .section-body { display: none; }
.section-note {
  margin: 0 0 10px;
  font-size: 11.5px;
  color: var(--text-muted);
  line-height: 1.45;
}

.batch-label {
  font-size: 11.5px;
  font-weight: 600;
  color: var(--text-secondary);
  letter-spacing: 0.02em;
  margin: 2px 0 8px;
  display: flex;
  align-items: center;
  gap: 8px;
}
.batch-label:not(:first-child) { margin-top: 14px; }
.batch-label::after {
  content: "";
  flex: 1;
  height: 1px;
  background: var(--border-subtle);
}
.batch-group[hidden] { display: none; }

/* =========================================================
   Visual Diff Workbench Card
   ========================================================= */
.diff-card {
  background: var(--bg-surface);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-md);
  overflow: hidden;
  margin-bottom: 12px;
  scroll-margin-top: calc(var(--header-h) + 14px);
  transition: border-color 180ms var(--ease), box-shadow 180ms var(--ease);
}
.diff-card:last-child { margin-bottom: 0; }
.diff-card.highlight-pulse {
  border-color: var(--accent);
  box-shadow: 0 0 0 2px var(--accent-soft), 0 0 24px rgba(56, 189, 248, 0.22);
}
.diff-card.qa-pass { border-left: 3px solid var(--pass); }
.diff-card.qa-flag { border-left: 3px solid var(--danger); }

.card-header {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px 12px;
  padding: 8px 12px;
  border-bottom: 1px solid var(--border-subtle);
  background: rgba(255, 255, 255, 0.015);
}
.card-meta {
  display: flex;
  align-items: center;
  gap: 7px;
  flex-wrap: wrap;
  min-width: 0;
  flex: 1 1 320px;
}
.entry-id-btn {
  background: transparent;
  border: none;
  padding: 2px 6px;
  margin-left: -6px;
  border-radius: 4px;
  font-size: 13px;
  font-weight: 650;
  color: var(--text-primary);
  display: inline-flex;
  align-items: center;
  gap: 5px;
  transition: background 120ms var(--ease);
}
.entry-id-btn:hover { background: rgba(255, 255, 255, 0.07); }
.entry-id-btn svg { color: var(--text-muted); opacity: 0.7; }
.entry-id-btn:hover svg { opacity: 1; color: var(--accent); }

.tag-badge {
  font-size: 10.5px;
  padding: 1px 6px;
  border-radius: 4px;
  background: var(--bg-elevated);
  border: 1px solid var(--border-subtle);
  color: var(--text-secondary);
  white-space: nowrap;
}
.tag-badge.preset { color: #7dd3fc; border-color: var(--accent-border); background: rgba(56, 189, 248, 0.09); }
.tag-badge.auto { color: #c4b5fd; border-color: var(--purple-border); background: var(--purple-soft); }
.tag-badge.map { color: #86efac; border-color: var(--pass-border); background: rgba(34, 197, 94, 0.09); }
.tag-badge.fresh { color: #fde68a; border-color: var(--warn-border); background: var(--warn-soft); }
.tag-badge.warn { color: #fca5a5; border-color: var(--danger-border); background: var(--danger-soft); }

.card-desc { color: var(--text-muted); font-size: 11.5px; }

.card-tools { display: flex; align-items: center; gap: 5px; flex-wrap: wrap; }
.qa-btn {
  height: 26px;
  padding: 0 8px;
  border-radius: 5px;
  border: 1px solid var(--border-subtle);
  background: transparent;
  color: var(--text-secondary);
  font-size: 11px;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  transition: all 130ms var(--ease);
}
.qa-btn:hover { background: rgba(255, 255, 255, 0.05); color: var(--text-primary); }
.qa-btn.pass.active { background: var(--pass-soft); border-color: var(--pass-border); color: #86efac; }
.qa-btn.flag.active { background: var(--danger-soft); border-color: var(--danger-border); color: #fca5a5; }

/* Stage Viewport */
.stage-wrap { padding: 10px 12px; background: var(--bg-well); }
.stage-wrap.boost-exposure img { filter: brightness(1.6) contrast(1.12); }

.view-pane { display: none; }
.view-pane.active { display: block; }
.view-sbs { display: none; grid-template-columns: 1fr 1fr; gap: 10px; }
.view-sbs.active { display: grid; }

.frame-box {
  position: relative;
  margin: 0;
  border-radius: var(--radius-sm);
  overflow: hidden;
  border: 1px solid rgba(255, 255, 255, 0.1);
  background: #000;
  aspect-ratio: 16 / 9;
  cursor: zoom-in;
}
.frame-box.empty { cursor: default; }
.frame-box img { width: 100%; height: 100%; object-fit: contain; display: block; background: #000; }
.frame-missing {
  width: 100%;
  height: 100%;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 4px;
  padding: 16px;
  text-align: center;
  color: var(--text-muted);
  font-size: 12px;
  background: repeating-linear-gradient(135deg, #0b0d12 0 12px, #10131a 12px 24px);
}
.frame-badge {
  position: absolute;
  top: 7px;
  left: 7px;
  max-width: calc(100% - 14px);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  padding: 2px 7px;
  border-radius: 4px;
  background: rgba(11, 12, 15, 0.8);
  backdrop-filter: blur(6px);
  border: 1px solid rgba(255, 255, 255, 0.14);
  font-size: 10.5px;
  font-weight: 600;
  pointer-events: none;
  z-index: 3;
}
.frame-badge.before { color: #cbd5e1; }
.frame-badge.after { color: #7dd3fc; border-color: rgba(56, 189, 248, 0.35); }
.frame-sub-badge {
  position: absolute;
  bottom: 7px;
  right: 7px;
  padding: 2px 6px;
  border-radius: 4px;
  background: rgba(11, 12, 15, 0.72);
  color: var(--text-muted);
  font-size: 10px;
  pointer-events: none;
  opacity: 0;
  transition: opacity 140ms var(--ease);
  z-index: 3;
}
.frame-box:hover .frame-sub-badge { opacity: 1; }

/* Synchronized hover crosshair in Side-by-Side */
.crosshair {
  position: absolute;
  inset: 0;
  pointer-events: none;
  display: none;
  z-index: 2;
}
.frame-box.show-crosshair .crosshair { display: block; }
.crosshair-x {
  position: absolute;
  top: 0;
  bottom: 0;
  width: 1px;
  background: rgba(56, 189, 248, 0.55);
  box-shadow: 0 0 4px rgba(0, 0, 0, 0.8);
}
.crosshair-y {
  position: absolute;
  left: 0;
  right: 0;
  height: 1px;
  background: rgba(56, 189, 248, 0.55);
  box-shadow: 0 0 4px rgba(0, 0, 0, 0.8);
}

/* Split Curtain Slider */
.view-slider {
  position: relative;
  max-width: 1080px;
  margin: 0 auto;
  aspect-ratio: 16 / 9;
  border-radius: var(--radius-sm);
  overflow: hidden;
  border: 1px solid rgba(255, 255, 255, 0.14);
  background: #000;
  user-select: none;
  touch-action: none;
  cursor: ew-resize;
}
.view-slider img {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: contain;
  pointer-events: none;
}
.slider-before-clip { position: absolute; inset: 0; clip-path: inset(0 50% 0 0); }
.slider-divider {
  position: absolute;
  top: 0;
  bottom: 0;
  left: 50%;
  width: 2px;
  background: var(--accent);
  box-shadow: 0 0 12px rgba(56, 189, 248, 0.75);
  pointer-events: none;
  z-index: 4;
}
.slider-handle {
  position: absolute;
  top: 50%;
  left: 50%;
  transform: translate(-50%, -50%);
  width: 32px;
  height: 32px;
  border-radius: 99px;
  background: rgba(17, 19, 24, 0.94);
  border: 2px solid var(--accent);
  color: var(--text-primary);
  display: grid;
  place-items: center;
  font-size: 12px;
  box-shadow: 0 4px 16px rgba(0, 0, 0, 0.65);
}
.slider-badge-right { left: auto; right: 7px; }

/* A/B Blink & Onion-Skin */
.view-blink {
  position: relative;
  max-width: 1080px;
  margin: 0 auto;
  aspect-ratio: 16 / 9;
  border-radius: var(--radius-sm);
  overflow: hidden;
  border: 1px solid rgba(255, 255, 255, 0.14);
  background: #000;
  cursor: pointer;
  user-select: none;
}
.view-blink:focus-visible, .view-slider:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}
.view-blink img {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: contain;
  transition: opacity 70ms linear;
  pointer-events: none;
}
.view-blink .img-before { opacity: 0; }
.view-blink.show-before .img-before { opacity: 1; }
.view-blink.onion .img-before { opacity: 0.5; }

/* Pixel Difference Blend */
.view-diff {
  position: relative;
  max-width: 1080px;
  margin: 0 auto;
  aspect-ratio: 16 / 9;
  border-radius: var(--radius-sm);
  overflow: hidden;
  border: 1px solid rgba(255, 255, 255, 0.14);
  background: #000;
}
.view-diff img {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: contain;
  pointer-events: none;
}
.view-diff .img-after { mix-blend-mode: difference; }
.diff-inner { position: absolute; inset: 0; }
.diff-gain-wrap {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding-left: 6px;
  border-left: 1px solid rgba(255, 255, 255, 0.12);
}
.diff-gain-slider {
  width: 84px;
  height: 4px;
  accent-color: var(--accent);
  cursor: pointer;
}
.diff-gain-val {
  min-width: 30px;
  text-align: right;
  font-size: 10.5px;
  color: var(--text-primary);
}

.stage-hud {
  position: absolute;
  bottom: 9px;
  left: 50%;
  transform: translateX(-50%);
  background: rgba(11, 12, 15, 0.86);
  backdrop-filter: blur(6px);
  border: 1px solid rgba(255, 255, 255, 0.16);
  border-radius: 99px;
  padding: 3px 10px;
  font-size: 11px;
  color: var(--text-secondary);
  display: inline-flex;
  align-items: center;
  gap: 8px;
  white-space: nowrap;
  z-index: 5;
}
.stage-hud .seg-btn { padding: 2px 7px; font-size: 10.5px; border: 1px solid transparent; }
.stage-hud .seg-btn.active { border-color: var(--accent-border); background: var(--accent-soft); color: var(--accent); }

.single-side-notice {
  display: flex;
  align-items: center;
  justify-content: center;
  aspect-ratio: 16 / 9;
  max-width: 1080px;
  margin: 0 auto;
  border-radius: var(--radius-sm);
  border: 1px dashed var(--border-default);
  background: repeating-linear-gradient(135deg, #0b0d12 0 12px, #10131a 12px 24px);
  position: relative;
  overflow: hidden;
}
.single-side-notice img {
  width: 100%;
  height: 100%;
  object-fit: contain;
  display: block;
}

/* Telemetry Strip */
.telemetry-strip {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px 12px;
  padding: 7px 12px;
  border-top: 1px solid var(--border-subtle);
  background: var(--bg-surface);
  font-size: 11px;
}
.metrics-row { display: flex; flex-wrap: wrap; gap: 5px; align-items: center; }
.metric-chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 6px;
  border-radius: 4px;
  background: var(--bg-well);
  border: 1px solid var(--border-subtle);
  color: var(--text-secondary);
}
.metric-chip .k { color: var(--text-muted); }
.metric-chip .v { color: var(--text-primary); font-weight: 600; }
.metric-chip .from { color: var(--text-muted); font-size: 10px; margin-left: 3px; }
.delta-up { color: #38bdf8; font-size: 10px; font-weight: 600; margin-left: 2px; }
.delta-down { color: #4ade80; font-size: 10px; font-weight: 600; margin-left: 2px; }
.delta-warn { color: #fcd34d; font-size: 10px; font-weight: 600; margin-left: 2px; }
.delta-err { color: #fca5a5; font-size: 10px; font-weight: 700; margin-left: 2px; }
.metric-chip.warn { border-color: var(--warn-border); background: var(--warn-soft); color: #fcd34d; }
.metric-chip.warn .v { color: #fde68a; }
.metric-chip.err { border-color: var(--danger-border); background: var(--danger-soft); color: #fca5a5; }
.metric-chip.err .v { color: #fecaca; }
.inherit-note { color: var(--text-muted); font-size: 10.5px; line-height: 1.4; }

/* =========================================================
   Sequences & Reviews Archive
   ========================================================= */
.seq-card {
  background: var(--bg-surface);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-md);
  overflow: hidden;
  margin-bottom: 12px;
}
.seq-card:last-child { margin-bottom: 0; }
.seq-card-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 9px 12px;
  border-bottom: 1px solid var(--border-subtle);
  background: rgba(255, 255, 255, 0.015);
}
.seq-title { font-size: 13px; font-weight: 650; color: var(--text-primary); }
.seq-phase { font-size: 11.5px; color: var(--text-muted); margin-top: 2px; }
.seq-sides {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 10px;
  padding: 10px 12px 12px;
  background: var(--bg-well);
}
.seq-side {
  display: flex;
  flex-direction: column;
  background: var(--bg-surface);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-sm);
  overflow: hidden;
}
.seq-thumb {
  display: block;
  position: relative;
  background: #080c12;
  overflow: hidden;
  border-bottom: 1px solid var(--border-subtle);
}
.seq-thumb img { width: 100%; height: auto; object-fit: contain; display: block; transition: transform 180ms var(--ease); }
.seq-thumb:hover img { transform: scale(1.01); }
.seq-side-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 6px 10px;
  background: rgba(255, 255, 255, 0.02);
  border-bottom: 1px solid var(--border-subtle);
}
.seq-side-body { padding: 8px 10px; display: flex; flex-direction: column; gap: 7px; flex: 1; }
.seq-meta-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  flex-wrap: wrap;
  font-size: 11px;
  color: var(--text-secondary);
}
.seq-actions { display: flex; gap: 6px; flex-wrap: wrap; margin-top: auto; padding-top: 2px; }
.btn-primary-sm {
  height: 26px;
  padding: 0 9px;
  border-radius: 5px;
  border: 1px solid var(--accent-border);
  background: var(--accent-soft);
  color: var(--accent);
  font-size: 11px;
  font-weight: 600;
  text-decoration: none;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  transition: background 140ms var(--ease);
}
.btn-primary-sm:hover { background: rgba(56, 189, 248, 0.24); }

.reviews-box {
  background: var(--bg-surface);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-md);
  overflow: hidden;
}
.review-tabs {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px;
  padding: 8px 12px;
  border-bottom: 1px solid var(--border-subtle);
  background: rgba(255, 255, 255, 0.015);
}
.review-tab-list { display: flex; gap: 6px; flex-wrap: wrap; }
.review-tab {
  border: 1px solid var(--border-subtle);
  background: transparent;
  color: var(--text-secondary);
  padding: 4px 10px;
  border-radius: 6px;
  font-size: 12px;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  transition: all 130ms var(--ease);
}
.review-tab:hover { color: var(--text-primary); border-color: var(--border-default); }
.review-tab.active {
  background: var(--bg-elevated);
  border-color: var(--border-strong);
  color: var(--text-primary);
}
.review-status { font-size: 9.5px; padding: 1px 5px; border-radius: 3px; font-weight: 700; letter-spacing: 0.02em; }
.review-status.fix { background: var(--warn-soft); color: #fcd34d; }
.review-status.pass { background: var(--pass-soft); color: #86efac; }
.review-pane { display: none; }
.review-pane.active { display: block; }
.review-pane-meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 7px 14px;
  border-bottom: 1px solid var(--border-subtle);
  background: rgba(0, 0, 0, 0.22);
  font-size: 11px;
  color: var(--text-muted);
}
.review-content {
  padding: 14px 16px;
  margin: 0;
  font-family: var(--font-mono);
  font-size: 12px;
  line-height: 1.65;
  color: var(--text-secondary);
  white-space: pre-wrap;
  word-break: break-word;
  max-height: 440px;
  overflow-y: auto;
  background: var(--bg-well);
}

.empty-state {
  padding: 20px;
  text-align: center;
  color: var(--text-muted);
  font-size: 12px;
  border: 1px dashed var(--border-subtle);
  border-radius: var(--radius-sm);
}

/* =========================================================
   Modals: Lightbox & CLI Help
   ========================================================= */
.modal-backdrop {
  position: fixed;
  inset: 0;
  z-index: 120;
  background: rgba(6, 7, 10, 0.9);
  backdrop-filter: blur(8px);
  -webkit-backdrop-filter: blur(8px);
  display: none;
  align-items: center;
  justify-content: center;
  padding: 16px;
}
.modal-backdrop.open { display: flex; }

.help-modal {
  width: min(760px, 100%);
  max-height: 86vh;
  overflow-y: auto;
  background: var(--bg-surface);
  border: 1px solid var(--border-default);
  border-radius: var(--radius-lg);
  box-shadow: 0 24px 64px rgba(0, 0, 0, 0.65);
}
.modal-head {
  padding: 12px 16px;
  border-bottom: 1px solid var(--border-subtle);
  display: flex;
  justify-content: space-between;
  align-items: center;
}
.modal-body { padding: 14px 16px; display: grid; gap: 12px; }
.cmd-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 8px 11px;
  background: var(--bg-well);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-sm);
}
.cmd-row code { color: #7dd3fc; background: transparent; padding: 0; }
.help-meta-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
  gap: 8px;
}
.help-meta-card {
  padding: 9px 11px;
  background: var(--bg-well);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-sm);
  font-size: 11.5px;
  color: var(--text-secondary);
}
.help-meta-card b { display: block; color: var(--text-primary); margin-bottom: 2px; font-size: 11px; }
.help-meta-card a { color: var(--accent); text-decoration: none; }
.help-meta-card a:hover { text-decoration: underline; }

.lightbox { width: 100%; height: 100%; display: flex; flex-direction: column; gap: 8px; }
.lightbox-top {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 8px 12px;
  background: var(--bg-surface);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-md);
}
.lightbox-top-left, .lightbox-top-right { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.lightbox-stage {
  flex: 1;
  min-height: 0;
  background: #000;
  border: 1px solid var(--border-default);
  border-radius: var(--radius-md);
  position: relative;
  overflow: hidden;
  display: grid;
  place-items: center;
}
.lightbox-stage.can-pan { cursor: grab; }
.lightbox-stage.panning { cursor: grabbing; }
.lightbox-zoom-layer {
  width: 100%;
  height: 100%;
  display: grid;
  place-items: center;
  transform-origin: center center;
  will-change: transform;
}
.lightbox-zoom-layer .lb-frame-inner { width: min(1400px, 94vw); }
.lightbox-zoom-layer.boost-exposure img { filter: brightness(1.6) contrast(1.12); }
.lightbox-foot {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: center;
  gap: 8px;
  color: var(--text-muted);
  font-size: 11px;
  padding: 0 4px;
}
.kbd {
  display: inline-block;
  padding: 0 5px;
  border-radius: 4px;
  background: var(--bg-elevated);
  border: 1px solid var(--border-default);
  color: var(--text-primary);
  font-family: var(--font-mono);
  font-size: 10px;
  line-height: 17px;
}

.toast {
  position: fixed;
  bottom: 20px;
  right: 20px;
  z-index: 200;
  padding: 8px 14px;
  border-radius: var(--radius-sm);
  background: var(--bg-elevated);
  border: 1px solid var(--accent-border);
  color: var(--text-primary);
  font-size: 12px;
  box-shadow: 0 12px 32px rgba(0, 0, 0, 0.55);
  opacity: 0;
  transform: translateY(8px);
  pointer-events: none;
  transition: all 180ms var(--ease);
}
.toast.show { opacity: 1; transform: translateY(0); }
body.lb-open .toast {
  bottom: auto;
  top: 68px;
  right: 20px;
  transform: translateY(-6px);
}
body.lb-open .toast.show { transform: translateY(0); }

.seq-side-pill {
  font-size: 10.5px;
  font-weight: 600;
  padding: 1px 6px;
  border-radius: 4px;
  border: 1px solid rgba(255, 255, 255, 0.14);
  background: rgba(11, 12, 15, 0.72);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.seq-side-pill.before { color: #cbd5e1; }
.seq-side-pill.after { color: #7dd3fc; border-color: rgba(56, 189, 248, 0.35); }
@media (max-width: 1280px) {
  .header-commit-badge { display: none; }
  .release-date-pill { display: none; }
}
@media (max-width: 1080px) {
  .shell { grid-template-columns: 1fr; }
  .sidebar { display: none; }
  .view-sbs.active { grid-template-columns: 1fr; }
  .seq-sides { grid-template-columns: 1fr; }
  .section-desc { display: none; }
  .brand-sub { display: none; }
}

/* ---------- Full Catalog Section ---------- */
.card-title {
  width: 100%;
  font-size: 12.5px;
  font-weight: 600;
  color: var(--text);
  margin-bottom: 4px;
  letter-spacing: 0.01em;
}
.catalog-section { scroll-margin-top: 72px; }
.catalog-section .static-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 12px 16px;
  border-bottom: 1px solid var(--border);
  background: rgba(255,255,255,0.02);
}
.catalog-toolbar {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 10px 12px;
  margin-bottom: 12px;
  border: 1px solid var(--border);
  border-radius: 8px;
  background: rgba(13, 15, 20, 0.55);
  position: sticky;
  top: 56px;
  z-index: 8;
  backdrop-filter: blur(8px);
}
.catalog-search-wrap {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 5px 8px;
  border: 1px solid var(--border);
  border-radius: 7px;
  background: rgba(0,0,0,0.25);
}
.catalog-search-input {
  flex: 1;
  min-width: 0;
  border: 0;
  outline: 0;
  background: transparent;
  color: var(--text);
  font-size: 12.5px;
  padding: 3px 2px;
}
.catalog-filter-row {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
.catalog-filter-label {
  font-size: 11px;
  color: var(--text-muted);
  min-width: 34px;
}
.catalog-filter-pill, .catalog-status-pill {
  font-size: 11px;
  padding: 3px 8px;
}
.catalog-filter-status {
  font-size: 11px;
  color: var(--text-muted);
}
.catalog-group { margin-bottom: 16px; }
.catalog-group-head {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 6px;
  padding-left: 2px;
}
.catalog-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 5px;
}
.catalog-item {
  padding: 9px 11px;
  border: 1px solid var(--border);
  border-radius: 7px;
  background: rgba(16, 18, 24, 0.65);
  transition: border-color 140ms var(--ease), background 140ms var(--ease);
}
.catalog-item[data-catalog-status="captured"] { border-color: rgba(74, 222, 128, 0.22); }
.catalog-item[data-catalog-status="placeholder"] { border-color: rgba(251, 191, 36, 0.22); }
.catalog-item:hover { background: rgba(24, 27, 36, 0.8); }
.cat-row-head {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 7px;
}
.cat-status-badge {
  display: inline-flex;
  align-items: center;
  padding: 1px 7px;
  border-radius: 999px;
  font-size: 10.5px;
  font-weight: 700;
  letter-spacing: 0.02em;
  border: 1px solid transparent;
  white-space: nowrap;
}
.cat-status-badge.captured { color: #86efac; background: rgba(34, 197, 94, 0.13); border-color: rgba(34, 197, 94, 0.35); }
.cat-status-badge.placeholder { color: #fcd34d; background: rgba(245, 158, 11, 0.13); border-color: rgba(245, 158, 11, 0.35); }
.cat-status-badge.uncaptured { color: #cbd5e1; background: rgba(148, 163, 184, 0.12); border-color: rgba(148, 163, 184, 0.3); }
.cat-name {
  font-size: 12.5px;
  font-weight: 600;
  color: var(--text);
}
.cat-id-btn {
  font-size: 10.5px;
  padding: 1px 6px;
}
.cat-en {
  font-size: 10.5px;
  color: var(--text-muted);
  text-transform: uppercase;
  letter-spacing: 0.04em;
}
.cat-jump-slot { margin-left: auto; }
.cat-jump-btn {
  border: 1px solid rgba(125, 211, 252, 0.35);
  background: rgba(56, 189, 248, 0.1);
  color: #7dd3fc;
  border-radius: 5px;
  padding: 2px 8px;
  font-size: 11px;
  cursor: pointer;
}
.cat-jump-btn:hover { background: rgba(56, 189, 248, 0.2); }
.cat-jump-none {
  font-size: 10.5px;
  color: var(--text-muted);
}
.cat-detail {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 10px;
  margin-top: 5px;
  font-size: 11.5px;
  color: var(--text-muted);
  line-height: 1.45;
}
.cat-trigger { color: rgba(203, 213, 225, 0.72); }
.cat-tags { font-size: 10px; color: rgba(148, 163, 184, 0.75); }
.cat-reason-row { margin-top: 4px; }
.cat-reason {
  display: inline-block;
  font-size: 11px;
  color: #fcd34d;
  background: rgba(245, 158, 11, 0.08);
  border: 1px dashed rgba(245, 158, 11, 0.3);
  border-radius: 5px;
  padding: 2px 7px;
}
`;
