import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Lazy single-file assembler: engine modules share one IIFE, map modules are
// concatenated inside it so they can call engine helpers directly.
const root = path.dirname(fileURLToPath(import.meta.url));
const read = rel => fs.readFileSync(path.join(root, rel), 'utf8');
const mapFiles = {
  neon: '00-neon.js',
  yunque: '10-yunque.js',
  chixiu: '20-chixiu.js',
  youchao: '30-youchao.js',
};
const engineFiles = ['math', 'builder', 'cosmetics', 'achievements', 'world', 'render', 'entities', 'game', 'ui', 'audio', 'mapruntime', 'main']
  .map(n => `src/engine/${n}.js`);

function option(name) {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : null;
}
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
