// 스윙 비교 — 화면·재생·그리기·수치
import { analyze, estimateFps } from './pose.js?v=20261230i';
import { findCrop, findKeys } from './detect.js?v=20261230i';
import { findPlane } from './plane.js?v=20261230i';
import { fingerprint, getAnalysis, putAnalysis, loadState, saveState } from './store.js?v=20261230i';
import * as cloud from './cloud.js?v=20261230i';

const NS = 'http://www.w3.org/2000/svg';
const $ = s => document.querySelector(s);
const IDS = ['A', 'B'];
// 관절 순서: 코, 왼어깨, 오른어깨, 왼팔꿈치, 오른팔꿈치, 왼손목, 오른손목, 왼엉덩이, 오른엉덩이, 왼무릎, 오른무릎, 왼발목, 오른발목
const BONES = [[1, 2], [1, 3], [3, 5], [2, 4], [4, 6], [1, 7], [2, 8], [7, 8], [7, 9], [9, 11], [8, 10], [10, 12]];

const saved = loadState();
const st = {
  t: 0, playing: false, speed: 0.25, mode: 'impact', tool: 'view', pos: 'top', last: 'A',
  skel: true, zoom: true, trace: false, plane: true,
  p: { A: blankPane(), B: blankPane() },
  dr: { A: [], B: [] },
  ...(saved.ui || {})
};
st.playing = false;
if (!['addr', 'top', 'impact'].includes(st.mode)) st.mode = 'impact'; // 없앤 '구간 맞춤'이 저장돼 있던 경우
function blankPane() { return { fp: null, off: 0, imp: null, det: false, play: false, mir: false, view: '측면' }; }
const D = { A: null, B: null };
const cancel = { A: false, B: false };
let tmp = null, dragging = false, pending = 'A', T0 = -1.5, T1 = 1.2, TA = null, toAddr = false;
const R = {};

const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ready = id => !!(D[id] && D[id].w);
const fps = id => (D[id] && D[id].fps) || 30;
const impOf = id => { const p = st.p[id]; if (p.imp != null) return p.imp; return D[id] && D[id].keys ? D[id].keys.imp : 0; };
function rel(id) {
  const d = D[id]; if (!d || !d.keys) return null;
  const i = impOf(id), k = d.keys;
  return { addr: k.addr - i, top: k.top - i, imp: 0, fin: k.fin - i };
}
// 맞춤 방식: 어드레스·탑·임팩트 중 고른 자세 순간에 두 영상을 맞춤. B를 통째로 밀어 같은 순간에 둠(재생 속도는 그대로)
const KEY = { addr: 'addr', top: 'top', impact: 'imp' };
const shiftB = () => { const k = KEY[st.mode], a = rel('A'), b = rel('B'); return k && a && b ? b[k] - a[k] : 0; };
const relT = id => (id === 'B' ? st.t + shiftB() : st.t);
const target = id => impOf(id) + relT(id) + st.p[id].off;
const fmt = t => Math.abs(t) < 0.004 ? '임팩트' : (t < 0 ? '임팩트 −' : '임팩트 +') + Math.abs(t).toFixed(2) + '초';

const paneHTML = id => `<section class="pane">
 <div class="stage" id="st${id}">
  <div class="world" id="wd${id}">
   <div class="flip" id="fl${id}"><video id="vd${id}" muted playsinline preload="auto"></video><svg class="skel" id="sk${id}"></svg><svg class="pl" id="pl${id}"></svg></div>
   <svg class="dr" id="dr${id}"></svg>
  </div>
  <div class="tag"><i class="dot" style="background:var(--${id.toLowerCase()})"></i><b>${id}</b><span id="nm${id}"></span></div>
  <div class="solo" id="sb${id}" hidden>따로 재생 중</div>
  <button class="zr" data-a="zr" data-p="${id}" id="zr${id}" aria-label="확대 원래대로" hidden>⤢<span> 원래대로</span></button>
  <div class="ov" id="ov${id}"></div>
 </div>
 <div class="clock" id="ck${id}"></div>
 <div class="pc">
  <div class="pcL">
   <button data-a="solo" data-p="${id}" id="so${id}" aria-label="이 영상만 따로 재생">Single ▶</button>
   <button data-a="sync" data-p="${id}" id="sy${id}" aria-label="다시 함께 재생">Sync</button>
   <span class="grp" id="stp${id}" hidden><button data-a="sb" data-p="${id}" aria-label="이 영상 한 프레임 뒤로">◀</button><button data-a="sf" data-p="${id}" aria-label="이 영상 한 프레임 앞으로">▶</button></span>
  </div>
  <div class="pcC grp"><button data-a="n-" data-p="${id}" aria-label="임팩트 한 프레임 앞당기기">−1</button><small id="of${id}"></small><button data-a="n+" data-p="${id}" aria-label="임팩트 한 프레임 늦추기">+1</button></div>
  <div class="pcR">
   <button data-a="here" data-p="${id}" id="hr${id}" class="here" hidden>여기가 임팩트</button>
   <button data-a="load" data-p="${id}" aria-label="영상 고르기">Load</button>
   <button data-a="up" data-p="${id}" class="cl" hidden>☁ 올리기</button>
  </div>
 </div></section>`;

function mk(tag, at, par) { const e = document.createElementNS(NS, tag); for (const k in at) e.setAttribute(k, at[k]); if (par) par.appendChild(e); return e; }

function build(id) {
  const r = { st: $('#st' + id), wd: $('#wd' + id), fl: $('#fl' + id), vd: $('#vd' + id), sk: $('#sk' + id), dr: $('#dr' + id), pl: $('#pl' + id) };
  const col = `var(--${id.toLowerCase()})`;
  r.trace = mk('polyline', { stroke: col, opacity: 0.9 }, r.sk);
  r.bones = BONES.map(() => mk('line', { stroke: col }, r.sk));
  r.dots = Array.from({ length: 13 }, () => mk('circle', { fill: col }, r.sk));
  r.plL = mk('line', { stroke: '#ff5a36' }, r.pl);
  r.dr.addEventListener('pointerdown', e => down(e, id));
  r.dr.addEventListener('pointermove', e => move(e, id));
  r.dr.addEventListener('pointerup', e => up(e, id));
  R[id] = r;
  gestures(id);
  const prev = saved.last && saved.last[id];
  showOv(id, `<div><b>영상 ${id}</b><br><small>${prev ? '지난번: ' + esc(prev) + '<br>같은 영상을 고르면 작업이 복원됩니다' : '비교할 스윙 영상을 고르세요'}</small><br><br><button class="big" data-a="load" data-p="${id}">영상 고르기</button></div>`);
}
const showOv = (id, html) => { const o = $('#ov' + id); o.innerHTML = html; o.hidden = false; };
const hideOv = id => { $('#ov' + id).hidden = true; };

