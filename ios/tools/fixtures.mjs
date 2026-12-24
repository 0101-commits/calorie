// 견본 자료를 저장소의 data*.json 에서 뽑는다. 쓰는 법: node ios/tools/fixtures.mjs
import { readFileSync, writeFileSync } from 'node:fs';

const root = new URL('../../', import.meta.url);
const out = new URL('../Core/Sources/ProteinRadarCore/Fixtures/', import.meta.url);
const read = (name) => JSON.parse(readFileSync(new URL(`${name}.json`, root), 'utf8'));
const full = read('data');

// 채널마다 가성비 앞순위 + 규칙 확인용(등급 보류, 워싱, 원재료 있음)
const chosen = new Map();
const add = (list, n) => list.slice(0, n).forEach((p) => chosen.set(p.menu_id, p));
for (const c of ['cvs', 'fr', 'mart', 'online']) add(full.filter((p) => p.channel === c).sort((a, b) => b.ppr - a.ppr), 10);
add(full.filter((p) => p.grade_eligible === false), 4);
add(full.filter((p) => p.pw_tier === 'washing'), 3);
add(full.filter((p) => p.clean_report), 6);

const ids = new Set(chosen.keys());
const write = (name, value) => writeFileSync(new URL(`${name}.json`, out), JSON.stringify(value));
write('data', full.filter((p) => ids.has(p.menu_id)));
write('data_index', read('data_index').filter((p) => ids.has(p.menu_id)));
write('data_meta', read('data_meta'));
console.log(`제품 ${ids.size}건`);
