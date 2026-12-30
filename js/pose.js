// 브라우저 안 포즈 분석 (MediaPipe Pose Landmarker). 영상은 기기 밖으로 나가지 않는다.
import { findKeys, findCrop } from './detect.js?v=20261230f';

const MP = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.4.0';
const MODEL = 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/latest/pose_landmarker_lite.task';
// 코, 왼·오른어깨, 왼·오른팔꿈치, 왼·오른손목, 왼·오른엉덩이, 왼·오른무릎, 왼·오른발목
export const KEEP = [0, 11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28];

let plP = null;
export function loadPose() {
  if (!plP) {
    plP = (async () => {
      const mod = await import(MP + '/vision_bundle.mjs');
      const fs = await mod.FilesetResolver.forVisionTasks(MP + '/wasm');
      let last;
      for (const delegate of ['GPU', 'CPU']) {
        try {
          return await mod.PoseLandmarker.createFromOptions(fs, {
            baseOptions: { modelAssetPath: MODEL, delegate },
            runningMode: 'IMAGE', numPoses: 3,
            minPoseDetectionConfidence: 0.3, minPosePresenceConfidence: 0.3
          });
        } catch (e) { last = e; }
      }
      throw last;
    })();
    plP.catch(() => { plP = null; });
  }
  return plP;
}

// 재생하며 프레임 간격을 재서 fps 추정 (브라우저는 fps를 알려 주지 않음)
export async function estimateFps(v) {
  if (!('requestVideoFrameCallback' in v)) return 30;
  const ts = [];
  await new Promise(res => {
    const cb = (now, m) => { ts.push(m.mediaTime); if (ts.length < 14) v.requestVideoFrameCallback(cb); else res(); };
    v.requestVideoFrameCallback(cb);
    v.playbackRate = 1;
    v.play().catch(res);
    setTimeout(res, 1500);
  });
  v.pause();
  const d = [];
  for (let i = 1; i < ts.length; i++) { const x = ts[i] - ts[i - 1]; if (x > 0.001) d.push(x); }
  if (d.length < 3) return 30;
  d.sort((a, b) => a - b);
  const f = 1 / d[0];
  return [24, 25, 30, 50, 60, 120, 240].reduce((a, b) => Math.abs(b - f) < Math.abs(a - f) ? b : a);
}

const seekTo = (v, t) => new Promise(res => {
  const done = () => { clearTimeout(to); res(); };
  const to = setTimeout(done, 3000);
  v.addEventListener('seeked', done, { once: true });
  v.currentTime = t;
});

function pick(r) {
  let best = null, bs = 0;
  for (const p of r.landmarks || []) {
    const ys = KEEP.map(k => p[k].y);
    const s = Math.max(...ys) - Math.min(...ys);
    if (s > bs) { bs = s; best = p; }
  }
  return best ? KEEP.map(k => [+best[k].x.toFixed(4), +best[k].y.toFixed(4), +(best[k].visibility ?? 1).toFixed(2)]) : 0;
}

// 영상 전체 분석: 1차로 띄엄띄엄(초당 약 15장), 임팩트·탑 근처는 모든 프레임
export async function analyze(v, fps, onProgress, cancelled) {
  const pl = await loadPose();
  const W = v.videoWidth, H = v.videoHeight, n = Math.max(1, Math.floor(v.duration * fps));
  const frames = new Array(n).fill(null);
  const at = i => Math.min(v.duration - 0.001, (i + 0.5) / fps);
  const run = async i => {
    if (frames[i] !== null) return;
    await seekTo(v, at(i));
    frames[i] = pick(pl.detect(v));
  };
  const step = Math.max(1, Math.round(fps / 15));
  const first = [];
  for (let i = 0; i < n; i += step) first.push(i);
  let done = 0;
  for (const i of first) {
    if (cancelled()) throw new Error('취소했습니다');
    await run(i);
    onProgress(++done / first.length * 0.8, '관절 위치 찾는 중');
  }
  let keys = findKeys(frames, fps, H, W);
  if (keys) {
    const dense = new Set();
    const around = (t, r) => { const c = Math.round(t * fps - 0.5); for (let i = c - r; i <= c + r; i++) if (i >= 0 && i < n) dense.add(i); };
    around(keys.imp, Math.round(fps * 0.25));
    around(keys.top, Math.round(fps * 0.1));
    const list = [...dense].filter(i => frames[i] === null);
    let k = 0;
    for (const i of list) {
      if (cancelled()) throw new Error('취소했습니다');
      await run(i);
      onProgress(0.8 + ++k / list.length * 0.2, '임팩트 근처 촘촘히 분석 중');
    }
    keys = findKeys(frames, fps, H, W);
  }
  onProgress(1, '끝');
  const crop = findCrop(frames, W, H, fps, keys);
  return { fps, w: W, h: H, n, frames, keys, crop };
}
