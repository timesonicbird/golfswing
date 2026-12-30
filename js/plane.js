// 기준선(스윙 플레인 선): 어드레스 장면에서 골프채 샤프트를 찾아, 그 방향으로 몸을 지나 머리 위까지 긋는다.
// 포즈 인식은 채를 못 잡으므로 이미지에서 손 아래로 뻗은 가는 직선을 직접 찾는다.
// 2026-12-30 측면 샘플 4개로 확인. 정면 영상은 샘플이 없어 아직 시험 전.

function grab(url, t) {
  return new Promise((res, rej) => {
    const v = document.createElement('video');
    v.muted = true; v.playsInline = true; v.preload = 'auto';
    const done = (err, val) => { clearTimeout(to); v.removeAttribute('src'); v.load(); err ? rej(err) : res(val); };
    const to = setTimeout(() => done(new Error('시간 초과')), 6000);
    v.onerror = () => done(new Error('영상 열기 실패'));
    v.onloadeddata = () => { v.currentTime = Math.max(0, t); };
    // 이동 직후 바로 그리면 가끔 이전 프레임이 잡힘 → 실제로 새 프레임이 준비된 뒤(지원 브라우저) 그림
    v.onseeked = () => {
      if (v.requestVideoFrameCallback) { let ok = false; v.requestVideoFrameCallback(() => { ok = true; draw(); }); setTimeout(() => { if (!ok) draw(); }, 400); }
      else setTimeout(draw, 150);
    };
    const draw = () => {
      const H = 640, s = Math.min(1, H / v.videoHeight), w = Math.round(v.videoWidth * s), h = Math.round(v.videoHeight * s);
      const c = document.createElement('canvas'); c.width = w; c.height = h;
      const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(v, 0, 0, w, h);
      const px = g.getImageData(0, 0, w, h).data, L = new Float32Array(w * h);
      for (let i = 0; i < L.length; i++) L[i] = 0.299 * px[i * 4] + 0.587 * px[i * 4 + 1] + 0.114 * px[i * 4 + 2];
      done(null, { L, w, h });
    };
    v.src = url;
  });
}

export async function findPlane(url, d, minScore = 10) {
  const k = d.keys, F = d.frames; if (!k || !F) return null;
  const i0 = Math.round(k.addr * d.fps - 0.5);
  let f = null; for (const j of [0, 1, -1, 2, -2, 3, -3]) if (F[i0 + j]) { f = F[i0 + j]; break; }
  if (!f) return null;
  const { L, w, h } = await grab(url, k.addr);
  const lum = (x, y) => L[Math.min(h - 1, Math.max(0, Math.round(y))) * w + Math.min(w - 1, Math.max(0, Math.round(x)))];
  const hx = (f[5][0] + f[6][0]) / 2 * w, hy = (f[5][1] + f[6][1]) / 2 * h;
  const ank = (f[11][1] + f[12][1]) / 2 * h, ankX = (f[11][0] + f[12][0]) / 2 * w, nose = f[0][1] * h, tall = ank - nose;
  if (!(tall > 20) || ank <= hy) return null;
  const med = a => { a.sort((p, q) => p - q); return a[a.length >> 1]; };
  let best = null;
  // 선 위 한 점에서 '가는 선다움': 가운데가 양옆보다 모두 어두운 정도, 모두 밝은 정도.
  // 한쪽만 다른 경계(바지 가장자리 등)는 낮은 점수
  const at = (bx, by, dx, dy, s) => {
    const nx = dy, ny = -dx, x = bx + dx * s, y = by + dy * s;
    const c0 = lum(x, y), c1 = lum(x + nx, y + ny), c2 = lum(x - nx, y - ny);
    const sA = lum(x + nx * 4, y + ny * 4), sB = lum(x - nx * 4, y - ny * 4);
    return [Math.min(sA, sB) - Math.min(c0, c1, c2), Math.max(c0, c1, c2) - Math.max(sA, sB)];
  };
  // 손에서 아래로 뻗어 발목 높이(공 있는 땅)까지 가는 방향 중, 가운데가 양옆보다 확실히 어둡거나 밝은 가는 선을 고름
  // 손목 점은 실제 그립과 몇 픽셀 어긋날 수 있어 선을 옆으로 조금씩(키의 ±4%) 옮겨 가며 찾음
  const span = Math.max(4, Math.round(tall * 0.04));
  for (let a = -80; a <= 80; a += 0.5) for (let o = -span; o <= span; o += 2) {
    const r = a * Math.PI / 180, dx = Math.sin(r), dy = Math.cos(r), nx = dy, ny = -dx;
    const bx = hx + nx * o, by = hy + ny * o, len = (ank - by) / dy;
    if (len < tall * 0.25 || len > tall * 1.2) continue;
    // 채는 손에서 공 쪽(발과 반대쪽)으로 뻗음. 거의 수직(정면 촬영)이면 양쪽 다 봄
    if (Math.abs(a) > 15 && Math.sign(dx) !== Math.sign(hx - ankX)) continue;
    const dark = [], bright = [];
    for (let n = 0; n < 60; n++) {
      const [dk, br] = at(bx, by, dx, dy, len * (0.2 + 0.72 * n / 59));
      dark.push(dk); bright.push(br);
    }
    const md = med(dark), mb = med(bright), sc = Math.max(md, mb);
    if (!best || sc > best.sc) best = { sc, a, len, dx, dy, bx, by, k: md >= mb ? 0 : 1 };
  }
  if (!best || best.sc < minScore) return null; // 뚜렷한 채가 안 보이면 선을 긋지 않음
  // 아래 끝: 발목 높이에서 멈추지 않고 샤프트가 끊기는 곳(채 머리)까지 따라감
  let end = best.len;
  for (let s = best.len, run = []; s < tall * 1.4; s += 2) {
    const y = best.by + best.dy * s, x = best.bx + best.dx * s;
    if (y >= h - 1 || x <= 0 || x >= w - 1) break;
    run.push(at(best.bx, best.by, best.dx, best.dy, s)[best.k]); if (run.length > 5) run.shift();
    if (run.reduce((p, q) => p + q, 0) / run.length < best.sc * 0.35) break;
    end = s;
  }
  best.len = end;
  const { bx, by } = best, up = (by - (nose - tall * 0.12)) / best.dy; // 머리 위까지
  const W = d.w / w, H = d.h / h;
  return { p: [[(bx + best.dx * best.len) * W, (by + best.dy * best.len) * H], [(bx - best.dx * up) * W, (by - best.dy * up) * H]], score: best.sc, angle: best.a, len: best.len / tall };
}
