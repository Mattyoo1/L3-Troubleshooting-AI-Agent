import { useEffect, useRef, useState } from 'react';
import { BookOpen, Check, KeyRound, Loader2, MessageCircle, Mic, PenLine, Plus, RotateCcw, Send, Square, Trash2, Volume2 } from 'lucide-react';
import AiSettings from './components/AiSettings.jsx';
import { askAI, parseJson } from './lib/client.js';
import { errorText } from './lib/errors.js';
import { Recognition, canSpeak, speak } from './lib/speech.js';
import { LANGS, LEVELS, SCENES, addWord, dueWords, grade, importWords, normalizeTurn, reviewPrompt, systemPrompt } from './lib/study.js';
import { useConnections, useStored } from './lib/useConnections.js';

const field = 'w-full rounded-xl border border-stone-300 bg-white px-3 py-2.5 text-base dark:border-stone-600 dark:bg-stone-800';
const main = 'rounded-xl bg-teal-700 px-4 py-2.5 font-bold text-white disabled:opacity-40';
const soft = 'rounded-xl bg-stone-200/70 px-3 py-2 text-sm font-bold dark:bg-stone-800';

async function askTutor(ai, system, messages) {
  const r = await askAI(ai, { systemPrompt: system, messages, isJsonMode: true });
  const turn = normalizeTurn(parseJson(r.text));
  if (!turn.reply) throw new Error('AI가 답을 만들지 못했습니다. 다시 시도하세요.');
  return turn;
}

function Turn({ turn, lang, words, onSave }) {
  const [open, setOpen] = useState(false);
  const [target] = turn.reply.split(/\n?한국어 연습:/);
  return (
    <div className="space-y-3">
      <div>
        <p className="whitespace-pre-wrap text-lg leading-relaxed" lang={lang}>{turn.reply}</p>
        {turn.reading && <p className="mt-1 text-sm text-stone-500 dark:text-stone-400">{turn.reading}</p>}
        {open && <p className="mt-2 text-stone-700 dark:text-stone-300">{turn.translation}</p>}
        <div className="mt-2 flex gap-2">
          {canSpeak() && <button className={soft} onClick={() => speak(target, LANGS[lang].bcp)} aria-label="소리로 듣기"><Volume2 className="h-4 w-4" /></button>}
          {turn.translation && <button className={soft} aria-expanded={open} onClick={() => setOpen(!open)}>{open ? '뜻 숨기기' : '뜻 보기'}</button>}
        </div>
      </div>
      {turn.corrections.length > 0 && (
        <ul className="space-y-2 border-l-2 border-amber-500 pl-3">
          {turn.corrections.map((c, i) => (
            <li key={i}>{c.original && <><s className="text-stone-500">{c.original}</s><br /></>}<b lang={lang}>{c.better}</b>{c.why && <p className="text-sm text-stone-600 dark:text-stone-400">{c.why}</p>}</li>
          ))}
        </ul>
      )}
      {turn.words.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {turn.words.map((w) => {
            const saved = words.some((x) => x.lang === lang && x.term === w.term);
            return <button key={w.term} disabled={saved} onClick={() => onSave(w)} className={`${soft} flex items-center gap-1 text-left`}>{saved ? <Check className="h-4 w-4 shrink-0" /> : <Plus className="h-4 w-4 shrink-0" />}<span><span lang={lang}>{w.term}</span> <span className="font-normal">{w.meaning}</span></span></button>;
          })}
        </div>
      )}
    </div>
  );
}