function layout(id) {
  const r = R[id], d = D[id], p = st.p[id]; if (!d || !d.w) return;
  const W = d.w, H = d.h, sw = r.st.clientWidth, sh = r.st.clientHeight;
  const c = st.zoom && d.crop ? d.crop.slice() : [0, 0, W, H];
  if (p.mir) c[0] = W - c[0] - c[2];
  const s0 = Math.min(sw / c[2], sh / c[3]);
  // 손으로 확대·이동한 상태(u: 배율 z, 화면 가운데에 올 영상 위치 cx·cy)
  const u = r.u || { z: 1, cx: c[0] + c[2] / 2, cy: c[1] + c[3] / 2 };
  const s = s0 * u.z, ox = sw / 2 - u.cx * s, oy = sh / 2 - u.cy * s;
  r.L = { s, ox, oy, s0, sw, sh };
  $('#zr' + id).hidden = !r.u;
  Object.assign(r.wd.style, { width: W + 'px', height: H + 'px', transform: `translate(${ox}px,${oy}px) scale(${s})` });
  r.wd.style.setProperty('--lw', (2.5 / s) + 'px');
  r.wd.style.setProperty('--jr', (3.2 / s) + 'px');
  r.fl.style.transform = p.mir ? 'scaleX(-1)' : '';
  r.sk.setAttribute('viewBox', `0 0 ${W} ${H}`);
  r.dr.setAttribute('viewBox', `0 0 ${W} ${H}`);
  r.pl.setAttribute('viewBox', `0 0 ${W} ${H}`);
  drawD(id); drawPlane(id);
}

// ---- 기준선: 어드레스 때 샤프트를 따라 몸을 지나 머리 위까지(영상 기준 고정, 좌우 반전도 함께)
function drawPlane(id) {
  const r = R[id], d = D[id], pl = d && d.plane;
  r.pl.style.display = st.plane && pl ? '' : 'none';
  if (!pl) return;
  const [a, b] = pl.p;
  r.plL.setAttribute('x1', a[0]); r.plL.setAttribute('y1', a[1]); r.plL.setAttribute('x2', b[0]); r.plL.setAttribute('y2', b[1]);
}
async function planeFor(id, d, stale) {
  d.plane = null; drawPlane(id);
  if (!d.keys || !d.frames) return;
  try {
    const p = await findPlane(d.url, d);
    if (stale() || D[id] !== d) return;
    d.plane = p; drawPlane(id);
  } catch { /* 못 찾으면 선 없이 */ }
}

// 손 궤적: 잘 보이는 손목만 쓰고, 튀는 점은 중앙값으로 걸러낸 뒤 시간 가우시안으로 부드럽게
function handPath(d) {
  if (d._hp && d._hp.src === d.frames) return d._hp.pts;
  const raw = [];
  d.frames.forEach((g, i) => {
    if (!g) return;
    const ok = [g[5], g[6]].filter(q => q[2] > 0.5);
    if (ok.length) raw.push({ i, x: ok.reduce((s, q) => s + q[0], 0) / ok.length, y: ok.reduce((s, q) => s + q[1], 0) / ok.length });
  });
  const med = arr => { const v = arr.slice().sort((p, q) => p - q); return v[v.length >> 1]; };
  const m = raw.map((p, j) => {
    const w = raw.slice(Math.max(0, j - 2), j + 3);
    return { i: p.i, x: med(w.map(q => q.x)), y: med(w.map(q => q.y)) };
  });
  const sg = 0.035 * d.fps, rad = Math.ceil(sg * 2.5);
  const pts = m.map((p, j) => {
    let sw = 0, sx = 0, sy = 0;
    for (let k = j; k >= 0 && p.i - m[k].i <= rad; k--) { const w = Math.exp(-((p.i - m[k].i) ** 2) / (2 * sg * sg)); sw += w; sx += w * m[k].x; sy += w * m[k].y; }
    for (let k = j + 1; k < m.length && m[k].i - p.i <= rad; k++) { const w = Math.exp(-((m[k].i - p.i) ** 2) / (2 * sg * sg)); sw += w; sx += w * m[k].x; sy += w * m[k].y; }
    return { i: p.i, x: sx / sw, y: sy / sw };
  });
  d._hp = { src: d.frames, pts };
  return pts;
}

function overlay(id) {
  const r = R[id], d = D[id];
  if (!d || !d.w) { r.sk.style.display = 'none'; $('#ck' + id).textContent = ''; return; }
  const t = r.vd.currentTime || 0;
  $('#ck' + id).textContent = fmt(t - impOf(id));
  // 골격선과 손 궤적은 같은 층이지만 따로 켜고 끔(하나라도 켜져 있으면 층을 보임)
  if (!(st.skel || st.trace) || !d.frames) { r.sk.style.display = 'none'; return; }
  let n = Math.max(0, Math.min(d.frames.length - 1, Math.floor(t * d.fps)));
  let f = d.frames[n];
  for (let k = 1; !f && k <= 8; k++) f = d.frames[n - k] || d.frames[n + k];
  if (!f) { r.sk.style.display = 'none'; return; }
  r.sk.style.display = '';
  const X = q => q[0] * d.w, Y = q => q[1] * d.h;
  const sk = st.skel ? '' : 'none';
  BONES.forEach(([a, b], i) => { const e = r.bones[i]; e.style.display = sk; e.setAttribute('x1', X(f[a])); e.setAttribute('y1', Y(f[a])); e.setAttribute('x2', X(f[b])); e.setAttribute('y2', Y(f[b])); });
  f.forEach((q, i) => { r.dots[i].setAttribute('cx', X(q)); r.dots[i].setAttribute('cy', Y(q)); r.dots[i].style.display = i === 0 ? 'none' : sk; });
  if (st.trace && d.keys) {
    const a = Math.floor(d.keys.addr * d.fps), pts = [];
    for (const p of handPath(d)) if (p.i >= a && p.i <= n) pts.push((p.x * d.w).toFixed(1) + ',' + (p.y * d.h).toFixed(1));
    r.trace.setAttribute('points', pts.join(' ')); r.trace.style.display = '';
  } else r.trace.style.display = 'none';
}

