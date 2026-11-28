// Dedos FX: figura entre pulgar e índice de ambas manos (mínimo, como en las capturas)
const TIPS = [4, 8]; // punta del pulgar y del índice
const MODES = ['ascii', 'pixel', 'negativo', 'bn', 'posterizar', 'normal'];
const NAMES = { ascii: 'ascii', pixel: 'pixelate', negativo: 'invertir', bn: 'B/N', posterizar: 'posterizar', normal: 'normal' };
const RAMP = ' .:-=+*#%@';

let mode = 0, asciiSize = 9, hands = [], geo = null, busy = false;
let fps = 0, fpsN = 0, fpsT = performance.now();

const v = document.getElementById('v');
const c = document.getElementById('c');
const x = c.getContext('2d');
const msg = document.getElementById('msg');
const hint = document.getElementById('hint');
const buf = document.createElement('canvas');
const bx = buf.getContext('2d', { willReadFrequently: true });
const small = document.createElement('canvas');
const sm = small.getContext('2d');

function resize() { c.width = innerWidth; c.height = innerHeight; }
addEventListener('resize', resize);
resize();

addEventListener('keydown', e => {
  const k = e.key.toLowerCase();
  if (k >= '1' && k <= '6') mode = +k - 1;
  else if (k === 'n') mode = (mode + 1) % MODES.length;
  else if (k === 'b') mode = (mode + MODES.length - 1) % MODES.length;
  else if (k === '[') asciiSize = Math.max(4, asciiSize - 1);
  else if (k === ']') asciiSize = Math.min(24, asciiSize + 1);
});

// ---- Detección de manos ----
const detector = new Hands({ locateFile: f => `https://cdn.jsdelivr.net/npm/@mediapipe/hands/${f}` });
detector.setOptions({ maxNumHands: 2, modelComplexity: 0, minDetectionConfidence: 0.6, minTrackingConfidence: 0.5 });
detector.onResults(r => { hands = r.multiHandLandmarks || []; });

async function feed() {
  if (!busy && v.readyState >= 2) {
    busy = true;
    try { await detector.send({ image: v }); } catch (e) {}
    busy = false;
  }
  requestAnimationFrame(feed);
}

(async () => {
  try {
    const s = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } },
      audio: false,
    });
    v.srcObject = s;
    await v.play();
    msg.style.display = 'none';
    feed();
  } catch (e) {
    msg.textContent = 'No pude abrir la cámara. Necesita HTTPS o localhost, y permiso.';
  }
})();

// ---- Imagen en espejo, recortada como "cover" ----
function geoFor(w, h) {
  const vw = v.videoWidth, vh = v.videoHeight;
  const s = Math.max(w / vw, h / vh), dw = vw * s, dh = vh * s;
  return { w: dw, h: dh, ox: (w - dw) / 2, oy: (h - dh) / 2 };
}
function drawCover(g, w, h) {
  const o = geoFor(w, h);
  g.save();
  g.translate(w, 0);
  g.scale(-1, 1);
  g.drawImage(v, o.ox, o.oy, o.w, o.h);
  g.restore();
}
const toScreen = p => ({ x: c.width - (geo.ox + p.x * geo.w), y: geo.oy + p.y * geo.h });

