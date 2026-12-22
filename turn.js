import { state, updateAllViews, saveGame, getCalendar } from "./script.js?v=33";
import { calculateMemberSalary } from "./roster.js?v=33";
import { refreshMemberOffers } from "./offers.js?v=33";
import { processAwardsCeremony } from "./awards.js?v=33";
import { checkAndProcessGraduations } from "./hall.js?v=33";
import { getActionCostMultiplier, getStatGainMultiplier } from "./facilities.js?v=33";
import { processRandomEvent } from "./events.js?v=33";

function roundProbabilistic(value) {
  const floor = Math.floor(value);
  return floor + (Math.random() < value - floor ? 1 : 0);
}

function rollMagnitude(tier) {
  const ranges = state.data.magnitudeRanges;
  const absTier = Math.abs(tier);
  const [min, max] = ranges[String(absTier)] || [1, 3];
  const val = Math.floor(Math.random() * (max - min + 1)) + min;
  return tier >= 0 ? val : -val;
}

function rollStaminaDelta(tier, actionId) {
  const absTier = Math.abs(tier);
  if (tier < 0) {
    const drainRanges = state.data.staminaDrainRanges || { "1": [0, 1], "2": [1, 2], "3": [2, 3] };
    const [min, max] = drainRanges[String(absTier)] || [0, 1];
    const drain = Math.floor(Math.random() * (max - min + 1)) + min;
    return -drain;
  }
  const base = rollMagnitude(tier);
  return roundProbabilistic(base * getStatGainMultiplier(actionId, "stamina"));
}

function rollMoneyMagnitude(tier, actionId) {
  const ranges = state.data.moneyRanges;
  const absTier = Math.abs(tier);
  const [min, max] = ranges[String(absTier)] || [70000, 110000];
  const raw = Math.floor(Math.random() * (max - min + 1)) + min;
  const mult = tier < 0 ? getActionCostMultiplier(actionId) : 1;
  const rounded = Math.round((raw * mult) / 1000) * 1000;
  return tier >= 0 ? rounded : -rounded;
}

function applyActionEffects(member, action, scaleMultiplier = 1, fameOverride = null) {
  const maxStamina = state.data.gameConfig.maxStamina || 100;
  const maxStat = state.data.gameConfig.maxStat || 200;

  for (const [key, tier] of Object.entries(action.effects || {})) {
    if (key === "stamina") continue;
    const baseDelta = rollMagnitude(tier);
    const facMult = baseDelta > 0 ? getStatGainMultiplier(action.id, key) : 1;
    let scaled = baseDelta > 0 ? roundProbabilistic(baseDelta * scaleMultiplier * facMult) : Math.round(baseDelta * scaleMultiplier * facMult);
    if (key === "fame" && fameOverride !== null) scaled = fameOverride;

    if (key === "fame") {
      const prevFame = member.fame || 0;
      const nextFame = Math.max(0, prevFame + scaled);
      const gained = nextFame - prevFame;
      member.fame = nextFame;
      // 契約仕事の期間名声は月ごとに按分計上済み（fameOverride時）。休暇等の減少は期間集計に入れない
      if (gained > 0 && fameOverride === null) {
        member.periodFame = (member.periodFame || 0) + gained;
        member.seasonFame = (member.seasonFame || 0) + gained;
        member.yearFame = (member.yearFame || 0) + gained;
      }
    } else if (member.stats && key in member.stats) {
      member.stats[key] = Math.max(0, Math.min(maxStat, member.stats[key] + scaled));
    }
  }

  member.stamina = Math.max(0, Math.min(maxStamina, member.stamina));
}

function applyStaminaTick(member, action) {
  const maxStamina = state.data.gameConfig.maxStamina || 100;
  const staminaTier = action.effects?.stamina;
  if (typeof staminaTier !== "number") return;

  const delta = rollStaminaDelta(staminaTier, action.id);
  member.stamina = Math.max(0, Math.min(maxStamina, (member.stamina ?? maxStamina) + delta));
}

