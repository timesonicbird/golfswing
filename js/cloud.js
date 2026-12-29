// Supabase 연결: 로그인(메일 링크), 영상 올리기, 내 영상 목록.
// 아래 두 값은 브라우저에 공개되는 값이다(보안은 Supabase 행 수준 보안 규칙이 맡음).
const URL_ = 'https://nnwnizqovgydsbhnhawx.supabase.co';
const KEY = 'sb_publishable_IqEC4mhDj3csopwHWOwn0Q_B7RnWSmi';
const LIB = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.120.0/+esm';
const BUCKET = 'swings';
const MAX = 45 * 1048576;

let sbP = null;
function sb() {
  if (!sbP) sbP = import(LIB).then(m => m.createClient(URL_, KEY, { auth: { flowType: 'implicit', detectSessionInUrl: true, persistSession: true } }));
  sbP.catch(() => { sbP = null; });
  return sbP;
}

export async function currentUser() { const c = await sb(); const { data } = await c.auth.getUser(); return data.user || null; }
export async function onAuth(cb) { const c = await sb(); c.auth.onAuthStateChange((_e, s) => cb(s ? s.user : null)); }
export async function sendLink(email) {
  const c = await sb();
  const { error } = await c.auth.signInWithOtp({ email, options: { shouldCreateUser: false, emailRedirectTo: location.origin + location.pathname } });
  if (error) throw new Error(/not allowed|signups|not found|Signups/i.test(error.message) ? '초대된 이메일이 아닙니다' : error.message);
}
export async function signOut() { const c = await sb(); await c.auth.signOut(); }

export async function list() {
  const c = await sb();
  const { data, error } = await c.from('swings').select('id,name,size_bytes,duration,created_at').order('created_at', { ascending: false });
  if (error) throw error;
  return data;
}
export async function open(id) {
  const c = await sb();
  const { data: row, error } = await c.from('swings').select('*').eq('id', id).single();
  if (error) throw error;
  const { data: f, error: e2 } = await c.storage.from(BUCKET).download(row.path);
  if (e2) throw e2;
  return { row, blob: f };
}
export async function remove(id) {
  const c = await sb();
  const { data: row } = await c.from('swings').select('path').eq('id', id).single();
  if (row) await c.storage.from(BUCKET).remove([row.path]);
  const { error } = await c.from('swings').delete().eq('id', id);
  if (error) throw error;
}
export async function saveSettings(id, settings) {
  const c = await sb();
  await c.from('swings').update({ settings }).eq('id', id);
}