// ---- Efectos (trabajan sobre bx, tamaño w x h) ----
function asciiFx(w, h) {
  const d = bx.getImageData(0, 0, w, h).data;
  bx.fillStyle = '#000';
  bx.fillRect(0, 0, w, h);
  bx.font = `${(asciiSize * 1.6).toFixed(1)}px monospace`;
  bx.textBaseline = 'top';
  for (let j = 0; j < h; j += asciiSize) {
    for (let i = 0; i < w; i += asciiSize) {
      const k = (j * w + i) * 4, r = d[k], g = d[k + 1], b = d[k + 2];
      const L = (0.3 * r + 0.59 * g + 0.11 * b) / 255;
      bx.fillStyle = `rgb(${r},${g},${b})`;
      bx.fillText(RAMP[Math.min(RAMP.length - 1, Math.floor(L * RAMP.length))], i, j);
    }
  }
}
function pixelFx(w, h) {
  const s = 14;
  small.width = Math.max(1, Math.round(w / s));
  small.height = Math.max(1, Math.round(h / s));
  sm.drawImage(buf, 0, 0, small.width, small.height);
  bx.imageSmoothingEnabled = false;
  bx.drawImage(small, 0, 0, w, h);
  bx.imageSmoothingEnabled = true;
}
function pixelwiseFx(m, w, h) {
  const im = bx.getImageData(0, 0, w, h), d = im.data;
  const p = v => Math.round(v / 85) * 85;
  for (let k = 0; k < d.length; k += 4) {
    const r = d[k], g = d[k + 1], b = d[k + 2];
    if (m === 'negativo') { d[k] = 255 - r; d[k + 1] = 255 - g; d[k + 2] = 255 - b; }
    else if (m === 'bn') { const L = 0.3 * r + 0.59 * g + 0.11 * b; d[k] = d[k + 1] = d[k + 2] = L; }
    else { d[k] = p(r); d[k + 1] = p(g); d[k + 2] = p(b); }
  }
  bx.putImageData(im, 0, 0);
}
function applyRegion(poly) {
  const xs = poly.map(p => p.x), ys = poly.map(p => p.y);
  const x0 = Math.max(0, Math.floor(Math.min(...xs))), y0 = Math.max(0, Math.floor(Math.min(...ys)));
  const x1 = Math.min(c.width, Math.ceil(Math.max(...xs))), y1 = Math.min(c.height, Math.ceil(Math.max(...ys)));
  const w = x1 - x0, h = y1 - y0;
  if (w < 2 || h < 2) return;
  buf.width = w; buf.height = h;
  bx.drawImage(c, x0, y0, w, h, 0, 0, w, h);
  const m = MODES[mode];
  if (m === 'ascii') asciiFx(w, h);
  else if (m === 'pixel') pixelFx(w, h);
  else if (m !== 'normal') pixelwiseFx(m, w, h);
  x.save();
  x.beginPath();
  poly.forEach((p, i) => (i ? x.lineTo(p.x, p.y) : x.moveTo(p.x, p.y)));
  x.closePath();
  x.clip();
  x.drawImage(buf, x0, y0);
  x.restore();
}

// Contorno blanco y puntos en cada punta
function outline(poly) {
  x.strokeStyle = '#fff';
  x.lineWidth = 3;
  x.beginPath();
  poly.forEach((p, i) => (i ? x.lineTo(p.x, p.y) : x.moveTo(p.x, p.y)));
  x.closePath();
  x.stroke();
  x.fillStyle = '#fff';
  poly.forEach(p => { x.beginPath(); x.arc(p.x, p.y, 5, 0, 7); x.fill(); });
}

// ---- Bucle principal ----
let fourOn = false, lastSwitch = 0;
function draw() {
  const now = performance.now();
  fpsN++;
  if (now - fpsT > 1000) { fps = fpsN; fpsN = 0; fpsT = now; }

  // 4 dedos extendidos (sin pulgar) cambian al siguiente efecto, una vez por gesto
  const four = hands.some(h => [[8, 6], [12, 10], [16, 14], [20, 18]].every(([t, p]) => h[t].y < h[p].y));
  if (four && !fourOn && now - lastSwitch > 1000) { mode = (mode + 1) % MODES.length; lastSwitch = now; }
  fourOn = four;

  if (v.videoWidth) {
    geo = geoFor(c.width, c.height);
    x.setTransform(1, 0, 0, 1, 0, 0);
    x.imageSmoothingEnabled = true;
    drawCover(x, c.width, c.height);

    // pulgar e índice de cada mano, en orden fijo (sin casco): al invertir la mano la figura se cruza
    const ordered = hands.slice().sort((a, b) => a[0].x - b[0].x);
    const poly = ordered.flatMap(h => TIPS.map(i => toScreen(h[i])));
    if (poly.length >= 3) { applyRegion(poly); outline(poly); }
    else if (poly.length === 2) { x.strokeStyle = '#fff'; x.lineWidth = 3; x.beginPath(); x.moveTo(poly[0].x, poly[0].y); x.lineTo(poly[1].x, poly[1].y); x.stroke(); }

    x.font = '16px monospace';
    x.fillStyle = '#6f6';
    x.fillText(`${NAMES[MODES[mode]]} | ${fps} fps | 1-6 / n,b efecto | [ ] tamaño ascii`, 10, 22);
  }
  hint.style.display = hands.length ? 'none' : 'block';
  requestAnimationFrame(draw);
}
draw();