function range() {
  const L = IDS.filter(ready).map(id => { const i = impOf(id), sh = id === 'B' ? shiftB() : 0; return { lo: -i - sh, hi: (D[id].dur || i + 1) - i - 0.05 - sh }; });
  // 타임라인은 어드레스(두 영상 중 이른 쪽) 1.5초 전부터 — 준비 단계도 재생에 포함. 분석이 안 된 영상뿐이면 임팩트 −1.6초
  const ad = [], ra = rel('A'), rb = rel('B');
  if (ra && ready('A')) ad.push(ra.addr - st.p.A.off);
  if (rb && ready('B')) ad.push((rb.addr - shiftB()) - st.p.B.off);
  TA = ad.length ? Math.min(...ad) : null;
  const start = TA != null ? TA - 1.5 : -1.6;
  if (L.length) { T0 = Math.max(start, ...L.map(x => x.lo)); T1 = Math.min(1.3, ...L.map(x => x.hi)); }
  if (toAddr) { st.t = TA ?? 0; toAddr = false; } // 영상을 열면 손잡이를 어드레스에
  if (T1 <= T0) T1 = T0 + 0.1;
  const sc = $('#scrub'); sc.min = T0; sc.max = T1;
  st.t = Math.max(T0, Math.min(T1, st.t));
  const pc = v => Math.max(0, Math.min(100, (v - T0) / (T1 - T0) * 100)).toFixed(2) + '%';
  $('#impLine').style.left = pc(0);
  const a = rel('A'), b = rel('B'), h = [];
  for (const n of ['addr', 'top', 'imp', 'fin']) {
    if (a) h.push(`<i class="mk a" style="left:${pc(a[n] - st.p.A.off)}"></i>`);
    if (b) { const tb = b[n] - shiftB(); h.push(`<i class="mk b" style="left:${pc(tb - st.p.B.off)}"></i>`); }
  }
  $('#marks').innerHTML = h.join('');
}

function ui() {
  IDS.forEach(id => {
    const p = st.p[id], d = D[id];
    const nm = d ? d.name.replace(/\.[^.]+$/, '') : '';
    $('#nm' + id).textContent = d ? (nm.length > 14 ? '…' + nm.slice(-12) : nm) : '';
    $('#sb' + id).hidden = !p.det; $('#stp' + id).hidden = !p.det;
    // 자동 분석이 실패했거나 스윙이 여러 개 찍힌 영상에만 '여기가 임팩트'를 보임
    $('#hr' + id).hidden = !(d && d.w && (!d.keys || d.keys.swings > 1));
    const f = Math.round(p.off * fps(id)); $('#of' + id).textContent = '보정 ' + (f > 0 ? '+' : '') + f;
    document.querySelectorAll(`.pc [data-p=${id}]`).forEach(b => { if (b.dataset.a !== 'load') b.disabled = !ready(id); });
    $('#sy' + id).disabled = !ready(id) || !p.det; // Sync는 따로 재생(Single) 중일 때만
  });
  $('#playBtn').textContent = st.playing ? '❚❚ 멈춤' : '▶ 함께 재생';
  $('#mAddr').setAttribute('aria-pressed', st.mode === 'addr');
  $('#mImpact').setAttribute('aria-pressed', st.mode === 'impact');
  $('#mTop').setAttribute('aria-pressed', st.mode === 'top');
  document.querySelectorAll('#tools [data-a=tool]').forEach(b => b.setAttribute('aria-pressed', b.dataset.k === st.tool));
  document.querySelectorAll('#posChips button').forEach(b => b.setAttribute('aria-pressed', b.dataset.k === st.pos));
  $('#app').classList.toggle('drawing', st.tool !== 'view');
  $('#toolHint').textContent = {
    view: '보기 모드: 화면을 눌러도 그려지지 않습니다.', line: '선: 영상 위에서 끌어서 긋습니다.',
    angle: '각도: 세 점을 차례로 누릅니다. 두 번째 점이 꼭짓점입니다.', circle: '원: 가운데를 누르고 끌어서 크기를 정합니다.',
    base: '기준선: 끌어서 긋습니다. 재생 내내 그 자리에 남아 머리·엉덩이가 얼마나 움직이는지 봅니다.',
    erase: '지우개: 지울 선·원·각도를 누릅니다. A·B 어느 화면이든 됩니다.'
  }[st.tool];
  $('#oSkel').checked = st.skel; $('#oZoom').checked = st.zoom; $('#oTrace').checked = st.trace; $('#oPlane').checked = st.plane;
  $('#speed').value = String(st.speed);
}

const ang = (a, v, b) => { const x1 = a[0] - v[0], y1 = a[1] - v[1], x2 = b[0] - v[0], y2 = b[1] - v[1]; const c = (x1 * x2 + y1 * y2) / ((Math.hypot(x1, y1) * Math.hypot(x2, y2)) || 1); return Math.acos(Math.max(-1, Math.min(1, c))) * 180 / Math.PI; };
function metrics() {
  const box = $('#metrics'), A = st.p.A, B = st.p.B;
  const msg = t => { box.textContent = ''; const w = document.createElement('div'); w.className = 'warn'; w.textContent = t; box.appendChild(w); };
  if (!ready('A') || !ready('B')) return msg('두 영상을 모두 고르면 자세별 수치를 비교합니다.');
  const val = id => {
    const d = D[id]; if (!d.frames || !d.keys) return null;
    const P = k => { const i = Math.floor((d.keys[k] - (k === 'imp' ? d.keys.imp - impOf(id) : 0)) * d.fps); let f = d.frames[i]; for (let j = 1; !f && j < 6; j++) f = d.frames[i - j] || d.frames[i + j]; return f && f.map(q => [q[0] * d.w, q[1] * d.h]); };
    const f = P(st.pos), f0 = P('addr'); if (!f || !f0) return null;
    const mid = (g, a, b) => [(g[a][0] + g[b][0]) / 2, (g[a][1] + g[b][1]) / 2];
    const body = mid(f0, 11, 12)[1] - f0[0][1], cm = 165 / body;
    const sh = mid(f, 1, 2), hp = mid(f, 7, 8);
    return [Math.atan2(Math.abs(sh[0] - hp[0]), hp[1] - sh[1]) * 180 / Math.PI, (f[0][0] - f0[0][0]) * cm, (hp[0] - mid(f0, 7, 8)[0]) * cm, ang(f[1], f[3], f[5]), ang(f[7], f[9], f[11])];
  };
  const a = val('A'), b = val('B');
  if (!a || !b) return msg('자동 분석이 안 된 영상이 있어 수치를 비교하지 않습니다.');
  const names = [['척추 기울기', '°', 6], ['머리 좌우 이동', 'cm', 4], ['골반 좌우 이동', 'cm', 4], ['왼팔 팔꿈치', '°', 15], ['왼무릎', '°', 12]];
  box.innerHTML = '<table><thead><tr><th>항목</th><th>A</th><th>B</th><th>B−A</th></tr></thead><tbody>' + names.map(([n, u, th], i) => { const d = b[i] - a[i]; return `<tr><td>${n}</td><td>${a[i].toFixed(1)}${u}</td><td>${b[i].toFixed(1)}${u}</td><td class="${Math.abs(d) > th ? 'hi' : ''}">${d > 0 ? '+' : ''}${d.toFixed(1)}${u}</td></tr>`; }).join('') + '</tbody></table>';
}

