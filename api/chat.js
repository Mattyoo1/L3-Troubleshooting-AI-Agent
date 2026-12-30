import { guard, limited, readBody } from '../lib/http.js';
import { chatRequest, isAuthError, isPlausibleKey, isProvider, parseChat } from '../lib/providers.js';

export const config = { maxDuration: 60 };

export default async function handler(req, res) {
  if (!guard(req, res, ['POST'])) return;
  if (await limited(req, res, 'chat', 30, 60)) return;
  const { provider, apiKey, model, messages, systemPrompt = '', isJsonMode = false } = readBody(req);
  const key = typeof apiKey === 'string' ? apiKey.trim() : '';
  if (!isProvider(provider)) return res.status(400).json({ error: 'Unknown provider' });
  if (!isPlausibleKey(key)) return res.status(400).json({ error: 'API key required' });
  if (typeof model !== 'string' || !/^[\w.:/@-]{1,160}$/.test(model) || model.includes('..')) return res.status(400).json({ error: 'Invalid model' });
  if (!Array.isArray(messages) || !messages.length || messages.length > 80 || typeof systemPrompt !== 'string' || !messages.every((m) => typeof m?.content === 'string')) return res.status(400).json({ error: 'Invalid messages' });
  const size = messages.reduce((n, m) => n + m.content.length, systemPrompt.length);
  if (size > 200_000) return res.status(413).json({ error: 'Conversation too long' });

  const r = chatRequest(provider, key, { model, messages, systemPrompt, isJsonMode: !!isJsonMode });
  try {
    const up = await fetch(r.url, { method: 'POST', headers: r.headers, body: JSON.stringify(r.body), redirect: 'error', signal: AbortSignal.timeout(55_000) });
    const text = await up.text();
    let data = {};
    try { data = JSON.parse(text); } catch { /* 아래에서 상태 코드로 판단한다 */ }
    if (up.ok) return res.status(200).json(parseChat(provider, data));
    if (isAuthError(up.status, text)) return res.status(401).json({ error: 'Invalid or unauthorized API key' });
    const raw = data?.error?.message || data?.message || (typeof data?.error === 'string' ? data.error : '');
    const detail = String(raw).split(key).join('[REDACTED]').split(encodeURIComponent(key)).join('[REDACTED]').slice(0, 300);
    const code = up.status === 429 ? 429 : up.status === 503 || up.status === 529 ? 503 : up.status < 500 ? 400 : 502;
    return res.status(code).json({ error: detail || `Provider error (${up.status})` });
  } catch (e) {
    return res.status(504).json({ error: e?.name === 'TimeoutError' ? 'Provider timeout' : 'Provider unreachable' });
  }
}
