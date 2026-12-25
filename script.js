import {
  initNamePools,
  resetAuditionRoom,
  bindAuditionEvents
} from "./audition.js?v=47";
import {
  renderRoster,
  bindRosterEvents,
  openOfferModal
} from "./roster.js?v=47";
import { handleEndTurn } from "./turn.js?v=47";
import { bindAwardEvents, renderTrophyRoom } from "./awards.js?v=47";
import { renderHallOfFame, bindHallEvents, checkAndProcessGraduations } from "./hall.js?v=47";
import { renderFacilities, bindFacilitiesEvents } from "./facilities.js?v=47";
import { bindEventModalEvents } from "./events.js?v=47";

const STORAGE_KEY = "idol_production_save_v7";

export const state = {
  data: null,
  surnameFirstChars: [],
  surnameSecondChars: [],
  givenFirstChars: [],
  givenSecondChars: [],
  currentCandidate: null,
  pendingOffer: null,
  waitTimerId: null,
  turn: 1,
  funds: 10000000,
  productionLevel: 1,
  roster: [],
  alumni: [],
  facilities: [],
  facilityLevels: {},
  trophies: {},
  awardPool: []
};

// ---- カレンダー（1ターン=1週、開始は1年目 冬2月第3週、年度は3月〜翌2月） ----
const SEASON_BY_MONTH = {
  3: "spring", 4: "spring", 5: "spring",
  6: "summer", 7: "summer", 8: "summer",
  9: "autumn", 10: "autumn", 11: "autumn",
  12: "winter", 1: "winter", 2: "winter"
};
export const SEASON_LABELS = { spring: "春", summer: "夏", autumn: "秋", winter: "冬" };

export function getCalendar(turn) {
  const offset = Math.max(0, turn - 1); // 開始ターンからの経過週
  const week = ((2 + offset) % 4) + 1; // 開始は第3週
  const monthOffset = Math.floor((2 + offset) / 4);
  const month = ((1 + monthOffset) % 12) + 1; // 開始は2月
  const year = monthOffset === 0 ? 1 : 1 + Math.floor((monthOffset - 1) / 12);
  const season = SEASON_BY_MONTH[month];
  return { turn, year, month, week, season, seasonLabel: SEASON_LABELS[season] };
}

export function formatCalendar(turn) {
  const c = getCalendar(turn);
  return `${c.year}年目 ${c.seasonLabel} ${c.month}月第${c.week}週`;
}

// 契約が消えたとき、その契約の賞レース計上（期間名声・売上・仕事月数）を現在の季節・年度から取り消す
export function cancelContractAllocations(member, contract) {
  if (!member || !contract || !Array.isArray(contract.allocLog)) return;
  const cal = getCalendar(state.turn);
  const seasonKey = `${cal.year}-${cal.season}`;
  for (const entry of contract.allocLog) {
    if (entry.seasonKey === seasonKey) {
      member.seasonFame = Math.max(0, (member.seasonFame || 0) - entry.fame);
      member.seasonSales = Math.max(0, (member.seasonSales || 0) - entry.sales);
      if (entry.actionId && member.seasonWorkCounts) {
        member.seasonWorkCounts[entry.actionId] = Math.max(0, (member.seasonWorkCounts[entry.actionId] || 0) - 1);
      }
    }
    if (entry.year === cal.year) {
      member.yearFame = Math.max(0, (member.yearFame || 0) - entry.fame);
      member.yearSales = Math.max(0, (member.yearSales || 0) - entry.sales);
      member.periodFame = Math.max(0, (member.periodFame || 0) - entry.fame);
      member.periodSales = Math.max(0, (member.periodSales || 0) - entry.sales);
      if (entry.actionId) {
        if (member.yearWorkCounts) member.yearWorkCounts[entry.actionId] = Math.max(0, (member.yearWorkCounts[entry.actionId] || 0) - 1);
        if (member.periodWorkCounts) member.periodWorkCounts[entry.actionId] = Math.max(0, (member.periodWorkCounts[entry.actionId] || 0) - 1);
      }
    }
  }
}


