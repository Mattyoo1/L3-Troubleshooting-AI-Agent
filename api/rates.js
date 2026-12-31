import { guard, limited, readBody } from '../lib/http.js';
import { mergeRates } from '../lib/finance.js';
import { UpstreamError, fail, getJson, okKey } from '../lib/upstream.js';

export const config = { maxDuration: 60 };
// 권역코드: 은행, 저축은행
const GROUPS = { bank: '020000', savings: '030300' };
const SERVICES = { deposit: 'depositProductsSearch', saving: 'savingProductsSearch' };

export default async function handler(req, res) {
  if (!guard(req, res, ['POST'])) return;
  if (await limited(req, res, 'rates', 10, 60)) return;
  const { key, kind } = readBody(req);
  if (!okKey(key) || !Object.hasOwn(SERVICES, String(kind))) return res.status(400).json({ error: '인증키와 상품 종류가 필요합니다' });
  const page = async (code, no) => {
    const q = new URLSearchParams({ auth: key, topFinGrpNo: code, pageNo: String(no) });
    const { result } = await getJson(`https://finlife.fss.or.kr/finlifeapi/${SERVICES[kind]}.json?${q}`);
    if (result?.err_cd !== '000') {
      // 기관이 알려 준 이유를 보여 주되, 키가 섞여 있으면 지운다.
      const why = String(result?.err_msg || result?.err_cd || '알 수 없는 오류').split(key).join('***').slice(0, 120);
      throw new UpstreamError(400, `금융감독원: ${why}`);
    }
    return result;
  };
  const load = async ([group, code]) => {
    const first = await page(code, 1);
    const last = Math.min(Number(first.max_page_no) || 1, 10);
    const rest = await Promise.all(Array.from({ length: last - 1 }, (_, i) => page(code, i + 2)));
    return [first, ...rest].flatMap((r) => mergeRates(r, group));
  };
  try {
    const rows = (await Promise.all(Object.entries(GROUPS).map(load))).flat();
    return res.status(200).json({ rows, fetchedAt: new Date().toISOString() });
  } catch (e) { return fail(res, e); }
}
