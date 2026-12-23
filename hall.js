import { state, formatYen, formatCalendar } from "./script.js?v=43";
import { getRank } from "./audition.js?v=43";

const els = {
  hallCountBadge: document.getElementById("hallCountBadge"),
  hallList: document.getElementById("hallList"),
  gradModal: document.getElementById("gradModal"),
  gradModalSub: document.getElementById("gradModalSub"),
  gradModalList: document.getElementById("gradModalList"),
  closeGradModalBtn: document.getElementById("closeGradModalBtn")
};

export function checkAndProcessGraduations(currentTurn) {
  const maxStat = state.data.gameConfig.maxStat || 200;
  const careerMap = state.data.graduationCareers || {};
  const graduated = [];
  const remaining = [];

  for (const member of state.roster) {
    let triggeredKey = null;
    for (const def of state.data.statDefs) {
      const val = member.stats?.[def.key] ?? 0;
      if (val >= maxStat) {
        triggeredKey = def.key;
        break;
      }
    }

    const ageGraduation = (member.age || 0) >= 30;
    if (triggeredKey || ageGraduation) {
      if (!triggeredKey) {
        // 30歳での独立は一番高い能力の進路にする
        let bestVal = -1;
        for (const def of state.data.statDefs) {
          const val = member.stats?.[def.key] ?? 0;
          if (val > bestVal) { bestVal = val; triggeredKey = def.key; }
        }
      }
      const career = careerMap[triggeredKey] || "フリータレントとして独立";
      const record = {
        id: member.id,
        name: member.name,
        age: member.age || 15,
        gradTurn: currentTurn,
        career,
        maxStatKey: triggeredKey,
        fame: member.fame || 0,
        totalSales: member.totalSales || 0,
        awards: Array.isArray(member.awards) ? [...member.awards] : [],
        stats: { ...(member.stats || {}) }
      };
      if (!Array.isArray(state.alumni)) state.alumni = [];
      state.alumni.unshift(record);
      graduated.push(record);
      // 卒業した季節・年度の賞レース資格を残す
      if (!Array.isArray(state.awardPool)) state.awardPool = [];
      state.awardPool.push({
        id: member.id,
        name: member.name,
        graduated: true,
        eligibleSeason: true,
        eligibleYear: true,
        stats: { ...(member.stats || {}) },
        fame: member.fame || 0,
        totalSales: member.totalSales || 0,
        workCount: member.workCount || 0,
        eventBonus: member.eventBonus || 0,
        idolPowerYearStart: member.idolPowerYearStart || 0,
        kohakuCount: member.kohakuCount || 0,
        yearKohaku: member.yearKohaku || 0,
        yearHighJob: Boolean(member.yearHighJob),
        debutYear: member.debutYear || 0,
        debutTurn: member.debutTurn || 0,
        seasonFame: member.seasonFame || 0,
        seasonSales: member.seasonSales || 0,
        seasonWorkCounts: { ...(member.seasonWorkCounts || {}) },
        yearFame: member.yearFame || 0,
        yearSales: member.yearSales || 0,
        yearWorkCounts: { ...(member.yearWorkCounts || {}) },
        awards: []
      });
    } else {
      remaining.push(member);
    }
  }

  if (graduated.length > 0) {
    state.roster = remaining;
    renderGradModal(currentTurn, graduated);
  }
}

function renderGradModal(currentTurn, records) {
  if (!els.gradModal || !els.gradModalList) return;

  els.gradModalSub.textContent = `${formatCalendar(currentTurn)}・卒業＆独立`;
  els.gradModalList.innerHTML = "";

  for (const rec of records) {
    const li = document.createElement("li");
    li.className = "award-result-item is-grand";

    const head = document.createElement("div");
    head.className = "award-result-head";

    const name = document.createElement("strong");
    name.className = "award-result-winner";
    name.textContent = `${rec.name}（${rec.age}歳）`;

    const career = document.createElement("span");
    career.className = "award-result-title";
    career.textContent = rec.career;

    head.append(name, career);

    const detail = document.createElement("div");
    detail.className = "award-result-detail";
    const awardCountText = rec.awards.length > 0 ? ` / 受賞 ${rec.awards.length}回` : "";
    detail.textContent = `名声 ${rec.fame} / 累計売上 ${formatYen(rec.totalSales)}${awardCountText}（アイドル名鑑に記録されました）`;

    li.append(head, detail);
    els.gradModalList.appendChild(li);
  }

  els.gradModal.hidden = false;
}

