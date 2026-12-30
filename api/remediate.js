import { guard, limited, readBody } from '../lib/http.js';
import { requireAdmin, safeEqual, sign } from '../lib/auth.js';
import { audit, awxConfig, notify } from '../lib/integrations.js';

const call = (cfg, path, init = {}) => fetch(`${cfg.url}/api/v2/${path}`, {
  ...init, redirect: 'error', signal: AbortSignal.timeout(15_000),
  headers: { Authorization: `Bearer ${cfg.token}`, 'Content-Type': 'application/json' },
});

// AWX에 미리 등록하고 AWX_TEMPLATES에 적은 작업만 실행한다.
// AI가 만든 스크립트나 화면에서 넘어온 변수는 서버로 보내지 않는다.
export default async function handler(req, res) {
  if (!guard(req, res, ['GET', 'POST'])) return;
  if (!(await requireAdmin(req, res))) return;
  const cfg = awxConfig();
  if (!cfg.ready) return res.status(503).json({ error: 'AWX is not configured' });
  try {
    if (req.method === 'GET') {
      const [job, sig] = String(req.query?.job || '').split('.');
      if (!/^\d{1,12}$/.test(job || '') || !sig || !safeEqual(sig, sign(`job:${job}`))) return res.status(400).json({ error: 'Invalid job' });
      const up = await call(cfg, `jobs/${job}/`);
      if (!up.ok) return res.status(502).json({ error: `AWX error (${up.status})` });
      const d = await up.json();
      return res.status(200).json({ status: String(d.status), finished: !!d.finished });
    }
    if (await limited(req, res, 'remediate', 5, 300)) return;
    const { caseId, confirm } = readBody(req);
    if (typeof caseId !== 'string' || !Object.hasOwn(cfg.templates, caseId)) return res.status(404).json({ error: 'No AWX template for this case' });
    if (confirm !== caseId) return res.status(400).json({ error: 'Confirmation does not match' });
    const up = await call(cfg, `job_templates/${cfg.templates[caseId]}/launch/`, { method: 'POST', body: '{}' });
    if (!up.ok) return res.status(502).json({ error: `AWX error (${up.status})` });
    const d = await up.json();
    const job = String(d.job ?? d.id ?? '');
    if (!/^\d+$/.test(job)) return res.status(502).json({ error: 'AWX returned no job id' });
    await Promise.allSettled([
      audit({ action: 'remediate', caseId, job }),
      notify([{ status: 'firing', severity: 'info', title: `복구 작업 시작: ${caseId}`, detail: `AWX job ${job}` }]),
    ]);
    return res.status(202).json({ job: `${job}.${sign(`job:${job}`)}`, number: job });
  } catch { return res.status(504).json({ error: 'AWX unreachable' }); }
}
