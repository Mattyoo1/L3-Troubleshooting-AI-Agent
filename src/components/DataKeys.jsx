import { useState } from 'react';
import { X } from 'lucide-react';

const FIELDS = [
  ['finlife', '금융감독원 금융상품한눈에 인증키', '예금·적금 금리(은행, 저축은행)'], ['exim', '한국수출입은행 환율 인증키', '고시환율'],
  ['kisKey', '한국투자증권 App Key', '국내 주식'], ['kisSecret', '한국투자증권 App Secret', '국내 주식'], ['finnhub', 'Finnhub API 키', '미국 주식'],
];

export default function DataKeys({ connections, onChange, onAi, onClose }) {
  const [form, setForm] = useState(connections.data || {});
  const save = (e) => {
    e.preventDefault();
    const data = Object.fromEntries(Object.entries(form).map(([k, v]) => [k, typeof v === 'string' ? v.trim() : v]).filter(([, v]) => v));
    if (data.kisKey !== connections.data?.kisKey || data.kisSecret !== connections.data?.kisSecret) delete data.kisSession;
    onChange({ ...connections, data });
    onClose();
  };
  return (
    <div className="fixed inset-0 z-50 bg-black/50" onClick={onClose}>
      <form role="dialog" aria-modal="true" aria-label="데이터 연결" onSubmit={save} onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.key === 'Escape' && onClose()} className="absolute inset-x-0 bottom-0 max-h-[88dvh] space-y-4 overflow-y-auto rounded-t-2xl bg-white p-4 text-zinc-900 dark:bg-zinc-900 dark:text-zinc-100 md:inset-x-auto md:bottom-auto md:right-4 md:top-14 md:w-96 md:rounded-2xl">
        <div className="flex items-center justify-between"><h2 className="font-bold">데이터 연결</h2><button type="button" aria-label="닫기" className="p-2" onClick={onClose}><X className="h-5 w-5" /></button></div>
        {FIELDS.map(([id, name, use]) => (
          <label key={id} className="block text-sm font-bold">{name}<span className="block font-normal text-zinc-500">{use}</span>
            <input type="password" autoComplete="off" spellCheck={false} maxLength={512} value={form[id] || ''} onChange={(e) => setForm({ ...form, [id]: e.target.value })} className="mt-1 w-full rounded-lg border border-zinc-300 bg-white px-3 py-2.5 font-mono text-base font-normal dark:border-zinc-600 dark:bg-zinc-800" /></label>
        ))}
        <label className="flex gap-2 text-sm"><input type="checkbox" checked={!!connections.remember} onChange={(e) => onChange({ ...connections, remember: e.target.checked })} /><span><b>이 기기에 기억</b><br />끄면 탭을 닫을 때 키가 지워집니다. 공용 PC에서는 끄세요.</span></label>
        <p className="text-sm text-zinc-500">본인이 발급받은 키만 넣으세요. 키는 이 사이트의 서버를 거쳐 해당 기관으로만 전달되고 서버에 저장하지 않습니다. 증권사 키로는 시세만 조회하며 주문·계좌 기능은 없습니다.</p>
        <div className="grid grid-cols-2 gap-2"><button type="button" onClick={onAi} className="rounded-lg bg-zinc-200 py-2.5 font-bold dark:bg-zinc-800">AI 연결</button><button className="rounded-lg bg-blue-800 py-2.5 font-bold text-white">저장</button></div>
      </form>
    </div>
  );
}
