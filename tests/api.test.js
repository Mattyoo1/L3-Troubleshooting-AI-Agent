import test from 'node:test';
import assert from 'node:assert/strict';

const HOOK = 't'.repeat(32);
Object.assign(process.env, {
  ADMIN_PASSWORD: 'correct horse battery', SESSION_SECRET: 's'.repeat(40), ALERT_WEBHOOK_TOKEN: HOOK,
  UPSTASH_REDIS_REST_URL: 'https://redis.test', UPSTASH_REDIS_REST_TOKEN: 'x',
  SLACK_WEBHOOK_URL: 'https://hooks.slack.com/services/a/b/c', RESEND_API_KEY: 're_x', ALERT_EMAIL_FROM: 'a@x.test', ALERT_EMAIL_TO: 'b@x.test',
  AWX_URL: 'https://awx.test', AWX_TOKEN: 'awx', AWX_TEMPLATES: '{"TS-K8S-004":7}',
});
const calls = []; const hash = {}; const counters = {}; let upstream;
const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json' } });
globalThis.fetch = async (url, init = {}) => {
  url = String(url); calls.push({ url, init });
  if (url.startsWith('https://redis.test')) {
    const run = ([c, k, ...a]) => {
      c = c.toLowerCase();
      if (c === 'incr') return (counters[k] = (counters[k] || 0) + 1);
      if (c === 'hset') { (hash[k] ||= {})[a[0]] = a[1]; return 1; }
      if (c === 'hdel') { a.forEach((f) => delete hash[k]?.[f]); return 1; }
      if (c === 'hgetall') return Object.entries(hash[k] || {}).flat();
      if (c === 'set') { (hash.kv ||= {})[k] = a[0]; return 'OK'; }
      if (c === 'get') return hash.kv?.[k] ?? null;
      if (c === 'hexists') return Number(!!hash[k]?.[a[0]]);
      if (c === 'hlen') return Object.keys(hash[k] || {}).length;
      return 1;
    };
    const b = JSON.parse(init.body);
    return json(Array.isArray(b[0]) ? b.map((x) => ({ result: run(x) })) : { result: run(b) });
  }
  if (upstream) { const r = upstream(url, init); if (r) return r; }
  if (url.startsWith('https://hooks.slack.com')) return new Response('ok');
  if (url.startsWith('https://api.resend.com')) return json({ id: '1' });
  if (url.endsWith('/job_templates/7/launch/')) return json({ job: 55 }, 201);
  if (url.endsWith('/jobs/55/')) return json({ status: 'successful', finished: '2026-12-30' });
  return json({ error: { message: 'unexpected' } }, 500);
};
const load = async (n) => (await import(`../api/${n}.js`)).default;
let ip = 0;
async function call(name, { method = 'POST', body, headers = {}, query = {}, cookie, from } = {}) {
  const out = { headers: {} };
  const res = { setHeader: (k, v) => { out.headers[k.toLowerCase()] = v; }, status(c) { out.status = c; return this; }, json(b) { out.body = b; return this; } };
  await (await load(name))({ method, body, query, headers: { host: 'app.test', origin: 'https://app.test', 'content-type': 'application/json', 'x-real-ip': from || `ip${ip++}`, ...(cookie && { cookie }), ...headers } }, res);
  return out;
}
const login = async () => (await call('session', { body: { password: 'correct horse battery' } })).headers['set-cookie'].split(';')[0];
const KEY = 'sk-ant-' + 'a'.repeat(40);

