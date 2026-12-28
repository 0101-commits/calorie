// 화면에 낼 때만 쓰는 표시 도우미. 판정은 빌드가 저장한 값을 그대로 읽고, 여기서는 말과 모양만 바꾼다.
// 최상위에서 window·document 를 만지지 않는다(node 시험이 app.js 를 그대로 불러온다).

export function escapeHtml(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, c => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
  ));
}

export const num = v => Number(v).toLocaleString('ko-KR');

/** 자료에 들어 있는 글의 약자와 가운뎃점을 화면 말로 바꾼다. */
export function plain(s) {
  return String(s == null ? '' : s)
    .replace(/NPI 계산에서 가중치 Q\d\([\d.]+\)이 적용되는 분류입니다\./g, '품질을 따질 때 가장 높게 치는 원료 분류입니다.')
    .replace(/^나트륨 (\d+)%/, '나트륨이 하루 기준의 $1%')
    .replace(/^당류 ([\d.]+g) > 단백질 ([\d.]+g)/, '당류 $1이 단백질 $2보다 많음')
    .replace(/PPR/g, '1,000원에 살 수 있는 단백질')
    .replace(/CPD/g, '100kcal당 단백질')
    .replace(/NPI/g, '품질 따진 단백질')
    .replace(/\s*·\s*/g, ', ')
    .trim();
}

const FIELDS = {
  kcal: '열량', protein_g: '단백질', price_krw: '가격', sodium_mg: '나트륨', sat_fat_g: '포화지방',
  sugar_g: '당류', trans_fat_g: '트랜스지방', fiber_g: '식이섬유', cooking: '조리 방법', carb_g: '탄수화물', fat_g: '지방'
};
export const fieldName = key => FIELDS[key] || '그 밖의 값';

export const CH_LABEL = { cvs: '편의점', mart: '마트', online: '식단몰', fr: '외식' };

export const known = (v, status) => status !== 'unknown' && v !== null && v !== undefined;
export const valueText = (v, status, unit = '') => (known(v, status) ? `${num(v)}${unit}` : '모름');

export function priceText(p) {
  if (p.price_krw_status === 'unknown' || !p.price_krw) return '가격 모름';
  return `${num(p.price_krw)}원${p.price_krw_status === 'estimated' ? ' (추정)' : ''}`;
}

export const pprText = p => (p.price_krw_status === 'unknown' || p.ppr == null ? '1,000원에 모름' : `1,000원에 ${p.ppr}g`);
export const cpdText = p => (p.cpd == null ? '100kcal에 모름' : `100kcal에 ${p.cpd}g`);
export const npiText = p => (p.npi == null ? '품질 따진 단백질 모름' : `품질 따진 단백질 ${p.npi}g`);

/** 단백질 100g당 가격(원) — 대용량 비교의 기준 */
export function pricePer100gProtein(p) {
  const protein = Number(p.protein_g || 0);
  if (!protein || !p.price_krw) return Infinity;
  return Math.round(Number(p.price_krw) / protein * 100);
}

export function dateText(iso, withYear = false) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || '');
  if (!m) return '날짜 모름';
  return `${withYear ? `${m[1]}년 ` : ''}${Number(m[2])}월 ${Number(m[3])}일`;
}

/** 자료의 확인일. 날짜를 글로 박지 않고 값에서 계산한다. */
export function verifiedRange(list) {
  const dates = [...new Set(list.map(p => p.verified_at).filter(Boolean))].sort();
  if (!dates.length) return '';
  const a = dates[0];
  const b = dates[dates.length - 1];
  if (a === b) return `${dateText(a, true)}에`;
  if (dates.length === 2) {
    const sameMonth = a.slice(0, 7) === b.slice(0, 7);
    return `${dateText(a, true)}과 ${sameMonth ? `${Number(b.slice(8, 10))}일` : dateText(b, a.slice(0, 4) !== b.slice(0, 4))}에`;
  }
  return `${dateText(a, true)}부터 ${dateText(b, a.slice(0, 4) !== b.slice(0, 4))} 사이에`;
}

export const PW_TEXT = { verified: '고단백 표시 맞음', conditional: '표시 기준 일부만 맞음', washing: '고단백 표시 따져 볼 것' };

export const CATEGORY_NAME = {
  '유제품/음료': '유제품과 음료', '닭가슴살/육가공': '닭가슴살과 육가공', '과자/바': '과자와 바',
  '삼각김밥/주먹밥': '삼각김밥과 주먹밥', '샌드위치/버거': '샌드위치와 버거', '즉석밥/죽': '즉석밥과 죽',
  '한식/분식': '한식과 분식'
};
export const categoryName = c => CATEGORY_NAME[c] || c || '기타';

