// 기기 안 저장: 분석 결과는 IndexedDB(영상 식별값별), 화면 상태는 localStorage.
// 영상 자체는 저장하지 않는다. (Supabase 연결은 다음 단계)

const DB = 'golfswing', ST = 'analysis';
let dbP = null;
function db() {
  if (!dbP) dbP = new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(ST);
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  return dbP;
}
export const fingerprint = (file, dur) => `${file.name}|${file.size}|${dur.toFixed(2)}`;

export async function getAnalysis(fp) {
  try {
    const d = await db();
    return await new Promise((res, rej) => { const r = d.transaction(ST).objectStore(ST).get(fp); r.onsuccess = () => res(r.result || null); r.onerror = () => rej(r.error); });
  } catch { return null; }
}
export async function putAnalysis(fp, a) {
  try {
    const d = await db();
    await new Promise((res, rej) => { const t = d.transaction(ST, 'readwrite'); t.objectStore(ST).put(a, fp); t.oncomplete = res; t.onerror = () => rej(t.error); });
  } catch { /* 저장 실패해도 다음에 다시 분석하면 됨 */ }
}

const KEY = 'golfswing.v1';
export function loadState() { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } }
export function saveState(s) { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* 저장 불가 환경 */ } }
