// 자세 지점(어드레스·탑·임팩트·피니시)과 자동 확대 범위 계산.
// 2026-12-29 샘플 4개로 검증한 규칙(Python keys.py)을 옮긴 것.

const odd = k => (k % 2 ? k : k + 1);

function series(frames, H) {
  const idx = [], val = [];
  frames.forEach((f, i) => { if (f) { idx.push(i); val.push((f[5][1] + f[6][1]) / 2 * H); } });
  if (idx.length < 5) return null;
  const y = new Float64Array(frames.length);
  let j = 0;
  for (let i = 0; i < frames.length; i++) {
    while (j < idx.length - 1 && idx[j + 1] <= i) j++;
    if (i <= idx[0]) y[i] = val[0];
    else if (i >= idx[idx.length - 1]) y[i] = val[val.length - 1];
    else { const a = idx[j], b = idx[j + 1]; y[i] = val[j] + (val[j + 1] - val[j]) * (i - a) / (b - a); }
  }
  return y;
}

function smooth(y, k) {
  const h = k >> 1, out = new Float64Array(y.length);
  for (let i = 0; i < y.length; i++) {
    let s = 0;
    for (let d = -h; d <= h; d++) s += y[Math.max(0, Math.min(y.length - 1, i + d))];
    out[i] = s / k;
  }
  return out;
}

function bodyHeight(frames, H) {
  const b = frames.filter(Boolean).map(f => { const ys = f.map(p => p[1]); return (Math.max(...ys) - Math.min(...ys)) * H; }).sort((a, b) => a - b);
  return b.length ? b[b.length >> 1] : 0;
}

// 손목 높이 그래프에서 손이 높이 올라간 봉우리 두 개(탑·피니시) 사이 가장 낮은 곳 = 임팩트
export function findKeys(frames, fps, H) {
  const raw = series(frames, H);
  if (!raw) return null;
  const y = smooth(raw, odd(Math.max(3, Math.round(fps * 0.17))));
  const body = bodyHeight(frames, H);
  const sorted = [...y].sort((a, b) => a - b);
  const lvl = sorted[Math.floor(sorted.length * 0.9)];
  const w = Math.max(1, Math.round(fps * 0.25));
  const peaks = [];
  for (let i = 0; i < y.length; i++) {
    let m = Infinity;
    for (let d = -w; d <= w; d++) { const j = i + d; if (j >= 0 && j < y.length) m = Math.min(m, y[j]); }
    if (y[i] === m && y[i] < lvl - body * 0.12 && (!peaks.length || i - peaks[peaks.length - 1] > 1)) peaks.push(i);
  }
  const swings = [];
  for (let a = 0; a < peaks.length; a++) for (let b = a + 1; b < peaks.length; b++) {
    const P1 = peaks[a], P2 = peaks[b];
    if (P2 - P1 < fps * 0.2 || P2 - P1 > fps * 2.5) continue;
    let low = P1;
    for (let i = P1; i <= P2; i++) if (y[i] > y[low]) low = i;
    swings.push({ depth: y[low] - Math.max(y[P1], y[P2]), top: P1, imp: low, fin: P2 });
  }
  if (!swings.length) return null;
  swings.sort((a, b) => b.depth - a.depth);
  const { top, imp, fin } = swings[0];
  let mx = -Infinity;
  for (let i = 0; i < top; i++) mx = Math.max(mx, y[i]);
  let addr = 0;
  for (let i = 0; i < top; i++) if (y[i] > mx - body * 0.03) addr = i;
  const speed = Math.max(...[-2, -1, 0, 1].map(d => Math.abs((raw[imp + d + 1] ?? raw[imp]) - (raw[imp + d] ?? raw[imp])))) * fps;
  const t = i => (i + 0.5) / fps;
  const imps = [];
  for (const s of swings) if (s.depth > swings[0].depth * 0.6 && imps.every(i => Math.abs(i - s.imp) > fps * 0.5)) imps.push(s.imp);
  const distinct = imps.length;
  return { addr: t(addr), top: t(top), imp: t(imp), fin: t(fin), conf: speed > body * 1.5 ? '높음' : '보통', swings: distinct };
}

// 스윙 동안 몸이 지나간 범위 + 클럽 휘두를 여유(좌우 45%, 위 35%), 3:4로 맞춤
export function findCrop(frames, W, H, fps, keys) {
  const a = keys ? Math.max(0, Math.round(keys.addr * fps) - 5) : 0;
  const b = keys ? Math.round(keys.fin * fps) + 10 : frames.length;
  const xs = [], ys = [];
  for (const f of frames.slice(a, b)) if (f) for (const p of f) if (p[2] > 0.4) { xs.push(p[0] * W); ys.push(p[1] * H); }
  if (xs.length < 10) return [0, 0, W, H];
  let x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const bh = y1 - y0;
  x0 -= bh * 0.45; x1 += bh * 0.45; y0 -= bh * 0.35; y1 += bh * 0.06;
  let w = x1 - x0, h = y1 - y0;
  if (w / h < 0.75) { x0 -= (h * 0.75 - w) / 2; w = h * 0.75; }
  else { y0 -= (w / 0.75 - h) / 2; h = w / 0.75; }
  return [Math.round(x0), Math.round(y0), Math.round(w), Math.round(h)];
}
