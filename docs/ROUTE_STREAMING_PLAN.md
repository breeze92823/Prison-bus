# Long route: chunk streaming + floating origin

Goal: make the road from the workshop to the prison **~1 hour long at max speed** (≈100 km) without
memory growth, load hitches, or jitter far from the world origin. Do it in **4 small phases**, each in
its own chat. Every phase leaves the game playable and shippable.

Status (tick when merged):

- [x] Phase 1: route path module + dev drive helper (no visual change)
- [x] Phase 2: chunk streaming (same 2.6 km road, now streamed)
- [x] Phase 3: floating origin
- [x] Phase 4: scale to 1 hour, streamed props, soak test, docs

---

## How to run a phase (read this first)

1. Open a **new chat** in `C:\ThreeJS\Prison-bus\Prison-bus`.
2. Paste the phase's **Prompt** block (each phase has one at the end of its section). Nothing else.
3. The prompt tells Claude to read **only this file's section + the listed files**. Don't paste code
   or ask it to "explore the codebase": everything it needs about the current code is in
   [Current code facts](#current-code-facts) below. This is what keeps each chat cheap.
4. When the chat finishes, check the **Acceptance** list yourself (or ask Claude to show proof),
   then commit. Claude ticks the phase in the Status list above and updates `CLAUDE.md`.
5. If a phase runs long, stop and start a fresh chat with:
   `Continue Phase N of docs/ROUTE_STREAMING_PLAN.md. Run git diff to see what is done.`

Rules for every phase:
- Tunables go in `src/config.js` only (project rule).
- No per-frame allocations in the streaming/shift paths (mobile rule in `CLAUDE.md`).
- Verify in the browser preview (`dev` config in `.claude/launch.json`, port 5173) at desktop and
  at 375x812 with touch emulation, using the dev helpers below instead of playing through the intro.
- Don't rewrite unrelated code. Don't touch the lobby, the cutscene or the repair job.

---

## Numbers

| | Now | Target |
|---|---|---|
| `TRIP.drive.maxSpeed` | 28 m/s (63 mph) | unchanged |
| `TRIP.length` | 2,600 m (~1.5 min) | `maxSpeed × 3600` ≈ 100,800 m (60 min) |
| Road geometry | one mesh, built at load | ~6 pooled chunks around the bus |
| Max scene coordinate | z ≈ 4,300 | stays under ~2,000 (origin shifts) |

Why the shift is needed even though JS numbers are 64-bit: game logic (`trip.js`, `centerX`) is fine
at 100 km, but GPU vertex data and Rapier are 32-bit. At z = 100,000 a float32 step is ~8 mm, which
shows as shimmering shadows and jittery physics once we add walking stops and bandits.

---

## Current code facts

(So phase chats don't have to rediscover them. Line numbers are approximate.)

- **Frames.** Absolute scene coords ("world"). The workshop is built at `WORKSHOP.origin = {x:0, z:1400}`.
  `route.js` and `trip.js` work in **workshop-local** coords (world = O + local). The road leaves the
  yard gate at local `TRIP.gate = {x:-8, z:64}` and runs along **+Z**; `centerX(z)` is the centreline
  (local z in, local x out). `roadEnd = G.z + TRIP.length`.
- **`src/level/route.js`** (342 lines) builds everything at once under `root` (at O): a grass plane
  (local z 300 → roadEnd+260, 600 m wide), the road ribbon (`ribbon()`, 4 m rows, texture repeats every
  16 m), rails (`railGeo`) + instanced posts every 8 m, instanced trees (`trees()`, seed 41, 3
  InstancedMeshes), hills (`hills()`, separate Icosahedron meshes, baked), 3 checkpoint gantries
  (`gantry(g, frac)`), the prison at `roadEnd` (`prison()`), all baked via `bake()`. Returns
  `{ root, centerX, setDetail(preset) }`. `setDetail` thins trees and hides posts/lamps.
- **`src/level/trip.js`** (380 lines) imports `centerX, roadEnd` from `route.js`. The bus is moved
  here (arcade, not Rapier): `bus = {x, z, h, speed, ...}` in local coords. `place()` sets
  `ride.root.position` (ride.root is a child of `workshop.root`, so local) and computes `seat` in
  **world** coords as `O + bus + offset`. `toWorld()` and `updateCam()` also build world coords from
  `O + bus`. Camera smoothing state lives in `camPos` / `camLook` (Vector3, world). `pointOk()` uses
  `centerX` for the rails. `warp(frac)` exists (dev). States: off → parked → order → driving → arrived → done.
- **`src/main.js`**: `route = buildRoute(scene, preset)`; `workshop.objects.push(route.root)` (shown
  and hidden with the workshop); `route.setDetail(next)` on quality changes; loop order: `stepPhysics`
  → `interpolatePlayer` → `trip.update(dt, camera)` (owns the camera while seated) → `playerGroup`
  placed at `trip.seat` → … → `lighting.update(dt, playerGroup.position)` → `postfx.render()`.
  Dev handle: `window.__game = { …, trip, route, workshop, enterWorkshop, setWorld, teleport }`.
  `setWorld('lobby'|'workshop')`, `enterWorkshop()` starts the cutscene, `trip.onArrive` →
  `trip.reset(); setWorld('lobby'); respawn()`.
- **`src/physics.js`**: Rapier world, `addFixed()` creates **parentless fixed colliders** at world
  positions (workshop ground, fences, lobby props). `synced[]` holds dynamic bodies with `prev/curr`
  transforms for interpolation.
- **`src/player.js`**: kinematic capsule; module state `prev`, `player.position`,
  `player.renderPosition`, `body`. `script.pin = {x,y,z,facing}` holds the body at the seat each tick
  (world coords). `resetPlayer(spawn, facing)` teleports.
- **`src/lighting.js`**: `update(dt, focus)` moves sky, stars, sun and sun.target to `focus` every frame
  (so lighting already follows any shift).
- **Config**: `FOG = {near:140, far:520}`, `CAMERA.far = 900`, `GRAPHICS_PRESETS[*].detail` 0..1,
  `TRIP` block at the end of `config.js` (gate, length, roadHalf 11, shoulder 2, rail 16, displayMiles
  25, checkpoints [0.25,0.5,0.75], drive{…}, seat, chase{back:34,…}).
- The chase camera can orbit up to ±2.4 rad, so the player **can look backwards**: chunks behind the
  bus must stay loaded out to the fog distance too.

---

## Design

### Coordinate spaces

| Space | Used by | Range |
|---|---|---|
| **Route space** (= workshop-local) | `trip.js` bus state, `routepath.js`, chunk indices, props | 0 … 100,000+ (JS f64, fine) |
| **Scene space** (what Three and Rapier see) | meshes, colliders, camera, player | kept small by the origin |

`scene = O + route − origin`, where `origin = {x, z}` lives in `src/origin.js` and is **always 0
outside the drive** (reset on `trip.reset()`, arrival and `setWorld`). So the lobby, cutscene and
repair job never see a non-zero origin. Only code active while driving must be origin-aware.

### Route path (`src/level/routepath.js`, pure math, no Three)

- `centerX(z)`: same shape as today near the gate and the prison (the smoothstep ramps), with the
  middle made of 4 seeded sines of incommensurate wavelengths (e.g. 190, 71, 613, 1370 m), so it never
  visibly repeats over 100 km. **Keep curvature gentle**: sum of `A/λ²` ≤ 1/300 (bus min turn radius
  at speed is ~70 m).
- `roadEnd`, `ROUTE_LENGTH` from `TRIP.length`.
- Chunk helpers: `chunkStart(i) = G.z + i × STREAM.chunk`, `chunkIndex(z)`, `chunkCount`.
- `chunkRand(i, salt)` = `mulberry32(hash(STREAM.seed, i, salt))`, so a chunk rebuilt later is identical.
- `features`: sorted list `{ z, kind, data }` (gantries now; fuel stations, villages, prisons later).
  `featuresIn(z0, z1)` for a chunk.

`route.js` and `trip.js` import from `routepath.js` (route.js re-exports `centerX, roadEnd` so nothing
else breaks).

### Chunk streaming (`src/level/chunks.js`)

- Chunk length `STREAM.chunk = 320` m (multiple of 4 m rows, 8 m posts, 16 m road texture repeat,
  10 m grass tile, so textures and posts line up across seams).
- Window around the bus: `behind = ceil(FOG.far / chunk)` = 2, `ahead = ceil((FOG.far + 120) / chunk) + 1`
  = 3, so about 6 chunks are live. Loading happens beyond the fog, so pop-in is never visible.
- **Pool of slots**, sized `behind + ahead + 2`, created once. Each slot owns: a road ribbon mesh, a
  rail mesh, a posts InstancedMesh, 3 tree InstancedMeshes, a hills InstancedMesh (one icosahedron,
  per-instance scale/colour), a grass mesh. **All geometries are fixed size** (every chunk has the same
  row count), so filling a slot rewrites existing `Float32Array`s and sets `needsUpdate`; no allocation,
  no `dispose()`.
- Vertices are **chunk-local** (relative to `chunkStart(i)`); the slot's group sits at `z = chunkStart(i)`
  under `route.root`. So vertex floats stay small whatever the chunk index.
- Shared materials and textures (created once in `route.js`).
- `update(focusZ)`: compute wanted range; recycle slots that fell out; fill **at most one slot per
  frame** (time-sliced; a chunk passes every ~11 s at max speed, so one per frame is plenty).
  `prewarm(focusZ)`: fill the whole window synchronously (used on entering the workshop and on warp,
  behind the blackout).
- **Props** (gantries, prison, later stations/villages): built by `routeprops.js` builders that return
  `{ object, dispose() }`, created when their chunk loads, disposed when it unloads (they are rare, so
  allocation is fine). Props near the end of the road (prison) also count as chunk props.
- The first chunks overlap the workshop's 600 m ground square: grass is only drawn for route z > 300
  (that chunk's grass mesh is scaled and its UVs offset, or simply a second pooled grass geometry).
- `setDetail(preset)` applies to every slot and is remembered for later fills.
- `stats()` → `{ live, fills, first, last }` for the debug overlay.

### Floating origin (`src/origin.js`)

- `origin = { x: 0, z: 0 }` (scene units), `onShift(fn)`, `shiftOrigin(dx, dz)`, `resetOrigin()`.
- `shiftOrigin(dx, dz)` moves **everything** by `(−dx, −dz)`:
  - every **top-level `scene` child** (lobby objects too, even though hidden; they come back on reset).
    Skip objects with `userData.followsFocus` (sky, stars, sun, sun.target: `lighting.update` re-places
    them every frame anyway).
  - the **camera** (`camera.position`; it is not in the scene).
  - **Rapier**: `world.forEachRigidBody(b => b.setTranslation(…, true))`, and
    `world.forEachCollider(c => { if (!c.parent()) c.setTranslation(…) })`; plus the `synced[]`
    `prev.p` / `curr.p` (export `shiftPhysics(dx, dz)` from `physics.js`).
  - **player.js** state: `prev`, `player.position`, `player.renderPosition`, body (export
    `shiftPlayer(dx, dz)`).
  - `onShift` listeners: `trip.js` shifts `camPos` / `camLook`.
- Trigger (in the main loop, while driving): if `|busScene.z| > STREAM.shiftAt` (1,600 m), shift by
  `chunk × round(busScene.z / chunk)`. Shifts by whole chunks keep everything aligned and happen about
  once a minute.
- `trip.js`: every place that builds world coords from `O + bus` uses `O + bus − origin`
  (`place()` seat, `toWorld()`, `updateCam()` chase target, `decline()` exit spot).
- `resetOrigin()` = `shiftOrigin(-origin.x, -origin.z)`; called from `trip.reset()` and before
  `setWorld('lobby')`. Precondition: the player is pinned (seated) whenever origin ≠ 0. Phase 4+
  features where the player walks around at a stop will work too, because Rapier is shifted as well.

### Dev helpers (Phase 1, dev build only)

- `__game.devDrive()`: `setWorld('workshop')`, skip cutscene/repair, `trip.show()`, seat the player
  and `accept()`, so a test is one call instead of playing the intro.
- `trip.warp(frac)`: already exists; from Phase 2 it calls `route.prewarm`, from Phase 3 it also shifts
  the origin.
- `trip.autopilot = true`: full throttle, steer toward `centerX(z + 40)`. `__game.timeScale = 8`
  multiplies `dt` (clamped per step) for soak tests.
- `?debug=route` URL flag: small overlay with origin, chunk range, live slots, `renderer.info.render.calls`,
  `renderer.info.memory.geometries/textures`, JS heap (`performance.memory` when available).

### Config additions (`src/config.js`)

```js
export const STREAM = {
  chunk: 320,      // m of road per chunk (multiple of 16)
  behind: 2,       // chunks kept behind the bus (camera can look back)
  ahead: 3,        // chunks kept ahead (load beyond FOG.far)
  fillsPerFrame: 1,
  shiftAt: 1600,   // m from the scene origin before the world shifts
  seed: 1337,
  treesPerChunk: 54, hillsPerChunk: 6,
}
// TRIP.minutes: 60 -> TRIP.length = drive.maxSpeed * 60 * minutes (Phase 4)
```

---

## Phase 1: route path module + dev helpers

**Scope.** Pure refactor, no visual change. Move the path math out of `route.js`, add the dev helpers.

**Read:** this section, `src/level/route.js` lines 1–45, `src/level/trip.js` (imports + `warp`),
`src/main.js` (dev `__game` line + loop start), the `TRIP` block in `src/config.js`.

**Steps**
1. Add `STREAM` to `config.js` (values above).
2. Create `src/level/routepath.js`: `centerX`, `roadEnd`, `chunkStart/chunkIndex/chunkCount`,
   `chunkRand`, `features` (the 3 checkpoint gantries + the prison at `roadEnd`), `featuresIn`.
   Keep `centerX` output **identical** for the current 2.6 km (same formula); the extra seeded sines
   are added in Phase 4.
3. `route.js` imports from it and re-exports `centerX, roadEnd`. `trip.js` imports from `routepath.js`.
4. Dev helpers: `__game.devDrive()`, `trip.autopilot`, `__game.timeScale`, `?debug=route` overlay
   (shows origin 0 and "chunks: n/a" for now). All behind `import.meta.env.DEV`.

**Acceptance**
- `npm run build` passes.
- Preview: `__game.devDrive()` puts you at the wheel driving; road looks exactly as before.
- `__game.trip.autopilot = true; __game.timeScale = 8` reaches the prison and returns to the lobby.

**Prompt**
```
Do Phase 1 of docs/ROUTE_STREAMING_PLAN.md. Read only that file's "How to run a phase",
"Current code facts", "Design" and "Phase 1" sections, then only the files Phase 1 lists.
Don't explore further. Implement, verify in the preview with __game.devDrive(), tick
Phase 1 in the Status list, add the new files to CLAUDE.md's file list, then stop.
```

---

## Phase 2: chunk streaming

**Scope.** Replace the one-shot road build with pooled chunks. Same 2.6 km road, same look.

**Read:** this section + Design › Chunk streaming, `src/level/route.js` (whole),
`src/level/routepath.js`, `src/main.js` (route lines + loop), `src/bake.js` (signature only).

**Steps**
1. `src/level/routeprops.js`: move `gantry()` and `prison()` here as builders returning
   `{ object, dispose() }` (dispose baked geometries + the sign canvas textures).
2. `src/level/chunks.js`: slot pool and `createStreamer(root, shared, preset)` →
   `{ update(focusZ), prewarm(focusZ), setDetail(p), stats() }`. Fixed-size geometries rewritten
   in place; ribbon/rail/post/tree/hill/grass fill functions take `(slot, i)` and use `chunkRand(i, …)`.
   Hills become one InstancedMesh per slot.
3. `route.js` becomes thin: shared materials/textures, the streamer, returns
   `{ root, centerX, setDetail, update, prewarm, stats }`.
4. `main.js`: while `where === 'workshop'`, call `route.update(trip.focusZ ?? WORKSHOP.bus.z)`
   (add a `focusZ` getter to trip: the bus z, or the player's local z when walking).
   `enterWorkshop()` and `trip.warp()` call `route.prewarm(...)`.
5. Hook `route.stats()` into the `?debug=route` overlay.

**Acceptance**
- Driving the whole road: no visible seams in road paint, rails, posts or grass at chunk edges;
  no pop-in inside the fog; looking backwards (orbit the camera) shows road, not void.
- `renderer.info.memory.geometries` and `.textures` the same at the gate, mid-route and at the prison
  (after `trip.warp(0.5)`, `trip.warp(0.98)`).
- No frame spike when a chunk fills (check the FPS overlay / `quality.fps` while crossing chunk edges).
- Draw calls in the overlay ≤ the old build's (note both numbers in the chat).
- Phone viewport 375x812: still runs on Auto quality without dropping a rung more than before.

**As built (read this in Phase 3/4: it differs from Design › Chunk streaming)**
- Per-slot meshes cost ~8 calls a chunk (≈30 calls in view), more than the old build. So every kind
  is **one mesh shared by the pool**, each slot owning a fixed block: road ribbon (1 strip/slot), rail
  beams (2 strips/slot), posts, trunks/pines/rounds and hills (instance blocks), plus **one grass quad**
  stretched over the window. Released blocks are collapsed (strips) or parked (scale-0 matrices).
  All of it lives in a `near` group under `route.root`, anchored at `chunkStart(first)` and
  re-anchored (vertex/instance z shifted) when the window moves, so floats stay small. Shared meshes
  are `frustumCulled = false`. Slot groups (at `chunkStart(i)`) now hold only the props.
- Props (`routeprops.js`: `gantry`, `prison`, each `{ object, depth, dispose(), setDetail? }`) are
  hidden when wholly farther than `FOG.far + STREAM.drawPad` (fog colour = horizon sky colour).
- One extra scenery-only tail chunk past the prison (index `chunkCount`) so the land doesn't end.
- `stats()` also returns `slots`, `ms` (last fill) and `maxMs`; the overlay shows them.
- `trip.focusZ` (bus z when pinned in a seat, else the player's local z), `deps.onWarp(z)` →
  `route.prewarm(z)`; `enterWorkshop()` prewarms at `WORKSHOP.bus.z`, `devDrive()` at `trip.focusZ`.
- Phase 3: the origin shift moves `route.root` like any other scene child; nothing inside it needs
  shifting.

Numbers (Medium preset pinned, desktop; total frame draw calls, route's share in brackets):

| Spot | Old build | Streamed |
|---|---|---|
| gate (warp 0.02) | 156 (61) | 109 (13) |
| warp 0.3 | 94 (17) | 91 (14) |
| warp 0.5 | 96 (19) | 94 (17) |
| warp 0.98 | 105 (28) | 104 (27) |

GPU memory: geometries/textures return to the same values at each spot over repeated warp rounds
(0.02: 389/50, 0.5: 392/51, 0.98: 397/51; the small differences are which gantries / the prison
are loaded there). Chunk fill 0.3–3.8 ms (the prison chunk is the dearest); frames on fill
17–20 ms vs a 16.6 ms median. At 375x812 with touch, Auto quality climbed to High/Ultra during an
autopilot drive (timeScale 4) and never dropped a rung.

**Prompt**
```
Do Phase 2 of docs/ROUTE_STREAMING_PLAN.md. Read only that file's "How to run a phase",
"Current code facts", "Design" and "Phase 2" sections, then only the files Phase 2 lists.
Don't explore further. Implement, check every Acceptance item in the preview (use
__game.devDrive(), trip.warp, the ?debug=route overlay), report the numbers, tick Phase 2,
update CLAUDE.md's route/level description, then stop.
```

---

## Phase 3: floating origin

**Scope.** Keep scene coordinates small while driving. Road length still 2.6 km, so to test it set
`STREAM.shiftAt` to 300 temporarily (several shifts per drive), then set it back.

**Read:** this section + Design › Floating origin, `src/physics.js`, `src/player.js` (lines 25–110),
`src/level/trip.js`, `src/main.js` (loop + `setWorld`/`onArrive`/`respawnAny`), `src/lighting.js`
(`update` only).

**Steps**
1. `src/origin.js` as designed (`origin`, `onShift`, `shiftOrigin`, `resetOrigin`). It needs
   `scene` and `camera`; pass them once via `initOrigin(scene, camera)` from `main.js`.
2. `physics.js`: export `shiftPhysics(dx, dz)` (bodies, parentless colliders, `synced` prev/curr).
3. `player.js`: export `shiftPlayer(dx, dz)` (prev, position, renderPosition; body via setTranslation).
4. `lighting.js`: flag sky, stars, sun, sun.target with `userData.followsFocus = true`.
5. `trip.js`: subtract `origin` in `place()`, `toWorld()`, `updateCam()`, `decline()`; listen
   `onShift` to shift `camPos`/`camLook`; `warp()` also shifts; `reset()` calls `resetOrigin()`.
6. `main.js`: after `trip.update`, if driving and the bus scene z is past `STREAM.shiftAt`, shift by
   whole chunks. Call `resetOrigin()` before every `setWorld('lobby')`. Add the origin to the overlay.

**Acceptance**
- With `shiftAt = 300`: drive the whole road; at each shift there is **no visible pop** of bus,
  camera, shadows, sky or road (take a screenshot just before and after a shift: identical framing).
- Cockpit camera (V) and chase camera both clean across a shift; orbiting during a shift is clean.
- On arrival you land in the lobby at the normal spawn; walking around the lobby collides normally
  (Rapier was shifted back). `respawnAny` (R) mid-drive does the same.
- Enter the workshop again and do a second drive: still correct (origin back at 0 before it starts).
- `shiftAt` back to 1600 at the end.

**Prompt**
```
Do Phase 3 of docs/ROUTE_STREAMING_PLAN.md. Read only that file's "How to run a phase",
"Current code facts", "Design" and "Phase 3" sections, then only the files Phase 3 lists.
Don't explore further. Implement, check every Acceptance item in the preview (temporarily
STREAM.shiftAt = 300, restore it after), tick Phase 3, update CLAUDE.md, then stop.
```

---

## Phase 4: scale to 1 hour + soak test

**Scope.** Turn on the long road and prove it holds up for a full hour.

**Read:** this section, `src/level/routepath.js`, the `TRIP`/`STREAM` blocks in `config.js`,
`src/level/trip.js` (`updateBar`, order card text), `src/level/routeprops.js` (gantry signature).

**Steps**
1. `config.js`: `TRIP.minutes = 60`; `TRIP.length = Math.round(TRIP.drive.maxSpeed * 60 * TRIP.minutes)`;
   `displayMiles` derived (`length / 1609`, rounded). Checkpoints: one gantry every ~5 km
   (generate the fractions, cash scaled so the total stays fair, e.g. `checkpointCash` 25).
   Delivery reward scaled for an hour's drive (suggest $9,000 + 10 Wins; Cash/Wins only, project rule).
2. `routepath.js`: add the seeded middle sines (curvature rule above) and generate gantries from config.
3. Trip bar: miles text and checkpoint ticks still fit at 20 ticks on a 360 px wide screen (thin
   ticks, or show only the next checkpoint).
4. Soak test: `devDrive()`, `autopilot`, `timeScale = 8` (≈7.5 min real time) with the overlay on.

**Acceptance**
- Full route completes; arrival pays and returns to the lobby.
- Overlay at 10%, 50%, 90%: geometries/textures/draw calls unchanged; JS heap flat within noise
  (no upward trend across the run); origin keeps |scene z| < `shiftAt + chunk`.
- No jitter on the bus or shadows at 90% (compare with 0%).
- Real-time spot check: 2 minutes of manual driving at 375x812 touch with no hitches.
- `npm run build` passes. `CLAUDE.md` describes the streamed route, `origin.js` and the dev helpers.

**Prompt**
```
Do Phase 4 of docs/ROUTE_STREAMING_PLAN.md. Read only that file's "How to run a phase",
"Current code facts", "Design" and "Phase 4" sections, then only the files Phase 4 lists.
Don't explore further. Implement, run the soak test and report the overlay numbers at
10/50/90%, tick Phase 4, update CLAUDE.md, then stop.
```

---

## Gotchas

- **Seams**: fill neighbouring chunks from the same `centerX`, and make each chunk's last ribbon row
  sit exactly on the next chunk's first row (`z = chunkStart(i+1)`), or you get hairline cracks.
- **`InstancedMesh` bounds**: after rewriting instances call `computeBoundingSphere()` (or set
  `frustumCulled = false` on per-chunk instanced meshes), otherwise trees vanish at chunk edges.
- **`needsUpdate`** on rewritten position/uv attributes, and `computeVertexNormals()` only on the road
  and rails (cheap at ~80 rows).
- **Shift ordering**: shift after `trip.update` and before `lighting.update` / render, and shift the
  camera too, or the frame of the shift renders at the old offset.
- **Rapier**: parented colliders move with their body; only parentless ones need `setTranslation`.
- **Hidden lobby objects** get shifted too; that's fine as long as every exit path calls
  `resetOrigin()` before showing the lobby.
- **Fog/far plane**: if `FOG.far` changes, `behind`/`ahead` must cover it (derive them, don't hardcode).

---

## After this (each one gets its own plan doc and chats)

| Next | Depends on |
|---|---|
| Legs + fuel stations as streamed props (stop, walk, buy fuel/food with Cash, save progress) | Phases 2–4 |
| Fuel and food meters on the bus | legs |
| Bandits: pooled vehicles spawned per chunk, simple pursuit AI, bus HP | streaming + origin |
| Villages along the road (toll or fight), reputation | props + bandits |
| Bus upgrades and weapons (Cash/Wins only) | bandits |
| Several prisons + prisoner types | legs |
| Co-op on the Colyseus backend (driver + gunners) | everything above stable |
