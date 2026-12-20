# Map module contract

A map is one `defineMap({...})` call in one file:

| id | file | route | brief |
|---|---|---|---|
| `yunque` | `src/maps/10-yunque.js` | 9.6 km / 7 sector checks | 云阙 CLOUDSPINE — 东方仙山晨雾，青绿 + 鎏金，弯多路窄、起伏大。车流 0.65×，障碍 1.25×，补给 0.8×。技术高压。 |
| `chixiu` | `src/maps/20-chixiu.js` | 12.0 km / 6 sector checks | 赤锈 RUSTLAND — 废土荒原黄昏，赭红 + 铁灰，长直道、大半径弯、低起伏。车流 0.55×，障碍 0.5×，补给 1.35×（氮气占比更高）。高速爽快。 |
| `youchao` | `src/maps/30-youchao.js` | 10.4 km / 8 sector checks | 幽潮 DROWNED TIDE — 鬼海雨夜，墨蓝 + 磷绿，中等弯道、视野压暗。车流 1.3×，障碍 1.15×，补给 1.35×（维修包占比更高），AI 强度/攻击更凶。 |
| `ashen` | `src/maps/40-ashen.js` | 10.8 km / 7 sector checks | 烬殿 ASHEN SANCTUM — 沉没圣殿金蚀月夜，冷石板蓝 + 烛金 + 暗红，7 区七幕递进。车流 132（~12.2/km），障碍 36（~3.3/km），12 人圣殿名册（末位 Boss 灰烬·圣灰典狱长）。 |

Only edit your own map file (and optionally add your own test file under
`tests/smoke/map-<id>.mjs`). Do not edit engine files, `src/maps/00-neon.js`,
`src/maps/registry.js`, or another map. If an engine hook is missing, report it
instead of changing shared code.

## Required fields

```js
defineMap({
  id: 'yunque',
  name: '云阙',                 // shown on title card / selector
  en: 'CLOUDSPINE',             // latin subtitle
  length: 9600,                 // metres; FINISH_Z = length; CHUNK_COUNT derives from it
  startZ: 18,                   // optional
  roadHalf: 8.4,                // optional; DRIVE_LIMIT defaults to roadHalf - 1.1
  laneX: [-5.4,-1.8,1.8,5.4],  // optional; keep 4 lanes unless you test alternatives
  districts: [ /* 5–7 objects */ ],
  sectors: [ /* exactly 7 / 6 / 8 increasing checkpoint metres */ ],
  grades: optional,             // omit to reuse NEON_GRADES, or supply 7 {g,min,title,sub}
  roster: [ /* 12 AI entries, last one boss:true */ ],
  attackDefs: optional,         // omit to reuse NEON_ATTACK_DEFS
  stylePools: optional,         // omit to reuse NEON_STYLE_POOLS
  copy: {...}, theme: {...}, sky: {...}, atmosphere: {...},
  objects: {...}, world: {...}, music: {...},
})
```

### Districts

Each district: `{ key, name, en, start, end, index:'01', tagline, brief,
a:[r,g,b], b:[r,g,b], fog:[r,g,b], hexA:'#..', hexB:'#..',
accent:[r,g,b] }`. Cover `0..length` with no gap; last `end === length`.
The engine blends `a/b/fog` from these colours. `key` may be any string; the
neon-only geometry branches (`bazaar`, `skyway`, `axis`, `tunnel`, `finale`) are
skipped when `world.dressChunk` is supplied. Supply 7 sector checkpoints for
yunque and ashen, 6 for chixiu and 8 for youchao; each strictly between 0 and length.

### Roster

Copy the shape from `src/maps/00-neon.js` → `NEON_AI_ROSTER` in
`src/engine/game.js`: 12 entries, back-to-front, fields
`name,title,tier,style,weapon,speedMax,healthMax,aggr,dmg,block,preferSide,
startZ,startLat,pal{primary,accent,visor,suit,scarf2,spikes?,boss?}`.
`tier` is 0..4 (TIER_DEFS label/colour), `style` is a key in `STYLE_POOLS`,
`weapon` is a key in the attack animation table if applicable. The last entry
must drive the finale as the map boss (`boss:true`, `tier:4`). Keep the whole
roster themed (names + palette); a good spread is 4 rookies, 4 mid, 2 elite,
1 ace, 1 boss.

`segmentCount` is only the label shown on the map card (neon uses 5 districts).
`NEON_SECTORS` has 4 checkpoints; `sectors` here are the number of checks in
the route brief (7/6/8), not the district count. Each crossing awards the
normal sector bonus and banner. The HUD progress bar is rebuilt from
`sectors.length + 1` slices using each district's `hexA`/`hexB`; a theme CSS
rule may hide `.progress-seg` and paint the track itself instead.

## Copy

Any omitted key falls back to the existing neon copy (read from the DOM at
boot). Provide all of these for a full theme:

