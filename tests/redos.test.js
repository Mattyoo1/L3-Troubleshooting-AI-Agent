import test from 'node:test';
import assert from 'node:assert/strict';
import { findDangerousLines } from '../lib/danger.js';
import { maskSensitiveLog } from '../lib/mask.js';
import { matchKb } from '../src/lib/kbMatch.js';

// 입력창의 최대 길이(60,000자)를 같은 조각으로 채워도 빨리 끝나야 한다.
const units = ['a', 'a.', 'a-', 'a:', 'a@', 'a.a@', '1', '1 ', '1-', '1.', '1:', ' ', '/', '=', '"', "'", '-----BEGIN PRIVATE KEY-----', 'http://a:', 'http://', 'eyJ-', 'eyJaaaaa.', 'password="', 'password= ', 'token ', 'bearer ', 'IDENTIFIED BY \'',
  'rm -', 'rm - ', 'sudo ', 'kubectl ', 'kubectl -n ', 'helm -n a ', 'delete from a ', 'update a set ', 'docker compose -f ', 'docker compose ', 'curl ', 'curl | ', 'git push ', 'vault ', 'terraform ', '\\\n', 'x509 ', 'tablespace ', 'user=', '/home/'];
const jobs = { mask: maskSensitiveLog, danger: findDangerousLines, kb: (t) => matchKb(t, [{ id: 'TS-K8S-004' }, { id: 'TS-DB-008' }]) };
for (const [name, fn] of Object.entries(jobs)) for (const u of units) test(`redos ${name} ${JSON.stringify(u)}`, () => {
  const text = u.repeat(Math.ceil(60000 / u.length)).slice(0, 60000);
  const t = performance.now(); fn(text); const ms = performance.now() - t;
  assert.ok(ms < 1500, `${Math.round(ms)}ms`);
});
