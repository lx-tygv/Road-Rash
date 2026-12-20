// ==================== maps/registry.js ====================
// Map definitions are data-first. Each map module calls defineMap({...}) and
// owns its theme copy, geometry, roster, scoring, sky/world hooks and music.
const MAP_IDS = ['neon', 'yunque', 'chixiu', 'youchao', 'ashen'];
const MAPS = Object.create(null);
let activeMapId = 'neon';

function defineMap(def) {
  if (!def || !def.id) throw new Error('map definition needs an id');
  MAPS[def.id] = def;
  return def;
}
function currentMap() {
  return MAPS[activeMapId] || MAPS.neon;
}
function setActiveMapId(id) {
  if (!MAPS[id]) throw new Error('unknown map: ' + id);
  activeMapId = id;
}
function mapList() {
  return MAP_IDS.map(id => MAPS[id]).filter(Boolean);
}
function mapBestKey(id) {
  return id === 'neon' ? 'baoli_moto_best_v1' : 'baoli_moto_best_' + id + '_v1';
}
const MAP_SELECTION_KEY = 'baoli_moto_map_v1';
function loadMapSelection() {
  try {
    const id = localStorage.getItem(MAP_SELECTION_KEY);
    if (id && MAPS[id]) return id;
  } catch (e) { /* storage unavailable */ }
  return 'neon';
}
function saveMapSelection(id) {
  try { localStorage.setItem(MAP_SELECTION_KEY, id); } catch (e) { /* storage unavailable */ }
}
