// 서버와 브라우저가 함께 쓰는 AI 회사 목록과 요청/응답 변환.
// 모델 이름은 여기에 적지 않는다. 키로 조회한 목록을 쓰므로 모델이 종료돼도 코드를 고칠 필요가 없다.

const bearer = (key) => ({ Authorization: `Bearer ${key}` });
const compat = (label, emoji, base, extra = {}) => ({
  label, emoji, base, kind: 'openai', maxTokensField: 'max_tokens', headers: bearer, ...extra,
});

export const PROVIDERS = {
  gemini: {
    label: 'Gemini', emoji: '✦', kind: 'gemini', base: 'https://generativelanguage.googleapis.com/v1beta',
    headers: (key) => ({ 'x-goog-api-key': key }),
  },
  openai: compat('OpenAI', '⬡', 'https://api.openai.com/v1', { maxTokensField: 'max_completion_tokens' }),
  claude: {
    label: 'Claude', emoji: '◈', kind: 'claude', base: 'https://api.anthropic.com/v1',
    headers: (key) => ({ 'x-api-key': key, 'anthropic-version': '2023-06-01' }),
  },
  openrouter: compat('OpenRouter', '⇄', 'https://openrouter.ai/api/v1', { verifyPath: '/key' }),
  groq: compat('Groq', '⚡', 'https://api.groq.com/openai/v1'),
  xai: compat('xAI', '𝕏', 'https://api.x.ai/v1'),
  deepseek: compat('DeepSeek', '◉', 'https://api.deepseek.com'),
  mistral: compat('Mistral', '▲', 'https://api.mistral.ai/v1'),
};

export const isProvider = (id) => Object.hasOwn(PROVIDERS, id);

// 키 앞글자로 회사를 알 수 있으면 그 회사, 모르면 시도해 볼 후보를 돌려준다.
// 다른 회사에 키를 보내는 일을 줄이려고, 확실한 접두어는 한 곳만 돌려준다.
export function detectProviders(rawKey) {
  const key = String(rawKey || '').trim();
  if (/^sk-ant-/.test(key)) return ['claude'];
  if (/^sk-or-/.test(key)) return ['openrouter'];
  if (/^sk-(proj|svcacct|admin)-/.test(key)) return ['openai'];
  if (/^(AIza|AQ\.)/.test(key)) return ['gemini'];
  if (/^gsk_/.test(key)) return ['groq'];
  if (/^xai-/.test(key)) return ['xai'];
  if (/^sk-/.test(key)) return ['openai', 'deepseek'];
  return [];
}

export const isPlausibleKey = (key) => /^[\x21-\x7e]{16,512}$/.test(String(key || '').trim());

const NOT_CHAT = /embed|whisper|tts|audio|realtime|transcri|moderation|image|dall-e|sora|veo|imagen|lyria|guard|rerank|ocr|speech|orpheus|aqa|robotics|live|computer-use|babbage|davinci|instruct|deep-research|search-(api|preview)|codex|antigravity/i;