`pageTitle, eyebrowMain (HTML ok), eyebrowTag, recordLabel, kickerMain,
kickerEm, subHtml, blurbHtml, feats:[{b,s}...4], marquee:[5 strings],
startLabel, countdownTopHtml, finishTopHtml, resTitleHtml, resTag,
resMetaHtml, ringText`.

Keep `resMetaHtml` meaningful: e.g. structured line with track / circuit /
time placeholders is static text in this game (there are no runtime tokens).
Do not include scripts. HTML is injected with innerHTML.

## Theme

```js
theme: {
  vars: { '--bg':'#..', '--cyan':'#..', '--pink':'#..', '--gold':'#..',
          '--violet':'#..', '--red':'#..', '--green':'#..', '--orange':'#..' },
  css: `/* extra CSS, scoped with html[data-map="yunque"] */`
}
```
The vars override `:root`; css is appended as a `<style id="map-theme">`.
Only change palette and map-specific decorations; do not hide HUD, resize to
break mobile, or make text unreadable. Title art has its own inline gradients
in `src/style.css`; override via scoped CSS if needed. Add a subtle map identity
to HUD (district colours/boss bar/speed tone) without changing layout.

## Sky and atmosphere

`sky` accepts these optional `[r,g,b]` arrays (linear-ish floats, same scale as
the neon shader):
`zen, horA, horB, glowA, glowB, cloudDark, cloudLitA, cloudLitB, moon,
moonHalo`. `SKY_THEME = map.sky`; omitted fields fall back to NEON_SKY.

`atmosphere` (all optional, numbers):
`skyMix` — number, or `(districtIndex) => 0..1`; replaces the old per-district
neon sky mix. `fogDensity`, `fogMin`, `fogMax`, `tunnelFog`, `tunnelEdgeA`,
`tunnelEdgeB` (arrays), `rain1`, `rain2`, `tunnelRain`, `rainColor` (array),
`speedNorm` (default 63). See `renderFrame` in `src/engine/main.js` for current
use. `tunnel` is the geometry's tunnelFactor; non-tunnel maps simply get 0.

## World hooks

The engine gives you two hooks; the default neon buildings/dressing are
otherwise SKIPPED when `world.dressChunk` exists (buildings are skipped only
when `buildChunkBuildings` exists). Finish gate is default; set
`world.noFinishGate` if you build your own in `dressChunk`.

```js
world: {
  buildChunkBuildings(ctx) {
    // ctx: { ch, z0, z1, zMid, kind, rng, mkBuilding, fitZ, dc }
    // mkBuilding(ch, z, side, latAbs, w, h, d, style, lit, seed, accent)
    // pushes into ch.buildings; upload is automatic
  },
  dressChunk(ctx) {
    // ctx: { gl, ch, z0, z1, zMid, rng, dc, sideB, propsB, signsB,
    //        boardsB, holoB, accA, accB, edgeX, addEdgeStrip, addBarrier,
    //        addSignBracket, addBoardFrame, addBladeSign, addGantrySign,
    //        addBoard, addLanternString, addStreetLamp, addPillarUnderRoad }
  },
  noFinishGate: false
}
```

`kind` is `zoneKind(zMid)`: if a district supplies `kind`, that is used;
otherwise the first/last/tunnel special cases from neon. You can set a custom
`kind` on each district (e.g. `'spire'`) and branch on it in
`buildChunkBuildings`/`dressChunk`. `sideB/propsB/signsB/boardsB/holoB` are
MeshBuilder/SignBatch/BillboardBatch/HoloBatch instances declared inside
`buildChunkDressing`; builders are uploaded after your hook. `ctx` has the
same helper functions the neon builder uses: read `world.js`
`buildChunkDressing` (lines ~814–1187) for exact signatures. `world.js`
exports by lexical scope `MeshBuilder`, `SignBatch`, `BillboardBatch`,
`HoloBatch`, `RoadBatch`, `centerX`, `centerXd`, `roadY`, `roadPos`,
`roadBasis`, `edgeX`, `baseElev`, `roadHalfAt`, `zoneKind`, `mulberry32`,
`clamp`, `lerp`, plus color helpers. Landmarks from neon (`WORLD.koi`,
`WORLD.trainCar`) are only created when there is no `dressChunk`; build your
own silhouettes/signage with the builders.

Use the theme's dominant colours and at least 3 distinct district moods.
Keep geometry legal: do not add invisible collision obstacles (the engine's
traffic/pickup/hazard arrays are gameplay objects; world dressing is visual
only). A custom finish arch is welcome in the last chunk if `noFinishGate`.

## Track gameplay objects

`objects` controls the deterministic generator in `initTrackObjects`:

```js
objects: {
  seed: 777001,
  trafficCount: 95, trafficStart: 140, trafficEndMargin: 190,
  trafficMix: [0.55, 0.315],   // weights for type 0 / type 1; type 2 takes the rest
  trafficSpeeds: [[12,19],[9,13.5],[12,19]],
  pickupStart: 240, pickupGap: [205,265], pickupEndMargin: 150,
  pickupThreeChance: 0.65,     // chance a pickup node spawns 3 items (else 2), clamped to lane count
  pickupWeights: { health: 0.22, nitro: 0.24, shield: 0.16, weapon: 0.14, ram: 0.12, emp: 0.12 },
  hazardCount: 26, hazardStart: 330, hazardEndMargin: 230,
  hazardSkip: [[4060,5130]], hazardPickupGap: 26, hazardMinGap: 42
}
```