// 契約の名声上昇分を先に抽選して保持する（期間集計の月按分と実反映を一致させる）
function rollContractFameGain(action, months) {
  const tier = action.effects?.fame;
  if (typeof tier !== "number" || tier === 0) return 0;
  const scale = 1 + (months - 1) * 0.65;
  const baseDelta = rollMagnitude(tier);
  const facMult = baseDelta > 0 ? getStatGainMultiplier(action.id, "fame") : 1;
  return baseDelta > 0
    ? roundProbabilistic(baseDelta * scale * facMult)
    : Math.round(baseDelta * scale * facMult);
}

function settleCompletedContract(member, contract, action) {
  const cfg = state.data.gameConfig;
  const months = contract.months || 1;
  const scale = 1 + (months - 1) * 0.65;

  applyActionEffects(member, action, scale, typeof contract.awardFameTotal === "number" ? contract.awardFameTotal : null);

  const moneyAmount = contract.moneyAmount || 0;
  if (moneyAmount !== 0) {
    state.funds += moneyAmount;
    if (moneyAmount > 0) {
      member.totalSales = (member.totalSales || 0) + moneyAmount;
      // 期間売上は月ごとに按分計上済み
    }
  }

  if (action.earnsMoney) {
    member.workCount = (member.workCount || 0) + 1;
    if (action.id === "kohaku") { member.kohakuCount = (member.kohakuCount || 0) + 1; member.yearKohaku = (member.yearKohaku || 0) + 1; }
    if ((action.requiredFame || 0) >= 300) member.yearHighJob = true;
    // 仕事月数は完了時一括ではなく月ごとに按分する（handleEndTurn側）

    const prog = member.actionProgress[action.id] || { lv: 1, exp: 0 };
    prog.exp += (cfg.expPerWork || 35) * months;
    let reqExp = prog.lv * (cfg.expPerLevel || 100);
    while (prog.exp >= reqExp) {
      prog.exp -= reqExp;
      prog.lv += 1;
      reqExp = prog.lv * (cfg.expPerLevel || 100);
    }
    member.actionProgress[action.id] = prog;
  }
}

function processIdleRestTurn(member, restAction) {
  applyStaminaTick(member, restAction);
  applyActionEffects(member, restAction, 0.5);
  // 待機中の休暇は無料
}