// 得意分野（隠れパラメータ）：部門賞の4部門に対応
export const APTITUDES = [
  { id: "music", label: "歌手向き", stats: ["vocal", "dance"] },
  { id: "acting", label: "演技向き", stats: ["acting"] },
  { id: "gravure", label: "グラビア向き", stats: ["looks"] },
  { id: "variety", label: "バラエティ向き", stats: ["personality", "intelligence"] }
];

// 役割バッジ（プレーヤーが決める目印。隠れパラメータとは無関係、効果なし）
export const ROLE_BADGES = [
  { id: "music", icon: "🎤", label: "歌手" },
  { id: "acting", icon: "🎭", label: "演技" },
  { id: "gravure", icon: "📸", label: "グラビア" },
  { id: "variety", icon: "📺", label: "バラエティ" }
];
export function roleBadgeOf(member) {
  return ROLE_BADGES.find((r) => r.id === member.role) || null;
}

export function randomAptitudeId() {
  return APTITUDES[Math.floor(Math.random() * APTITUDES.length)].id;
}

// 既存アイドル用：今の能力が一番高い部門で割り当てる
export function aptitudeByStats(stats) {
  let best = APTITUDES[0];
  let bestScore = -1;
  for (const apt of APTITUDES) {
    const avg = apt.stats.reduce((sum, k) => sum + (stats?.[k] || 0), 0) / apt.stats.length;
    if (avg > bestScore) { bestScore = avg; best = apt; }
  }
  return best.id;
}

export function ensureAptitude(member) {
  if (!member.aptitude) member.aptitude = aptitudeByStats(member.stats);
  return member.aptitude;
}

// 得意分野の能力上昇ボーナス：事務所レベル×5%（上限+50%）
export function getAptitudeMultiplier(member, statKey) {
  const apt = APTITUDES.find((a) => a.id === member?.aptitude);
  if (!apt || !apt.stats.includes(statKey)) return 1;
  return 1 + Math.min(0.5, (state.productionLevel || 1) * 0.05);
}

const APTITUDE_HINTS = [
  "はうれしそうだ",
  "は生き生きとしている",
  "はやる気を見せている",
  "は目を輝かせている",
  "は自信ありげだ"
];
const pendingAptitudeHints = [];

export function queueAptitudeHint(memberName) {
  const hint = APTITUDE_HINTS[Math.floor(Math.random() * APTITUDE_HINTS.length)];
  pendingAptitudeHints.push(`${memberName}${hint}。`);
}

export function showPendingAptitudeHints() {
  if (pendingAptitudeHints.length === 0) return;
  const modal = document.getElementById("aptitudeHintModal");
  const body = document.getElementById("aptitudeHintBody");
  if (!modal || !body) return;
  const otherOpen = ["eventModal", "awardModal", "gradModal", "actionModal", "auditionGuideModal"]
    .some((id) => { const el = document.getElementById(id); return el && !el.hidden; });
  if (otherOpen) {
    setTimeout(showPendingAptitudeHints, 700);
    return;
  }
  body.innerHTML = "";
  for (const text of pendingAptitudeHints.splice(0)) {
    const li = document.createElement("li");
    li.className = "award-result-item";
    li.textContent = text;
    body.appendChild(li);
  }
  modal.hidden = false;
}

export function isAuditionWeek(turn) {
  const c = getCalendar(turn);
  return c.month === 2 && c.week === 3;
}

// 隠しパラメータ「アイドル力」
export function calcIdolPower(member) {
  return (member.workCount || 0) * 10
    + Math.floor((member.totalSales || 0) / 1000000)
    + (member.fame || 0)
    + (member.eventBonus || 0);
}