// ---- 그리기
// ---- 손으로 확대·이동: 두 손가락 벌리기/좁히기, 마우스 휠, 보기 모드에서 끌기, 두 번 누르면 원래대로
function setView(id, z, cx, cy) {
  const r = R[id], d = D[id], L = r.L; if (!d || !L) return;
  const zmin = Math.min(1, Math.min(L.sw / d.w, L.sh / d.h) / L.s0); // 영상 전체가 보일 때까지만 축소
  z = Math.max(zmin, Math.min(8, z));
  r.u = { z, cx: Math.max(0, Math.min(d.w, cx)), cy: Math.max(0, Math.min(d.h, cy)) };
  layout(id);
}
function zoomAt(id, C, k) {
  const L = R[id].L; if (!L) return;
  const wx = (C[0] - L.ox) / L.s, wy = (C[1] - L.oy) / L.s; // 손가락 아래 영상 지점은 그대로 둠
  const z = L.s / L.s0 * k, s = L.s0 * z;
  setView(id, z, (L.sw / 2 - (C[0] - wx * s)) / s, (L.sh / 2 - (C[1] - wy * s)) / s);
}
function panBy(id, dx, dy) {
  const L = R[id].L; if (!L) return;
  setView(id, L.s / L.s0, (L.sw / 2 - L.ox - dx) / L.s, (L.sh / 2 - L.oy - dy) / L.s);
}
function resetView(id) { if (R[id]) { R[id].u = null; layout(id); } }
function gestures(id) {
  const r = R[id], el = r.st, pts = new Map();
  let tap = 0, moved = 0;
  const at = e => { const b = el.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; };
  const skip = e => !ready(id) || e.target.closest('button') || !$('#ov' + id).hidden;
  el.addEventListener('pointerdown', e => {
    if (skip(e)) return;
    pts.set(e.pointerId, at(e)); moved = 0;
    if (pts.size === 2) {
      // 그리던 중에 두 번째 손가락이 닿으면 그리기를 취소하고 확대로 넘어감
      e.stopPropagation();
      if (tmp && tmp.id === id) { tmp = null; dragging = false; drawD(id); }
    }
    if (st.tool === 'view' || pts.size === 2) try { el.setPointerCapture(e.pointerId); } catch { /* 일부 브라우저 */ }
  }, true);
  el.addEventListener('pointermove', e => {
    if (!pts.has(e.pointerId)) return;
    const q = at(e), o = pts.get(e.pointerId);
    if (pts.size >= 2) {
      const [a, b] = [...pts.values()], other = a === o ? b : a;
      const d0 = Math.hypot(o[0] - other[0], o[1] - other[1]), d1 = Math.hypot(q[0] - other[0], q[1] - other[1]);
      const m0 = [(o[0] + other[0]) / 2, (o[1] + other[1]) / 2], m1 = [(q[0] + other[0]) / 2, (q[1] + other[1]) / 2];
      panBy(id, m1[0] - m0[0], m1[1] - m0[1]);
      if (d0 > 10) zoomAt(id, m1, d1 / d0);
      e.preventDefault();
    } else if (st.tool === 'view') {
      panBy(id, q[0] - o[0], q[1] - o[1]);
    }
    moved += Math.hypot(q[0] - o[0], q[1] - o[1]);
    pts.set(e.pointerId, q);
  });
  const end = e => {
    if (!pts.has(e.pointerId)) return;
    const single = pts.size === 1;
    pts.delete(e.pointerId);
    // 보기 모드에서 짧게 두 번 누르면 원래대로
    if (e.type === 'pointerup' && single && st.tool === 'view' && moved < 8) {
      const now = Date.now(); if (now - tap < 320) { resetView(id); tap = 0; } else tap = now;
    }
  };
  el.addEventListener('pointerup', end);
  el.addEventListener('pointercancel', end);
  el.addEventListener('wheel', e => {
    if (!ready(id) || !$('#ov' + id).hidden) return;
    e.preventDefault();
    zoomAt(id, at(e), Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015)));
  }, { passive: false });
  el.addEventListener('gesturestart', e => e.preventDefault()); // 아이폰 Safari 페이지 확대 막기
}

