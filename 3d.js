/*! CAD3D v1.1 - live 2D-to-3D building preview in a nature landscape,
 *  with per-building windows, doors (draggable) and house colour.
 *  Auto-loads three.js (cdnjs) + OrbitControls (jsDelivr) if the page has none.
 *  Usage:  const v = await CAD3D.create('#view');  v.sync(entities);
 */
(function (g) {
'use strict';
const T3 = 'https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js';
const OC = 'https://cdn.jsdelivr.net/npm/three@0.128.0/examples/js/controls/OrbitControls.js';
const load = s => new Promise((ok, no) => { const e = document.createElement('script'); e.src = s; e.onload = ok; e.onerror = () => no(new Error('CAD3D: failed to load ' + s)); document.head.appendChild(e); });
async function ensure() { if (!g.THREE) await load(T3); if (!THREE.OrbitControls) await load(OC); }
const rng = a => () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
const sstep = (a, b, x) => { x = Math.min(1, Math.max(0, (x - a) / (b - a))); return x * x * (3 - 2 * x); };
const PAL = ['#e8dcc8', '#d9c7a5', '#c9d3d8', '#e3b8a0', '#f0ebe0', '#b8c4a8'];
const hash = s => { let h = 0; for (const c of String(s)) h = h * 31 + c.charCodeAt(0) | 0; return Math.abs(h); };
const xy = q => Array.isArray(q) ? [+q[0], +q[1]] : [+q.x, +q.y];
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const clone = o => JSON.parse(JSON.stringify(o));
const WIN = { w: 1.4, h: 1.3, y: 1.7 }, DOOR = { w: 1.1, h: 2.1 };   // metres

function norm(p) { const a = p.map(xy); if (a.length > 2 && dist(a[0], a[a.length - 1]) < 1e-9) a.pop(); return a; }

function chain(segs, tol) {            // joins loose LINE entities into closed loops
  const out = [], S = segs.slice();
  while (S.length) {
    const s = S.pop(), pts = [s.a, s.b]; let grew = true;
    while (grew) {
      grew = false;
      for (let i = 0; i < S.length; i++) {
        const q = S[i], e = pts[pts.length - 1];
        if (dist(q.a, e) <= tol) { pts.push(q.b); S.splice(i, 1); grew = true; break; }
        if (dist(q.b, e) <= tol) { pts.push(q.a); S.splice(i, 1); grew = true; break; }
      }
    }
    if (pts.length > 3 && dist(pts[0], pts[pts.length - 1]) <= tol) { pts.pop(); out.push(pts); }
  }
  return out;
}

function toPolys(list, tol) {
  const out = [], segs = [];
  (list || []).forEach((e, i) => {
    const id = e.id != null ? String(e.id) : 'e' + i, t = String(e.type || 'polyline').toLowerCase();
    const op = { height: e.height, floors: e.floors, color: e.color, house: e.house };
    if (t === 'line') { segs.push({ a: [+e.x1, +e.y1], b: [+e.x2, +e.y2] }); return; }
    let p = null;
    if (t === 'rect' || t === 'rectangle') {
      const x1 = e.x1 ?? e.x, y1 = e.y1 ?? e.y, x2 = e.x2 ?? (x1 + e.w), y2 = e.y2 ?? (y1 + e.h);
      p = [[x1, y1], [x2, y1], [x2, y2], [x1, y2]];
    } else if (t === 'circle') {
      p = []; for (let k = 0; k < 36; k++) { const a = k / 36 * Math.PI * 2; p.push([e.cx + e.r * Math.cos(a), e.cy + e.r * Math.sin(a)]); }
    } else if (e.points) {
      const raw = e.points.map(xy);
      const closed = e.closed || t === 'polygon' || (raw.length > 2 && dist(raw[0], raw[raw.length - 1]) < 1e-9);
      if (closed) p = norm(raw);
    }
    if (p && p.length >= 3) out.push({ id, pts: p, opts: op });
  });
  chain(segs, tol).forEach(p => out.push({ id: 'ln' + p[0].map(Math.round).join('_'), pts: p, opts: {} }));
  return out;
}

class Viewer {
  constructor(el, o) {
    this.el = el;
    this.o = Object.assign({ unitScale: 1, floorHeight: 3, floors: 3, trees: 700, size: 400, seed: 7, sky: 0xa9d4f2, shadows: true, autoFocus: true, lineTolerance: 0.01,
      origin: null, trustedSource: null, windows: 4, doors: 1, onSelect: null, onBegin: null, onChange: null }, o || {});
    this.items = new Map(); this.cfgs = new Map(); this.sel = null; this.origin = null; this.flat = 40; this._focused = false;
    this._pick = []; this._pickDirty = true; this.ray = new THREE.Raycaster(); this.ndc = new THREE.Vector2();
    this.g1 = new THREE.BoxGeometry(1, 1, 1); this.g2 = new THREE.PlaneGeometry(1, 1); this.g3 = new THREE.SphereGeometry(1, 10, 8);
    this.m = {
      frame: new THREE.MeshStandardMaterial({ color: 0xf3f1ea, roughness: .7 }),
      glass: new THREE.MeshStandardMaterial({ color: 0x8fc4e8, roughness: .1, metalness: .4, emissive: 0x16324a }),
      door: new THREE.MeshStandardMaterial({ color: 0x6b4328, roughness: .8 }),
      knob: new THREE.MeshStandardMaterial({ color: 0xd4af37, metalness: .8, roughness: .3 })
    };
    const O = this.o, r = this.renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    r.setPixelRatio(Math.min(devicePixelRatio || 1, 2)); r.shadowMap.enabled = O.shadows; r.shadowMap.type = THREE.PCFSoftShadowMap;
    if (getComputedStyle(el).position === 'static') el.style.position = 'relative';
    r.domElement.style.cssText = 'display:block;width:100%;height:100%'; el.appendChild(r.domElement);
    this._bindPointer(r.domElement);                       // must be registered BEFORE OrbitControls
    const s = this.scene = new THREE.Scene(); s.background = new THREE.Color(O.sky); s.fog = new THREE.Fog(O.sky, O.size * .5, O.size * 1.5);
    this.cam = new THREE.PerspectiveCamera(45, 1, .5, O.size * 4); this.cam.position.set(60, 45, 60); this.cam.up.set(0, 1, 0); /* host apps may set DefaultUp to Z */
    const c = this.controls = new THREE.OrbitControls(this.cam, r.domElement);
    c.enableDamping = true; c.maxPolarAngle = Math.PI / 2.02; c.maxDistance = O.size * 1.1;
    const hl = new THREE.HemisphereLight(0xdcefff, 0x4a6b3a, .8); hl.position.set(0, 1, 0); s.add(hl);
    const d = this.sun = new THREE.DirectionalLight(0xfff1d6, .95); d.castShadow = O.shadows; d.shadow.mapSize.set(2048, 2048); d.shadow.bias = -.0005; d.shadow.camera.up.set(0, 1, 0);
    s.add(d, d.target);
    this.bg = new THREE.Group(); s.add(this.bg); this.bld = new THREE.Group(); s.add(this.bld);
    this._terrain(); this._treesInit(); this._light();
    this._ro = new ResizeObserver(() => this.resize()); this._ro.observe(el); this.resize();
    const loop = () => { this._raf = requestAnimationFrame(loop); c.update(); r.render(s, this.cam); }; loop();
  }
  /* ---------- landscape ---------- */
  _h(x, z) {
    const n = Math.sin(x * .021) * Math.cos(z * .026) * .5 + Math.sin(x * .05 + z * .031) * .3 + Math.sin(z * .09 - x * .043) * .2;
    return (n * .5 + .5) * 38 * sstep(this.flat, this.flat + this.o.size * .55, Math.hypot(x, z));
  }
  _terrain() {
    const S = this.o.size, N = 120;
    if (!this.tg) {
      const g = this.tg = new THREE.PlaneGeometry(S * 2, S * 2, N, N); g.rotateX(-Math.PI / 2);
      g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 3), 3));
      const m = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ vertexColors: true })); m.receiveShadow = true; this.bg.add(m);
    }
    const p = this.tg.attributes.position, col = this.tg.attributes.color;
    const a = new THREE.Color(0x77b255), b = new THREE.Color(0x3f7d3a), k = new THREE.Color(0x8d8a80), t = new THREE.Color();
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), z = p.getZ(i), h = this._h(x, z); p.setY(i, h);
      t.copy(a).lerp(b, .5 + .5 * Math.sin(x * .13) * Math.cos(z * .11)).lerp(k, sstep(20, 34, h)); col.setXYZ(i, t.r, t.g, t.b);
    }
    p.needsUpdate = true; col.needsUpdate = true; this.tg.computeVertexNormals();
  }
  _treesInit() {
    const R = rng(this.o.seed), S = this.o.size * .92, n = this.o.trees; this.cand = [];
    for (let i = 0; i < n; i++) this.cand.push({ x: (R() * 2 - 1) * S, z: (R() * 2 - 1) * S, s: .7 + R() * .9, t: R() < .55 ? 0 : 1, r: R() * 6.28, k: R(), keep: R() });
    const mk = (g, c) => { const m = new THREE.InstancedMesh(g, new THREE.MeshStandardMaterial({ color: c, flatShading: true, roughness: 1 }), n); m.castShadow = true; m.count = 0; m.frustumCulled = false; this.bg.add(m); return m; };
    this.tm = mk(new THREE.CylinderGeometry(.25, .4, 3, 6).translate(0, 1.5, 0), 0x6b4a2f);
    this.pm = mk(new THREE.ConeGeometry(2.2, 7, 8).translate(0, 5.5, 0), 0xffffff);
    this.rm = mk(new THREE.IcosahedronGeometry(2.6, 1).scale(1, 1.15, 1).translate(0, 5, 0), 0xffffff);
  }
  _plant() {
    const boxes = [...this.items.values()].map(i => i.box), m = new THREE.Matrix4(), q = new THREE.Quaternion(), P = new THREE.Vector3(), Sc = new THREE.Vector3(), Y = new THREE.Vector3(0, 1, 0), c = new THREE.Color();
    let tn = 0, pn = 0, rn = 0;
    for (const t of this.cand) {
      if (Math.hypot(t.x, t.z) < this.flat && t.keep > .3) continue;
      if (boxes.some(b => t.x > b[0] - 5 && t.x < b[2] + 5 && t.z > b[1] - 5 && t.z < b[3] + 5)) continue;
      P.set(t.x, this._h(t.x, t.z) - .2, t.z); q.setFromAxisAngle(Y, t.r); Sc.set(t.s, t.s * (.9 + t.k * .4), t.s); m.compose(P, q, Sc);
      this.tm.setMatrixAt(tn++, m);
      if (t.t === 0) { this.pm.setMatrixAt(pn, m); c.setHSL(.33 + t.k * .06, .5, .18 + t.k * .1); this.pm.setColorAt(pn++, c); }
      else { this.rm.setMatrixAt(rn, m); c.setHSL(.22 + t.k * .12, .5, .28 + t.k * .12); this.rm.setColorAt(rn++, c); }
    }
    [[this.tm, tn], [this.pm, pn], [this.rm, rn]].forEach(([a, k]) => { a.count = k; a.instanceMatrix.needsUpdate = true; if (a.instanceColor) a.instanceColor.needsUpdate = true; });
  }
  _light() {
    const e = this.flat + 30, d = this.sun, sc = d.shadow.camera;
    d.position.set(e * .8, e * 1.3, e * .5); d.target.position.set(0, 0, 0);
    sc.left = sc.bottom = -e; sc.right = sc.top = e; sc.near = 1; sc.far = e * 4; sc.updateProjectionMatrix();
  }
  /* ---------- openings (windows / doors) ---------- */
  _pt(it, s) {                                   // point on the perimeter at distance s (metres)
    s = ((s % it.L) + it.L) % it.L; let i = 0; while (i < it.len.length - 1 && it.cum[i + 1] <= s) i++;
    const a = it.P[i], b = it.P[(i + 1) % it.P.length], t = it.len[i] ? (s - it.cum[i]) / it.len[i] : 0;
    return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  }
  _pos(it, o) {                                  // world position + facing of an opening {k,u,l}
    const half = (o.k === 'd' ? DOOR.w : WIN.w) / 2, s = (((o.u % 1) + 1) % 1) * it.L;
    let i = 0; while (i < it.len.length - 1 && it.cum[i + 1] <= s) i++;
    const len = it.len[i], a = it.P[i], b = it.P[(i + 1) % it.P.length];
    const y = o.k === 'd' ? DOOR.h / 2 : o.l * this.o.floorHeight + WIN.y;
    if (len >= 2 * half + .2) {                  // straight wall: keep the opening inside the wall
      const loc = Math.min(len - half - .1, Math.max(half + .1, s - it.cum[i])), t = loc / len;
      return { x: a[0] + (b[0] - a[0]) * t, y, z: a[1] + (b[1] - a[1]) * t, ry: it.ang[i] };
    }
    const A = this._pt(it, s - half), B = this._pt(it, s + half), C = this._pt(it, s);   // curved / short edges
    const tx = B[0] - A[0], tz = B[1] - A[1], tl = Math.hypot(tx, tz) || 1;
    return { x: C[0], y, z: C[1], ry: Math.atan2(it.sgn * tz / tl, -it.sgn * tx / tl) };
  }
  _bestSlot(it, kind) {                          // free spot farthest from existing openings
    const ex = it.cfg.items.map(o => ({ o, p: this._pos(it, o) }));
    const w = kind === 'd' ? DOOR.w : WIN.w, cnt = Math.max(1, Math.floor(it.L / (w + .9)));
    let li = 0; it.len.forEach((l, i) => { if (l > it.len[li]) li = i; });
    const u0 = (it.cum[li] + it.len[li] / 2) / it.L;
    let best = null, bs = -1;
    for (let l = 0; l < (kind === 'd' ? 1 : it.levels); l++) for (let j = 0; j < cnt; j++) {
      const o = { k: kind, u: +(((u0 + j / cnt) % 1).toFixed(4)), l }, p = this._pos(it, o); let min = Infinity, bad = false;
      for (const e of ex) {
        const wo = e.o.k === 'd' ? DOOR.w : WIN.w, d = Math.hypot(p.x - e.p.x, p.y - e.p.y, p.z - e.p.z);
        if (d < (w + wo) / 2 + .25) { bad = true; break; } if (d < min) min = d;
      }
      if (bad) continue; const sc = min === Infinity ? 1e9 - j : min; if (sc > bs) { bs = sc; best = o; }
    }
    return best;
  }
  _fill(it, kind, n) {
    const items = it.cfg.items; let cur = items.filter(x => x.k === kind);
    while (cur.length > n) { const last = cur.pop(); items.splice(items.indexOf(last), 1); }
    while (cur.length < n) { const s = this._bestSlot(it, kind); if (!s) break; items.push(s); cur.push(s); }
  }
  _mk(o) {
    const g = new THREE.Group(), m = this.m;
    const add = (geo, mat, sx, sy, sz, x, y, z) => { const q = new THREE.Mesh(geo, mat); q.scale.set(sx, sy, sz); q.position.set(x, y, z); g.add(q); };
    if (o.k === 'w') {
      const W = WIN.w, H = WIN.h;
      add(this.g1, m.frame, W, H, .14, 0, 0, 0); add(this.g2, m.glass, W - .22, H - .22, 1, 0, 0, .075);
      add(this.g1, m.frame, .06, H - .2, .04, 0, 0, .09); add(this.g1, m.frame, W - .2, .06, .04, 0, 0, .09);
      add(this.g1, m.frame, W + .3, .08, .3, 0, -H / 2 - .04, .1);
    } else {
      const W = DOOR.w, H = DOOR.h;
      add(this.g1, m.door, W, H, .16, 0, 0, 0); add(this.g1, m.frame, W + .2, .1, .2, 0, H / 2 + .05, .05); add(this.g3, m.knob, .06, .06, .06, W * .32, -.05, .11);
    }
    return g;
  }
  _place(it, o, g) { const p = this._pos(it, o); g.position.set(p.x, p.y, p.z); g.rotation.y = p.ry; }
  _openings(it) {
    while (it.holder.children.length) it.holder.remove(it.holder.children[0]);
    it.cfg.items.forEach(o => { const g = this._mk(o); g.userData = { op: o, it }; it.holder.add(g); this._place(it, o, g); });
    this._pickDirty = true;
  }
  _opList() { if (this._pickDirty) { this._pick = []; this.items.forEach(i => this._pick.push(...i.holder.children)); this._pickDirty = false; } return this._pick; }
  _moveTo(it, o, pt) {                           // drag: nearest perimeter point (+ floor level for windows)
    let bd = 1e9, bs = 0;
    for (let i = 0; i < it.P.length; i++) {
      const a = it.P[i], b = it.P[(i + 1) % it.P.length], dx = b[0] - a[0], dz = b[1] - a[1], l2 = dx * dx + dz * dz || 1;
      const t = Math.max(0, Math.min(1, ((pt.x - a[0]) * dx + (pt.z - a[1]) * dz) / l2)), d = Math.hypot(pt.x - (a[0] + dx * t), pt.z - (a[1] + dz * t));
      if (d < bd) { bd = d; bs = it.cum[i] + t * it.len[i]; }
    }
    o.u = +(bs / it.L).toFixed(4);
    if (o.k === 'w') o.l = Math.max(0, Math.min(it.levels - 1, Math.round((pt.y - WIN.y) / this.o.floorHeight)));
    const g = it.holder.children[it.cfg.items.indexOf(o)]; if (g) this._place(it, o, g);
  }
  _begin(id) { if (this.o.onBegin) this.o.onBegin(id); }
  _notify(it) { it.cfg.init = true; this.cfgs.set(it.id, it.cfg); if (this.o.onChange) this.o.onChange(it.id, clone(it.cfg)); }
  _bindPointer(el) {
    let down = null, drag = null;
    const aim = e => { const r = el.getBoundingClientRect(); this.ndc.set((e.clientX - r.left) / r.width * 2 - 1, -((e.clientY - r.top) / r.height * 2 - 1)); this.ray.setFromCamera(this.ndc, this.cam); };
    const hitOp = e => { aim(e); const h = this.ray.intersectObjects(this._opList(), true)[0]; if (!h) return null; let o = h.object; while (o && !o.userData.op) o = o.parent; return o ? o.userData : null; };
    el.addEventListener('pointerdown', e => {
      if (e.button !== 0) return; down = { x: e.clientX, y: e.clientY };
      const u = hitOp(e);
      if (u) { drag = { u, moved: false }; this.controls.enabled = false; this.select(u.it.id); try { el.setPointerCapture(e.pointerId); } catch (_) {} el.style.cursor = 'grabbing'; }
    });
    el.addEventListener('pointermove', e => {
      if (drag) {
        aim(e); const it = drag.u.it, hit = this.ray.intersectObject(it.mesh, false).find(x => x.face && x.face.materialIndex === 1);
        if (hit) { if (!drag.moved) { drag.moved = true; this._begin(it.id); } this._moveTo(it, drag.u.op, hit.point); }
      } else if (!e.buttons) el.style.cursor = hitOp(e) ? 'grab' : '';
    });
    el.addEventListener('pointerup', e => {
      if (drag) {
        this.controls.enabled = true; el.style.cursor = ''; if (drag.moved) this._notify(drag.u.it);
        drag = null; down = null; try { el.releasePointerCapture(e.pointerId); } catch (_) {} return;
      }
      if (down && e.button === 0 && Math.hypot(e.clientX - down.x, e.clientY - down.y) < 5) {
        aim(e); const h = this.ray.intersectObjects([...this.items.values()].map(i => i.mesh), false)[0]; this.select(h ? h.object.userData.id : null);
      }
      down = null;
    });
  }
  /* ---------- buildings ---------- */
  _setOrigin(polys) {
    if (this.o.origin) { this.origin = this.o.origin.slice(); return; }
    let a = 1e30, b = 1e30, c = -1e30, d = -1e30;
    polys.forEach(p => p.pts.forEach(q => { a = Math.min(a, q[0]); b = Math.min(b, q[1]); c = Math.max(c, q[0]); d = Math.max(d, q[1]); }));
    this.origin = [(a + c) / 2, (b + d) / 2];
  }
  _build(id, pts, opts) {
    const O = this.o, k = O.unitScale, [ox, oy] = this.origin, fh = O.floorHeight;
    const sh = new THREE.Shape(pts.map(p => new THREE.Vector2((p[0] - ox) * k, (p[1] - oy) * k)));
    const P = pts.map(p => [(p[0] - ox) * k, -(p[1] - oy) * k]), n = P.length, len = [], cum = [0], ang = []; let area = 0;
    for (let i = 0; i < n; i++) { const a = P[i], b = P[(i + 1) % n]; len.push(Math.hypot(b[0] - a[0], b[1] - a[1])); cum.push(cum[i] + len[i]); area += a[0] * b[1] - b[0] * a[1]; }
    const sgn = area > 0 ? 1 : -1;
    for (let i = 0; i < n; i++) { const b = P[(i + 1) % n], a = P[i], l = len[i] || 1; ang.push(Math.atan2(sgn * (b[1] - a[1]) / l, -sgn * (b[0] - a[0]) / l)); }
    const fl = opts.floors || O.floors, H = opts.height || fl * fh, levels = Math.max(1, Math.floor(H / fh + .01));
    const geo = new THREE.ExtrudeGeometry(sh, { depth: H + fh, bevelEnabled: false }); geo.rotateX(-Math.PI / 2); geo.translate(0, -fh, 0);
    let cfg = opts.house ? clone(opts.house) : (this.cfgs.get(id) ? clone(this.cfgs.get(id)) : { color: null, init: false, items: [] });
    cfg.items = cfg.items || [];
    const color = cfg.color || opts.color || PAL[hash(id) % PAL.length];
    const wallMat = new THREE.MeshLambertMaterial({ color }), roofMat = new THREE.MeshLambertMaterial({ color: new THREE.Color(color).multiplyScalar(.55) });
    const mesh = new THREE.Mesh(geo, [roofMat, wallMat]); mesh.castShadow = mesh.receiveShadow = true; mesh.userData = { id };
    const outline = new THREE.LineSegments(new THREE.EdgesGeometry(geo, 25), new THREE.LineBasicMaterial({ color: 0xffc94d })); outline.visible = id === this.sel; mesh.add(outline);
    const holder = new THREE.Group(), grp = new THREE.Group(); grp.add(mesh, holder); this.bld.add(grp);
    let a = 1e30, b = 1e30, c = -1e30, d = -1e30; P.forEach(p => { a = Math.min(a, p[0]); c = Math.max(c, p[0]); b = Math.min(b, p[1]); d = Math.max(d, p[1]); });
    const it = { id, grp, mesh, outline, holder, wallMat, roofMat, cfg, P, len, cum, L: cum[n] || 1, ang, sgn, levels, box: [a, b, c, d] };
    it.cfg.items = it.cfg.items.filter(o => o.l < (o.k === 'd' ? 1 : levels));
    let fresh = false;
    if (!cfg.init) { this._fill(it, 'd', O.doors); this._fill(it, 'w', O.windows); fresh = true; }
    this._openings(it); if (fresh) this._notify(it); else this.cfgs.set(id, it.cfg);
    return it;
  }
  _drop(id) {
    const i = this.items.get(id); if (!i) return; this.bld.remove(i.grp);
    i.mesh.geometry.dispose(); i.outline.geometry.dispose(); i.outline.material.dispose(); i.wallMat.dispose(); i.roofMat.dispose();
    this.items.delete(id); this._pickDirty = true;
  }
  _sig(p) { return JSON.stringify([p.pts, p.opts]); }
  _after() {
    let R = 0; this.items.forEach(i => { const b = i.box; R = Math.max(R, Math.hypot(b[0], b[1]), Math.hypot(b[2], b[3]), Math.hypot(b[0], b[3]), Math.hypot(b[2], b[1])); });
    const f = Math.max(40, R * 1.25 + 25);
    if (Math.abs(f - this.flat) > 1) { this.flat = f; this._terrain(); this._light(); }
    this._plant();
    if (this.sel && !this.items.has(this.sel)) { this.sel = null; if (this.o.onSelect) this.o.onSelect(null); }
    if (this.o.autoFocus && !this._focused && this.items.size) this.focus();
  }
  /* ---------- public API ---------- */
  add(id, points, opts = {}) {
    const pts = norm(points); if (pts.length < 3) return this;
    if (!this.origin) this._setOrigin([{ pts }]);
    this._drop(id); const it = this._build(id, pts, opts); it.sig = this._sig({ pts, opts }); this.items.set(id, it); this._after(); return this;
  }
  remove(id) { this._drop(id); this.cfgs.delete(id); this._after(); return this; }
  clear() { [...this.items.keys()].forEach(i => this._drop(i)); this.cfgs.clear(); this.origin = null; this._focused = false; this._after(); return this; }
  /** Pass ALL current CAD entities; only changed ones are rebuilt. */
  sync(entities) {
    const polys = toPolys(entities, this.o.lineTolerance), keep = new Set(polys.map(p => p.id));
    [...this.items.keys()].forEach(i => { if (!keep.has(i)) { this._drop(i); this.cfgs.delete(i); } });
    if (!this.origin && polys.length) this._setOrigin(polys);
    polys.forEach(p => {
      const sig = this._sig(p), ex = this.items.get(p.id); if (ex && ex.sig === sig) return;
      this._drop(p.id); const it = this._build(p.id, p.pts, p.opts); it.sig = sig; this.items.set(p.id, it);
    });
    this._after(); return this;
  }
  select(id, silent) {
    if (id != null && !this.items.has(id)) id = null; if (id === this.sel) return this;
    this.items.forEach((i, k) => { i.outline.visible = k === id; }); this.sel = id;
    if (!silent && this.o.onSelect) this.o.onSelect(id); return this;
  }
  info(id = this.sel) {
    const it = this.items.get(id); if (!it) return null; const n = k => it.cfg.items.filter(o => o.k === k).length;
    return { id, windows: n('w'), doors: n('d'), levels: it.levels, color: '#' + it.wallMat.color.getHexString() };
  }
  setCount(kind, n, id = this.sel) {
    const it = this.items.get(id); if (!it) return this; kind = String(kind)[0] === 'd' ? 'd' : 'w';
    n = Math.max(0, Math.min(kind === 'd' ? 12 : 80, n | 0)); this._begin(id); this._fill(it, kind, n); this._openings(it); this._notify(it); return this;
  }
  setColor(hex, id = this.sel) {
    const it = this.items.get(id); if (!it) return this; this._begin(id); it.cfg.color = hex;
    it.wallMat.color.set(hex); it.roofMat.color.set(hex).multiplyScalar(.55); this._notify(it); return this;
  }
  resetLayout(id = this.sel) {
    const it = this.items.get(id); if (!it) return this; const f = this.info(id); this._begin(id); it.cfg.items = [];
    this._fill(it, 'd', f.doors); this._fill(it, 'w', f.windows); this._openings(it); this._notify(it); return this;
  }
  focus() {
    if (!this.items.size) return this; let a = 1e30, b = 1e30, c = -1e30, d = -1e30;
    this.items.forEach(i => { a = Math.min(a, i.box[0]); b = Math.min(b, i.box[1]); c = Math.max(c, i.box[2]); d = Math.max(d, i.box[3]); });
    const cx = (a + c) / 2, cz = (b + d) / 2, r = Math.max(20, Math.hypot(c - a, d - b) * .9);
    this.controls.target.set(cx, 0, cz); this.cam.position.set(cx + r * 1.1, r * .8, cz + r * 1.1); this._focused = true; return this;
  }
  resize() { const w = this.el.clientWidth || 800, h = this.el.clientHeight || 500; this.renderer.setSize(w, h, false); this.cam.aspect = w / h; this.cam.updateProjectionMatrix(); }
  screenshot() { this.renderer.render(this.scene, this.cam); return this.renderer.domElement.toDataURL('image/png'); }
  listen() {
    this._ml = ev => {
      if (this.o.trustedSource && ev.source !== this.o.trustedSource) return;
      const d = ev.data; if (!d || !d.cad3d) return; const a = d.cad3d;
      if (a === 'sync') this.sync(d.entities); else if (a === 'add') this.add(d.id, d.points, d.opts); else if (a === 'remove') this.remove(d.id); else if (a === 'clear') this.clear(); else if (a === 'focus') this.focus();
    };
    this._ce = ev => this.sync(ev.detail.entities);
    addEventListener('message', this._ml); addEventListener('cad3d:sync', this._ce); return this;
  }
  dispose() { cancelAnimationFrame(this._raf); this._ro.disconnect(); removeEventListener('message', this._ml); removeEventListener('cad3d:sync', this._ce); this.renderer.dispose(); this.renderer.domElement.remove(); }
}

