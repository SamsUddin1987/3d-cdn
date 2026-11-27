/* ArchitectSAF CAD -> CAD3D landscape bridge (v2: direct OR hosted-iframe mode).
 * Load AFTER cad_pro.js and BEFORE cad_boot.js.
 *
 * HOSTED MODE (uses your hosted 3d.html):
 *   window.CAD_LANDSCAPE_OPTS = { iframe: 'https://YOUR-HOST/3d.html', unitScale: 0.1 };
 * DIRECT MODE (no iframe; also load 3d.js before this file):
 *   window.CAD_LANDSCAPE_OPTS = { unitScale: 0.1 };   // optional
 */
(() => {
  if (window.__CAD_LANDSCAPE__) return; window.__CAD_LANDSCAPE__ = true;
  if (typeof cad === 'undefined') { console.warn('cad_landscape: CAD core not found.'); return; }
  const O = Object.assign({ iframe: '', unitScale: 0.1, floors: 3, floorHeight: 3, trees: 700, size: 400, enabled: true, selectedColor: '#f2b866' }, window.CAD_LANDSCAPE_OPTS);
  if (!O.iframe && !window.CAD3D) { console.warn('cad_landscape: set CAD_LANDSCAPE_OPTS.iframe or load 3d.js first.'); return; }

  let send = null, on = O.enabled, queued = false, host, btn, frame, target = '*';

  const hidden = s => s.layer && cad.layers && cad.layers.some(l => l.n === s.layer && !l.on);
  const rotate = (pts, deg, cx, cy) => {
    if (!deg) return pts; const a = deg * Math.PI / 180, c = Math.cos(a), n = Math.sin(a);
    return pts.map(([x, y]) => [cx + (x - cx) * c - (y - cy) * n, cy + (x - cx) * n + (y - cy) * c]);
  };

  function toEntities() {
    const out = [];
    cad.shapes.forEach(s => {
      if (hidden(s)) return;
      const base = { id: s.id, color: s.id === cad.selectedId ? O.selectedColor : undefined, height: s.zHeight > 0 ? s.zHeight * O.unitScale : undefined };
      switch (s.type) {
        case 'rect': case 'box3d': case 'wedge3d': {
          const p = s.type === 'wedge3d' ? [[s.x, s.y], [s.x + s.w, s.y], [s.x, s.y + s.h]]
            : [[s.x, s.y], [s.x + s.w, s.y], [s.x + s.w, s.y + s.h], [s.x, s.y + s.h]];
          out.push({ ...base, type: 'polygon', points: rotate(p, s.rotation, s.x + s.w / 2, s.y + s.h / 2) }); break;
        }
        case 'circle': case 'cylinder3d': case 'cone3d': case 'pyramid3d': case 'prism3d':
          out.push({ ...base, type: 'circle', cx: s.cx, cy: s.cy, r: s.r }); break;
        case 'ellipse': {
          const p = []; for (let i = 0; i < 36; i++) { const a = i / 36 * Math.PI * 2; p.push([s.x + s.rx * Math.cos(a), s.y + s.ry * Math.sin(a)]); }
          out.push({ ...base, type: 'polygon', points: p }); break;
        }
        case 'poly':
          if (s.closed && Array.isArray(s.pts) && s.pts.length > 2) out.push({ ...base, type: 'polygon', points: s.pts.map(p => [s.x + p[0], s.y + p[1]]) });
          break;
        case 'line': out.push({ type: 'line', x1: s.x1, y1: s.y1, x2: s.x2, y2: s.y2 }); break;
      }
    });
    return out;
  }

  function push() {
    if (!send || queued) return; queued = true;
    requestAnimationFrame(() => { queued = false; if (on && send) send(toEntities()); });
  }

  function show(state) {
    on = state; host.style.display = on ? 'block' : 'none';
    btn.textContent = on ? '🌲 Landscape: ON' : '🌲 Landscape: OFF';
    if (on) push();
  }

  function init() {
    const pane = document.getElementById('pane-3d'); if (!pane) { console.warn('cad_landscape: #pane-3d not found'); return; }
    if (getComputedStyle(pane).position === 'static') pane.style.position = 'relative';
    host = document.createElement('div'); host.id = 'landscape-3d'; host.style.cssText = 'position:absolute;inset:0;z-index:5;';
    btn = document.createElement('button'); btn.type = 'button';
    btn.style.cssText = 'position:absolute;top:8px;left:8px;z-index:6;padding:4px 10px;font:12px system-ui,sans-serif;color:#e6efe6;background:rgba(20,30,22,.75);border:1px solid rgba(255,255,255,.25);border-radius:6px;cursor:pointer';
    btn.onclick = () => show(!on);
    pane.append(host, btn); show(on);

    if (O.iframe) {                                   // ---- hosted 3d.html ----
      const u = new URL(O.iframe, location.href); target = u.origin;
      ['unit:unitScale', 'floors:floors', 'floorHeight:floorHeight', 'trees:trees'].forEach(p => { const [k, o] = p.split(':'); u.searchParams.set(k, O[o]); });
      frame = document.createElement('iframe'); frame.src = u.href; frame.title = 'CAD3D landscape';
      frame.style.cssText = 'width:100%;height:100%;border:0;display:block'; host.appendChild(frame);
      addEventListener('message', e => {
        if (e.source !== frame.contentWindow || !e.data || e.data.cad3d !== 'ready') return;
        send = ents => frame.contentWindow.postMessage({ cad3d: 'sync', entities: ents }, target); push();
      });
    } else {                                          // ---- direct ----
      CAD3D.create(host, { unitScale: O.unitScale, floors: O.floors, floorHeight: O.floorHeight, trees: O.trees, size: O.size, origin: [0, 0] })
        .then(v => { send = ents => v.sync(ents); push(); }).catch(e => console.error('cad_landscape:', e));
    }
  }

  const prev = cad.sync3D;                            // chain after cad_pro.js
  cad.sync3D = function () { const r = prev.apply(this, arguments); push(); return r; };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();

  window.CADLandscape = { refresh: push, toggle: () => show(!on) };
})();