const pt = (e, id) => { const r = R[id], b = r.st.getBoundingClientRect(); return [(e.clientX - b.left - r.L.ox) / r.L.s, (e.clientY - b.top - r.L.oy) / r.L.s]; };
function down(e, id) {
  if (st.tool === 'view' || !R[id].L) return;
  e.preventDefault(); st.last = id; const q = pt(e, id);
  if (st.tool === 'erase') {
    const seg = (p, a, b) => { const dx = b[0] - a[0], dy = b[1] - a[1], l = dx * dx + dy * dy || 1, u = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l)); return Math.hypot(p[0] - a[0] - u * dx, p[1] - a[1] - u * dy); };
    const dist = it => it.k === 'circle' ? Math.abs(Math.hypot(q[0] - it.p[0][0], q[1] - it.p[0][1]) - Math.hypot(it.p[1][0] - it.p[0][0], it.p[1][1] - it.p[0][1]))
      : it.k === 'angle' ? Math.min(seg(q, it.p[0], it.p[1]), seg(q, it.p[1], it.p[2])) : seg(q, it.p[0], it.p[1]);
    let bi = -1, bd = 18 / R[id].L.s;
    st.dr[id].forEach((it, i) => { const d = dist(it); if (d < bd) { bd = d; bi = i; } });
    if (bi >= 0) { st.dr[id].splice(bi, 1); drawD(id); persist(); }
    return;
  }
  if (st.tool === 'angle') {
    if (!tmp || tmp.id !== id || tmp.k !== 'angle') tmp = { id, k: 'angle', p: [q] }; else tmp.p.push(q);
    if (tmp.p.length === 3) { st.dr[id].push({ k: 'angle', p: tmp.p }); tmp = null; persist(); }
    drawD(id); return;
  }
  tmp = { id, k: st.tool, p: [q, q] }; dragging = true;
  try { R[id].dr.setPointerCapture(e.pointerId); } catch { /* 일부 브라우저 */ }
  drawD(id);
}
function move(e, id) {
  if (!tmp || tmp.id !== id) return; const q = pt(e, id);
  if (tmp.k === 'angle') { tmp.h = q; drawD(id); return; }
  if (dragging) { tmp.p[1] = q; drawD(id); }
}
function up(e, id) {
  if (!tmp || tmp.id !== id || tmp.k === 'angle') return;
  dragging = false; const [a, b] = tmp.p;
  if (Math.hypot(a[0] - b[0], a[1] - b[1]) * R[id].L.s > 6) { st.dr[id].push({ k: tmp.k, p: [a, b] }); persist(); }
  tmp = null; drawD(id);
}
function drawD(id) {
  const r = R[id]; if (!r || !r.L) return;
  const g = r.dr; g.textContent = '';
  const d = D[id], s = r.L.s;
  if (!st.zoom && d && d.crop) { const c = d.crop.slice(); if (st.p[id].mir) c[0] = d.w - c[0] - c[2]; mk('rect', { x: c[0], y: c[1], width: c[2], height: c[3], fill: 'none', stroke: '#fff', 'stroke-dasharray': `${6 / s} ${4 / s}`, 'stroke-width': 2 / s }, g); }
  const items = st.dr[id].slice(); if (tmp && tmp.id === id) items.push(tmp);
  const ln = (a, b, col, dash) => mk('line', { x1: a[0], y1: a[1], x2: b[0], y2: b[1], stroke: col, 'stroke-dasharray': dash ? `${8 / s} ${6 / s}` : '' }, g);
  for (const it of items) {
    const p = it.p;
    if (it.k === 'line') ln(p[0], p[1], '#ff5a36');
    else if (it.k === 'base') ln(p[0], p[1], '#ffffff', 1);
    else if (it.k === 'circle') mk('circle', { class: 'o', cx: p[0][0], cy: p[0][1], r: Math.hypot(p[1][0] - p[0][0], p[1][1] - p[0][1]), stroke: '#ffd23f' }, g);
    else if (it.k === 'angle') {
      const q = p.slice(); if (it.h && q.length < 3) q.push(it.h);
      for (let i = 1; i < q.length; i++) ln(q[i - 1], q[i], '#ff5a36');
      q.forEach(o => mk('circle', { cx: o[0], cy: o[1], r: 4 / s, fill: '#ff5a36' }, g));
      if (q.length === 3) { const t = mk('text', { x: q[1][0] + 8 / s, y: q[1][1] - 8 / s, fill: '#fff', 'font-size': 16 / s, 'font-weight': 700, stroke: '#000', 'stroke-width': 3 / s, 'paint-order': 'stroke' }, g); t.textContent = ang(q[0], q[1], q[2]).toFixed(0) + '°'; }
    }
  }
}

function toast(m) { const t = $('#toast'); t.textContent = m; t.hidden = false; clearTimeout(toast.h); toast.h = setTimeout(() => { t.hidden = true; }, 2800); }

// ---- 저장 (영상 식별값별 보정·각도·그림 + 화면 설정)
function persist() {
  const panes = saved.panes || {};
  IDS.forEach(id => { const p = st.p[id]; if (p.fp) panes[p.fp] = { off: p.off, imp: p.imp, view: p.view, mir: p.mir, dr: st.dr[id] }; });
  const keys = Object.keys(panes); if (keys.length > 60) keys.slice(0, keys.length - 60).forEach(k => delete panes[k]);
  saved.panes = panes;
  saved.last = { A: D.A && D.A.name, B: D.B && D.B.name };
  saved.ui = { mode: st.mode, speed: st.speed, skel: st.skel, zoom: st.zoom, trace: st.trace, plane: st.plane, pos: st.pos };
  saveState(saved);
  // 올려 둔 영상이면 보정·그림을 클라우드에도 저장(잠시 모았다가 한 번에)
  IDS.forEach(id => {
    const d = D[id]; if (!d || !d.rowId) return;
    clearTimeout(cloudTimer[id]);
    const p = st.p[id], s = { off: p.off, imp: p.imp, view: p.view, mir: p.mir, dr: st.dr[id] };
    cloudTimer[id] = setTimeout(() => cloud.saveSettings(d.rowId, s).catch(() => toast('클라우드 저장 실패 — 이 기기에는 저장됨')), 1500);
  });
}
const cloudTimer = {};

