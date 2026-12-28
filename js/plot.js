// 값(가로)과 단백질 g(세로) 점 그림. 라이브러리 없이 SVG 로 직접 그린다.
// 점 하나하나는 누르는 곳이 아니다. 그림 전체가 가장 가까운 점을 고른다(app.js).

import { escapeHtml, groupOf, num } from './view.js';

const short = s => (s.length > 14 ? `${s.slice(0, 13)}…` : s);

/** 가로 눈금의 끝 값. 금액 막대도 같은 눈금을 쓴다. */
export const axisMax = items => Math.ceil(Math.max(...items.map(p => p.price_krw || 0), 1000) / 1000) * 1000;

/**
 * @returns {Array<{p:object,x:number,y:number}>} 점 위치(누른 곳에서 가장 가까운 점 찾기용)
 */
export function renderPlot(host, { items, budget, isLit, top, selected }) {
  const width = Math.max(280, Math.round(host.clientWidth || 358));
  const height = width >= 560 ? 440 : 224;
  // 좌우 여백은 금액 막대 손잡이의 반지름과 같아야 분홍 칸 끝과 손잡이가 맞는다.
  const pad = { l: 14, r: 14, t: 14, b: 26 };
  const priced = items.filter(p => p.price_krw > 0 && typeof p.protein_g === 'number');
  const maxX = axisMax(priced);
  const maxY = Math.ceil(Math.max(...priced.map(p => p.protein_g), 10) / 10) * 10;
  // 가로는 제곱근 눈금: 싼 값에 상품이 몰려 있어 낮은 금액 쪽을 넓게 편다. 눈금에 실제 금액을 적는다.
  const X = v => pad.l + Math.sqrt(v / maxX) * (width - pad.l - pad.r);
  const Y = v => height - pad.b - v / maxY * (height - pad.t - pad.b);

  let out = `<rect class="within" x="${pad.l}" y="${pad.t - 8}" width="${(X(Math.min(budget, maxX)) - pad.l).toFixed(1)}" height="${height - pad.b - pad.t + 8}"/>`;
  const yStep = width >= 560 || maxY <= 40 ? 10 : 20;
  let yLabels = ''; // 점에 가리지 않게 점을 다 그린 뒤에 얹는다
  for (let g = yStep; g <= maxY; g += yStep) {
    out += `<path class="grid" d="M${pad.l} ${Y(g).toFixed(1)}H${width - pad.r}"/>`;
    yLabels += `<text class="tick" x="${width - pad.r}" y="${(Y(g) - 4).toFixed(1)}" text-anchor="end">${g}g</text>`;
  }
  let last = -Infinity;
  for (const v of [1000, 3000, 5000, 8000, 12000, 20000, 30000]) {
    if (v > maxX || X(v) - last < 58) continue;
    last = X(v);
    const end = X(v) > width - 36;
    out += `<text class="tick" x="${(end ? width - pad.r : X(v)).toFixed(1)}" y="${height - 6}" text-anchor="${end ? 'end' : 'middle'}">${num(v)}원</text>`;
  }

  const points = priced.map(p => ({ p, x: X(p.price_krw), y: Y(p.protein_g), lit: isLit(p) }));
  points.sort((a, b) => a.lit - b.lit);
  for (const { p, x, y, lit } of points) {
    const hollow = p.price_krw_status === 'estimated' ? ' hollow' : '';
    out += `<circle class="dot g-${groupOf(p.category)}${lit ? '' : ' dim'}${hollow}" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${lit ? 4.4 : 3.2}"/>`;
  }

  out += yLabels;

  const mark = selected || top;
  if (mark && mark.price_krw > 0) {
    const x = X(mark.price_krw);
    const y = Y(mark.protein_g);
    const anchor = x < width * 0.3 ? 'start' : (x > width * 0.7 ? 'end' : 'middle');
    const tx = anchor === 'start' ? x - 8 : (anchor === 'end' ? x + 8 : x);
    const ty = y < 34 ? y + 24 : y - 13;
    out += `<circle class="ring" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="7.5"/><text class="name" x="${tx.toFixed(1)}" y="${ty.toFixed(1)}" text-anchor="${anchor}">${escapeHtml(short(mark.name))}</text>`;
  }

  host.innerHTML = `<svg width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" aria-hidden="true">${out}</svg>`;
  return points;
}
