import {
  state,
  formatYen,
  updateAllViews,
  saveGame
} from "./script.js?v=39";

const els = {
  facilitiesCountBadge: document.getElementById("facilitiesCountBadge"),
  facilitiesList: document.getElementById("facilitiesList"),
  facilitiesMsg: document.getElementById("facilitiesMsg"),
  facilitiesFunds: document.getElementById("facilitiesFunds")
};

export function hasFacility(facilityId) {
  return Array.isArray(state.facilities) && state.facilities.includes(facilityId);
}

export function getFacilityLevel(facilityId) {
  const lv = state.facilityLevels?.[facilityId];
  return typeof lv === "number" ? Math.min(10, Math.max(1, lv)) : 1;
}

function effectScale(facilityId) {
  return getFacilityLevel(facilityId) / 10;
}

export function facilityUpgradeCost(fac) {
  return Math.round((fac.cost * 0.2 * getFacilityLevel(fac.id)) / 10000) * 10000;
}

export function getActionCostMultiplier(actionId) {
  const facilities = Array.isArray(state.data?.facilities) ? state.data.facilities : [];
  let mult = 1;
  for (const fac of facilities) {
    if (!hasFacility(fac.id)) continue;
    const fx = fac.effects || {};
    if (fx.costReduction && typeof fx.costReduction[actionId] === "number") {
      mult *= 1 - fx.costReduction[actionId] * effectScale(fac.id);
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
      bonus += fx.allWorkIncomeBonus * effectScale(fac.id);
    }
    if (fx.workIncomeBonus && typeof fx.workIncomeBonus[actionId] === "number") {
      bonus += fx.workIncomeBonus[actionId] * effectScale(fac.id);
    }
  }
  return 1 + bonus;
}

export function getStatGainMultiplier(actionId, statKey) {
  const facilities = Array.isArray(state.data?.facilities) ? state.data.facilities : [];
  let bonus = 0;
  const allBonuses = [];
  for (const fac of facilities) {
    if (!hasFacility(fac.id)) continue;
    const fx = fac.effects || {};
    if (
      fx.statGainBonus &&
      fx.statGainBonus[actionId] &&
      typeof fx.statGainBonus[actionId][statKey] === "number"
    ) {
      bonus += fx.statGainBonus[actionId][statKey] * effectScale(fac.id);
    }
    if (fx.statGainBonusAll && typeof fx.statGainBonusAll[statKey] === "number") {
      allBonuses.push(fx.statGainBonusAll[statKey] * effectScale(fac.id));
    }
  }
  // 同じ能力の施設が複数ある場合（容姿・知性）は、2つ目以降を半分にして上限+45%に抑える
  allBonuses.sort((a, b) => b - a);
  allBonuses.forEach((b, i) => {
    bonus += i === 0 ? b : b / 2;
  });
  return 1 + bonus;
}

export function getAuditionStatMultiplier() {
  const facilities = Array.isArray(state.data?.facilities) ? state.data.facilities : [];
  let bonus = 0;
  for (const fac of facilities) {
    if (!hasFacility(fac.id)) continue;
    const fx = fac.effects || {};
    if (typeof fx.auditionStatBonus === "number") {
      bonus += fx.auditionStatBonus * effectScale(fac.id);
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

  if (els.facilitiesFunds) els.facilitiesFunds.textContent = formatYen(state.funds);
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
    desc.textContent = owned ? `${fac.desc}（現在Lv${getFacilityLevel(fac.id)}：効果${getFacilityLevel(fac.id) * 10}%）` : `${fac.desc}（Lv10で最大効果）`;

    info.append(name, desc);

    const statusBadge = document.createElement("span");
    statusBadge.className = owned ? "fame-badge" : "salary-badge";
    statusBadge.textContent = owned ? `Lv${getFacilityLevel(fac.id)} / 10` : formatYen(fac.cost);

    top.append(info, statusBadge);
    li.appendChild(top);

    if (owned && getFacilityLevel(fac.id) < 10) {
      const upCost = facilityUpgradeCost(fac);
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "btn btn-primary";
      btn.textContent = `Lv${getFacilityLevel(fac.id) + 1}に上げる（${formatYen(upCost)}）`;
      btn.dataset.upgradeFacilityId = fac.id;
      if (state.funds < upCost) {
        btn.disabled = true;
        btn.style.opacity = "0.5";
      }
      li.appendChild(btn);
    }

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
    const upBtn = e.target.closest("[data-upgrade-facility-id]");
    if (upBtn) {
      const fac = (state.data?.facilities || []).find((f) => f.id === upBtn.dataset.upgradeFacilityId);
      if (!fac || !hasFacility(fac.id) || getFacilityLevel(fac.id) >= 10) return;
      const upCost = facilityUpgradeCost(fac);
      if (state.funds < upCost) {
        showMsg("資金が不足しています。");
        return;
      }
      state.funds -= upCost;
      if (!state.facilityLevels) state.facilityLevels = {};
      state.facilityLevels[fac.id] = getFacilityLevel(fac.id) + 1;
      saveGame();
      updateAllViews();
      showMsg(`「${fac.label}」がLv${state.facilityLevels[fac.id]}になりました！`);
      return;
    }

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
    if (!state.facilityLevels) state.facilityLevels = {};
    state.facilityLevels[facId] = 1;
    saveGame();
    updateAllViews();
    showMsg(`「${fac.label}」を購入しました！`);
  });
}
