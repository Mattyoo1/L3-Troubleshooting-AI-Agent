// API 키 보관.
//  기본: 이 탭에서만(sessionStorage). 탭을 닫으면 사라진다.
//  "이 기기에 기억": 꺼낼 수 없는 암호화 키를 IndexedDB에 두고, 암호화한 값만 localStorage에 둔다.
//  같은 브라우저에서 실행되는 악성 스크립트나 확장 프로그램까지 막아 주지는 못한다.
const NAME = 'ai_connections_v1';
const LEGACY = ['byok_gemini_v3', 'byok_openai_v3', 'byok_claude_v3', 'selected_models_v2', 'llm_provider', 'kb_local_v1'];

function idb(mode, run) {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open('ai-key-store', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('k');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const tx = open.result.transaction('k', mode);
      const req = run(tx.objectStore('k'));
      tx.oncomplete = () => { open.result.close(); resolve(req.result); };
      tx.onerror = () => { open.result.close(); reject(tx.error); };
    };
  });
}
async function deviceKey(create) {
  const found = await idb('readonly', (s) => s.get('aes'));
  if (found || !create) return found;
  const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  await idb('readwrite', (s) => s.put(key, 'aes'));
  return key;
}
const b64 = (u8) => btoa(String.fromCharCode(...u8));
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

export async function loadConnections() {
  for (const k of LEGACY) localStorage.removeItem(k); // 약한 방식으로 저장된 예전 키를 지운다
  const session = sessionStorage.getItem(NAME);
  if (session) return JSON.parse(session);
  const saved = localStorage.getItem(NAME);
  if (!saved) return null;
  try {
    const { iv, data } = JSON.parse(saved);
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(iv) }, await deviceKey(false), unb64(data));
    return JSON.parse(new TextDecoder().decode(plain));
  } catch { localStorage.removeItem(NAME); return null; }
}
export async function saveConnections(state) {
  const text = JSON.stringify(state);
  if (!state.remember) {
    localStorage.removeItem(NAME);
    sessionStorage.setItem(NAME, text);
    return;
  }
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await deviceKey(true), new TextEncoder().encode(text));
  localStorage.setItem(NAME, JSON.stringify({ iv: b64(iv), data: b64(new Uint8Array(data)) }));
  sessionStorage.removeItem(NAME);
}