const homeEls = {
  headerTurn: document.getElementById("headerTurn"),
  headerLevel: document.getElementById("headerLevel"),
  screenHome: document.getElementById("screenHome"),
  screenOffice: document.getElementById("screenOffice"),
  screenAudition: document.getElementById("screenAudition"),
  screenRoster: document.getElementById("screenRoster"),
  screenHall: document.getElementById("screenHall"),
  screenFacilities: document.getElementById("screenFacilities"),
  screenTrophy: document.getElementById("screenTrophy"),
  homeFunds: document.getElementById("homeFunds"),
  goOfficeBtn: document.getElementById("goOfficeBtn"),
  homeMsg: document.getElementById("homeMsg"),
  auditionNotice: document.getElementById("auditionNotice"),
  homeIdolStatusList: document.getElementById("homeIdolStatusList"),
  endTurnBtn: document.getElementById("endTurnBtn"),
  officeCapBadge: document.getElementById("officeCapBadge"),
  officeFunds: document.getElementById("officeFunds"),
  officeLevel: document.getElementById("officeLevel"),
  officeMemberCount: document.getElementById("officeMemberCount"),
  upgradeProdBtn: document.getElementById("upgradeProdBtn"),
  officeMsg: document.getElementById("officeMsg"),
  goAuditionBtn: document.getElementById("goAuditionBtn"),
  goRosterBtn: document.getElementById("goRosterBtn"),
  goHallBtn: document.getElementById("goHallBtn"),
  goFacilitiesBtn: document.getElementById("goFacilitiesBtn"),
  goTrophyBtn: document.getElementById("goTrophyBtn"),
  facilitiesMsg: document.getElementById("facilitiesMsg"),
  resetDataBtn: document.getElementById("resetDataBtn"),
  resetConfirmBox: document.getElementById("resetConfirmBox"),
  cancelResetBtn: document.getElementById("cancelResetBtn"),
  confirmResetBtn: document.getElementById("confirmResetBtn"),
  auditionCapBadge: document.getElementById("auditionCapBadge")
};

export function formatYen(amount) {
  return `${Math.round(amount).toLocaleString("ja-JP")}G`;
}

export function getMaxCapacity() {
  const { baseCapacity, capacityPerLevel } = state.data.gameConfig;
  return baseCapacity + (state.productionLevel - 1) * capacityPerLevel;
}

function getUpgradeCost() {
  return state.data.gameConfig.upgradeBaseCost * state.productionLevel;
}

export function clearWaitTimer() {
  if (state.waitTimerId !== null) {
    clearInterval(state.waitTimerId);
    state.waitTimerId = null;
  }
}

export function showScreen(screenName) {
  clearWaitTimer();
  homeEls.screenHome.hidden = screenName !== "home";
  homeEls.screenOffice.hidden = screenName !== "office";
  homeEls.screenAudition.hidden = screenName !== "audition";
  homeEls.screenRoster.hidden = screenName !== "roster";
  homeEls.screenHall.hidden = screenName !== "hall";
  homeEls.screenFacilities.hidden = screenName !== "facilities";
  if (homeEls.screenTrophy) homeEls.screenTrophy.hidden = screenName !== "trophy";

  if (screenName === "home") {
    homeEls.homeMsg.hidden = true;
    updateHomeView();
    maybeShowAuditionGuide();
  } else if (screenName === "office") {
    homeEls.officeMsg.hidden = true;
    homeEls.resetDataBtn.hidden = false;
    homeEls.resetConfirmBox.hidden = true;
    updateOfficeView();
  } else if (screenName === "audition") {
    resetAuditionRoom();
  } else if (screenName === "roster") {
    renderRoster();
  } else if (screenName === "hall") {
    renderHallOfFame();
  } else if (screenName === "facilities") {
    if (homeEls.facilitiesMsg) homeEls.facilitiesMsg.hidden = true;
    renderFacilities();
  } else if (screenName === "trophy") {
    renderTrophyRoom();
  }
}

let auditionGuideDismissedTurn = -1;
let auditionGuideShownTurn = -1;

