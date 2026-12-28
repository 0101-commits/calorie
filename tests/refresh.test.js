import test from 'node:test';
import assert from 'node:assert/strict';
import { keepTimestamps, sameExcept } from '../scripts/build.js';
import { pickTonight } from '../scripts/collect_ingredients.js';

test('내용이 같은 제품은 계산 시각을 그대로 두고, 바뀐 제품과 새 제품만 새 시각을 쓴다', () => {
  const now = [
    { menu_id: 'a', kcal: 100, computed_at: 'new' },
    { menu_id: 'b', kcal: 210, computed_at: 'new' },
    { menu_id: 'c', kcal: 300, computed_at: 'new' }
  ];
  keepTimestamps(now, [
    { menu_id: 'a', kcal: 100, computed_at: 'old' },
    { menu_id: 'b', kcal: 200, computed_at: 'old' }
  ]);
  assert.deepEqual(now.map(it => it.computed_at), ['old', 'new', 'new']);
  assert.equal(sameExcept({ n: 1, t: 1 }, { n: 1, t: 2 }, 't'), true);
  assert.equal(sameExcept({ n: 1, t: 1 }, { n: 2, t: 1 }, 't'), false);
});

test('원재료 재수집은 며칠 안에 모든 대상을 한 번씩 고른다', () => {
  const list = Array.from({ length: 301 }, (_, i) => i);
  const seen = new Set([0, 1, 2].flatMap(d => pickTonight(list, 200, 20000 + d)));
  assert.equal(seen.size, 301);
  assert.equal(pickTonight(list, 200, 7).length, 200);
  assert.deepEqual(pickTonight([1, 2], 200, 7), [1, 2]);
});
