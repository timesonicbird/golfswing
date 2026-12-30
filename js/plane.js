// 기준선(스윙 플레인 선): 어드레스 장면에서 골프채 샤프트를 찾아, 그 방향으로 몸을 지나 머리 위까지 긋는다.
// 포즈 인식은 채를 못 잡으므로 이미지에서 손 아래로 뻗은 가는 직선을 직접 찾는다.
// 2026-12-30 측면 샘플 4개로 확인(손목 점 ±5%·프레임 ±0.1초 흔들기 108가지 중 1가지만 틀림 → 세 장면 가운데 값으로 보완).
// 정면 영상은 샘플이 없어 아직 시험 전.

// 영상의 여러 시각을 차례로 떠서 밝기 배열로(높이 640 기준)
function grab(url, times) {
  return new Promise((res, rej) => {
    const v = document.createElement('video');
    v.muted = true; v.playsInline = true; v.preload = 'auto';
    const out = []; let i = 0;
    const done = (err) => { clearTimeout(to); v.removeAttribute('src'); v.load(); err ? rej(err) : res(out); };
    const to = setTimeout(() => done(new Error('시간 초과')), 4000 + 2000 * times.length);
    v.onerror = () => done(new Error('영상 열기 실패'));
    const next = () => { if (i >= times.length) return done(); v.currentTime = Math.max(0, times[i]); };
    v.onloadeddata = next;
    // 이동 직후 바로 그리면 가끔 이전 프레임이 잡힘 → 실제로 새 프레임이 준비된 뒤(지원 브라우저) 그림
    v.onseeked = () => {
      let ok = false;
      const go = () => { if (ok) return; ok = true; draw(); i++; next(); };
      if (v.requestVideoFrameCallback) { v.requestVideoFrameCallback(go); setTimeout(go, 400); } else setTimeout(go, 150);
    };
    const draw = () => {
      const s = Math.min(1, 640 / v.videoHeight), w = Math.round(v.videoWidth * s), h = Math.round(v.videoHeight * s);
      const c = document.createElement('canvas'); c.width = w; c.height = h;
      const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(v, 0, 0, w, h);
      const px = g.getImageData(0, 0, w, h).data, L = new Float32Array(w * h);
      for (let j = 0; j < L.length; j++) L[j] = 0.299 * px[j * 4] + 0.587 * px[j * 4 + 1] + 0.114 * px[j * 4 + 2];
      out.push({ L, w, h, t: times[i] });
    };
    v.src = url;
  });
}

const med = a => { a.sort((p, q) => p - q); return a[a.length >> 1]; };