function maybeShowAuditionGuide() {
  const modal = document.getElementById("auditionGuideModal");
  if (!modal || !modal.hidden) return;
  if (!isAuditionWeek(state.turn)) return;
  if (state.roster.length >= getMaxCapacity()) return;
  if (auditionGuideDismissedTurn === state.turn) return;
  if (homeEls.screenHome.hidden) return;
  // 他のモーダル（イベント・卒業・賞）が開いている間は待つ
  const others = ["eventModal", "gradModal", "awardModal", "actionModal"];
  if (others.some((id) => { const el = document.getElementById(id); return el && !el.hidden; })) {
    setTimeout(maybeShowAuditionGuide, 600);
    return;
  }
  auditionGuideShownTurn = state.turn;
  const vacancy = getMaxCapacity() - state.roster.length;
  const text = document.getElementById("auditionGuideText");
  if (text) {
    text.textContent = state.roster.length === 0
      ? "事務所にはまだアイドルがいません。面接は年に一度、2月第3週だけです。面接会場で新人をスカウトしましょう！"
      : `定員に空きが${vacancy}名分あります。面接は年に一度、2月第3週だけです。面接会場で新人をスカウトしましょう！`;
  }
  modal.hidden = false;
}

export function updateAllViews() {
  updateHeader();
  updateHomeView();
  updateOfficeView();
  renderRoster();
  renderHallOfFame();
  renderFacilities();
  homeEls.auditionCapBadge.textContent = `枠 ${state.roster.length}/${getMaxCapacity()}`;
  maybeShowAuditionGuide();
}

function updateHeader() {
  homeEls.headerTurn.textContent = formatCalendar(state.turn);
  homeEls.headerLevel.textContent = `Lv.${state.productionLevel}`;
  if (homeEls.auditionNotice) {
    homeEls.auditionNotice.hidden = !(isAuditionWeek(state.turn) && state.roster.length < getMaxCapacity());
  }
}

function updateHomeView() {
  homeEls.homeFunds.textContent = formatYen(state.funds);
  renderHomeIdolBoard();
}

function updateOfficeView() {
  const maxCap = getMaxCapacity();
  const upgradeCost = getUpgradeCost();

  homeEls.officeCapBadge.textContent = `${state.roster.length} / ${maxCap}名`;
  homeEls.officeFunds.textContent = formatYen(state.funds);
  homeEls.officeLevel.textContent = `Lv.${state.productionLevel}`;
  homeEls.officeMemberCount.textContent = `${state.roster.length} / ${maxCap}名`;
  homeEls.upgradeProdBtn.textContent = `事務所レベルアップ（${formatYen(upgradeCost)}）`;
}

function buildHomeActionButton(member, actionsList) {
  const btn = document.createElement("button");
  btn.type = "button";
  btn.dataset.openActionMemberId = member.id;

  const leftBox = document.createElement("div");
  leftBox.className = "home-action-left";

  const titleSpan = document.createElement("span");
  titleSpan.className = "home-action-title";

  const subSpan = document.createElement("span");
  subSpan.className = "home-action-sub";

  const badge = document.createElement("span");
  badge.className = "home-action-badge";

  const offerCount = Array.isArray(member.offers) ? member.offers.length : 0;

  if (member.activeContract) {
    const c = member.activeContract;
    const act = actionsList.find((a) => a.id === c.actionId);
    const label = act ? act.label : "契約実行中";
    const lvText = act?.earnsMoney ? ` (Lv.${member.actionProgress?.[act.id]?.lv || 1})` : "";
    const moneyText = c.moneyAmount >= 0
      ? `満了報酬 +${formatYen(c.moneyAmount)}`
      : `満了費用 ${formatYen(c.moneyAmount)}`;

    btn.className = "home-action-btn is-locked";
    titleSpan.textContent = `【契約中】${label}${lvText}（残${c.remainingTurns}/${c.totalTurns}T）`;
    subSpan.textContent = `${c.months}カ月契約 / ${moneyText}`;
    badge.className = "home-action-badge locked-badge";
    badge.textContent = offerCount > 0 ? `受信箱(${offerCount})` : "詳細";
  } else {
    btn.className = "home-action-btn";
    titleSpan.textContent = member.forcedRest ? "強制休養（休暇・1T）" : "待機中：休暇（1T）";
    subSpan.textContent = offerCount > 0
      ? `提案・依頼が ${offerCount} 件届いています`
      : "現在届いているオファーはありません";
    if (offerCount > 0) {
      badge.className = "home-action-badge has-offers";
      badge.textContent = `オファー(${offerCount}) ▼`;
    } else {
      badge.textContent = "受信箱 ▼";
    }
  }

  leftBox.append(titleSpan, subSpan);
  btn.append(leftBox, badge);
  return btn;
}

