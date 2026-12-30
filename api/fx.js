import { guard, limited, readBody } from '../lib/http.js';
import { parseFx } from '../lib/finance.js';
import { UpstreamError, fail, getJson, okKey } from '../lib/upstream.js';

export default async function handler(req, res) {
  if (!guard(req, res, ['POST'])) return;
  if (await limited(req, res, 'fx', 10, 60)) return;
  const { key, dates } = readBody(req);
  if (!okKey(key) || !Array.isArray(dates) || !dates.length || dates.length > 12 || !dates.every((d) => typeof d === 'string' && /^\d{8}$/.test(d))) return res.status(400).json({ error: '인증키와 날짜가 필요합니다' });
  try {
    const days = await Promise.all([...new Set(dates)].map(async (d) => {
      const rows = await getJson(`https://oapi.koreaexim.go.kr/site/program/financial/exchangeJSON?${new URLSearchParams({ authkey: key, searchdate: d, data: 'AP01' })}`);
      const code = rows?.[0]?.result;
      if (code === 3) throw new UpstreamError(401, '키가 올바르지 않거나 권한이 없습니다');
      if (code === 4) throw new UpstreamError(429, '오늘의 호출 한도를 모두 썼습니다');
      return [d, parseFx(rows)];
    }));
    return res.status(200).json({ days: Object.fromEntries(days) });
  } catch (e) { return fail(res, e); }
}
