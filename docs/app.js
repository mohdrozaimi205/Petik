// Petik: tarik tali di udara dengan dua tangan, petik dengan telunjuk.
const $ = id => document.getElementById(id);
const cv = $('c'), g = cv.getContext('2d'), video = $('cam');
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const lerp = (a, b, t) => a + (b - a) * t;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
let sharp = 1.75, slow = 0;                 // turun sendiri jika peranti berat
let W = 1, H = 1, mode = 'demo';            // demo | cam | touch
let strings = [], hands = [], parts = [], nextId = 1;

function resize() {
  const d = Math.min(devicePixelRatio || 1, sharp), w = innerWidth, h = innerHeight;
  for (const s of strings) if (!s.neck) for (const p of [s.a, s.b]) { p.x *= w / W; p.y *= h / H; }
  W = w; H = h; cv.width = w * d; cv.height = h * d; g.setTransform(d, 0, 0, d, 0, 0);
}
addEventListener('resize', () => { resize(); if (kind === 'neck') layNeck(); }); resize();

/* ---------- Nada ---------- */
const SCALES = { minor: [0, 2, 3, 5, 7, 8, 10], major: [0, 2, 4, 5, 7, 9, 11], penta: [0, 2, 4, 7, 9], hijaz: [0, 1, 4, 5, 7, 8, 10] };
const NAMES = ['C', 'D♭', 'D', 'E♭', 'E', 'F', 'G♭', 'G', 'A♭', 'A', 'B♭', 'B'];
const HUES = [312, 330, 190, 176, 160, 205, 20, 52, 262, 90, 225, 140];
const noteName = m => NAMES[m % 12] + (Math.floor(m / 12) - 1);
function noteFor(len, old) {                // tali pendek = nada tinggi
  const full = W > H ? W * .6 : W * .95;
  const want = clamp(55 + 12 * Math.log2(full / Math.max(len, 1)), 48, 91);
  if (old && SCALES[$('scale').value].includes(old % 12) && Math.abs(want - old) < 1.15) return old;
  let best = 55;
  for (let m = 48; m <= 91; m++)
    if (SCALES[$('scale').value].includes(m % 12) && Math.abs(m - want) < Math.abs(best - want)) best = m;
  return best;
}

/* ---------- Bunyi ---------- */
let ac, out, amp, noise;
function startAudio() {
  if (ac) { ac.resume(); return; }
  ac = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: .045 });
  // Pengehad: elak bunyi pecah bila banyak tali atau dram berbunyi serentak
  const comp = ac.createDynamicsCompressor(), safe = ac.createWaveShaper(), end = ac.createGain();
  comp.threshold.value = -16; comp.knee.value = 10; comp.ratio.value = 12; comp.attack.value = .005; comp.release.value = .16;
  safe.curve = Float32Array.from({ length: 2049 }, (_, i) => { const x = i / 1024 - 1, a = Math.abs(x); return Math.sign(x) * (a < .7 ? a : .7 + .22 * Math.tanh((a - .7) / .22)); });
  end.gain.value = .72; comp.connect(end); end.connect(safe); safe.connect(ac.destination);
  out = ac.createGain(); out.gain.value = .42; out.connect(comp);
  const n = Math.round(ac.sampleRate * 1.2), ir = ac.createBuffer(2, n, ac.sampleRate);
  for (let c = 0; c < 2; c++) { const d = ir.getChannelData(c); for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n) ** 3.2; }
  const rev = ac.createConvolver(), wet = ac.createGain();
  rev.buffer = ir; wet.gain.value = .28; out.connect(rev); rev.connect(wet); wet.connect(comp);
  // Amp gitar elektrik: herotan, kabinet, kemudian gema
  amp = ac.createGain(); amp.gain.value = 1.9;
  const ws = ac.createWaveShaper(), hp = ac.createBiquadFilter(), cab = ac.createBiquadFilter(), lvl = ac.createGain(), dl = ac.createDelay(1), fb = ac.createGain();
  ws.curve = Float32Array.from({ length: 1025 }, (_, i) => Math.tanh((i / 512 - 1) * 3)); ws.oversample = '2x';
  hp.type = 'highpass'; hp.frequency.value = 110; cab.type = 'lowpass'; cab.frequency.value = 3000; lvl.gain.value = .42; dl.delayTime.value = .29; fb.gain.value = .27;
  amp.connect(hp); hp.connect(ws); ws.connect(cab); cab.connect(lvl); lvl.connect(out); lvl.connect(dl); dl.connect(fb); fb.connect(dl); fb.connect(out);
  noise = ac.createBuffer(1, ac.sampleRate, ac.sampleRate); const nd = noise.getChannelData(0); for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
  ac.resume();
}
const hz = m => 440 * 2 ** ((m - 69) / 12);
const TONES = {  // [nisbah, kuat] setiap lapisan, tempoh, terang
  gitar: { osc: [[1, 1], [1.0015, .35]], harm: 14, dec: 1.1, bright: 9 },
  gambus: { osc: [[1, .8], [1.006, .7], [.5, .25]], harm: 20, dec: .5, bright: 12 },
  elektrik: { osc: [[1, .8], [1.004, .5]], harm: 24, dec: 2.8, bright: 14, end: 7, amp: true, root: 48 },
  bass: { osc: [[1, 1], [2, .12]], harm: 9, dec: 1.2, bright: 9, end: 3, root: 36 },
  loceng: { osc: [[1, .8], [2.76, .35], [5.4, .14]], harm: 1, dec: 1.4, bright: 30 }
};
const T0 = () => TONES[$('tone').value] || TONES.gitar;
function stopVoice(v, t = .02) { if (!v) return; const p = v.gain.gain; if (p.cancelAndHoldAtTime) p.cancelAndHoldAtTime(ac.currentTime); else p.cancelScheduledValues(ac.currentTime); v.gain.gain.setTargetAtTime(0, ac.currentTime, t); v.osc.forEach(o => o[0].stop(ac.currentTime + t * 8)); }
function sound(s, vel, pos) {
  if (!ac) return;
  if (T0().amp) strings.forEach(x => { stopVoice(x.voice); x.voice = null; }); else stopVoice(s.voice);   // solo: satu nada pada satu masa
  const T = T0(), t = ac.currentTime, f = hz(s.note);
  const gain = ac.createGain(), lp = ac.createBiquadFilter();
  gain.gain.setValueAtTime(0, t); gain.gain.linearRampToValueAtTime(.18 + .4 * vel, t + .004);
  gain.gain.setTargetAtTime(0, t + .01, T.dec * clamp(330 / f, .5, 1.5));
  lp.type = 'lowpass'; lp.frequency.setValueAtTime(Math.min(15000, f * T.bright * (.5 + vel)), t); lp.frequency.setTargetAtTime(f * (T.end || 2.2), t, .35);
  lp.connect(gain);
  if (T.amp) gain.connect(amp); else if (ac.createStereoPanner) { const p = ac.createStereoPanner(); p.pan.value = clamp(((s.a.x + s.b.x) / W - 1) * .7, -1, 1); gain.connect(p); p.connect(out); } else gain.connect(out);
  const re = new Float32Array(T.harm + 1), im = new Float32Array(T.harm + 1);
  for (let k = 1; k <= T.harm; k++) im[k] = Math.sin(Math.PI * k * clamp(pos, .12, .88)) / k ** 1.3;
  if (T.harm === 1) im[1] = 1;
  const wave = ac.createPeriodicWave(re, im);
  const osc = T.osc.map(([r, a]) => {
    const o = ac.createOscillator(), og = ac.createGain();
    o.setPeriodicWave(wave); o.frequency.value = f * r; og.gain.value = a; o.connect(og); og.connect(lp); o.start(t); o.stop(t + 8); return [o, r];
  });
  s.voice = { gain, osc };
}
function setNote(s) {
  const n = s.neck ? neckNote(s) : noteFor(dist(s.a, s.b), s.note);
  if (n === s.note) return;
  s.note = n;
  if (s.voice && ac) s.voice.osc.forEach(([o, r]) => o.frequency.setTargetAtTime(hz(n) * r, ac.currentTime, .025));
}
document.addEventListener('visibilitychange', () => { if (ac) document.hidden ? ac.suspend() : ac.resume(); });

