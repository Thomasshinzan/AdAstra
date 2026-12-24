import {
  state,
  formatYen,
  getMaxCapacity,
  updateAllViews,
  saveGame,
  ensureAptitude,
  queueAptitudeHint,
  showPendingAptitudeHints,
  ROLE_BADGES,
  roleBadgeOf
} from "./script.js?v=46";
import { getRank } from "./audition.js?v=46";

let editingMemberId = null;

const els = {
  rosterCountBadge: document.getElementById("rosterCountBadge"),
  rosterList: document.getElementById("rosterList"),
  actionModal: document.getElementById("actionModal"),
  actionModalMemberName: document.getElementById("actionModalMemberName"),
  closeActionModalBtn: document.getElementById("closeActionModalBtn"),
  modalNotice: document.getElementById("modalNotice"),
  actionModalList: document.getElementById("actionModalList")
};

export function calculateMemberSalary(member) {
  const cfg = state.data.gameConfig;
  const base = member.baseSalary || member.salary || cfg.baseSalary;
  const fameBonus = (member.fame || 0) * (cfg.salaryPerFame || 200);
  const progressList = Object.values(member.actionProgress || {});
  const extraLevels = progressList.reduce((sum, p) => sum + Math.max(0, (p.lv || 1) - 1), 0);
  const levelBonus = extraLevels * (cfg.salaryPerActionLevel || 3000);

  return Math.round(((base + fameBonus + levelBonus) * (member.salaryMultiplier || 1)) / 1000) * 1000;
}

export function openOfferModal(member) {
  editingMemberId = member.id;
  const maxStamina = state.data.gameConfig.maxStamina || 100;
  const staminaVal = typeof member.stamina === "number" ? member.stamina : maxStamina;
  els.actionModalMemberName.textContent = `${member.name}（体力 ${staminaVal}/${maxStamina}）`;
  els.actionModalList.innerHTML = "";
  els.modalNotice.hidden = true;

  if (member.activeContract) {
    els.modalNotice.textContent = "契約中の予定が完了するまで新規オファーは承諾できません（見送りのみ可能）。";
    els.modalNotice.hidden = false;
  } else if (member.forcedRest) {
    els.modalNotice.textContent = "体調不良による強制休養中です。次のターン終了後に再び承諾できます。";
    els.modalNotice.hidden = false;
  }

  const offers = Array.isArray(member.offers) ? member.offers : [];
  const actionsList = Array.isArray(state.data.actions) ? state.data.actions : [];

  if (offers.length === 0) {
    const empty = document.createElement("li");
    empty.className = "modal-empty-offer";
    empty.textContent = "現在届いている提案・依頼はありません。\nターンを進めると新しいオファーが届きます。";
    els.actionModalList.appendChild(empty);
    els.actionModal.hidden = false;
    return;
  }

  const canAccept = !member.activeContract && !member.forcedRest;

  for (const offer of offers) {
    const act = actionsList.find((a) => a.id === offer.actionId);
    if (!act) continue;

    const isRequest = offer.category === "request";
    const li = document.createElement("li");
    li.className = `offer-card-item ${isRequest ? "is-request" : "is-proposal"}`;

    const head = document.createElement("div");
    head.className = "offer-card-head";

    const tagGroup = document.createElement("div");
    tagGroup.className = "offer-tag-group";

    const pill = document.createElement("span");
    pill.className = `offer-type-pill ${isRequest ? "request" : "proposal"}`;
    pill.textContent = isRequest ? "仕事依頼" : "本人提案";

    const title = document.createElement("span");
    title.className = "offer-title-text";
    const lvText = act.earnsMoney ? ` Lv.${member.actionProgress?.[act.id]?.lv || 1}` : "";
    title.textContent = `${act.label}${lvText}`;

    tagGroup.append(pill, title);

    const expire = document.createElement("span");
    expire.className = "offer-expire-text";
    expire.textContent = `期限: 残${offer.expiresIn}T`;

    head.append(tagGroup, expire);

    const meta = document.createElement("div");
    meta.className = "offer-meta-row";

    const dur = document.createElement("span");
    dur.className = "offer-duration";
    dur.textContent = `期間: ${offer.months}カ月（${offer.totalTurns}ターン）`;

    const money = document.createElement("span");
    const isGain = offer.moneyAmount >= 0;
    money.className = `offer-money ${isGain ? "gain" : "cost"}`;
    money.textContent = isGain
      ? `満了報酬: +${formatYen(offer.moneyAmount)}`
      : `満了費用: ${formatYen(offer.moneyAmount)}`;

    meta.append(dur, money);

    const desc = document.createElement("p");
    desc.className = "offer-desc-text";
    desc.textContent = act.desc;

    const btns = document.createElement("div");
    btns.className = "offer-card-btns";

    const rejectBtn = document.createElement("button");
    rejectBtn.type = "button";
    rejectBtn.className = "btn btn-secondary";
    rejectBtn.textContent = "断る";
    rejectBtn.dataset.rejectOfferId = offer.offerId;

    const acceptBtn = document.createElement("button");
    acceptBtn.type = "button";
    acceptBtn.className = `btn ${isRequest ? "btn-gold" : "btn-primary"}`;
    acceptBtn.textContent = "承諾して開始";
    acceptBtn.dataset.acceptOfferId = offer.offerId;
    acceptBtn.disabled = !canAccept;
    if (!canAccept) acceptBtn.style.opacity = "0.45";

    btns.append(rejectBtn, acceptBtn);
    li.append(head, meta, desc, btns);
    els.actionModalList.appendChild(li);
  }

  els.actionModal.hidden = false;
}

