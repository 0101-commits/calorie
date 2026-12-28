// 프로틴레이더 화면 (app.js)
//
// 핵심 원칙 3가지가 이 파일 전체를 관통한다.
//   ① 모르는 값은 0이 아니라 「모름」으로 쓴다. 등급이 보류된 제품은 사유를 보여준다.
//   ② 판정은 빌드가 한 번만 한다. 화면은 저장된 결과를 읽기만 한다.
//   ③ 비교 기준이 다른 채널(매장, 대용량)은 같은 목록에 섞지 않는다.

import { createSearchItem, searchProducts } from './search.js';
import {
  PRESETS, computeDailyTargets, computeMealTarget, computeFitScore,
  generateReasonSentence, configureFromRules, applyTimingTarget,
  TIMING_PROFILES, TIMING_LABELS
} from './calc.js';
import { findBestCombos, TIMING_CARB_GUARD } from './combo.js';
import { DEFAULT_RULES } from './score.js';
import { BarcodeScanner, lookupBarcode } from './scan.js';
import { INGREDIENT_DICTIONARY, absorptionRank } from './clean_radar.js';
import {
  escapeHtml, num, plain, fieldName, CH_LABEL, known, valueText, priceText,
  pprText, cpdText, pricePer100gProtein, dateText, verifiedRange, PW_TEXT,
  categoryName, categoryArt, median
} from './view.js';
import { renderPlot, axisMax } from './plot.js';

// 제보·신고 수신 엔드포인트. 비어 있으면 화면이 "준비 중"이라고 정직하게 말한다.
const API_BASE = (typeof window !== 'undefined' && window.PR_API_BASE) || '';

const PAGE_SIZE = 50;
const HOME_PAGE = 20;
// 첫 화면 기본 기준: 식약처 표시기준 「고단백」 열량 기준(100kcal에 하루 기준치 55g의 10%). 랭킹과 검색에는 쓰지 않는다.
const HIGH_PROTEIN_CPD = DEFAULT_RULES.protein_claims.high_protein.kcal_g_per_100kcal;

// 비교 기준(1개 판매 단위 vs 100g 단가)이 다르므로 섞지 않는다.
const RANKING_MODES = {
  store: { label: '지금 매장에서', channels: ['cvs', 'fr'], note: '편의점과 외식. 1개 판매 가격 기준입니다.' },
  stock: { label: '대용량 구매', channels: ['mart', 'online'], note: '마트와 식단몰. 단백질 100g 값으로 견줍니다.' }
};

const SORT_TIPS = {
  ppr: '1,000원으로 살 수 있는 단백질이 많은 순서입니다.',
  per100g: '단백질 100g을 사는 데 드는 값이 싼 순서입니다.',
  cpd: '100kcal에 들어 있는 단백질이 많은 순서입니다.',
  npi: '원료 품질과 감점을 따진 단백질이 많은 순서입니다.'
};

const state = {
  index: [],           // 목록용 경량 인덱스 (data_index.json)
  indexMap: new Map(),
  products: [],        // 상세·계산용 전체 데이터 (data.json, 지연 로드)
  productMap: new Map(),
  meta: null,
  searchIndex: [],
  fullDataPromise: null,
  activeTab: 'home',
  query: '',
  budget: 3000,
  homeMode: 'store',
  homeSort: 'protein',
  homeShown: HOME_PAGE,
  homeAll: false,      // true 면 고단백 열량 기준에 못 미치는 상품도 보인다
  points: [],          // 점 그림의 점 위치
  picked: null,        // 점 그림에서 고른 menu_id
  samePlace: 0,
  rankingMode: 'store',
  rankingSegment: 'all',
  rankingSort: 'ppr',
  rankingFilter: 'all',
  rankingRendered: 0,
  rankingList: [],
  calcMode: 'single',
  // 타이밍은 그날 한 번 쓰는 값이라 저장하지 않는다 — 방문할 때마다 미선택에서 시작한다.
  timing: null,
  compareList: [],
  activeProduct: null,
  userProfile: {
    gender: 'female', age: 28, height_cm: 162, weight_kg: 54,
    activity_level: 'moderate', goal: 'diet', meal: 'lunch', budget_krw: 8000
  }
};

let scannerInstance = null;

const NUMBER_FIELDS = {
  'input-age': { key: 'age', min: 15, max: 80, say: '나이는 15에서 80 사이의 숫자로 적어 주세요.' },
  'input-height': { key: 'height_cm', min: 100, max: 230, say: '키는 100에서 230 사이의 cm 숫자로 적어 주세요.' },
  'input-weight': { key: 'weight_kg', min: 30, max: 250, say: '체중은 30에서 250 사이의 kg 숫자로 적어 주세요.' }
};
const isValidNumber = (v, { min, max }) => v !== '' && Number.isFinite(Number(v)) && Number(v) >= min && Number(v) <= max;

function showFieldError(id, text) {
  $(`${id}-err`).textContent = text;
  $(id).setAttribute('aria-invalid', String(!!text));
}

const $ = id => document.getElementById(id);
const $$ = sel => document.querySelectorAll(sel);

/* ───────────────────────── 초기화 ───────────────────────── */

async function init() {
  loadStoredProfile();
  // 새로 고침 뒤에 창 자리의 기록이 남아 있으면 한 칸 되돌린다.
  if (history.state && history.state.sheet) history.back();
  setupEventListeners();
  syncProfileForm();
  await start();
}

/** 목록 자료를 읽고 화면을 채운다. 실패하면 이유와 「다시 시도」를 보인다. */
async function start() {
  const error = await loadIndex();
  if (error) {
    showLoadError(error);
    return;
  }
  $('home-main').classList.remove('failed');
  renderAll();
  // 목록이 먼저 그려진 뒤에 상세·계산용 전체 데이터를 배경에서 채운다.
  scheduleFullData();
}

function loadStoredProfile() {
  try {
    const saved = localStorage.getItem('pr_user_profile');
    if (saved) {
      const merged = { ...state.userProfile, ...JSON.parse(saved) };
      for (const [id, rule] of Object.entries(NUMBER_FIELDS)) {
        if (!isValidNumber(merged[rule.key], rule)) merged[rule.key] = state.userProfile[rule.key];
      }
      state.userProfile = merged;
    }
  } catch (e) {
    console.warn('LocalStorage load error:', e);
  }
}

function saveStoredProfile() {
  try {
    localStorage.setItem('pr_user_profile', JSON.stringify(state.userProfile));
  } catch (e) {
    console.warn('LocalStorage save error:', e);
  }
}

/** 1단계 — 목록용 경량 인덱스. 실패하면 사유 한 줄을 돌려준다. */
async function loadIndex() {
  try {
    const [idxRes, metaRes] = await Promise.all([fetch('data_index.json'), fetch('data_meta.json')]);
    if (!idxRes.ok) throw new Error(`서버가 상품 목록을 보내지 않았습니다(응답 ${idxRes.status}).`);
    state.index = await idxRes.json();
    state.indexMap = new Map(state.index.map(p => [p.menu_id, p]));
    state.searchIndex = state.index.map(createSearchItem);
    if (metaRes.ok) {
      state.meta = await metaRes.json();
      // 화면이 쓰는 추천 파라미터도 룰 파일 스냅샷에서 주입한다(단일 원천).
      if (state.meta.rules_snapshot) configureFromRules(state.meta.rules_snapshot.recommendation);
    }
    return null;
  } catch (err) {
    console.warn('인덱스 로드 오류:', err);
    state.index = [];
    return err instanceof TypeError ? '인터넷 연결이 끊겼거나 서버에 닿지 않습니다.' : (err.message || '상품 목록을 읽지 못했습니다.');
  }
}

/** 2단계 — 상세·계산용 전체 데이터 */
function ensureFullData() {
  if (state.products.length) return Promise.resolve(state.products);
  if (state.fullDataPromise) return state.fullDataPromise;

  state.fullDataPromise = fetch('data.json')
    .then(res => {
      if (!res.ok) throw new Error('data.json 로드 실패');
      return res.json();
    })
    .then(list => {
      state.products = list;
      state.productMap = new Map(list.map(p => [p.menu_id, p]));
      return list;
    })
    .catch(err => {
      console.warn('전체 데이터 로드 오류:', err);
      state.fullDataPromise = null;
      return [];
    });
  return state.fullDataPromise;
}

function scheduleFullData() {
  const run = () => ensureFullData();
  if ('requestIdleCallback' in window) window.requestIdleCallback(run, { timeout: 2500 });
  else setTimeout(run, 300);
}

/** menu_id 로 전체 레코드를 찾는다(구 ID 공유 링크도 받아준다). */
function findFull(menuId) {
  if (state.productMap.has(menuId)) return state.productMap.get(menuId);
  return state.products.find(p => p.menu_id === menuId ||
    (Array.isArray(p.legacy_ids) && p.legacy_ids.includes(menuId))) || null;
}

function errorBlock(reason) {
  return `<div class="state"><b>불러오지 못했습니다</b><p>${escapeHtml(reason)}</p>
    <button type="button" class="btn" data-retry>다시 시도</button></div>`;
}

