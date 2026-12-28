import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const rootDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
// 공공데이터포털 인증키 모양(64자 hex). 배포 검사(G7)는 _site/ 만 보므로 저장소에 올린 파일은 여기서 본다.
const KEY_SHAPE = /(?<![0-9a-f])[0-9a-f]{64}(?![0-9a-f])/i;

test('저장소에 올린 파일에 인증키 모양의 글자가 없다', { skip: !fs.existsSync(path.join(rootDir, '.git')) }, () => {
  assert.ok(KEY_SHAPE.test(`KEY = "${'a1'.repeat(32)}"`));
  const files = execFileSync('git', ['ls-files', '-z'], { cwd: rootDir, encoding: 'utf-8', maxBuffer: 1 << 26 })
    .split('\0').filter(f => f && f !== 'package-lock.json' && fs.existsSync(path.join(rootDir, f)));
  assert.ok(files.length > 50);
  const hits = files.filter(f => KEY_SHAPE.test(fs.readFileSync(path.join(rootDir, f), 'latin1')));
  assert.deepEqual(hits, []);   // 파일 이름만 보여 준다 — 값은 찍지 않는다
});
