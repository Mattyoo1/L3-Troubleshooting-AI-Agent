// 서버와 화면이 함께 쓰는 계산과 변환. 원본에 없는 값은 만들지 않고 null로 둔다.
export const num = (v) => {
  if (v === null || v === undefined || String(v).trim() === '') return null;
  const n = Number(String(v).replace(/,/g, ''));
  return Number.isFinite(n) ? n : null;
};

// 금감원 금융상품한눈에: baseList(상품)와 optionList(기간별 금리)를 한 줄씩 합친다.
export function mergeRates(result, group) {
  const base = new Map((result?.baseList || []).map((b) => [`${b.fin_co_no}|${b.fin_prdt_cd}`, b]));
  return (result?.optionList || []).flatMap((o) => {
    const b = base.get(`${o.fin_co_no}|${o.fin_prdt_cd}`);
    if (!b || num(o.intr_rate) === null) return [];
    return [{
      id: [o.fin_co_no, o.fin_prdt_cd, o.save_trm, o.intr_rate_type_nm, o.rsrv_type_nm].join('|'), group,
      company: b.kor_co_nm, product: b.fin_prdt_nm, months: num(o.save_trm), rate: num(o.intr_rate), maxRate: num(o.intr_rate2) ?? num(o.intr_rate),
      compound: o.intr_rate_type_nm === '복리', reserve: o.rsrv_type_nm || '', condition: b.spcl_cnd || '', who: b.join_member || '', how: b.join_way || '', month: b.dcls_month || '',
    }];
  });
}

// 만기 이자. 예금은 한 번에 맡기고, 적금은 매달 같은 금액을 넣는 경우다. 실제 상품의 계산 방식과 다를 수 있다.
export function interest({ kind, amount, months, rate, compound, taxRate }) {
  const r = rate / 100 / 12;
  const principal = kind === 'saving' ? amount * months : amount;
  let gross;
  if (kind === 'saving') gross = compound && r ? amount * (1 + r) * (((1 + r) ** months - 1) / r) - principal : amount * r * (months * (months + 1)) / 2;
  else gross = compound ? amount * ((1 + r) ** months - 1) : amount * r * months;
  const tax = Math.floor(gross * taxRate / 100);
  return { principal, gross: Math.floor(gross), tax, net: Math.floor(gross) - tax };
}

// 수출입은행 고시환율. JPY(100)처럼 100단위 통화는 단위를 따로 둔다.
export function parseFx(rows) {
  return (Array.isArray(rows) ? rows : []).flatMap((x) => {
    const m = /^([A-Z]{3})(?:\((\d+)\))?$/.exec(x?.cur_unit || '');
    const rate = num(x?.deal_bas_r);
    if (x?.result !== 1 || !m || m[1] === 'KRW' || rate === null) return [];
    return [{ code: m[1], unit: Number(m[2] || 1), name: x.cur_nm || '', rate, buy: num(x.ttb), sell: num(x.tts) }];
  });
}

const KST = 9 * 3600e3;
export const kstDay = (ms = Date.now()) => new Date(ms + KST).toISOString().slice(0, 10).replace(/-/g, '');
// 최근 평일 n일(토·일 제외). 공휴일은 고시가 비어 있으므로 화면에서 건너뛴다.
export function recentWeekdays(n, ms = Date.now()) {
  const out = [];
  for (let t = ms; out.length < n; t -= 86400e3) if (![0, 6].includes(new Date(t + KST).getUTCDay())) out.push(kstDay(t));
  return out;
}

export const validSymbol = (market, s) => typeof s === 'string' && ((market === 'KR' && /^[0-9A-Z]{6}$/.test(s)) || (market === 'US' && /^[A-Z][A-Z0-9.-]{0,9}$/.test(s)));