function showLoadError(reason) {
  $('home-main').classList.add('failed');
  $('plot').innerHTML = errorBlock(reason);
  $('plot').removeAttribute('tabindex');
  $('home-list').innerHTML = '';
  $('home-count').textContent = '';
  $('ranking-list-container').innerHTML = errorBlock(reason);
  $('calc-result-container').innerHTML = errorBlock(reason);
  $$('[data-retry]').forEach(b => b.addEventListener('click', async () => {
    $('plot').innerHTML = '<p class="state">상품을 불러오는 중입니다.</p>';
    $('plot').setAttribute('tabindex', '0');
    await start();
  }));
}

/* ───────────────────────── 이벤트 ───────────────────────── */

function setupEventListeners() {
  $$('.tab-btn').forEach(btn => btn.addEventListener('click', () => switchTab(btn.dataset.tab)));
  // 주소는 바꾸지 않고 초점만 목록으로 옮긴다.
  $('skip-list').addEventListener('click', (e) => {
    e.preventDefault();
    const id = state.activeTab === 'ranking' ? 'ranking-list-container'
      : state.activeTab === 'calc' ? 'calc-result-container'
        : state.query ? 'search-results' : 'home-list';
    const target = $(id);
    target.setAttribute('tabindex', '-1');
    target.focus();
  });
  $('nav-brand').addEventListener('click', (e) => { e.preventDefault(); switchTab('home'); });

  let debounceTimer;
  $('home-search-input').addEventListener('input', (e) => {
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => {
      state.query = e.target.value.trim();
      renderSearch();
    }, 150);
  });

  $('home-scan-btn').addEventListener('click', openScannerModal);
  $('btn-close-scanner').addEventListener('click', closeScannerModal);
  $('btn-test-barcode').addEventListener('click', () => {
    const code = $('select-demo-barcode').value;
    if (code) handleBarcodeScanned(code);
  });

  setupPlotEvents();

  // 막대의 자리는 점 그림 가로와 같은 제곱근 눈금이다. 화살표 키는 100원씩 옮긴다.
  $('budget-range').addEventListener('input', (e) => {
    if (!state.index.length) return;
    setBudget(axisMax(state.index) * (Number(e.target.value) / 1000) ** 2);
  });
  $('budget-range').addEventListener('keydown', (e) => {
    const step = { ArrowLeft: -100, ArrowDown: -100, ArrowRight: 100, ArrowUp: 100, PageDown: -1000, PageUp: 1000, Home: -Infinity, End: Infinity }[e.key];
    if (!step || !state.index.length) return;
    e.preventDefault();
    setBudget(state.budget + step);
  });
  $('home-sort').addEventListener('change', (e) => {
    state.homeSort = e.target.value;
    state.homeShown = HOME_PAGE;
    renderHome();
  });
  $('home-basis-toggle').addEventListener('click', () => {
    state.homeAll = !state.homeAll;
    state.homeShown = HOME_PAGE;
    state.picked = null;
    renderHome();
  });
  $('home-more').addEventListener('click', () => {
    state.homeShown += PAGE_SIZE;
    renderHomeList();
  });
  $$('[data-home-mode]').forEach(btn => btn.addEventListener('click', () => {
    setActiveInGroup('[data-home-mode]', btn);
    state.homeMode = btn.dataset.homeMode;
    state.homeShown = HOME_PAGE;
    state.picked = null;
    renderHome();
  }));

  $$('[data-ranking-mode]').forEach(btn => btn.addEventListener('click', () => {
    setActiveInGroup('[data-ranking-mode]', btn);
    state.rankingMode = btn.dataset.rankingMode;
    state.rankingSort = state.rankingMode === 'stock' ? 'per100g' : 'ppr';
    state.rankingFilter = 'all';
    syncModeUi();
    renderRankingList();
  }));
  $('ranking-segment').addEventListener('change', (e) => { state.rankingSegment = e.target.value; renderRankingList(); });
  $('ranking-sort').addEventListener('change', (e) => { state.rankingSort = e.target.value; syncModeUi(); renderRankingList(); });
  $('ranking-filter').addEventListener('change', (e) => { state.rankingFilter = e.target.value; renderRankingList(); });
  $('ranking-more').addEventListener('click', () => renderRankingChunk());

  $$('[data-preset]').forEach(btn => btn.addEventListener('click', () => {
    const preset = PRESETS[btn.dataset.preset];
    if (!preset) return;
    state.userProfile = { ...state.userProfile, ...preset };
    syncProfileForm();
    renderCalcTab();
    saveStoredProfile();
  }));

  ['input-gender', 'input-age', 'input-height', 'input-weight', 'input-activity', 'input-goal', 'input-meal', 'input-budget']
    .forEach(id => $(id).addEventListener('change', () => {
      readProfileForm();
      renderCalcTab();
      saveStoredProfile();
    }));

  // 타이밍 칩 — 고른 칩을 다시 누르면 해제된다(선택 없음 = 현행 동작).
  $$('[data-timing]').forEach(btn => btn.addEventListener('click', () => {
    const next = state.timing === btn.dataset.timing ? null : btn.dataset.timing;
    state.timing = next;
    $$('[data-timing]').forEach(b => {
      const on = b.dataset.timing === next;
      b.classList.toggle('active', on);
      b.setAttribute('aria-pressed', String(on));
    });
    renderCalcTab();
  }));

  $$('[data-calc-mode]').forEach(btn => btn.addEventListener('click', () => {
    setActiveInGroup('[data-calc-mode]', btn);
    state.calcMode = btn.dataset.calcMode;
    renderCalcTab();
  }));

  $('btn-close-detail').addEventListener('click', () => $('sheet-detail').close());
  $('btn-close-compare').addEventListener('click', () => $('sheet-compare').close());
  $('btn-close-policy').addEventListener('click', () => $('sheet-policy').close());
  $('btn-close-report').addEventListener('click', () => $('sheet-report').close());
  $('btn-toggle-compare').addEventListener('click', () => {
    if (state.activeProduct) toggleCompareItem(state.activeProduct.menu_id);
  });

  // 창 바깥(어두운 곳)을 누르면 닫는다.
  $$('dialog').forEach(dlg => dlg.addEventListener('click', (e) => {
    if (e.target !== dlg) return;
    const rect = dlg.getBoundingClientRect();
    const inside = rect.top <= e.clientY && e.clientY <= rect.bottom && rect.left <= e.clientX && e.clientX <= rect.right;
    if (!inside) dlg.close();
  }));
  setupSheetHistory();

  // 카메라를 못 쓰는 상황(권한 거부·미지원)의 대체 경로 — 갤러리 사진에서 바코드를 읽는다.
  $('input-barcode-photo').addEventListener('change', async (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    const status = $('scanner-status');
    announce(status, '사진에서 바코드를 찾는 중입니다.');
    if (!scannerInstance) scannerInstance = new BarcodeScanner({ onStatus: m => announce(status, m) });
    const code = await scannerInstance.scanImageFile(file);
    e.target.value = '';
    if (code) handleBarcodeScanned(code);
    else announce(status, '사진에서 바코드를 찾지 못했습니다. 상품 이름으로 찾아 주세요.');
  });

  $('btn-open-policy').addEventListener('click', () => openSheet('sheet-policy'));
  $('btn-open-compare').addEventListener('click', openCompareModal);
  $('btn-submit-report').addEventListener('click', submitReport);
}

function setActiveInGroup(selector, btn) {
  if (!btn) return;
  $$(selector).forEach(b => {
    const on = b === btn;
    b.classList.toggle('active', on);
    b.setAttribute('aria-pressed', String(on));
  });
}

function switchTab(tabId) {
  state.activeTab = tabId;
  $$('.tab-btn').forEach(b => {
    const on = b.dataset.tab === tabId;
    b.classList.toggle('active', on);
    if (on) b.setAttribute('aria-current', 'page');
    else b.removeAttribute('aria-current');
  });
  $$('.tab-content').forEach(c => c.classList.toggle('active', c.id === `tab-${tabId}`));
  window.scrollTo({ top: 0, behavior: 'instant' });
  if (!state.index.length) return;
  if (tabId === 'home') drawPlot();
  if (tabId === 'calc') renderCalcTab();
}

/* ───────────────────────── 창과 뒤로 가기 ───────────────────────── */

// 창이 열려 있는 동안 방문 기록에 한 칸을 둔다. 뒤로 가기는 맨 위 창만 닫는다.
const openSheets = [];
let goingBack = false; // 우리가 부른 history.back 의 결과를 기다리는 중

const hasSheetEntry = () => !!(history.state && history.state.sheet);

function openSheet(id) {
  const dlg = $(id);
  if (!dlg.open) dlg.showModal();
  if (!openSheets.includes(dlg)) openSheets.push(dlg);
  if (!goingBack && !hasSheetEntry()) history.pushState({ sheet: true }, '');
}

function forgetSheet(dlg) {
  const at = openSheets.indexOf(dlg);
  if (at >= 0) openSheets.splice(at, 1);
}

