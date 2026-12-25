import { state, formatYen, formatCalendar, saveGame, updateAllViews } from "./script.js?v=47";
import { getRank } from "./audition.js?v=47";
import { calculateMemberSalary } from "./roster.js?v=47";

const els = {
  hallCountBadge: document.getElementById("hallCountBadge"),
  hallList: document.getElementById("hallList"),
  gradModal: document.getElementById("gradModal"),
  gradModalSub: document.getElementById("gradModalSub"),
  gradModalList: document.getElementById("gradModalList"),
  closeGradModalBtn: document.getElementById("closeGradModalBtn")
};

const capQueue = [];
let capShowing = false;

function showNextCapDialog() {
  if (capShowing || capQueue.length === 0) return;
  const { memberId, statKey, statLabel } = capQueue[0];
  const member = state.roster.find((m) => String(m.id) === String(memberId));
  if (!member) { capQueue.shift(); showNextCapDialog(); return; }
  const modal = document.getElementById("capModal");
  const text = document.getElementById("capModalText");
  if (!modal || !text) return;
  capShowing = true;
  const nextMult = (member.salaryMultiplier || 1) * 2;
  const curSalary = calculateMemberSalary(member);
  const nextSalary = Math.round((curSalary * 2) / 1000) * 1000;
  text.textContent = `${member.name}の${statLabel}が300に到達しました。引退しますか？給料を2倍（月給${formatYen(curSalary)}→${formatYen(nextSalary)}）にすれば、別の能力が300に到達するまで残留できます。`;
  modal.hidden = false;
  document.getElementById("capRetireBtn").onclick = () => {
    modal.hidden = true; capShowing = false; capQueue.shift();
    graduateMember(member, statKey, state.turn);
    saveGame(); updateAllViews(); showNextCapDialog();
  };
  document.getElementById("capStayBtn").onclick = () => {
    modal.hidden = true; capShowing = false; capQueue.shift();
    if (!Array.isArray(member.cappedStats)) member.cappedStats = [];
    member.cappedStats.push(statKey);
    member.salaryMultiplier = nextMult;
    member.salary = calculateMemberSalary(member);
    saveGame(); updateAllViews(); showNextCapDialog();
  };
}

function graduateMember(member, triggeredKey, currentTurn) {
  const careerMap = state.data.graduationCareers || {};
  {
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
  }
  state.roster = state.roster.filter((m) => String(m.id) !== String(member.id));
  renderGradModal(currentTurn, [record]);
}

export function checkAndProcessGraduations(currentTurn) {
  const maxStat = state.data.gameConfig.maxStat || 200;
  for (const member of [...state.roster]) {
    if ((member.age || 0) >= 30) {
      let triggeredKey = null; let bestVal = -1;
      for (const def of state.data.statDefs) {
        const val = member.stats?.[def.key] ?? 0;
        if (val > bestVal) { bestVal = val; triggeredKey = def.key; }
      }
      graduateMember(member, triggeredKey, currentTurn);
      continue;
    }
    const capped = Array.isArray(member.cappedStats) ? member.cappedStats : [];
    for (const def of state.data.statDefs) {
      if ((member.stats?.[def.key] ?? 0) >= maxStat && !capped.includes(def.key)) {
        if (!capQueue.some((q) => String(q.memberId) === String(member.id) && q.statKey === def.key)) {
          capQueue.push({ memberId: member.id, statKey: def.key, statLabel: def.label });
        }
      }
    }
  }
  showNextCapDialog();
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
