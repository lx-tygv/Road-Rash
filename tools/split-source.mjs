import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const html = fs.readFileSync(path.join(root, 'Road Rash.html'), 'utf8');

const styleRe = /<style>([\s\S]*?)<\/style>/;
const scriptRe = /<script>([\s\S]*?)<\/script>/;
const css = html.match(styleRe)[1];
const script = html.match(scriptRe)[1];
const template = html
  .replace(styleRe, '<style>/*__RR_STYLE__*/</style>')
  .replace(scriptRe, '<script>/*__RR_GAME__*/</script>');

const markerRe = /^\/\/ ==================== ([a-z]+)\.js ====================$/m;
const first = script.search(markerRe);
const suffixIdx = script.lastIndexOf('\n\n})();');
const prefix = script.slice(0, first);
const body = script.slice(first, suffixIdx);
const tail = script.slice(suffixIdx);
const parts = body.split(/(?=^\/\/ ==================== [a-z]+\.js ====================$)/m);
if (parts.join('') !== body) throw new Error('section split changed the script');

fs.writeFileSync(path.join(root, 'src/template.html'), template);
fs.writeFileSync(path.join(root, 'src/style.css'), css);
fs.writeFileSync(path.join(root, 'src/runtime/head.js'), prefix);
fs.writeFileSync(path.join(root, 'src/runtime/tail.js'), tail);
for (const part of parts) {
  const name = part.match(markerRe)[1];
  fs.writeFileSync(path.join(root, 'src/engine', name + '.js'), part);
  process.stdout.write(name + '.js ' + part.length + ' chars\n');
}
process.stdout.write('template ' + template.length + ' chars\n');