function setupSheetHistory() {
  $$('dialog').forEach(dlg => dlg.addEventListener('close', () => {
    if (dlg.open) return; // 닫았다가 바로 다시 연 경우
    forgetSheet(dlg);
    if (dlg.id === 'sheet-scanner' && scannerInstance) scannerInstance.stopCamera();
    if (!openSheets.length && !goingBack && hasSheetEntry()) {
      goingBack = true;
      history.back();
    }
  }));
  window.addEventListener('popstate', () => {
    if (goingBack) {
      goingBack = false;
      if (openSheets.length && !hasSheetEntry()) history.pushState({ sheet: true }, '');
      return;
    }
    if (hasSheetEntry()) {
      // 앞으로 가기: 닫은 창은 다시 열지 않고 빈 칸을 되돌린다.
      if (!openSheets.length) { goingBack = true; history.back(); }
      return;
    }
    const top = openSheets.pop();
    if (top) top.close();
    if (openSheets.length) history.pushState({ sheet: true }, '');
  });
}

/* ───────────────────────── 프로필 폼 ───────────────────────── */

function syncProfileForm() {
  const set = (id, v) => { $(id).value = v; };
  set('input-gender', state.userProfile.gender);
  set('input-age', state.userProfile.age);
  set('input-height', state.userProfile.height_cm);
  set('input-weight', state.userProfile.weight_kg);
  set('input-activity', state.userProfile.activity_level);
  set('input-goal', state.userProfile.goal);
  set('input-meal', state.userProfile.meal);
  set('input-budget', state.userProfile.budget_krw);
  Object.keys(NUMBER_FIELDS).forEach(id => showFieldError(id, ''));
}

/** 저장된 몸 정보가 예시와 똑같을 때만 그 예시가 눌린 것으로 보인다. */
function syncPresets() {
  const keys = ['gender', 'age', 'height_cm', 'weight_kg', 'activity_level', 'goal', 'meal', 'budget_krw'];
  $$('[data-preset]').forEach(b => {
    const on = keys.every(k => PRESETS[b.dataset.preset][k] === state.userProfile[k]);
    b.classList.toggle('active', on);
    b.setAttribute('aria-pressed', String(on));
  });
}

function readProfileForm() {
  const get = id => $(id).value;
  state.userProfile.gender = get('input-gender');
  // 빈 칸이나 범위를 벗어난 값은 받지 않고 마지막으로 맞던 값을 그대로 쓴다.
  for (const [id, rule] of Object.entries(NUMBER_FIELDS)) {
    const ok = isValidNumber(get(id), rule);
    if (ok) state.userProfile[rule.key] = Number(get(id));
    showFieldError(id, ok ? '' : rule.say);
  }
  state.userProfile.activity_level = get('input-activity');
  state.userProfile.goal = get('input-goal');
  state.userProfile.meal = get('input-meal');
  // 프리셋 값이 select 옵션에 없으면 value 가 빈 문자열이 되고, 그대로 읽으면 예산 0원이 되어
  // 추천이 통째로 사라진다(벌크업 프리셋 9,000원에서 실제로 그랬다). 값이 없으면 직전 값을 지킨다.
  const budget = Number(get('input-budget'));
  if (budget > 0) state.userProfile.budget_krw = budget;
}

/* ───────────────────────── 공통 헬퍼 ───────────────────────── */

function daysSince(dateStr) {
  if (!dateStr) return null;
  const d = new Date(dateStr + 'T00:00:00');
  if (isNaN(d)) return null;
  return Math.floor((Date.now() - d.getTime()) / 86400000);
}

function staleState(p) {
  const s = (state.meta && state.meta.rules_snapshot && state.meta.rules_snapshot.staleness)
    || { stale_days: 90, rank_exclude_days: 180 };
  const d = daysSince(p.verified_at);
  if (d === null) return 'unknown';
  if (d >= s.rank_exclude_days) return 'excluded';
  if (d >= s.stale_days) return 'stale';
  return 'fresh';
}

/** 확인한 지 기준 날수(룰의 stale_days)가 지났는가. */
const isOld = p => ['stale', 'excluded'].includes(staleState(p));

// 「석 달」은 확인일에서 지난 실제 날수(룰의 stale_days, 90일)로 센다.
/** 목록 전부가 오래됐으면 한 줄로 밝히고, 일부면 그 줄에만 표지를 붙인다. */
function oldNote(items) {
  return items.length && items.every(isOld)
    ? '이 목록의 상품은 모두 확인한 지 석 달이 넘어 지금 값과 다를 수 있습니다.' : '';
}
const markOld = (p, items) => isOld(p) && !items.every(isOld);

function setOldNote(id, items) {
  const text = oldNote(items);
  $(id).textContent = text;
  $(id).hidden = !text;
}

/** 링크·사진 주소는 http(s) 만 쓴다. */
export function safeUrl(u) {
  return /^https?:\/\//i.test(u || '') ? String(u) : '';
}

function announce(node, text) {
  if (node) node.textContent = text;
}

/* ───────────────────────── 홈 ───────────────────────── */

function renderAll() {
  $('data-freshness').textContent = `상품 ${num(state.index.length)}개, ${verifiedRange(state.index)} 확인`;
  renderHome();
  renderWashing();
  syncModeUi();
  renderRankingList();
  if (state.activeTab === 'calc') renderCalcTab();
  updateCompareDock();
  if (state.query) renderSearch();
}

const MIN_BUDGET = 500;

function setBudget(value) {
  const prices = state.index.map(p => p.price_krw || 0);
  const top = Math.ceil(Math.max(...prices) / 100) * 100;
  const budget = Math.min(top, Math.max(MIN_BUDGET, Math.round(value / 100) * 100));
  state.budget = budget;
  state.homeShown = HOME_PAGE;
  state.picked = null;
  renderHome();
}

const inMode = (p, mode) => RANKING_MODES[mode].channels.includes(p.channel);

const meetsBasis = p => state.homeAll || p.cpd >= HIGH_PROTEIN_CPD;

/** 한도 안에서 등급을 매긴 상품. 고단백 기준을 적용하기 전이다. */
const withinBudget = () => state.index.filter(p => inMode(p, state.homeMode) && p.grade_eligible !== false &&
  staleState(p) !== 'excluded' && p.price_krw <= state.budget);

function homeList() {
  const list = withinBudget().filter(meetsBasis);
  const key = { protein: 'protein_g', ppr: 'ppr', cpd: 'cpd', npi: 'npi' }[state.homeSort];
  return list.sort((a, b) => (b[key] ?? -1) - (a[key] ?? -1) || a.price_krw - b.price_krw);
}

function renderHome() {
  $('budget-label').textContent = `${num(state.budget)}원`;
  const range = $('budget-range');
  const pos = Math.sqrt(state.budget / axisMax(state.index));
  range.value = Math.round(pos * 1000);
  range.style.setProperty('--fill', `${pos * 100}%`);
  range.setAttribute('aria-valuetext', `${num(state.budget)}원까지`);
  drawPlot();
  renderHomeList();
  renderPicked();
}

function drawPlot() {
  const host = $('plot');
  if (!state.index.length || !host.clientWidth) return;
  const list = homeList();
  const listed = new Set(list.map(p => p.menu_id));
  const top = list.slice().sort((a, b) => b.protein_g - a.protein_g)[0] || null;
  const selected = state.picked ? state.indexMap.get(state.picked) : null;
  state.points = renderPlot(host, {
    items: state.index,
    budget: state.budget,
    isLit: p => listed.has(p.menu_id), // 진한 점 = 목록에 나오는 상품
    top,
    selected
  });
  $('plot-summary').textContent = `점 그림. 상품 ${num(state.points.length)}개의 값과 단백질입니다. ${RANKING_MODES[state.homeMode].label} ${num(state.budget)}원까지 등급을 매긴 것은 ${num(list.length)}개입니다.` +
    (top ? ` 등급을 매긴 것 가운데 단백질이 가장 많은 것은 ${top.brand} ${top.name}, ${num(top.price_krw)}원에 ${top.protein_g}g입니다.` : '');
}

function setupPlotEvents() {
  const host = $('plot');

  host.addEventListener('click', (e) => {
    if (!state.points.length) return;
    const box = host.getBoundingClientRect();
    const x = e.clientX - box.left;
    const y = e.clientY - box.top;
    let best = Infinity;
    for (const pt of state.points) {
      const d = Math.hypot(pt.x - x, pt.y - y) + (pt.lit ? 0 : 3);
      if (d < best) best = d;
    }
    if (best > 30) return;
    // 같은 자리에 여러 상품이 겹치면 다시 누를 때 다음 것을 고른다.
    const near = state.points.filter(pt => Math.hypot(pt.x - x, pt.y - y) + (pt.lit ? 0 : 3) <= best + 1.5)
      .sort((a, b) => b.lit - a.lit);
    const at = near.findIndex(pt => pt.p.menu_id === state.picked);
    pick(near[(at + 1) % near.length].p, near.length);
  });

  host.addEventListener('keydown', (e) => {
    const axis = { ArrowLeft: ['price_krw', -1], ArrowRight: ['price_krw', 1], ArrowDown: ['protein_g', -1], ArrowUp: ['protein_g', 1] }[e.key];
    if (axis) {
      e.preventDefault();
      const [key, step] = axis;
      const other = key === 'price_krw' ? 'protein_g' : 'price_krw';
      const list = state.points.filter(pt => inMode(pt.p, state.homeMode)).map(pt => pt.p)
        .sort((a, b) => a[key] - b[key] || a[other] - b[other]);
      if (!list.length) return;
      let at = list.findIndex(p => p.menu_id === state.picked);
      if (at < 0) {
        const near = list.findIndex(p => p.price_krw >= state.budget);
        at = near < 0 ? list.length - 1 : near;
      } else at = Math.min(list.length - 1, Math.max(0, at + step));
      pick(list[at], 1);
    } else if (e.key === 'Enter' && state.picked) {
      e.preventDefault();
      openDetailModal(state.indexMap.get(state.picked));
    }
  });

  let width = 0;
  if ('ResizeObserver' in window) {
    new ResizeObserver(() => {
      if (host.clientWidth && host.clientWidth !== width) {
        width = host.clientWidth;
        drawPlot();
      }
    }).observe(host);
  }
}

