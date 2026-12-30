import { guard, limited, readBody } from '../lib/http.js';
import { PROVIDERS, detectProviders, isAuthError, isPlausibleKey, isProvider, modelsRequest, parseModels, pickDefaultModel } from '../lib/providers.js';

const get = (url, headers) => fetch(url, { headers, redirect: 'error', signal: AbortSignal.timeout(12_000) });

// 키를 확인하고 그 키로 쓸 수 있는 모델 목록을 돌려준다. 키는 저장하거나 기록하지 않는다.
export default async function handler(req, res) {
  if (!guard(req, res, ['POST'])) return;
  if (await limited(req, res, 'models', 15, 60)) return;
  const { apiKey, provider } = readBody(req);
  const key = typeof apiKey === 'string' ? apiKey.trim() : '';
  if (!isPlausibleKey(key)) return res.status(400).json({ error: 'API key required' });
  if (provider && !isProvider(provider)) return res.status(400).json({ error: 'Unknown provider' });
  const candidates = provider ? [provider] : detectProviders(key);
  // 회사가 확실하지 않으면 보내지 않고 묻는다. 여러 곳에 시험하면 키가 다른 회사에 넘어간다.
  if (candidates.length !== 1) return res.status(422).json({ error: 'Choose a provider', needProvider: true });

  let unreachable = false;
  for (const id of candidates) {
    try {
      // OpenRouter의 모델 목록은 키 없이도 열리므로 키 확인을 따로 한다.
      if (PROVIDERS[id].verifyPath) {
        const v = await get(PROVIDERS[id].base + PROVIDERS[id].verifyPath, PROVIDERS[id].headers(key));
        if (!v.ok) { if (v.status !== 401 && v.status !== 403) unreachable = true; continue; }
      }
      const r = modelsRequest(id, key);
      const up = await get(r.url, r.headers);
      const text = await up.text();
      if (!up.ok) { if (!isAuthError(up.status, text)) unreachable = true; continue; }
      const models = parseModels(id, JSON.parse(text));
      if (models.length) return res.status(200).json({ provider: id, models: models.map((m) => ({ id: m.id, label: m.label })), defaultModel: pickDefaultModel(models) });
    } catch { unreachable = true; }
  }
  return unreachable ? res.status(502).json({ error: 'Provider unreachable' }) : res.status(401).json({ error: 'Invalid or unauthorized API key' });
}