function Talk({ ai, prefs, setPrefs, words, saveWord, needAi }) {
  const { lang, level, mode, scene } = prefs;
  const [log, setLog] = useState([]);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [listening, setListening] = useState(false);
  const rec = useRef(null);
  const end = useRef(null);
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }); }, [log, busy]);
  useEffect(() => () => rec.current?.abort(), []);

  const send = async (first) => {
    if (!ai) return needAi();
    const said = first ? '' : text.trim();
    if (!first && !said) return undefined;
    const next = first ? [] : [...log, { role: 'user', text: said }];
    setLog(next); setText(''); setBusy(true); setError('');
    try {
      const history = next.slice(-20).map((m) => ({ role: m.role, content: m.role === 'user' ? m.text : m.turn.reply }));
      // 대화는 사용자 차례로 시작해야 하는 AI 회사가 있어 첫 줄을 넣는다.
      const messages = history[0]?.role === 'user' ? history : [{ role: 'user', content: '(대화를 시작해 주세요)' }, ...history];
      const turn = await askTutor(ai, systemPrompt(prefs), messages);
      setLog([...next, { role: 'assistant', turn }]);
    } catch (e) { setError(errorText(e)); setLog(next.slice(0, first ? 0 : -1)); setText(said); } finally { setBusy(false); }
    return undefined;
  };
  const listen = () => {
    if (listening) { rec.current?.stop(); return; }
    const SR = Recognition();
    if (!SR) { setError('이 브라우저는 음성 입력을 지원하지 않습니다. 키보드의 마이크를 써 보세요.'); return; }
    const r = new SR();
    rec.current = r;
    r.lang = LANGS[lang].bcp; r.interimResults = true;
    r.onresult = (e) => setText([...e.results].map((x) => x[0].transcript).join(''));
    r.onerror = (e) => { if (e.error !== 'aborted') setError('음성을 듣지 못했습니다. 마이크 권한을 확인하세요.'); };
    r.onend = () => setListening(false);
    r.start(); setListening(true);
  };
  const change = (p) => { setPrefs({ ...prefs, ...p }); setLog([]); setError(''); };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex-1 space-y-6 overflow-y-auto px-4 py-4">
        {log.length === 0 && !busy && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-2">
              {[['practice', '상황 연습', '정한 상황에서 대화합니다'], ['exchange', '언어교환', 'AI 상대와 서로 가르칩니다']].map(([id, name, desc]) => (
                <button key={id} aria-pressed={mode === id} onClick={() => change({ mode: id })} className={`rounded-xl border-2 p-3 text-left ${mode === id ? 'border-teal-700 bg-teal-50 dark:bg-teal-950' : 'border-stone-200 dark:border-stone-700'}`}><b>{name}</b><p className="text-sm text-stone-600 dark:text-stone-400">{desc}</p></button>
              ))}
            </div>
            <label className="block text-sm font-bold">수준<select className={`${field} mt-1 font-normal`} value={level} onChange={(e) => change({ level: e.target.value })}>{LEVELS.map((l) => <option key={l}>{l}</option>)}</select></label>
            {mode === 'practice' && <label className="block text-sm font-bold">상황<select className={`${field} mt-1 font-normal`} value={scene} onChange={(e) => change({ scene: e.target.value })}>{SCENES.map((s) => <option key={s}>{s}</option>)}</select></label>}
            <button className={`${main} w-full`} onClick={() => send(true)}>{ai ? '대화 시작' : 'AI 연결하고 시작'}</button>
          </div>
        )}
        {log.map((m, i) => m.role === 'user'
          ? <p key={i} className="ml-auto w-fit max-w-[85%] whitespace-pre-wrap rounded-2xl bg-teal-700 px-4 py-2.5 text-white">{m.text}</p>
          : <Turn key={i} turn={m.turn} lang={lang} words={words} onSave={saveWord} />)}
        {busy && <p role="status" className="flex items-center gap-2 text-stone-500"><Loader2 className="h-4 w-4 animate-spin" />답을 쓰는 중</p>}
        {error && <p role="alert" className="text-red-700 dark:text-red-400">{error}</p>}
        <div ref={end} />
      </div>
      {log.length > 0 && (
        <form onSubmit={(e) => { e.preventDefault(); if (!busy) send(false); }} className="flex items-end gap-2 border-t border-stone-200 p-3 dark:border-stone-800">
          <button type="button" className={soft} onClick={() => { setLog([]); setError(''); }} aria-label="새 대화"><RotateCcw className="h-5 w-5" /></button>
          <textarea aria-label="메시지" rows={1} maxLength={2000} value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); if (!busy) send(false); } }} placeholder={`${LANGS[lang].name}로 써 보세요`} className={`${field} min-w-0 resize-none`} />
          <button type="button" className={soft} onClick={listen} aria-label={listening ? '음성 입력 끝내기' : '음성 입력'}>{listening ? <Square className="h-5 w-5 text-red-600" /> : <Mic className="h-5 w-5" />}</button>
          <button className={main} disabled={busy || !text.trim()} aria-label="보내기"><Send className="h-5 w-5" /></button>
        </form>
      )}
    </div>
  );
}