function pick(p, samePlace) {
  state.picked = p.menu_id;
  state.samePlace = samePlace;
  drawPlot();
  renderPicked();
}

function renderPicked() {
  const box = $('plot-picked');
  box.innerHTML = '';
  const p = state.picked && state.indexMap.get(state.picked);
  if (!p) return;
  box.appendChild(createRow(p, 'ppr', markOld(p, homeList())));
  if (state.samePlace > 1) {
    const note = document.createElement('p');
    note.className = 'same';
    note.textContent = `이 자리에 ${state.samePlace}개가 겹쳐 있습니다. 다시 누르면 다음 상품을 보여 줍니다.`;
    box.appendChild(note);
  }
}

function renderHomeList() {
  const list = homeList();
  $('home-count').textContent = `${num(state.budget)}원까지 ${num(list.length)}개`;
  const host = $('home-list');
  setOldNote('home-old', list);
  const under = withinBudget().filter(p => !(p.cpd >= HIGH_PROTEIN_CPD)).length;
  $('home-basis').hidden = !under;
  $('home-basis-text').textContent = state.homeAll
    ? `100kcal에 ${HIGH_PROTEIN_CPD}g이 안 되는 상품 ${num(under)}개도 함께 보입니다.`
    : `100kcal에 ${HIGH_PROTEIN_CPD}g이 안 되는 상품 ${num(under)}개는 뺐습니다.`;
  $('home-basis-toggle').textContent = state.homeAll ? '고단백만 보기' : '모두 보기';
  if (!list.length) {
    const cheapest = state.index.filter(p => inMode(p, state.homeMode) && p.grade_eligible !== false &&
      staleState(p) !== 'excluded' && meetsBasis(p)).sort((a, b) => a.price_krw - b.price_krw)[0];
    host.innerHTML = `<div class="state"><b>이 금액에는 ${under && !state.homeAll ? '기준에 드는 ' : ''}상품이 없습니다</b><p>${cheapest
      ? `가장 싼 상품은 ${num(cheapest.price_krw)}원입니다.`
      : '180일 넘게 다시 확인하지 않은 상품은 목록에서 뺍니다.'}</p></div>`;
  } else {
    fillRows(host, list.slice(0, state.homeShown), state.homeSort === 'protein' ? 'ppr' : state.homeSort);
  }
  const remain = list.length - state.homeShown;
  $('home-more').hidden = remain <= 0;
  $('home-more').textContent = remain > 0 ? `더 보기 (남은 ${num(remain)}개)` : '';
}

function renderWashing() {
  const list = state.index.filter(p => p.pw_tier === 'washing').slice(0, 2);
  $('washing-section').hidden = !list.length;
  fillRows($('washing-list'), list, 'ppr');
}

/** 검색 결과와 「결과 없음」은 검색칸 바로 아래에 보인다. */
function renderSearch() {
  const box = $('search-results');
  const q = state.query;
  box.hidden = !q;
  $('home-main').hidden = !!q;
  if (!q) {
    box.innerHTML = '';
    announce($('search-status'), '');
    drawPlot();
    return;
  }
  if (!state.index.length) {
    box.innerHTML = '<p class="state">상품 목록이 아직 없습니다.</p>';
    return;
  }
  const results = searchProducts(state.searchIndex, q, 30);
  if (!results.length) {
    box.innerHTML = `
      <div class="state">
        <b>「${escapeHtml(q)}」 검색 결과가 없습니다</b>
        <p>아직 등록하지 않은 상품일 수 있습니다. 영양성분표 사진을 보내 주시면 확인해 등록합니다.</p>
        <button class="btn" type="button" id="btn-empty-report">상품 알려 주기</button>
      </div>`;
    $('btn-empty-report').addEventListener('click', () => openReportSheet(null, q));
  } else {
    const note = oldNote(results);
    box.innerHTML = `<div class="list-head"><p>검색 결과 ${results.length}개</p></div>${note ? `<p class="old-note">${note}</p>` : ''}<div class="rows"></div>`;
    fillRows(box.querySelector('.rows'), results, 'ppr');
  }
  announce($('search-status'), `검색 결과 ${results.length}개`);
}

/* ───────────────────────── 랭킹 ───────────────────────── */

function syncModeUi() {
  const mode = state.rankingMode;
  const sort = $('ranking-sort');
  sort.querySelector('[value="per100g"]').hidden = mode !== 'stock';
  sort.querySelector('[value="per100g"]').disabled = mode !== 'stock';
  sort.querySelector('[value="ppr"]').hidden = mode === 'stock';
  sort.querySelector('[value="ppr"]').disabled = mode === 'stock';
  sort.value = state.rankingSort;
  $$('#ranking-filter [data-mode-only]').forEach(o => {
    o.hidden = o.dataset.modeOnly !== mode;
    o.disabled = o.dataset.modeOnly !== mode;
  });
  $('ranking-filter').value = state.rankingFilter;
  $('ranking-mode-note').textContent = RANKING_MODES[mode].note;
  $('ranking-sort-tip').textContent = SORT_TIPS[state.rankingSort] || SORT_TIPS.ppr;
}

function renderRankingList() {
  const mode = RANKING_MODES[state.rankingMode];
  let list = state.index.filter(p => mode.channels.includes(p.channel));

  if (state.rankingSegment === 'recent') {
    const latest = (state.meta && state.meta.latest_verified_at) || '';
    list = list.filter(p => p.verified_at === latest);
  }

  // 등급 보류는 기본 노출에서 빼되, 전용 필터로 들어올 수 있게 한다(제보 유입 동선).
  if (state.rankingFilter === 'hold') {
    list = list.filter(p => p.grade_eligible === false);
  } else {
    list = list.filter(p => p.grade_eligible !== false);
    if (state.rankingFilter === 'ab') list = list.filter(p => p.grade === 'A' || p.grade === 'B');
    else if (state.rankingFilter === 'clean') list = list.filter(p => p.clean_tier === 'clean');
    else if (state.rankingFilter === 'verified') list = list.filter(p => p.pw_tier === 'verified');
    else if (state.rankingFilter === 'under5k') list = list.filter(p => p.price_krw <= 5000);
    else if (state.rankingFilter === 'alt_sweetener') list = list.filter(p => p.sweetener_group === 'alternative');
    else if (state.rankingFilter === 'fast_absorb') list = list.filter(p => p.absorption === 'fast');
    else if (['cvs', 'fr', 'mart', 'online'].includes(state.rankingFilter)) {
      list = list.filter(p => p.channel === state.rankingFilter);
    }
  }

  // 180일 넘게 재확인되지 않은 건은 랭킹에서 뺀다(검색으로는 여전히 찾을 수 있다).
  list = list.filter(p => staleState(p) !== 'excluded');

  const sortKey = state.rankingSort;
  list.sort((a, b) => {
    if (sortKey === 'cpd') return b.cpd - a.cpd;
    if (sortKey === 'npi') return b.npi - a.npi;
    if (sortKey === 'per100g') return pricePer100gProtein(a) - pricePer100gProtein(b);
    return b.ppr - a.ppr;
  });

  state.rankingList = list;
  state.rankingRendered = 0;
  $('ranking-list-container').innerHTML = '';
  setOldNote('ranking-old', list);
  renderRankingChunk();
  announce($('ranking-count'), `${mode.label} ${num(list.length)}개`);
}

/** 한 번에 50건씩 — 수백 건을 한꺼번에 그리면 중급 기기에서 화면이 멈춘다. */
function renderRankingChunk() {
  const slice = state.rankingList.slice(state.rankingRendered, state.rankingRendered + PAGE_SIZE);
  const host = $('ranking-list-container');
  if (state.rankingRendered === 0 && slice.length === 0) {
    host.innerHTML = '<div class="state"><b>조건에 맞는 상품이 없습니다</b><p>거르기나 범위를 바꿔 보세요.</p></div>';
  }
  const frag = document.createDocumentFragment();
  for (const p of slice) frag.appendChild(createRow(p, state.rankingSort, markOld(p, state.rankingList)));
  host.appendChild(frag);
  state.rankingRendered += slice.length;

  const remain = state.rankingList.length - state.rankingRendered;
  $('ranking-more').hidden = remain <= 0;
  $('ranking-more').textContent = remain > 0 ? `더 보기 (남은 ${num(remain)}개)` : '';
}

/* ───────────────────────── 줄 ───────────────────────── */

const ABSORPTION_MARK = { fast: '빠른 흡수', slow: '느린 흡수', unknown: '흡수 속도 모름' };

