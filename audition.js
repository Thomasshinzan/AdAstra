import {
  state,
  formatYen,
  getMaxCapacity,
  clearWaitTimer,
  updateAllViews,
  saveGame,
  getCalendar,
  isAuditionWeek,
  randomAptitudeId
} from "./script.js?v=42";
import { refreshMemberOffers } from "./offers.js?v=42";
import { getAuditionStatMultiplier } from "./facilities.js?v=42";

const els = {
  auditionCapBadge: document.getElementById("auditionCapBadge"),
  auditionEmptyState: document.getElementById("auditionEmptyState"),
  auditionClosedState: document.getElementById("auditionClosedState"),
  auditionFullState: document.getElementById("auditionFullState"),
  auditionWaitingState: document.getElementById("auditionWaitingState"),
  callCandidateBtn: document.getElementById("callCandidateBtn"),
  waitSeconds: document.getElementById("waitSeconds"),
  waitSecondsText: document.getElementById("waitSecondsText"),
  waitBarFill: document.getElementById("waitBarFill"),
  candidateCard: document.getElementById("candidateCard"),
  candidateStamina: document.getElementById("candidateStamina"),
  candidateAge: document.getElementById("candidateAge"),
  kanjiName: document.getElementById("kanjiName"),
  statsGrid: document.getElementById("statsGrid"),
  reviewControls: document.getElementById("reviewControls"),
  errorMsg: document.getElementById("errorMsg"),
  dismissBtn: document.getElementById("dismissBtn"),
  passBtn: document.getElementById("passBtn"),
  offerBox: document.getElementById("offerBox"),
  offerSigningFee: document.getElementById("offerSigningFee"),
  offerSalary: document.getElementById("offerSalary"),
  offerErrorMsg: document.getElementById("offerErrorMsg"),
  cancelOfferBtn: document.getElementById("cancelOfferBtn"),
  acceptOfferBtn: document.getElementById("acceptOfferBtn")
};

export function initNamePools() {
  const surnamePools = extractTwoCharPools(state.data.surnamesTop100);
  state.surnameFirstChars = surnamePools.firstChars;
  state.surnameSecondChars = surnamePools.secondChars;

  const givenPools = extractTwoCharPools(state.data.kanji2);
  state.givenFirstChars = givenPools.firstChars;
  state.givenSecondChars = givenPools.secondChars;
}

function extractTwoCharPools(wordList) {
  const firstSet = new Set();
  const secondSet = new Set();

  for (const word of wordList) {
    const chars = Array.from(word);
    if (chars.length === 2) {
      firstSet.add(chars[0]);
      secondSet.add(chars[1]);
    }
  }

  return {
    firstChars: Array.from(firstSet),
    secondChars: Array.from(secondSet)
  };
}

function pickRandom(list) {
  return list[Math.floor(Math.random() * list.length)];
}

function randomInt(min, max) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

function composeTwoChars(firstPool, secondPool) {
  const first = pickRandom(firstPool);
  let second = pickRandom(secondPool);
  let guard = 0;

  while (first === second && guard < 20) {
    second = pickRandom(secondPool);
    guard++;
  }
  return `${first}${second}`;
}

function generateSurname() {
  if (Math.random() < 0.5) {
    return pickRandom(state.data.surnamesTop100);
  }
  return composeTwoChars(state.surnameFirstChars, state.surnameSecondChars);
}

function generateGivenName() {
  const type = pickRandom(["kanji2","kanji2","kanji2","kanji2","kanji2","generated2","generated2","generated2","kanji1","hiragana"]);

  if (type === "kanji2") return pickRandom(state.data.kanji2);
  if (type === "kanji1") return pickRandom(state.data.kanji1);
  if (type === "hiragana") return pickRandom(state.data.hiragana);
  return composeTwoChars(state.givenFirstChars, state.givenSecondChars);
}

function generateStats() {
  const { min, max } = state.data.statRange;
  const maxStat = state.data.gameConfig.maxStat || 200;
  const mult = getAuditionStatMultiplier();
  const stats = {};
  for (const def of state.data.statDefs) {
    const raw = randomInt(min, max);
    const scaled = raw * mult;
    const floor = Math.floor(scaled);
    stats[def.key] = Math.min(maxStat, floor + (Math.random() < scaled - floor ? 1 : 0));
  }
  return stats;
}