/* ---------- Leher gitar (elektrik & bass) ---------- */
// Tangan yang mencubit memegang leher (menentukan fret); tangan satu lagi memetik.
let kind = 'free', fret = 0, fretHand = null;   // kind: free | neck | drum
const FRETS = 10, NECK = .62;
function neckNote(s) {
  const sc = SCALES[$('scale').value], d = s.idx * (sc.length > 5 ? 3 : 2) + fret;
  return T0().root + 12 * Math.floor(d / sc.length) + sc[d % sc.length];
}
const fretAt = i => i / FRETS * NECK;
function layNeck() {
  const land = W > H, gap = clamp(H * (land ? .085 : .06), 30, 74), y0 = H * (land ? .5 : .48);
  strings.forEach((s, i) => {
    const y = y0 + (1.5 - i) * gap;          // tali rendah di bawah, macam tab gitar
    s.nut = { x: W * .06, y: y - H * .03 }; s.b = { x: W * .95, y: y + H * .03 }; s.a = { x: lerp(s.nut.x, s.b.x, fretAt(fret)), y: lerp(s.nut.y, s.b.y, fretAt(fret)) };
  });
}
function makeNeck() {
  fret = 0; strings = [0, 1, 2, 3].map(idx => ({ id: nextId++, idx, neck: true, note: 0, amp: 0, pos: .5, t0: -1e9, dir: 1, quiet: 0 }));
  layNeck(); strings.forEach(setNote);
}
function setFret(x, hold) {
  const s = strings[0]; let f = 0;
  if (hold) { const u = clamp((x - s.nut.x) / (s.b.x - s.nut.x) / NECK * FRETS, 0, FRETS); f = Math.abs(u - fret) < .65 ? fret : Math.round(u); }
  if (f === fret) return;
  fret = f; layNeck(); strings.forEach(setNote);
  const on = strings.reduce((a, b) => b.t0 > a.t0 ? b : a);
  log(f ? `pegang fret ${f}` : 'lepas leher', f ? 'nada ' + noteName(on.note) : 'tali terbuka', '#ffd0f4');
}
function bend(cents) { if (ac) for (const s of strings) s.voice?.osc.forEach(([o]) => o.detune.setTargetAtTime(cents, ac.currentTime, .02)); }
function neckHands(now) {
  if (!fretHand || !fretHand.pinch || !hands.includes(fretHand)) {
    fretHand = hands.filter(h => h.pinch && now - h.t0 > 70 && mid(h.p).x < W * .8).sort((a, b) => mid(a.p).x - mid(b.p).x)[0] || null;
    if (fretHand) fretHand.by = mid(fretHand.p).y; else if (![...ptr.values()].some(d => d.fret)) { setFret(0, false); bend(0); }
  }
  if (!fretHand) return;
  const m = mid(fretHand.p); setFret(m.x, true);
  fretHand.by = lerp(fretHand.by, m.y, .06);  // goyang tangan naik turun = vibrato
  const v = (fretHand.by - m.y) / fretHand.size; bend(Math.abs(v) < .06 ? 0 : clamp(v * 260, -160, 160));
}
function drawNeck() {
  const a = strings[0], z = strings[3]; if (!a?.nut) return;
  const at = (s, u) => ({ x: lerp(s.nut.x, s.b.x, u), y: lerp(s.nut.y, s.b.y, u) });
  for (let i = 0; i <= FRETS; i++) {
    const p = at(a, fretAt(i)), q = at(z, fretAt(i)), on = i === fret && i > 0;
    g.strokeStyle = on ? '#ffffff' : i ? '#ffffff59' : '#ffffffcc'; g.lineWidth = on ? 5 : i ? 2 : 6; g.beginPath(); g.moveTo(p.x, p.y + 12); g.lineTo(q.x, q.y - 12); g.stroke();
    if (i) { g.fillStyle = on ? '#fff' : '#ffffffa6'; g.font = '600 13px system-ui,sans-serif'; g.textAlign = 'center'; g.fillText(i, (p.x + at(a, fretAt(i - 1)).x) / 2, p.y + 30); }
  }
  g.strokeStyle = '#ffffff80'; g.lineWidth = 2; g.beginPath(); for (const s of strings) { g.moveTo(s.nut.x, s.nut.y); g.lineTo(s.a.x, s.a.y); } g.stroke();
}

/* ---------- Drum ---------- */
const PADS = [
  { id: 'hat', name: 'Hi-hat', hue: 52, l: [.13, .4], p: [.18, .33] }, { id: 'crash', name: 'Crash', hue: 28, l: [.87, .36], p: [.82, .33] },
  { id: 'tom1', name: 'Tom 1', hue: 190, l: [.36, .36], p: [.32, .5] }, { id: 'tom2', name: 'Tom 2', hue: 262, l: [.64, .36], p: [.68, .5] },
  { id: 'snare', name: 'Snare', hue: 340, l: [.28, .72], p: [.23, .68] }, { id: 'kick', name: 'Kick', hue: 140, l: [.55, .76], p: [.6, .7] }];