/** 거의 모든 상품에 붙는 표지(원재료 없음, 오래된 확인일)는 줄에 넣지 않고 상세에서 말한다. */
function marksFor(p, old) {
  const marks = [];
  if (p.grade_eligible === false) marks.push(['open', '등급 보류']);
  else marks.push(['', `${p.grade}등급`]);
  if (p.price_krw_status === 'estimated') marks.push(['open', '가격 추정']);
  if (p.pw_tier === 'washing') marks.push(['warn', PW_TEXT.washing]);
  else if (p.pw_tier === 'conditional') marks.push(['', PW_TEXT.conditional]);
  else if (p.pw_tier === 'verified') marks.push(['', PW_TEXT.verified]);
  if (p.clean_tier === 'clean') marks.push(['', '안심 원료']);
  else if (p.clean_tier === 'warning') marks.push(['warn', '첨가물 주의']);
  // 흡수 속도는 운동 후 추천과 전용 필터에서만 보여 준다.
  if (((state.timing === 'post' && state.activeTab === 'calc') ||
      (state.rankingFilter === 'fast_absorb' && state.activeTab === 'ranking')) && ABSORPTION_MARK[p.absorption]) {
    marks.push(['', ABSORPTION_MARK[p.absorption]]);
  }
  if (old) marks.push(['open', '확인한 지 석 달 넘음']);
  return marks.map(([cls, text]) => `<span class="mark ${cls}">${text}</span>`).join(' ');
}

function metricHtml(p, metric) {
  if (metric === 'cpd') return p.cpd == null ? '100kcal에 모름' : `100kcal에 ${p.cpd}g`;
  if (metric === 'npi') return p.npi == null ? '품질 따지면 모름' : `품질 따지면 ${p.npi}g`;
  if (metric === 'per100g') {
    const v = pricePer100gProtein(p);
    return isFinite(v) ? `100g에 ${num(v)}원` : '100g 값 모름';
  }
  return pprText(p);
}

/** 줄은 버튼이다 — div + click 은 키보드·스크린리더에서 존재하지 않는 것과 같다. */
function createRow(p, metric = 'ppr', old = false) {
  const row = document.createElement('button');
  row.type = 'button';
  row.className = 'row';
  row.dataset.id = p.menu_id;
  row.innerHTML = `
    ${categoryArt(p.category)}
    <span><b>${escapeHtml(p.name)}</b>
      <small>${escapeHtml(p.brand)}, ${priceText(p)}</small>
      <span class="marks">${marksFor(p, old)}</span></span>
    <span class="pr"><em><span class="sr-only">단백질 </span>${valueText(p.protein_g, p.protein_g_status, 'g')}</em><small>${metricHtml(p, metric)}</small></span>`;
  row.addEventListener('click', () => openDetailModal(p));
  return row;
}

function fillRows(container, items, metric) {
  container.innerHTML = '';
  const frag = document.createDocumentFragment();
  items.forEach(p => frag.appendChild(createRow(p, metric, markOld(p, items))));
  container.appendChild(frag);
}

/* ───────────────────────── 내 기준 ───────────────────────── */

const MEAL_NAMES = { breakfast: '아침', lunch: '점심', dinner: '저녁', snack: '간식' };
const GOAL_NAMES = { diet: '감량', lean_mass: '린매스업', bulk_up: '벌크업' };

function renderCalcTab() {
  syncPresets();
  const timing = state.timing;
  const daily = computeDailyTargets({ ...state.userProfile, timing });
  const meal = applyTimingTarget(
    computeMealTarget(daily, state.userProfile.meal),
    timing,
    state.userProfile.weight_kg
  );
  const u = state.userProfile;
  const mealName = MEAL_NAMES[meal.meal] || '한 끼';
  const setText = (id, v) => { $(id).textContent = v; };

  setText('profile-summary', `${u.gender === 'male' ? '남성' : '여성'} ${u.age}세, ${u.height_cm}cm, ${u.weight_kg}kg, ${GOAL_NAMES[u.goal] || u.goal}, ${MEAL_NAMES[u.meal] || ''} ${u.budget_krw >= 20000 ? '예산 제한 없음' : `${num(u.budget_krw)}원까지`}`);
  setText('target-title-text', timing ? `${TIMING_LABELS[timing]} ${mealName} 목표` : `오늘 ${mealName} 한 끼 목표`);

  if (timing === 'post') {
    const t = TIMING_PROFILES.post;
    setText('target-numbers-text', `단백질 ${t.protein_min}~${t.protein_max}g, 탄수 ${meal.C}g, ${num(meal.kcal)}kcal`);
  } else if (timing === 'pre') {
    setText('target-numbers-text', `탄수 ${meal.C}g, 단백질 ${meal.P}g, ${num(meal.kcal)}kcal`);
  } else if (timing === 'rest') {
    // 끼당 표시는 실제 채점에 쓰는 타깃(clamp 적용분)이어야 화면과 추천이 갈리지 않는다.
    setText('target-numbers-text', `단백질 ${meal.P}g, ${num(meal.kcal)}kcal (하루 단백질 ${daily.P_day}g)`);
  } else {
    setText('target-numbers-text', `${num(meal.kcal)}kcal, 단백질 ${meal.P}g, 나트륨 ${num(meal.Na)}mg 이하`);
  }
  renderTimingBasis(timing);
  setText('target-formula-text',
    `기초대사량 ${num(daily.bmr)}kcal에 활동량을 더하면 하루에 ${num(daily.tdee)}kcal를 씁니다. ${GOAL_NAMES[daily.goal] || daily.goal} 목표의 하루 ${num(daily.kcal_day)}kcal 가운데 ${mealName} 몫은 ${Math.round(meal.ratio * 100)}%입니다.`);

  const box = $('calc-result-container');
  if (!state.products.length) {
    box.innerHTML = '<p class="state">추천에 쓰는 상품 정보를 불러오는 중입니다.</p>';
    ensureFullData().then(list => {
      if (!list.length) {
        box.innerHTML = errorBlock('상품 상세 정보를 읽지 못했습니다.');
        box.querySelector('[data-retry]').addEventListener('click', renderCalcTab);
      } else if (state.activeTab === 'calc') renderCalcTab();
    });
    return;
  }

  const comboRules = state.meta && state.meta.rules_snapshot && state.meta.rules_snapshot.recommendation
    ? state.meta.rules_snapshot.recommendation.combo : undefined;

  if (state.calcMode === 'single') {
    const singles = state.products
      .filter(p => p.price_krw <= state.userProfile.budget_krw)
      // 워싱 의심·등급 보류는 개인 맞춤 추천에서 제외한다(기획서 §2.4 하드 필터).
      .filter(p => p.pw_tier !== 'washing')
      .filter(p => p.grade_eligible !== false)
      .filter(p => staleState(p) !== 'excluded')
      // 탄수를 채점에 쓰는 타이밍(운동 전·후)에서는 탄수가 실측인 건만 고른다 — 모르는 값을 0으로 채점하지 않는다.
      .filter(p => !TIMING_CARB_GUARD.includes(timing) || p.carb_g_status === 'measured')
      // 운동 후 가중치에서 나트륨 비중이 낮아(0.05) 점수만으로는 막히지 않는다.
      // 조합에 이미 있는 방식대로 1끼 목표의 110%를 넘는 단품은 운동 후 추천에서 뺀다.
      .filter(p => timing !== 'post' || !meal.Na ||
        Number(p.sodium_mg || 0) <= meal.Na * TIMING_PROFILES.post.sodium_cap_ratio)
      .map(p => ({
        product: p,
        fitScore: computeFitScore(p, meal, state.userProfile.goal, timing),
        reason: generateReasonSentence(p, meal, 0, state.userProfile.goal, timing)
      }))
      // 운동 후에는 Fit 동점을 흡수 속도로 가른다(점수에는 넣지 않는다).
      .sort((a, b) => b.fitScore - a.fitScore ||
        (timing === 'post' ? absorptionRank(a.product) - absorptionRank(b.product) : 0) ||
        b.product.npi - a.product.npi)
      .slice(0, 5);
    renderSingleRecommendations(singles);
  } else {
    const combos = findBestCombos(state.products, meal, {
      budget: state.userProfile.budget_krw,
      goal: state.userProfile.goal,
      topCount: 5,
      timing,
      rules: comboRules
    });
    renderComboRecommendations(combos, meal);
  }
}

