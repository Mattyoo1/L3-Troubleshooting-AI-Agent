import test from 'node:test';
import assert from 'node:assert/strict';
import { interest, mergeRates, num, parseFx, recentWeekdays, validSymbol } from '../lib/finance.js';

test('이자 계산', () => {
  assert.deepEqual(interest({ kind: 'deposit', amount: 10_000_000, months: 12, rate: 3, compound: false, taxRate: 15.4 }), { principal: 10_000_000, gross: 300_000, tax: 46_200, net: 253_800 });
  assert.equal(interest({ kind: 'saving', amount: 100_000, months: 12, rate: 12, compound: false, taxRate: 0 }).gross, 78_000);
  assert.equal(interest({ kind: 'deposit', amount: 1_000_000, months: 12, rate: 12, compound: true, taxRate: 0 }).gross, 126_825);
  assert.equal(interest({ kind: 'saving', amount: 100_000, months: 12, rate: 0, compound: true, taxRate: 0 }).gross, 0);
});
test('금리 합치기: 짝이 없거나 금리가 비면 버린다', () => {
  const rows = mergeRates({ baseList: [{ fin_co_no: '1', fin_prdt_cd: 'a', kor_co_nm: '가은행', fin_prdt_nm: '예금', dcls_month: '202612' }],
    optionList: [{ fin_co_no: '1', fin_prdt_cd: 'a', save_trm: '12', intr_rate: 2.5, intr_rate2: 3.1, intr_rate_type_nm: '단리' }, { fin_co_no: '1', fin_prdt_cd: 'a', save_trm: '24', intr_rate: null }, { fin_co_no: '2', fin_prdt_cd: 'a', save_trm: '12', intr_rate: 9 }] }, 'bank');
  assert.equal(rows.length, 1); assert.equal(rows[0].maxRate, 3.1); assert.equal(rows[0].months, 12);
});
test('환율: 쉼표, 100단위, 원화 제외', () => {
  const r = parseFx([{ result: 1, cur_unit: 'JPY(100)', deal_bas_r: '912.35', cur_nm: '일본 옌' }, { result: 1, cur_unit: 'USD', deal_bas_r: '1,339.2', ttb: '1,325.8', tts: '1,352.5' }, { result: 1, cur_unit: 'KRW', deal_bas_r: '1' }, { result: 3, cur_unit: null }]);
  assert.deepEqual(r.map((x) => [x.code, x.unit, x.rate]), [['JPY', 100, 912.35], ['USD', 1, 1339.2]]);
});
test('평일과 숫자, 종목코드', () => {
  assert.deepEqual(recentWeekdays(3, Date.parse('2026-12-27T20:00:00Z')), ['20261228', '20261225', '20261224']);
  assert.equal(num(''), null); assert.equal(num('0'), 0);
  assert.ok(validSymbol('KR', '005930') && validSymbol('US', 'BRK.B')); assert.ok(!validSymbol('KR', '../../') && !validSymbol('US', 'A&B') && !validSymbol('XX', 'AAPL'));
});
