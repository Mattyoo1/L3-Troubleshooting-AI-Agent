import { redis } from './store.js';

export const readBody = (req) => (req.body && typeof req.body === 'object' ? req.body : {});

// Vercel이 직접 채우는 헤더만 믿는다. x-forwarded-for 첫 값은 요청자가 꾸밀 수 있다.
export const clientIp = (req) => String(req.headers['x-real-ip'] || req.headers['x-vercel-forwarded-for'] || req.socket?.remoteAddress || 'unknown');

function sameSite(req) {
  const origin = req.headers.origin;
  if (!origin) return req.method === 'GET' && !['cross-site', 'same-site'].includes(req.headers['sec-fetch-site']);
  if (process.env.SITE_URL && origin === process.env.SITE_URL.replace(/\/$/, '')) return true;
  try { return new URL(origin).host === req.headers.host; } catch { return false; }
}

// 같은 사이트의 브라우저 요청만 받는다. 통과하면 true.
export function guard(req, res, methods) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (!methods.includes(req.method)) {
    res.setHeader('Allow', methods.join(', '));
    res.status(405).json({ error: 'Method Not Allowed' });
    return false;
  }
  if (!sameSite(req)) { res.status(403).json({ error: 'Forbidden' }); return false; }
  if (req.method !== 'GET' && !/^application\/json\b/i.test(req.headers['content-type'] || '')) {
    res.status(415).json({ error: 'JSON only' });
    return false;
  }
  return true;
}

const local = new Map();
// Redis가 있으면 서버 전체에서, 없으면 이 인스턴스 안에서만 센다.
export async function limited(req, res, name, max, seconds, who = clientIp(req)) {
  const slot = Math.floor(Date.now() / 1000 / seconds);
  const key = `rl:${name}:${who}:${slot}`;
  let n;
  try {
    // 이미 막힌 요청자는 Redis를 다시 부르지 않는다. 부르면 거절된 요청만으로 사용량이 소진된다.
    if (redis && !(local.get(key) > max)) {
      n = await redis.incr(key);
      if (n === 1) await redis.expire(key, seconds);
    }
  } catch { n = undefined; }
  if (n === undefined) {
    if (local.size > 5000) local.clear();
    n = (local.get(key) || 0) + 1;
    local.set(key, n);
  }
  if (n <= max) return false;
  local.set(key, n);
  res.setHeader('Retry-After', String(seconds));
  res.status(429).json({ error: 'Too many requests', source: 'app' });
  return true;
}