/** 타이밍 수치의 출처를 화면에 적는다 — 근거 없는 숫자를 내놓지 않는다(서비스 규칙 3). */
function renderTimingBasis(timing) {
  const node = $('target-basis-text');
  const issnProtein = '<a href="https://pmc.ncbi.nlm.nih.gov/articles/PMC5477153/" target="_blank" rel="noopener noreferrer">ISSN 2017 단백질과 운동</a>';
  const issnTiming = '<a href="https://pmc.ncbi.nlm.nih.gov/articles/PMC5596471/" target="_blank" rel="noopener noreferrer">ISSN 2017 영양 타이밍</a>';
  const kg = state.userProfile.weight_kg;
  const text = timing && {
    pre: `기준은 한 끼 단백질 체중 1kg당 0.25g(${issnProtein}), 탄수 1kg당 ${TIMING_PROFILES.pre.carb_per_kg}g입니다. 탄수는 하루 1kg당 1~4g(${issnTiming})의 아래쪽 값을 세 끼로 나눈 환산값입니다. 체중 ${kg}kg 기준이며 소화 부담은 사람마다 다릅니다.`,
    post: `기준은 한 번에 단백질 ${TIMING_PROFILES.post.protein_min}~${TIMING_PROFILES.post.protein_max}g(${issnProtein}), 운동 직후부터 2시간 안에 탄수 체중 1kg당 ${TIMING_PROFILES.post.carb_per_kg}g(${issnTiming})입니다. 체중 ${kg}kg 기준입니다.`,
    rest: `기준은 하루 체중 1kg당 1.4~2.0g을 3~4시간 간격으로 나눠 먹는 것입니다(${issnProtein}). 운동을 쉰 날에도 하루 총량은 줄이지 않습니다.`
  }[timing];
  node.innerHTML = text || '';
  node.hidden = !text;
}

function renderSingleRecommendations(items) {
  const box = $('calc-result-container');
  box.innerHTML = '';
  if (!items.length) {
    box.innerHTML = '<div class="state"><b>조건에 맞는 단품이 없습니다</b><p>예산을 올려 보세요.</p></div>';
    return;
  }
  const products = items.map(x => x.product);
  if (oldNote(products)) box.insertAdjacentHTML('beforeend', `<p class="old-note">${oldNote(products)}</p>`);
  const host = document.createElement('div');
  host.className = 'rows';
  items.forEach(({ product, fitScore, reason }) => {
    const row = createRow(product, 'ppr', markOld(product, products));
    const why = document.createElement('span');
    why.className = 'extra';
    why.innerHTML = `<strong>적합도 ${fitScore}점.</strong> ${escapeHtml(plain(reason))}`;
    row.appendChild(why);
    host.appendChild(row);
  });
  box.appendChild(host);
}

function renderComboRecommendations(combos, meal) {
  const box = $('calc-result-container');
  box.innerHTML = '';
  if (!combos.length) {
    box.innerHTML = `<div class="state"><b>조건을 만족하는 한 끼 조합이 없습니다</b>
      <p>예산을 올리거나 끼니를 바꿔 보세요. 나트륨이 한 끼 목표의 150%를 넘는 조합은 뺍니다.</p></div>`;
    return;
  }

  // 목표 열량이 커서 지금 데이터로는 채우기 어려운 경우가 있다 — 낮은 점수를 그냥 내놓지 않고 이유를 말한다.
  const best = combos[0];
  if (best && (best.score < 40 || combos.length < 3)) {
    const note = document.createElement('p');
    note.className = 'caveat';
    const fill = Math.round((best.aggregate.kcal / meal.kcal) * 100);
    note.textContent = `등록된 상품으로는 ${num(meal.kcal)}kcal 목표를 채우는 조합이 많지 않습니다. 가장 가까운 조합도 목표의 ${fill}% 수준입니다. 예산을 올리거나 끼니를 바꿔 보세요.`;
    box.appendChild(note);
  }

  const picked = combos.flatMap(c => c.items);
  if (oldNote(picked)) box.insertAdjacentHTML('beforeend', `<p class="old-note">${oldNote(picked)}</p>`);

  combos.forEach((c, idx) => {
    const card = document.createElement('article');
    card.className = 'combo';
    const naPct = meal.Na ? Math.round((c.aggregate.sodium_mg / meal.Na) * 100) : 0;
    card.innerHTML = `
      <h3>${idx + 1}번 조합, 적합도 ${c.score}점</h3>
      <p class="sum">${num(c.aggregate.price_krw)}원에 단백질 ${c.aggregate.protein_g}g, ${num(c.aggregate.kcal)}kcal, 나트륨 ${num(c.aggregate.sodium_mg)}mg(한 끼 목표의 ${naPct}%)</p>
      <p>${escapeHtml(plain(c.reason))}</p>
      <ul></ul>`;
    const list = card.querySelector('ul');
    c.items.forEach(m => {
      const li = document.createElement('li');
      const b = document.createElement('button');
      b.type = 'button';
      b.innerHTML = `<span>${escapeHtml(m.name)}${markOld(m, picked) ? ` <small>확인한 지 석 달 넘음</small>` : ''}</span><span>${priceText(m)}</span>`;
      b.addEventListener('click', () => openDetailModal(m));
      li.appendChild(b);
      list.appendChild(li);
    });
    box.appendChild(card);
  });
}

/* ───────────────────────── 상품 정보 ───────────────────────── */

async function openDetailModal(pLight) {
  const dlg = $('sheet-detail');
  const body = $('sheet-detail-content');
  openSheet('sheet-detail');
  state.activeProduct = null;
  $('detail-tray').hidden = true;
  body.innerHTML = '<p class="state">상품 정보를 불러오는 중입니다.</p>';

  const list = await ensureFullData();
  if (!list.length) {
    body.innerHTML = errorBlock('상품 상세 정보를 읽지 못했습니다.');
    body.querySelector('[data-retry]').addEventListener('click', () => openDetailModal(pLight));
    return;
  }
  const p = findFull(pLight.menu_id) || pLight;
  state.activeProduct = p;

  const hold = p.grade_eligible === false;
  body.innerHTML = [
    renderPriceTag(p),
    renderPriceNote(p),
    hold ? renderHoldNotice(p) : renderWhyBlock(p),
    renderCompareBars(p),
    renderWashingBlock(p),
    renderCleanBlock(p),
    renderAbsorptionBlock(p),
    renderNutritionTable(p),
    renderGuideBox(),
    renderSource(p)
  ].join('');
  body.scrollTop = 0;
  bindDetailEvents(p);
  updateDetailTray();
}

function renderPriceTag(p) {
  const price = p.price_krw_status === 'unknown' || !p.price_krw
    ? '모름' : `${num(p.price_krw)}<i>원</i>`;
  const gram = (v, status) => (known(v, status) ? `${v}<i>g</i>` : '모름');
  const serving = p.serving_g ? `${num(p.serving_g)}g${p.serving_g_status === 'estimated' ? '(어림)' : ''}` : '';
  return `
    <div class="tag">
      <div class="tag-name">${categoryArt(p.category)}
        <small>${escapeHtml([p.brand, CH_LABEL[p.channel], serving].filter(Boolean).join(', '))}</small>
        <h2>${escapeHtml(p.name)}</h2></div>
      <dl>
        <div><dt>${p.price_krw_status === 'estimated' ? '값(가격 추정)' : '값'}</dt><dd>${price}</dd></div>
        <div><dt>단백질</dt><dd>${gram(p.protein_g, p.protein_g_status)}</dd></div>
        <div><dt>1,000원에</dt><dd>${p.price_krw_status === 'unknown' ? '모름' : gram(p.ppr)}</dd></div>
        <div><dt>100kcal에</dt><dd>${gram(p.cpd)}</dd></div>
        <div class="wide"><dt>품질 따진 단백질${(p.grade_hold_reason?.unknown_penalty_inputs || []).length ? ' (감점 정보 일부 없음)' : ''}</dt><dd>${gram(p.npi)}</dd></div>
      </dl>
    </div>`;
}

function renderPriceNote(p) {
  if (p.price_krw_status !== 'estimated') return '';
  return `<section class="sec"><h3>가격 추정</h3><p>공개 자료에 가격이 없어 어림한 값입니다. 「1,000원에」 수치도 이 값으로 셈한 것입니다.</p></section>`;
}

function renderHoldNotice(p) {
  const reason = p.grade_hold_reason || {};
  const missing = (reason.missing_required || []).map(fieldName);
  const unknown = (reason.unknown_penalty_inputs || []).map(fieldName);
  const parts = [];
  if (missing.length) parts.push(`${missing.join(', ')} 값을 실제로 확인하지 못했습니다.`);
  if (unknown.length) parts.push(`${unknown.join(', ')} 정보가 없습니다.`);

  return `
    <section class="sec">
      <h3>등급 보류</h3>
      <p>${escapeHtml(parts.join(' ') || '판정에 필요한 값이 부족합니다.')} 확인하지 못한 값으로는 등급을 매기지 않습니다.</p>
      <button class="btn" type="button" id="btn-hold-report">영양성분표 알려 주기</button>
    </section>`;
}

/** 「이 등급이 나온 이유」 — 빌드가 저장한 값과 등급을 그대로 읽어 적는다. */
function renderWhyBlock(p) {
  const snapshot = (state.meta && state.meta.rules_snapshot) || {};
  const cut = (snapshot.cutoffs && snapshot.cutoffs.total_grade) || { A: 3.3, B: 2.3, C: 1.3 };
  const penalties = p.penalties || [];
  const penaltyText = penalties.length
    ? penalties.map(x => `${plain(x.label)}${x.estimated ? '(추정)' : ''}`).join(', ')
    : '없음';
  const unresolved = (p.penalty_unresolved || []).map(fieldName);
  const demoted = p.pw_tier === 'washing';

  return `
    <section class="sec">
      <h3>종합 ${p.grade}등급</h3>
      <ul>
        <li><span>1,000원에 ${p.ppr}g</span><span>${p.ppr_grade}등급</span></li>
        <li><span>100kcal에 ${p.cpd}g</span><span>${p.cpd_grade}등급</span></li>
        <li><span>품질 따진 단백질 ${p.npi}g</span><span>${p.npi_grade}등급</span></li>
      </ul>
      <p>세 등급의 평균은 4점 만점에 ${p.grade_avg}점입니다. ${cut.A}점 이상이 A등급입니다.${demoted ? ' 고단백 표시를 따져 볼 상품이라 한 단계 내렸습니다.' : ''}</p>
      <p>품질 따진 단백질에서 줄인 이유: ${escapeHtml(penaltyText)}.${p.fiber_bonus ? ` 식이섬유로 ${p.fiber_bonus.bonus}g을 더했습니다.` : ''}</p>
      ${unresolved.length ? `<p>정보가 없어 따지지 못한 것: ${escapeHtml(unresolved.join(', '))}.</p>` : ''}
    </section>`;
}