// ---- 클라우드: 로그인·내 영상·올리기
let user = null;
const sheet = (title, html) => { $('#shT').textContent = title; $('#shBody').innerHTML = html; $('#sheet').hidden = false; };
const closeSheet = () => { $('#sheet').hidden = true; };
function authUI() {
  $('#loginBtn').textContent = user ? '로그아웃' : '로그인';
  $('#loginBtn').dataset.a = user ? 'logout' : 'login';
  $('#mineBtn').hidden = !user;
  document.querySelectorAll('.cl').forEach(b => { b.hidden = !user; });
}
function loginSheet() {
  sheet('로그인', `<p class="note">초대받은 이메일만 로그인할 수 있습니다. 비밀번호 없이, 메일로 온 링크를 누르면 로그인됩니다.<br>영상 비교는 로그인 없이도 쓸 수 있습니다. 로그인은 영상을 올려 두고 다른 기기에서 볼 때만 필요합니다.</p>
  <form id="lf" class="row" style="margin-top:10px"><input type="email" id="em" required autocomplete="email" placeholder="이메일 주소" aria-label="이메일 주소"><button class="big" type="submit">로그인 링크 받기</button></form><p class="note" id="lm" role="status"></p>`);
  $('#lf').addEventListener('submit', async e => {
    e.preventDefault(); const m = $('#lm'); m.textContent = '보내는 중…';
    try { await cloud.sendLink($('#em').value.trim()); m.textContent = '메일을 보냈습니다. 이 기기에서 메일의 링크를 눌러 주세요.'; }
    catch (err) { m.textContent = '실패: ' + err.message; }
  });
}
async function mineSheet() {
  sheet('내 영상', '<p class="note">불러오는 중…</p>');
  try {
    const rows = await cloud.list();
    $('#shBody').innerHTML = rows.length ? rows.map(r => `<div class="item"><div><b>${esc(r.name)}</b><small>${esc(new Date(r.created_at).toLocaleDateString())} · ${(r.duration || 0).toFixed(1)}초 · ${(r.size_bytes / 1048576).toFixed(1)}MB</small></div>
      <button data-a="openc" data-p="A" data-k="${esc(r.id)}">A에 열기</button><button data-a="openc" data-p="B" data-k="${esc(r.id)}">B에 열기</button><button data-a="delc" data-k="${esc(r.id)}">삭제</button></div>`).join('')
      : '<p class="note">올려 둔 영상이 없습니다. 영상을 고른 뒤 화면 아래 "☁ 올리기"를 누르세요.</p>';
  } catch (e) { $('#shBody').innerHTML = `<p class="note">목록을 불러오지 못했습니다: ${esc(e.message)}</p>`; }
}
async function openCloud(id, rowId) {
  closeSheet();
  showOv(id, '<div><b>내려받는 중…</b></div>');
  try {
    const { row, blob } = await cloud.open(rowId);
    const file = new File([blob], row.name, { type: blob.type });
    await loadFile(id, file, { rowId, analysis: row.analysis, settings: row.settings, duration: row.duration });
  } catch (e) { showOv(id, `<div><b>불러오지 못했습니다</b><br><small>${esc(e.message)}</small><br><br><button class="big" data-a="ok" data-p="${id}">닫기</button></div>`); }
}
const upData = {};
async function startUpload(id) {
  const d = D[id], v = R[id].vd;
  if (!d || !d.w) return;
  if (d.rowId) { toast('이미 올려 둔 영상입니다'); return; }
  st.playing = false; st.p[id].det = false;
  showOv(id, '<div><b>올릴 영상 만드는 중 0%</b><div class="pg"><i></i></div><small>스윙 구간만, 확대 범위만 잘라 다시 압축합니다</small></div>');
  const busy = $('#ov' + id); busy.dataset.busy = '1';
  try {
    const out = await cloud.compress(v, d, f => { const o = $('#ov' + id); o.querySelector('b').textContent = `올릴 영상 만드는 중 ${Math.round(Math.min(1, f) * 100)}%`; o.querySelector('.pg i').style.width = Math.min(100, f * 100) + '%'; });
    const p = st.p[id];
    upData[id] = { out, rebased: cloud.rebase(d, { off: p.off, imp: p.imp, view: p.view, mir: p.mir, dr: st.dr[id] }, out) };
    const url = URL.createObjectURL(out.blob);
    showOv(id, `<div><b>올릴 준비가 됐습니다</b><br><small>${(out.s1 - out.s0).toFixed(1)}초 · ${out.outW}×${out.outH} · ${(out.blob.size / 1048576).toFixed(1)}MB (원본 ${d.name})</small>
      <video src="${url}" controls muted playsinline style="width:100%;max-height:40vh;margin:8px 0;background:#000"></video>
      <div class="row" style="justify-content:center"><button class="big" data-a="upgo" data-p="${id}">올리기</button><button data-a="upno" data-p="${id}">취소</button></div></div>`);
  } catch (e) {
    showOv(id, `<div><b>만들지 못했습니다</b><br><small>${esc(e.message)}</small><br><br><button class="big" data-a="ok" data-p="${id}">닫기</button></div>`);
  } finally { delete busy.dataset.busy; sync(true); }
}
async function finishUpload(id) {
  const u = upData[id]; if (!u) return;
  showOv(id, '<div><b>올리는 중…</b></div>');
  try {
    await cloud.upload(D[id].name, u.out, u.rebased, u.out.s1 - u.out.s0);
    delete upData[id];
    showOv(id, '<div><b>올렸습니다</b><br><small>위쪽 "☁ 내 영상"에서 다른 기기로도 열 수 있습니다</small><br><br><button class="big" data-a="ok" data-p="${id}">닫기</button></div>'.replace('${id}', id));
  } catch (e) {
    showOv(id, `<div><b>올리지 못했습니다</b><br><small>${esc(e.message)}</small><br><br><button class="big" data-a="upgo" data-p="${id}">다시 시도</button><button data-a="upno" data-p="${id}">취소</button></div>`);
  }
}

