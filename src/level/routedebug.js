// Dev-only `?debug=route` overlay: floating origin, chunk range, draw calls,
// GPU memory and JS heap, refreshed twice a second. main.js creates it only in
// dev builds when the URL asks for it. `chunks` is route.stats() (chunks.js);
// `origin` is filled in by the floating-origin phase (docs/ROUTE_STREAMING_PLAN.md).
export function createRouteDebug(renderer, sources = {}) {
  const el = document.createElement('pre')
  el.className = 'route-debug'
  Object.assign(el.style, {
    position: 'fixed',
    right: 'max(8px, env(safe-area-inset-right))',
    top: '38%',
    margin: '0',
    padding: '6px 8px',
    font: '11px/1.35 ui-monospace, Consolas, monospace',
    color: '#d8ffd8',
    background: 'rgba(0,0,0,0.55)',
    borderRadius: '6px',
    pointerEvents: 'none',
    zIndex: '40',
    whiteSpace: 'pre',
    maxWidth: '46vw',
    overflow: 'hidden',
  })
  document.body.appendChild(el)
  // Count every pass of the frame (bloom renders several), reset in frameStart().
  renderer.info.autoReset = false
  let timer = 0
  const mb = (b) => (b / 1048576).toFixed(0)

  return {
    frameStart() {
      renderer.info.reset()
    },
    update(raw) {
      timer += raw
      if (timer < 0.5) return
      timer = 0
      const o = sources.origin?.() ?? { x: 0, z: 0 }
      const c = sources.chunks?.()
      const busZ = sources.busZ?.()
      const info = renderer.info
      const heap = performance.memory ? `${mb(performance.memory.usedJSHeapSize)} / ${mb(performance.memory.jsHeapSizeLimit)} MB` : 'n/a'
      el.textContent =
        `origin  ${o.x.toFixed(0)}, ${o.z.toFixed(0)}\n` +
        `bus z   ${busZ == null ? 'n/a' : busZ.toFixed(0)}\n` +
        `chunks  ${c ? `${c.first}..${c.last}  live ${c.live}/${c.slots}  fills ${c.fills}` : 'n/a'}\n` +
        (c ? `fill    ${c.ms.toFixed(1)} ms  max ${c.maxMs.toFixed(1)} ms\n` : '') +
        `calls   ${info.render.calls}  tris ${(info.render.triangles / 1000).toFixed(0)}k\n` +
        `geo ${info.memory.geometries}  tex ${info.memory.textures}\n` +
        `heap    ${heap}`
    },
  }
}
