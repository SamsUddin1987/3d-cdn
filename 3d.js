/*! CAD3D v1.0 - live 2D-to-3D building preview in a nature landscape.
 *  Auto-loads three.js (cdnjs) + OrbitControls (jsDelivr). No other setup needed.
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
    const op = { height: e.height, floors: e.floors, color: e.color };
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
    this.o = Object.assign({ unitScale: 1, floorHeight: 3, floors: 3, trees: 700, size: 400, seed: 7, sky: 0xa9d4f2, shadows: true, autoFocus: true, lineTolerance: 0.01, origin: null, trustedSource: null }, o || {});
    this.items = new Map(); this.origin = null; this.flat = 40; this._tc = {}; this._focused = false;
    const O = this.o, r = this.renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    r.setPixelRatio(Math.min(devicePixelRatio || 1, 2)); r.shadowMap.enabled = O.shadows; r.shadowMap.type = THREE.PCFSoftShadowMap;
    if (getComputedStyle(el).position === 'static') el.style.position = 'relative';
    r.domElement.style.cssText = 'display:block;width:100%;height:100%'; el.appendChild(r.domElement);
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
  /* ---------- buildings ---------- */
  _tex(color) {
    if (this._tc[color]) return this._tc[color];
    const cv = document.createElement('canvas'); cv.width = cv.height = 64; const x = cv.getContext('2d');
    x.fillStyle = color; x.fillRect(0, 0, 64, 64);
    x.fillStyle = '#3b5a78'; x.fillRect(14, 14, 36, 34); x.fillStyle = '#9cc3e3'; x.fillRect(31, 14, 2, 34); x.fillRect(14, 30, 36, 2);
    x.fillStyle = 'rgba(0,0,0,.2)'; x.fillRect(0, 0, 64, 3); x.fillRect(0, 61, 64, 3);
    const t = new THREE.CanvasTexture(cv); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(1 / 3, 1 / this.o.floorHeight); t.anisotropy = 4;
    return this._tc[color] = t;
  }
  _setOrigin(polys) {
    if (this.o.origin) { this.origin = this.o.origin.slice(); return; }
    let a = 1e30, b = 1e30, c = -1e30, d = -1e30;
    polys.forEach(p => p.pts.forEach(q => { a = Math.min(a, q[0]); b = Math.min(b, q[1]); c = Math.max(c, q[0]); d = Math.max(d, q[1]); }));
    this.origin = [(a + c) / 2, (b + d) / 2];
  }
  _build(id, pts, opts) {
    const O = this.o, k = O.unitScale, [ox, oy] = this.origin;
    const sh = new THREE.Shape(pts.map(p => new THREE.Vector2((p[0] - ox) * k, (p[1] - oy) * k)));
    const fl = opts.floors || O.floors, H = opts.height || fl * O.floorHeight;
    const g = new THREE.ExtrudeGeometry(sh, { depth: H + O.floorHeight, bevelEnabled: false }); g.rotateX(-Math.PI / 2); g.translate(0, -O.floorHeight, 0);
    const color = opts.color || PAL[hash(id) % PAL.length];
    const mesh = new THREE.Mesh(g, [new THREE.MeshLambertMaterial({ color: 0x7d8288 }), new THREE.MeshLambertMaterial({ map: this._tex(color) })]);
    mesh.castShadow = mesh.receiveShadow = true; this.bld.add(mesh);
    let a = 1e30, b = 1e30, c = -1e30, d = -1e30;
    pts.forEach(p => { const x = (p[0] - ox) * k, z = -(p[1] - oy) * k; a = Math.min(a, x); c = Math.max(c, x); b = Math.min(b, z); d = Math.max(d, z); });
    return { mesh, box: [a, b, c, d], sig: JSON.stringify([pts, opts]) };
  }
  _drop(id) { const i = this.items.get(id); if (!i) return; this.bld.remove(i.mesh); i.mesh.geometry.dispose(); i.mesh.material.forEach(m => m.dispose()); this.items.delete(id); }
  _after() {
    let R = 0; this.items.forEach(i => { const b = i.box; R = Math.max(R, Math.hypot(b[0], b[1]), Math.hypot(b[2], b[3]), Math.hypot(b[0], b[3]), Math.hypot(b[2], b[1])); });
    const f = Math.max(40, R * 1.25 + 25);
    if (Math.abs(f - this.flat) > 1) { this.flat = f; this._terrain(); this._light(); }
    this._plant();
    if (this.o.autoFocus && !this._focused && this.items.size) this.focus();
  }
  /* ---------- public API ---------- */
  add(id, points, opts = {}) {
    const pts = norm(points); if (pts.length < 3) return this;
    if (!this.origin) this._setOrigin([{ pts }]);
    this._drop(id); this.items.set(id, this._build(id, pts, opts)); this._after(); return this;
  }
  remove(id) { this._drop(id); this._after(); return this; }
  clear() { [...this.items.keys()].forEach(i => this._drop(i)); this.origin = null; this._focused = false; this._after(); return this; }
  /** Pass ALL current CAD entities; only changed ones are rebuilt. */
  sync(entities) {
    const polys = toPolys(entities, this.o.lineTolerance), keep = new Set(polys.map(p => p.id));
    [...this.items.keys()].forEach(i => { if (!keep.has(i)) this._drop(i); });
    if (!this.origin && polys.length) this._setOrigin(polys);
    polys.forEach(p => { const sig = JSON.stringify([p.pts, p.opts]), ex = this.items.get(p.id); if (ex && ex.sig === sig) return; this._drop(p.id); this.items.set(p.id, this._build(p.id, p.pts, p.opts)); });
    this._after(); return this;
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
  version: '1.0.0',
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