const padAt = d => { const [x, y] = W > H ? d.l : d.p; return { x: x * W, y: y * H, r: W > H ? Math.min(H * .15, W * .1) : W * .155 }; };
function burst(t, dur, vol, type, freq, q = .7) {
  const n = ac.createBufferSource(), f = ac.createBiquadFilter(), a = ac.createGain(); n.buffer = noise; n.loop = true; f.type = type; f.frequency.value = freq; f.Q.value = q;
  a.gain.setValueAtTime(vol, t); a.gain.exponentialRampToValueAtTime(.001, t + dur); n.connect(f); f.connect(a); a.connect(out); n.start(t, Math.random() * .9); n.stop(t + dur);
}
function thump(t, f0, f1, drop, dur, vol, type = 'sine') {
  const o = ac.createOscillator(), a = ac.createGain(); o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + drop);
  a.gain.setValueAtTime(vol, t); a.gain.exponentialRampToValueAtTime(.001, t + dur); o.connect(a); a.connect(out); o.start(t); o.stop(t + dur);
}
function drumSound(id, v) {
  if (!ac) return; const t = ac.currentTime, k = .4 + .6 * v;
  if (id === 'kick') { thump(t, 165, 48, .11, .45, 1.25 * k); burst(t, .02, .4 * k, 'lowpass', 3000); }
  if (id === 'snare') { thump(t, 240, 170, .05, .16, .5 * k, 'triangle'); burst(t, .2, .75 * k, 'highpass', 1500); }
  if (id === 'hat') { burst(t, .07, .5 * k, 'highpass', 7500); }
  if (id === 'crash') { burst(t, 1.5, .45 * k, 'highpass', 5200); burst(t, .5, .3 * k, 'bandpass', 3400, 2); }
  if (id === 'tom1') { thump(t, 230, 150, .12, .4, .95 * k); burst(t, .03, .2 * k, 'lowpass', 2500); }
  if (id === 'tom2') { thump(t, 155, 95, .14, .5, 1.05 * k); burst(t, .03, .2 * k, 'lowpass', 2000); }
}
function strike(d, v, at, now) {
  d.t = now; d.v = v; drumSound(d.id, v);
  for (let i = 0; i < 14 + v * 20; i++) { const a = Math.random() * 6.28, q = 90 + Math.random() * 190; parts.push({ x: at.x, y: at.y, vx: Math.cos(a) * q, vy: Math.sin(a) * q - 60, life: .3 + Math.random() * .5, t: 0 }); }
}
function drumHand(p, q, dt, now, arm) {     // pukulan = hujung jari turun laju ke atas dram
  const vy = (q.y - p.y) / Math.max(dt, .008), thr = H * .75;
  if (vy < thr * .3) arm.ready = true;
  if (vy < thr || arm.ready === false) return;
  for (const d of PADS) {
    const c = padAt(d), l2 = (q.x - p.x) ** 2 + (q.y - p.y) ** 2 || 1, u = clamp(((c.x - p.x) * (q.x - p.x) + (c.y - p.y) * (q.y - p.y)) / l2, 0, 1);
    const n = { x: lerp(p.x, q.x, u), y: lerp(p.y, q.y, u) };
    if (dist(n, c) > c.r) continue;
    arm.ready = false; strike(d, clamp(vy / (H * 4), .15, 1), n, now); log(`pukul ${Math.round(vy)} px/s`, d.name, `hsl(${d.hue} 90% 74%)`); return;
  }
}
function drawDrums(now) {
  for (const d of PADS) {
    const c = padAt(d), t = (now - (d.t ?? -1e9)) / 1000, e = t < 1 ? Math.exp(-t * 7) : 0;
    g.fillStyle = `hsla(${d.hue} 90% ${45 + e * 30}% / ${.26 + e * .5})`; g.strokeStyle = `hsl(${d.hue} 95% ${70 + e * 25}%)`; g.lineWidth = 4 + e * 6;
    g.beginPath(); g.arc(c.x, c.y, c.r * (1 - e * .05), 0, 7); g.fill(); g.stroke();
    if (t < .45) { g.globalAlpha = 1 - t / .45; g.lineWidth = 2; g.beginPath(); g.arc(c.x, c.y, c.r * (1 + t * 1.3), 0, 7); g.stroke(); g.globalAlpha = 1; }
    g.font = '700 16px system-ui,sans-serif'; g.textAlign = 'center'; g.lineWidth = 4; g.strokeStyle = '#000a'; g.fillStyle = '#fff'; g.strokeText(d.name, c.x, c.y + 5); g.fillText(d.name, c.x, c.y + 5);
  }
}

/* ---------- Tukar instrumen ---------- */
const TIPS = { neck: 'Cubit di leher gitar dengan sebelah tangan untuk pilih nada. Petik tali dengan telunjuk tangan satu lagi.', drum: 'Hayun telunjuk ke bawah pada dram untuk memukul.', free: 'Cubit ibu jari dan telunjuk pada kedua-dua tangan, kemudian tarik.' };
const TOUCH = { neck: 'Tekan leher di sebelah kiri untuk pilih nada, leret tali di sebelah kanan untuk petik.', drum: 'Ketuk dram di skrin.', free: 'Seret jari untuk buat tali, kemudian leret merentasi tali untuk petik.' };
function setInstrument() {
  const v = $('tone').value, k = v === 'drum' ? 'drum' : TONES[v]?.root ? 'neck' : 'free', changed = k !== kind;
  if (changed || k === 'neck') { [...strings].forEach(dropString); fretHand = null; kind = k; if (k === 'neck') makeNeck(); }
  $('clear').hidden = k !== 'free'; $('scale').hidden = k === 'drum';
  if (k !== 'free' && innerHeight < 700) $('log').classList.add('min');
  if (changed && mode !== 'demo') tip((mode === 'touch' ? TOUCH : TIPS)[k], 8000);
}
$('tone').onchange = setInstrument;

/* ---------- Panel ---------- */
const rows = $('rows');
function log(l, r, color) {
  if (mode === 'demo') return;
  const d = document.createElement('div'), a = document.createElement('span'), b = document.createElement('span');
  a.textContent = '> ' + l; b.textContent = '→ ' + r; a.style.color = color; d.append(a, b); rows.append(d);
  while (rows.children.length > 10) rows.firstChild.remove();
  [...rows.children].forEach((e, i, all) => e.style.opacity = .45 + .55 * (i + 1) / all.length);
}
let tipTimer;
function tip(t, ms = 6000) { $('tip').textContent = t; $('tip').hidden = false; clearTimeout(tipTimer); tipTimer = setTimeout(() => $('tip').hidden = true, ms); }

