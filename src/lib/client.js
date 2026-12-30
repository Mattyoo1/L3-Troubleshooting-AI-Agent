export async function api(path, { method = 'GET', body } = {}) {
  let res;
  try {
    res = await fetch(`/api/${path}`, { method, ...(method !== 'GET' && { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) }) });
  } catch { throw Object.assign(new Error('network'), { status: 0 }); }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || `HTTP ${res.status}`), { status: res.status, data });
  return data;
}

// 잠깐 기다리면 풀리는 오류만 다시 시도한다. 400·401 같은 오류를 반복하면 비용만 늘어난다.
export async function askAI(connection, payload, wait = (ms) => new Promise((r) => setTimeout(r, ms))) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await api('chat', { method: 'POST', body: { provider: connection.provider, apiKey: connection.key, model: connection.model, ...payload } });
    } catch (e) {
      if (attempt >= 2 || ![0, 429, 503].includes(e.status)) throw e;
      await wait(2000 * 2 ** attempt);
    }
  }
}

// AI가 JSON을 코드 블록으로 감싸거나 앞뒤에 말을 붙여도 읽는다.
export function parseJson(text) {
  const s = String(text || '');
  const from = s.search(/[{[]/);
  const to = Math.max(s.lastIndexOf('}'), s.lastIndexOf(']'));
  if (from < 0 || to < from) throw new Error('AI returned no JSON');
  return JSON.parse(s.slice(from, to + 1));
}

// 이 기기의 날짜(한국이면 한국 자정 기준)
export const localDay = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