export function handleEndTurn() {
  const cfg = state.data.gameConfig;
  const maxStamina = cfg.maxStamina || 100;
  const autoRestThreshold = cfg.autoRestThreshold ?? 10;
  const cal = getCalendar(state.turn);
  // 加齢は3月第1週のターン終了時（デビュー年度の子は除く）
  const isBirthdayTurn = cal.month === 3 && cal.week === 1;
  // 賞レースは季節末（5・8・11・2月の第4週）終了時。2月は年間賞も同時
  const isAwardTurn = cal.week === 4 && [5, 8, 11, 2].includes(cal.month);
  const actionMap = new Map(state.data.actions.map((a) => [a.id, a]));
  const restAction = actionMap.get("rest");

  for (const member of state.roster) {
    if (!member.actionProgress) member.actionProgress = {};
    if (!Array.isArray(member.offers)) member.offers = [];
    if (typeof member.fame !== "number") member.fame = 0;
    if (typeof member.stamina !== "number") member.stamina = maxStamina;
    if (typeof member.totalSales !== "number") member.totalSales = 0;
    if (typeof member.periodFame !== "number") member.periodFame = 0;
    if (typeof member.periodSales !== "number") member.periodSales = 0;
    if (!member.periodWorkCounts) member.periodWorkCounts = {};
    if (typeof member.seasonFame !== "number") member.seasonFame = 0;
    if (typeof member.seasonSales !== "number") member.seasonSales = 0;
    if (!member.seasonWorkCounts) member.seasonWorkCounts = {};
    if (typeof member.yearFame !== "number") member.yearFame = 0;
    if (typeof member.yearSales !== "number") member.yearSales = 0;
    if (!member.yearWorkCounts) member.yearWorkCounts = {};
    if (typeof member.workCount !== "number") member.workCount = 0;
    if (typeof member.eventBonus !== "number") member.eventBonus = 0;

    if (member.activeContract) {
      const contract = member.activeContract;
      const action = actionMap.get(contract.actionId) || restAction;

      // 月末（第4週終了時）に、その月の仕事月数・期間名声・期間売上を季節・年度へ按分
      if (cal.week === 4 && action.earnsMoney) {
        member.periodWorkCounts[action.id] = (member.periodWorkCounts[action.id] || 0) + 1;
        member.seasonWorkCounts[action.id] = (member.seasonWorkCounts[action.id] || 0) + 1;
        member.yearWorkCounts[action.id] = (member.yearWorkCounts[action.id] || 0) + 1;

        const months = contract.months || 1;
        if (typeof contract.awardFameTotal !== "number") {
          contract.awardFameTotal = rollContractFameGain(action, months);
          contract.allocLog = [];
        }
        const fameShare = contract.awardFameTotal > 0 ? contract.awardFameTotal / months : 0;
        const salesShare = (contract.moneyAmount || 0) > 0 ? contract.moneyAmount / months : 0;
        if (fameShare > 0) {
          member.periodFame = (member.periodFame || 0) + fameShare;
          member.seasonFame = (member.seasonFame || 0) + fameShare;
          member.yearFame = (member.yearFame || 0) + fameShare;
        }
        if (salesShare > 0) {
          member.periodSales = (member.periodSales || 0) + salesShare;
          member.seasonSales = (member.seasonSales || 0) + salesShare;
          member.yearSales = (member.yearSales || 0) + salesShare;
        }
        if (!Array.isArray(contract.allocLog)) contract.allocLog = [];
        contract.allocLog.push({ seasonKey: `${cal.year}-${cal.season}`, year: cal.year, fame: fameShare, sales: salesShare });
      }

      applyStaminaTick(member, action);

      if (member.stamina <= autoRestThreshold && action.id !== "rest") {
        // 倒れて契約が消えたら、計上済みの期間名声・売上を取り消す（判定済みの過去期間は除く）
        if (Array.isArray(contract.allocLog)) {
          const seasonKey = `${cal.year}-${cal.season}`;
          for (const entry of contract.allocLog) {
            if (entry.seasonKey === seasonKey) {
              member.seasonFame = Math.max(0, (member.seasonFame || 0) - entry.fame);
              member.seasonSales = Math.max(0, (member.seasonSales || 0) - entry.sales);
            }
            if (entry.year === cal.year) {
              member.yearFame = Math.max(0, (member.yearFame || 0) - entry.fame);
              member.yearSales = Math.max(0, (member.yearSales || 0) - entry.sales);
              member.periodFame = Math.max(0, (member.periodFame || 0) - entry.fame);
              member.periodSales = Math.max(0, (member.periodSales || 0) - entry.sales);
            }
          }
        }
        member.activeContract = null;
        member.forcedRest = true;
        member.fame = Math.max(0, member.fame - (cfg.collapseFamePenalty || 8));
        state.funds -= cfg.collapsePenaltyFee || 60000;
      } else {
        contract.remainingTurns -= 1;
        if (contract.remainingTurns <= 0) {
          settleCompletedContract(member, contract, action);
          member.activeContract = null;
          member.forcedRest = member.stamina <= autoRestThreshold;
        }
      }
    } else {
      member.forcedRest = false;
      processIdleRestTurn(member, restAction);
    }

    if (isBirthdayTurn && (member.debutYear || 0) < cal.year) {
      member.age = (member.age || 15) + 1;
    }

    member.salary = calculateMemberSalary(member);
    refreshMemberOffers(member, false);
  }

  if (cal.week === 4 && state.roster.length > 0) {
    const salaryPaid = state.roster.reduce((sum, m) => sum + (m.salary || 0), 0);
    state.funds -= salaryPaid;
  }

  if (state.roster.length > 0) {
    processRandomEvent(state.turn);
  }

  if (state.roster.length > 0) {
    checkAndProcessGraduations(state.turn);
  }

  if (isAwardTurn) {
    processAwardsCeremony(state.turn);
  }

  state.turn += 1;
  saveGame();
  updateAllViews();
}
