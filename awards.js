import { state, formatYen, getCalendar, SEASON_LABELS, calcIdolPower } from "./script.js?v=47";

const RIVAL_AGENCIES = [
  "月影プロ",
  "スターライト芸能",
  "蒼天プロダクション",
  "茜屋オフィス",
  "ノヴァエンターテインメント",
  "白鳥企画"
];

const SEASONS = ["spring", "summer", "autumn", "winter"];

// 部門賞の定義は data.json の awards（grandPrix 以外）を流用する
function categoryDefs() {
  const list = Array.isArray(state.data?.awards) ? state.data.awards : [];
  return list.filter((a) => a.type === "statWork");
}

// トロフィー31種の定義（季節賞20 + 新人賞5 + 年間グランプリ5 + スーパーアイドル大賞1）
export function getTrophyDefs() {
  const cats = categoryDefs();
  const defs = [];
  for (const season of SEASONS) {
    for (const cat of cats) {
      defs.push({
        key: `season_${season}_${cat.id}`,
        group: "季節賞",
        label: `${SEASON_LABELS[season]} ${cat.label}`
      });
    }
    defs.push({
      key: `season_${season}_grand`,
      group: "季節賞",
      label: `${SEASON_LABELS[season]}の大賞`
    });
  }
  for (const cat of cats) {
    defs.push({ key: `rookie_${cat.id}`, group: "新人賞", label: `新人 ${cat.label}` });
  }
  defs.push({ key: "rookie_grand", group: "新人賞", label: "新人大賞" });
  for (const cat of cats) {
    defs.push({ key: `annual_${cat.id}`, group: "年間グランプリ", label: `年間 ${cat.label}` });
  }
  defs.push({ key: "annual_grand", group: "年間グランプリ", label: "年間グランプリ大賞" });
  defs.push({ key: "super", group: "スーパーアイドル大賞", label: "スーパーアイドル大賞" });
  return defs;
}

