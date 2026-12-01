type MealType = "breakfast" | "lunch" | "dinner";
type View = "meals" | "preferences" | "settings";
interface Food {
  id: string;
  name: string;
  category: string;
  kind?: "group" | "dish" | "menu";
}
interface FoodGroup extends Food {
  description: string;
  examples: string;
  parentId: string | null;
}
interface Preference {
  food: Food;
  preference: "liked" | "disliked";
  reason: string | null;
  note: string | null;
  allergenIds: string[];
}
interface Recommendation {
  meal: MealType;
  menu: string;
  foodId: string;
  matchedFood: string;
  type: string;
  score: number;
  reason: string;
}
interface AllergyAdvice {
  selected: { id: string; name: string }[];
  notice: string;
  warnings: { meal: MealType; menu: string; allergens: string[] }[];
}
interface MealData {
  date: string;
  meals: Record<MealType, string[]>;
  mealStatus: Record<MealType, string>;
}
interface SyncInfo {
  checked_at?: string;
  updated_at?: string;
  error?: string;
  firstDate?: string;
  lastDate?: string;
  dates: string[];
}
interface Configuration {
  googleClientId: string;
  demoMode: boolean;
  aiEnabled: boolean;
  school: string;
}
interface User {
  id: string;
  nickname: string;
}
interface Settings {
  enabled: number | boolean;
  hour: number;
  minute: number;
}
interface GoogleApi {
  accounts: {
    id: {
      initialize(options: {
        client_id: string;
        callback(response: { credential: string }): void;
        auto_select: boolean;
      }): void;
      renderButton(
        element: HTMLElement,
        options: Record<string, unknown>,
      ): void;
      disableAutoSelect(): void;
    };
  };
}
declare global {
  interface Window {
    google?: GoogleApi;
  }
}

const labels: Record<MealType, string> = {
  breakfast: "조식",
  lunch: "중식",
  dinner: "석식",
};
const symbols: Record<MealType, string> = {
  breakfast: "☀",
  lunch: "◉",
  dinner: "☾",
};
const types: MealType[] = ["breakfast", "lunch", "dinner"];
const statuses: Record<string, string> = {
  available: "운영",
  closed: "휴무",
  unknown: "확인 중",
  not_registered: "미등록",
};
const categories: Record<string, string> = {
  staple: "주식",
  soup: "국 · 찌개",
  main: "메인 메뉴",
  side: "반찬",
  kimchi: "김치",
  dessert_drink: "후식 · 음료",
  unknown: "학교 식단 메뉴",
};
const reasons: Record<string, string> = {
  taste_texture: "맛 · 식감",
  allergy: "알레르기",
  other: "기타",
};
const titles: Record<View, string> = {
  meals: "식단 둘러보기",
  preferences: "내 음식 취향",
  settings: "알림 · 계정",
};
const $ = <T extends HTMLElement = HTMLElement>(selector: string) =>
  document.querySelector<T>(selector)!;
const escape = (value: unknown) =>
  String(value ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ]!,
  );
const today = () =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Seoul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
const dayDate = (day: string) => new Date(`${day}T12:00:00+09:00`);
const shiftDay = (day: string, count: number) => {
  const d = dayDate(day);
  d.setUTCDate(d.getUTCDate() + count);
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Seoul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(d);
};
const validDay = (day: string) =>
  /^\d{4}-\d{2}-\d{2}$/.test(day) &&
  Number.isFinite(dayDate(day).getTime()) &&
  shiftDay(day, 0) === day;
const longDate = (day: string) =>
  dayDate(day).toLocaleDateString("ko-KR", {
    timeZone: "Asia/Seoul",
    month: "long",
    day: "numeric",
    weekday: "long",
  });