// ---- 영상 불러오기와 분석
const seq = { A: 0, B: 0 };
async function loadFile(id, file, src) {
  const v = R[id].vd, my = ++seq[id];
  const stale = () => my !== seq[id]; // 그사이 다른 영상을 골랐으면 이 작업은 버림
  cancel[id] = false;
  if (D[id] && D[id].url) URL.revokeObjectURL(D[id].url);
  const d = { name: file.name, url: URL.createObjectURL(file) };
  D[id] = d;
  Object.assign(st.p[id], blankPane()); st.dr[id] = [];
  showOv(id, '<div><b>영상 여는 중…</b></div>');
  v.src = d.url;
  try {
    await new Promise((res, rej) => { v.onloadeddata = res; v.onerror = () => rej(new Error('열 수 없는 형식')); setTimeout(() => rej(new Error('시간 초과')), 15000); });
    if (!v.videoWidth) throw new Error('화면 크기를 알 수 없음');
  } catch (e) {
    D[id] = null; ui();
    showOv(id, `<div><b>이 영상을 열 수 없습니다</b><br><small>${esc(e.message)}<br>아이폰 HEVC 영상은 일부 기기에서 안 열립니다.<br>아이폰 설정 → 카메라 → 포맷 → 호환성 우선으로 찍어 주세요.</small><br><br><button class="big" data-a="load" data-p="${id}">다른 영상 고르기</button></div>`);
    return;
  }
  // 브라우저 녹화로 만든 영상은 길이 정보가 없을 수 있음 → 저장해 둔 길이 사용
  d.dur = isFinite(v.duration) ? v.duration : (src && src.duration) || 0;
  d.fp = src ? 'cloud:' + src.rowId : fingerprint(file, d.dur); st.p[id].fp = d.fp;
  d.rowId = src ? src.rowId : null;
  let a = src ? src.analysis : await getAnalysis(d.fp);
  if (stale()) return;
  const cached = !src && !!a; // 이 기기에 저장해 둔 분석을 씀 → 확인창에 '다시 분석'을 보임
  if (!a) a = await runAnalysis(id, v, stale);
  if (!a || stale()) return;
  Object.assign(d, a);
  const old = src ? src.settings : saved.panes && saved.panes[d.fp];
  // 저장된 옛 분석도 지금 규칙(어드레스 = 채가 떨어지기 직전, 확대에 골프채 포함)으로 다시 계산.
  // 전에 '여기가 임팩트'로 고른 스윙이 있으면 그 스윙으로
  if (d.frames) { d.keys = findKeys(d.frames, d.fps, d.h, d.w, old && old.imp != null ? old.imp : null) || d.keys; d.crop = findCrop(d.frames, d.w, d.h, d.fps, d.keys); }
  R[id].u = null;
  if (old) { Object.assign(st.p[id], { off: old.off || 0, imp: old.imp ?? null, view: '측면', mir: false }); st.dr[id] = old.dr || []; }
  st.playing = false; toAddr = true; // 손잡이는 어드레스 위치에서 시작(타임라인은 준비 단계부터)
  refresh(); persist();
  planeFor(id, d, stale);
  resultOv(id, { old: !!old, cached });
}
// 분석 결과 확인창. cached = 저장해 둔 분석을 쓴 경우(다시 분석 버튼을 보임)
function resultOv(id, { old = false, cached = false, redone = false } = {}) {
  const d = D[id], k = d.keys;
  const redo = cached ? `<button data-a="redo" data-p="${id}">다시 분석</button>` : '';
  const note = cached ? '<br>예전에 분석해 둔 결과입니다. 이상하면 "다시 분석"을 누르세요' : '';
  if (k) {
    showOv(id, `<div><b>${redone ? '다시 분석했습니다' : '임팩트를 찾았습니다'}</b><br><small>${k.imp.toFixed(2)}초 · 신뢰도 ${k.conf}${k.swings > 1 ? ` · 스윙 후보 ${k.swings}개 중 가장 뚜렷한 것<br>다른 스윙이면 "Single ▶"·◀ ▶로 그 스윙의 임팩트 장면을 찾아 아래 "여기가 임팩트"를 누르세요` : ''}<br>틀리면 아래 −1/+1로 한 프레임씩 고치세요${old ? '<br>지난번 작업(보정·그림)을 복원했습니다' : ''}${note}</small><br><br><div class="row" style="justify-content:center"><button class="big" data-a="ok" data-p="${id}">확정</button>${redo}</div></div>`);
  } else {
    showOv(id, `<div><b>${d.frames ? '스윙을 찾지 못했습니다' : '자동 분석을 못 했습니다'}</b><br><small>${esc(d.err || '손이 올라갔다 내려오는 동작이 뚜렷하지 않습니다.')}<br>"Single ▶"과 ◀ ▶로 임팩트 장면을 찾은 뒤<br>아래 "여기가 임팩트"를 누르면 그 장면에 맞춰 함께 재생합니다.<br>(어드레스·탑 맞춤과 기준선은 쓸 수 없습니다)${note}</small><br><br><div class="row" style="justify-content:center"><button class="big" data-a="ok" data-p="${id}">알겠습니다</button>${redo}</div></div>`);
  }
}
// 열려 있는 영상을 그 자리에서 다시 분석(보정·그림은 유지, 저장된 분석을 새것으로 바꿈)
async function reanalyze(id) {
  const d = D[id]; if (!d || !d.w || d.rowId) return;
  const my = ++seq[id], stale = () => my !== seq[id], p = st.p[id];
  st.playing = false; p.det = false; cancel[id] = false;
  const a = await runAnalysis(id, R[id].vd, stale);
  if (!a || stale()) return;
  Object.assign(d, a);
  if (d.frames) { d.keys = findKeys(d.frames, d.fps, d.h, d.w, p.imp) || null; d.crop = findCrop(d.frames, d.w, d.h, d.fps, d.keys); }
  R[id].u = null; toAddr = true;
  refresh(); persist();
  planeFor(id, d, stale);
  resultOv(id, { redone: true });
}
async function runAnalysis(id, v, stale) {
  const prog = (f, m) => !stale() && showOv(id, `<div><b>자세 분석 중 ${Math.round(f * 100)}%</b><div class="pg"><i style="width:${(f * 100).toFixed(0)}%"></i></div><small>${esc(m)}</small><br><br><button data-a="cancel" data-p="${id}">취소하고 직접 지정</button></div>`);
  prog(0, '분석 도구 준비 중(처음 한 번 약 10MB 내려받음)');
  let f = 30;
  try { f = await estimateFps(v); } catch { /* 30 가정 */ }
  try {
    const a = await analyze(v, f, prog, () => cancel[id] || stale());
    if (stale()) return null;
    await putAnalysis(st.p[id].fp, a);
    return a;
  } catch (e) {
    if (stale()) return null;
    const W = v.videoWidth, H = v.videoHeight;
    return { fps: f, w: W, h: H, n: Math.floor(v.duration * f), frames: null, keys: null, crop: [0, 0, W, H], err: e.message };
  }
}

function act(a, id, b) {
  const p = id ? st.p[id] : null;
  switch (a) {
    case 'play': st.playing = !st.playing; if (st.playing && st.t >= T1 - 0.01) st.t = T0; break;
    case 'back': st.playing = false; st.t = Math.max(T0, st.t - 1 / fps('A')); break;
    case 'fwd': st.playing = false; st.t = Math.min(T1, st.t + 1 / fps('A')); break;
    case 'mode': { // 그 자세에 맞추고 재생 위치도 그 자세로(거기서 바로 볼 수 있게)
      st.mode = b.dataset.k; st.playing = false;
      const r = rel('A') || rel('B'), k = KEY[st.mode];
      if (r) st.t = r[k] - (rel('A') ? st.p.A.off : st.p.B.off); else toast('자동 분석된 영상이 없습니다');
      if (st.mode !== 'impact' && r && !(rel('A') && rel('B'))) toast('두 영상 모두 자동 분석이 돼야 두 영상을 그 자세에 맞춥니다');
      break;
    }
    case 'solo': if (!p.det) { p.det = true; p.play = true; } else p.play = !p.play; break;
    case 'sync': p.det = false; p.play = false; break;
    case 'redo': reanalyze(id); return;
    case 'here': { // 지금 보이는 장면을 임팩트로. 스윙이 여러 개면 그 스윙의 어드레스·탑·기준선도 다시 찾음
      const d = D[id], t = R[id].vd.currentTime;
      p.imp = t; p.off = 0; p.det = false; p.play = false; st.playing = false; st.mode = 'impact'; st.t = 0;
      if (d.frames) { const k = findKeys(d.frames, d.fps, d.h, d.w, t); if (k) { d.keys = k; d.crop = findCrop(d.frames, d.w, d.h, d.fps, k); R[id].u = null; planeFor(id, d, () => false); } }
      toast(id + '의 임팩트를 지금 장면으로 정했습니다');
      break;
    }
    case 'sb': p.play = false; R[id].vd.currentTime = Math.max(0, R[id].vd.currentTime - 1 / fps(id)); return;
    case 'sf': p.play = false; R[id].vd.currentTime = R[id].vd.currentTime + 1 / fps(id); return;
    case 'n-': p.off -= 1 / fps(id); break;
    case 'n+': p.off += 1 / fps(id); break;
    case 'zr': resetView(id); return;
    case 'tool': st.tool = b.dataset.k; tmp = null; IDS.forEach(drawD); break;
    case 'undo': if (tmp) tmp = null; else st.dr[st.last].pop(); break;
    case 'clear': st.dr[id] = []; tmp = null; toast(id + ' 화면의 그림을 모두 지웠습니다'); break;
    case 'copy': {
      const o = st.last === 'A' ? 'B' : 'A', da = D[st.last], db = D[o];
      if (!da || !db) { toast('두 영상을 모두 골라야 복사할 수 있습니다'); return; }
      const ca = st.zoom ? da.crop : [0, 0, da.w, da.h], cb = st.zoom ? db.crop : [0, 0, db.w, db.h], sx = cb[2] / ca[2];
      const tr = q => [(q[0] - ca[0]) * sx + cb[0], (q[1] - ca[1]) * sx + cb[1]];
      st.dr[o] = st.dr[o].concat(st.dr[st.last].map(it => ({ k: it.k, p: it.p.map(tr) })));
      toast(st.last + '의 그림을 ' + o + '의 같은 화면 위치로 복사했습니다'); break;
    }
    case 'pos': st.pos = b.dataset.k; break;
    case 'load': pending = id; $('#file').click(); return;
    case 'cancel': cancel[id] = true; return;
    case 'login': loginSheet(); return;
    case 'logout': cloud.signOut().then(() => toast('로그아웃했습니다')); return;
    case 'mine': mineSheet(); return;
    case 'close': closeSheet(); return;
    case 'openc': openCloud(id, b.dataset.k); return;
    case 'delc':
      if (b.dataset.sure) { b.disabled = true; cloud.remove(b.dataset.k).then(mineSheet).catch(e => toast('삭제 실패: ' + e.message)); }
      else { b.dataset.sure = '1'; b.textContent = '정말 삭제(되돌릴 수 없음)'; }
      return;
    case 'up': startUpload(id); return;
    case 'upgo': finishUpload(id); return;
    case 'upno': delete upData[id]; hideOv(id); return;
    case 'ok': hideOv(id); return;
  }
  refresh(); persist();
}