/* ---------- Tali ---------- */
function newString(a, b) {
  const s = { id: nextId++, a: { ...a }, b: { ...b }, ha: null, hb: null, note: 0, amp: 0, pos: .5, t0: 0, dir: 1, quiet: 0 };
  setNote(s); strings.push(s);
  if (strings.length > 8) { const old = strings.shift(); if (ac) stopVoice(old.voice); }
  return s;
}
function dropString(s) { if (ac) stopVoice(s.voice); strings = strings.filter(x => x !== s); }
function pluck(s, pos, speed, at, dir, now) {
  const v = clamp(speed / (Math.max(W, H) * 3), .15, 1);
  s.amp = clamp(dist(s.a, s.b) * .09, 6, 34) * (.5 + v * .7); s.pos = pos; s.t0 = now; s.dir = dir;
  sound(s, v, pos);
  for (let i = 0; i < 16 + v * 26; i++) parts.push({ x: at.x + (Math.random() - .5) * 26, y: at.y + (Math.random() - .5) * 10, vx: (Math.random() - .5) * 190, vy: (Math.random() - .6) * 190 + dir * 50, life: .4 + Math.random() * .8, t: 0 });
  if (parts.length > 400) parts.splice(0, parts.length - 400);
}
function cross(p, q, s) {                   // lintasan jari p→q memotong tali?
  const rx = q.x - p.x, ry = q.y - p.y, sx = s.b.x - s.a.x, sy = s.b.y - s.a.y, d = rx * sy - ry * sx;
  if (Math.abs(d) < 1e-6) return null;
  const qx = s.a.x - p.x, qy = s.a.y - p.y, t = (qx * sy - qy * sx) / d, u = (qx * ry - qy * rx) / d;
  return t >= 0 && t <= 1 && u > .03 && u < .97 ? { u, x: p.x + rx * t, y: p.y + ry * t, dir: d > 0 ? -1 : 1 } : null;
}
function sweep(p, q, dt, now, cool, skip) {
  const speed = dist(p, q) / Math.max(dt, .008);
  if (speed < Math.min(W, H) * .3) return false;
  let hit = false;
  for (const s of strings) {
    if (skip(s) || now < s.quiet || now - (cool[s.id] || -1e9) < 120) continue;
    const c = cross(p, q, s); if (!c) continue;
    cool[s.id] = now; hit = true; pluck(s, c.u, speed, c, c.dir, now);
    log(`petik ${Math.round(speed)} px/s`, 'main ' + noteName(s.note), `hsl(${HUES[s.note % 12]} 90% 74%)`);
  }
  return hit;
}

/* ---------- Tangan ---------- */
const palm = p => Math.max(dist(p[0], p[9]), dist(p[5], p[17]) * 1.3, 1);
const mid = p => ({ x: (p[4].x + p[8].x) / 2, y: (p[4].y + p[8].y) / 2 });
const holds = (s, h) => s.ha === h || s.hb === h;
function letGo(h, now) {
  if (kind !== 'free') { h.off0 = now; return; }
  for (const s of strings.filter(s => holds(s, h))) {
    if (s.ha === h) s.ha = null; if (s.hb === h) s.hb = null;
    if (s.ha || s.hb) continue;
    const L = dist(s.a, s.b);
    if (L < h.size * .8) { dropString(s); log('hujung bertemu', 'tali dibuang', '#ff9a8c'); continue; }
    s.quiet = now + 220;
    log(`lepas, ${Math.round(L)} px`, `tali ${strings.indexOf(s) + 1} ialah ${noteName(s.note)}`, '#c9d2ff');
    if (s.fresh) { s.fresh = false; pluck(s, .5, W * .8, { x: (s.a.x + s.b.x) / 2, y: (s.a.y + s.b.y) / 2 }, 1, now); if (mode === 'cam' && strings.length === 1) tip('Sekarang petik tali itu dengan telunjuk.'); }
  }
}
function updateHands(found, now) {          // found: senarai 21 titik (piksel skrin)
  const free = [...hands], next = [];
  for (const pts of found) {                // padankan dengan tangan bingkai sebelum
    free.sort((a, b) => dist(a.p[9], pts[9]) - dist(b.p[9], pts[9]));
    let h = free[0] && dist(free[0].p[9], pts[9]) < palm(pts) * 2.5 ? free.shift() : null;
    if (!h) { h = { p: pts, pinch: false, cool: {}, t: now, seen: now, size: palm(pts) }; log('tangan baru, 21 titik', 'ikut', '#9dffb0'); }
    h.c0 = h.p[9]; h.v ||= { x: 0, y: 0 };
    const prevTip = h.p[8], dt = Math.max(now - h.t, fixMs) / 1000, k = palm(pts);   // lompatan pembetulan dikira atas tempoh sebenar, bukan satu gambar
   
    h.p = pts.map((q, i) => { const o = h.p[i], a = clamp(.7 + dist(o, q) / (k * .04), 0, 1); return { x: lerp(o.x, q.x, a), y: lerp(o.y, q.y, a) }; });
    h.size = k; h.t = h.seen = now; h.gap = dist(h.p[4], h.p[8]) / k;
    const was = h.pinch; h.pinch = h.pinch ? h.gap < .42 : h.gap < .26;
    if (h.pinch && !was) {
      h.t0 = now;
      log(`jari bertemu, jarak ${h.gap.toFixed(2)}`, 'cubit', '#8fe9ff');
      h.m0 = mid(h.p); h.tried = false;
    } else if (!h.pinch && was) letGo(h, now);
    if (kind === 'free' && h.pinch && !h.tried && now - h.t0 > 110) {   // pegang hujung tali hanya jika cubitan tenang, bukan ketika memetik
      h.tried = true; const m = mid(h.p); let best = null, bd = k * .5;
      if (dist(m, h.m0) < k * .35) for (const s of strings) for (const e of ['a', 'b']) if (!s['h' + e] && dist(s[e], m) < bd) { bd = dist(s[e], m); best = [s, e]; }
      if (best) { best[0]['h' + best[1]] = h; h.off = { x: best[0][best[1]].x - m.x, y: best[0][best[1]].y - m.y }; }
    }
    const raw = dt > 0 && dt < .35 ? { x: (h.p[9].x - h.c0.x) / dt, y: (h.p[9].y - h.c0.y) / dt } : { x: 0, y: 0 };
    h.v = { x: lerp(h.v.x, raw.x, .6), y: lerp(h.v.y, raw.y, .6) };
    if (dt > 0 && dt < .35) {
      const q = h.p[8], j = fixMs ? 0 : Math.min(lag / 1000, .06) / dt, ahead = { x: q.x + (q.x - prevTip.x) * j, y: q.y + (q.y - prevTip.y) * j };   // jangka sedikit ke depan supaya bunyi tidak lewat
      if (kind === 'drum') drumHand(prevTip, ahead, dt * (1 + j), now, h.cool);
      else if (kind === 'free' || (h !== fretHand && now - (h.off0 ?? -1e9) > 220 && (!h.pinch || fretHand))) sweep(prevTip, ahead, dt * (1 + j), now, h.cool, s => holds(s, h));
    }
    next.push(h);
  }
  for (const h of free) if (now - h.seen < 280) next.push(h); else letGo(h, now);
  hands = next;
  if (kind === 'neck') neckHands(now);
  if (kind !== 'free') return;
  const idle = hands.filter(h => h.pinch && !strings.some(s => holds(s, h)));
  if (idle.length === 2 && now - idle[0].t0 > 160 && now - idle[1].t0 > 160) {   // elak tali tak sengaja
    const [x, y] = idle, s = newString(mid(x.p), mid(y.p));
    s.ha = x; s.hb = y; x.off = { x: 0, y: 0 }; y.off = { x: 0, y: 0 }; s.fresh = true;
    log('dua tangan cubit', 'tarik tali', '#ffd0f4');
  }
  for (const s of strings) for (const e of ['a', 'b']) {
    const h = s['h' + e]; if (!h) continue;
    h.off.x *= .85; h.off.y *= .85; const m = mid(h.p); s[e].x = m.x + h.off.x; s[e].y = m.y + h.off.y; setNote(s);
  }
}

