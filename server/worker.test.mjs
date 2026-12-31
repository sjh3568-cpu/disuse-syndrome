// 창구 시험(가짜 창고, 인터넷 없음): node --test server/worker.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import w, { summary } from './worker.js';
let rows, mode, puts;
globalThis.fetch = async (u, o = {}) => {
  if (o.method === 'PUT') { puts++; if (mode === 'nowrite') return new Response('{}', { status: 403 }); rows = JSON.parse(o.body); if (mode === 'race') { mode = ''; rows = [...rows.slice(0, -1), { name: '동시' }]; } return new Response('{}'); }
  return mode === 'down' ? new Response('{}', { status: 429 }) : mode === 'odd' ? new Response('{"message":"x"}') : new Response(JSON.stringify({ record: rows }));
};
let left = 99; const lim = { limit: async () => ({ success: left-- > 0 }) };
const env = { STORE_ID: 'x', STORE_KEY: '열쇠값', ADMIN_PW: '긴 비밀번호 한 줄', SUBMITS: lim, LOGINS: lim, WAIT: 0 };
const call = async (m, at, body, pw) => { const r = await w.fetch(new Request('https://t' + at, { method: m, body: body && JSON.stringify(body), headers: pw ? { authorization: 'Bearer ' + encodeURIComponent(pw) } : {} }), env, { waitUntil() {} }); const t = await r.text(); assert.ok(!t.includes('열쇠값')); return [r.status, t]; };
const items = (n = 7) => Array.from({ length: 10 }, (_, i) => ({ q: i + 1, correct: i < n }));
const good = { name: '가나', dept: '3병동', hospital: '복주회복병원', level: 'basic', items: items() };
const fresh = () => { rows = [1, 2, 3].map((i) => ({ name: '사람' + i, dept: '가', date: 'd' + i, score: i + 5, total: 10, items: items() })); mode = ''; puts = 0; left = 99; };

test('내기: 한 건 늘고 점수·날짜는 창구가 셈, 돌려주는 것은 됨뿐', async () => { fresh(); assert.deepEqual(await call('POST', '/submit', { ...good, score: 99, date: 'x', extra: 1 }), [200, '{"ok":true}']); assert.equal(rows.length, 4); const r = rows[3]; assert.equal(r.score, 7); assert.match(r.date, /^20\d\d\. /); assert.ok(!('extra' in r)); });
test('내기: 태그는 빠지고 모양이 다르면 거절', async () => { fresh(); await call('POST', '/submit', { ...good, name: '<img src=x onerror="a()">가' }); assert.ok(!/[<>"]/.test(rows[3].name)); const n = puts;
  for (const b of [null, [], {}, { ...good, name: '' }, { ...good, hospital: '다른 곳' }, { ...good, dept: '' }, { ...good, items: items().slice(1) }, { ...good, items: Array(10).fill(null) }, { ...good, items: Array(10).fill({ q: 1, correct: true }) }, { ...good, level: 'x' }]) assert.equal((await call('POST', '/submit', b))[0], 400, JSON.stringify(b)?.slice(0, 60)); assert.equal(puts, n); assert.equal((await call('POST', '/submit', { ...good, hospital: '외부 방문자', dept: '' }))[0], 200); });
test('창고를 못 읽으면 덮어쓰지 않고 실패를 알림', async () => { for (const m of ['down', 'odd']) { fresh(); mode = m; assert.equal((await call('POST', '/submit', good))[0], 503); assert.equal(puts, 0); } fresh(); mode = 'nowrite'; assert.equal((await call('POST', '/submit', good))[0], 503); });
test('비밀번호 없이는 읽기·고치기·지우기 거절', async () => { fresh(); for (const pw of [null, '틀림', '긴 비밀번호 한 줄 ', '%']) for (const m of ['GET', 'DELETE']) assert.equal((await call(m, '/admin', m === 'DELETE' ? { idx: 0 } : null, pw))[0], 401); for (const [m, a] of [['GET', '/submit'], ['PUT', '/submit'], ['PUT', '/admin'], ['DELETE', '/submit'], ['GET', '/']]) assert.ok([401, 404].includes((await call(m, a))[0])); assert.equal(puts, 0);
  const r = await w.fetch(new Request('https://t/admin'), { ...env, ADMIN_PW: undefined }, {}); assert.equal(r.status, 401); });
test('관리자: 보기와 고른 한 건만 지우기, 자리가 밀렸으면 안 지움', async () => { fresh(); const [c, t] = await call('GET', '/admin', null, env.ADMIN_PW); assert.equal(c, 200); assert.equal(JSON.parse(t).rows.length, 3); assert.equal((await call('DELETE', '/admin', { idx: 0, name: '사람2', date: 'd2', score: 7 }, env.ADMIN_PW))[0], 409); assert.equal((await call('DELETE', '/admin', { idx: 1, name: '사람2', date: 'd2', score: 7 }, env.ADMIN_PW))[0], 200); assert.deepEqual(rows.map((r) => r.name), ['사람1', '사람3']);
  rows[0] = { ...rows[0], name: '<img src=x onerror=a()>', score: '<b>', level: '"><b>', items: [{ q: '<i>', correct: 'x' }] }; const [, v] = await call('GET', '/admin', null, env.ADMIN_PW); assert.ok(!/[<>]/.test(v)); const [x] = JSON.parse(v).rows; assert.equal((await call('DELETE', '/admin', { idx: 0, ...x }, env.ADMIN_PW))[0], 200); assert.equal(rows.length, 1); });
test('요약: 이름 없음, 3명 안 되는 부서 없음', async () => { fresh(); rows.push({ name: '혼자', dept: '나', score: 1 }); const [, t] = await call('GET', '/summary'); assert.ok(!/사람|혼자|"나"/.test(t)); const s = JSON.parse(t); assert.equal(s.people, 4); assert.deepEqual(s.depts, [{ dept: '가', avg: 7, count: 3 }]); assert.deepEqual(summary([]).depts, []); });
test('너무 잦으면 거절', async () => { fresh(); left = 0; assert.equal((await call('POST', '/submit', good))[0], 429); assert.equal((await call('GET', '/admin', null, env.ADMIN_PW))[0], 429); });
test('같은 때 낸 사람에게 밀려나면 다시 넣음 — 둘 다 남고 겹치지 않음', async () => { fresh(); mode = 'race'; assert.equal((await call('POST', '/submit', good))[0], 200); assert.deepEqual(rows.slice(3).map((r) => r.name), ['동시', '가나']); });
test('부서 칸에 constructor 같은 이름이 와도 요약이 멈추지 않음', () => { for (const dept of ['constructor', '__proto__', 'toString']) assert.equal(summary([{ name: 'a', dept, score: 5 }]).people, 1); });