function renderHomeIdolBoard() {
  const maxStamina = state.data.gameConfig.maxStamina || 100;
  const actionsList = Array.isArray(state.data.actions) ? state.data.actions : [];

  homeEls.homeIdolStatusList.innerHTML = "";

  if (state.roster.length === 0) {
    const empty = document.createElement("li");
    empty.className = "home-idol-empty";
    empty.textContent = "所属アイドルがいません。「事務所」→「面接会場」からスカウトしましょう。";
    homeEls.homeIdolStatusList.appendChild(empty);
    return;
  }

  // 優先順: 1.待機中＆オファーあり（件数多い順） -> 2.待機中＆オファーなし -> 3.契約中
  const sortedRoster = [...state.roster].sort((a, b) => {
    const aBusy = a.activeContract ? 1 : 0;
    const bBusy = b.activeContract ? 1 : 0;
    if (aBusy !== bBusy) return aBusy - bBusy;

    if (aBusy === 0) {
      const aOffers = Array.isArray(a.offers) ? a.offers.length : 0;
      const bOffers = Array.isArray(b.offers) ? b.offers.length : 0;
      if (aOffers > 0 !== bOffers > 0) return bOffers > 0 ? 1 : -1;
      if (aOffers !== bOffers) return bOffers - aOffers;
    }

    return 0;
  });

  for (const member of sortedRoster) {
    const li = document.createElement("li");
    li.className = "home-idol-row";

    const staminaVal = typeof member.stamina === "number" ? member.stamina : maxStamina;

    const top = document.createElement("div");
    top.className = "home-idol-top";

    const name = document.createElement("span");
    name.className = "home-idol-name";
    const role = roleBadgeOf(member);
    name.textContent = `${role ? role.icon + " " : ""}${member.name}（体力 ${staminaVal}/${maxStamina}）`;

    const salesVal = document.createElement("span");
    salesVal.className = "home-sales-val";
    salesVal.textContent = `名声 ${member.fame || 0}`;

    top.append(name, salesVal);

    const stWrap = document.createElement("div");
    stWrap.className = "home-stamina-wrap";

    const stLabel = document.createElement("span");
    stLabel.className = "home-stamina-label";
    stLabel.textContent = "体力";

    const stBar = document.createElement("div");
    stBar.className = "home-stamina-bar";

    const stFill = document.createElement("div");
    stFill.className = `home-stamina-fill${staminaVal <= 10 ? " low" : ""}`;
    stFill.style.width = `${Math.min(100, (staminaVal / maxStamina) * 100)}%`;
    stBar.appendChild(stFill);

    const stVal = document.createElement("span");
    stVal.className = "home-stamina-val";
    stVal.textContent = `${staminaVal}/${maxStamina}`;

    stWrap.append(stLabel, stBar, stVal);

    const actionBtn = buildHomeActionButton(member, actionsList);

    li.append(top, stWrap, actionBtn);
    homeEls.homeIdolStatusList.appendChild(li);
  }
}

function handleUpgradeProduction() {
  const cost = getUpgradeCost();
  if (state.funds < cost) {
    showOfficeMsg("資金が不足しています。");
    return;
  }

  state.funds -= cost;
  state.productionLevel += 1;
  saveGame();
  updateAllViews();
  showOfficeMsg(`プロダクションLv.${state.productionLevel}に昇格！所属上限が${getMaxCapacity()}名になりました。`);
}

