import { useEffect, useState } from 'react';
import { CheckCircle, Loader2 } from 'lucide-react';
import { api } from '../lib/client.js';

const T = {
  ko: { title: 'AWX 원격 복구', desc: 'AWX에 미리 등록한 작업을 실제 서버에서 실행합니다. 화면의 AI 스크립트는 전송하지 않습니다.', none: '이 장애에 연결된 AWX 작업이 없습니다. 스크립트를 내려받아 검토한 뒤 직접 실행하세요.', admin: '관리자로 로그인하면 실행할 수 있습니다.', off: 'AWX 연동이 설정되지 않았습니다.',
    type: (id) => `실행하려면 ${id} 를 입력하세요`, run: '실제 서버에 실행', job: '작업', ok: '작업이 성공으로 끝났습니다', bad: '작업이 끝나지 못했습니다', going: '실행 중', fail: '요청하지 못했습니다' },
  en: { title: 'AWX remote recovery', desc: 'Runs a job pre-registered in AWX on real servers. The AI script shown here is never sent.', none: 'No AWX job is linked to this incident. Download the script, review it, and run it yourself.', admin: 'Sign in as admin to run it.', off: 'AWX is not set up.',
    type: (id) => `Type ${id} to run`, run: 'Run on real servers', job: 'Job', ok: 'The job finished successfully', bad: 'The job did not succeed', going: 'Running', fail: 'Request failed' },
};
const END = ['successful', 'failed', 'error', 'canceled'];

export default function RemoteRecovery({ lang, caseId, session }) {
  const t = T[lang] || T.en;
  const [confirm, setConfirm] = useState('');
  const [job, setJob] = useState(null); // { ref, number, status }
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const ref = job?.ref;
  const done = END.includes(job?.status);

  useEffect(() => {
    if (!ref || done) return undefined;
    const timer = setInterval(async () => {
      try { const r = await api(`remediate?job=${encodeURIComponent(ref)}`); setJob((j) => ({ ...j, status: r.status })); setError(''); } catch (e) { setError(`${t.fail}: ${e.message}`); }
    }, 4000);
    return () => clearInterval(timer);
  }, [ref, done, t]);

  const run = async (e) => {
    e.preventDefault();
    setBusy(true); setError('');
    try { const r = await api('remediate', { method: 'POST', body: { caseId, confirm } }); setJob({ ref: r.job, number: r.number, status: 'pending' }); setConfirm(''); } catch (err) { setError(`${t.fail}: ${err.message}`); } finally { setBusy(false); }
  };
  const why = !session.integrations?.awx ? t.off : !session.admin ? t.admin : !session.runnable?.includes(caseId) ? t.none : '';

  return (
    <div className="bg-slate-50 dark:bg-slate-900/50 rounded-xl p-5 border border-slate-200 dark:border-slate-700 space-y-3">
      <h4 className="font-bold">{t.title}</h4>
      <p className="text-sm text-slate-600 dark:text-slate-400">{t.desc}</p>
      {why && <p className="text-sm font-bold text-amber-700 dark:text-amber-400">{why}</p>}
      {!why && (!job || done) && (
        <form onSubmit={run} className="flex flex-wrap items-end gap-2">
          <label className="text-xs font-bold flex-1 min-w-48">{t.type(caseId)}
            <input value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="off" className="mt-1 w-full text-sm font-mono bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-600 rounded-lg px-3 py-2.5" />
          </label>
          <button disabled={busy || confirm !== caseId} className="text-sm font-bold rounded-lg px-4 py-2.5 bg-red-600 text-white disabled:opacity-40">{t.run}</button>
        </form>
      )}
      {job && <p role="status" className="text-sm flex items-center gap-2">{done ? (job.status === 'successful' ? <CheckCircle className="w-4 h-4 text-emerald-600" /> : null) : <Loader2 className="w-4 h-4 animate-spin" />}
        {t.job} {job.number}: {done ? (job.status === 'successful' ? t.ok : `${t.bad} (${job.status})`) : `${t.going} (${job.status})`}</p>}
      {error && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{error}</p>}
    </div>
  );
}
