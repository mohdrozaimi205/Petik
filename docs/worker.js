// Penjejak tangan di latar belakang, supaya lukisan dan bunyi tidak tersekat.
let last = 0;
async function start({ bundle, loader, wasm, model }) {
  const api = await import(bundle), res = await fetch(model);
  if (!res.ok) throw new Error('model ' + res.status);
  const bytes = new Uint8Array(await res.arrayBuffer());
  const make = d => api.HandLandmarker.createFromOptions({ wasmLoaderPath: loader, wasmBinaryPath: wasm }, { baseOptions: { modelAssetBuffer: bytes.slice(), delegate: d }, runningMode: 'VIDEO', numHands: 2, minHandDetectionConfidence: .4, minHandPresenceConfidence: .4, minTrackingConfidence: .4 });
  const blank = new OffscreenCanvas(360, 640); blank.getContext('2d').fillRect(0, 0, 360, 640);
  for (const d of ['CPU', 'GPU']) try { const m = await make(d); for (let i = 0; i < 2; i++) m.detectForVideo(blank, last += 1);
    const t = performance.now(); for (let i = 0; i < 3; i++) m.detectForVideo(blank, last += 1);
    engines.push({ name: d, m, n: 0, run: { 1: [], 2: [] }, base: performance.now() - t }); } catch (e) { console.warn(d, e); }
  if (!engines.length) throw new Error('tiada enjin');
  if (engines.length > 1) { const best = Math.min(...engines.map(e => e.base)); engines = engines.filter(e => e.base < best * 2.2 || (e.m.close(), false)); }   // jauh lebih perlahan: tak perlu dicuba
  use = engines[0]; postMessage({ ready: use.name });
}
// Pertandingan sebenar: kedua-dua enjin bergilir pada tangan pengguna, yang lebih laju dikekalkan.
let engines = [], use = null;
const median = a => [...a].sort((p, q) => p - q)[a.length >> 1];
function race(hands, ms) {
  if (engines.length < 2 || !hands) return;
  if (++use.n > 3) use.run[hands].push(ms);          // tiga gambar pertama selepas bertukar tidak dikira
  for (const k of [2, 1]) if (engines.every(e => e.run[k].length >= 8)) {
    const [a, b] = engines, win = median(a.run[k]) <= median(b.run[k]) * 1.1 ? a : b, lose = win === a ? b : a;
    engines = [win]; use = win; lose.m.close(); postMessage({ engine: win.name }); return;
  }
  if (use.n >= 11) { use.n = 0; use = engines[use === engines[0] ? 1 : 0]; }
}
onmessage = async ({ data }) => {
  if (data.start) { try { await start(data.start); } catch (e) { postMessage({ fail: String(e) }); } return; }
  let f = data.frame;
  try {
    const fw = f.displayWidth ?? f.width, fh = f.displayHeight ?? f.height, k = Math.min(1, 640 / Math.max(fw, fh));
    if (k < 1) { const small = await createImageBitmap(f, { resizeWidth: Math.round(fw * k), resizeHeight: Math.round(fh * k), resizeQuality: 'low' }); f.close(); f = small; }
    const t0 = performance.now(), e = use, r = e.m.detectForVideo(f, last = Math.max(last + 1, data.t));
    const ms = performance.now() - t0;
    postMessage({ hands: r.landmarks.map(l => l.map(q => [q.x, q.y])), id: data.id, ms });
    race(r.landmarks.length, ms);
  } catch (e) { postMessage({ fail: String(e) }); } finally { f.close(); }
};