// 점 색 묶음 6가지. 범례와 그림이 같은 묶음을 쓴다.
export const GROUPS = [['a', '닭가슴살'], ['b', '유제품'], ['c', '밥'], ['d', '빵과 면'], ['e', '과자'], ['g', '그 밖']];
const GROUP_OF = {
  '닭가슴살/육가공': 'a', '유제품/음료': 'b', '도시락': 'c', '삼각김밥/주먹밥': 'c', '즉석밥/죽': 'c',
  '샌드위치/버거': 'd', '면': 'd', '과자/바': 'e', '디저트': 'e'
};
export const groupOf = c => GROUP_OF[c] || 'g';

// 종류마다 다른 단순한 그림. c = 종류 색, w = 흰 면, s = 그늘
const ART = {
  '닭가슴살/육가공': '<path class="c" d="M10 30c0-11 8-18 18-18 9 0 15 6 14 13-1 9-11 15-21 15-7 0-11-4-11-10z"/><path class="w" d="M17 29c1-6 6-10 12-10v4c-4 0-7 3-8 7z"/>',
  '유제품/음료': '<path class="c" d="M16 18l5-9h10l5 9v24a3 3 0 0 1-3 3H19a3 3 0 0 1-3-3z"/><rect class="w" x="16" y="24" width="20" height="11"/><path class="s" d="M30 9h1l5 9v24a3 3 0 0 1-3 3h-3z"/>',
  '도시락': '<rect class="c" x="6" y="14" width="40" height="26" rx="5"/><rect class="w" x="10" y="18" width="19" height="18" rx="3"/><rect class="w" x="32" y="18" width="10" height="8" rx="2"/><rect class="w" x="32" y="28" width="10" height="8" rx="2"/>',
  '삼각김밥/주먹밥': '<path class="c" d="M22 10c2-3 6-3 8 0l15 27c2 4-1 8-5 8H12c-4 0-7-4-5-8z"/><rect class="w" x="19" y="30" width="14" height="15"/>',
  '즉석밥/죽': '<path class="w2" d="M13 24c0-8 6-13 13-13s13 5 13 13z"/><path class="c" d="M8 24h36c0 12-8 20-18 20S8 36 8 24z"/>',
  '샌드위치/버거': '<path class="c" d="M8 22c0-8 8-13 18-13s18 5 18 13z"/><rect class="s2" x="8" y="26" width="36" height="6" rx="3"/><path class="c" d="M8 36h36v3a5 5 0 0 1-5 5H13a5 5 0 0 1-5-5z"/>',
  '면': '<path class="c" d="M8 24h36c0 12-8 20-18 20S8 36 8 24z"/><path class="line" d="M15 20c-3-4 3-6 0-11M24 20c-3-4 3-6 0-11M33 20c-3-4 3-6 0-11"/>',
  '과자/바': '<rect class="c" x="7" y="18" width="38" height="18" rx="3"/><path class="w" d="M13 18h6l-6 18h-6zM24 18h6l-6 18h-6z"/>',
  '디저트': '<circle class="c" cx="26" cy="19" r="11"/><path class="s2" d="M16 26h20L26 46z"/>',
  '샐러드': '<path class="leaf" d="M14 26c-4-9 3-16 11-13 3-7 15-4 14 5 6 1 6 8 3 8z"/><path class="c" d="M8 26h36c0 11-8 18-18 18S8 37 8 26z"/>',
  '기타': '<path class="c" d="M7 19l19-9 19 9v20l-19 9-19-9z"/><path class="w" d="M7 19l19-9 19 9-19 9z"/><path class="s" d="M26 28l19-9v20l-19 9z"/>'
};
export function categoryArt(category) {
  return `<svg class="art g-${groupOf(category)}" viewBox="0 0 52 52" aria-hidden="true">${ART[category] || ART['기타']}</svg>`;
}

/** 값 가운데(중앙값). 모르는 값은 넣지 않는다. */
export function median(values) {
  const v = values.filter(x => typeof x === 'number' && isFinite(x)).sort((a, b) => a - b);
  if (!v.length) return null;
  const i = Math.floor(v.length / 2);
  return v.length % 2 ? v[i] : Math.round((v[i - 1] + v[i]) * 5) / 10;
}