g.CAD3D = {
  version: '1.1.0', _Viewer: Viewer,
  create: async (el, opts) => { if (typeof el === 'string') el = document.querySelector(el); await ensure(); const v = new Viewer(el, opts); v.listen(); return v; }
};
})(window);

/* ================= Hosted page mode (3d.html) =================
 * Runs only when 3d.html is open. Receives CAD shapes from the parent page via postMessage.
 * URL options: ?unit=0.1&floors=3&floorHeight=3&trees=700
 */
(function () {
  const root = document.getElementById('cad3d-app'); if (!root) return;
  const q = new URLSearchParams(location.search), num = (k, d) => (q.has(k) && isFinite(+q.get(k))) ? +q.get(k) : d;
  const embedded = window.parent !== window, st = document.getElementById('c3-status');
  CAD3D.create('#cad3d-view', {
    unitScale: num('unit', 0.1), floors: num('floors', 3), floorHeight: num('floorHeight', 3), trees: num('trees', 700),
    origin: [0, 0], trustedSource: embedded ? window.parent : null
  }).then(v => {
    window.viewer = v;
    const sync = v.sync.bind(v);
    v.sync = e => { sync(e); const n = v.items.size; st.textContent = n + (n === 1 ? ' building' : ' buildings'); return v; };
    document.getElementById('c3-focus').onclick = () => v.focus();
    document.getElementById('c3-full').onclick = () => { document.fullscreenElement ? document.exitFullscreen() : root.requestFullscreen && root.requestFullscreen(); };
    document.getElementById('c3-shot').onclick = () => { const a = document.createElement('a'); a.href = v.screenshot(); a.download = 'cad3d-preview.png'; a.click(); };
    if (embedded) { st.textContent = 'Waiting for CAD…'; parent.postMessage({ cad3d: 'ready' }, '*'); }
    else { st.textContent = 'Demo mode'; v.sync([{ id: 'a', type: 'rect', x1: -140, y1: -60, x2: 20, y2: 60, floors: 4 }, { id: 'b', type: 'circle', cx: 120, cy: 0, r: 40, floors: 3 }]); }
  }).catch(e => { st.textContent = 'Failed to start 3D: ' + e.message; });
})();