test('다른 사이트·Origin 없는 POST 차단', async () => {
  assert.equal((await call('chat', { headers: { origin: 'https://evil.test' }, body: {} })).status, 403);
  assert.equal((await call('chat', { headers: { origin: undefined }, body: {} })).status, 403);
  assert.equal((await call('chat', { headers: { 'content-type': 'text/plain' }, body: {} })).status, 415);
});
test('키만 넣으면 회사와 모델을 찾는다', async () => {
  upstream = (u, i) => u.startsWith('https://api.anthropic.com/v1/models') && i.headers['x-api-key'] === KEY ? json({ data: [{ id: 'claude-haiku-x', display_name: 'Haiku', created_at: '2026-10-01' }] }) : null;
  const r = await call('models', { body: { apiKey: KEY } });
  assert.equal(r.status, 200); assert.equal(r.body.provider, 'claude'); assert.equal(r.body.defaultModel, 'claude-haiku-x');
  upstream = () => json({ error: { message: 'bad' } }, 401);
  assert.equal((await call('models', { body: { apiKey: KEY } })).status, 401);
  assert.equal((await call('models', { body: { apiKey: 'z'.repeat(32) } })).body.needProvider, true);
  upstream = null;
});
test('채팅: 정상, 키 노출 방지, 경로 조작 차단', async () => {
  const body = { provider: 'claude', apiKey: KEY, model: 'm', messages: [{ role: 'user', content: 'hi' }] };
  upstream = (u) => u.includes('anthropic') ? json({ content: [{ type: 'text', text: 'yo' }], usage: { input_tokens: 1, output_tokens: 2 } }) : null;
  assert.deepEqual((await call('chat', { body })).body, { text: 'yo', truncated: false, usage: { input: 1, output: 2, total: 3 } });
  upstream = (u) => u.includes('anthropic') ? json({ error: { message: `bad ${KEY}` } }, 400) : null;
  const bad = await call('chat', { body });
  assert.equal(bad.status, 400); assert.ok(!JSON.stringify(bad.body).includes(KEY));
  upstream = null;
  assert.equal((await call('chat', { body: { ...body, model: '../x' } })).status, 400);
  assert.equal((await call('chat', { body: { ...body, provider: '__proto__' } })).status, 400);
});
test('호출 제한', async () => {
  let last; for (let i = 0; i < 31; i++) last = await call('chat', { from: 'same', body: {} });
  assert.equal(last.status, 429);
});
test('로그인: 비밀번호, 위조 쿠키, 무차별 대입', async () => {
  const c = await login();
  assert.equal((await call('session', { method: 'GET', cookie: c })).body.admin, true);
  assert.equal((await call('session', { method: 'GET', cookie: c.slice(0, -2) + 'xx' })).body.admin, false);
  const far = `__Host-l3_admin=${Date.now() + 9e9}.n.${c.split('.').pop()}`;
  assert.equal((await call('session', { method: 'GET', cookie: far })).body.admin, false);
  let last; for (let i = 0; i < 6; i++) last = await call('session', { from: 'brute', body: { password: 'no' } });
  assert.equal(last.status, 429);
});
test('원격 복구: 관리자, 등록된 작업, 확인 문구가 모두 필요', async () => {
  const body = { caseId: 'TS-K8S-004', confirm: 'TS-K8S-004' };
  assert.equal((await call('remediate', { body })).status, 401);
  const cookie = await login();
  assert.equal((await call('remediate', { cookie, body: { ...body, confirm: 'x' } })).status, 400);
  assert.equal((await call('remediate', { cookie, body: { caseId: 'TS-X', confirm: 'TS-X' } })).status, 404);
  assert.equal((await call('remediate', { cookie, body: { caseId: 'constructor', confirm: 'constructor' } })).status, 404);
  const r = await call('remediate', { cookie, body: { ...body, extra_vars: { a: 1 } } });
  assert.equal(r.status, 202);
  assert.equal(calls.findLast((c) => c.url.includes('launch')).init.body, '{}');
  assert.equal((await call('remediate', { method: 'GET', cookie, query: { job: r.body.job } })).body.status, 'successful');
  assert.equal((await call('remediate', { method: 'GET', cookie, query: { job: '56.' + r.body.job.split('.')[1] } })).status, 400);
});
test('알림 수신: 토큰, 저장, 마스킹, 전송, 해결 처리', async () => {
  const alert = (status) => ({ alerts: [{ status, fingerprint: 'f1', labels: { alertname: '<!channel> down', severity: 'critical' }, annotations: { description: 'host 10.1.2.3 password=abc123' } }] });
  const h = (t) => ({ authorization: `Bearer ${t}`, origin: undefined });
  assert.equal((await call('alerts', { headers: h('no'), body: alert('firing') })).status, 401);
  const r = await call('alerts', { headers: h(HOOK), body: alert('firing') });
  assert.deepEqual(r.body, { received: 1, sent: { slack: 'sent', email: 'sent' } });
  const slack = calls.findLast((c) => c.url.includes('slack')).init.body;
  assert.ok(!slack.includes('10.1.2.3') && !slack.includes('abc123') && !slack.includes('<!channel>'));
  assert.equal((await call('alerts', { method: 'GET' })).status, 401);
  const cookie = await login();
  assert.equal((await call('alerts', { method: 'GET', cookie })).body.alerts.length, 1);
  await call('alerts', { headers: h(HOOK), body: alert('resolved') });
  assert.equal((await call('alerts', { method: 'GET', cookie })).body.alerts.length, 0);
  upstream = (u) => u.includes('slack') ? new Response('no', { status: 404 }) : null;
  assert.equal((await call('alerts', { cookie, body: {} })).body.sent.slack, 'failed');
  upstream = null;
});
test('공유 KB: 관리자만, 저장 전 마스킹', async () => {
  const body = { lang: 'ko', entry: { id: 'TS-CHAT-1', title: 't', cliMock: 'ssh root@10.9.8.7' } };
  assert.equal((await call('kb', { body })).status, 401);
  const cookie = await login();
  assert.equal((await call('kb', { cookie, body })).status, 200);
  const e = (await call('kb', { method: 'GET', cookie })).body.entries[0].entry;
  assert.ok(!e.cliMock.includes('10.9.8.7'));
});

