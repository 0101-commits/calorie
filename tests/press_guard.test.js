import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { sameHost, articleLinks, acceptPressPrices } from '../scripts/press_guard.js';

const rootDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const readJson = f => JSON.parse(fs.readFileSync(path.join(rootDir, 'data', f), 'utf-8'));
const LIST = 'https://www.example.co.kr/press';

test('보도자료는 같은 회사 주소의 https 링크만 연다', () => {
  assert.deepEqual(articleLinks([
    'https://www.example.co.kr/press/view/?id=1',
    'http://www.example.co.kr/press/view/?id=2',
    'https://www.example.co.kr.other.test/view/3',
    'https://other.test/view?u=www.example.co.kr',
    'https://www.example.co.kr@other.test/view/4',
    'https://www.example.co.kr:8443/view/5',
    'javascript:view(1)', 'view', null
  ], LIST), ['https://www.example.co.kr/press/view/?id=1']);
  assert.equal(sameHost('about:blank', LIST), false);
});

test('수집기는 링크를 거르고, 열린 뒤의 주소도 확인한다', () => {
  const src = fs.readFileSync(path.join(rootDir, 'scripts', 'collect_press.js'), 'utf-8');
  assert.match(src, /articleLinks\(/);
  assert.equal((src.match(/sameHost\(page\.url\(\), source\.url\)/g) || []).length, (src.match(/page\.goto\(/g) || []).length);
});

test('다른 작업이 넘긴 보도자료 가격은 모양을 확인하고 받는다', () => {
  const prev = readJson('press_prices.json');
  const { press } = readJson('sources.json');
  assert.deepEqual(acceptPressPrices(prev, prev, press), { rows: prev, dropped: 0 });

  const row = { ...prev[0], name: '새 제품', source_url: 'https://www.bgfretail.com/press/view/?id=1' };
  assert.deepEqual(acceptPressPrices(prev.concat(row), prev, press), { rows: prev.concat(row), dropped: 0 });

  // 통째로 믿을 수 없는 파일은 받지 않는다
  const refused = {
    '목록이 아님': { rows: prev },
    '옛 줄이 사라짐': prev.slice(1),
    '옛 줄이 바뀜': [{ ...prev[0], price_krw: 9999 }, ...prev.slice(1)],
    '너무 많음': prev.concat(Array(1001).fill(row))
  };
  for (const [name, rows] of Object.entries(refused)) assert.throws(() => acceptPressPrices(rows, prev, press), undefined, name);

  // 이상한 줄 하나 때문에 매주 작업이 멈추지 않게, 그 줄만 뺀다
  const { status, ...missing } = row;
  const dropped = {
    '모르는 칸': { ...row, extra: 1 },
    '빠진 칸': missing,
    '다른 회사 주소': { ...row, source_url: 'https://other.test/' },
    '모르는 회사': { ...row, brand_code: 'x' },
    '글자 가격': { ...row, price_krw: '1200' },
    '범위 밖 가격': { ...row, price_krw: 10 },
    '이름에 태그': { ...row, name: '<b>제품' },
    '날짜 모양': { ...row, published_at: '어제' },
    '줄이 아님': null
  };
  for (const [name, bad] of Object.entries(dropped)) {
    assert.deepEqual(acceptPressPrices(prev.concat([bad, row]), prev, press), { rows: prev.concat(row), dropped: 1 }, name);
  }
});
