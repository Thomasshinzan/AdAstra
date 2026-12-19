import {
  state,
  formatYen,
  updateAllViews,
  saveGame
} from "./script.js?v=2";

const els = {
  facilitiesCountBadge: document.getElementById("facilitiesCountBadge"),
  facilitiesList: document.getElementById("facilitiesList"),
  facilitiesMsg: document.getElementById("facilitiesMsg")
};

export function hasFacility(facilityId) {
  return Array.isArray(state.facilities) && state.facilities.includes(facilityId);
}

export function getActionCostMultiplier(actionId) {
  const facilities = Array.isArray(state.data?.facilities) ? state.data.facilities : [];
  let mult = 1;
  for (const fac of facilities) {
    if (!hasFacility(fac.id)) continue;
    const fx = fac.effects || {};
    if (fx.costReduction && typeof fx.costReduction[actionId] === "number") {
      mult *= 1 - fx.costReduction[actionId];
    }
  }
  return Math.max(0.1, mult);
}

export function getActionIncomeMultiplier(actionId) {
  const facilities = Array.isArray(state.data?.facilities) ? state.data.facilities : [];
  let bonus = 0;
  for (const fac of facilities) {
    if (!hasFacility(fac.id)) continue;
    const fx = fac.effects || {};
    if (typeof fx.allWorkIncomeBonus === "number") {
      bonus += fx.allWorkIncomeBonus;
    }
    if (fx.workIncomeBonus && typeof fx.workIncomeBonus[actionId] === "number") {
      bonus += fx.workIncomeBonus[actionId];
    }
  }
  return 1 + bonus;
}

export function getStatGainMultiplier(actionId, statKey) {
  const facilities = Array.isArray(state.data?.facilities) ? state.data.facilities : [];
  let bonus = 0;
  for (const fac of facilities) {
    if (!hasFacility(fac.id)) continue;
    const fx = fac.effects || {};
    if (
      fx.statGainBonus &&
      fx.statGainBonus[actionId] &&
      typeof fx.statGainBonus[actionId][statKey] === "number"
    ) {
      bonus += fx.statGainBonus[actionId][statKey];
    }
  }
  return 1 + bonus;
}

export function getAuditionStatMultiplier() {
  const facilities = Array.isArray(state.data?.facilities) ? state.data.facilities : [];
  let bonus = 0;
  for (const fac of facilities) {
    if (!hasFacility(fac.id)) continue;
    const fx = fac.effects || {};
    if (typeof fx.auditionStatBonus === "number") {
      bonus += fx.auditionStatBonus;
    }
  }
  return 1 + bonus;
}

function showMsg(text) {
  if (!els.facilitiesMsg) return;
  els.facilitiesMsg.textContent = text;
  els.facilitiesMsg.hidden = false;
}

export function renderFacilities() {
  if (!els.facilitiesList || !els.facilitiesCountBadge) return;

  const list = Array.isArray(state.data?.facilities) ? state.data.facilities : [];
  const ownedCount = list.filter((f) => hasFacility(f.id)).length;
  els.facilitiesCountBadge.textContent = `${ownedCount} / ${list.length}`;
  els.facilitiesList.innerHTML = "";

  for (const fac of list) {
    const owned = hasFacility(fac.id);
    const li = document.createElement("li");
    li.className = "roster-card";

    const top = document.createElement("div");
    top.className = "roster-card-top";

    const info = document.createElement("div");

    const name = document.createElement("div");
    name.className = "roster-name";
    name.textContent = fac.label;

    const desc = document.createElement("div");
    desc.className = "roster-age";
    desc.textContent = fac.desc;

    info.append(name, desc);

    const statusBadge = document.createElement("span");
    statusBadge.className = owned ? "fame-badge" : "salary-badge";
    statusBadge.textContent = owned ? "保有済" : formatYen(fac.cost);

    top.append(info, statusBadge);
    li.appendChild(top);

    if (!owned) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "btn btn-primary";
      btn.textContent = `購入する（${formatYen(fac.cost)}）`;
      btn.dataset.buyFacilityId = fac.id;
      if (state.funds < fac.cost) {
        btn.disabled = true;
        btn.style.opacity = "0.5";
      }
      li.appendChild(btn);
    }

    els.facilitiesList.appendChild(li);
  }
}

export function bindFacilitiesEvents() {
  if (!els.facilitiesList) return;

  els.facilitiesList.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-buy-facility-id]");
    if (!btn) return;

    const facId = btn.dataset.buyFacilityId;
    const fac = (state.data?.facilities || []).find((f) => f.id === facId);
    if (!fac || hasFacility(facId)) return;

    if (state.funds < fac.cost) {
      showMsg("資金が不足しています。");
      return;
    }

    state.funds -= fac.cost;
    if (!Array.isArray(state.facilities)) state.facilities = [];
    state.facilities.push(facId);
    saveGame();
    updateAllViews();
    showMsg(`「${fac.label}」を購入しました！`);
  });
}
