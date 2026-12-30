// 자세 지점(어드레스·탑·임팩트·피니시)과 자동 확대 범위 계산.
// 2026-12-29 샘플 4개로 검증한 규칙(Python keys.py)을 옮긴 것.

const odd = k => (k % 2 ? k : k + 1);

function series(frames, H, get = f => (f[5][1] + f[6][1]) / 2 * H) {
  const idx = [], val = [];
  frames.forEach((f, i) => { if (f) { idx.push(i); val.push(get(f)); } });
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
// near(초)를 주면 그 시각에 가장 가까운 스윙을 고름(사람이 '여기가 임팩트'로 고른 스윙)
export function findKeys(frames, fps, H, W = H, near = null) {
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
  let pick = swings[0];
  if (near != null) {
    const c = swings.filter(s => s.depth > swings[0].depth * 0.3);
    pick = c.reduce((p, s) => (Math.abs(s.imp - near * fps) < Math.abs(p.imp - near * fps) ? s : p), c[0]);
  }
  const { top, imp, fin } = pick;
  let mx = -Infinity;
  for (let i = 0; i < top; i++) mx = Math.max(mx, y[i]);
  let addr = 0;
  for (let i = 0; i < top; i++) if (y[i] > mx - body * 0.03) addr = i;
  // 어드레스 = 준비 자세가 완성돼 멈춰 있는 장면(채가 공에서 떨어지기 직전의 정지).
  // ① 테이크어웨이 시작 m: 탑에서 거슬러 올라가며 손이 0.15초 동안 키의 3.5% 안에서만 움직인 첫 구간의 시작 + 1/15초
  //    (샘플 4개, 프레임으로 직접 확인한 시작점 기준 ±2프레임)
  // ② m에서 다시 거슬러 올라가, 손이 m 위치에서 키의 6% 안에 머문 정지 구간 안에서 최대 0.25초 앞.
  //    m 자체는 채가 막 움직이기 시작한 순간이라 어드레스로 보기에 늦음(2026-12-30 사용자 지적)
  // (손 높이만 보면 테이크어웨이 초반 손이 거의 수평으로 움직이는 동안을 놓쳐 0.1~0.2초 늦게 잡혔음 — 2026-12-30 샘플 4개 프레임으로 확인)
  const hx = smooth(series(frames, H, f => (f[5][0] + f[6][0]) / 2 * W), 3), hy = smooth(raw, 3);
  const win = Math.max(1, Math.round(fps * 0.15));
  for (let j = top - win; j >= Math.max(0, top - Math.round(fps * 3)); j--) {
    if (Math.hypot(hx[j + win] - hx[j], hy[j + win] - hy[j]) < body * 0.035) {
      const m = Math.min(top - 1, j + Math.round(fps / 15));
      addr = m;
      // 손목 점의 잔떨림에 정지 구간이 끊기지 않게 0.2초 평균으로 비교
      const k7 = odd(Math.max(3, Math.round(fps * 0.2))), sx = smooth(hx, k7), sy = smooth(hy, k7);
      for (let k = 1; k <= Math.round(fps * 0.25) && m - k >= 0; k++) {
        if (Math.hypot(sx[m - k] - sx[m], sy[m - k] - sy[m]) >= body * 0.06) break; // 잔떨림이 키의 ±5%까지 있어 6%
        addr = m - k;
      }
      break;
    }
  }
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
  // 몸(관절)이 지나간 범위 + 손이 지나간 자리에서 골프채 길이만큼 뻗는 범위
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, hx0 = Infinity, hx1 = -Infinity, hy0 = Infinity, hy1 = -Infinity, tall = 0, foot = 0, n = 0;
  for (const f of frames.slice(a, b)) {
    if (!f) continue;
    for (const p of f) if (p[2] > 0.4) { const x = p[0] * W, y = p[1] * H; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); n++; }
    const hx = (f[5][0] + f[6][0]) / 2 * W, hy = (f[5][1] + f[6][1]) / 2 * H;
    hx0 = Math.min(hx0, hx); hx1 = Math.max(hx1, hx); hy0 = Math.min(hy0, hy); hy1 = Math.max(hy1, hy);
    const ank = (f[11][1] + f[12][1]) / 2 * H;
    tall = Math.max(tall, ank - f[0][1] * H); foot = Math.max(foot, ank);
  }
  if (n < 10) return [0, 0, W, H];
  if (!(tall > 0)) tall = y1 - y0;
  const club = tall * 0.75, m = tall * 0.08; // 드라이버 길이 ≈ 코~발목 길이의 0.75
  x0 = Math.min(x0 - m, hx0 - club); x1 = Math.max(x1 + m, hx1 + club);
  y0 = Math.min(y0 - m, hy0 - club * 0.4); // 손이 가장 높을 때(탑·피니시) 채는 거의 눕혀져 있어 위로는 덜 뻗음
  y1 = Math.min(Math.max(y1 + m, hy1 + club), foot + tall * 0.1); // 땅 아래로는 넓히지 않음
  // 영상 밖은 잘라 내고, 영상 안에서 3:4로 맞춤
  x0 = Math.max(0, x0); y0 = Math.max(0, y0); x1 = Math.min(W, x1); y1 = Math.min(H, y1);
  let w = x1 - x0, h = y1 - y0;
  if (w / h < 0.75) { const nw = Math.min(W, h * 0.75); x0 = Math.max(0, Math.min(W - nw, x0 - (nw - w) / 2)); w = nw; }
  else { const nh = Math.min(H, w / 0.75); y0 = Math.max(0, Math.min(H - nh, y0 - (nh - h) / 2)); h = nh; }
  return [Math.round(x0), Math.round(y0), Math.round(w), Math.round(h)];
}
