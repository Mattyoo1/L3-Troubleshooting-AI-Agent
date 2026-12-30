import test from 'node:test';
import assert from 'node:assert/strict';
import { addWord, dueWords, grade, importWords, normalizeTurn, systemPrompt } from '../src/lib/study.js';

test('AI 답이 이상해도 화면용 모양으로 정리한다', () => {
  assert.deepEqual(normalizeTurn(null), { reply: '', reading: '', translation: '', corrections: [], words: [] });
  const t = normalizeTurn({ reply: ' Hi ', corrections: [{ original: 'a', better: 'a' }, { original: 'I goed', better: 'I went', why: 1 }, null], words: 'x' });
  assert.equal(t.reply, 'Hi'); assert.equal(t.corrections.length, 1); assert.equal(t.corrections[0].why, ''); assert.deepEqual(t.words, []);
});
test('간격 반복', () => {
  let w = addWord([], 'en', { term: 'apple', meaning: '사과' }, 0);
  assert.equal(addWord(w, 'en', { term: 'apple', meaning: 'x' }).length, 1);
  assert.equal(dueWords(w, 'en', 0).length, 1); assert.equal(dueWords(w, 'ja', 0).length, 0);
  w = [grade(w[0], true, 0)]; assert.equal(w[0].due, 86400e3); assert.equal(dueWords(w, 'en', 1).length, 0);
  assert.equal(grade(w[0], false, 5).box, 0);
});
test('단어장 불러오기는 잘못된 항목을 버린다', () => {
  const r = importWords([], JSON.stringify([{ lang: 'en', term: 'a', meaning: 'b', box: 99 }, { lang: '__proto__', term: 'a', meaning: 'b' }, { lang: 'en', term: {}, meaning: 'b' }, null]));
  assert.equal(r.length, 1); assert.equal(r[0].box, 5);
  assert.throws(() => importWords([], '{}'));
});
test('프롬프트에 언어와 상황이 들어간다', () => {
  assert.match(systemPrompt({ mode: 'practice', lang: 'ja', level: '초급', scene: '면접' }), /일본어[\s\S]*면접|면접[\s\S]*일본어/);
  assert.match(systemPrompt({ mode: 'exchange', lang: 'en', level: '초급' }), /한국어 연습/);
});
