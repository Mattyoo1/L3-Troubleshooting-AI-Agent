import test from 'node:test';
import assert from 'node:assert/strict';

const calls = []; let up;
globalThis.fetch = async (url, init = {}) => { calls.push({ url: String(url), init }); return up(String(url), init); };
const J = (o, s = 200) => new Response(JSON.stringify(o), { status: s });
let ip = 0;
async function call(name, body, headers = {}) {
  const out = {};
  const res = { setHeader() {}, status(c) { out.status = c; return this; }, json(b) { out.body = b; return this; } };
  await (await import(`../api/${name}.js`)).default({ method: 'POST', body, query: {}, headers: { host: 'a.test', origin: 'https://a.test', 'content-type': 'application/json', 'x-real-ip': `i${ip++}`, ...headers } }, res);
  return out;
}
const KEY = 'k'.repeat(20);
test('금리: 두 권역과 여러 페이지를 합친다', async () => {
  up = (u) => { const q = new URL(u).searchParams; return J({ result: { err_cd: '000', max_page_no: q.get('topFinGrpNo') === '030300' ? 2 : 1, baseList: [{ fin_co_no: q.get('pageNo'), fin_prdt_cd: 'a', kor_co_nm: 'x' }], optionList: [{ fin_co_no: q.get('pageNo'), fin_prdt_cd: 'a', save_trm: '12', intr_rate: 2 }] } }); };
  const r = await call('rates', { key: KEY, kind: 'deposit' });
  assert.equal(r.body.rows.length, 3);
  assert.equal((await call('rates', { key: KEY, kind: 'constructor' })).status, 400);
  assert.equal((await call('rates', { key: KEY, kind: 'deposit' }, { origin: 'https://evil.test' })).status, 403);
  up = () => J({ result: { err_cd: '010', err_msg: KEY } });
  const bad = await call('rates', { key: KEY, kind: 'deposit' }); assert.equal(bad.status, 400); assert.match(bad.body.error, /금융감독원/); assert.ok(!JSON.stringify(bad.body).includes(KEY));
});
test('환율: 키 오류와 날짜 검사', async () => {
  up = () => J([{ result: 3, cur_unit: null }]);
  assert.equal((await call('fx', { key: KEY, dates: ['20261229'] })).status, 401);
  assert.equal((await call('fx', { key: KEY, dates: ['2026&x=1'] })).status, 400);
  up = () => J([]); assert.deepEqual((await call('fx', { key: KEY, dates: ['20261225'] })).body.days, { 20261225: [] });
});
test('주식: 토큰 재사용, 한 종목 실패가 전체를 막지 않음, 조회 API만 호출', async () => {
  up = (u) => u.includes('tokenP') ? J({ access_token: 'T'.repeat(300), access_token_token_expired: '2099-01-01 00:00:00' }) : u.includes('finnhub') ? J({ c: 0, d: null }) : J({ rt_cd: '0', output: { stck_prpr: '71000', prdy_vrss: '-500', prdy_ctrt: '-0.70' } });
  const items = [{ market: 'KR', symbol: '005930' }, { market: 'US', symbol: 'ZZZZ' }];
  const r = await call('stocks', { items, finnhub: KEY, kis: { key: KEY, secret: KEY } });
  assert.equal(r.body.quotes['KR:005930'].price, 71000); assert.ok(r.body.quotes['US:ZZZZ'].error);
  calls.length = 0;
  await call('stocks', { items, finnhub: KEY, kis: { key: KEY, secret: KEY, ...r.body.session } });
  assert.ok(!calls.some((c) => c.url.includes('tokenP'))); assert.ok(calls.every((c) => /inquire-price|finnhub\.io\/api\/v1\/quote/.test(c.url))); assert.ok(calls.every((c) => !c.url.includes(KEY)));
  assert.equal((await call('stocks', { items: [{ market: 'KR', symbol: '../../x' }] })).status, 400);
});
