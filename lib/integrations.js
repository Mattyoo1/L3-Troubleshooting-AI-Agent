import { redis } from './store.js';
import { authReady } from './auth.js';
import { maskSensitiveLog } from './mask.js';

const env = (k) => (process.env[k] || '').trim();

export function awxConfig() {
  let templates = {};
  try { templates = JSON.parse(env('AWX_TEMPLATES') || '{}'); } catch { /* 형식이 틀리면 연동 안 됨으로 본다 */ }
  const ids = Object.fromEntries(Object.entries(templates || {}).filter(([, v]) => Number.isInteger(v) && v > 0));
  const url = env('AWX_URL').replace(/\/+$/, '');
  return { url, token: env('AWX_TOKEN'), templates: ids, ready: /^https:\/\//.test(url) && !!env('AWX_TOKEN') && Object.keys(ids).length > 0 };
}
const slackReady = () => env('SLACK_WEBHOOK_URL').startsWith('https://hooks.slack.com/');
const emailReady = () => !!(env('RESEND_API_KEY') && env('ALERT_EMAIL_FROM') && env('ALERT_EMAIL_TO'));

export const status = () => ({
  login: authReady(), store: !!redis, slack: slackReady(), email: emailReady(),
  alerts: !!redis && env('ALERT_WEBHOOK_TOKEN').length >= 24, awx: authReady() && awxConfig().ready,
});

const clip = (v, n) => String(v ?? '').slice(0, n);
const clean = (v, n) => clip(maskSensitiveLog(clip(v, 4000)).masked, n);

// Grafana와 Alertmanager의 webhook 본문(alerts 배열)을 같은 모양으로 바꾼다.
export function normalizeAlerts(body) {
  const list = Array.isArray(body?.alerts) ? body.alerts.slice(0, 20) : [];
  return list.map((a) => {
    const l = a?.labels || {};
    const n = a?.annotations || {};
    const title = clean(l.alertname || n.summary || 'Alert', 160);
    return {
      id: clip(a?.fingerprint, 80) || clip(`${title}|${l.instance || l.pod || ''}`, 200),
      status: a?.status === 'resolved' ? 'resolved' : 'firing',
      severity: clip(l.severity || 'unknown', 20),
      title,
      detail: clean(n.description || n.summary || '', 800),
      at: Number.isNaN(Date.parse(a?.startsAt)) ? new Date().toISOString() : new Date(a.startsAt).toISOString(),
    };
  });
}

const slackText = (v) => v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const post = (url, headers, body) => fetch(url, {
  method: 'POST', redirect: 'error', signal: AbortSignal.timeout(8000),
  headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body),
});

// 채널마다 sent / failed / off 를 돌려준다. 실패를 성공처럼 보이지 않게 하기 위함이다.
export async function notify(alerts) {
  const lines = alerts.map((a) => `${a.status === 'resolved' ? '[해결]' : '[발생]'} (${a.severity}) ${a.title}${a.detail ? `\n${a.detail}` : ''}`).join('\n\n');
  const run = async (ready, fn) => {
    if (!ready) return 'off';
    try { return (await fn()).ok ? 'sent' : 'failed'; } catch { return 'failed'; }
  };
  const [slack, email] = await Promise.all([
    run(slackReady(), () => post(env('SLACK_WEBHOOK_URL'), {}, { text: slackText(lines) })),
    run(emailReady(), () => post('https://api.resend.com/emails', { Authorization: `Bearer ${env('RESEND_API_KEY')}` }, {
      from: env('ALERT_EMAIL_FROM'), to: env('ALERT_EMAIL_TO').split(',').map((x) => x.trim()),
      subject: `[L3 Agent] ${alerts[0]?.title || 'Alert'}`.replace(/[\r\n]+/g, ' '), text: lines,
    })),
  ]);
  return { slack, email };
}

export async function saveAlerts(alerts) {
  if (!redis) return false;
  for (const a of alerts) {
    if (a.status === 'resolved') await redis.hdel('l3:alerts', a.id);
    else await redis.hset('l3:alerts', { [a.id]: a });
  }
  await redis.expire('l3:alerts', 7 * 86400);
  return true;
}
export async function listAlerts() {
  if (!redis) return [];
  const all = Object.values((await redis.hgetall('l3:alerts')) || {});
  return all.sort((a, b) => String(b.at).localeCompare(String(a.at))).slice(0, 50);
}
export async function audit(event) {
  if (!redis) return;
  await redis.lpush('l3:audit', { ...event, at: new Date().toISOString() });
  await redis.ltrim('l3:audit', 0, 499);
}