function calculateContractTerms(stats) {
  const cfg = state.data.gameConfig;
  const totalStats = Object.values(stats).reduce((sum, v) => sum + v, 0);

  const signingFee = Math.round((cfg.baseSigningFee + totalStats * cfg.signingFeePerStat) / 1000) * 1000;
  const salary = Math.round((cfg.baseSalary + totalStats * cfg.salaryPerStat) / 1000) * 1000;

  return { signingFee, salary };
}

export function getRank(value) {
  if (value >= 180) return "S+";
  if (value >= 160) return "S";
  if (value >= 140) return "A+";
  if (value >= 120) return "A";
  if (value >= 100) return "B+";
  if (value >= 80) return "B";
  if (value >= 60) return "C+";
  if (value >= 40) return "C";
  return "D";
}

export function resetAuditionRoom() {
  clearWaitTimer();
  state.currentCandidate = null;
  state.pendingOffer = null;
  els.auditionCapBadge.textContent = `枠 ${state.roster.length}/${getMaxCapacity()}`;
  const open = isAuditionWeek(state.turn);
  const full = state.roster.length >= getMaxCapacity();
  if (els.auditionClosedState) els.auditionClosedState.hidden = open;
  if (els.auditionFullState) els.auditionFullState.hidden = !(open && full);
  els.auditionEmptyState.hidden = !open || full;
  els.auditionWaitingState.hidden = true;
  els.candidateCard.hidden = true;
  hideError();
}

function startCandidateSummon() {
  if (!isAuditionWeek(state.turn)) return;
  if (state.roster.length >= getMaxCapacity()) { resetAuditionRoom(); return; }
  clearWaitTimer();
  els.auditionEmptyState.hidden = true;
  els.candidateCard.hidden = true;
  els.auditionWaitingState.hidden = false;

  const duration = state.data.gameConfig.waitDurationMs || 5000;
  const startTime = Date.now();
  updateWaitProgress(duration, duration);

  state.waitTimerId = setInterval(() => {
    const elapsed = Date.now() - startTime;
    const remaining = Math.max(0, duration - elapsed);
    updateWaitProgress(remaining, duration);

    if (remaining <= 0) {
      clearWaitTimer();
      els.auditionWaitingState.hidden = true;
      rollCandidate();
      els.candidateCard.hidden = false;
    }
  }, 50);
}

function updateWaitProgress(remainingMs, totalMs) {
  const secCeil = Math.max(1, Math.ceil(remainingMs / 1000));
  const secDecimal = (remainingMs / 1000).toFixed(1);
  const pct = Math.min(100, Math.max(0, ((totalMs - remainingMs) / totalMs) * 100));

  els.waitSeconds.textContent = remainingMs <= 0 ? "0" : String(secCeil);
  els.waitSecondsText.textContent = secDecimal;
  els.waitBarFill.style.width = `${pct}%`;
}

function rollCandidate() {
  const surname = generateSurname();
  const givenName = generateGivenName();
  const fullName = `${surname} ${givenName}`;
  const { min, max } = state.data.ageRange || { min: 13, max: 20 };
  const age = randomInt(min, max);
  const stRange = state.data.staminaRange || { min: 70, max: 100 };
  const stamina = randomInt(stRange.min, stRange.max);
  const stats = generateStats();
  const contract = calculateContractTerms(stats);

  state.currentCandidate = { surname, givenName, fullName, age, stamina, stats, contract };
  state.pendingOffer = null;
  renderCandidate();
}

function renderCandidate() {
  const { fullName, age, stamina, stats } = state.currentCandidate;

  els.candidateStamina.textContent = `体力 ${stamina}`;
  els.candidateAge.textContent = `${age}歳`;
  els.kanjiName.textContent = fullName;

  els.reviewControls.hidden = false;
  els.offerBox.hidden = true;
  els.offerErrorMsg.hidden = true;

  renderStatsGrid(stats);
  hideError();
}

