import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import worker from '../worker/worker.js';

const rootDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

function makeEnv(over = {}) {
  const rows = [];
  const keys = [];
  const env = {
    IP_SALT: 'test-salt',
    WRITE_LIMITER: { limit: async ({ key }) => { keys.push(key); return { success: true }; } },
    DB: {
      prepare: sql => ({
        bind: (...args) => ({
          run: async () => { rows.push({ sql, args }); },
          first: async () => null
        })
      })
    },
    ...over
  };
  return { env, rows, keys };
}

const ctx = { waitUntil: p => p };
const post = (route, body, env, headers = {}) => worker.fetch(new Request(`https://api.test${route}`, {
  method: 'POST',
  headers: { 'content-type': 'application/json', 'CF-Connecting-IP': '192.0.2.1', ...headers },
  body: typeof body === 'string' ? body : JSON.stringify(body)
}), env, ctx);

const REPORT = { menu_id: 'cvs-cu-1', barcode: null, reason: 'price_error', detail: '가격이 달라요' };

test('사진 식별 창구는 없고 바깥 AI 를 부르지 않는다', async (t) => {
  let called = 0;
  t.mock.method(globalThis, 'fetch', async () => { called++; return new Response('{}'); });
  const { env } = makeEnv({ ANTHROPIC_API_KEY: 'dummy' });
  const r = await post('/api/identify', { image_base64: 'AAAA' }, env);
  assert.equal(r.status, 404);
  assert.equal(called, 0);
});

test('화면의 신고 사유는 모두 접수된다', async () => {
  const html = fs.readFileSync(path.join(rootDir, 'index.html'), 'utf-8');
  const select = html.match(/id="report-reason"[\s\S]*?<\/select>/)[0];
  const reasons = [...select.matchAll(/value="([^"]+)"/g)].map(m => m[1]);
  assert.ok(reasons.length >= 5);
  for (const reason of reasons) {
    const { env, rows } = makeEnv();
    assert.equal((await post('/api/report', { ...REPORT, reason }, env)).status, 200, reason);
    assert.equal(rows.length, 1);
  }
  const { env, rows } = makeEnv();
  assert.equal((await post('/api/report', { menu_id: null, barcode: '8801234567890', reason: 'other', detail: '' }, env)).status, 200);
  assert.equal((await post('/api/submit', { image_hash: 'ab12', parsed_json: { name: '시험' } }, env)).status, 200);
  assert.equal(rows.length, 2);
});

test('신고·제보는 정해진 값과 길이만 저장한다', async () => {
  const bad = [
    ['/api/report', { ...REPORT, reason: '아무 말' }, 400],
    ['/api/report', { ...REPORT, detail: 'ㄱ'.repeat(1001) }, 400],
    ['/api/report', { ...REPORT, detail: { a: 1 } }, 400],
    ['/api/report', { ...REPORT, menu_id: 'a'.repeat(81) }, 400],
    ['/api/report', { ...REPORT, menu_id: null, barcode: '1'.repeat(81) }, 400],
    ['/api/report', 'null', 400],
    ['/api/report', '{', 400],
    ['/api/submit', { image_hash: 'a'.repeat(129) }, 400],
    ['/api/submit', { image_hash: 'a', nickname: '가'.repeat(41) }, 400],
    ['/api/submit', { image_hash: 'a', parsed_json: { t: 'a'.repeat(4097) } }, 400],
    ['/api/submit', { image_hash: 'a', parsed_json: { t: 'a'.repeat(20000) } }, 413]
  ];
  for (const [route, body, status] of bad) {
    const { env, rows } = makeEnv();
    assert.equal((await post(route, body, env)).status, status, JSON.stringify(body).slice(0, 60));
    assert.equal(rows.length, 0);
  }
});

test('쓰는 창구는 횟수를 세고, 셀 수 없으면 닫는다', async () => {
  const over = { limit: async () => ({ success: false }) };
  const broken = { limit: async () => { throw new Error('x'); } };
  for (const [route, body] of [['/api/report', REPORT], ['/api/submit', { image_hash: 'a' }]]) {
    for (const [WRITE_LIMITER, status] of [[over, 429], [undefined, 503], [broken, 503]]) {
      const { env, rows } = makeEnv({ WRITE_LIMITER });
      assert.equal((await post(route, body, env)).status, status);
      assert.equal(rows.length, 0);
    }
  }
});

test('바코드 조회 기록도 길이와 횟수를 지킨다', async () => {
  const get = (code, env) => worker.fetch(new Request(`https://api.test/api/barcode?code=${code}`), env, ctx);
  let { env, rows } = makeEnv();
  assert.equal((await get('8801234567890', env)).status, 404);
  assert.equal(rows.length, 1);
  assert.equal((await get('1'.repeat(81), env)).status, 400);
  assert.equal(rows.length, 1);
  ({ env, rows } = makeEnv({ WRITE_LIMITER: { limit: async () => ({ success: false }) } }));
  assert.equal((await get('8801234567890', env)).status, 429);
  assert.equal(rows.length, 0);
});

test('소금값이 없으면 제보를 받지 않고, 내부 오류 글은 내보내지 않는다', async () => {
  const noSalt = makeEnv({ IP_SALT: undefined });
  assert.equal((await post('/api/submit', { image_hash: 'a' }, noSalt.env)).status, 503);
  assert.equal(noSalt.rows.length, 0);

  const broken = makeEnv({ DB: { prepare() { throw new Error('내부 표 이름'); } } });
  const r = await post('/api/report', REPORT, broken.env);
  assert.equal(r.status, 500);
  assert.ok(!(await r.text()).includes('내부 표 이름'));
});

test('wrangler.jsonc 에 횟수 제한이 연결돼 있다', () => {
  const conf = JSON.parse(fs.readFileSync(path.join(rootDir, 'wrangler.jsonc'), 'utf-8'));
  assert.ok((conf.ratelimits || []).some(r => r.name === 'WRITE_LIMITER' && r.simple.limit > 0));
});