const els = {
  awardModal: document.getElementById("awardModal"),
  awardModalSub: document.getElementById("awardModalSub"),
  awardModalTitle: document.getElementById("awardModalTitle"),
  awardModalList: document.getElementById("awardModalList"),
  closeAwardModalBtn: document.getElementById("closeAwardModalBtn"),
  trophyCountBadge: document.getElementById("trophyCountBadge"),
  trophyCompleteMsg: document.getElementById("trophyCompleteMsg"),
  trophyList: document.getElementById("trophyList")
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

// ライバルの強さは期間で段階付け（季節 < 新人 < 年間）
const RIVAL_TIERS = {
  seasonal: { fame: [8, 20], sales: [40, 160], work: [1, 3], stat: [120, 175], catBonus: [15, 35] },
  rookie: { fame: [8, 25], sales: [40, 200], work: [1, 4], stat: [120, 180], catBonus: [20, 40] },
  annual: { fame: [30, 65], sales: [150, 500], work: [3, 6], stat: [150, 210], catBonus: [25, 45] }
};

function createRivalMember(cat, tier) {
  const maxStat = state.data.gameConfig.maxStat || 300;
  const range = RIVAL_TIERS[tier] || RIVAL_TIERS.annual;
  const stats = {};

  for (const def of state.data.statDefs || []) {
    stats[def.key] = randomInt(range.stat[0], range.stat[1]);
  }
  if (cat && Array.isArray(cat.stats)) {
    for (const statKey of cat.stats) {
      if (statKey in stats) {
        stats[statKey] = Math.min(maxStat, stats[statKey] + randomInt(range.catBonus[0], range.catBonus[1]));
      }
    }
  }

  const workCounts = {};
  if (cat && Array.isArray(cat.actions) && cat.actions.length > 0) {
    let totalMonths = randomInt(range.work[0], range.work[1]);
    while (totalMonths > 0) {
      const actId = pickRandom(cat.actions);
      workCounts[actId] = (workCounts[actId] || 0) + 1;
      totalMonths -= 1;
    }
  }

  return {
    name: generateRivalName(),
    agency: pickRandom(RIVAL_AGENCIES),
    isRival: true,
    stats,
    periodFame: randomInt(range.fame[0], range.fame[1]),
    periodSales: randomInt(range.sales[0], range.sales[1]) * 10000,
    periodWorkCounts: workCounts,
    superScore: randomInt(120, 260)
  };
}

// 期間集計を賞判定用に正規化する（season / year）
function periodView(member, period) {
  if (member.isRival) {
    return {
      fame: member.periodFame || 0,
      sales: member.periodSales || 0,
      workCounts: member.periodWorkCounts || {}
    };
  }
  if (period === "season") {
    return {
      fame: member.seasonFame || 0,
      sales: member.seasonSales || 0,
      workCounts: member.seasonWorkCounts || {}
    };
  }
  return {
    fame: member.yearFame || 0,
    sales: member.yearSales || 0,
    workCounts: member.yearWorkCounts || {}
  };
}

function calcCategoryScore(member, cat, period) {
  let score = 0;
  const statKeys = cat.stats || [];
  if (statKeys.length > 0) {
    // 2能力部門（音楽・バラエティ）は高い方を重く見る（偏りで不利になりすぎないように）
    const vals = statKeys.map((k) => member.stats?.[k] || 0).sort((a, b) => b - a);
    const statValue = vals.length === 1 ? vals[0] : vals[0] * 0.6 + vals[1] * 0.4;
    score += statValue * 10;
  }
  const workCounts = periodView(member, period).workCounts;
  for (const actId of cat.actions || []) {
    score += (workCounts[actId] || 0) * 700;
  }
  return score;
}

function calcGrandScore(member, period) {
  const view = periodView(member, period);
  return view.fame * 1000 + Math.floor(view.sales / 10000);
}

function isEligible(member, ceremonyTurn) {
  // デビュー前（契約直後の2月表彰など）は対象外
  return (member.debutTurn || 0) <= ceremonyTurn;
}

function playerEntrants(ceremonyTurn, period, fiscalYear, rookieOnly, cat) {
  const pool = Array.isArray(state.awardPool) ? state.awardPool : [];
  const candidates = [
    ...state.roster,
    ...pool.filter((m) => (period === "season" ? m.eligibleSeason : m.eligibleYear))
  ];
  return candidates.filter((m) => {
    if (!isEligible(m, ceremonyTurn)) return false;
    if (rookieOnly && m.debutYear !== fiscalYear) return false;
    if (cat) {
      const wc = periodView(m, period).workCounts;
      if (!(cat.actions || []).some((id) => (wc[id] || 0) > 0)) return false;
    }
    return true;
  });
}

function judgeAward({ key, label, fullLabel, section, prize, fameBonus, isGrand, entrants, scoreFn, period, fiscalYear, ceremonyTurn, superInfo, cat }) {
  const scored = entrants.map((member) => ({ member, score: scoreFn(member) }));
  scored.sort((a, b) => b.score - a.score);
  const top = scored[0];
  const winner = top.member;
  const isPlayerWin = !winner.isRival;

  let playerBest = null;
  for (let i = 0; i < scored.length; i++) {
    if (!scored[i].member.isRival) {
      playerBest = { entry: scored[i], rank: i + 1 };
      break;
    }
  }

  if (isPlayerWin) {
    const awardRecord = {
      turn: ceremonyTurn,
      label: fullLabel,
      isGrand: Boolean(isGrand)
    };
    if (!Array.isArray(winner.awards)) winner.awards = [];
    winner.awards.push(awardRecord);

    // 卒業済み（プール）の受賞は名鑑側の受賞歴にも反映する
    if (winner.graduated) {
      const rec = (state.alumni || []).find((a) => String(a.id) === String(winner.id));
      if (rec) {
        if (!Array.isArray(rec.awards)) rec.awards = [];
        rec.awards.push(awardRecord);
      }
    }

    state.funds += prize;
    if (!winner.graduated) {
      winner.fame = (winner.fame || 0) + fameBonus;
      winner.totalSales = (winner.totalSales || 0) + prize;
    }

    if (!state.trophies || typeof state.trophies !== "object") state.trophies = {};
    if (!state.trophies[key]) {
      state.trophies[key] = {
        name: winner.name,
        year: fiscalYear,
        ...(superInfo ? { idolPower: superInfo.idolPower, gain: superInfo.gain } : {})
      };
    }
  }

  const view = periodView(winner, period);
  let catInfo = null;
  if (cat && playerBest) {
    const m = playerBest.entry.member;
    const statKeys = cat.stats || [];
    const vals = statKeys.map((k) => m.stats?.[k] || 0).sort((a, b) => b - a);
    const statAvg = vals.length === 0 ? 0 : vals.length === 1 ? vals[0] : vals[0] * 0.6 + vals[1] * 0.4;
    const wc = periodView(m, period).workCounts;
    const workMonths = (cat.actions || []).reduce((sum, id) => sum + (wc[id] || 0), 0);
    catInfo = { score: playerBest.entry.score, statAvg, workMonths };
  }
  return {
    section,
    label,
    isGrand: Boolean(isGrand),
    isPlayerWin,
    winnerName: winner.name,
    winnerId: winner.id,
    winnerAgency: winner.isRival ? winner.agency : "自社",
    prize,
    fameBonus,
    periodFame: view.fame,
    periodSales: view.sales,
    superInfo: superInfo || null,
    catInfo,
    playerBestName: playerBest ? playerBest.entry.member.name : "",
    playerBestRank: playerBest ? playerBest.rank : -1,
    scoreDiff: playerBest ? Math.max(0, top.score - playerBest.entry.score) : 0
  };
}

// 季節賞（5種）または年間賞（11種）を判定して結果リストを返す
export function processAwardsCeremony(ceremonyTurn) {
  const cal = getCalendar(ceremonyTurn);
  const cats = categoryDefs();
  if (cats.length === 0) return;

  const rivalCount = Math.max(3, state.roster.length);
  const isFebruary = cal.month === 2;
  const results = [];

  // スーパーアイドル大賞のスコアは2月表彰が始まる前の状態で確定させる
  // （同じ表彰式で先に決まった賞の名声・賞金ボーナスの連鎖を防ぐ）
  const superScoreSnapshot = new Map();
  if (isFebruary) {
    for (const m of [...state.roster, ...(state.awardPool || [])]) {
      const gain = calcIdolPower(m) - (m.idolPowerYearStart || 0);
      superScoreSnapshot.set(m.id, {
        score: gain + (m.yearFame || 0) * 2 + (m.yearKohaku || 0) * 50,
        gain,
        yearFame: m.yearFame || 0,
        yearKohaku: m.yearKohaku || 0
      });
    }
  }
  const seasonLabel = cal.seasonLabel;

  // --- 季節賞 ---
  const seasonSection = `${seasonLabel}の季節賞`;
  for (const cat of cats) {
    const rivals = Array.from({ length: rivalCount }, () => createRivalMember(cat, "seasonal"));
    results.push(judgeAward({
      key: `season_${cal.season}_${cat.id}`,
      label: `${seasonLabel} ${cat.label}`,
      fullLabel: `${cal.year}年目 ${seasonLabel} ${cat.label}`,
      section: seasonSection,
      prize: 200000,
      fameBonus: 5,
      isGrand: false,
      entrants: [...playerEntrants(ceremonyTurn, "season", cal.year, false, cat), ...rivals],
      scoreFn: (m) => calcCategoryScore(m, cat, "season"),
      cat,
      period: "season",
      fiscalYear: cal.year,
      ceremonyTurn
    }));
  }
  {
    const rivals = Array.from({ length: rivalCount }, () => createRivalMember(null, "seasonal"));
    results.push(judgeAward({
      key: `season_${cal.season}_grand`,
      label: `${seasonLabel}の大賞`,
      fullLabel: `${cal.year}年目 ${seasonLabel}の大賞`,
      section: seasonSection,
      prize: 500000,
      fameBonus: 10,
      isGrand: true,
      entrants: [...playerEntrants(ceremonyTurn, "season", cal.year, false), ...rivals],
      scoreFn: (m) => calcGrandScore(m, "season"),
      period: "season",
      fiscalYear: cal.year,
      ceremonyTurn
    }));
  }

  // 季節集計をリセット（卒業プールは季節資格を失効）
  for (const member of state.roster) {
    member.seasonFame = 0;
    member.seasonSales = 0;
    member.seasonWorkCounts = {};
  }
  for (const member of state.awardPool || []) {
    member.seasonFame = 0;
    member.seasonSales = 0;
    member.seasonWorkCounts = {};
    member.eligibleSeason = false;
  }

  // --- 年間賞（2月のみ、冬の季節賞と同時） ---
  if (isFebruary) {
    for (const cat of cats) {
      const rivals = Array.from({ length: rivalCount }, () => createRivalMember(cat, "rookie"));
      results.push(judgeAward({
        key: `rookie_${cat.id}`,
        label: `新人 ${cat.label}`,
        fullLabel: `${cal.year}年目 新人 ${cat.label}`,
        section: "新人賞",
        prize: 300000,
        fameBonus: 8,
        isGrand: false,
        entrants: [...playerEntrants(ceremonyTurn, "year", cal.year, true, cat), ...rivals],
        scoreFn: (m) => calcCategoryScore(m, cat, "year"),
        cat,
        period: "year",
        fiscalYear: cal.year,
        ceremonyTurn
      }));
    }
    {
      const rivals = Array.from({ length: rivalCount }, () => createRivalMember(null, "rookie"));
      results.push(judgeAward({
        key: "rookie_grand",
        label: "新人大賞",
        fullLabel: `${cal.year}年目 新人大賞`,
        section: "新人賞",
        prize: 800000,
        fameBonus: 15,
        isGrand: true,
        entrants: [...playerEntrants(ceremonyTurn, "year", cal.year, true), ...rivals],
        scoreFn: (m) => calcGrandScore(m, "year"),
        period: "year",
        fiscalYear: cal.year,
        ceremonyTurn
      }));
    }
    for (const cat of cats) {
      const rivals = Array.from({ length: rivalCount }, () => createRivalMember(cat, "annual"));
      results.push(judgeAward({
        key: `annual_${cat.id}`,
        label: `年間 ${cat.label}`,
        fullLabel: `${cal.year}年目 年間 ${cat.label}`,
        section: "年間グランプリ",
        prize: 800000,
        fameBonus: 20,
        isGrand: false,
        entrants: [...playerEntrants(ceremonyTurn, "year", cal.year, false, cat), ...rivals],
        scoreFn: (m) => calcCategoryScore(m, cat, "year"),
        cat,
        period: "year",
        fiscalYear: cal.year,
        ceremonyTurn
      }));
    }
    {
      const rivals = Array.from({ length: rivalCount }, () => createRivalMember(null, "annual"));
      results.push(judgeAward({
        key: "annual_grand",
        label: "年間グランプリ大賞",
        fullLabel: `${cal.year}年目 年間グランプリ大賞`,
        section: "年間グランプリ",
        prize: 3000000,
        fameBonus: 50,
        isGrand: true,
        entrants: [...playerEntrants(ceremonyTurn, "year", cal.year, false), ...rivals],
        scoreFn: (m) => calcGrandScore(m, "year"),
        period: "year",
        fiscalYear: cal.year,
        ceremonyTurn
      }));
    }
    {
      // スーパーアイドル大賞：その年度の活躍だけで判定（累積の貯金は効かない）
      // アイドル力年度増加分 + 年度名声増加分×2 + その年度の紅白出場×50
      const rivals = Array.from({ length: rivalCount }, () => createRivalMember(null, "annual"));
      // スーパー条件：その年度に名声300以上の仕事を完了＋その年度の年間賞（新人賞含む）を受賞
      const annualWinnerIds = new Set(
        results
          .filter((r) => (r.section === "新人賞" || r.section === "年間グランプリ") && r.isPlayerWin)
          .map((r) => r.winnerId)
      );
      const players = playerEntrants(ceremonyTurn, "year", cal.year, false)
        .filter((m) => m.yearHighJob && annualWinnerIds.has(m.id));
      const gainOf = (m) => calcIdolPower(m) - (m.idolPowerYearStart || 0);
      const superScoreOf = (m) => (m.isRival ? m.superScore : (superScoreSnapshot.get(m.id)?.score ?? gainOf(m) + (m.yearFame || 0) * 2 + (m.yearKohaku || 0) * 50));
      const entrants = [...players, ...rivals];
      const topScore = Math.max(...entrants.map(superScoreOf));
      const topMember = entrants.find((m) => superScoreOf(m) === topScore);
      const topGain = topMember && !topMember.isRival ? (superScoreSnapshot.get(topMember.id)?.gain ?? gainOf(topMember)) : 0;
      results.push(judgeAward({
        key: "super",
        label: "スーパーアイドル大賞",
        fullLabel: `${cal.year}年目 スーパーアイドル大賞`,
        section: "スーパーアイドル大賞",
        prize: 5000000,
        fameBonus: 100,
        isGrand: true,
        entrants,
        scoreFn: superScoreOf,
        period: "year",
        fiscalYear: cal.year,
        ceremonyTurn,
        superInfo: topMember && !topMember.isRival
          ? { idolPower: calcIdolPower(topMember), gain: topGain, ...(superScoreSnapshot.get(topMember.id) || {}) }
          : null
      }));
    }

    // 年間集計をリセットし、卒業プールを空に、翌年度のアイドル力基準を更新
    for (const member of state.roster) {
      member.yearFame = 0;
      member.yearSales = 0;
      member.yearWorkCounts = {};
      member.yearKohaku = 0;
      member.yearHighJob = false;
      member.idolPowerYearStart = calcIdolPower(member);
    }
    state.awardPool = [];
  }

  renderAwardModal(cal, results, isFebruary);
}

function renderAwardModal(cal, results, isFebruary) {
  if (!els.awardModal || !els.awardModalList) return;

  els.awardModalSub.textContent = isFebruary
    ? `${cal.year}年目 冬・年間表彰`
    : `${cal.year}年目 ${cal.seasonLabel}の賞レース`;
  if (els.awardModalTitle) {
    els.awardModalTitle.textContent = isFebruary ? "冬の季節賞・年間表彰発表" : `${cal.seasonLabel}の季節賞発表`;
  }
  els.awardModalList.innerHTML = "";

  let currentSection = null;
  for (const r of results) {
    if (r.section !== currentSection) {
      currentSection = r.section;
      const heading = document.createElement("li");
      heading.className = "award-section-heading";
      heading.textContent = currentSection;
      els.awardModalList.appendChild(heading);
    }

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
      if (r.superInfo && typeof r.superInfo.score === "number") {
        detail.textContent = `${rewardText}（スコア${Math.round(r.superInfo.score)}pt：アイドル力増加+${Math.round(r.superInfo.gain)} / 年度名声+${Math.round(r.superInfo.yearFame)}×2 / 紅白${r.superInfo.yearKohaku || 0}回×50）`;
      } else {
        detail.textContent = r.isGrand
          ? `${rewardText}（期間名声+${Math.round(r.periodFame)} / 売上${formatYen(Math.round(r.periodSales))}）`
          : r.catInfo
            ? `${rewardText}（スコア${Math.round(r.catInfo.score)}pt：能力換算${Math.round(r.catInfo.statAvg)}×10＋対象仕事${r.catInfo.workMonths}ヶ月×700）`
            : rewardText;
      }
    } else if (r.playerBestName) {
      detail.textContent = r.catInfo
        ? `自社最高: ${r.playerBestName}（${r.playerBestRank}位・差 ${Math.round(r.scoreDiff)}pt／スコア${Math.round(r.catInfo.score)}pt：能力換算${Math.round(r.catInfo.statAvg)}×10＋対象仕事${r.catInfo.workMonths}ヶ月×700）`
        : `自社最高: ${r.playerBestName}（${r.playerBestRank}位・差 ${Math.round(r.scoreDiff)}pt）`;
    } else {
      detail.textContent = "自社からは対象者なし";
    }

    li.append(head, detail);
    els.awardModalList.appendChild(li);
  }

  els.awardModal.hidden = false;
}