function showHomeMsg(text) {
  homeEls.homeMsg.textContent = text;
  homeEls.homeMsg.hidden = false;
}

function showOfficeMsg(text) {
  homeEls.officeMsg.textContent = text;
  homeEls.officeMsg.hidden = false;
}

function handleResetAllData() {
  localStorage.removeItem(STORAGE_KEY);
  const cfg = state.data.gameConfig;
  state.turn = 1;
  state.funds = cfg.initialFunds;
  state.productionLevel = cfg.initialLevel;
  state.roster = [];
  state.alumni = [];
  state.facilities = [];
  state.facilityLevels = {};
  state.trophies = {};
  state.awardPool = [];
  updateAllViews();
  showScreen("home");
  showHomeMsg("データを初期化しました。");
}

export function saveGame() {
  const payload = {
    turn: state.turn,
    funds: state.funds,
    productionLevel: state.productionLevel,
    roster: state.roster,
    alumni: state.alumni,
    facilities: state.facilities,
    facilityLevels: state.facilityLevels || {},
    trophies: state.trophies || {},
    awardPool: state.awardPool || []
  };
  localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
}

function loadGame() {
  const cfg = state.data.gameConfig;
  state.turn = 1;
  state.funds = cfg.initialFunds;
  state.productionLevel = cfg.initialLevel;
  state.roster = [];
  state.alumni = [];
  state.facilities = [];
  state.facilityLevels = {};
  state.trophies = {};
  state.awardPool = [];

  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return;
    const saved = JSON.parse(raw);
    if (typeof saved.turn === "number") state.turn = saved.turn;
    if (typeof saved.funds === "number") state.funds = saved.funds;
    if (typeof saved.productionLevel === "number") state.productionLevel = saved.productionLevel;
    if (Array.isArray(saved.facilities)) state.facilities = saved.facilities;
    if (saved.facilityLevels && typeof saved.facilityLevels === "object") state.facilityLevels = saved.facilityLevels;
    if (saved.trophies && typeof saved.trophies === "object") state.trophies = saved.trophies;
    if (Array.isArray(saved.awardPool)) state.awardPool = saved.awardPool;
    if (Array.isArray(saved.alumni)) {
      state.alumni = saved.alumni.map((a) => ({
        ...a,
        awards: Array.isArray(a.awards) ? a.awards : []
      }));
    }
    if (Array.isArray(saved.roster)) {
      state.roster = saved.roster.map((m) => ({
        ...m,
        fame: typeof m.fame === "number" ? m.fame : 0,
        stamina: typeof m.stamina === "number" ? m.stamina : cfg.maxStamina,
        totalSales: typeof m.totalSales === "number" ? m.totalSales : 0,
        periodFame: typeof m.periodFame === "number" ? m.periodFame : 0,
        periodSales: typeof m.periodSales === "number" ? m.periodSales : 0,
        periodWorkCounts: m.periodWorkCounts || {},
        seasonFame: typeof m.seasonFame === "number" ? m.seasonFame : 0,
        seasonSales: typeof m.seasonSales === "number" ? m.seasonSales : 0,
        seasonWorkCounts: m.seasonWorkCounts || {},
        yearFame: typeof m.yearFame === "number" ? m.yearFame : 0,
        yearSales: typeof m.yearSales === "number" ? m.yearSales : 0,
        yearWorkCounts: m.yearWorkCounts || {},
        workCount: typeof m.workCount === "number" ? m.workCount : 0,
        eventBonus: typeof m.eventBonus === "number" ? m.eventBonus : 0,
        idolPowerYearStart: typeof m.idolPowerYearStart === "number" ? m.idolPowerYearStart : 0,
        debutYear: typeof m.debutYear === "number" ? m.debutYear : 0,
        debutTurn: typeof m.debutTurn === "number" ? m.debutTurn : 0,
        awards: Array.isArray(m.awards) ? m.awards : [],
        activeContract: m.activeContract || null,
        forcedRest: Boolean(m.forcedRest),
        offers: Array.isArray(m.offers) ? m.offers : [],
        actionProgress: m.actionProgress || {},
        aptitude: m.aptitude || aptitudeByStats(m.stats)
      }));
    }
  } catch {
    // 破損時は初期値を使用
  }
}

