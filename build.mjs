import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { syncSnapshot } from './tools/workbench/lib/snapshot.mjs';

// Lazy single-file assembler: engine modules share one IIFE, map modules are
// concatenated inside it so they can call engine helpers directly.
const root = path.dirname(fileURLToPath(import.meta.url));
const read = rel => fs.readFileSync(path.join(root, rel), 'utf8');
const mapFiles = {
  neon: '00-neon.js',
  yunque: '10-yunque.js',
  chixiu: '20-chixiu.js',
  youchao: '30-youchao.js',
  ashen: '40-ashen.js',
};
const engineFiles = ['math', 'fx', 'builder', 'cosmetics', 'achievements', 'world', 'render', 'entities', 'game', 'ui', 'audio', 'mapruntime', 'main']
  .map(n => `src/engine/${n}.js`);

function option(name) {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : null;
}
const hasOnly = process.argv.includes('--only');
const hasOut = process.argv.includes('--out');
const only = option('--only');
const outFile = path.resolve(root, option('--out') || 'Road Rash.html');
let mapIds = only ? only.split(',').map(s => s.trim()).filter(Boolean) : Object.keys(mapFiles);
if (!mapIds.includes('neon')) mapIds.unshift('neon');
for (const id of mapIds) {
  if (!mapFiles[id]) throw new Error(`unknown map: ${id}`);
  if (!fs.existsSync(path.join(root, 'src/maps', mapFiles[id]))) throw new Error(`missing map source: ${id}`);
}

const game = read('src/runtime/head.js')
  + engineFiles.map(read).join('')
  + read('src/maps/registry.js') + '\n'
  + mapIds.map(id => read(`src/maps/${mapFiles[id]}`)).join('\n')
  + read('src/runtime/tail.js');
const html = read('src/template.html')
  .replace('/*__RR_STYLE__*/', () => read('src/style.css'))
  .replace('/*__RR_GAME__*/', () => game);
fs.writeFileSync(outFile, html);
console.log(`built ${path.relative(root, outFile)} (${mapIds.length} maps, ${(html.length / 1024).toFixed(1)} KiB)`);

// Default full builds also sync the workbench snapshot; --only / --out builds
// never touch tools/workbench/data/vfx.snapshot.json.
if (!hasOnly && !hasOut) {
  try {
    const res = syncSnapshot(root);
    if (res.status === 'warning') {
      const msgs = Array.isArray(res.warnings) && res.warnings.length ? res.warnings : ['unknown sync failure'];
      console.warn(`workbench snapshot: warning: ${msgs[0]} (old snapshot kept)`);
      for (const extra of msgs.slice(1)) console.warn(`workbench snapshot:   ${extra}`);
    } else if (res.status === 'written') {
      const changed = res.changed || { added: [], removed: [], modified: [] };
      console.log(`workbench snapshot: written — ${res.changedCount} entries changed (added ${changed.added.length}, removed ${changed.removed.length}, modified ${changed.modified.length}); commit tools/workbench/data/vfx.snapshot.json with this change.`);
    } else {
      console.log('workbench snapshot: unchanged');
    }
  } catch (err) {
    const msg = err && err.message ? err.message : String(err);
    console.warn(`workbench snapshot: warning: ${msg} (old snapshot kept)`);
  }
}
