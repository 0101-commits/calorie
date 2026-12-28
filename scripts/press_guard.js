// 보도자료 수집 가드 (press_guard.js)
//
// 바깥 웹페이지를 여는 작업(collect_press.js)과 저장소에 커밋하는 작업은 따로 돈다.
// 이 파일은 두 가지를 정한다 — 어떤 링크를 열지, 넘겨받은 결과에서 무엇을 받아들일지.
//
//   node scripts/press_guard.js <받은 press_prices.json>   확인한 줄만 data/press_prices.json 에 쓴다

import fs from 'fs';
import path from 'path';
import { fileURLToPath, pathToFileURL } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.join(__dirname, '..');

const MAX_NEW_ROWS = 1000;
const ROW_KEYS = [
  'article_title', 'brand', 'brand_code', 'confidence', 'detected_at', 'name',
  'price_krw', 'price_source_type', 'published_at', 'source_url', 'status'
].join();

/** 보도자료 목록과 같은 회사 주소(https)인지 */
export function sameHost(link, listUrl) {
  try {
    const u = new URL(link);
    return u.protocol === 'https:' && u.host === new URL(listUrl).host;
  } catch (e) {
    return false;
  }
}

export function articleLinks(links, listUrl) {
  return links.filter(l => sameHost(l, listUrl));
}

function rowOk(x, press) {
  if (!x || typeof x !== 'object' || Object.keys(x).sort().join() !== ROW_KEYS) return false;
  const source = press.find(s => s.brand_code === x.brand_code);
  const text = (v, max) => typeof v === 'string' && v.length <= max;
  return Boolean(source) && x.brand === source.name && sameHost(x.source_url, source.url)
    && text(x.name, 40) && x.name.length >= 2 && !/[<>]/.test(x.name)
    && Number.isFinite(x.price_krw) && x.price_krw >= 300 && x.price_krw <= 50000
    && ['quoted', 'dictionary', 'prefix'].includes(x.confidence)
    && x.price_source_type === 'T3' && x.status === '감지'
    && text(x.article_title, 120)
    && (x.published_at === null || /^\d{4}-\d{2}-\d{2}$/.test(x.published_at))
    && /^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/.test(x.detected_at);
}

/** 옛 줄은 그대로 있어야 하고, 새 줄은 모양이 맞는 것만 받는다. */
export function acceptPressPrices(rows, prev, press) {
  if (!Array.isArray(rows)) throw new Error('보도자료 가격이 목록이 아닙니다.');
  if (JSON.stringify(rows.slice(0, prev.length)) !== JSON.stringify(prev)) {
    throw new Error('이미 있던 보도자료 가격이 달라졌습니다.');
  }
  const added = rows.slice(prev.length);
  if (added.length > MAX_NEW_ROWS) throw new Error(`새 보도자료 가격이 너무 많습니다(${added.length}건).`);
  const good = added.filter(x => rowOk(x, press));
  return { rows: prev.concat(good), dropped: added.length - good.length };
}

function main() {
  const readJson = p => JSON.parse(fs.readFileSync(p, 'utf-8'));
  const outPath = path.join(rootDir, 'data', 'press_prices.json');
  const prev = fs.existsSync(outPath) ? readJson(outPath) : [];
  const { press } = readJson(path.join(rootDir, 'data', 'sources.json'));
  const { rows, dropped } = acceptPressPrices(readJson(process.argv[2]), prev, press);
  fs.writeFileSync(outPath, JSON.stringify(rows, null, 2), 'utf-8');
  console.log(`보도자료 가격 신규 ${rows.length - prev.length}건 받음 · 모양이 달라 뺀 줄 ${dropped}건`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
