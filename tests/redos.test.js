import test from 'node:test';
import assert from 'node:assert/strict';
import { findDangerousLines } from '../lib/danger.js';
import { maskSensitiveLog } from '../lib/mask.js';
import { matchKb } from '../src/lib/kbMatch.js';

// 입력창의 최대 길이(60,000자)를 같은 조각으로 채워도 빨리 끝나야 한다.
const units = ['a', 'a.', 'a-', 'a:', 'a@', 'a.a@', '1', '1 ', '1-', '1.', '1:', ' ', '/', '=', '"', "'", '-----BEGIN PRIVATE KEY-----', 'http://a:', 'http://', 'eyJ-', 'eyJaaaaa.', 'password="', 'password= ', 'token ', 'bearer ', 'IDENTIFIED BY \'',
  'rm -', 'rm - ', 'sudo ', 'kubectl ', 'kubectl -n ', 'helm -n a ', 'delete from a ', 'update a set ', 'docker compose -f ', 'docker compose ', 'curl ', 'curl | ', 'git push ', 'vault ', 'terraform ', '\\\n', 'x509 ', 'tablespace ', 'user=', '/home/',
  'kubectl scale ', 'kubectl replace ', 'docker compose down ', 'mysql ', 'mysql -p', 'curl -u ', 'redis-cli ', 'password=\\"', 'password=\\', 'token=\'', 'cookie:', 'A_KEY=', 'A_', 'DELETE\n', 'aws ', '| ', 'http://a:b', 'api-key ', '--token ', 'ALTER TABLE '];
const jobs = { mask: maskSensitiveLog, danger: findDangerousLines, kb: (t) => matchKb(t, [{ id: 'TS-K8S-004' }, { id: 'TS-DB-008' }]) };
for (const [name, fn] of Object.entries(jobs)) for (const u of units) test(`redos ${name} ${JSON.stringify(u)}`, () => {
  const text = u.repeat(Math.ceil(60000 / u.length)).slice(0, 60000);
  const line = text.slice(0, 1990); // 길이 제한 바로 아래 줄을 여러 개 넣은 경우
  const t = performance.now(); fn(text); fn(Array(10).fill(line).join('\n')); const ms = performance.now() - t;
  assert.ok(ms < 1500, `${Math.round(ms)}ms`);
});
