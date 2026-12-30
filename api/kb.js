import { guard, limited, readBody } from '../lib/http.js';
import { requireAdmin } from '../lib/auth.js';
import { redis } from '../lib/store.js';
import { maskSensitiveLog } from '../lib/mask.js';

const FIELDS = { title: 200, category: 60, rootCause: 4000, resolution: 6000, cliMock: 6000, insight: 6000 };

export default async function handler(req, res) {
  if (!guard(req, res, ['GET', 'POST', 'DELETE'])) return;
  if (!(await requireAdmin(req, res))) return;
  if (!redis) return res.status(503).json({ error: 'Store is not configured' });
  try {
    if (req.method === 'GET') return res.status(200).json({ entries: Object.values((await redis.hgetall('l3:kb')) || {}) });
    if (await limited(req, res, 'kb', 60, 60)) return;
    const { entry, lang, id } = readBody(req);
    if (req.method === 'DELETE') {
      await redis.hdel('l3:kb', String(id || '').slice(0, 80));
      return res.status(200).json({ ok: true });
    }
    if (!['ko', 'en'].includes(lang) || !/^TS-[A-Z0-9-]{3,60}$/.test(entry?.id || '') || !entry.title) return res.status(400).json({ error: 'Invalid entry' });
    if ((await redis.hlen('l3:kb')) >= 500) return res.status(409).json({ error: 'KB is full' });
    const saved = { id: entry.id };
    for (const [k, max] of Object.entries(FIELDS)) saved[k] = maskSensitiveLog(typeof entry[k] === 'string' ? entry[k].slice(0, 20_000) : '').masked.slice(0, max);
    await redis.hset('l3:kb', { [entry.id]: { lang, entry: saved } });
    return res.status(200).json({ ok: true });
  } catch { return res.status(502).json({ error: 'Store unavailable' }); }
}