function Review({ ai, prefs, words, saveWord, needAi }) {
  const [text, setText] = useState('');
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const run = async () => {
    if (!ai) return needAi();
    setBusy(true); setError(''); setResult(null);
    try { setResult(await askTutor(ai, reviewPrompt(prefs.lang, prefs.level), [{ role: 'user', content: text }])); } catch (e) { setError(errorText(e)); } finally { setBusy(false); }
    return undefined;
  };
  return (
    <div className="flex-1 space-y-4 overflow-y-auto p-4">
      <label className="block font-bold">내가 쓴 {LANGS[prefs.lang].name} 글<textarea rows={6} maxLength={5000} value={text} onChange={(e) => setText(e.target.value)} className={`${field} mt-1 font-normal`} placeholder="일기, 메일, 과제 글을 붙여넣으세요" /></label>
      <button className={`${main} w-full`} disabled={busy || !text.trim()} onClick={run}>{busy ? '고치는 중' : '고쳐 주세요'}</button>
      {error && <p role="alert" className="text-red-700 dark:text-red-400">{error}</p>}
      {result && <Turn turn={result} lang={prefs.lang} words={words} onSave={saveWord} />}
    </div>
  );
}

function Words({ lang, words, setWords }) {
  const [shown, setShown] = useState(false);
  const [msg, setMsg] = useState('');
  const [now, setNow] = useState(() => Date.now());
  const mine = words.filter((w) => w.lang === lang);
  const [card] = dueWords(words, lang, now);
  const answer = (ok) => { setWords(words.map((w) => (w.id === card.id ? grade(w, ok) : w))); setShown(false); setNow(Date.now()); };
  const save = () => {
    const url = URL.createObjectURL(new Blob([JSON.stringify(words, null, 2)], { type: 'application/json' }));
    Object.assign(document.createElement('a'), { href: url, download: 'words.json' }).click();
    URL.revokeObjectURL(url);
  };
  const load = async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    try { const next = importWords(words, await file.text()); setWords(next); setMsg(`${next.length - words.length}개를 추가했습니다.`); } catch { setMsg('단어장 파일을 읽지 못했습니다.'); }
  };
  return (
    <div className="flex-1 space-y-6 overflow-y-auto p-4">
      {card ? (
        <section className="space-y-4 rounded-2xl bg-teal-50 p-6 text-center dark:bg-teal-950">
          <p className="text-3xl font-bold" lang={lang}>{card.term}</p>
          {shown ? <><p>{card.reading}</p><p className="text-xl">{card.meaning}</p><div className="grid grid-cols-2 gap-2"><button className={soft} onClick={() => answer(false)}>몰랐어요</button><button className={main} onClick={() => answer(true)}>알았어요</button></div></>
            : <button className={main} onClick={() => setShown(true)}>뜻 확인</button>}
        </section>
      ) : <p className="text-stone-600 dark:text-stone-400">{mine.length ? '지금 복습할 단어가 없습니다.' : '대화나 교정에서 단어 옆 + 를 누르면 여기에 모입니다.'}</p>}
      <ul className="divide-y divide-stone-200 dark:divide-stone-800">
        {mine.map((w) => (
          <li key={w.id} className="flex items-center gap-2 py-2"><span className="min-w-0 flex-1"><b lang={lang}>{w.term}</b> <span className="text-sm text-stone-500">{w.reading}</span><br />{w.meaning}</span>
            {canSpeak() && <button className={soft} aria-label={`${w.term} 듣기`} onClick={() => speak(w.term, LANGS[lang].bcp)}><Volume2 className="h-4 w-4" /></button>}
            <button className={soft} aria-label={`${w.term} 지우기`} onClick={() => setWords(words.filter((x) => x.id !== w.id))}><Trash2 className="h-4 w-4" /></button></li>
        ))}
      </ul>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <button className={soft} disabled={!words.length} onClick={save}>파일로 저장</button>
        <label className={`${soft} cursor-pointer focus-within:outline focus-within:outline-2`}>파일 불러오기<input type="file" accept="application/json" className="sr-only" onChange={load} /></label>
        {msg && <span role="status">{msg}</span>}
      </div>
      <p className="text-sm text-stone-500">단어장은 이 기기의 브라우저에만 있습니다. 기기를 바꾸기 전에 파일로 저장하세요.</p>
    </div>
  );
}

