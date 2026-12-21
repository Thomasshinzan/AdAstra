import { state, formatYen } from "./script.js?v=16";

const RIVAL_AGENCIES = [
  "月影プロ",
  "スターライト芸能",
  "蒼天プロダクション",
  "茜屋オフィス",
  "ノヴァエンターテインメント",
  "白鳥企画"
];

const els = {
  awardModal: document.getElementById("awardModal"),
  awardModalSub: document.getElementById("awardModalSub"),
  awardModalList: document.getElementById("awardModalList"),
  closeAwardModalBtn: document.getElementById("closeAwardModalBtn")
};

function randomInt(min, max) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

function pickRandom(list) {
  return list[Math.floor(Math.random() * list.length)];
}

function generateRivalName() {
  const surname = pickRandom(state.data.surnamesTop100 || ["星野", "天野", "如月"]);
  const givenPool = [
    ...(state.data.kanji2 || []),
    ...(state.data.kanji1 || []),
    ...(state.data.hiragana || [])
  ];
  const given = givenPool.length > 0 ? pickRandom(givenPool) : "結菜";
  return `${surname} ${given}`;
}

function createRivalMember(award) {
  const maxStat = state.data.gameConfig.maxStat || 200;
  const stats = {};

  for (const def of state.data.statDefs || []) {
    stats[def.key] = randomInt(100, 160);
  }

  // 部門賞の対象ステータスに特化ボーナス（上限200）
  if (Array.isArray(award.stats)) {
    for (const statKey of award.stats) {
      if (statKey in stats) {
        stats[statKey] = Math.min(maxStat, stats[statKey] + randomInt(15, 35));
      }
    }
  }

  // 部門賞の対象仕事月数（固定レンジ・インフレなし）
  const periodWorkCounts = {};
  if (Array.isArray(award.actions) && award.actions.length > 0) {
    let totalMonths = randomInt(2, 6);
    while (totalMonths > 0) {
      const actId = pickRandom(award.actions);
      periodWorkCounts[actId] = (periodWorkCounts[actId] || 0) + 1;
      totalMonths -= 1;
    }
  }

  return {
    name: generateRivalName(),
    agency: pickRandom(RIVAL_AGENCIES),
    isRival: true,
    stats,
    periodFame: randomInt(20, 65),
    periodSales: randomInt(120, 420) * 10000,
    periodWorkCounts
  };
}

function calcAwardScore(member, award) {
  if (award.type === "grand") {
    const pFame = member.periodFame || 0;
    const pSales = member.periodSales || 0;
    return pFame * 1000 + Math.floor(pSales / 10000);
  }

  let score = 0;
  for (const statKey of award.stats || []) {
    score += (member.stats?.[statKey] || 0) * 10;
  }

  const workCounts = member.periodWorkCounts || {};
  for (const actId of award.actions || []) {
    score += (workCounts[actId] || 0) * 500;
  }

  return score;
}

export function processAwardsCeremony(ceremonyTurn) {
  const awardsList = Array.isArray(state.data.awards) ? state.data.awards : [];
  if (state.roster.length === 0 || awardsList.length === 0) return;

  const edition = Math.max(1, Math.floor(ceremonyTurn / (state.data.gameConfig.awardIntervalTurns || 60)));
  const rivalCount = state.roster.length;
  const results = [];

  for (const award of awardsList) {
    const rivals = Array.from({ length: rivalCount }, () => createRivalMember(award));
    const entrants = [...state.roster, ...rivals].map((member) => ({
      member,
      score: calcAwardScore(member, award)
    }));

    entrants.sort((a, b) => b.score - a.score);
    const topEntry = entrants[0];
    const winner = topEntry.member;
    const isPlayerWin = !winner.isRival;

    let playerBestRank = -1;
    let playerBestEntry = null;
    for (let i = 0; i < entrants.length; i++) {
      if (!entrants[i].member.isRival) {
        playerBestRank = i + 1;
        playerBestEntry = entrants[i];
        break;
      }
    }

    if (isPlayerWin) {
      if (!Array.isArray(winner.awards)) winner.awards = [];
      winner.awards.push({
        edition,
        turn: ceremonyTurn,
        label: award.label,
        isGrand: award.id === "grandPrix"
      });

      winner.fame = (winner.fame || 0) + (award.fameBonus || 0);
      winner.totalSales = (winner.totalSales || 0) + (award.prize || 0);
      state.funds += award.prize || 0;
    }

    results.push({
      label: award.label,
      isGrand: award.id === "grandPrix",
      isPlayerWin,
      winnerName: winner.name,
      winnerAgency: winner.isRival ? winner.agency : "自社",
      winnerScore: topEntry.score,
      prize: award.prize || 0,
      fameBonus: award.fameBonus || 0,
      periodFame: winner.periodFame || 0,
      periodSales: winner.periodSales || 0,
      playerBestName: playerBestEntry ? playerBestEntry.member.name : "",
      playerBestRank,
      scoreDiff: playerBestEntry ? Math.max(0, topEntry.score - playerBestEntry.score) : 0
    });
  }

  // 次の60ターン向けに期間集計をリセット
  for (const member of state.roster) {
    member.periodFame = 0;
    member.periodSales = 0;
    member.periodWorkCounts = {};
  }

  renderAwardModal(ceremonyTurn, results);
}

function renderAwardModal(ceremonyTurn, results) {
  if (!els.awardModal || !els.awardModalList) return;

  const edition = Math.max(1, Math.floor(ceremonyTurn / (state.data.gameConfig.awardIntervalTurns || 60)));
  els.awardModalSub.textContent = `第${edition}回（TURN ${ceremonyTurn}）`;
  els.awardModalList.innerHTML = "";

  for (const r of results) {
    const li = document.createElement("li");
    li.className = `award-result-item${r.isGrand ? " is-grand" : ""}`;

    const head = document.createElement("div");
    head.className = "award-result-head";

    const title = document.createElement("span");
    title.className = "award-result-title";
    title.textContent = r.label;

    const winner = document.createElement("strong");
    winner.className = "award-result-winner";
    winner.textContent = r.isPlayerWin
      ? `${r.winnerName}（自社受賞!）`
      : `${r.winnerName}（${r.winnerAgency}）`;

    head.append(title, winner);

    const detail = document.createElement("div");
    detail.className = "award-result-detail";
    if (r.isPlayerWin) {
      const rewardText = `賞金 +${formatYen(r.prize)} / 名声 +${r.fameBonus}`;
      detail.textContent = r.isGrand
        ? `${rewardText}（期間名声+${r.periodFame} / 売上${formatYen(r.periodSales)}）`
        : rewardText;
    } else {
      detail.textContent = `自社最高: ${r.playerBestName}（${r.playerBestRank}位・差 ${r.scoreDiff}pt）`;
    }

    li.append(head, detail);
    els.awardModalList.appendChild(li);
  }

  els.awardModal.hidden = false;
}

export function bindAwardEvents() {
  if (!els.awardModal || !els.closeAwardModalBtn) return;

  els.closeAwardModalBtn.addEventListener("click", () => {
    els.awardModal.hidden = true;
  });

  els.awardModal.addEventListener("click", (e) => {
    if (e.target === els.awardModal) {
      els.awardModal.hidden = true;
    }
  });
}