function closeOfferModal() {
  editingMemberId = null;
  els.actionModal.hidden = true;
}

function buildScheduleStatusBox(member, actionsList) {
  const box = document.createElement("div");
  const titleSpan = document.createElement("span");
  titleSpan.className = "schedule-status-title";
  const descSpan = document.createElement("span");
  descSpan.className = "schedule-status-desc";

  if (member.activeContract) {
    const c = member.activeContract;
    const act = actionsList.find((a) => a.id === c.actionId);
    const label = act ? act.label : "契約実行中";
    const lvText = act?.earnsMoney ? ` (Lv.${member.actionProgress?.[act.id]?.lv || 1})` : "";
    const moneyText = c.moneyAmount >= 0
      ? `満了報酬 +${formatYen(c.moneyAmount)}`
      : `満了費用 ${formatYen(c.moneyAmount)}`;

    box.className = "schedule-status-box is-locked";
    titleSpan.textContent = `【契約中】${label}${lvText}（あと${c.remainingTurns}/${c.totalTurns}T）`;
    descSpan.textContent = `${c.months}カ月契約・変更不可 / ${moneyText}`;
  } else {
    box.className = "schedule-status-box";
    titleSpan.textContent = member.forcedRest ? "強制休養（休暇・1T）" : "待機中：休暇（1T）";
    descSpan.textContent = "オファーの承諾・確認は事務所ホーム画面から行えます";
  }

  box.append(titleSpan, descSpan);
  return box;
}

export function renderRoster() {
  const maxCap = getMaxCapacity();
  const maxStamina = state.data.gameConfig.maxStamina || 100;
  const actionsList = Array.isArray(state.data.actions) ? state.data.actions : [];

  els.rosterCountBadge.textContent = `${state.roster.length} / ${maxCap}名`;
  els.rosterList.innerHTML = "";

  if (state.roster.length === 0) {
    const empty = document.createElement("li");
    empty.className = "empty-state";
    empty.textContent = "所属アイドルがいません。面接会場でスカウトしましょう。";
    els.rosterList.appendChild(empty);
    return;
  }

  for (const member of state.roster) {
    const li = document.createElement("li");
    li.className = "roster-card";

    const top = document.createElement("div");
    top.className = "roster-card-top";

    const identity = document.createElement("div");

    const nameRow = document.createElement("div");
    nameRow.className = "roster-name-row";

    const name = document.createElement("span");
    name.className = "roster-name";
    name.textContent = member.name;

    const age = document.createElement("span");
    age.className = "roster-age";
    age.textContent = `${member.age}歳`;

    nameRow.append(name, age);

    const badges = document.createElement("div");
    badges.className = "roster-badges";

    const fameBadge = document.createElement("span");
    fameBadge.className = "fame-badge";
    fameBadge.textContent = `名声 ${member.fame ?? 0}`;

    const salaryBadge = document.createElement("span");
    salaryBadge.className = "salary-badge";
    salaryBadge.textContent = `月給 ${formatYen(member.salary ?? 50000)}`;

    badges.append(fameBadge, salaryBadge);
    identity.append(nameRow, badges);

    const roleBtn = document.createElement("button");
    roleBtn.type = "button";
    roleBtn.className = "btn-role";
    const role = roleBadgeOf(member);
    roleBtn.textContent = role ? `${role.icon} ${role.label}` : "役割なし";
    roleBtn.dataset.roleId = member.id;

    top.append(identity, roleBtn);

    const staminaVal = typeof member.stamina === "number" ? member.stamina : maxStamina;
    const staminaRow = document.createElement("div");
    staminaRow.className = "stamina-row";

    const stLabel = document.createElement("span");
    stLabel.className = "stamina-label";
    stLabel.textContent = "体力";

    const stBarBg = document.createElement("div");
    stBarBg.className = "stamina-bar-bg";

    const stBarFill = document.createElement("div");
    stBarFill.className = `stamina-bar-fill${staminaVal <= 10 ? " low" : ""}`;
    stBarFill.style.width = `${Math.min(100, (staminaVal / maxStamina) * 100)}%`;
    stBarBg.appendChild(stBarFill);

    const stNum = document.createElement("span");
    stNum.className = "stamina-num";
    stNum.textContent = `${staminaVal}/${maxStamina}`;

    staminaRow.append(stLabel, stBarBg, stNum);

    const statusBox = buildScheduleStatusBox(member, actionsList);

    const miniGrid = document.createElement("div");
    miniGrid.className = "roster-mini-grid";

    for (const def of state.data.statDefs) {
      const val = member.stats?.[def.key] ?? 0;
      const cell = document.createElement("div");
      cell.className = "mini-stat";

      const lbl = document.createElement("span");
      lbl.textContent = def.label;

      const strong = document.createElement("strong");
      strong.textContent = `${val} (${getRank(val)})`;

      cell.append(lbl, strong);
      miniGrid.appendChild(cell);
    }

    const awards = Array.isArray(member.awards) ? member.awards : [];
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

    li.append(top, staminaRow, statusBox, miniGrid, awardsBox);
    els.rosterList.appendChild(li);
  }
}

