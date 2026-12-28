import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = f => fs.readFileSync(path.join(rootDir, f), 'utf-8');

test('출처·사진 주소는 http(s) 만 화면에 넣는다', async () => {
  globalThis.document = globalThis.document || { addEventListener() {} };
  const { safeUrl } = await import('../js/app.js');
  assert.equal(typeof safeUrl, 'function');
  for (const ok of ['https://a.kr/x?y=1', 'HTTP://a.kr']) assert.equal(safeUrl(ok), ok);
  for (const no of ['javascript:alert(1)', ' javascript:alert(1)', 'java\nscript:alert(1)//https://', 'data:text/html,x', '//a.kr', '', null, undefined]) {
    assert.equal(safeUrl(no), '');
  }
  // 새로 쓰는 자리도 이 함수를 거치게 한다
  assert.doesNotMatch(read('js/app.js'), /escapeHtml\(\w+\.(source_url|image_url)\)/);
});

test('화면은 저장소 안의 코드만 실행한다', () => {
  const html = read('index.html');
  const csp = (html.match(/http-equiv="Content-Security-Policy"\s+content="([^"]+)"/) || [])[1] || '';
  for (const rule of ["default-src 'self'", "script-src 'self'", "connect-src 'self'", "object-src 'none'", "base-uri 'none'"]) {
    assert.ok(csp.split(';').map(s => s.trim()).includes(rule), rule);
  }
  // 이 규칙 아래에서는 태그 안의 on… 코드와 바깥 코드가 돌지 않으므로 쓰지 않는다
  for (const f of ['index.html', 'js/app.js']) assert.doesNotMatch(read(f), /<[a-z][^>]*\son[a-z]+\s*=\s*"/i, f);
  assert.doesNotMatch(read('js/scan.js'), /https?:\/\//);
});

test('바코드 인식 코드는 확인한 판 그대로다 (@zxing/library 0.21.3)', () => {
  const sum = crypto.createHash('sha384').update(fs.readFileSync(path.join(rootDir, 'js', 'vendor', 'zxing.min.js'))).digest('base64');
  assert.equal(sum, 'BzBxP10ZE72aitqj5UMmUsbKFliP/DZqA8Wq+BNNhlIJDGoEd1tpkMYXOg9+n6sB');
});

test('카메라 허용을 기다리는 사이 창을 닫으면 받은 track 을 바로 멈춘다', async () => {
  const { BarcodeScanner } = await import('../js/scan.js');
  let allow;
  let stopped = 0;
  const before = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { mediaDevices: { getUserMedia: () => new Promise(r => { allow = r; }) } } });
  const scanner = new BarcodeScanner({ videoElement: { play: async () => {} } });
  scanner.hasNativeDetector = true;
  const started = scanner.startCamera();
  scanner.stopCamera();
  allow({ getTracks: () => [{ stop: () => { stopped++; } }] });
  assert.equal(await started, false);
  assert.equal(stopped, 1);
  assert.equal(scanner.stream, null);
  if (before) Object.defineProperty(globalThis, 'navigator', before);
});