function bindHomeEvents() {
  homeEls.goOfficeBtn.addEventListener("click", () => showScreen("office"));
  if (homeEls.auditionNotice) homeEls.auditionNotice.addEventListener("click", () => showScreen("audition"));
  const guideModal = document.getElementById("auditionGuideModal");
  const guideGoBtn = document.getElementById("auditionGuideGoBtn");
  const guideLaterBtn = document.getElementById("auditionGuideLaterBtn");
  if (guideGoBtn) guideGoBtn.addEventListener("click", () => {
    if (guideModal) guideModal.hidden = true;
    showScreen("audition");
  });
  if (guideLaterBtn) guideLaterBtn.addEventListener("click", () => {
    auditionGuideDismissedTurn = state.turn;
    if (guideModal) guideModal.hidden = true;
  });
  const hintModal = document.getElementById("aptitudeHintModal");
  const hintCloseBtn = document.getElementById("closeAptitudeHintBtn");
  if (hintCloseBtn) hintCloseBtn.addEventListener("click", () => {
    if (hintModal) hintModal.hidden = true;
  });
  homeEls.goAuditionBtn.addEventListener("click", () => showScreen("audition"));
  homeEls.goRosterBtn.addEventListener("click", () => showScreen("roster"));
  homeEls.goHallBtn.addEventListener("click", () => showScreen("hall"));
  if (homeEls.goFacilitiesBtn) {
    homeEls.goFacilitiesBtn.addEventListener("click", () => showScreen("facilities"));
  }
  if (homeEls.goTrophyBtn) {
    homeEls.goTrophyBtn.addEventListener("click", () => showScreen("trophy"));
  }
  homeEls.upgradeProdBtn.addEventListener("click", handleUpgradeProduction);
  homeEls.endTurnBtn.addEventListener("click", handleEndTurn);

  homeEls.homeIdolStatusList.addEventListener("click", (e) => {
    const openBtn = e.target.closest("[data-open-action-member-id]");
    if (!openBtn) return;
    const memberId = openBtn.dataset.openActionMemberId;
    const target = state.roster.find((m) => String(m.id) === String(memberId));
    if (target) openOfferModal(target);
  });

  homeEls.resetDataBtn.addEventListener("click", () => {
    homeEls.resetDataBtn.hidden = true;
    homeEls.resetConfirmBox.hidden = false;
  });

  homeEls.cancelResetBtn.addEventListener("click", () => {
    homeEls.resetConfirmBox.hidden = true;
    homeEls.resetDataBtn.hidden = false;
  });

  homeEls.confirmResetBtn.addEventListener("click", handleResetAllData);

  document.querySelectorAll("[data-nav='home']").forEach((btn) => {
    btn.addEventListener("click", () => showScreen("home"));
  });

  document.querySelectorAll("[data-nav='office']").forEach((btn) => {
    btn.addEventListener("click", () => showScreen("office"));
  });
}

async function init() {
  try {
    const res = await fetch("./data.json", { cache: "no-store" });
    if (!res.ok) throw new Error("data.json の読み込みに失敗しました");
    state.data = await res.json();

    initNamePools();
    loadGame();
    bindHomeEvents();
    bindAuditionEvents();
    bindRosterEvents();
    bindAwardEvents();
    bindHallEvents();
    bindFacilitiesEvents();
    bindEventModalEvents();
    updateAllViews();
    showScreen("home");
    checkAndProcessGraduations(state.turn);
  } catch (err) {
    homeEls.homeMsg.textContent = err.message;
    homeEls.homeMsg.hidden = false;
  }
}

init();