function renderStatsGrid(stats) {
  els.statsGrid.innerHTML = "";

  for (const def of state.data.statDefs) {
    const val = stats[def.key];
    const rank = getRank(val);
    const rankClass = `rank-${rank.replace("+", "plus")}`;

    const row = document.createElement("div");
    row.className = "stat-row";

    const head = document.createElement("div");
    head.className = "stat-head";

    const label = document.createElement("span");
    label.className = "stat-label";
    label.textContent = def.label;

    const valSpan = document.createElement("span");
    valSpan.className = "stat-val";
    valSpan.textContent = String(val);

    const rankSpan = document.createElement("span");
    rankSpan.className = `stat-rank ${rankClass}`;
    rankSpan.textContent = rank;
    valSpan.appendChild(rankSpan);

    head.append(label, valSpan);

    const barBg = document.createElement("div");
    barBg.className = "stat-bar-bg";

    const barFill = document.createElement("div");
    barFill.className = "stat-bar-fill";
    barFill.style.width = `${Math.min(100, val)}%`;
    barFill.style.backgroundColor = def.color;
    barBg.appendChild(barFill);

    row.append(head, barBg);
    els.statsGrid.appendChild(row);
  }
}

function handlePassToOffer() {
  const maxCap = getMaxCapacity();
  if (state.roster.length >= maxCap) {
    showError(`所属上限（${maxCap}名）に達しています。事務所Lvを上げてください。`);
    return;
  }

  hideError();
  const { signingFee, salary } = state.currentCandidate.contract;
  state.pendingOffer = { signingFee, salary };

  els.reviewControls.hidden = true;
  els.offerSigningFee.textContent = formatYen(signingFee);
  els.offerSalary.textContent = `${formatYen(salary)} / 月`;
  els.offerErrorMsg.hidden = true;
  els.offerBox.hidden = false;
}

function handleCancelOffer() {
  state.pendingOffer = null;
  els.offerBox.hidden = true;
  els.reviewControls.hidden = false;
}

function handleAcceptOffer() {
  if (!state.pendingOffer || !state.currentCandidate) return;

  const { signingFee, salary } = state.pendingOffer;
  if (state.funds < signingFee) {
    els.offerErrorMsg.textContent = `契約金（${formatYen(signingFee)}）に対して資金が不足しています。`;
    els.offerErrorMsg.hidden = false;
    return;
  }

  state.funds -= signingFee;
  const newMember = {
    id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
    name: state.currentCandidate.fullName,
    age: state.currentCandidate.age,
    baseSalary: salary,
    salary,
    fame: 0,
    stamina: state.currentCandidate.stamina,
    totalSales: 0,
    periodFame: 0,
    periodSales: 0,
    periodWorkCounts: {},
    seasonFame: 0,
    seasonSales: 0,
    seasonWorkCounts: {},
    yearFame: 0,
    yearSales: 0,
    yearWorkCounts: {},
    workCount: 0,
    eventBonus: 0,
    idolPowerYearStart: 0,
    // 2月第3週契約 → 翌3月開始の年度にデビュー（初年度は1年目）
    debutYear: getCalendar(state.turn + 2).year,
    debutTurn: state.turn + 2,
    awards: [],
    activeContract: null,
    forcedRest: false,
    offers: [],
    actionProgress: {},
    aptitude: randomAptitudeId(),
    stats: { ...state.currentCandidate.stats }
  };

  refreshMemberOffers(newMember, true);
  state.roster.unshift(newMember);
  saveGame();
  updateAllViews();
  resetAuditionRoom();
}

function showError(msg) {
  els.errorMsg.textContent = msg;
  els.errorMsg.hidden = false;
}

function hideError() {
  els.errorMsg.hidden = true;
}

export function bindAuditionEvents() {
  els.callCandidateBtn.addEventListener("click", startCandidateSummon);
  els.dismissBtn.addEventListener("click", startCandidateSummon);
  els.passBtn.addEventListener("click", handlePassToOffer);
  els.cancelOfferBtn.addEventListener("click", handleCancelOffer);
  els.acceptOfferBtn.addEventListener("click", handleAcceptOffer);
}