export function parseModels(provider, data) {
  const kind = PROVIDERS[provider].kind;
  let list;
  if (kind === 'gemini') {
    list = (data?.models || [])
      .filter((m) => (m.supportedGenerationMethods || []).includes('generateContent'))
      .map((m) => ({ id: String(m.name).replace(/^models\//, ''), label: m.displayName || m.name, created: 0 }));
  } else if (kind === 'claude') {
    list = (data?.data || []).map((m) => ({ id: m.id, label: m.display_name || m.id, created: Date.parse(m.created_at) / 1000 || 0 }));
  } else {
    list = (data?.data || []).map((m) => ({ id: m.id, label: m.name || m.id, created: Number(m.created) || 0 }));
  }
  const seen = new Set();
  return list
    .filter((m) => m.id && !NOT_CHAT.test(m.id) && !seen.has(m.id) && seen.add(m.id))
    .sort((a, b) => b.created - a.created || b.id.localeCompare(a.id, 'en', { numeric: true }));
}

// 처음 고를 모델: 목록에서 이름상 소형인 것 중 가장 새것. 없으면 첫 번째.
export function pickDefaultModel(models) {
  const stable = models.filter((m) => !/preview|exp|beta|latest/i.test(m.id));
  const pool = stable.length ? stable : models;
  return (pool.find((m) => /mini|nano|luna|flash|haiku|lite|small|instant|fast/i.test(m.id)) || pool[0])?.id || '';
}

export function modelsRequest(provider, key) {
  const p = PROVIDERS[provider];
  const query = p.kind === 'gemini' ? '?pageSize=1000' : p.kind === 'claude' ? '?limit=1000' : '';
  return { url: `${p.base}/models${query}`, headers: p.headers(key) };
}

export function chatRequest(provider, key, { model, messages, systemPrompt, isJsonMode }) {
  const p = PROVIDERS[provider];
  const headers = { 'Content-Type': 'application/json', ...p.headers(key) };
  const turns = messages.map((m) => ({ role: m.role === 'assistant' ? 'assistant' : 'user', content: String(m.content || '') }));

  if (p.kind === 'gemini') {
    const body = { contents: turns.map((m) => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] })) };
    if (systemPrompt) body.systemInstruction = { parts: [{ text: String(systemPrompt) }] };
    if (isJsonMode) body.generationConfig = { responseMimeType: 'application/json' };
    return { url: `${p.base}/models/${encodeURIComponent(model)}:generateContent`, headers, body };
  }
  if (p.kind === 'claude') {
    const merged = [];
    for (const m of turns) {
      const last = merged.at(-1);
      if (last?.role === m.role) last.content += `\n${m.content}`;
      else merged.push({ ...m });
    }
    const system = [systemPrompt, isJsonMode && 'Respond with valid JSON only. No markdown, no code fences.'].filter(Boolean).join('\n\n');
    return { url: `${p.base}/messages`, headers, body: { model, max_tokens: 8192, messages: merged, ...(system && { system }) } };
  }
  const body = { model, messages: [...(systemPrompt ? [{ role: 'system', content: String(systemPrompt) }] : []), ...turns] };
  body[p.maxTokensField] = 8192;
  if (isJsonMode) body.response_format = { type: 'json_object' };
  return { url: `${p.base}/chat/completions`, headers, body };
}

export function parseChat(provider, data) {
  const kind = PROVIDERS[provider].kind;
  if (kind === 'gemini') {
    const c = data?.candidates?.[0];
    const u = data?.usageMetadata || {};
    const input = u.promptTokenCount || 0;
    const total = u.totalTokenCount || 0;
    return {
      text: (c?.content?.parts || []).filter((x) => !x.thought).map((x) => x.text || '').join(''),
      truncated: c?.finishReason === 'MAX_TOKENS',
      usage: { input, output: Math.max(0, total - input), total },
    };
  }
  if (kind === 'claude') {
    const input = data?.usage?.input_tokens || 0;
    const output = data?.usage?.output_tokens || 0;
    return {
      text: (data?.content || []).filter((x) => x.type === 'text').map((x) => x.text).join(''),
      truncated: data?.stop_reason === 'max_tokens',
      usage: { input, output, total: input + output },
    };
  }
  const c = data?.choices?.[0];
  const content = c?.message?.content;
  return {
    text: Array.isArray(content) ? content.map((x) => x.text || '').join('') : content || '',
    truncated: c?.finish_reason === 'length',
    usage: { input: data?.usage?.prompt_tokens || 0, output: data?.usage?.completion_tokens || 0, total: data?.usage?.total_tokens || 0 },
  };
}

// 회사마다 잘못된 키를 다른 코드로 알려 준다(Gemini와 xAI는 400).
export function isAuthError(status, bodyText) {
  if (status === 401 || status === 403) return true;
  return status === 400 && /API_KEY_INVALID|api key not valid|incorrect api key/i.test(bodyText || '');
}