Defaults when a map omits a key: `trafficCount: 95`, `pickupGap: [205, 265]`,
`pickupThreeChance: 0.65`, `hazardCount: 26`, and the `pickupWeights` above.
The six valid pickup types are `health`, `nitro`, `shield`, `weapon`, `ram`,
`emp`; `WORLD.pickupMeshes` builds a distinct glowing mesh for each.

Pickups are generated as **multi-lane heterogeneous nodes**. At every node
`pz` (`nodeId = 0, 1, 2, ...`) the generator picks `k` items — 3 with
probability `pickupThreeChance`, otherwise 2 — samples `k` distinct lanes and
samples `k` **distinct** types without replacement using `pickupWeights`.
All items spawned at one node share the same `nodeId` and have shape
`{ z, lat, type, taken: false, phase, nodeId }`. Collecting one item marks the
`nodeId` in the player's `pickedNodes` set; the remaining items of that row
render smaller and dimmer for that player while staying bright for other LAN
racers.

`pickupWeights` takes precedence over the legacy `pickupNitroShare` field. If
a map sets only `pickupNitroShare` (0..1), the generator keeps the 6-type pool
and splits the default `health + nitro` weight mass by that share; maps with
neither use the default 6-type weights above. Use `pickupWeights` to give a
map its themed mix (chixiu nitro/ram-leaning, youchao health/shield/emp-leaning,
yunque shield/weapon-leaning).

Hazards are placed after pickups with a `Math.max(500, hazardCount * 28)`
attempt guard and cleared against every pickup in `PICKUP_DEFS`
(`hazardPickupGap`, `hazardMinGap`), so dense multi-lane rows are never
overlapped. Keep hazards out of the start 300m. Changing `seed` re-rolls
every placement on that map only.

### Map object density

| map | length | trafficCount | hazardCount | pickupGap | pickupThreeChance | pickupWeights lean |
|---|---|---|---|---|---|---|
| `neon` | 6320 m | 95 (~15.0/km) | 26 (~4.1/km) | [205, 265] | 0.65 | balanced (nitro 0.24, health 0.22) |
| `yunque` | 9600 m | 101 (~10.5/km) | 42 (~4.4/km) | [245, 320] | 0.50 | shield 0.22, weapon 0.20 |
| `chixiu` | 12000 m | 132 (~11.0/km) | 26 (~2.2/km) | [160, 205] | 0.70 | nitro 0.32, ram 0.22 |
| `youchao` | 10400 m | 187 (~18.0/km) | 44 (~4.2/km) | [155, 200] | 0.65 | health 0.28, shield 0.22, emp 0.16 |
| `ashen` | 10800 m | 132 (~12.2/km) | 36 (~3.3/km) | [205, 265] | 0.62 | health 0.24, shield 0.22, nitro 0.18 |

Counts and spacing follow the route briefs; per-km density is the count divided
by track length in km.

## Music

```js
music: {
  bpm: { title: 108, race: 128, finish: 92, results: 120 },
  chords: [...], bass: [...], arp: [...], lead: [...]
}
```
Defaults from `src/engine/audio.js` (MUSIC_CHORDS, BASS_PATTERN, ARP_PATTERN,
LEAD_NOTES). Supplying arrays must match the engine's expected shapes (read
the top of audio.js). Make each map's pattern clearly different in register /
interval / rhythm, not just BPM; keep it loop-safe and not fatiguing.

## Build and verification

Work from your branch's repo root:

```powershell
node build.mjs --only neon,yunque --out "Road Rash.html"
node --check "$env:TEMP\rr-check.js"   # extract <script> first
node tests/features/near-miss.mjs
node tests/features/lan-mp.mjs
RR_LAN_MAP=chixiu RR_LAN_NEXT_MAP=yunque node tests/features/lan-mp.mjs
```

To exercise your map, use the map card in the title (debug through
`window.__game.G` is available) or set localStorage
`baoli_moto_map_v1` to your id before reload. There is a `tests/smoke/map-<id>.mjs`
slot for a smoke test: boot, select map, start race, ensure `buildWorld`/AI
creation succeeds, no page errors, player can move and `FINISH_Z` is your
length. Include a screenshot or describe it. Return: files changed, commands
with exit codes, what was visually verified, known gaps.

In LAN the results page is host-only: the host picks a next-circuit button
(stored as `MP.nextMapId`) and starts the rematch; the engine rebuilds that map
and sends its id to guests, so no map module needs extra code for it.

Do not commit `Road Rash.html` (built artifact) or temporary logs. Commit only
your map file and optional test. The lead will rebuild and merge.