const lastSeek = { A: -1, B: -1 };
function sync(force) {
  IDS.forEach(id => {
    // 영상 여는 중·분석 중에는 건드리지 않음
    const ov = $('#ov' + id);
    if (!ready(id) || ov.dataset.busy || (!ov.hidden && /분석 중|여는 중|내려받는 중/.test(ov.textContent))) return;
    const r = R[id], p = st.p[id], v = r.vd;
    if (p.det) {
      if (p.play) {
        if (v.paused) { v.playbackRate = st.speed; v.play().catch(() => {}); }
        const k = rel(id);
        if (k && v.currentTime > impOf(id) + k.fin + 0.6) v.currentTime = Math.max(0, impOf(id) + k.addr - 0.4);
        if (!k && v.ended) v.currentTime = 0;
      } else if (!v.paused) v.pause();
      return;
    }
    const tg = Math.max(0, Math.min((v.duration || 99) - 0.02, target(id)));
    if (st.playing) {
      let pr = st.speed;
      pr = Math.max(0.0625, Math.min(4, pr));
      if (Math.abs(v.playbackRate - pr) > 0.01) v.playbackRate = pr;
      if (v.paused) v.play().catch(() => {});
      if (Math.abs(v.currentTime - tg) > 0.08) v.currentTime = tg;
    } else {
      if (!v.paused) v.pause();
      // 이동 중에 새 요청이 오면 마지막 것만 반영(폰에서 이동이 느릴 때 쌓이지 않게)
      if ((force || Math.abs(lastSeek[id] - tg) > 0.001) && !v.seeking) { if (Math.abs(v.currentTime - tg) > 0.004) v.currentTime = tg; lastSeek[id] = tg; }
    }
  });
}
function refresh() { IDS.forEach(layout); range(); ui(); metrics(); sync(true); }

let last = 0;
function loop(ts) {
  const dt = last ? Math.min(0.05, (ts - last) / 1000) : 0; last = ts;
  if (st.playing) { st.t += dt * st.speed; if (st.t > T1) st.t = T0; }
  sync(false);
  IDS.forEach(overlay);
  IDS.forEach(id => { $('#so' + id).textContent = st.p[id].det && st.p[id].play ? '❚❚ 멈춤' : 'Single ▶'; });
  if (document.activeElement !== $('#scrub') || st.playing) $('#scrub').value = st.t;
  $('#time').textContent = fmt(st.t);
  requestAnimationFrame(loop);
}

document.addEventListener('click', e => { const b = e.target.closest('[data-a]'); if (b && !b.disabled) act(b.dataset.a, b.dataset.p, b); });
document.addEventListener('keydown', e => {
  if (e.target.matches('input,select,textarea,button')) return;
  if (e.key === ' ') { e.preventDefault(); act('play'); }
  if (e.key === 'ArrowLeft') act('back');
  if (e.key === 'ArrowRight') act('fwd');
});
$('#scrub').addEventListener('input', e => { st.playing = false; st.t = +e.target.value; ui(); });
$('#speed').addEventListener('change', e => { st.speed = +e.target.value; persist(); });
$('#oSkel').addEventListener('change', e => { st.skel = e.target.checked; persist(); });
$('#oZoom').addEventListener('change', e => { st.zoom = e.target.checked; IDS.forEach(id => { R[id].u = null; layout(id); }); persist(); });
$('#oTrace').addEventListener('change', e => { st.trace = e.target.checked; persist(); });
$('#oPlane').addEventListener('change', e => { st.plane = e.target.checked; IDS.forEach(drawPlane); persist(); });
$('#file').addEventListener('change', e => { const f = e.target.files && e.target.files[0]; e.target.value = ''; if (f) loadFile(pending, f); });

$('#panes').innerHTML = IDS.map(paneHTML).join('');
IDS.forEach(build);
const ro = new ResizeObserver(() => IDS.forEach(layout));
IDS.forEach(id => ro.observe(R[id].st));
refresh();
requestAnimationFrame(loop);
$('#sheet').addEventListener('click', e => { if (e.target.id === 'sheet') closeSheet(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape') closeSheet(); });
// 로그인 상태(메일 링크로 돌아온 경우 포함). 연결 실패해도 영상 비교는 그대로 동작
// 2026-12-30 사용자 결정: 로그인·클라우드 저장은 지금 안 씀 → 버튼을 빼고 연결도 하지 않음(코드는 다시 쓸 때를 위해 둠)
// cloud.onAuth(u => { user = u; authUI(); }).then(() => cloud.currentUser()).then(u => { user = u; authUI(); }).catch(() => {});
// 다른 곳에서 쓰지 않지만 자동 확대 계산을 다시 쓸 때를 위해 내보냄
export { findCrop };