// 한 장면에서 샤프트 찾기
function detect({ L, w, h }, f) {
  const lum = (x, y) => L[Math.min(h - 1, Math.max(0, Math.round(y))) * w + Math.min(w - 1, Math.max(0, Math.round(x)))];
  const hx = (f[5][0] + f[6][0]) / 2 * w, hy = (f[5][1] + f[6][1]) / 2 * h;
  const ank = (f[11][1] + f[12][1]) / 2 * h, ankX = (f[11][0] + f[12][0]) / 2 * w, nose = f[0][1] * h, tall = ank - nose;
  if (!(tall > 20) || ank <= hy) return null;
  // 선 위 한 점에서 '가는 선다움': 가운데가 양옆보다 모두 어두운 정도, 모두 밝은 정도.
  // 한쪽만 다른 경계(바지 가장자리 등)는 낮은 점수
  const at = (bx, by, dx, dy, s) => {
    const nx = dy, ny = -dx, x = bx + dx * s, y = by + dy * s;
    const c0 = lum(x, y), c1 = lum(x + nx, y + ny), c2 = lum(x - nx, y - ny);
    const sA = lum(x + nx * 4, y + ny * 4), sB = lum(x - nx * 4, y - ny * 4);
    return [Math.min(sA, sB) - Math.min(c0, c1, c2), Math.max(c0, c1, c2) - Math.max(sA, sB)];
  };
  // 손에서 아래로 뻗어 발목 높이(공 있는 땅)까지 가는 방향 중 가는 선을 고름.
  // - 손목 점은 실제 그립과 어긋날 수 있어 선을 옆으로 키의 ±8%까지 옮겨 가며 찾음
  // - 손 바로 아래부터 끝까지 끊김 없이 이어져야 함(앞쪽 절반·뒤쪽 절반 모두 선이어야 점수) → 땅 위 그림자 등 제외
  const span = Math.max(4, Math.round(tall * 0.08));
  let best = null;
  for (let a = -80; a <= 80; a += 0.5) for (let o = -span; o <= span; o += 2) {
    const r = a * Math.PI / 180, dx = Math.sin(r), dy = Math.cos(r), nx = dy, ny = -dx;
    const bx = hx + nx * o, by = hy + ny * o, len = (ank - by) / dy;
    if (len < tall * 0.25 || len > tall * 1.2) continue;
    // 채는 손에서 공 쪽(발과 반대쪽)으로 뻗음. 거의 수직(정면 촬영)이면 양쪽 다 봄
    if (Math.abs(a) > 15 && Math.sign(dx) !== Math.sign(hx - ankX)) continue;
    const d1 = [], d2 = [], b1 = [], b2 = [];
    for (let n = 0; n < 60; n++) {
      const [dk, br] = at(bx, by, dx, dy, len * (0.05 + 0.87 * n / 59));
      (n < 30 ? d1 : d2).push(dk); (n < 30 ? b1 : b2).push(br);
    }
    const md = Math.min(med(d1), med(d2)), mb = Math.min(med(b1), med(b2)), sc = Math.max(md, mb);
    if (!best || sc > best.sc) best = { sc, a, len, dx, dy, bx, by, k: md >= mb ? 0 : 1 };
  }
  if (!best) return null;
  // 아래 끝: 발목 높이에서 멈추지 않고 샤프트가 끊기는 곳(채 머리)까지 따라감
  let end = best.len;
  for (let s = best.len, run = []; s < tall * 1.4; s += 2) {
    const y = best.by + best.dy * s, x = best.bx + best.dx * s;
    if (y >= h - 1 || x <= 0 || x >= w - 1) break;
    run.push(at(best.bx, best.by, best.dx, best.dy, s)[best.k]); if (run.length > 5) run.shift();
    if (run.reduce((p, q) => p + q, 0) / run.length < best.sc * 0.35) break;
    end = s;
  }
  const up = (best.by - (nose - tall * 0.12)) / best.dy; // 머리 위까지
  return { ...best, end, up, w, h, tall };
}

export async function findPlane(url, d, minScore = 10) {
  const k = d.keys, F = d.frames; if (!k || !F) return null;
  const poseAt = t => { const i0 = Math.round(t * d.fps - 0.5); for (const j of [0, 1, -1, 2, -2, 3, -3]) if (F[i0 + j]) return F[i0 + j]; return null; };
  // 어드레스와 그 뒤 두 장면(1/15초 간격)에서 각각 찾음. 선은 어드레스 장면 것을 씀(손이 미세하게 움직여 장면마다
  // 샤프트 각도가 몇 도씩 달라, 다른 장면 선을 그리면 어드레스 화면에서 어긋나 보임 — 2026-12-30 ④에서 확인).
  // 어드레스 장면 결과가 나머지와 4° 넘게 다르면(잘못 찾은 것으로 보고) 각도가 가운데인 결과로 대신함
  const times = [0, 2, 4].map(n => k.addr + n / d.fps).filter(t => t < k.top);
  const shots = await grab(url, times);
  const rs = shots.map((s, i) => { const f = poseAt(s.t), r = f ? detect(s, f) : null; return r && { ...r, t0: i === 0 }; }).filter(r => r && r.sc >= minScore);
  if (!rs.length) return null; // 뚜렷한 채가 안 보이면 선을 긋지 않음
  const first = rs[0].t0 ? rs[0] : null, mid = [...rs].sort((p, q) => p.a - q.a)[(rs.length - 1) >> 1];
  const b = first && (rs.length < 3 || Math.abs(first.a - mid.a) <= 4) ? first : mid, W = d.w / b.w, H = d.h / b.h;
  return { p: [[(b.bx + b.dx * b.end) * W, (b.by + b.dy * b.end) * H], [(b.bx - b.dx * b.up) * W, (b.by - b.dy * b.up) * H]], score: b.sc, angle: b.a, angles: rs.map(r => r.a) };
}