export function renderTrophyRoom() {
  if (!els.trophyList) return;
  const defs = getTrophyDefs();
  const trophies = state.trophies || {};
  const obtained = defs.filter((d) => trophies[d.key]).length;

  if (els.trophyCountBadge) {
    els.trophyCountBadge.textContent = `${obtained} / ${defs.length}`;
  }
  if (els.trophyCompleteMsg) {
    els.trophyCompleteMsg.hidden = obtained < defs.length;
    els.trophyCompleteMsg.textContent = "🏆 完全制覇！すべての賞を獲得しました！";
  }

  els.trophyList.innerHTML = "";
  let currentGroup = null;
  let grid = null;
  for (const def of defs) {
    if (def.group !== currentGroup) {
      currentGroup = def.group;
      const heading = document.createElement("h3");
      heading.className = "trophy-group-heading";
      heading.textContent = currentGroup;
      els.trophyList.appendChild(heading);
      grid = document.createElement("div");
      grid.className = "trophy-grid";
      els.trophyList.appendChild(grid);
    }

    const rec = trophies[def.key];
    const slot = document.createElement("div");
    slot.className = `trophy-slot${rec ? " is-obtained" : ""}`;

    const label = document.createElement("div");
    label.className = "trophy-slot-label";
    label.textContent = `${rec ? "🏆" : "☆"} ${def.label}`;
    slot.appendChild(label);

    const detail = document.createElement("div");
    detail.className = "trophy-slot-detail";
    if (rec) {
      detail.textContent = def.key === "super" && typeof rec.idolPower === "number"
        ? `${rec.name}（${rec.year}年目・アイドル力 ${rec.idolPower}）`
        : `${rec.name}（${rec.year}年目）`;
    } else {
      detail.textContent = "未獲得";
    }
    slot.appendChild(detail);
    grid.appendChild(slot);
  }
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