// 스윙 구간만, 확대 범위만 잘라 다시 압축 (브라우저 MediaRecorder, 실제 시간만큼 걸림)
export async function compress(v, d, onP) {
  const types = ['video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'];
  const mime = window.MediaRecorder && types.find(t => MediaRecorder.isTypeSupported(t));
  const cv = document.createElement('canvas');
  if (!mime || !cv.captureStream) throw new Error('이 브라우저는 영상 압축을 지원하지 않습니다');
  const k = d.keys;
  const s0 = Math.max(0, Math.floor(((k ? k.addr : 0) - 0.5) * d.fps) / d.fps);
  const s1 = Math.min(d.dur, (k ? k.fin : d.dur) + 0.6);
  const [cx, cy, cw, ch] = d.crop;
  const outH = Math.min(720, Math.round(ch)), outW = Math.round(outH * cw / ch / 2) * 2;
  cv.width = outW; cv.height = outH;
  const g = cv.getContext('2d');
  let bps = 3e6;
  for (let attempt = 0; attempt < 3; attempt++) {
    const blob = await record(v, cv, g, mime, bps, s0, s1, d, onP);
    if (blob.size <= MAX) return { blob, mime, s0, s1, outW, outH };
    bps /= 2;
  }
  throw new Error('45MB 아래로 줄이지 못했습니다. 더 짧은 영상을 골라 주세요');
}
async function record(v, cv, g, mime, bps, s0, s1, d, onP) {
  const [cx, cy, cw, ch] = d.crop;
  // 확대 범위가 영상 밖으로 나가면 영상 안쪽만 잘라 그린다(Safari는 범위 밖 원본 좌표를 받지 않음)
  const W = v.videoWidth, H = v.videoHeight, kx = cv.width / cw, ky = cv.height / ch;
  const x0 = Math.max(0, cx), y0 = Math.max(0, cy), x1 = Math.min(W, cx + cw), y1 = Math.min(H, cy + ch);
  const draw = () => {
    g.fillStyle = '#000'; g.fillRect(0, 0, cv.width, cv.height);
    if (x1 > x0 && y1 > y0) g.drawImage(v, x0, y0, x1 - x0, y1 - y0, (x0 - cx) * kx, (y0 - cy) * ky, (x1 - x0) * kx, (y1 - y0) * ky);
  };
  v.pause(); v.playbackRate = 1;
  await new Promise(r => { v.addEventListener('seeked', r, { once: true }); v.currentTime = s0; });
  const fps = Math.min(60, d.fps);
  const chunks = [], mr = new MediaRecorder(cv.captureStream(fps), { mimeType: mime, videoBitsPerSecond: bps });
  mr.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
  const stopped = new Promise(r => { mr.onstop = r; });
  draw(); mr.start(250);
  await v.play();
  await new Promise(res => {
    const step = () => {
      draw(); onP((v.currentTime - s0) / (s1 - s0));
      if (v.currentTime >= s1 || v.ended || v.paused) { res(); return; }
      'requestVideoFrameCallback' in v ? v.requestVideoFrameCallback(step) : requestAnimationFrame(step);
    };
    step();
  });
  v.pause(); mr.stop(); await stopped;
  return new Blob(chunks, { type: mime.split(';')[0] });
}

// 분석 결과·그림을 잘라 낸 영상 좌표로 옮긴다
export function rebase(d, settings, out) {
  const [cx, cy, cw, ch] = d.crop, { s0, outW, outH } = out;
  const sx = outW / cw, sy = outH / ch, f0 = Math.round(s0 * d.fps);
  const n = Math.round((out.s1 - s0) * d.fps);
  const frames = d.frames ? d.frames.slice(f0, f0 + n).map(f => f && f.map(p => [+((p[0] * d.w - cx) / cw).toFixed(4), +((p[1] * d.h - cy) / ch).toFixed(4), p[2]])) : null;
  const sh = t => t - s0;
  const keys = d.keys ? { ...d.keys, addr: sh(d.keys.addr), top: sh(d.keys.top), imp: sh(d.keys.imp), fin: sh(d.keys.fin) } : null;
  const pt = q => [(q[0] - cx) * sx, (q[1] - cy) * sy];
  return {
    analysis: { fps: d.fps, w: outW, h: outH, n, frames, keys, crop: [0, 0, outW, outH] },
    settings: { ...settings, imp: settings.imp != null ? sh(settings.imp) : null, dr: (settings.dr || []).map(it => ({ k: it.k, p: it.p.map(pt) })) }
  };
}

export async function upload(name, out, rebased, dur) {
  const c = await sb();
  const u = (await c.auth.getUser()).data.user;
  if (!u) throw new Error('로그인이 필요합니다');
  const id = crypto.randomUUID(), ext = out.mime.includes('mp4') ? 'mp4' : 'webm';
  const path = `${u.id}/${id}.${ext}`;
  const { error } = await c.storage.from(BUCKET).upload(path, out.blob, { contentType: out.mime.split(';')[0], upsert: false });
  if (error) throw error;
  const { error: e2 } = await c.from('swings').insert({ id, name, path, size_bytes: out.blob.size, duration: dur, analysis: rebased.analysis, settings: rebased.settings });
  if (e2) { await c.storage.from(BUCKET).remove([path]); throw e2; }
  return id;
}
