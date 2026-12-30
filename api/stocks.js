import { guard, limited, readBody } from '../lib/http.js';
import { num, validSymbol } from '../lib/finance.js';
import { UpstreamError, fail, getJson, okKey } from '../lib/upstream.js';

export const config = { maxDuration: 60 };
const KIS = 'https://openapi.koreainvestment.com:9443';

async function kisToken({ key, secret, token, expires }) {
  // 토큰은 이 서버에 두지 않고 사용자의 브라우저가 들고 있다가 다시 보낸다.
  if (typeof token === 'string' && /^[\x21-\x7e]{8,2048}$/.test(token) && Date.parse(expires) > Date.now() + 60_000) return { token, expires };
  const d = await getJson(`${KIS}/oauth2/tokenP`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ grant_type: 'client_credentials', appkey: key, appsecret: secret }) });
  if (!d.access_token) throw new UpstreamError(401, '한국투자증권 키를 확인하세요');
  return { token: d.access_token, expires: `${String(d.access_token_token_expired).replace(' ', 'T')}+09:00` };
}

// 조회만 한다. 주문·계좌 API는 부르지 않는다.
async function korea(symbol, kis, token) {
  const q = new URLSearchParams({ FID_COND_MRKT_DIV_CODE: 'J', FID_INPUT_ISCD: symbol });
  const d = await getJson(`${KIS}/uapi/domestic-stock/v1/quotations/inquire-price?${q}`, { headers: { authorization: `Bearer ${token}`, appkey: kis.key, appsecret: kis.secret, tr_id: 'FHKST01010100', custtype: 'P' } });
  const price = num(d?.output?.stck_prpr);
  if (d?.rt_cd !== '0' || !price) throw new UpstreamError(502, '시세를 받지 못했습니다');
  return { price, change: num(d.output.prdy_vrss), percent: num(d.output.prdy_ctrt), currency: 'KRW', source: '한국투자증권' };
}
async function usa(symbol, key) {
  const d = await getJson(`https://finnhub.io/api/v1/quote?${new URLSearchParams({ symbol })}`, { headers: { 'X-Finnhub-Token': key } });
  if (!num(d?.c)) throw new UpstreamError(502, '없는 종목이거나 시세가 없습니다');
  return { price: d.c, change: num(d.d), percent: num(d.dp), currency: 'USD', source: 'Finnhub', at: d.t ? new Date(d.t * 1000).toISOString() : null };
}

export default async function handler(req, res) {
  if (!guard(req, res, ['POST'])) return;
  if (await limited(req, res, 'stocks', 20, 60)) return;
  const { items, kis, finnhub } = readBody(req);
  if (!Array.isArray(items) || !items.length || items.length > 20 || !items.every((i) => validSymbol(i?.market, i?.symbol))) return res.status(400).json({ error: '종목을 확인하세요' });
  const hasKis = okKey(kis?.key) && okKey(kis?.secret);
  try {
    const quotes = {};
    let session;
    const one = async (i, run) => { try { quotes[`${i.market}:${i.symbol}`] = await run(); } catch (e) { quotes[`${i.market}:${i.symbol}`] = { error: e instanceof UpstreamError ? e.message : '처리하지 못했습니다' }; } };
    const kr = items.filter((i) => i.market === 'KR');
    if (kr.length && hasKis) session = await kisToken(kis);
    const us = items.filter((i) => i.market === 'US').map((i) => one(i, () => { if (!okKey(finnhub)) throw new UpstreamError(400, 'Finnhub 키를 연결하세요'); return usa(i.symbol, finnhub); }));
    // 증권사 초당 호출 제한을 넘지 않게 국내 종목은 차례로 부른다.
    for (const i of kr) await one(i, () => { if (!hasKis) throw new UpstreamError(400, '한국투자증권 키를 연결하세요'); return korea(i.symbol, kis, session.token); });
    await Promise.all(us);
    return res.status(200).json({ quotes, session, fetchedAt: new Date().toISOString() });
  } catch (e) { return fail(res, e); }
}
