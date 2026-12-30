import test from 'node:test';
import assert from 'node:assert/strict';

const calls = []; let up = () => new Response('{}', { status: 500 });
globalThis.fetch = async (url, init = {}) => { calls.push({ url: String(url), init }); return up(String(url), init); };
let ip = 0;
async function call(name, body, headers = {}) {
  const out = { headers: {} };
  const res = { setHeader(k, v) { out.headers[k] = v; }, status(c) { out.status = c; return this; }, json(b) { out.body = b; return this; } };
  await (await import(`../api/${name}.js`)).default({ method: 'POST', body, query: {}, headers: { host: 'a.test', origin: 'https://a.test', 'content-type': 'application/json', 'x-real-ip': `i${ip++}`, ...headers } }, res);
  return out;
}
const KEY = 'sk-ant-' + 'a'.repeat(40);
const chat = { provider: 'claude', apiKey: KEY, model: 'm', messages: [{ role: 'user', content: 'hi' }] };
test('다른 사이트와 잘못된 형식을 막는다', async () => {
  assert.equal((await call('chat', chat, { origin: 'https://evil.test' })).status, 403);
  assert.equal((await call('chat', chat, { origin: undefined })).status, 403);
  for (const x of [{ provider: '__proto__' }, { model: '../a' }, { apiKey: {} }, { messages: [{ content: {} }] }, { messages: [null] }]) assert.equal((await call('chat', { ...chat, ...x })).status, 400);
  assert.equal(calls.length, 0);
});
test('키가 오류 문구에 섞여 나오지 않는다', async () => {
  up = () => new Response(JSON.stringify({ error: { message: `bad ${KEY}` } }), { status: 400 });
  assert.ok(!JSON.stringify((await call('chat', chat)).body).includes(KEY));
});
test('회사가 모호한 키는 보내지 않고 묻는다', async () => {
  calls.length = 0;
  assert.equal((await call('models', { apiKey: 'sk-' + 'a'.repeat(48) })).status, 422); assert.equal(calls.length, 0);
});
test('호출 제한', async () => {
  let r; for (let i = 0; i < 31; i++) r = await call('chat', {}, { 'x-real-ip': 'same' });
  assert.equal(r.status, 429);
});
