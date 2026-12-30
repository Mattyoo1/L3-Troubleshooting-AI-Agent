import { useState } from 'react';
import { CheckCircle, Loader2, Trash2, X } from 'lucide-react';
import { PROVIDERS, detectProviders } from '../../lib/providers.js';
import { api } from '../lib/client.js';

const T = {
  ko: { title: 'AI 연결', key: 'API 키', ph: '키를 붙여넣으세요', connect: '연결', checking: '확인 중', found: '감지됨', which: '어느 회사의 키인가요?', model: '모델', remember: '이 기기에 기억', rememberNote: '끄면 탭을 닫을 때 키가 지워집니다. 공용 PC에서는 끄세요.', remove: '연결 해제', add: '다른 키 연결', close: '닫기',
    note: '키는 이 사이트의 서버를 거쳐 선택한 AI 회사로만 전달되며, 서버에 저장하지 않습니다.', bad: '키가 올바르지 않거나 권한이 없습니다.', down: 'AI 회사에 연결하지 못했습니다. 잠시 뒤 다시 시도하세요.', many: '시도가 많습니다. 1분 뒤 다시 하세요.' },
  en: { title: 'AI connection', key: 'API key', ph: 'Paste your key', connect: 'Connect', checking: 'Checking', found: 'detected', which: 'Which provider is this key from?', model: 'Model', remember: 'Remember on this device', rememberNote: 'When off, the key is removed when you close the tab. Keep it off on shared computers.', remove: 'Disconnect', add: 'Connect another key', close: 'Close',
    note: 'Your key passes through this site only to reach the AI provider. It is never stored on the server.', bad: 'The key is invalid or lacks permission.', down: 'Could not reach the provider. Try again shortly.', many: 'Too many attempts. Try again in a minute.' },
};
const btn = 'text-sm font-bold rounded-lg px-3 py-2.5 focus-visible:outline-2 focus-visible:outline-indigo-500';

export default function AiSettings({ lang, connections, onChange, onClose }) {
  const t = T[lang] || T.en;
  const { active, items, remember } = connections;
  const [adding, setAdding] = useState(!items[active]);
  const [key, setKey] = useState('');
  const [picked, setPicked] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const guess = detectProviders(key);
  const ask = key.trim().length >= 16 && guess.length !== 1;
  const current = items[active];

  const connect = async (e) => {
    e.preventDefault();
    setBusy(true); setError('');
    try {
      const r = await api('models', { method: 'POST', body: { apiKey: key.trim(), ...(ask && { provider: picked }) } });
      onChange({ ...connections, active: r.provider, items: { ...items, [r.provider]: { key: key.trim(), model: r.defaultModel, models: r.models } } });
      setKey(''); setAdding(false);
    } catch (err) {
      setError(err.status === 401 ? t.bad : err.status === 429 ? t.many : t.down);
    } finally { setBusy(false); }
  };
  const remove = () => {
    const rest = { ...items };
    delete rest[active];
    const next = Object.keys(rest)[0] || '';
    onChange({ ...connections, active: next, items: rest });
    setAdding(!next);
  };

  return (
    <div className="fixed inset-0 z-[100] bg-black/50" onClick={onClose}>
      <section role="dialog" aria-modal="true" aria-label={t.title} onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.key === 'Escape' && onClose()}
        className="absolute bottom-0 inset-x-0 md:bottom-auto md:left-auto md:top-14 md:right-4 md:w-80 max-h-[85dvh] overflow-y-auto bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 border border-slate-200 dark:border-slate-700 rounded-t-2xl md:rounded-xl shadow-2xl p-4 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="font-bold">{t.title}</h2>
          <button onClick={onClose} aria-label={t.close} className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"><X className="w-4 h-4" /></button>
        </div>

        {Object.keys(items).length > 0 && (
          <div className="flex flex-wrap gap-2">
            {Object.keys(items).map((id) => (
              <button key={id} aria-pressed={id === active} onClick={() => { onChange({ ...connections, active: id }); setAdding(false); }}
                className={`${btn} border ${id === active ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-900/40' : 'border-slate-200 dark:border-slate-700'}`}>{PROVIDERS[id].emoji} {PROVIDERS[id].label}</button>
            ))}
          </div>
        )}

        {current && !adding && (
          <div className="space-y-3">
            <label className="block text-xs font-bold">{t.model}
              <select value={current.model} onChange={(e) => onChange({ ...connections, items: { ...items, [active]: { ...current, model: e.target.value } } })}
                className="mt-1 w-full text-sm font-normal bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-600 rounded-lg px-2 py-2.5">
                {current.models.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
              </select>
            </label>
            <div className="flex gap-2">
              <button onClick={() => setAdding(true)} className={`${btn} flex-1 bg-slate-100 dark:bg-slate-800`}>{t.add}</button>
              <button onClick={remove} className={`${btn} text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-900/20 flex items-center gap-1`}><Trash2 className="w-4 h-4" />{t.remove}</button>
            </div>
          </div>
        )}

        {adding && (
          <form onSubmit={connect} className="space-y-3">
            <label className="block text-xs font-bold">{t.key}
              <input type="password" value={key} onChange={(e) => { setKey(e.target.value); setPicked(''); setError(''); }} placeholder={t.ph} autoComplete="off" spellCheck={false} autoFocus
                className="mt-1 w-full text-sm font-mono font-normal bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-600 rounded-lg px-3 py-2.5" />
            </label>
            {guess.length === 1 && <p className="text-xs text-emerald-700 dark:text-emerald-400">{PROVIDERS[guess[0]].label} {t.found}</p>}
            {ask && (
              <label className="block text-xs font-bold">{t.which}
                <select required value={picked} onChange={(e) => setPicked(e.target.value)} className="mt-1 w-full text-sm font-normal bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-600 rounded-lg px-2 py-2.5">
                  <option value="" />
                  {Object.entries(PROVIDERS).filter(([id]) => !guess.length || guess.includes(id)).map(([id, p]) => <option key={id} value={id}>{p.label}</option>)}
                </select>
              </label>
            )}
            {error && <p role="alert" className="text-xs text-red-600 dark:text-red-400">{error}</p>}
            <button disabled={busy || key.trim().length < 16 || (ask && !picked)} className={`${btn} w-full bg-indigo-600 hover:bg-indigo-500 text-white disabled:opacity-40 flex items-center justify-center gap-2`}>
              {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle className="w-4 h-4" />}{busy ? t.checking : t.connect}
            </button>
          </form>
        )}

        <label className="flex items-start gap-2 text-xs">
          <input type="checkbox" checked={!!remember} onChange={(e) => onChange({ ...connections, remember: e.target.checked })} className="mt-0.5" />
          <span><b>{t.remember}</b><br /><span className="text-slate-500 dark:text-slate-400">{t.rememberNote}</span></span>
        </label>
        <p className="text-xs text-slate-500 dark:text-slate-400">{t.note}</p>
      </section>
    </div>
  );
}