export function renderHallOfFame() {
  if (!els.hallList || !els.hallCountBadge) return;

  const list = Array.isArray(state.alumni) ? state.alumni : [];
  els.hallCountBadge.textContent = `${list.length}名`;
  els.hallList.innerHTML = "";

  if (list.length === 0) {
    const empty = document.createElement("li");
    empty.className = "empty-state";
    empty.textContent = "まだ卒業・独立したアイドルはいません。いずれかの能力を300まで伸ばすか、30歳になると記録されます。";
    els.hallList.appendChild(empty);
    return;
  }

  for (const rec of list) {
    const li = document.createElement("li");
    li.className = "roster-card";

    const top = document.createElement("div");
    top.className = "roster-card-top";

    const identity = document.createElement("div");

    const nameRow = document.createElement("div");
    nameRow.className = "roster-name-row";

    const name = document.createElement("span");
    name.className = "roster-name";
    name.textContent = rec.name;

    const age = document.createElement("span");
    age.className = "roster-age";
    age.textContent = `卒業時 ${rec.age}歳（TURN ${rec.gradTurn}）`;

    nameRow.append(name, age);

    const badges = document.createElement("div");
    badges.className = "roster-badges";

    const careerBadge = document.createElement("span");
    careerBadge.className = "career-badge";
    careerBadge.textContent = rec.career;

    const fameBadge = document.createElement("span");
    fameBadge.className = "fame-badge";
    fameBadge.textContent = `名声 ${rec.fame}`;

    const salesBadge = document.createElement("span");
    salesBadge.className = "sales-badge";
    salesBadge.textContent = `売上 ${formatYen(rec.totalSales)}`;

    badges.append(careerBadge, fameBadge, salesBadge);
    identity.append(nameRow, badges);
    top.appendChild(identity);

    li.appendChild(top);

    // 受賞歴表示エリア
    const awards = Array.isArray(rec.awards) ? rec.awards : [];
    const awardsBox = document.createElement("div");
    awardsBox.className = "hall-awards-row";

    const awardsLabel = document.createElement("span");
    awardsLabel.className = "hall-awards-label";
    awardsLabel.textContent = "受賞歴";
    awardsBox.appendChild(awardsLabel);

    if (awards.length === 0) {
      const none = document.createElement("span");
      none.className = "hall-awards-none";
      none.textContent = "なし";
      awardsBox.appendChild(none);
    } else {
      for (const a of awards) {
        const badge = document.createElement("span");
        badge.className = `award-mini-badge${a.isGrand ? " is-grand" : ""}`;
        badge.textContent = a.label;
        awardsBox.appendChild(badge);
      }
    }

    li.appendChild(awardsBox);

    const miniGrid = document.createElement("div");
    miniGrid.className = "roster-mini-grid";

    for (const def of state.data.statDefs) {
      const val = rec.stats?.[def.key] ?? 0;
      const cell = document.createElement("div");
      cell.className = "mini-stat";

      const lbl = document.createElement("span");
      lbl.textContent = def.label;

      const strong = document.createElement("strong");
      strong.textContent = `${val} (${getRank(val)})`;

      cell.append(lbl, strong);
      miniGrid.appendChild(cell);
    }

    li.appendChild(miniGrid);
    els.hallList.appendChild(li);
  }
}

export function bindHallEvents() {
  if (!els.gradModal || !els.closeGradModalBtn) return;

  els.closeGradModalBtn.addEventListener("click", () => {
    els.gradModal.hidden = true;
  });

  els.gradModal.addEventListener("click", (e) => {
    if (e.target === els.gradModal) {
      els.gradModal.hidden = true;
    }
  });
}