/* ---------- Main dengan sentuhan / tetikus ---------- */
const ptr = new Map();
cv.addEventListener('pointerdown', e => {
  if (mode === 'demo') return;
  startAudio(); try { cv.setPointerCapture(e.pointerId); } catch {}
  const p = { x: e.clientX, y: e.clientY }, d = { p, from: p, t: e.timeStamp, cool: {} };
  ptr.set(e.pointerId, d);
  if (kind === 'drum') { for (const x of PADS) { const c = padAt(x); if (dist(c, p) < c.r) { strike(x, .7, p, performance.now()); log('ketuk skrin', x.name, `hsl(${x.hue} 90% 74%)`); break; } } return; }
  if (kind === 'neck') { if (p.x < W * .5) { d.fret = true; setFret(p.x, true); } return; }
  for (const s of strings) for (const k of ['a', 'b']) if (!s['h' + k] && dist(s[k], p) < 30) d.end = [s, k];
});
cv.addEventListener('pointermove', e => {
  const d = ptr.get(e.pointerId); if (!d) return;
  const q = { x: e.clientX, y: e.clientY }, now = performance.now();
  if (kind === 'drum') return;
  if (d.fret) { setFret(q.x, true); return; }
  if (d.end) { const [s, k] = d.end; s[k].x = q.x; s[k].y = q.y; setNote(s); }
  else if (sweep(d.p, q, (e.timeStamp - d.t) / 1000, now, d.cool, () => false)) d.hit = true;
  d.p = q; d.t = e.timeStamp;
});
const up = e => {
  const d = ptr.get(e.pointerId); if (!d) return; ptr.delete(e.pointerId);
  if (kind !== 'free') { if (d.fret) setFret(0, false); return; }
  if (d.end) { if (dist(d.end[0].a, d.end[0].b) < 40) dropString(d.end[0]); return; }
  if (!d.hit && e.type === 'pointerup' && dist(d.from, d.p) > 70) {
    const s = newString(d.from, d.p), now = performance.now(); s.quiet = now + 150;
    log(`lepas, ${Math.round(dist(s.a, s.b))} px`, `tali ${strings.length} ialah ${noteName(s.note)}`, '#c9d2ff');
    pluck(s, .5, W * .8, { x: (s.a.x + s.b.x) / 2, y: (s.a.y + s.b.y) / 2 }, 1, now);
  }
};
cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);

