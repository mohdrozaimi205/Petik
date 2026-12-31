// Pengikut gerakan ringan (Lucas-Kanade). Pengesan AI lambat dan jarang; fail ini
// menggerakkan 21 titik setiap tangan pada SETIAP gambar kamera, antara dua kesan AI.
const LEVELS = 4, R = 4, KEEP = 40, STALE = 450;
let fixed = false, lastFix = 0, ring = [], cur = [], cv = null, cx = null;

function pyramid(gray, w, h) {
  const out = [{ d: gray, w, h }];
  for (let l = 1; l < LEVELS; l++) {
    const p = out[l - 1], W = p.w >> 1, H = p.h >> 1, d = new Uint8Array(W * H);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = y * 2 * p.w + x * 2; d[y * W + x] = (p.d[i] + p.d[i + 1] + p.d[i + p.w] + p.d[i + p.w + 1] + 2) >> 2; }
    out.push({ d, w: W, h: H });
  }
  return out;
}
function at(m, x, y) {
  x = x < 0 ? 0 : x > m.w - 1.001 ? m.w - 1.001 : x; y = y < 0 ? 0 : y > m.h - 1.001 ? m.h - 1.001 : y;
  const a = x | 0, b = y | 0, u = x - a, v = y - b, i = b * m.w + a, d = m.d;
  return (d[i] * (1 - u) + d[i + 1] * u) * (1 - v) + (d[i + m.w] * (1 - u) + d[i + m.w + 1] * u) * v;
}
const N = (2 * R + 1) ** 2, T = new Float32Array(N), GX = new Float32Array(N), GY = new Float32Array(N);
function follow(A, B, x, y, gx, gy) {       // anjakan satu titik dari gambar A ke B, bermula dari tekaan gx, gy
  let dx = gx / 2 ** (LEVELS - 1), dy = gy / 2 ** (LEVELS - 1), err = 255;
  for (let l = LEVELS - 1; l >= 0; l--) {
    const a = A[l], b = B[l], s = 2 ** l, px = x / s, py = y / s; let xx = 0, xy = 0, yy = 0, n = 0;
    for (let j = -R; j <= R; j++) for (let i = -R; i <= R; i++, n++) {
      const X = px + i, Y = py + j; T[n] = at(a, X, Y);
      const u = GX[n] = (at(a, X + 1, Y) - at(a, X - 1, Y)) / 2, v = GY[n] = (at(a, X, Y + 1) - at(a, X, Y - 1)) / 2;
      xx += u * u; xy += u * v; yy += v * v;
    }
    const det = xx * yy - xy * xy, eig = (xx + yy - Math.sqrt((xx - yy) ** 2 + 4 * xy * xy)) / 2 / N;
    if (eig > .6) for (let k = 0; k < 6; k++) {
      let bx = 0, by = 0; n = 0; err = 0;
      for (let j = -R; j <= R; j++) for (let i = -R; i <= R; i++, n++) { const e = T[n] - at(b, px + dx + i, py + dy + j); bx += e * GX[n]; by += e * GY[n]; err += Math.abs(e); }
      const ux = (yy * bx - xy * by) / det, uy = (xx * by - xy * bx) / det; dx += ux; dy += uy; err /= N;
      if (ux * ux + uy * uy < .001) break;
    } else if (l === 0) err = 99;
    if (l) { dx *= 2; dy *= 2; }
  }
  return [dx, dy, err];
}
const med = a => { a.sort((p, q) => p - q); return a[a.length >> 1] || 0; };
function step(hand, A, B) {                 // hand: { p: [[x,y]×21], v: [vx,vy] } dalam piksel kecil
  const p = hand.p, size = Math.max(Math.hypot(p[0][0] - p[9][0], p[0][1] - p[9][1]), 8);
  const f = p.map(q => follow(A, B, q[0], q[1], hand.v[0], hand.v[1]));
  const ok = f.map(d => d[2] < 16 && Math.hypot(d[0], d[1]) < size * 1.6);
  const good = f.filter((_, i) => ok[i]);
  let mx, my;
  if (good.length >= 7) { mx = med(good.map(d => d[0])); my = med(good.map(d => d[1])); }
  else { mx = hand.v[0] * .85; my = hand.v[1] * .85; }   // kabur: teruskan gerakan tadi
  // putaran dan skala keseluruhan tangan daripada titik yang sepakat
  let cxx = 0, cyy = 0, n = 0; const near = f.map((d, i) => ok[i] && good.length >= 7 && Math.hypot(d[0] - mx, d[1] - my) < size * .22);
  p.forEach((q, i) => { if (near[i]) { cxx += q[0]; cyy += q[1]; n++; } });
  let a = 0, b = 0, z = 0;
  if (n >= 7) { cxx /= n; cyy /= n; p.forEach((q, i) => { if (!near[i]) return; const X = q[0] - cxx, Y = q[1] - cyy, U = f[i][0] - mx, V = f[i][1] - my; a += X * U + Y * V; b += X * V - Y * U; z += X * X + Y * Y; }); a = z ? Math.max(-.12, Math.min(.12, a / z)) : 0; b = z ? Math.max(-.2, Math.min(.2, b / z)) : 0; }
  const out = p.map((q, i) => {
    const X = q[0] - cxx, Y = q[1] - cyy, gx = n >= 7 ? mx + a * X - b * Y : mx, gy = n >= 7 ? my + b * X + a * Y : my;
    const own = ok[i] && good.length >= 7 && Math.hypot(f[i][0] - gx, f[i][1] - gy) < size * .3 ? .75 : 0;   // jari boleh bergerak sendiri
    return [q[0] + gx + (f[i][0] - gx) * own, q[1] + gy + (f[i][1] - gy) * own];
  });
  // rangka rujukan bergerak tegar; titik tidak boleh lari jauh daripada bentuk tangan sebenar
  const ref = (hand.ref || p).map(q => { const X = q[0] - cxx, Y = q[1] - cyy; return n >= 7 ? [q[0] + mx + a * X - b * Y, q[1] + my + b * X + a * Y] : [q[0] + mx, q[1] + my]; });
  const lim = size * .38;
  out.forEach((q, i) => { const X = q[0] - ref[i][0], Y = q[1] - ref[i][1], d = Math.hypot(X, Y); if (d > lim) { q[0] = ref[i][0] + X * lim / d; q[1] = ref[i][1] + Y * lim / d; } });
  return { p: out, v: [mx, my], ref, t: hand.t };
}
function addFrame(id, t, gray, w, h) {
  const f = { id, t, pyr: pyramid(gray, w, h), w, h }, last = ring[ring.length - 1];
  if (last && (last.w !== w || last.h !== h)) { ring = []; cur = []; }
  else if (last) cur = cur.filter(c => t - c.t < STALE).map(c => step(c, last.pyr, f.pyr));
  ring.push(f); if (ring.length > KEEP) ring.shift();
}
function addDetection(id, hands) {          // AI lihat gambar id (lama); bawa hasilnya ke gambar terkini
  const i = ring.findIndex(f => f.id === id); if (i < 0) { cur = []; return; }
  const { w, h } = ring[i], center = p => p[9];
  let list = hands.map(l => ({ p: l.map(q => [q[0] * w, q[1] * h]), v: [0, 0], t: ring[i].t }));
  list = list.filter((c, k) => !list.slice(0, k).some(o => Math.hypot(center(o.p)[0] - center(c.p)[0], center(o.p)[1] - center(c.p)[1]) < .35 * Math.hypot(c.p[0][0] - c.p[9][0], c.p[0][1] - c.p[9][1])));
  for (const c of list) { const o = cur.slice().sort((a, b) => Math.hypot(center(a.p)[0] - center(c.p)[0], center(a.p)[1] - center(c.p)[1]) - Math.hypot(center(b.p)[0] - center(c.p)[0], center(b.p)[1] - center(c.p)[1]))[0]; if (o) c.v = o.v; }
  const end = ring.length - 1, jump = Math.max(1, Math.ceil((end - i) / 7));   // kejar cepat jika AI sangat lewat
  for (let k = i; k < end;) { const n = Math.min(end, k + jump), m = n - k; list = list.map(c => { const o = step({ ...c, v: [c.v[0] * m, c.v[1] * m] }, ring[k].pyr, ring[n].pyr); o.v = [o.v[0] / m, o.v[1] / m]; return o; }); k = n; }
  cur = list; fixed = true;
}
const SIDE = 330; let buf = null;
async function grayOf(frame) {               // terus baca kecerahan (Y) dari kamera; jauh lebih laju daripada kanvas
  const fw = frame.displayWidth ?? frame.width, fh = frame.displayHeight ?? frame.height;
  if (frame.format && /^(I4|NV12)/.test(frame.format) && frame.visibleRect.width === fw && frame.visibleRect.height === fh) try {
    const need = frame.allocationSize(); if (!buf || buf.length < need) buf = new Uint8Array(need);
    const [{ offset, stride }] = await frame.copyTo(buf), k = Math.max(1, Math.round(Math.max(fw, fh) / SIDE)), w = Math.floor(fw / k), h = Math.floor(fh / k), g = new Uint8Array(w * h), q = k >> 1;
    for (let y = 0, i = 0; y < h; y++) { const a = offset + y * k * stride, b = a + q * stride; for (let x = 0; x < w; x++, i++) { const X = x * k; g[i] = (buf[a + X] + buf[a + X + q] + buf[b + X] + buf[b + X + q] + 2) >> 2; } }
    return { g, w, h };
  } catch (e) { /* guna kanvas */ }
  const k = Math.min(1, SIDE / Math.max(fw, fh)), w = Math.round(fw * k), h = Math.round(fh * k);
  if (!cv || cv.width !== w || cv.height !== h) { cv = new OffscreenCanvas(w, h); cx = cv.getContext('2d', { willReadFrequently: true }); }
  cx.drawImage(frame, 0, 0, w, h); const px = cx.getImageData(0, 0, w, h).data, g = new Uint8Array(w * h);
  for (let i = 0, j = 0; i < g.length; i++, j += 4) g[i] = (px[j] * 77 + px[j + 1] * 150 + px[j + 2] * 29) >> 8;
  return { g, w, h };
}
async function handle(data) {
  if (data.reset) { ring = []; cur = []; return; }
  if (data.hands) { addDetection(data.id, data.hands); return; }
  const { frame, id, t } = data; let r; try { r = await grayOf(frame); } finally { frame.close(); }
  addFrame(id, t, r.g, r.w, r.h);
  const fix = fixed ? Math.min(t - lastFix, 200) : 0; if (fixed) { fixed = false; lastFix = t; }   // tempoh sejak pembetulan AI terakhir
  postMessage({ id, t, fix, hands: cur.map(c => c.p.map(q => [q[0] / r.w, q[1] / r.h])) });
}
let queue = Promise.resolve();
onmessage = ({ data }) => { queue = queue.then(() => handle(data)).catch(e => { console.warn(e); if (data.frame) postMessage({ id: data.id, t: data.t, fix: 0, hands: [] }); }); };
