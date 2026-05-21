// 📁 /api/gemini.js — Gemini API 서버-to-서버 프록시 (개선판)

const ALLOWED_ORIGINS = [
  process.env.NEXT_PUBLIC_SITE_URL,
  'https://myit-ai-agent.vercel.app',
  'http://localhost:5173',
  'http://localhost:3000',
].filter(Boolean);

// ✅ 모든 지원 모델 명시 (UI MODEL_OPTIONS와 동기화)
const ALLOWED_MODELS = [
  'gemini-2.5-flash',
  'gemini-2.5-flash-preview-05-20',
  'gemini-2.5-pro',
  'gemini-2.0-flash',
  'gemini-2.0-flash-exp',
];

const GEMINI_API_BASE = 'https://generativelanguage.googleapis.com/v1beta/models';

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
  if (!/^AIza[A-Za-z0-9\-_.]{10,}$/.test(trimmedKey)) {
    return res.status(400).json({ error: 'Invalid API Key format' });
  }

  const selectedModel = (model || 'gemini-2.5-flash').trim();
  if (!ALLOWED_MODELS.includes(selectedModel)) {
    return res.status(400).json({ error: `Unsupported model: ${selectedModel}` });
  }

  if (!Array.isArray(messages) || messages.length === 0) {
    return res.status(400).json({ error: 'messages array required' });
  }

  const contents = messages.map(m => ({
    role: m.role === 'assistant' ? 'model' : 'user',
    parts: [{ text: String(m.content || '') }],
  }));

  const geminiPayload = { contents };
  if (systemPrompt) {
    geminiPayload.systemInstruction = { parts: [{ text: String(systemPrompt) }] };
  }
  // ✅ isJsonMode: gemini-2.5 계열은 JSON schema 방식, 구버전은 MIME type 방식
  if (isJsonMode) {
    geminiPayload.generationConfig = {
      responseMimeType: 'application/json',
    };
  }

  try {
    const response = await fetch(
      `${GEMINI_API_BASE}/${selectedModel}:generateContent?key=${trimmedKey}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(geminiPayload),
      }
    );

    if (!response.ok) {
      let errBody = {};
      try { errBody = await response.json(); } catch {}
      const errMsg = errBody?.error?.message || '';

      if (response.status === 400) {
        // API key 형식은 맞지만 요청 자체가 잘못된 경우 (모델 미지원 등)
        return res.status(400).json({ error: `Bad request: ${errMsg}` });
      }
      if (response.status === 401 || response.status === 403) {
        return res.status(401).json({ error: 'Invalid or unauthorized API Key' });
      }
      if (response.status === 429) {
        return res.status(429).json({ error: 'Rate limit exceeded. Please try again later.' });
      }
      return res.status(502).json({ error: `Gemini API error (${response.status}): ${errMsg}` });
    }

    const data = await response.json();
    const text = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
    const tokensUsed = data?.usageMetadata?.totalTokenCount || 0;

    return res.status(200).json({
      text,
      usage: {
        input: data?.usageMetadata?.promptTokenCount || 0,
        output: data?.usageMetadata?.candidatesTokenCount || 0,
        total: tokensUsed,
      },
    });
  } catch (err) {
    return res.status(500).json({ error: `Internal error: ${err.message}` });
  }
}
