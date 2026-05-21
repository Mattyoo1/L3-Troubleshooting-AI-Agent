// 📁 /api/claude.js — Anthropic Claude API 서버-to-서버 프록시 (개선판)

const ALLOWED_ORIGINS = [
  process.env.NEXT_PUBLIC_SITE_URL,
  'https://myit-ai-agent.vercel.app',
  'http://localhost:5173',
  'http://localhost:3000',
].filter(Boolean);

const ALLOWED_MODELS = [
  'claude-haiku-4-5-20251001',
  'claude-3-5-haiku-20241022',
  'claude-sonnet-4-6',
  'claude-opus-4-6',
];

const ANTHROPIC_API_URL = 'https://api.anthropic.com/v1/messages';
const ANTHROPIC_VERSION = '2023-06-01';

export default async function handler(req, res) {
  const origin = req.headers.origin || '';
  const isAllowed = ALLOWED_ORIGINS.includes(origin) || origin === '';

  if (isAllowed) res.setHeader('Access-Control-Allow-Origin', origin || '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.setHeader('Cache-Control', 'no-store');

  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method Not Allowed' });
  if (!isAllowed) return res.status(403).json({ error: 'Forbidden' });

  const { userApiKey, model, messages, systemPrompt, isJsonMode } = req.body || {};

  if (!userApiKey) return res.status(400).json({ error: 'API Key required' });
  const trimmedKey = userApiKey.trim();
  if (!/^sk-ant-[A-Za-z0-9\-_]{20,}$/.test(trimmedKey)) {
    return res.status(400).json({ error: 'Invalid Claude API Key format' });
  }

  const selectedModel = (model || 'claude-haiku-4-5-20251001').trim();
  if (!ALLOWED_MODELS.includes(selectedModel)) {
    return res.status(400).json({ error: `Unsupported model: ${selectedModel}` });
  }

  if (!Array.isArray(messages) || messages.length === 0) {
    return res.status(400).json({ error: 'messages array required' });
  }

  // Claude: 연속된 동일 role 병합
  const claudeMessages = [];
  let lastRole = null;
  for (const m of messages) {
    const role = m.role === 'assistant' ? 'assistant' : 'user';
    const content = String(m.content || '');
    if (role === lastRole && claudeMessages.length > 0) {
      claudeMessages[claudeMessages.length - 1].content += '\n' + content;
    } else {
      claudeMessages.push({ role, content });
      lastRole = role;
    }
  }

  let finalSystemPrompt = systemPrompt || '';
  if (isJsonMode) {
    finalSystemPrompt += (finalSystemPrompt ? '\n\n' : '') +
      'IMPORTANT: Respond with valid JSON only. No markdown, no explanation, no code fences.';
  }

  const claudePayload = { model: selectedModel, max_tokens: 4096, messages: claudeMessages };
  if (finalSystemPrompt) claudePayload.system = finalSystemPrompt;

  try {
    const response = await fetch(ANTHROPIC_API_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': trimmedKey,
        'anthropic-version': ANTHROPIC_VERSION,
      },
      body: JSON.stringify(claudePayload),
    });

    if (!response.ok) {
      let errBody = {};
      try { errBody = await response.json(); } catch {}
      const errMsg = errBody?.error?.message || '';
      if (response.status === 401 || response.status === 403) {
        return res.status(401).json({ error: 'Invalid or unauthorized API Key' });
      }
      if (response.status === 429) {
        return res.status(429).json({ error: 'Rate limit exceeded. Please try again later.' });
      }
      return res.status(502).json({ error: `Claude API error (${response.status}): ${errMsg}` });
    }

    const data = await response.json();
    const inputTokens = data?.usage?.input_tokens || 0;
    const outputTokens = data?.usage?.output_tokens || 0;

    return res.status(200).json({
      text: data?.content?.[0]?.text || '',
      usage: { input: inputTokens, output: outputTokens, total: inputTokens + outputTokens },
    });
  } catch (err) {
    return res.status(500).json({ error: `Internal error: ${err.message}` });
  }
}
