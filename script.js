import {
  initNamePools,
  resetAuditionRoom,
  bindAuditionEvents
} from "./audition.js?v=15";
import {
  renderRoster,
  bindRosterEvents,
  openOfferModal
} from "./roster.js?v=15";
import { handleEndTurn } from "./turn.js?v=15";
import { bindAwardEvents } from "./awards.js?v=15";
import { renderHallOfFame, bindHallEvents } from "./hall.js?v=15";
import { renderFacilities, bindFacilitiesEvents } from "./facilities.js?v=15";
import { bindEventModalEvents } from "./events.js?v=15";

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
  facilityLevels: {}
};

const homeEls = {
  headerTurn: document.getElementById("headerTurn"),
  headerLevel: document.getElementById("headerLevel"),
  screenHome: document.getElementById("screenHome"),
  screenOffice: document.getElementById("screenOffice"),
  screenAudition: document.getElementById("screenAudition"),
  screenRoster: document.getElementById("screenRoster"),
  screenHall: document.getElementById("screenHall"),
  screenFacilities: document.getElementById("screenFacilities"),
  homeFunds: document.getElementById("homeFunds"),
  goOfficeBtn: document.getElementById("goOfficeBtn"),
  homeMsg: document.getElementById("homeMsg"),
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

  if (screenName === "home") {
    homeEls.homeMsg.hidden = true;
    updateHomeView();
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
  }
}

export function updateAllViews() {
  updateHeader();
  updateHomeView();
  updateOfficeView();
  renderRoster();
  renderHallOfFame();
  renderFacilities();
  homeEls.auditionCapBadge.textContent = `枠 ${state.roster.length}/${getMaxCapacity()}`;
}

function updateHeader() {
  homeEls.headerTurn.textContent = String(state.turn);
  homeEls.headerLevel.textContent = String(state.productionLevel);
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
    name.textContent = `${member.name}（体力 ${staminaVal}/${maxStamina}）`;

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
    facilityLevels: state.facilityLevels || {}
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

  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return;
    const saved = JSON.parse(raw);
    if (typeof saved.turn === "number") state.turn = saved.turn;
    if (typeof saved.funds === "number") state.funds = saved.funds;
    if (typeof saved.productionLevel === "number") state.productionLevel = saved.productionLevel;
    if (Array.isArray(saved.facilities)) state.facilities = saved.facilities;
    if (saved.facilityLevels && typeof saved.facilityLevels === "object") state.facilityLevels = saved.facilityLevels;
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
        awards: Array.isArray(m.awards) ? m.awards : [],
        activeContract: m.activeContract || null,
        forcedRest: Boolean(m.forcedRest),
        offers: Array.isArray(m.offers) ? m.offers : [],
        actionProgress: m.actionProgress || {}
      }));
    }
  } catch {
    // 破損時は初期値を使用
  }
}

function bindHomeEvents() {
  homeEls.goOfficeBtn.addEventListener("click", () => showScreen("office"));
  homeEls.goAuditionBtn.addEventListener("click", () => showScreen("audition"));
  homeEls.goRosterBtn.addEventListener("click", () => showScreen("roster"));
  homeEls.goHallBtn.addEventListener("click", () => showScreen("hall"));
  if (homeEls.goFacilitiesBtn) {
    homeEls.goFacilitiesBtn.addEventListener("click", () => showScreen("facilities"));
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
  } catch (err) {
    homeEls.homeMsg.textContent = err.message;
    homeEls.homeMsg.hidden = false;
  }
}

init();
