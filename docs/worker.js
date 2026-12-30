// Penjejak tangan di latar belakang, supaya lukisan dan bunyi tidak tersekat.
let marker = null, last = 0;
async function start({ bundle, loader, wasm, model }) {
  const api = await import(bundle), res = await fetch(model);
  if (!res.ok) throw new Error('model ' + res.status);
  const bytes = new Uint8Array(await res.arrayBuffer());
  const make = d => api.HandLandmarker.createFromOptions({ wasmLoaderPath: loader, wasmBinaryPath: wasm }, { baseOptions: { modelAssetBuffer: bytes.slice(), delegate: d }, runningMode: 'VIDEO', numHands: 2, minHandDetectionConfidence: .4, minHandPresenceConfidence: .4, minTrackingConfidence: .4 });
  const blank = new OffscreenCanvas(640, 360); blank.getContext('2d').fillRect(0, 0, 640, 360);
  const time = m => {                       // purata masa selepas pemanasan
    for (let i = 0; i < 3; i++) m.detectForVideo(blank, last += 1);
    const t = performance.now(); for (let i = 0; i < 4; i++) m.detectForVideo(blank, last += 1); return (performance.now() - t) / 4;
  };
  let gpu = null, tg = Infinity, cpu = null, tc = Infinity;
  try { gpu = await make('GPU'); tg = time(gpu); } catch (e) { gpu = null; tg = Infinity; }
  if (tg > 14) try { cpu = await make('CPU'); tc = time(cpu); } catch (e) { cpu = null; tc = Infinity; }
  if (!gpu && !cpu) throw new Error('tiada enjin');
  const useGpu = tg <= tc; marker = useGpu ? gpu : cpu; (useGpu ? cpu : gpu)?.close();
  postMessage({ ready: useGpu ? 'GPU' : 'CPU' });
}
onmessage = async ({ data }) => {
  if (data.start) { try { await start(data.start); } catch (e) { postMessage({ fail: String(e) }); } return; }
  try {
    const t0 = performance.now(), r = marker.detectForVideo(data.frame, last = Math.max(last + 1, data.t));
    postMessage({ hands: r.landmarks.map(l => l.map(q => [q.x, q.y])), t: data.t, ms: performance.now() - t0 });
  } catch (e) { postMessage({ fail: String(e) }); } finally { data.frame.close(); }
};
