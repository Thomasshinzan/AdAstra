import { state } from "./script.js?v=30";
import { getActionCostMultiplier, getActionIncomeMultiplier } from "./facilities.js?v=30";

function randomInt(min, max) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

function getActionWeight(member, action) {
  let weight = action.baseWeight || 10;
  const stats = member.stats || {};

  if (action.statWeights) {
    for (const [statKey, factor] of Object.entries(action.statWeights)) {
      const val = stats[statKey] || 0;
      weight += val * factor;
    }
  }

  if (action.lowStaminaBoost && (member.stamina ?? 100) <= 50) {
    const fatigueFactor = (60 - Math.max(0, member.stamina ?? 100)) / 50;
    weight += action.lowStaminaBoost * Math.max(0.2, fatigueFactor);
  }

  if (action.category === "request" && (action.requiredFame || 0) > 0) {
    weight += Math.min(18, (member.fame || 0) * 0.03);
  }

  return Math.max(1, weight);
}

function weightedPick(items, weights) {
  const total = weights.reduce((sum, w) => sum + w, 0);
  if (total <= 0) return items[0];

  let roll = Math.random() * total;
  for (let i = 0; i < items.length; i++) {
    roll -= weights[i];
    if (roll <= 0) return items[i];
  }
  return items[items.length - 1];
}

function getRelevantStatAverage(member, action) {
  const stats = member.stats || {};
  const keys = Object.keys(action.statWeights || {});
  if (keys.length === 0) {
    const vals = Object.values(stats);
    return vals.length ? vals.reduce((s, v) => s + v, 0) / vals.length : 50;
  }
  const sum = keys.reduce((s, k) => s + (stats[k] || 0), 0);
  return sum / keys.length;
}

function calculateOfferMoney(member, action, months) {
  const cfg = state.data.gameConfig;
  const ranges = state.data.moneyRanges;
  const absTier = Math.abs(action.funds || 1);
  const [min, max] = ranges[String(absTier)] || [70000, 110000];
  const baseMonthly = randomInt(min, max);

  const avgStat = getRelevantStatAverage(member, action);
  const fame = member.fame || 0;

  if (action.earnsMoney) {
    const prog = member.actionProgress?.[action.id] || { lv: 1, exp: 0 };
    const baseMult = cfg.requestRewardMultiplier || 2.2;
    const statBonus = 1 + (avgStat / 100) * 1.0;
    const fameBonus = 1 + Math.min(2.0, fame / 100);
    const lvBonus = 1 + (prog.lv - 1) * (cfg.actionLvBonusRate || 0.35);
    const facilityMult = getActionIncomeMultiplier(action.id);
    const total = baseMonthly * baseMult * months * statBonus * fameBonus * lvBonus * facilityMult;
    return Math.round(total / 1000) * 1000;
  }

  if (!action.funds) return 0;
  const luxuryFactor = 1 + (avgStat / 100) * 0.45 + Math.min(0.8, fame / 400);
  const costMult = getActionCostMultiplier(action.id);
  const totalCost = baseMonthly * months * luxuryFactor * costMult;
  return -(Math.round(totalCost / 1000) * 1000);
}

export function createOfferForMember(member) {
  const cfg = state.data.gameConfig;
  const fame = member.fame || 0;
  const actions = Array.isArray(state.data.actions) ? state.data.actions : [];

  const existingIds = new Set((member.offers || []).map((o) => o.actionId));
  let candidates = actions.filter(
    (a) => fame >= (a.requiredFame || 0) && (a.maxFame == null || fame <= a.maxFame) && !existingIds.has(a.id)
  );
  if (candidates.length === 0) {
    candidates = actions.filter((a) => fame >= (a.requiredFame || 0) && (a.maxFame == null || fame <= a.maxFame));
  }
  if (candidates.length === 0) return null;

  const weights = candidates.map((a) => getActionWeight(member, a));
  const chosen = weightedPick(candidates, weights);

  const minM = chosen.minMonths || 1;
  const maxM = chosen.maxMonths || 2;
  const months = randomInt(minM, maxM);
  const totalTurns = months * (cfg.turnsPerMonth || 4);
  const moneyAmount = calculateOfferMoney(member, chosen, months);
  const expiresIn = randomInt(
    cfg.offerMinExpireTurns || 2,
    cfg.offerMaxExpireTurns || 4
  );

  return {
    offerId: `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    actionId: chosen.id,
    category: chosen.category || (chosen.earnsMoney ? "request" : "proposal"),
    months,
    totalTurns,
    moneyAmount,
    expiresIn
  };
}

export function refreshMemberOffers(member, forceInitial = false) {
  const cfg = state.data.gameConfig;
  const maxOffers = cfg.maxOffersPerIdol || 4;
  if (!Array.isArray(member.offers)) member.offers = [];

  if (forceInitial) {
    const first = createOfferForMember(member);
    if (first) member.offers.push(first);
    const second = createOfferForMember(member);
    if (second) member.offers.push(second);
    return;
  }

  const actionMap = new Map((state.data.actions || []).map((a) => [a.id, a]));
  const fame = member.fame || 0;
  member.offers = member.offers
    .map((o) => ({ ...o, expiresIn: (o.expiresIn || 1) - 1 }))
    .filter((o) => {
      if (o.expiresIn <= 0) return false;
      const act = actionMap.get(o.actionId);
      if (!act) return false;
      return fame >= (act.requiredFame || 0) && (act.maxFame == null || fame <= act.maxFame);
    });

  if (member.offers.length < maxOffers) {
    const chance = cfg.newOfferChance ?? 0.78;
    if (Math.random() < chance) {
      const offer = createOfferForMember(member);
      if (offer) member.offers.push(offer);
    }
  }
}
