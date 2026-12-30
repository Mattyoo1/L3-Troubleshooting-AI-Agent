// 외부 기관 호출. 주소는 코드에 고정하고, 오류에는 키가 섞일 수 있는 원문을 넣지 않는다.
export class UpstreamError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
export async function getJson(url, init = {}, ms = 15_000) {
  let res;
  try { res = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(ms), ...init }); } catch { throw new UpstreamError(504, '제공 기관이 응답하지 않습니다'); }
  if (res.status === 401 || res.status === 403) throw new UpstreamError(401, '키가 올바르지 않거나 권한이 없습니다');
  if (res.status === 429) throw new UpstreamError(429, '제공 기관의 호출 한도를 넘었습니다');
  if (!res.ok) throw new UpstreamError(502, `제공 기관 오류 (${res.status})`);
  try { return await res.json(); } catch { throw new UpstreamError(502, '제공 기관의 응답을 읽지 못했습니다'); }
}
export const okKey = (k) => typeof k === 'string' && /^[\x21-\x7e]{8,512}$/.test(k);
export const fail = (res, e) => res.status(e instanceof UpstreamError ? e.status : 500).json({ error: e instanceof UpstreamError ? e.message : '처리하지 못했습니다' });
