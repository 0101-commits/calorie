import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const rootDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const { serve } = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8')).scripts;

// Mac 에는 python 명령이 없고 python3 만 있다
test('npm run serve 는 python3 만 있어도 서버를 띄운다', { skip: process.platform === 'win32' }, () => {
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'serve-'));
  fs.writeFileSync(path.join(bin, 'python3'), '#!/bin/sh\necho "python3 $*"\n', { mode: 0o755 });
  const out = execFileSync('/bin/sh', ['-c', serve], { env: { PATH: bin }, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  fs.rmSync(bin, { recursive: true, force: true });
  // 저장소 폴더째 내놓으므로 내 컴퓨터에서만 열리게 한다
  assert.equal(out.trim(), 'python3 -m http.server 8080 --bind 127.0.0.1');
});

test('npm run serve 의 모든 명령이 내 컴퓨터에서만 연다', () => {
  for (const cmd of serve.split('||')) assert.match(cmd, /http\.server 8080 --bind 127\.0\.0\.1\s*$/);
});
