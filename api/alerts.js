import { guard, limited } from '../lib/http.js';
import { requireAdmin, safeEqual } from '../lib/auth.js';
import { audit, listAlerts, normalizeAlerts, notify, saveAlerts, status } from '../lib/integrations.js';

export default async function handler(req, res) {
  // 모니터링 서버가 보내는 webhook: 브라우저가 아니므로 토큰으로 확인한다.
  const auth = req.headers.authorization;
  if (req.method === 'POST' && auth) {
    res.setHeader('Cache-Control', 'no-store');
    if (!status().alerts) return res.status(503).json({ error: 'Alert intake is not configured' });
    if (await limited(req, res, 'alert', 60, 60)) return;
    if (!safeEqual(auth, `Bearer ${process.env.ALERT_WEBHOOK_TOKEN.trim()}`)) return res.status(401).json({ error: 'Unauthorized' });
    const alerts = normalizeAlerts(req.body);
    if (!alerts.length) return res.status(400).json({ error: 'No alerts in body' });
    try { await saveAlerts(alerts); } catch { return res.status(502).json({ error: 'Store unavailable' }); }
    return res.status(200).json({ received: alerts.length, sent: await notify(alerts) });
  }
  if (!guard(req, res, ['GET', 'POST'])) return;
  if (!(await requireAdmin(req, res))) return;
  try {
    if (req.method === 'GET') return res.status(200).json({ alerts: await listAlerts() });
    // 관리자가 누르는 연동 시험: Slack·메일로 실제 전송한다.
    if (await limited(req, res, 'alert-test', 5, 300)) return;
    const [test] = normalizeAlerts({ alerts: [{ fingerprint: 'l3-test', labels: { alertname: '연동 시험 알림 (test)', severity: 'info' }, annotations: { description: 'L3 Agent에서 보낸 시험 알림입니다. 실제 장애가 아닙니다.' } }] });
    const sent = await notify([test]);
    await audit({ action: 'alert-test', sent });
    return res.status(200).json({ sent });
  } catch { return res.status(502).json({ error: 'Store unavailable' }); }
}