test('회사가 모호한 키는 어디에도 보내지 않고 묻는다', async () => {
  calls.length = 0;
  const r = await call('models', { body: { apiKey: 'sk-' + 'a'.repeat(48) } });
  assert.equal(r.status, 422); assert.ok(!calls.some((c) => /openai|deepseek/.test(c.url)));
  upstream = (u) => /openai|deepseek/.test(u) ? json({}, 503) : null;
  await call('models', { body: { apiKey: 'sk-' + 'a'.repeat(48), provider: 'openai' } });
  assert.ok(!calls.some((c) => c.url.includes('deepseek'))); upstream = null;
});
test('이상한 타입의 입력은 400', async () => {
  let deep = []; for (let i = 0; i < 5000; i++) deep = [deep];
  const ok = { provider: 'claude', apiKey: KEY, model: 'm' };
  for (const body of [{ ...ok, apiKey: { toString: 1 } }, { ...ok, messages: [{ content: { toString: 1 } }] }, { ...ok, messages: [{ content: deep }] }, { ...ok, messages: [null] }, { ...ok, messages: [{ content: 'a' }], systemPrompt: {} }]) assert.equal((await call('chat', { body })).status, 400);
  assert.equal((await call('models', { body: { apiKey: { toString: 1 } } })).status, 400);
});
test('막힌 요청은 Redis를 더 쓰지 않는다', async () => {
  for (let i = 0; i < 31; i++) await call('chat', { from: 'flood', body: {} });
  calls.length = 0;
  for (let i = 0; i < 50; i++) assert.equal((await call('chat', { from: 'flood', body: {} })).status, 429);
  assert.equal(calls.length, 0);
});
test('로그아웃한 쿠키는 다시 쓸 수 없다', async () => {
  const cookie = await login();
  assert.equal((await call('session', { method: 'GET', cookie })).body.admin, true);
  await call('session', { method: 'DELETE', cookie, body: {} });
  assert.equal((await call('session', { method: 'GET', cookie })).body.admin, false);
  assert.equal((await call('kb', { method: 'GET', cookie })).status, 401);
});
test('알림의 id·severity도 원문을 남기지 않고, 잘린 비밀값도 저장하지 않는다', async () => {
  await call('alerts', { headers: { authorization: `Bearer ${HOOK}`, origin: undefined }, body: { alerts: [{ status: 'firing', labels: { alertname: 'Down', instance: '10.1.2.3:9100', severity: 'pw=1' } }] } });
  assert.ok(!JSON.stringify(hash['l3:alerts']).match(/10\.1\.2\.3|pw=1/));
  const cookie = await login();
  await call('kb', { cookie, body: { lang: 'ko', entry: { id: 'TS-CUT-1', title: 'x'.repeat(170) + ' postgres://app:Hunter2xyz9999@db/x' } } });
  assert.ok(!JSON.stringify(hash['l3:kb']).includes('Hunter2'));
});