/** 같은 종류(등급을 매긴 것)의 가운데 값과 견준다. 저장된 값을 늘어놓을 뿐 새 판정은 하지 않는다. */
function renderCompareBars(p) {
  if (p.grade_eligible === false) return '';
  // 매장과 대용량은 기준이 달라 같은 쪽 상품끼리만 견준다.
  const mode = Object.values(RANKING_MODES).find(m => m.channels.includes(p.channel));
  const same = state.products.filter(x => x.category === p.category && x.grade_eligible !== false &&
    (!mode || mode.channels.includes(x.channel)));
  if (same.length < 3) return '';
  const rows = [['1,000원에', p.ppr, median(same.map(x => x.ppr))], ['100kcal에', p.cpd, median(same.map(x => x.cpd))]]
    .map(([label, mine, mid]) => {
      const max = Math.max(mine, mid, 1);
      return `<div class="bar"><span>${label}</span><i style="width:${Math.round(mine / max * 100)}%"></i><b>${mine}g</b></div>
        <div class="bar"><span>가운데 값</span><i class="mid" style="width:${Math.round(mid / max * 100)}%"></i><b>${mid}g</b></div>`;
    }).join('');
  const kind = p.category === '기타' ? '기타로 묶인 상품' : categoryName(p.category);
  return `<section class="sec"><h3>${mode ? `${mode.label}, ` : ''}같은 ${escapeHtml(kind)} ${num(same.length)}개와 견주면</h3>${rows}</section>`;
}

function renderWashingBlock(p) {
  if (!p.pw_tier) {
    return `<section class="sec"><h3>고단백 표시 점검</h3>
      <p>단백질을 내세운 표시가 없어 점검하지 않습니다. 단백질이 적다는 뜻은 아닙니다.</p></section>`;
  }
  const rows = (p.pw_breakdown || [])
    .filter(b => b.code !== 'W1' && b.score > 0)
    .map(b => `<li><span>${escapeHtml(plain(b.reason))}</span><span>${b.score}점</span></li>`)
    .join('');
  return `
    <section class="sec">
      <h3>고단백 표시 점검</h3>
      <div class="verdict${p.pw_tier === 'washing' ? ' bad' : ''}">${PW_TEXT[p.pw_tier]}</div>
      <p>점검 점수 ${p.pw}점. 0점에 가까울수록 표시와 내용이 맞고, 50점부터는 따져 볼 상품입니다.</p>
      ${rows ? `<ul>${rows}</ul>` : '<p>법에서 정한 고단백 기준을 채웠고 감점 항목이 없습니다.</p>'}
    </section>`;
}

const DICT_BY_NAME = new Map(INGREDIENT_DICTIONARY.map(d => [d.name, d]));
const TIER_NAMES = { 1: '안심', 2: '일반', 3: '주의', 4: '기피' };

function renderAbsorptionBlock(p) {
  const labels = { fast: '빠른 흡수', medium: '보통', slow: '느린 흡수' };
  const label = labels[p.absorption];
  const basis = (p.absorption_basis || []).map(plain).join(', ');
  return `
    <section class="sec">
      <h3>흡수 속도: ${label || '모름'}</h3>
      <p>${label ? `판정에 쓴 원재료는 ${escapeHtml(basis)}입니다.` : '원재료가 없거나 분류할 수 있는 단백질 원료가 없습니다. 상품 이름으로 짐작하지 않습니다.'} 흡수 속도는 등급과 점수에 넣지 않습니다.</p>
    </section>`;
}

function renderCleanBlock(p) {
  if (!p.clean_report) {
    return `
      <section class="sec">
        <h3>원재료와 첨가물</h3>
        <p>이 상품의 원재료명을 아직 구하지 못했습니다. 성분을 짐작해 보여 주지 않습니다.</p>
        <button class="btn" type="button" id="btn-clean-report">원재료 알려 주기</button>
      </section>`;
  }
  const r = p.clean_report;
  const s = r.stats;
  const td = r.teardowns || {};
  const teardowns = [
    ['sweetener', '당류와 감미료'], ['protein', '단백질 원료'], ['fat', '지방 원료'], ['additive', '식품첨가물']
  ].filter(([k]) => td[k]).map(([k, label]) => `
    <div class="teardown"><b>${label}: ${escapeHtml(plain(td[k].title))}</b><p>${escapeHtml(plain(td[k].desc))}</p></div>`).join('');
  const tokens = (r.tokens || []).map((t, i) =>
    `<button type="button" class="t${t.tier}" data-token="${i}">${escapeHtml(plain(t.name))}</button>`).join('');

  return `
    <section class="sec">
      <h3>원재료와 첨가물</h3>
      <div class="verdict">${escapeHtml(plain(r.tierLabel))}, 100점 만점에 ${p.clean_score}점</div>
      <div class="stack" aria-hidden="true"><span class="good" style="width:${s.goodPct}%"></span><span class="neutral" style="width:${s.neutralPct}%"></span><span class="caution" style="width:${s.cautionPct}%"></span><span class="bad-part" style="width:${s.badPct}%"></span></div>
      <p>안심 ${s.goodCount}개, 일반 ${s.neutralCount}개, 주의 ${s.cautionCount}개, 기피 ${s.badCount}개</p>
      ${teardowns}
      <details class="more">
        <summary>원재료 ${(r.tokens || []).length}종 보기</summary>
        <div class="ingredients">${tokens}</div>
        <div class="pop" id="ingredient-pop" role="status" hidden></div>
      </details>
    </section>`;
}

function renderNutritionTable(p) {
  const snapshot = (state.meta && state.meta.rules_snapshot) || {};
  const std = snapshot.daily_standards || { protein_g: 55, sodium_mg: 2000, sugar_g: 100, sat_fat_g: 15 };
  const row = (label, key, unit, base) => {
    const v = p[key];
    const status = p[`${key}_status`];
    const pct = base && known(v, status) ? `, 하루의 ${Math.round((v / base) * 100)}%` : '';
    return `<li><span>${label}</span><span>${valueText(v, status, unit)}${pct}</span></li>`;
  };
  return `
    <section class="sec">
      <h3>영양 성분</h3>
      <ul>
        ${row('열량', 'kcal', 'kcal')}
        ${row('단백질', 'protein_g', 'g', std.protein_g)}
        ${row('탄수화물', 'carb_g', 'g')}
        ${row('당류', 'sugar_g', 'g', std.sugar_g)}
        ${row('지방', 'fat_g', 'g')}
        ${row('포화지방', 'sat_fat_g', 'g', std.sat_fat_g)}
        ${row('트랜스지방', 'trans_fat_g', 'g')}
        ${row('나트륨', 'sodium_mg', 'mg', std.sodium_mg)}
        ${row('식이섬유', 'fiber_g', 'g')}
      </ul>
      <p>「모름」은 아직 값을 구하지 못했다는 뜻이며 0이 아닙니다.</p>
    </section>`;
}

function renderGuideBox() {
  return `
    <section class="sec"><details class="more">
      <summary>계산 방법</summary>
      <p>「1,000원에」는 1,000원어치에 든 단백질입니다. 8g 이상이면 A등급입니다.</p>
      <p>「100kcal에」는 100kcal에 든 단백질입니다. 12g 이상이면 A등급입니다.</p>
      <p>「품질 따진 단백질」은 원료 품질을 반영하고 나트륨, 당류, 포화지방, 튀김 조리만큼 줄인 뒤 식이섬유를 더한 값입니다. 25g 이상이면 A등급입니다.</p>
    </details></section>`;
}

