import { guard, limited, readBody } from '../lib/http.js';
import { authReady, checkPassword, clearCookie, isAdmin, sessionCookie } from '../lib/auth.js';
import { awxConfig, status } from '../lib/integrations.js';

export default async function handler(req, res) {
  if (!guard(req, res, ['GET', 'POST', 'DELETE'])) return;
  if (req.method === 'GET') {
    const admin = isAdmin(req);
    return res.status(200).json({ admin, integrations: status(), ...(admin && { runnable: Object.keys(awxConfig().templates) }) });
  }
  if (req.method === 'DELETE') {
    res.setHeader('Set-Cookie', clearCookie());
    return res.status(200).json({ admin: false });
  }
  if (await limited(req, res, 'login', 5, 900)) return;
  if (!authReady()) return res.status(503).json({ error: 'Admin login is not configured' });
  if (!checkPassword(readBody(req).password)) return res.status(401).json({ error: 'Wrong password' });
  res.setHeader('Set-Cookie', sessionCookie());
  return res.status(200).json({ admin: true });
}
