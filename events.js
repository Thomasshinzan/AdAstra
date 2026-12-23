import { state, formatYen, cancelContractAllocations } from "./script.js?v=41";

const els = {
  eventModal: document.getElementById("eventModal"),
  eventModalSub: document.getElementById("eventModalSub"),
  eventModalTitle: document.getElementById("eventModalTitle"),
  eventModalBody: document.getElementById("eventModalBody"),
  closeEventModalBtn: document.getElementById("closeEventModalBtn")
};

function pickRandom(list) {
  return list[Math.floor(Math.random() * list.length)];
}

export function processRandomEvent(currentTurn) {
  const cfg = state.data.gameConfig || {};
  const chance = cfg.randomEventChance ?? 0.05;
  const events = Array.isArray(state.data.randomEvents) ? state.data.randomEvents : [];

  if (state.roster.length === 0 || events.length === 0) return;
  if (Math.random() >= chance) return;

  const target = pickRandom(state.roster);
  const ev = pickRandom(events);
  const maxStamina = cfg.maxStamina || 100;
  const maxStat = cfg.maxStat || 200;
  const fx = ev.effects || {};
  const notes = [];

  if (typeof fx.fame === "number" && fx.fame !== 0) {
    const prev = target.fame || 0;
    const next = Math.max(0, prev + fx.fame);
    target.fame = next;
    if (fx.fame > 0) {
      target.periodFame = (target.periodFame || 0) + (next - prev);
      target.seasonFame = (target.seasonFame || 0) + (next - prev);
      target.yearFame = (target.yearFame || 0) + (next - prev);
      notes.push(`名声 +${fx.fame}`);
    } else {
      notes.push(`名声 ${fx.fame}`);
    }
  }

  if (typeof fx.funds === "number" && fx.funds !== 0) {
    state.funds += fx.funds;
    if (fx.funds > 0) {
      target.totalSales = (target.totalSales || 0) + fx.funds;
      target.periodSales = (target.periodSales || 0) + fx.funds;
      target.seasonSales = (target.seasonSales || 0) + fx.funds;
      target.yearSales = (target.yearSales || 0) + fx.funds;
      notes.push(`資金 +${formatYen(fx.funds)}`);
    } else {
      notes.push(`資金 ${formatYen(fx.funds)}`);
    }
  }

  if (typeof fx.randomStat === "number" && fx.randomStat !== 0) {
    const statDefs = Array.isArray(state.data.statDefs) ? state.data.statDefs : [];
    if (statDefs.length > 0) {
      const def = pickRandom(statDefs);
      const prev = target.stats?.[def.key] ?? 0;
      target.stats[def.key] = Math.max(0, Math.min(maxStat, prev + fx.randomStat));
      const sign = fx.randomStat > 0 ? "+" : "";
      notes.push(`${def.label} ${sign}${fx.randomStat}`);
    }
  }

  if (fx.setStamina === 0) {
    target.stamina = 0;
    if (target.activeContract) {
      cancelContractAllocations(target, target.activeContract);
      target.activeContract = null;
    }
    target.forcedRest = true;
    notes.push("体力 0（強制休養・ペナルティなし）");
  } else if (typeof fx.stamina === "number" && fx.stamina !== 0) {
    target.stamina = Math.max(0, Math.min(maxStamina, (target.stamina ?? maxStamina) + fx.stamina));
    const sign = fx.stamina > 0 ? "+" : "";
    notes.push(`体力 ${sign}${fx.stamina}`);
  }

  target.eventBonus = (target.eventBonus || 0) + (ev.type === "positive" ? 20 : -20);
  renderEventModal(currentTurn, target, ev, notes);
}

function renderEventModal(currentTurn, target, ev, notes) {
  if (!els.eventModal || !els.eventModalBody) return;

  const isPositive = ev.type === "positive";
  els.eventModalSub.textContent = `TURN ${currentTurn}・${isPositive ? "ポジティブイベント" : "ネガティブイベント"}`;
  els.eventModalTitle.textContent = `${ev.label}（${target.name}）`;
  els.eventModalBody.innerHTML = "";

  const li = document.createElement("li");
  li.className = `award-result-item${isPositive ? " is-grand" : ""}`;

  const desc = document.createElement("div");
  desc.className = "award-result-winner";
  desc.textContent = ev.desc;

  const detail = document.createElement("div");
  detail.className = "award-result-detail";
  detail.textContent = notes.join(" / ");

  li.append(desc, detail);
  els.eventModalBody.appendChild(li);
  els.eventModal.hidden = false;
}

export function bindEventModalEvents() {
  if (!els.eventModal || !els.closeEventModalBtn) return;

  els.closeEventModalBtn.addEventListener("click", () => {
    els.eventModal.hidden = true;
  });

  els.eventModal.addEventListener("click", (e) => {
    if (e.target === els.eventModal) {
      els.eventModal.hidden = true;
    }
  });
}