const TABS = [['talk', '대화', MessageCircle], ['review', '교정', PenLine], ['words', '단어장', BookOpen]];

export default function App() {
  const { connections, update, ai } = useConnections();
  const [prefs, setPrefs] = useStored('prefs_v1', { lang: 'en', level: '초급', mode: 'practice', scene: SCENES[0] });
  const [words, setWords] = useStored('words_v1', []);
  const [tab, setTab] = useState('talk');
  const [settings, setSettings] = useState(false);
  const needAi = () => setSettings(true);
  const saveWord = (w) => { setWords((p) => addWord(p, prefs.lang, w)); navigator.storage?.persist?.(); };
  const due = dueWords(words, prefs.lang).length;
  return (
    <div className="mx-auto flex h-dvh max-w-2xl flex-col bg-stone-50 text-stone-900 dark:bg-stone-950 dark:text-stone-100">
      <header className="flex items-center gap-2 border-b border-stone-200 px-4 py-3 pt-[max(0.75rem,env(safe-area-inset-top))] dark:border-stone-800">
        <h1 className="flex-1 font-bold">말벗</h1>
        <select aria-label="배우는 언어" value={prefs.lang} onChange={(e) => setPrefs({ ...prefs, lang: e.target.value })} className="rounded-xl bg-stone-200/70 px-2 py-2 font-bold dark:bg-stone-800">{Object.entries(LANGS).map(([id, l]) => <option key={id} value={id}>{l.name}</option>)}</select>
        <button className={`${soft} flex items-center gap-1`} onClick={() => setSettings(true)}><KeyRound className="h-4 w-4" />{ai ? 'AI 연결됨' : 'AI 연결'}</button>
      </header>
      {tab === 'talk' && <Talk key={prefs.lang} {...{ ai, prefs, setPrefs, words, saveWord, needAi }} />}
      {tab === 'review' && <Review key={prefs.lang} {...{ ai, prefs, words, saveWord, needAi }} />}
      {tab === 'words' && <Words key={prefs.lang} {...{ lang: prefs.lang, words, setWords }} />}
      <nav className="grid grid-cols-3 border-t border-stone-200 pb-[env(safe-area-inset-bottom)] dark:border-stone-800">
        {TABS.map(([id, name, Icon]) => <button key={id} aria-current={tab === id ? 'page' : undefined} onClick={() => setTab(id)} className={`flex flex-col items-center gap-0.5 py-2.5 text-sm ${tab === id ? 'font-bold text-teal-700 dark:text-teal-400' : 'text-stone-500'}`}><Icon className="h-5 w-5" />{name}{id === 'words' && due > 0 ? ` ${due}` : ''}</button>)}
      </nav>
      {settings && <AiSettings lang="ko" connections={connections} onChange={update} onClose={() => setSettings(false)} />}
    </div>
  );
}
