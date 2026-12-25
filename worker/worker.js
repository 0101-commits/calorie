// 프로틴레이더 Cloudflare Worker API (worker/worker.js)
// 기획안 v2.0 P2 — 3가지를 고친다.
//   ① D1 이 없으면 성공(success:true)이 아니라 503 을 반환한다. 저장하지 않았는데
//      성공이라고 답하면 사용자는 제보가 접수된 줄 안다(가장 나쁜 실패 방식이다).
//   ② CORS 를 Pages 도메인으로 제한한다(전역 개방 금지).
//   ③ IP 는 저장 전에 해시한다. 컬럼명이 ip_hash 인데 평문이 들어가고 있었다.

const ALLOWED_ORIGINS = [
  'https://0101-commits.github.io',
  'http://localhost:8080',
  'http://127.0.0.1:8080'
];

function corsHeadersFor(request) {
  const origin = request.headers.get('Origin') || '';
  const allowed = ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0];
  return {
    'Access-Control-Allow-Origin': allowed,
    'Vary': 'Origin',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Content-Type': 'application/json; charset=utf-8'
  };
}

function json(body, status, headers) {
  return new Response(JSON.stringify(body), { status, headers });
}

const MAX_BODY_BYTES = 16 * 1024;
const MAX_ID = 80;
// index.html 의 신고 사유(#report-reason)와 같은 값이다.
const REPORT_REASONS = ['nutrition_error', 'price_error', 'renewal', 'discontinued', 'other'];

/** 비어 있거나 max 자 이하의 글자인지 */
function textOk(v, max) {
  return v === undefined || v === null || (typeof v === 'string' && v.length <= max);
}

/** 쓰는 창구 앞에서 횟수를 센다. 셀 수 없으면 닫는다(503). 막을 때만 응답을 돌려준다. */
async function writeLimited(request, env, scope, cors) {
  const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
  try {
    const { success } = await env.WRITE_LIMITER.limit({ key: `${scope}:${ip}` });
    if (success) return null;
    return json({ error: 'rate_limited', message: '요청이 많습니다. 잠시 후 다시 시도해 주세요.' }, 429, cors);
  } catch (err) {
    console.error('횟수 제한을 쓸 수 없습니다:', err);
    return json({ error: 'limiter_unavailable', message: '접수 창구를 잠시 쓸 수 없습니다.' }, 503, cors);
  }
}

/** 본문을 정해진 크기까지만 읽는다. 반환: { body } 또는 { error: Response } */
async function readBody(request, cors) {
  const chunks = [];
  let size = 0;
  const reader = request.body ? request.body.getReader() : null;
  while (reader) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_BODY_BYTES) {
      await reader.cancel();
      return { error: json({ error: 'too_large', message: '보낸 내용이 너무 깁니다.' }, 413, cors) };
    }
    chunks.push(value);
  }
  try {
    const body = JSON.parse(await new Blob(chunks).text());
    if (body && typeof body === 'object') return { body };
  } catch (err) { /* 아래에서 400 으로 답한다 */ }
  return { error: json({ error: 'bad_request', message: '보낸 내용을 읽을 수 없습니다.' }, 400, cors) };
}