export function bindRosterEvents() {
  els.rosterList.addEventListener("click", (e) => {
    const roleBtn = e.target.closest(".btn-role");
    if (roleBtn) {
      const member = state.roster.find((m) => String(m.id) === String(roleBtn.dataset.roleId));
      if (member) {
        const idx = ROLE_BADGES.findIndex((r) => r.id === member.role);
        member.role = idx + 1 < ROLE_BADGES.length ? ROLE_BADGES[idx + 1].id : null;
        saveGame();
        updateAllViews();
      }
    }
  });

  els.actionModalList.addEventListener("click", (e) => {
    if (!editingMemberId) return;
    const member = state.roster.find((m) => String(m.id) === String(editingMemberId));
    if (!member) return;

    const rejectBtn = e.target.closest("[data-reject-offer-id]");
    if (rejectBtn) {
      const { rejectOfferId } = rejectBtn.dataset;
      member.offers = (member.offers || []).filter((o) => o.offerId !== rejectOfferId);
      saveGame();
      openOfferModal(member);
      updateAllViews();
      return;
    }

    const acceptBtn = e.target.closest("[data-accept-offer-id]");
    if (acceptBtn && !member.activeContract && !member.forcedRest) {
      const { acceptOfferId } = acceptBtn.dataset;
      const chosen = (member.offers || []).find((o) => o.offerId === acceptOfferId);
      if (!chosen) return;
      const chosenAction = (state.data.actions || []).find((a) => a.id === chosen.actionId);
      const fameNow = member.fame || 0;
      if (chosenAction && (fameNow < (chosenAction.requiredFame || 0) || (chosenAction.maxFame != null && fameNow > chosenAction.maxFame))) {
        member.offers = member.offers.filter((o) => o.offerId !== acceptOfferId);
        saveGame();
        openOfferModal(member);
        updateAllViews();
        return;
      }

      member.activeContract = {
        actionId: chosen.actionId,
        months: chosen.months,
        totalTurns: chosen.totalTurns,
        remainingTurns: chosen.totalTurns,
        moneyAmount: chosen.moneyAmount
      };
      member.offers = member.offers.filter((o) => o.offerId !== acceptOfferId);
      saveGame();
      closeOfferModal();
      updateAllViews();
      // 得意分野に合った仕事を選んだ直後に、30%でほのめかしダイアログ
      const aptCat = (state.data.awards || []).find((a) => a.id === ensureAptitude(member));
      if (aptCat && (aptCat.actions || []).includes(chosen.actionId) && Math.random() < 0.3) {
        queueAptitudeHint(member.name);
        showPendingAptitudeHints();
      }
    }
  });

  els.closeActionModalBtn.addEventListener("click", closeOfferModal);
  els.actionModal.addEventListener("click", (e) => {
    if (e.target === els.actionModal) closeOfferModal();
  });
}