const timeText = (value?: string) =>
  value
    ? new Date(value).toLocaleString("ko-KR", {
        timeZone: "Asia/Seoul",
        month: "numeric",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "저장된 공식 식단 자료";

const state: {
  config: Configuration;
  user: User | null;
  view: View;
  date: string;
  filter: MealType | "all";
  meals: MealData | null;
  preferences: Preference[];
  groups: FoodGroup[];
  recommendations: Recommendation[];
  excludedMenus: { meal: MealType; menu: string }[];
  recStatus: string;
  recError: string;
  mealError: string;
  loading: boolean;
  sync: SyncInfo;
  settings: Settings;
  allergens: { id: string; name: string }[];
  allergyIds: string[];
  allergyAdvice: AllergyAdvice | null;
} = {
  config: {
    googleClientId: "",
    demoMode: false,
    aiEnabled: false,
    school: "충남도립대학교",
  },
  user: null,
  view: "meals",
  date: today(),
  filter: "all",
  meals: null,
  preferences: [],
  groups: [],
  recommendations: [],
  excludedMenus: [],
  recStatus: "ok",
  recError: "",
  mealError: "",
  loading: true,
  sync: { dates: [] },
  settings: { enabled: 0, hour: 8, minute: 0 },
  allergens: [],
  allergyIds: [],
  allergyAdvice: null,
};
let searchQuery = "";
let dayRequest = 0,
  searchRequest = 0,
  replaceRequest = 0,
  toastTimer = 0,
  notifying = false;

class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}
async function api<T>(
  path: string,
  method = "GET",
  data?: unknown,
): Promise<T> {
  const response = await fetch(path, {
    method,
    credentials: "same-origin",
    headers: { "Content-Type": "application/json", "X-Campus-Client": "web" },
    body: data === undefined ? undefined : JSON.stringify(data),
    signal: AbortSignal.timeout(18000),
  });
  const result = (await response.json()) as {
    ok: boolean;
    data: T;
    error?: { message: string };
  };
  if (!response.ok || !result.ok) {
    if (response.status === 401 && state.user) {
      clearUser();
      void loadDay();
    }
    throw new ApiError(
      result.error?.message || "요청을 완료하지 못했어요.",
      response.status,
    );
  }
  return result.data;
}
function errorMessage(error: unknown) {
  return error instanceof Error
    ? error.name === "TimeoutError"
      ? "응답이 늦어지고 있어요. 잠시 후 다시 시도해 주세요."
      : error.message
    : "처리하지 못했어요. 다시 시도해 주세요.";
}
function toast(message: string) {
  clearTimeout(toastTimer);
  $("#toast").textContent = message;
  $("#toast").classList.add("visible");
  toastTimer = window.setTimeout(
    () => $("#toast").classList.remove("visible"),
    5000,
  );
}
function clearUser() {
  state.allergyIds = [];
  state.allergyAdvice = null;
  state.user = null;
  searchQuery = "";
  state.loading = false;
  state.preferences = [];
  state.recommendations = [];
  state.excludedMenus = [];
  state.recError = "";
  state.settings = { enabled: 0, hour: 8, minute: 0 };
  dayRequest++;
}
function modal(title: string, content: string) {
  const d = $<HTMLDialogElement>("#dialog");
  d.innerHTML = `<div class="dialog-head"><h2 id="dialog-title">${escape(title)}</h2><button class="close-button" data-action="close-dialog" aria-label="닫기">×</button></div>${content}`;
  if (!d.open) d.showModal();
}
const closeModal = () => $<HTMLDialogElement>("#dialog").close();
function accountBar() {
  $("#account-bar").innerHTML =
    `${state.config.demoMode ? '<span class="demo-badge">로컬 시연</span>' : ""}${state.user ? `<span class="avatar" aria-hidden="true">${escape(state.user.nickname.slice(0, 1))}</span><span>${escape(state.user.nickname)}</span><button class="button text small" data-action="logout">로그아웃</button>` : '<span class="muted">식단은 로그인 없이 볼 수 있어요</span><button class="button primary small" data-action="login">로그인</button>'}`;
}
const heading = (title: string, subtitle: string, actions = "") =>
  `<div class="page-heading"><div><p class="eyebrow">YOUR CAMPUS, YOUR TASTE</p><h1>${title}</h1><p class="subheading">${subtitle}</p></div>${actions ? `<div class="heading-actions">${actions}</div>` : ""}</div>`;
const authGate = () =>
  `<section class="empty-state wide-empty"><span class="empty-icon" aria-hidden="true">♡</span><h3>내 취향으로 시작하는 한 끼</h3><p>로그인하면 좋아하는 음식과 피하고 싶은 음식을 저장하고<br />나에게 맞는 추천을 받을 수 있어요.</p><button class="button primary" data-action="login">${state.config.demoMode ? "시연 계정으로 시작하기" : "Google로 로그인"}</button></section>`;
const bowl = `<svg class="hero-art" aria-hidden="true" viewBox="0 0 180 110"><ellipse cx="94" cy="94" rx="67" ry="8" fill="#d1ddc7"/><path d="M34 48h117c-3 31-24 48-58 48S39 78 34 48" fill="#fcfdf6"/><ellipse cx="92" cy="49" rx="59" ry="16" fill="#b8ca99"/><ellipse cx="92" cy="47" rx="48" ry="11" fill="#e3e9c7"/><path d="M48 46c5-19 22-18 25 1m1-3c3-23 21-25 28 1m-2 2c10-19 32-16 36 2" fill="#6e9263"/><circle cx="79" cy="44" r="8" fill="#dcb485"/><circle cx="101" cy="43" r="9" fill="#f5d28a"/><path d="m126 8-25 36m34-31-27 33" stroke="#43664b" stroke-width="4" stroke-linecap="round"/><path d="M58 16c-6 5 7 6 0 12m23-20c-6 5 7 6 0 12" stroke="#a4b789" stroke-width="2" fill="none" stroke-linecap="round"/></svg>`;

function allergyWarning(meal: MealType, menu: string) {
  const warning = state.allergyAdvice?.warnings.find(
    (w) => w.meal === meal && w.menu === menu,
  );
  return warning
    ? `<small class="allergy-menu-warning"><strong>⚠ 알레르기 주의</strong><br />${escape(warning.allergens.join(" · "))} 관련 식품이 포함될 수 있어요. 식당에 확인해 주세요.</small>`
    : "";
}
function allergyBanner() {
  const selected =
    state.allergyAdvice?.selected ??
    state.allergens.filter((a) => state.allergyIds.includes(a.id));
  if (!selected.length) return "";
  return `<section class="allergy-notice" aria-label="알레르기 주의 안내"><strong>⚠ 알레르기 주의 · ${escape(selected.map((a) => a.name).join(" · "))}</strong><p>${escape(state.allergyAdvice?.notice || "메뉴의 원재료 정보가 확인되지 않았어요. 알레르기 유발 식품이 포함될 수 있으니 먹기 전에 식당에 원재료와 조리 중 섞임 여부를 확인해 주세요. 주의 표시가 없거나 추천된 메뉴도 안전을 보장하지 않아요.")}</p><a href="#preferences">알레르기 항목 관리</a></section>`;
}
function allergyForm() {
  return `<section class="panel padded allergy-panel"><h2>알레르기 주의 항목</h2><p class="section-intro">알레르기가 있는 항목을 선택해 저장하세요. 같은 Google 계정으로 다른 PC에서도 불러올 수 있어요.</p><div class="allergy-notice"><strong>포함될 가능성을 알려드리는 참고 안내예요.</strong><p>메뉴 이름만 비교하므로 양념·육수·조리 중 섞임은 확인할 수 없어요. 표시가 없는 메뉴도 안전하다는 뜻은 아니며, 식사 전 식당에 확인해 주세요. 목록에 없는 알레르기도 식당에 직접 알려 주세요.</p></div><form id="allergy-form"><fieldset class="allergy-options"><legend>주의할 식품 (여러 개 선택 가능)</legend>${state.allergens.map((a) => `<label class="checkbox-label"><input type="checkbox" name="allergen" value="${escape(a.id)}" ${state.allergyIds.includes(a.id) ? "checked" : ""} />${escape(a.name)}</label>`).join("")}</fieldset><p class="auth-note">선택한 항목은 계정에 저장되어 주의 안내에 사용돼요. 선택을 해제한 뒤 저장하면 주의 목록에서 빠져요. 음식별 제외 기록은 별도로 유지됩니다.</p><p id="form-error" class="error-inline" role="alert"></p><button class="button primary" type="submit">알레르기 항목 저장</button><span class="allergy-saved">현재 저장된 항목 ${state.allergyIds.length}개</span></form></section>`;
}
function mealCard(type: MealType) {
  const status = state.meals?.mealStatus[type] || "not_registered";
  const menus = state.meals?.meals[type] || [];
  return `<article class="meal-card panel"><div class="meal-top"><div><h3><span class="meal-symbol" aria-hidden="true">${symbols[type]}</span>${labels[type]}</h3><span class="meal-label-en">${type.toUpperCase()}</span></div><span class="pill ${status === "available" ? "" : "gray"}">${statuses[status]}</span></div>${
    menus.length
      ? `<ul class="menu-list">${menus
          .map((menu) => {
            const recommendation = state.recommendations.find(
              (r) => r.meal === type && r.menu === menu,
            );
            const excluded = state.excludedMenus.some(
              (item) => item.meal === type && item.menu === menu,
            );
            const warning = allergyWarning(type, menu);
            return `<li class="${warning ? "allergy-caution " : ""}${excluded ? "excluded" : recommendation ? "recommended" : ""}"><span>${escape(menu)} ${excluded ? excludedBadge : ""}${warning}</span><button class="menu-heart" data-action="find-food" data-name="${escape(menu)}" aria-label="${escape(menu)} 취향 등록">${recommendation ? "♥" : "♡"}</button></li>`;
          })
          .join("")}</ul>`
      : `<p class="no-meal">${status === "closed" ? "이번 끼니는 쉬어가요.<br />다른 끼니를 확인해 주세요." : status === "unknown" ? "학교의 운영 정보를<br />확인하고 있어요." : "아직 식단이 등록되지 않았어요.<br />다른 날짜를 선택해 보세요."}</p>`
  }</article>`;
}
function recommendationPanel() {
  const recs = state.recommendations.filter(
    (r) => state.filter === "all" || r.meal === state.filter,
  );
  const liked = state.preferences.filter((p) => p.preference === "liked");
  let content = "";
  if (!state.user)
    content = `<div class="empty-state"><span class="empty-icon" aria-hidden="true">♡</span><h3>취향을 알려주세요</h3><p>좋아하는 음식을 고르면<br />내 취향에 맞는 학식을 찾아드려요.</p><button class="button primary full" data-action="login">${state.config.demoMode ? "시연 계정으로 시작" : "로그인하고 추천받기"}</button></div>`;
  else if (state.loading)
    content = '<p class="loading">추천을 확인하고 있어요…</p>';
  else if (state.recError)
    content = `<div class="empty-state"><h3>추천을 확인해 주세요</h3><p>${escape(state.recError)}</p><button class="button" data-action="refresh">다시 확인</button></div>`;
  else if (!liked.length)
    content =
      '<div class="empty-state"><span class="empty-icon" aria-hidden="true">✦</span><h3>좋아하는 음식이 있나요?</h3><p>음식을 한 개 이상 등록하면<br />오늘 식단과 비교해 추천해 드려요.</p><a class="button primary full" href="#preferences">내 취향 등록하기</a></div>';
  else if (!recs.length)
    content =
      '<div class="empty-state"><span class="empty-icon" aria-hidden="true">◌</span><h3>이번 끼니에는 추천이 없어요</h3><p>다른 날짜나 끼니를 살펴보세요.<br />전체 식단은 계속 볼 수 있어요.</p><a class="button soft" href="#preferences">취향 더 등록하기</a></div>';
  else
    content = recs
      .map(
        (r) =>
          `<article class="recommendation-card"><div class="rec-label"><span>${labels[r.meal]} · ${r.type === "similar" ? "AI 유사 추천" : r.type === "group" ? "분류 일치" : "취향 일치"}</span><span aria-hidden="true">✦</span></div><h3>${escape(r.menu)}</h3>${allergyWarning(r.meal, r.menu)}<p>${escape(r.reason)}</p><div class="rec-actions"><span class="rec-reason">♡ ${escape(r.matchedFood)}</span><button class="button small" data-action="dislike" data-id="${escape(r.foodId)}" data-name="${escape(r.menu)}">싫어요</button></div></article>`,
      )
      .join("");
  return `<aside class="recommendation-column"><section class="panel recommendation-panel"><div class="section-title"><h2>나를 위한 추천</h2><span class="rec-count">${recs.length}</span></div><p class="intro">내가 좋아하는 음식과 오늘의 식단을 비교해요.</p>${state.user && (!state.config.aiEnabled || state.recStatus === "fallback") ? `<div class="notice">${state.config.aiEnabled ? "AI 연결이 원활하지 않아 기본 비교 결과를 보여드려요." : "선택한 큰 분류와 음식 이름을 기준으로 추천해요."}</div>` : ""}${content}</section><section class="panel tips-panel"><strong>취향이 쌓이면, 선택이 쉬워져요</strong><p>좋아하는 음식은 추천의 기준으로,<br />싫어하는 음식은 제외 기준으로 사용해요.</p>${
    liked.length
      ? `<div class="preference-summary">${liked
          .slice(0, 5)
          .map((p) => `<span class="chip">${escape(p.food.name)}</span>`)
          .join("")}</div>`
      : ""
  }<a href="#preferences" class="button text small">내 취향 관리</a></section></aside>`;
}
function renderMeals() {
  const dateObj = dayDate(state.date);
  const weekday = Number(
    new Intl.DateTimeFormat("en-US", {
      timeZone: "Asia/Seoul",
      weekday: "short",
    }).format(dateObj) === "Sun"
      ? 0
      : dateObj.getUTCDay(),
  );
  const monday = shiftDay(state.date, -((weekday + 6) % 7));
  const weekDays = Array.from({ length: 7 }, (_, i) => shiftDay(monday, i));
  const available = state.meals
    ? types.filter((t) => state.meals!.mealStatus[t] === "available").length
    : 0;
  const latest = state.sync.lastDate;
  return `${heading("오늘은 어떤 한 끼를 드실래요?", "학교 식단을 한눈에 보고, 나에게 맞는 메뉴를 찾아보세요.", '<button class="button" data-action="refresh">↻ 새로고침</button><button class="button" data-action="print">식단 인쇄</button>')}
    <section class="hero"><div><span class="hero-label">A LITTLE TASTE OF YOUR DAY</span><h2>${state.user ? `${escape(state.user.nickname)}님, 맛있는 하루 보내세요.` : "좋아하는 메뉴가 있는 날, 오늘의 학식."}</h2><p>${state.preferences.filter((p) => p.preference === "liked").length ? "등록한 취향에 맞는 메뉴를 오른쪽 추천에서 확인하세요." : "음식 취향을 등록하고 나만의 한 끼를 발견해 보세요."}</p></div>${bowl}</section>
    ${state.config.demoMode ? '<div class="notice">로컬 시연 모드입니다. 별도 시연 계정과 DB를 사용하며, 식단은 표시된 날짜의 실제 학교 자료입니다.</div>' : ""}
    ${state.sync.error ? '<div class="notice">학교의 최신 식단을 확인하지 못해 저장된 자료를 표시하고 있어요. 날짜와 확인 시각을 확인해 주세요.</div>' : ""}
    ${allergyBanner()}<div class="dashboard-grid"><section aria-label="날짜별 학식"><div class="calendar-toolbar"><h2>${longDate(state.date)}</h2><div class="date-actions"><button class="icon-button" data-action="move-week" data-step="-7" aria-label="이전 주">‹</button><button class="button small" data-action="today">오늘</button><button class="icon-button" data-action="move-week" data-step="7" aria-label="다음 주">›</button><input id="date-picker" type="date" aria-label="식단 날짜" value="${state.date}" min="2000-01-01" max="2100-12-31" /></div></div>
    <div class="week-strip" role="group" aria-label="이번 주 날짜">${weekDays.map((day, i) => `<button class="day ${day === state.date ? "selected" : ""} ${i > 4 ? "weekend" : ""}" data-action="date" data-date="${day}" aria-pressed="${day === state.date}" aria-label="${longDate(day)} 식단"><span>${["월", "화", "수", "목", "금", "토", "일"][i]}</span><strong>${Number(day.slice(-2))}</strong><small>${day === today() ? "TODAY" : state.sync.dates.includes(day) ? "식단 있음" : ""}</small></button>`).join("")}</div>
    <div class="filters" role="group" aria-label="끼니 선택">${(["all", ...types] as const).map((type) => `<button class="filter ${state.filter === type ? "active" : ""}" aria-pressed="${state.filter === type}" data-action="filter" data-filter="${type}">${type === "all" ? "전체" : labels[type]}</button>`).join("")}<span class="count">${available}개 끼니 운영</span></div>
    ${state.mealError ? `<div class="error-panel">${escape(state.mealError)} <button class="button" data-action="refresh">다시 시도</button></div>` : state.loading ? '<div class="skeleton" aria-label="식단 불러오는 중"></div>' : `${!available && latest && latest !== state.date ? `<div class="notice">선택한 날짜에 공개된 식단이 없어요.<button class="button small" data-action="date" data-date="${latest}">최근 식단 (${latest.slice(5)})</button></div>` : ""}<div class="meal-grid ${state.filter !== "all" ? "single" : ""}">${(state.filter === "all" ? types : [state.filter]).map(mealCard).join("")}</div>`}
    <div class="source-info"><span class="source-dot"></span><div>출처 · <a href="https://www.cnsu.ac.kr/univ/unilife/facilities/menu.do" target="_blank" rel="noopener noreferrer">충남도립대학교 공식 식단</a><br />${escape(timeText(state.sync.checked_at))}${state.sync.checked_at ? " 확인 · 15분마다 갱신" : " · 과거 공개 자료"}<br />학교 사정에 따라 메뉴가 달라질 수 있습니다.</div></div></section>${recommendationPanel()}</div>`;
}

const excludedBadge =
  '<span class="excluded-badge"><span aria-hidden="true">⊘</span> 제외됨</span>';

function preferenceList(kind: "liked" | "disliked") {
  const entries = state.preferences.filter((p) => p.preference === kind);
  return `<section class="preference-section"><h3>${kind === "liked" ? "♡ 좋아하는 음식" : "제외할 음식"} <span class="rec-count">${entries.length}</span></h3>${entries.length ? entries.map((p) => `<div class="preference-row ${kind === "disliked" ? "excluded" : ""}"><div><span class="food-name">${escape(p.food.name)}</span>${kind === "disliked" ? excludedBadge : ""}<small class="food-category">${kind === "liked" ? (p.food.kind === "group" ? "큰 분류 · 관련 메뉴를 함께 추천" : "구체적인 음식 · 이름으로 비교") : `${escape(reasons[p.reason || ""] || "기타")}${p.note ? ` · ${escape(p.note)}` : ""}`}</small></div><div class="row-actions"><button data-action="${kind === "liked" ? "replace" : "dislike"}" data-id="${escape(p.food.id)}" data-name="${escape(p.food.name)}">수정</button><button data-action="remove" data-id="${escape(p.food.id)}" data-name="${escape(p.food.name)}">삭제</button></div></div>`).join("") : `<p class="section-intro">${kind === "liked" ? "좋아하는 음식을 찾아 등록해 주세요." : "제외할 음식이 아직 없어요."}</p>`}</section>`;
}
function renderPreferences() {
  return `${heading("크게 골라도, 자세히 골라도 좋아요", "고기·채소 같은 큰 분류와 불고기·해물파전 같은 음식 이름을 함께 등록하세요.")}${
    !state.user
      ? authGate()
      : `${allergyForm()}<div class="preferences-layout"><div class="preference-picker"><section class="panel padded"><div class="section-title"><h2>큰 분류로 고르기</h2><span class="choice-hint">여러 개 선택 가능</span></div><p class="section-intro">고기는 육류와 조류를 모두 포함해요. 원하는 종류만 따로 골라도 좋아요.</p><div class="food-group-grid">${state.groups
          .map((group) => {
            const pref = state.preferences.find((p) => p.food.id === group.id);
            return `<div class="food-group ${pref?.preference === "liked" ? "selected" : pref?.preference === "disliked" ? "excluded" : ""}"><button class="group-select" data-action="toggle-group" data-id="${escape(group.id)}" data-name="${escape(group.name)}" aria-pressed="${pref?.preference === "liked"}" aria-label="${escape(group.name)} 선호"><span class="group-heading"><strong>${escape(group.name)}</strong>${pref?.preference === "disliked" ? excludedBadge : `<span class="group-check" aria-hidden="true">${pref?.preference === "liked" ? "✓" : "+"}</span>`}</span><span class="group-description">${escape(group.description)}</span></button><div class="group-bottom"><small>${pref?.preference === "disliked" ? "추천에서 제외 중" : escape(group.examples)}</small><button class="group-exclude" data-action="dislike" data-id="${escape(group.id)}" data-name="${escape(group.name)}" aria-label="${escape(group.name)} ${pref?.preference === "disliked" ? "제외 사유 수정" : "제외"}">${pref?.preference === "disliked" ? "사유 수정" : "제외"}</button></div></div>`;
          })
          .join(
            "",
          )}</div></section><section class="panel padded"><h2>음식 이름으로 자세히 고르기</h2><p class="section-intro">먹고 싶은 음식을 검색하세요. 목록에 없어도 직접 등록할 수 있어요.</p><label class="search-box"><span aria-hidden="true">⌕</span><input type="search" id="food-search" placeholder="예: 불고기, 해물파전, 닭갈비" aria-label="음식 검색" value="${escape(searchQuery)}" autocomplete="off" maxlength="40" /></label><div id="food-results" class="search-results" aria-live="polite"><p class="loading">음식을 불러오는 중…</p></div></section></div><section class="panel padded saved-preferences"><h2>내가 고른 취향</h2><p class="section-intro">선택한 분류와 음식이 함께 추천에 반영돼요.</p>${preferenceList("liked")}${preferenceList("disliked")}<div class="tips-panel panel"><strong>좋아하는 범위 안에서도 골라 먹어요</strong><p>고기를 좋아하고 조류 고기를 제외하면 닭·오리 메뉴는 추천하지 않아요. 분류와 음식이 겹치면 제외 설정을 우선해요.</p><p>큰 분류는 메뉴 이름을 기준으로 비교해요. 재료·채식·알레르기 여부를 보증하지 않으며 전체 식단은 그대로 보여드려요.</p></div></section></div>`
  }`;
}
function renderSettings() {
  const permission =
    "Notification" in window
      ? {
          default: "허용 전",
          granted: "허용됨",
          denied: "브라우저에서 차단됨",
        }[Notification.permission]
      : "미지원";
  return `${heading("편하게 만나는 나의 학식", "계정과 알림을 관리하고 원하는 시간에 추천을 확인하세요.")}${!state.user ? authGate() : `<div class="settings-layout"><section class="panel padded"><h2>학식 알림</h2><p class="section-intro">한국 시간 기준으로 추천이 있는 날 알려드려요.</p><form id="notification-form"><div class="setting-field"><label class="checkbox-label"><input type="checkbox" name="enabled" ${state.settings.enabled ? "checked" : ""} />추천 알림 받기</label></div><div class="setting-field"><label for="notification-time">알림 시간</label><input type="time" id="notification-time" name="time" value="${String(state.settings.hour).padStart(2, "0")}:${String(state.settings.minute).padStart(2, "0")}" required /><p>이 웹사이트를 열어 둔 PC에서 작동해요. 설정 시각부터 15분 이내에 추천을 확인하며 하루 한 번 알려드려요.</p></div><div class="settings-actions"><button class="button primary" type="submit">설정 저장</button><button class="button" type="button" data-action="test-notification">알림 미리보기</button></div></form><div class="setting-field"><label>PC 알림 권한 · ${permission}</label><p>알림 권한을 허용하면 화면 밖에서도 PC 알림을 볼 수 있어요. 차단한 경우 브라우저 주소창의 사이트 설정에서 바꿀 수 있어요.</p><button class="button" data-action="notification-permission">PC 알림 허용</button></div><div id="notification-preview" aria-live="polite"></div></section><section class="panel padded"><h2>내 계정</h2><div class="account-card"><span class="avatar">${escape(state.user.nickname.slice(0, 1))}</span><div><strong>${escape(state.user.nickname)}</strong><p>${state.config.demoMode ? "로컬 시연 계정 · 실제 Google 계정이 아닙니다" : "Google로 로그인한 계정"}</p></div></div><p class="section-intro">취향과 알림 설정은 회원별로 저장됩니다. 로그아웃하면 이 PC에서의 로그인 상태가 해제됩니다.</p><div class="status-list"><div><span>좋아하는 음식</span><strong>${state.preferences.filter((p) => p.preference === "liked").length}개</strong></div><div><span>제외할 음식</span><strong>${state.preferences.filter((p) => p.preference === "disliked").length}개</strong></div><div><span>추천 방식</span><strong>${state.config.aiEnabled ? "기본 비교 + AI 유사 추천" : "큰 분류 + 음식 이름 비교"}</strong></div><div><span>학교 식단 확인</span><strong>${escape(timeText(state.sync.checked_at))}</strong></div></div><div class="setting-field"><button class="button danger" data-action="logout">로그아웃</button></div>${state.config.demoMode ? '<p class="auth-note">로그아웃 후 시연을 다시 시작하면 새 계정으로 시작합니다. 현재 계정은 새로고침과 서버 재시작 후에도 유지됩니다.</p>' : ""}</section></div>`}`;
}
function render() {
  accountBar();
  $("#page-title").textContent = titles[state.view];
  document.querySelectorAll<HTMLAnchorElement>("[data-nav]").forEach((el) => {
    const active = el.dataset.nav === state.view;
    el.classList.toggle("active", active);
    if (active) el.setAttribute("aria-current", "page");
    else el.removeAttribute("aria-current");
  });
  $("#content").innerHTML =
    state.view === "meals"
      ? renderMeals()
      : state.view === "preferences"
        ? renderPreferences()
        : renderSettings();
  if (state.view === "preferences" && state.user) void searchFoods(searchQuery);
}
async function loadPersonal() {
  if (!state.user) return;
  const userId = state.user.id;
  const [prefs, settings, allergens, groups, allergies] = await Promise.all([
    api<Preference[]>("/preferences"),
    api<Settings>("/notifications"),
    api<{ id: string; name: string }[]>("/allergens"),
    api<FoodGroup[]>("/food-groups"),
    api<{ allergenIds: string[] }>("/allergies"),
  ]);
  if (state.user?.id !== userId) return;
  state.preferences = prefs;
  state.settings = settings;
  state.allergens = allergens;
  state.allergyIds = allergies.allergenIds;
  state.groups = groups;
}
async function loadDay() {
  state.allergyAdvice = null;
  const request = ++dayRequest,
    date = state.date,
    userId = state.user?.id;
  state.loading = true;
  state.mealError = "";
  state.recError = "";
  state.recommendations = [];
  state.excludedMenus = [];
  render();
  const result = await Promise.allSettled([
    api<MealData>(`/meals?date=${date}`),
    state.user
      ? api<{
          status: string;
          recommendations: Recommendation[];
          excludedMenus: { meal: MealType; menu: string }[];
          allergyAdvice: AllergyAdvice;
        }>(`/recommendations?date=${date}`)
      : Promise.resolve(null),
    state.user
      ? api<AllergyAdvice>(`/allergy-advice?date=${date}`)
      : Promise.resolve(null),
  ]);
  if (
    request !== dayRequest ||
    date !== state.date ||
    state.user?.id !== userId
  )
    return;
  state.loading = false;
  if (result[0].status === "fulfilled") state.meals = result[0].value;
  else {
    state.meals = null;
    state.mealError = errorMessage(result[0].reason);
  }
  if (result[1].status === "fulfilled" && result[1].value) {
    state.recommendations = result[1].value.recommendations;
    state.excludedMenus = result[1].value.excludedMenus ?? [];
    state.recStatus = result[1].value.status;
  } else if (result[1].status === "rejected")
    state.recError = errorMessage(result[1].reason);
  if (result[2].status === "fulfilled" && result[2].value) {
    state.allergyAdvice = result[2].value;
    state.allergyIds = result[2].value.selected.map((a) => a.id);
  }
  render();
}
async function searchFoods(
  query: string,
  target = "food-results",
  replacing = false,
) {
  const request = replacing ? ++replaceRequest : ++searchRequest;
  const userId = state.user?.id;
  try {
    const foods = await api<Food[]>(`/foods?q=${encodeURIComponent(query)}`);
    if (
      userId !== state.user?.id ||
      request !== (replacing ? replaceRequest : searchRequest)
    )
      return;
    const host = document.getElementById(target);
    if (!host) return;
    const exact = foods.some(
      (food) =>
        food.name.replace(/\s+/g, "").toLowerCase() ===
        query.trim().replace(/\s+/g, "").toLowerCase(),
    );
    const direct =
      query.trim().length >= 2 && !exact
        ? `<div class="direct-choice"><div><strong>‘${escape(query.trim())}’</strong><p>이 이름 그대로 취향에 등록할 수 있어요.</p></div><button class="button soft" data-action="${replacing ? "create-replace" : "create-like"}" data-name="${escape(query.trim())}">${replacing ? "이 음식으로 변경" : "직접 등록"}</button></div>`
        : "";
    host.innerHTML =
      direct +
      (foods.length
        ? foods
            .map((food) => {
              const pref = state.preferences.find((p) => p.food.id === food.id);
              return `<div class="food-row ${pref?.preference === "disliked" ? "excluded" : ""}"><div><span class="food-name">${escape(food.name)}</span>${pref?.preference === "disliked" ? excludedBadge : ""}<small class="food-category">${food.kind === "group" ? "큰 분류" : food.kind === "dish" ? "음식 이름으로 선택" : categories[food.category] || "학교 식단 메뉴"}${pref ? ` · ${pref.preference === "liked" ? "선호 등록됨" : "제외 등록됨"}` : ""}</small></div><div class="food-buttons">${replacing ? `<button class="button small" data-action="replace-select" data-id="${escape(food.id)}">선택</button>` : `<button class="button small ${pref?.preference === "liked" ? "soft" : ""}" data-action="like" data-id="${escape(food.id)}" data-name="${escape(food.name)}" ${pref?.preference === "liked" ? "disabled" : ""}>♡ 좋아요</button><button class="button small ${pref?.preference === "disliked" ? "excluded-action" : ""}" data-action="dislike" data-id="${escape(food.id)}" data-name="${escape(food.name)}" aria-label="${escape(food.name)} ${pref?.preference === "disliked" ? "제외 사유 수정" : "제외"}">${pref?.preference === "disliked" ? "사유 수정" : "제외"}</button>`}</div></div>`;
            })
            .join("")
        : direct
          ? ""
          : '<div class="empty-state"><p>음식 이름을 두 글자 이상 입력해 주세요.</p></div>');
  } catch (error) {
    const host = document.getElementById(target);
    if (host && request === (replacing ? replaceRequest : searchRequest))
      host.innerHTML = `<p class="error-inline">${escape(errorMessage(error))}</p>`;
  }
}

async function loginDialog() {
  modal(
    "나의 학식 시작하기",
    `<p class="dialog-copy">취향을 저장하고 나에게 맞는 추천을 받아보세요.</p>${state.config.googleClientId ? '<div id="google-signin"><span class="muted">구글 로그인 준비 중…</span></div>' : '<p class="auth-note">Google 로그인은 아직 연결 전이에요.</p>'}${state.config.demoMode ? '<div class="divider">로컬 기능 시연</div><button class="button primary full" data-action="demo-login">시연 계정으로 시작하기</button><p class="auth-note">실제 Google 계정 대신 별도 시연 계정을 만듭니다. 취향 저장과 추천·싫어요는 실제 DB에 연결됩니다. AI 응답을 가짜로 생성하지 않습니다.</p>' : ""}<p id="auth-error" class="error-inline" role="alert"></p>`,
  );
  if (!state.config.googleClientId) return;
  try {
    if (!window.google)
      await new Promise<void>((resolve, reject) => {
        let script = document.querySelector<HTMLScriptElement>(
          "script[data-google]",
        );
        if (script) script.remove();
        script = document.createElement("script");
        script.dataset.google = "true";
        script.src = "https://accounts.google.com/gsi/client";
        script.async = true;
        const timer = setTimeout(() => {
          script?.remove();
          reject(
            new Error("구글 로그인 연결이 늦어지고 있어요. 다시 열어주세요."),
          );
        }, 12000);
        script.onload = () => {
          clearTimeout(timer);
          resolve();
        };
        script.onerror = () => {
          clearTimeout(timer);
          script?.remove();
          reject(new Error("구글 로그인 화면을 불러오지 못했어요."));
        };
        document.head.append(script);
      });
    const target = document.getElementById("google-signin");
    if (!target || !window.google) return;
    target.textContent = "";
    window.google.accounts.id.initialize({
      client_id: state.config.googleClientId,
      auto_select: false,
      callback: (response) => void completeGoogle(response.credential),
    });
    window.google.accounts.id.renderButton(target, {
      theme: "outline",
      size: "large",
      width: 360,
      locale: "ko",
      text: "continue_with",
    });
  } catch (error) {
    const el = document.getElementById("auth-error");
    if (el) el.textContent = errorMessage(error);
  }
}
async function signedIn(user: User) {
  state.user = user;
  closeModal();
  await loadPersonal();
  await loadDay();
  toast("취향을 등록하고 나만의 추천을 받아보세요.");
}
async function completeGoogle(idToken: string) {
  try {
    const session = await api<{ user: User }>("/auth/google", "POST", {
      idToken,
    });
    await signedIn(session.user);
  } catch (error) {
    const el = document.getElementById("auth-error");
    if (el) el.textContent = errorMessage(error);
    else toast(errorMessage(error));
  }
}
function dislikeDialog(id: string, name: string) {
  const old = state.preferences.find(
    (p) => p.food.id === id && p.preference === "disliked",
  );
  modal(
    "추천에서 제외하기",
    `<p class="dialog-copy"><strong>${escape(name)}</strong>을(를) 추천에서 제외할게요. 이유를 선택해 주세요.</p><form id="dislike-form" data-id="${escape(id)}"><label for="dislike-reason">이유</label><select id="dislike-reason" name="reason"><option value="taste_texture" ${old?.reason === "taste_texture" ? "selected" : ""}>맛 · 식감이 취향에 맞지 않아요</option><option value="other" ${old?.reason === "other" ? "selected" : ""}>기타</option>${state.allergens.length ? `<option value="allergy" ${old?.reason === "allergy" ? "selected" : ""}>알레르기</option>` : ""}</select><div id="allergen-fields" class="${old?.reason === "allergy" ? "" : "hidden"}"><label>성분 선택</label>${state.allergens.map((a) => `<label class="checkbox-label"><input type="checkbox" name="allergen" value="${escape(a.id)}" ${old?.allergenIds.includes(a.id) ? "checked" : ""} />${escape(a.name)}</label>`).join("")}<p class="auth-note">선택한 성분은 내 알레르기 주의 목록에도 추가돼요. 관련 식품이 포함될 수 있으니 식사 전 식당에 확인해 주세요. 음식 제외를 삭제해도 주의 목록은 유지되며, 내 음식 취향에서 따로 변경할 수 있어요.</p></div><label for="dislike-note">메모 (선택)</label><textarea id="dislike-note" name="note" rows="3" maxlength="300" placeholder="다음에도 기억할 내용을 적어주세요">${escape(old?.note || "")}</textarea><p id="form-error" class="error-inline" role="alert"></p><div class="actions"><button type="button" class="button" data-action="close-dialog">취소</button><button class="button primary" type="submit">제외하기</button></div></form>`,
  );
}
let replaceId = "";
function replaceDialog(id: string, name: string) {
  replaceId = id;
  modal(
    "좋아하는 음식 변경",
    `<p class="dialog-copy">${escape(name)} 대신 등록할 음식을 선택하세요.</p><label class="search-box"><input type="search" id="replace-search" placeholder="새 음식 검색" aria-label="변경할 음식 검색" /></label><div id="replace-results" class="replace-results"></div>`,
  );
  void searchFoods("", "replace-results", true);
}
async function refreshAfterPreference() {
  await loadPersonal();
  await loadDay();
}

async function handleAction(button: HTMLButtonElement) {
  const { action, id = "", name = "" } = button.dataset;
  if (button.disabled) return;
  const guarded = [
    "like",
    "dislike",
    "replace",
    "remove",
    "replace-select",
    "toggle-group",
    "create-like",
    "create-replace",
  ].includes(action || "");
  if (guarded && !state.user) {
    await loginDialog();
    return;
  }
  button.disabled = true;
  try {
    switch (action) {
      case "close-dialog":
        closeModal();
        break;
      case "login":
        await loginDialog();
        break;
      case "demo-login": {
        const session = await api<{ user: User }>("/auth/demo", "POST", {});
        await signedIn(session.user);
        break;
      }
      case "logout":
        await api("/auth/logout", "POST", {});
        window.google?.accounts.id.disableAutoSelect();
        clearUser();
        await loadDay();
        toast("로그아웃했어요.");
        break;
      case "date":
        if (button.dataset.date && validDay(button.dataset.date)) {
          state.date = button.dataset.date;
          state.view = "meals";
          location.hash = "meals";
          await loadDay();
        }
        break;
      case "today":
        state.date = today();
        await loadDay();
        break;
      case "move-week":
        state.date = shiftDay(state.date, Number(button.dataset.step));
        await loadDay();
        break;
      case "filter":
        state.filter = button.dataset.filter as MealType | "all";
        render();
        break;
      case "refresh":
        state.sync = await api<SyncInfo>("/sync");
        await loadPersonal();
        await loadDay();
        toast("저장된 최신 식단과 취향을 다시 불러왔어요.");
        break;
      case "print":
        window.print();
        break;
      case "find-food": {
        if (!state.user) {
          await loginDialog();
          break;
        }
        searchQuery = name;
        state.view = "preferences";
        location.hash = "preferences";
        render();
        const input = $<HTMLInputElement>("#food-search");
        input.value = name;
        input.focus();
        await searchFoods(name);
        break;
      }
      case "toggle-group": {
        const selected = state.preferences.some(
          (pref) => pref.food.id === id && pref.preference === "liked",
        );
        if (selected)
          await api(`/preferences/${encodeURIComponent(id)}`, "DELETE");
        else
          await api("/preferences", "PUT", { foodId: id, preference: "liked" });
        await refreshAfterPreference();
        toast(
          `${name} ${selected ? "선택을 해제했어요." : "분류를 좋아하는 취향에 추가했어요."}`,
        );
        break;
      }
      case "create-like":
      case "create-replace": {
        const food = await api<Food>("/foods", "POST", { name });
        if (action === "create-replace") {
          await api("/preferences/replace", "PUT", {
            previousFoodId: replaceId,
            foodId: food.id,
          });
          closeModal();
        } else
          await api("/preferences", "PUT", {
            foodId: food.id,
            preference: "liked",
          });
        await refreshAfterPreference();
        toast(`${food.name} 취향을 저장했어요.`);
        break;
      }
      case "like":
        await api("/preferences", "PUT", { foodId: id, preference: "liked" });
        await refreshAfterPreference();
        toast(`좋아하는 음식에 ${name} 추가했어요.`);
        break;
      case "dislike":
        dislikeDialog(id, name);
        break;
      case "remove":
        await api(`/preferences/${encodeURIComponent(id)}`, "DELETE");
        await refreshAfterPreference();
        toast(`${name} 취향을 삭제했어요.`);
        break;
      case "replace":
        replaceDialog(id, name);
        break;
      case "replace-select":
        await api("/preferences/replace", "PUT", {
          previousFoodId: replaceId,
          foodId: id,
        });
        closeModal();
        await refreshAfterPreference();
        toast("좋아하는 음식을 변경했어요.");
        break;
      case "notification-permission": {
        if (!("Notification" in window))
          throw new Error("이 브라우저는 PC 알림을 지원하지 않아요.");
        const permission = await Notification.requestPermission();
        render();
        toast(
          permission === "granted"
            ? "PC 알림을 허용했어요."
            : "PC 알림을 허용하지 않았어요. 사이트 안에서는 추천을 볼 수 있어요.",
        );
        break;
      }
      case "test-notification":
        await previewNotification();
        break;
    }
  } catch (error) {
    const el = document.getElementById("auth-error");
    if (action === "demo-login" && el) el.textContent = errorMessage(error);
    else toast(errorMessage(error));
  } finally {
    button.disabled = false;
  }
}
async function previewNotification() {
  const result = await api<{
    recommendations: Recommendation[];
    allergyAdvice: AllergyAdvice;
  }>(`/recommendations?date=${state.date}`);
  const rec = result.recommendations[0];
  const baseMessage = rec
    ? `${longDate(state.date)} ${labels[rec.meal]}, 추천 메뉴는 ${rec.menu}입니다.`
    : "선택한 날짜에 추천이 없어요. 취향을 등록하고 식단 날짜를 확인해 주세요.";
  const message =
    baseMessage +
    (result.allergyAdvice?.selected.length
      ? " 알레르기 유발 식품이 포함될 수 있으니 식사 전 식당에 확인해 주세요."
      : "");
  const host = document.getElementById("notification-preview");
  if (host)
    host.innerHTML = `<div class="tips-panel panel"><strong>${rec ? "학식 추천 알림 미리보기" : "추천 알림 대기 중"}</strong><p>${escape(message)}</p><button class="button small" data-action="date" data-date="${state.date}">해당 날짜 식단 보기</button></div>`;
  toast(message);
  if (rec && "Notification" in window && Notification.permission === "granted")
    showDesktop(message, state.date, "campus-preview");
}
function showDesktop(message: string, date: string, tag: string) {
  const notification = new Notification("오늘의 학식", {
    body: message,
    icon: "/icon.svg",
    tag,
  });
  notification.onclick = () => {
    window.focus();
    state.date = date;
    state.view = "meals";
    location.hash = "meals";
    void loadDay();
    notification.close();
  };
}
async function checkNotification() {
  if (notifying || !state.user || !state.settings.enabled) return;
  const pieces = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Seoul",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  })
    .format(new Date())
    .split(":")
    .map(Number);
  const elapsed =
    pieces[0] * 60 +
    pieces[1] -
    state.settings.hour * 60 -
    state.settings.minute;
  if (elapsed < 0 || elapsed >= 15) return;
  const date = today(),
    userId = state.user.id,
    key = `campus-notified:${userId}:${date}`;
  try {
    if (localStorage.getItem(key)) return;
  } catch {
    /* Private browsing may disable storage. */
  }
  notifying = true;
  try {
    const result = await api<{
      recommendations: Recommendation[];
      allergyAdvice: AllergyAdvice;
    }>(`/recommendations?date=${date}`);
    if (!result.recommendations.length || state.user?.id !== userId) return;
    const rec = result.recommendations[0],
      message = `${labels[rec.meal]}에 ${rec.menu}이(가) 있어요. 내 취향 추천을 확인하세요.${result.allergyAdvice?.selected.length ? " 알레르기 유발 식품 포함 가능성은 식당에 확인해 주세요." : ""}`;
    toast(message);
    if ("Notification" in window && Notification.permission === "granted")
      showDesktop(message, date, key);
    try {
      localStorage.setItem(key, "1");
    } catch {
      state.settings.enabled = 0;
    }
  } catch {
    /* The next minute retries a temporary connection failure. */
  } finally {
    notifying = false;
  }
}
document.addEventListener("click", (event) => {
  const button = (event.target as Element).closest<HTMLButtonElement>(
    "button[data-action]",
  );
  if (button) void handleAction(button);
});
document.addEventListener("change", (event) => {
  const el = event.target as HTMLInputElement;
  if (el.id === "date-picker" && validDay(el.value)) {
    state.date = el.value;
    void loadDay();
  }
  if (el.id === "dislike-reason")
    $("#allergen-fields").classList.toggle("hidden", el.value !== "allergy");
});
let searchTimer = 0;
document.addEventListener("input", (event) => {
  const el = event.target as HTMLInputElement;
  if (el.id === "food-search" || el.id === "replace-search") {
    clearTimeout(searchTimer);
    const replacing = el.id === "replace-search";
    if (!replacing) searchQuery = el.value;
    searchTimer = window.setTimeout(
      () =>
        void searchFoods(
          el.value,
          replacing ? "replace-results" : "food-results",
          replacing,
        ),
      220,
    );
  }
});
document.addEventListener("submit", (event) => {
  const form = event.target as HTMLFormElement;
  if (!["dislike-form", "notification-form", "allergy-form"].includes(form.id))
    return;
  event.preventDefault();
  const submit = form.querySelector<HTMLButtonElement>(
    'button[type="submit"]',
  )!;
  if (submit.disabled) return;
  submit.disabled = true;
  void (async () => {
    try {
      const data = new FormData(form);
      if (form.id === "allergy-form") {
        await api("/allergies", "PUT", {
          allergenIds: data.getAll("allergen").map(String),
        });
        await refreshAfterPreference();
        toast(
          "알레르기 주의 항목을 저장했어요. 식사 전 식당에 꼭 확인해 주세요.",
        );
      } else if (form.id === "dislike-form") {
        const reason = String(data.get("reason")),
          allergenIds = data.getAll("allergen").map(String);
        if (reason === "allergy" && !allergenIds.length)
          throw new Error("알레르기 성분을 하나 이상 선택해 주세요.");
        await api("/preferences", "PUT", {
          foodId: form.dataset.id,
          preference: "disliked",
          reason,
          note: String(data.get("note") || ""),
          ...(reason === "allergy" ? { allergenIds } : {}),
        });
        closeModal();
        await refreshAfterPreference();
        toast("비선호로 저장했어요. 추천 목록에 바로 반영했어요.");
      } else {
        const [hour, minute] = String(data.get("time")).split(":").map(Number);
        state.settings = await api<Settings>("/notifications", "PUT", {
          enabled: data.has("enabled"),
          hour,
          minute,
        });
        render();
        toast("알림 설정을 저장했어요.");
        void checkNotification();
      }
    } catch (error) {
      const el = form.querySelector<HTMLElement>("#form-error");
      if (el) el.textContent = errorMessage(error);
      else toast(errorMessage(error));
    } finally {
      submit.disabled = false;
    }
  })();
});
function readView() {
  const hash = location.hash.slice(1);
  state.view = (
    ["meals", "preferences", "settings"].includes(hash) ? hash : "meals"
  ) as View;
}
window.addEventListener("hashchange", () => {
  readView();
  render();
});
async function boot() {
  try {
    state.config = await api<Configuration>("/config");
    state.sync = await api<SyncInfo>("/sync");
    try {
      state.user = await api<User>("/me");
    } catch (error) {
      if (!(error instanceof ApiError && error.status === 401)) throw error;
    }
    if (
      state.config.demoMode &&
      !state.sync.dates.includes(state.date) &&
      state.sync.lastDate
    )
      state.date = state.sync.lastDate;
    readView();
    await loadPersonal();
    await loadDay();
    setInterval(() => void checkNotification(), 60000);
  } catch (error) {
    $("#content").innerHTML =
      `<div class="error-panel"><h2>화면을 불러오지 못했어요</h2><p>${escape(errorMessage(error))}</p><p>서버 실행 상태를 확인한 뒤 브라우저를 새로고침해 주세요.</p></div>`;
  }
}
void boot();
export {};