/* ---------- Lukisan ---------- */
const BONES = [[0, 1, 2, 3, 4], [0, 5, 6, 7, 8], [5, 9, 10, 11, 12], [9, 13, 14, 15, 16], [13, 17, 18, 19, 20], [0, 17]];
function path(s, amp, ph) {
  const dx = s.b.x - s.a.x, dy = s.b.y - s.a.y, L = Math.hypot(dx, dy) || 1, nx = -dy / L, ny = dx / L;
  g.beginPath(); g.moveTo(s.a.x, s.a.y);
  for (let i = 1; i <= 28; i++) {
    const u = i / 28; let y = 0;
    for (let k = 1; k <= 3; k++) y += Math.sin(Math.PI * k * s.pos) * Math.sin(Math.PI * k * u) * Math.cos(ph * k) / k ** 1.4;
    g.lineTo(s.a.x + dx * u + nx * y * amp, s.a.y + dy * u + ny * y * amp);
  }
}
function drawString(s, now) {
  const t = (now - s.t0) / 1000, amp = s.amp * Math.exp(-t * 1.5) * s.dir, ph = t * 34, hue = HUES[s.note % 12], hot = Math.min(1, Math.abs(amp) / 14);
  g.lineCap = g.lineJoin = 'round'; g.globalCompositeOperation = 'lighter';
  if (Math.abs(amp) > .6) for (let i = 1; i <= 4; i++) { path(s, amp * (1 + i * .12), ph - i * .75); g.strokeStyle = `hsla(${hue} 80% 88% / ${.42 - i * .07})`; g.lineWidth = 1; g.stroke(); }
  path(s, Math.abs(amp) > .3 ? amp : 0, ph);
  for (const [w, a, l] of [[22, .07, 60], [13, .16, 62], [7, .5, 70]]) { g.strokeStyle = `hsla(${hue} 95% ${l}% / ${a * (1 + hot * .7)})`; g.lineWidth = w; g.stroke(); }
  g.globalCompositeOperation = 'source-over'; g.strokeStyle = `hsl(${hue} 100% 96%)`; g.lineWidth = 2.6; g.stroke();
  const L = dist(s.a, s.b) || 1, nx = -(s.b.y - s.a.y) / L * 6, ny = (s.b.x - s.a.x) / L * 6;
  g.strokeStyle = '#fff'; g.lineWidth = 2; g.beginPath();
  for (const p of [s.a, s.b]) { g.moveTo(p.x - nx, p.y - ny); g.lineTo(p.x + nx, p.y + ny); } g.stroke();
  const al = s.ha || s.hb ? 1 : clamp(1.6 - t, 0, 1);
  if (al) { g.globalAlpha = al; g.font = '700 16px ui-monospace,"Roboto Mono",Consolas,monospace'; g.textAlign = 'center'; g.lineWidth = 4; g.strokeStyle = '#0009'; g.fillStyle = '#fff'; const x = (s.a.x + s.b.x) / 2, y = (s.a.y + s.b.y) / 2 - 18; g.strokeText(noteName(s.note), x, y); g.fillText(noteName(s.note), x, y); g.globalAlpha = 1; }
}
function drawHand(h) {
  const r = clamp(h.size * .045, 2.5, 6); g.lineWidth = clamp(h.size * .03, 1.8, 4); g.strokeStyle = '#ff1e14'; g.lineJoin = 'round'; g.beginPath();
  for (const b of BONES) b.forEach((i, n) => n ? g.lineTo(h.d[i].x, h.d[i].y) : g.moveTo(h.d[i].x, h.d[i].y)); g.stroke();
  g.fillStyle = '#7dff3c'; g.beginPath(); for (const q of h.d) { g.moveTo(q.x + r, q.y); g.arc(q.x, q.y, r, 0, 7); } g.fill();
}
let lag = 0;
const glued = () => document.body.classList.contains('serentak');
function glide(h, now) {                    // kedudukan paparan: licin setiap bingkai skrin walaupun penjejak lebih perlahan
  if (glued()) { h.d = h.p; return; }        // gambar dan titik daripada saat yang sama
  const v = h.v, move = mode === 'cam' && v && Math.hypot(v.x, v.y) > h.size * .5, t = move ? clamp((now - h.t) / 1000, 0, .08) : 0;
  h.d = h.p.map((q, i) => { const x = q.x + (t && v.x * t), y = q.y + (t && v.y * t), o = h.d?.[i]; return o && mode === 'cam' ? { x: lerp(o.x, x, .75), y: lerp(o.y, y, .75) } : { x, y }; });
}
let facing = 'user', stream = null, lastDraw = 0, fpsT = 0, fpsN = 0, ms = 0, lastInfo = 0;
function fit() { const vw = video.videoWidth, vh = video.videoHeight, k = Math.max(W / vw, H / vh); return { w: vw * k, h: vh * k, x: (W - vw * k) / 2, y: (H - vh * k) / 2 }; }
function backdrop() {
  const r = g.createRadialGradient(W * .5, H * .3, 0, W * .5, H * .3, Math.max(W, H) * .75);
  r.addColorStop(0, '#5a1f6e'); r.addColorStop(.55, '#33113f'); r.addColorStop(1, '#1b0a26'); g.fillStyle = r; g.fillRect(0, 0, W, H);
}
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(.05, (now - lastDraw) / 1000); lastDraw = now;
  if (mode === 'cam') { slow = lerp(slow, dt, .03); if (slow > .026 && sharp > 1) { sharp = Math.max(1, sharp - .4); slow = .016; resize(); if (kind === 'neck') layNeck(); } }
  if (mode === 'demo') updateHands(demo(now), now);
  if (mode === 'cam') track(now);
  if (view) { const [vw, vh] = sizeOf(view); if (bg.width !== vw || bg.height !== vh) { bg.width = vw; bg.height = vh; } show.drawImage(view, 0, 0, vw, vh); view.close(); view = null; delay = lerp(delay, performance.now() - viewT, .1); document.body.classList.add('serentak'); }
  if (mode === 'cam') g.clearRect(0, 0, W, H); else backdrop();   // video kamera dipapar terus di belakang kanvas
  if (kind === 'drum') drawDrums(now); if (kind === 'neck') drawNeck();
  for (const h of hands) { glide(h, now); drawHand(h); }
  for (const s of strings) {
    const a = s.a, b = s.b, hold = (h, e) => { if (!h?.d) return e; const m = mid(h.d); return { x: m.x + h.off.x, y: m.y + h.off.y }; };
    s.a = hold(s.ha, a); s.b = hold(s.hb, b); drawString(s, now); s.a = a; s.b = b;
  }
  if (kind === 'free') for (const d of ptr.values()) if (!d.end && !d.hit && dist(d.from, d.p) > 12) { g.strokeStyle = '#fff9'; g.lineWidth = 2; g.beginPath(); g.moveTo(d.from.x, d.from.y); g.lineTo(d.p.x, d.p.y); g.stroke(); }
  g.strokeStyle = '#fff'; g.lineWidth = 1.5;
  parts = parts.filter(p => (p.t += dt) < p.life);
  for (const p of parts) { p.vy += 260 * dt; p.x += p.vx * dt; p.y += p.vy * dt; g.globalAlpha = 1 - p.t / p.life; g.beginPath(); g.moveTo(p.x, p.y); g.lineTo(p.x - p.vx * .025, p.y - p.vy * .025); g.stroke(); }
  g.globalAlpha = 1;
  if (mode !== 'demo' && now - lastInfo > 250) {
    lastInfo = now; $('cnt').textContent = `tangan ${hands.length}  titik ${hands.length * 21}  tali ${strings.length}`;
    if (mode === 'cam' && now - fpsT > 1000) {
      if (sync && fpsN && fpsN * 1000 / (now - fpsT) < 17) { if (++weak > 3) { sync = false; noSync(); } } else weak = 0;   /* peranti terlalu lemah: guna video langsung */ $('perf').textContent = `jejak ${Math.round(fpsN * 1000 / (now - fpsT))} | kamera ${Math.round(seenN * 1000 / (now - fpsT))} | lewat ${Math.round(delay)} ms | ${delegate} ${Math.round(ms)}`; fpsT = now; fpsN = seenN = aiN = 0; }
  }
}

