// 비사용증후군 퀴즈 응답 창구(2026-12-31) — 창고 열쇠는 여기 비밀 칸에만 있고 공개 화면에는 없다.
//   POST   /submit   누구나 — 응답 한 건 내기만(돌려주는 것은 됨·안 됨뿐)
//   GET    /summary  누구나 — 사람 수·평균과 3명 이상인 부서 평균만(이름 없음, 5분 동안 같은 답)
//   GET    /admin    관리자 비밀번호 — 응답 전체
//   DELETE /admin    관리자 비밀번호 — 고른 한 건 지우기
// 비밀 칸: STORE_ID · STORE_KEY · ADMIN_PW (server/set-secrets.py 로 넣는다)
const SITE = 'https://sjh3568-cpu.github.io', STORE = 'https://api.jsonbin.io/v3/b/';
const HOSPITALS = ['복주회복병원', '경도요양병원', '복주요양원', '외부 방문자'];
const FULL = 95000;   // 창고 한 칸 한도(100KB) 앞에서 멈춘다

const reply = (code, body, more = {}) => new Response(JSON.stringify(body), { status: code, headers: {
  'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff',
  'access-control-allow-origin': SITE, 'access-control-allow-methods': 'GET, POST, DELETE, OPTIONS', 'access-control-allow-headers': 'content-type, authorization', vary: 'Origin', ...more } });

// 응답 글은 관리자 화면에 그려지므로 태그·따옴표가 될 글자를 뺀다
export const plain = (s, max) => (typeof s === 'string' ? s : '').replace(/[<>&"'`\\\u0000-\u001f\u007f]/g, '').trim().slice(0, max);

export function entry(b, now = new Date()) {
  if (!b || typeof b !== 'object' || Array.isArray(b)) return null;
  const name = plain(b.name, 30), dept = plain(b.dept, 40), items = b.items;
  if (!name || !HOSPITALS.includes(b.hospital) || (!dept && b.hospital !== '외부 방문자') || !['basic', 'advanced'].includes(b.level)) return null;
  if (!Array.isArray(items) || items.length !== 10 || new Set(items.map((i) => i?.q)).size !== 10) return null;
  if (!items.every((i) => i && Number.isInteger(i.q) && i.q >= 1 && i.q <= 10 && typeof i.correct === 'boolean')) return null;
  const at = { timeZone: 'Asia/Seoul' };
  return { name, dept, hospital: b.hospital, date: now.toLocaleDateString('ko-KR', at) + ' ' + now.toLocaleTimeString('ko-KR', { ...at, hour: '2-digit', minute: '2-digit' }),
    score: items.filter((i) => i.correct).length, total: 10, level: b.level, items: items.map((i) => ({ q: i.q, correct: i.correct })) };
}

// 창고에 이미 든 글도 믿지 않는다 — 관리자 화면에 그대로 그려지므로 나갈 때도 거른다
export const clean = (r) => ({ name: plain(r.name, 60), dept: plain(r.dept, 60), ...(r.hospital === undefined ? {} : { hospital: plain(r.hospital, 60) }), date: plain(r.date, 60),
  score: Number(r.score) || 0, total: Number(r.total) || 10, ...(r.level === undefined ? {} : { level: r.level === 'advanced' ? 'advanced' : 'basic' }),
  items: (Array.isArray(r.items) ? r.items : []).map((i) => ({ q: Number(i?.q) || 0, correct: i?.correct === true })) });

let kept = null;   // 요약은 5분 동안 같은 답 — 창고 부르는 횟수를 아낀다

export function summary(rows) {
  const last = [...new Map(rows.map((r) => [r.name + '__' + (r.dept || ''), r])).values()];
  const avg = (l) => Math.round(l.reduce((s, r) => s + r.score, 0) / l.length * 10) / 10, by = Object.create(null);   // 부서 칸은 아무 글이나 온다 — 'constructor' 같은 이름에도 멈추지 않게
  for (const r of last) (by[plain(r.dept, 40) || '미입력'] ??= []).push(r);
  return { people: last.length, avg: last.length ? avg(last) : 0, top: last.length ? Math.max(...last.map((r) => r.score)) : 0,
    depts: Object.entries(by).filter(([, l]) => l.length >= 3).map(([dept, l]) => ({ dept, avg: avg(l), count: l.length })).sort((a, b) => b.avg - a.avg) };
}

async function read(env) {
  const r = await fetch(STORE + env.STORE_ID + '/latest', { headers: { 'X-Master-Key': env.STORE_KEY } });
  const rows = r.ok ? (await r.json()).record : null;
  if (!Array.isArray(rows)) throw new Error('창고 읽기 ' + r.status);   // 못 읽었는데 새로 쓰면 있던 응답이 모두 사라진다
  return rows.filter((x) => !x.init);
}
async function write(env, rows) {
  const body = JSON.stringify(rows);
  if (new TextEncoder().encode(body).length > FULL) throw new Error('창고가 참');
  const r = await fetch(STORE + env.STORE_ID, { method: 'PUT', headers: { 'content-type': 'application/json', 'X-Master-Key': env.STORE_KEY }, body });
  if (!r.ok) throw new Error('창고 쓰기 ' + r.status);
}
async function isAdmin(req, env) {
  const hash = (s) => crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)).then((b) => new Uint8Array(b));
  if (!env.ADMIN_PW) return false;
  let got = ''; try { got = decodeURIComponent((req.headers.get('authorization') || '').replace(/^Bearer /, '')); } catch { return false; }
  const [a, b] = await Promise.all([hash(got), hash(env.ADMIN_PW)]);
  return a.reduce((d, x, i) => d | (x ^ b[i]), 0) === 0;
}