function renderSource(p) {
  const url = safeUrl(p.source_url);
  return `
    <section class="sec">
      <h3>확인한 날</h3>
      <p>값과 영양 성분은 ${dateText(p.verified_at, true)}에 확인했습니다.${isOld(p) ? ` 확인한 지 석 달이 넘어 지금 값과 다를 수 있습니다.` : ''}${url ? '' : ' 출처는 포장지 촬영본입니다.'} 판정 기준 ${escapeHtml(String(p.rule_version || '').replace(/^v/, ''))}판.</p>
      <p class="links">${url ? `<a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">출처 원본 보기</a>` : ''}</p>
      <button class="btn" type="button" id="btn-open-report">오류 신고</button>
    </section>`;
}

function bindDetailEvents(p) {
  ['btn-open-report', 'btn-hold-report', 'btn-clean-report'].forEach(id => {
    const b = $(id);
    if (b) b.addEventListener('click', () => openReportSheet(p));
  });

  const tokens = (p.clean_report && p.clean_report.tokens) || [];
  $$('[data-token]').forEach(btn => btn.addEventListener('click', () => {
    const t = tokens[Number(btn.dataset.token)];
    const pop = $('ingredient-pop');
    if (!t || !pop) return;
    const dict = DICT_BY_NAME.get(t.name);
    // 판정에는 근거를 함께 보여준다. 근거가 없으면 없다고 말한다 — 이 서비스의 기본 규칙이다.
    const basis = dict && dict.basis ? `근거: ${plain(dict.basis)}` : '공적 기준으로 뒷받침되는 판정이 아닙니다(참고용 설명).';
    pop.textContent = `${TIER_NAMES[t.tier] || '일반'}: ${plain(t.name)}${dict ? ` (${plain(dict.title)})` : ''}
${dict ? plain(dict.desc) : '사전에 없는 일반 원재료입니다.'}
${basis}`;
    pop.hidden = false;
  }));
}

/* ───────────────────────── 담기와 비교 ───────────────────────── */

function toggleCompareItem(menuId) {
  const idx = state.compareList.indexOf(menuId);
  if (idx >= 0) state.compareList.splice(idx, 1);
  else if (state.compareList.length >= 3) {
    updateDetailTray('3개까지만 담습니다. 하나를 빼고 담아 주세요.');
    return;
  } else state.compareList.push(menuId);
  updateCompareDock();
  updateDetailTray();
}

/** 담은 것의 단백질과 값 합. 모르는 값은 더하지 않고 말한다. */
function trayTotals() {
  const items = state.compareList.map(id => findFull(id) || state.indexMap.get(id)).filter(Boolean);
  const unknownP = items.some(p => !known(p.protein_g, p.protein_g_status));
  const protein = Math.round(items.reduce((s, p) => s + (known(p.protein_g, p.protein_g_status) ? p.protein_g : 0), 0) * 10) / 10;
  const price = items.reduce((s, p) => s + (p.price_krw || 0), 0);
  const estimated = items.some(p => p.price_krw_status === 'estimated');
  return {
    protein: items.length ? `단백질 ${protein}g${unknownP ? ' (모르는 값 제외)' : ''}` : '담은 상품 없음',
    count: items.length ? `${items.length}개, ${num(price)}원${estimated ? ' (추정 포함)' : ''}` : '3개까지 담아 비교합니다.'
  };
}

function updateCompareDock() {
  const n = state.compareList.length;
  const t = trayTotals();
  $('compare-dock').hidden = !n;
  document.body.classList.toggle('has-tray', n > 0);
  $('compare-dock-protein').textContent = t.protein;
  $('compare-dock-count').textContent = t.count;
}

function updateDetailTray(message) {
  const p = state.activeProduct;
  $('detail-tray').hidden = !p;
  if (!p) return;
  const t = trayTotals();
  $('detail-tray-protein').textContent = t.protein;
  $('detail-tray-count').textContent = message || t.count;
  const on = state.compareList.includes(p.menu_id);
  $('btn-toggle-compare').textContent = on ? '빼기' : '담기';
  $('btn-toggle-compare').setAttribute('aria-pressed', String(on));
}

async function openCompareModal() {
  const full = await ensureFullData();
  const missing = !full.length;
  const items = state.compareList.map(id => findFull(id) || state.indexMap.get(id)).filter(Boolean);
  if (!items.length) return;

  const row = (label, cell) => `<tr><th scope="row">${label}</th>${items.map(m => `<td>${cell(m)}</td>`).join('')}</tr>`;
  const box = $('sheet-compare-content');
  box.innerHTML = `
    ${missing ? '<div class="state"><b>상세 정보를 받지 못했습니다</b><p>나트륨과 출처를 읽지 못했습니다.</p><button type="button" class="btn" data-retry>다시 시도</button></div>' : ''}
    <table class="compare-table">
      <thead><tr><th scope="col">항목</th>
        ${items.map(m => `<th scope="col"><button type="button" data-open="${escapeHtml(m.menu_id)}">${categoryArt(m.category)}<small>${escapeHtml(m.brand)}</small>${escapeHtml(m.name)}</button></th>`).join('')}
      </tr></thead>
      <tbody>
        ${row('등급', m => (m.grade_eligible === false ? '등급 보류' : `${m.grade}등급`))}
        ${row('값', m => `<b>${priceText(m)}</b>`)}
        ${row('단백질', m => `<b>${valueText(m.protein_g, m.protein_g_status, 'g')}</b>`)}
        ${row('1,000원에', m => (m.price_krw_status === 'unknown' || m.ppr == null ? '모름' : `${m.ppr}g`))}
        ${row('100kcal에', m => (m.cpd == null ? '모름' : cpdText(m).replace('100kcal에 ', '')))}
        ${row('품질 따진 단백질', m => (m.npi == null ? '모름' : `${m.npi}g`))}
        ${row('열량', m => valueText(m.kcal, m.kcal_status, 'kcal'))}
        ${row('나트륨', m => (missing ? '못 받음' : valueText(m.sodium_mg, m.sodium_mg_status, 'mg')))}
        ${row('확인한 날', m => dateText(m.verified_at, true))}
        ${row('출처', m => (missing ? '못 받음' : safeUrl(m.source_url) ? `<a href="${escapeHtml(safeUrl(m.source_url))}" target="_blank" rel="noopener noreferrer">원본</a>` : '촬영본'))}
      </tbody>
    </table>
    <button class="btn btn-wide" type="button" id="btn-clear-compare">모두 빼기</button>`;

  if (missing) box.querySelector('[data-retry]').addEventListener('click', openCompareModal);
  box.querySelectorAll('[data-open]').forEach(b => b.addEventListener('click', () => {
    $('sheet-compare').close();
    openDetailModal(state.indexMap.get(b.dataset.open) || { menu_id: b.dataset.open });
  }));
  $('btn-clear-compare').addEventListener('click', () => {
    state.compareList = [];
    updateCompareDock();
    $('sheet-compare').close();
  });

  openSheet('sheet-compare');
}

/* ───────────────────────── 스캔 ───────────────────────── */

function openScannerModal() {
  openSheet('sheet-scanner');
  const status = $('scanner-status');
  if (!scannerInstance || !scannerInstance.videoElement) {
    scannerInstance = new BarcodeScanner({
      videoElement: $('scanner-video'),
      onDetected: handleBarcodeScanned,
      onStatus: (msg) => announce(status, msg),
      onError: (err) => {
        console.warn('카메라 스캔 오류:', err);
        announce(status, '카메라를 쓸 수 없습니다. 아래에서 사진을 올리거나 상품 이름으로 찾아 주세요.');
      }
    });
  }
  scannerInstance.startCamera($('scanner-video'));
}

function closeScannerModal() {
  if (scannerInstance) scannerInstance.stopCamera();
  if ($('sheet-scanner').open) $('sheet-scanner').close();
}

async function handleBarcodeScanned(barcode) {
  closeScannerModal();
  await ensureFullData();
  const matched = lookupBarcode(barcode, state.products);
  if (matched) {
    openDetailModal(matched);
    return;
  }
  // 미등록 — 막다른 길이 아니라 제보 입구로 보낸다.
  openReportSheet(null, '', barcode);
}

/* ───────────────────────── 제보·신고 ───────────────────────── */

function openReportSheet(p, queryText = '', barcode = '') {
  if ($('sheet-detail').open) $('sheet-detail').close();
  const label = p
    ? `대상 상품: ${p.name} (${p.brand})`
    : (barcode ? `등록하지 않은 바코드 ${barcode}` : (queryText ? `검색어 「${queryText}」` : '등록하지 않은 상품'));
  $('report-target-name').textContent = label;
  $('sheet-report').dataset.menuId = p ? p.menu_id : '';
  $('sheet-report').dataset.barcode = barcode || '';
  $('report-form-status').textContent = API_BASE ? '' : '접수 창구를 준비 중입니다. 지금은 제출할 수 없습니다.';
  $('btn-submit-report').disabled = !API_BASE;
  openSheet('sheet-report');
}

async function submitReport() {
  const status = $('report-form-status');
  if (!API_BASE) {
    announce(status, '접수 창구를 준비 중입니다. 연결되면 이 화면에서 바로 접수합니다.');
    return;
  }
  const sheet = $('sheet-report');
  const payload = {
    menu_id: sheet.dataset.menuId || null,
    barcode: sheet.dataset.barcode || null,
    reason: $('report-reason').value,
    detail: $('report-detail').value
  };

  $('btn-submit-report').disabled = true;
  announce(status, '보내는 중입니다.');
  try {
    const res = await fetch(`${API_BASE}/api/report`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    if (!res.ok) throw new Error(`상태 ${res.status}`);
    announce(status, '접수했습니다. 공식 영양성분표를 다시 확인해 반영합니다.');
    setTimeout(() => sheet.close(), 1200);
  } catch (err) {
    console.warn('제보 전송 실패:', err);
    announce(status, '지금은 접수하지 못했습니다. 잠시 뒤 다시 시도해 주세요.');
  } finally {
    $('btn-submit-report').disabled = false;
  }
}

document.addEventListener('DOMContentLoaded', init);