/* ---------- Penjejakan tangan (MediaPipe, terus dalam peranti) ---------- */
let marker = null, api = null, model = null, delegate = 'GPU', lastV = -1, lastStamp = 0, lastTell = 0, busy = false;
const url = p => new URL(p, document.baseURI).href;
async function makeMarker() {
  api ||= await import('./lib/vision_bundle.js');
  if (!model) { const r = await fetch(url('lib/hand_landmarker.bin')); if (!r.ok) throw new Error('model ' + r.status); model = new Uint8Array(await r.arrayBuffer()); }
  const files = { wasmLoaderPath: url('lib/vision_wasm_internal.js'), wasmBinaryPath: url('lib/vision_wasm_internal.wasm') };
  const make = d => api.HandLandmarker.createFromOptions(files, { baseOptions: { modelAssetBuffer: model.slice(), delegate: d }, runningMode: 'VIDEO', numHands: 2, minHandDetectionConfidence: .4, minHandPresenceConfidence: .4, minTrackingConfidence: .4 });
  try { marker = await make(delegate); } catch (e) { if (delegate === 'CPU') throw e; delegate = 'CPU'; marker = await make('CPU'); }
}
let worker = null, flight = false, flow = null, shot = 0, seenN = 0, aiN = 0, round = 0;
function startWorker() {
  return new Promise((ok, no) => {
    const w = new Worker(url('worker.js')), late = setTimeout(() => { w.terminate(); no(new Error('lambat')); }, 40000);
    w.onerror = e => { clearTimeout(late); w.terminate(); no(new Error(e.message || 'worker')); };
    w.onmessage = ({ data }) => {
      if (data.ready) { clearTimeout(late); delegate = data.ready; worker = w; startFlow(); w.onerror = () => dropWorker(); ok(); return; }
      if (data.fail) { console.warn(data.fail); clearTimeout(late); if (worker) dropWorker(); else { w.terminate(); no(new Error(data.fail)); } return; }
      if (data.engine) { delegate = data.engine; return; }
      flight = false; aiN++; ms = ms ? lerp(ms, data.ms, .1) : data.ms;
      if (data.id >= round) flow?.postMessage({ hands: data.hands, id: data.id });
    };
    w.postMessage({ start: { bundle: url('lib/vision_bundle.js'), loader: url('lib/vision_wasm_internal.js'), wasm: url('lib/vision_wasm_internal.wasm'), model: url('lib/hand_landmarker.bin') } });
  });
}
function startFlow() {                      // flow.js: ikut jari pada setiap gambar kamera
  flow?.terminate(); flow = new Worker(url('flow.js')); flow.onerror = () => dropWorker();
  flow.onmessage = ({ data }) => { waiting = 0; if (next) { const n = next; next = null; send(n.f, n.t); } if (data.t >= roundT) { fixMs = data.fix; result(data.hands, data.t); fixMs = 0; if (sync) { takeShot(data.id); viewT = data.t; } } };
}
let waiting = 0, roundT = 0, fixMs = 0;
// Paparan serentak: gambar kamera hanya ditunjuk bersama titik tangan yang dikira daripada gambar itu sendiri.
const bg = $('bg'), show = bg.getContext('2d', { alpha: false }), shots = new Map();
let view = null, viewT = 0, delay = 0, sync = true, weak = 0, next = null, reader = null;
function takeShot(id) { for (const [k, b] of shots) if (k < id) { b.close(); shots.delete(k); } const b = shots.get(id); if (b) { shots.delete(id); view?.close(); view = b; } }
const sizeOf = f => [f.displayWidth ?? f.width, f.displayHeight ?? f.height];
function noSync() { document.body.classList.remove('serentak'); shots.forEach(b => b.close()); shots.clear(); view?.close(); view = null; next?.f.close(); next = null; }
function dropWorker() { flow?.terminate(); flow = null; worker?.terminate(); worker = null; flight = false; makeMarker().catch(() => tip('Penjejakan tangan gagal pada peranti ini.')); }
const small = side => { const k = Math.min(1, side / Math.max(video.videoWidth, video.videoHeight)); return { resizeWidth: Math.round(video.videoWidth * k), resizeHeight: Math.round(video.videoHeight * k), resizeQuality: 'low' }; };
function send(f, t) {                        // satu gambar sahaja diproses pada satu masa; tiada giliran
  waiting = 1; const id = ++shot, a = f.clone();
  if (!flight) { flight = true; const b = f.clone(); worker.postMessage({ frame: b, id, t }, [b]); }
  flow.postMessage({ frame: a, id, t }, [a]);
  if (sync) shots.set(id, f); else f.close();
}
async function pump(s) {                     // baca gambar terus dari kamera, tanpa menunggu elemen video
  if (!self.MediaStreamTrackProcessor) return;
  const track = s.getVideoTracks()[0].clone(); let rd;
  try {
    rd = new MediaStreamTrackProcessor({ track, maxBufferSize: 1 }).readable.getReader();
    for (;;) {
      const { value: f, done } = await rd.read(); if (done) break;
      if (stream !== s) { f.close(); break; }
      const [w, h] = sizeOf(f);
      if (w !== video.videoWidth || h !== video.videoHeight) { f.close(); if (video.videoWidth) break; continue; }   // orientasi lain: guna cara biasa
      if (!worker || !flow || mode !== 'cam' || busy) { f.close(); continue; }
      reader = rd; seenN++; const t = performance.now();
      if (waiting) { next?.f.close(); next = { f, t }; } else send(f, t);   // hanya gambar terbaru disimpan
    }
  } catch (e) { console.warn(e); }
  if (reader === rd) reader = null; rd?.cancel().catch(() => {}); track.stop();
}
let fresh = false, asked = false;
function track(now) {
  if (reader || busy || !stream || video.readyState < 2) return;
  // currentTime sentiasa bergerak pada kamera langsung, jadi kira gambar yang benar-benar baru
  if (video.requestVideoFrameCallback) { if (!fresh) { if (!asked) { asked = true; video.requestVideoFrameCallback(() => { asked = false; fresh = true; track(performance.now()); }); } return; } fresh = false; }
  else { if (video.currentTime === lastV) return; lastV = video.currentTime; }
  seenN++;
  if (worker) {
    if (waiting) return;                 // jangan beratur; gambar lama tidak berguna
    waiting++; const id = ++shot, ask = !flight; if (ask) flight = true;
    // kedua-dua salinan diambil serentak daripada gambar kamera yang sama
    Promise.all([createImageBitmap(video, small(400)), ask ? createImageBitmap(video, small(640)) : null, sync ? createImageBitmap(video) : null]).then(([a, b, c]) => {
      if (c) shots.set(id, c);
      if (!worker) { noSync(); a.close(); b?.close(); flight = false; return; }
      flow.postMessage({ frame: a, id, t: now }, [a]);
      if (b) worker.postMessage({ frame: b, id, t: now }, [b]);
    }).catch(() => { waiting = 0; if (ask) flight = false; });
    return;
  }
  if (!marker) return;
  const t0 = performance.now(); let r;
  try { r = marker.detectForVideo(video, lastStamp = Math.max(lastStamp + 1, now)); }
  catch (e) {
    console.warn(e); const bad = marker; marker = null; try { bad.close(); } catch {}
    if (delegate === 'GPU') { delegate = 'CPU'; makeMarker().catch(() => tip('Penjejakan tangan gagal pada peranti ini.')); } else tip('Penjejakan tangan gagal pada peranti ini.');
    return;
  }
  aiN++; ms = ms ? lerp(ms, performance.now() - t0, .1) : performance.now() - t0;
  result(r.landmarks.map(l => l.map(q => [q.x, q.y])), now);
}
function result(list, t) {            // t = masa gambar diambil
  if (mode !== 'cam' || busy || !video.videoWidth) return;
  fpsN++; lag = lerp(lag, clamp(performance.now() - t, 0, 120), .2);
  const f = fit(), m = facing === 'user';
  updateHands(list.map(l => l.map(q => { const x = f.x + q[0] * f.w; return { x: m ? W - x : x, y: f.y + q[1] * f.h }; })), t);
  if (hands[0] && t - lastTell > 900) { lastTell = t; const h = hands[Math.floor(t / 900) % hands.length]; log(`hujung jari ${(h.p[8].x / W).toFixed(3)}, ${(h.p[8].y / H).toFixed(3)}`, 'jarak ' + (h.gap ?? 0).toFixed(2), '#a9a9b5'); }
}
async function openCam() {
  stream?.getTracks().forEach(t => t.stop()); stream = null;
  if (!navigator.mediaDevices?.getUserMedia) throw Object.assign(new Error(), { name: 'NotAllowedError' });
  const want = (w, h, fps) => navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: facing }, width: { ideal: w }, height: { ideal: h }, frameRate: fps } });
  let s = null;                             // cuba 60 fps dahulu, kemudian 30
  for (const o of [[1280, 720, { min: 50, ideal: 60 }], [640, 480, { min: 50, ideal: 60 }], [1280, 720, { min: 28, ideal: 30 }], [1280, 720, { ideal: 30 }]])
    try { s = await want(...o); break; } catch (e) { if (e.name !== 'OverconstrainedError') throw e; }
  if (!s) throw new Error('kamera');
  document.body.classList.toggle('cermin', facing === 'user'); document.body.classList.add('kamera');
  video.srcObject = s; await video.play(); stream = s; lastV = -1; fresh = asked = false; round = shot + 1; roundT = performance.now(); waiting = 0; noSync(); flow?.postMessage({ reset: true }); pump(s);
}
function enter(m) {
  document.body.classList.toggle('kamera', m === 'cam'); mode = m; hands = []; strings = []; kind = 'free'; setInstrument(); parts = []; $('intro').hidden = true; $('bar').hidden = $('log').hidden = false; $('flip').hidden = m !== 'cam';
  if (m === 'touch') tip(TOUCH[kind], 8000);
}
$('go').onclick = async () => {
  startAudio(); $('go').disabled = true; $('go').textContent = 'Membuka kamera…'; $('msg').hidden = true;
  try {
    await openCam(); $('go').textContent = 'Memuatkan penjejak tangan…';
    if (!worker && !marker) try { await startWorker(); } catch (e) { console.warn(e); await makeMarker(); }
    enter('cam'); fpsT = performance.now(); tip(TIPS[kind], 9000);
    try { await navigator.wakeLock?.request('screen'); } catch {}
  } catch (e) {
    console.warn(e); stream?.getTracks().forEach(t => t.stop()); stream = null;
    $('msg').textContent = e.name === 'NotAllowedError' ? 'Kamera tidak dibenarkan di sini. Benarkan kamera, atau buka halaman ini dalam Chrome.' : e.name === 'NotFoundError' ? 'Tiada kamera dijumpai pada peranti ini.' : e.name === 'NotReadableError' ? 'Kamera sedang diguna app lain. Tutup app itu, kemudian cuba lagi.' : 'Penjejak tangan tidak dapat dimuatkan. Cuba lagi.';
    $('msg').hidden = false;
  }
  $('go').disabled = false; $('go').textContent = 'Buka kamera';
};
$('touch').onclick = () => { startAudio(); enter('touch'); };
$('clear').onclick = () => { [...strings].forEach(dropString); };
$('scale').onchange = () => strings.forEach(s => { s.note = 0; setNote(s); });
$('log').onclick = () => $('log').classList.toggle('min');
$('flip').onclick = async () => {
  busy = true; const old = facing; facing = old === 'user' ? 'environment' : 'user'; hands.forEach(h => letGo(h, performance.now())); hands = [];
  try { await openCam(); } catch { facing = old; try { await openCam(); } catch {} tip('Kamera itu tidak dapat dibuka.'); } busy = false;
};
if (innerHeight < 480 || innerWidth < 500) $('log').classList.add('min');