/** IP 를 그대로 저장하지 않는다 — 같은 제보자 판별에 필요한 만큼만 해시로 남긴다. */
async function hashIp(ip, salt) {
  const data = new TextEncoder().encode(`${salt}:${ip || 'anonymous'}`);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest)).slice(0, 12)
    .map(b => b.toString(16).padStart(2, '0')).join('');
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const path = url.pathname;
    const cors = corsHeadersFor(request);

    if (request.method === 'OPTIONS') {
      return new Response(null, { headers: cors });
    }

    const hasDb = Boolean(env && env.DB);

    try {
      // 1. 바코드 조회
      if (path === '/api/barcode') {
        const barcode = url.searchParams.get('code');
        if (!barcode) return json({ error: '바코드 번호가 누락되었습니다.' }, 400, cors);
        if (!textOk(barcode, MAX_ID)) return json({ error: '바코드 번호가 너무 깁니다.' }, 400, cors);
        if (!hasDb) {
          return json({ error: 'db_unavailable', message: '조회 서버가 아직 연결되지 않았습니다.' }, 503, cors);
        }
        const limited = await writeLimited(request, env, 'barcode', cors);   // 조회 기록을 남긴다
        if (limited) return limited;

        const row = await env.DB.prepare('SELECT * FROM menus WHERE barcode = ?').bind(barcode).first();
        ctx.waitUntil(
          env.DB.prepare('INSERT INTO scan_logs (barcode, matched, created_at) VALUES (?, ?, ?)')
            .bind(barcode, row ? 1 : 0, new Date().toISOString()).run()
        );
        if (row) return json({ matched: true, item: row }, 200, cors);
        return json({ matched: false, message: '미등록 바코드입니다. 제보해 주시면 확인 후 등록합니다.' }, 404, cors);
      }

      // 2. 오류 정정·이의제기 접수
      if (path === '/api/report' && request.method === 'POST') {
        const limited = await writeLimited(request, env, 'report', cors);
        if (limited) return limited;
        const { body, error } = await readBody(request, cors);
        if (error) return error;
        const { menu_id, barcode, reason, detail } = body;
        if (!reason) return json({ error: 'reason 은 필수입니다.' }, 400, cors);
        if (!REPORT_REASONS.includes(reason)) return json({ error: 'reason 은 정해진 값이어야 합니다.' }, 400, cors);
        if (!textOk(menu_id, MAX_ID) || !textOk(barcode, MAX_ID) || !textOk(detail, 1000)) {
          return json({ error: '글자 수가 너무 많거나 형식이 다릅니다.' }, 400, cors);
        }
        if (!menu_id && !barcode) {
          return json({ error: 'menu_id 또는 barcode 중 하나는 필요합니다.' }, 400, cors);
        }
        if (!hasDb) {
          // 저장하지 못했으면 실패로 답한다.
          return json({ error: 'db_unavailable', message: '접수 창구가 아직 연결되지 않았습니다.' }, 503, cors);
        }

        await env.DB.prepare(
          'INSERT INTO reports (menu_id, reason, detail, status, created_at) VALUES (?, ?, ?, ?, ?)'
        ).bind(menu_id || barcode, reason, detail || '', '접수', new Date().toISOString()).run();

        return json({ success: true, message: '접수됐습니다. 공식 영양표를 재확인해 반영합니다.' }, 200, cors);
      }

      // 3. 사진 제보 접수
      if (path === '/api/submit' && request.method === 'POST') {
        const limited = await writeLimited(request, env, 'submit', cors);
        if (limited) return limited;
        const { body, error } = await readBody(request, cors);
        if (error) return error;
        const { image_hash, nickname, parsed_json } = body;
        const parsedText = JSON.stringify(parsed_json || {});
        if (!textOk(image_hash, 128) || !textOk(nickname, 40) || parsedText.length > 4096) {
          return json({ error: '글자 수가 너무 많거나 형식이 다릅니다.' }, 400, cors);
        }
        if (!hasDb) {
          return json({ error: 'db_unavailable', message: '제보 창구가 아직 연결되지 않았습니다.' }, 503, cors);
        }
        // 정해 둔 소금값 없이 만든 해시는 되짚을 수 있으므로 저장하지 않는다.
        if (!env.IP_SALT) {
          console.error('IP_SALT 가 없습니다.');
          return json({ error: 'not_configured', message: '제보 창구가 아직 준비되지 않았습니다.' }, 503, cors);
        }

        const ipHash = await hashIp(request.headers.get('CF-Connecting-IP'), env.IP_SALT);
        await env.DB.prepare(
          'INSERT INTO submissions (image_hash, nickname, ip_hash, parsed_json, status) VALUES (?, ?, ?, ?, ?)'
        ).bind(image_hash || null, nickname || '익명', ipHash, parsedText, '대기').run();

        return json({ success: true, message: '제보가 접수되었습니다.' }, 200, cors);
      }

      // 4. 헬스체크 — D1 연결 여부를 그대로 보고한다.
      if (path === '/api/health') {
        return json({ status: 'ok', service: 'protein-radar-worker', version: 'v2.0', db: hasDb }, 200, cors);
      }

      return json({ error: 'Not Found' }, 404, cors);
    } catch (err) {
      console.error(err);
      return json({ error: 'internal_error', message: '처리하지 못했습니다. 잠시 후 다시 시도해 주세요.' }, 500, cors);
    }
  }
};
