import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const rootDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

const freePort = () => new Promise((resolve, reject) => {
  const s = net.createServer();
  s.on('error', reject);
  s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); });
});

// fetch 는 Host·Origin 을 마음대로 못 바꾸므로 http 로 직접 보낸다
const call = (port, method, url, headers = {}, body = '') => new Promise((resolve, reject) => {
  const req = http.request({ host: '127.0.0.1', port, method, path: url, headers }, res => {
    const parts = [];
    res.on('data', c => parts.push(c));
    res.on('end', () => resolve({ status: res.statusCode, text: Buffer.concat(parts).toString('utf-8') }));
  });
  req.on('error', reject);
  req.end(body);
});

test('가격 입력 서버는 자기 화면이 보낸 저장만 받는다', async (t) => {
  // 진짜 가격 파일을 건드리지 않게 임시 폴더에 복사해 띄운다
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'price-entry-'));
  for (const d of ['scripts', 'tools', 'data']) fs.mkdirSync(path.join(dir, d));
  fs.writeFileSync(path.join(dir, 'package.json'), '{"type":"module"}');
  for (const f of ['scripts/price_entry_server.js', 'tools/price_entry.html']) {
    fs.copyFileSync(path.join(rootDir, f), path.join(dir, f));
  }
  const pendingFile = path.join(dir, 'data', 'pending_prices.json');
  const before = JSON.stringify([{ menu_id: '시험-1', name: '시험 제품', price_krw: null }]);
  fs.writeFileSync(pendingFile, before);

  const port = await freePort();
  const child = spawn(process.execPath, [path.join(dir, 'scripts', 'price_entry_server.js')], {
    env: { ...process.env, PORT: String(port) }, stdio: ['ignore', 'pipe', 'inherit']
  });
  t.after(async () => {
    const gone = new Promise(r => child.once('exit', r));
    child.kill();
    await gone;
    fs.rmSync(dir, { recursive: true, force: true });
  });
  await new Promise((resolve, reject) => {
    child.stdout.once('data', resolve);
    child.once('exit', () => reject(new Error('서버가 뜨지 않았다')));
  });

  const body = JSON.stringify([{ menu_id: '시험-1', price_krw: 1234 }]);
  const own = `http://localhost:${port}`;
  const jsonType = { 'content-type': 'application/json' };
  const untouched = () => assert.equal(fs.readFileSync(pendingFile, 'utf-8'), before);

  const refused = [
    ['다른 사이트의 text/plain', { 'content-type': 'text/plain', origin: 'https://example.com' }],
    ['다른 사이트의 JSON', { ...jsonType, origin: 'https://example.com' }],
    ['보낸 곳이 없는 저장', { ...jsonType }],
    ['포트가 다른 내 컴퓨터', { ...jsonType, origin: 'http://localhost:1' }],
    ['형식이 다른 저장', { 'content-type': 'text/plain', origin: own }],
    ['다른 이름으로 부른 저장', { ...jsonType, origin: own, host: `example.com:${port}` }]
  ];
  for (const [name, headers] of refused) {
    const r = await call(port, 'POST', '/api/save', headers, body);
    assert.equal(r.status, 403, name);
    untouched();
  }
  for (const url of ['/', '/api/pending']) {
    assert.equal((await call(port, 'GET', url, { host: 'example.com' })).status, 403, url);
  }

  const big = await call(port, 'POST', '/api/save', { ...jsonType, origin: own }, 'x'.repeat(1024 * 1024 + 1));
  assert.equal(big.status, 413);
  untouched();

  for (const [host, price] of [['localhost', 1234], ['127.0.0.1', 1500]]) {
    const headers = { 'content-type': 'application/json; charset=utf-8', origin: `http://${host}:${port}`, host: `${host}:${port}` };
    assert.equal((await call(port, 'GET', '/', headers)).status, 200);
    assert.equal((await call(port, 'GET', '/api/pending', headers)).status, 200);
    const ok = await call(port, 'POST', '/api/save', headers, JSON.stringify([{ menu_id: '시험-1', price_krw: price }]));
    assert.equal(ok.status, 200);
    assert.equal(JSON.parse(fs.readFileSync(pendingFile, 'utf-8'))[0].price_krw, price);
  }
});

test('가격 입력 화면은 제품 정보를 글자로만 넣는다', () => {
  const html = fs.readFileSync(path.join(rootDir, 'tools', 'price_entry.html'), 'utf-8');
  const script = html.match(/<script>([\s\S]*)<\/script>/)[1];
  const list = { innerHTML: '' };
  const node = { addEventListener() {}, textContent: '' };
  const document = { querySelector: s => (s === '#list' ? list : node), addEventListener() {} };
  const evil = '"><img src=x onerror=1>';
  const row = Object.fromEntries(['menu_id', 'name', 'chain', 'category', 'serving_g', 'kcal', 'protein_g', 'sodium_mg'].map(k => [k, evil]));
  row.price_krw = evil;
  const run = new Function('document', 'fetch', 'rows', `${script}\nitems = rows; render();`);
  run(document, () => new Promise(() => {}), [row]);
  assert.ok(list.innerHTML.includes('&lt;img'));
  assert.ok(!list.innerHTML.includes('<img'), '제품 정보가 태그로 들어갔다');
});