/* ---------- Tunjuk cara di skrin mula (guna enjin yang sama, tanpa bunyi) ---------- */
const OPEN = [[0, 0], [-.3, -.2], [-.55, -.45], [-.75, -.68], [-.92, -.88], [-.28, -.95], [-.36, -1.35], [-.4, -1.6], [-.43, -1.82], [-.03, -1], [-.04, -1.45], [-.05, -1.73], [-.05, -1.97], [.2, -.93], [.25, -1.33], [.28, -1.58], [.3, -1.8], [.4, -.78], [.5, -1.08], [.55, -1.27], [.6, -1.45]];
const PINCH = OPEN.map((p, i) => ({ 1: [-.28, -.2], 2: [-.52, -.48], 3: [-.72, -.78], 4: [-.86, -1.05], 6: [-.5, -1.3], 7: [-.74, -1.3], 8: [-.88, -1.1] })[i] || p);
const pose = (x, y, k, flip, pin) => OPEN.map((o, i) => { const q = PINCH[i]; return { x: x + (lerp(o[0], q[0], pin) + .87) * k * flip, y: y + (lerp(o[1], q[1], pin) + 1.07) * k }; });
const ease = t => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
let demoLoop = -1;
function demo(now) {
  const T = 7, t = now / 1000 % T, n = Math.floor(now / 1000 / T), land = W > H && H < 560;
  if (n !== demoLoop) { demoLoop = n; strings = []; hands = []; }
  const cx = land ? W * .72 : W * .5, cy = H * (land ? .42 : .27), k = Math.min(W * .15, H * .15, 120), half = Math.min(land ? W * .19 : W * .22, 330);
  const pull = lerp(k * .25, half, ease((t - .5) / 1.3)), pin = t < 2.2 ? ease((t - .1) / .3) : 1 - ease((t - 2.2) / .25), leave = ease((t - 2.4) / .5);
  const L = [cx - pull, cy + pull * .12], R = [cx + pull, cy - pull * .16];
  const wave = t > 3 ? Math.sin((t - 3) * 5.2) : 0;
  const lx = lerp(L[0], cx - half * .25, leave), ly = lerp(L[1], cy + k * .15 + wave * k * .75, leave);
  return [pose(lx, ly, k, -1, pin), pose(R[0] + leave * k * .35, R[1] + leave * k * .7, k, 1, pin)];
}
requestAnimationFrame(frame);
if (location.hostname.endsWith('github.io')) navigator.serviceWorker?.register('sw.js').catch(() => {});

/* ---------- Pasang sebagai app (PWA) ---------- */
let ask = null;
addEventListener('beforeinstallprompt', e => { e.preventDefault(); ask = e; $('pasang').hidden = false; });
addEventListener('appinstalled', () => { $('pasang').hidden = true; });
$('pasang').onclick = async () => { if (!ask) return; ask.prompt(); await ask.userChoice; ask = null; $('pasang').hidden = true; };
