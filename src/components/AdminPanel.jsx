import { useState } from 'react';
import { X } from 'lucide-react';
import { api } from '../lib/client.js';

const T = {
  ko: { title: '관리자와 연동', pw: '관리자 비밀번호', login: '로그인', logout: '로그아웃', on: '연결됨', off: '설정 필요', test: 'Slack·메일로 시험 알림 보내기', close: '닫기', setup: '서버에 ADMIN_PASSWORD(12자 이상)와 SESSION_SECRET(32자 이상)을 등록해야 로그인할 수 있습니다.',
    bad: '비밀번호가 맞지 않습니다.', many: '시도가 많습니다. 15분 뒤 다시 하세요.', fail: '처리하지 못했습니다.', sent: '전송됨', failed: '전송 실패', offs: '연동 안 됨',
    names: { store: '저장소 (Upstash Redis)', slack: 'Slack 알림', email: '메일 알림 (Resend)', alerts: '장애 알림 수신', awx: '원격 복구 (AWX)' } },
  en: { title: 'Admin and integrations', pw: 'Admin password', login: 'Sign in', logout: 'Sign out', on: 'Connected', off: 'Not set up', test: 'Send a test alert to Slack and email', close: 'Close', setup: 'Set ADMIN_PASSWORD (12+ characters) and SESSION_SECRET (32+ characters) on the server to enable sign-in.',
    bad: 'Wrong password.', many: 'Too many attempts. Try again in 15 minutes.', fail: 'Request failed.', sent: 'sent', failed: 'failed', offs: 'not connected',
    names: { store: 'Storage (Upstash Redis)', slack: 'Slack alerts', email: 'Email alerts (Resend)', alerts: 'Incident intake', awx: 'Remote recovery (AWX)' } },
};

export default function AdminPanel({ lang, session, onRefresh, onClose }) {
  const t = T[lang] || T.en;
  const [pw, setPw] = useState('');
  const [msg, setMsg] = useState('');
  const run = async (fn) => {
    setMsg('');
    try { await fn(); } catch (e) { setMsg(e.status === 401 ? t.bad : e.status === 429 ? t.many : t.fail); }
  };
  const login = (e) => { e.preventDefault(); run(async () => { await api('session', { method: 'POST', body: { password: pw } }); setPw(''); await onRefresh(); }); };
  const word = { sent: t.sent, failed: t.failed, off: t.offs };
  const test = () => run(async () => { const { sent } = await api('alerts', { method: 'POST' }); setMsg(`Slack: ${word[sent.slack]} · Email: ${word[sent.email]}`); });

  return (
    <div className="fixed inset-0 z-[100] bg-black/50" onClick={onClose}>
      <section role="dialog" aria-modal="true" aria-label={t.title} onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.key === 'Escape' && onClose()}
        className="absolute bottom-0 inset-x-0 md:bottom-auto md:left-auto md:top-14 md:right-4 md:w-96 max-h-[85dvh] overflow-y-auto bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 border border-slate-200 dark:border-slate-700 rounded-t-2xl md:rounded-xl shadow-2xl p-4 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="font-bold">{t.title}</h2>
          <button onClick={onClose} aria-label={t.close} className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"><X className="w-4 h-4" /></button>
        </div>
        <ul className="text-sm divide-y divide-slate-200 dark:divide-slate-700">
          {Object.entries(t.names).map(([k, name]) => (
            <li key={k} className="flex justify-between py-2"><span>{name}</span><b className={session.integrations?.[k] ? 'text-emerald-700 dark:text-emerald-400' : 'text-slate-500'}>{session.integrations?.[k] ? t.on : t.off}</b></li>
          ))}
        </ul>
        {session.admin ? (
          <div className="space-y-2">
            <button onClick={test} className="w-full text-sm font-bold rounded-lg py-2.5 bg-indigo-600 text-white">{t.test}</button>
            <button onClick={() => run(async () => { await api('session', { method: 'DELETE' }); await onRefresh(); })} className="w-full text-sm font-bold rounded-lg py-2.5 bg-slate-100 dark:bg-slate-800">{t.logout}</button>
          </div>
        ) : session.integrations?.login ? (
          <form onSubmit={login} className="space-y-2">
            <label className="block text-xs font-bold">{t.pw}
              <input type="password" autoComplete="current-password" autoFocus value={pw} onChange={(e) => setPw(e.target.value)} className="mt-1 w-full text-sm bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-600 rounded-lg px-3 py-2.5" />
            </label>
            <button disabled={!pw} className="w-full text-sm font-bold rounded-lg py-2.5 bg-indigo-600 text-white disabled:opacity-40">{t.login}</button>
          </form>
        ) : <p className="text-sm">{t.setup}</p>}
        {msg && <p role="status" className="text-sm">{msg}</p>}
      </section>
    </div>
  );
}