export default {
  async fetch(req, env) {
    const at = new URL(req.url).pathname, ip = req.headers.get('cf-connecting-ip') || '-';
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: reply(200, 0).headers });
    try {
      if (at === '/submit' && req.method === 'POST') {
        if (!(await env.SUBMITS.limit({ key: ip })).success) return reply(429, { ok: false });
        const text = await req.text(); if (text.length > 3000) return reply(413, { ok: false });
        let body; try { body = JSON.parse(text); } catch { return reply(400, { ok: false }); }
        const one = entry(body); if (!one) return reply(400, { ok: false });
        // 창고는 통째로 덮어쓰는 방식이라 여럿이 같은 때 내면 한 건이 밀려날 수 있다 — 들어갔는지 다시 보고, 없으면 다시 넣는다
        const mine = JSON.stringify(one);
        for (let i = 0; i < 4; i++) {
          await write(env, [...await read(env), one]);
          await new Promise((r) => setTimeout(r, (env.WAIT ?? 700) * (1 + Math.random())));
          if ((await read(env)).some((r) => JSON.stringify(r) === mine)) return reply(200, { ok: true });
        }
        throw new Error('저장이 거듭 밀림');
      }
      if (at === '/summary' && req.method === 'GET') {
        if (!(await env.SUBMITS.limit({ key: 'summary ' + ip })).success) return reply(429, { ok: false });
        if (!kept || Date.now() - kept.at > 300000) kept = { at: Date.now(), body: summary((await read(env)).map(clean)) };
        return reply(200, kept.body, { 'cache-control': 'public, max-age=300' });
      }
      if (at === '/admin') {
        if (!(await env.LOGINS.limit({ key: ip })).success) return reply(429, { ok: false });
        if (!(await isAdmin(req, env))) return reply(401, { ok: false });
        if (req.method === 'GET') return reply(200, { rows: (await read(env)).map(clean) });
        if (req.method === 'DELETE') {   // 자리와 내용이 모두 맞는 한 건만 — 그사이 줄이 밀렸으면 지우지 않는다
          const b = await req.json().catch(() => null), rows = await read(env), r = rows[b?.idx], c = r && clean(r);
          if (!r || c.name !== b.name || c.date !== b.date || c.score !== b.score) return reply(409, { ok: false });
          await write(env, rows.filter((x) => x !== r)); return reply(200, { ok: true });
        }
      }
      return reply(404, { ok: false });
    } catch (e) { console.error(String(e.message)); return reply(503, { ok: false }); }
  },
};
