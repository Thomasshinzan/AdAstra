import { state, updateAllViews, saveGame } from "./script.js?v=12";
import { calculateMemberSalary } from "./roster.js?v=12";
import { refreshMemberOffers } from "./offers.js?v=12";
import { processAwardsCeremony } from "./awards.js?v=12";
import { checkAndProcessGraduations } from "./hall.js?v=12";
import { getActionCostMultiplier, getStatGainMultiplier } from "./facilities.js?v=12";
import { processRandomEvent } from "./events.js?v=12";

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

function applyActionEffects(member, action, scaleMultiplier = 1) {
  const maxStamina = state.data.gameConfig.maxStamina || 100;
  const maxStat = state.data.gameConfig.maxStat || 200;

  for (const [key, tier] of Object.entries(action.effects || {})) {
    if (key === "stamina") continue;
    const baseDelta = rollMagnitude(tier);
    const facMult = baseDelta > 0 ? getStatGainMultiplier(action.id, key) : 1;
    const scaled = baseDelta > 0 ? roundProbabilistic(baseDelta * scaleMultiplier * facMult) : Math.round(baseDelta * scaleMultiplier * facMult);

    if (key === "fame") {
      const prevFame = member.fame || 0;
      const nextFame = Math.max(0, prevFame + scaled);
      const gained = nextFame - prevFame;
      member.fame = nextFame;
      if (gained > 0) {
        member.periodFame = (member.periodFame || 0) + gained;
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

function settleCompletedContract(member, contract, action) {
  const cfg = state.data.gameConfig;
  const months = contract.months || 1;
  const scale = 1 + (months - 1) * 0.65;

  applyActionEffects(member, action, scale);

  const moneyAmount = contract.moneyAmount || 0;
  if (moneyAmount !== 0) {
    state.funds += moneyAmount;
    if (moneyAmount > 0) {
      member.totalSales = (member.totalSales || 0) + moneyAmount;
      member.periodSales = (member.periodSales || 0) + moneyAmount;
    }
  }

  if (action.earnsMoney) {
    if (!member.periodWorkCounts) member.periodWorkCounts = {};
    member.periodWorkCounts[action.id] = (member.periodWorkCounts[action.id] || 0) + months;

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
  const turnsPerYear = cfg.turnsPerYear || 48;
  const awardInterval = cfg.awardIntervalTurns || 60;
  const isBirthdayTurn = state.turn % turnsPerYear === 0;
  const isAwardTurn = state.turn % awardInterval === 0;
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

    if (member.activeContract) {
      const contract = member.activeContract;
      const action = actionMap.get(contract.actionId) || restAction;

      applyStaminaTick(member, action);

      if (member.stamina <= autoRestThreshold && action.id !== "rest") {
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

    if (isBirthdayTurn) {
      member.age = (member.age || 15) + 1;
    }

    member.salary = calculateMemberSalary(member);
    refreshMemberOffers(member, false);
  }

  if (state.turn % cfg.salaryIntervalTurns === 0 && state.roster.length > 0) {
    const salaryPaid = state.roster.reduce((sum, m) => sum + (m.salary || 0), 0);
    state.funds -= salaryPaid;
  }

  if (isAwardTurn && state.roster.length > 0) {
    processAwardsCeremony(state.turn);
  }

  if (state.roster.length > 0) {
    processRandomEvent(state.turn);
  }

  if (state.roster.length > 0) {
    checkAndProcessGraduations(state.turn);
  }

  state.turn += 1;
  saveGame();
  updateAllViews();
}
