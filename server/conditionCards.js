/**
 * conditionCards.js — карты условий (пассивные, авто-срабатывающие)
 *
 * Каждая карта работает как правило "когда происходит событие X
 * и выполняется условие Y, применить эффект Z" — без участия игрока.
 * Игровой движок вызывает fireEvent(...) в нужных точках партии,
 * а этот модуль сам решает, какие карты должны сработать.
 *
 * Поля карты:
 *   id, icon, name        — идентификатор / иконка / название
 *   conditionDesc          — текст условия срабатывания (виден игроку сразу)
 *   effectDesc              — текст эффекта (раскрывается всем при срабатывании)
 *   trigger                 — тип события:
 *        'round_start'       — начало раунда
 *        'round_end'          — конец раунда (после голосования)
 *        'player_eliminated'  — игрок исключён
 *        'vote_end'            — сразу после подсчёта голосов
 *        'votes_against'        — проверка по числу голосов против игрока
 *        'card_revealed'         — кто-то раскрыл характеристику
 *   isOneShot                — bool: одноразовая карта (после срабатывания неактивна)
 *   check(ctx, pid, gs)       — функция-условие, возвращает true/false
 *   apply(pid, gs, ba, st, ctx) — функция-эффект
 *   special                   — спец-обработка вне общего движка (coin_flip, cancel_elim)
 */

const CONDITION_CARDS = [

  {
    id: 'lucky', icon: '🍀', name: 'Счастливчик', isOneShot: true,
    trigger: 'player_eliminated',
    conditionDesc: 'Если тебя исключают голосованием',
    effectDesc: 'Бросается монета: орёл — остаёшься, решка — уходишь.',
    check: (ctx, pid) => ctx.eliminatedId === pid,
    apply: () => { /* Обрабатывается напрямую в resolveVoting — special: coin_flip */ },
    special: 'coin_flip',
  },

  {
    id: 'martyr', icon: '🕯️', name: 'Мученик', isOneShot: true,
    trigger: 'player_eliminated',
    conditionDesc: 'Если тебя исключают',
    effectDesc: 'Все, кто голосовал против тебя, пропускают следующее голосование.',
    check: (ctx, pid) => ctx.eliminatedId === pid,
    apply: (pid, gs, ba) => {
      const voters = Object.entries(gs.votes || {}).filter(([, t]) => t === pid).map(([v]) => v);
      if (!gs.skipVoters) gs.skipVoters = [];
      for (const v of voters) if (!gs.skipVoters.includes(v)) gs.skipVoters.push(v);
      const names = voters.map(v => gs.players[v]?.name).filter(Boolean).join(', ');
      ba({ type:'log', msg:`🕯️ «Мученик» — ${gs.players[pid]?.name} изгнан! Голосовавшие против (${names||'никто'}) пропустят следующее голосование.` });
    },
  },

  {
    id: 'justice', icon: '⚖️', name: 'Справедливость', isOneShot: true,
    trigger: 'player_eliminated',
    conditionDesc: 'Если тебя исключают и ты голосовал за кого-то другого (не за исключённого)',
    effectDesc: 'Все, кто голосовал против тебя, тоже получают штрафной голос в следующем туре.',
    check: (ctx, pid, gs) => {
      if (ctx.eliminatedId !== pid) return false;
      const myVote = gs.votes?.[pid];
      return myVote && myVote !== pid;
    },
    apply: (pid, gs, ba) => {
      const voters = Object.entries(gs.votes || {}).filter(([, t]) => t === pid).map(([v]) => v);
      for (const v of voters) gs.burdenTargets[v] = (gs.burdenTargets[v] || 0) + 1;
      const names = voters.map(v => gs.players[v]?.name).filter(Boolean).join(', ');
      ba({ type:'log', msg:`⚖️ «Справедливость» ${gs.players[pid]?.name}: голосовавшие против (${names||'?'}) получают +1 штрафной голос!` });
    },
  },

  {
    id: 'veteran', icon: '🏅', name: 'Ветеран', isOneShot: true,
    trigger: 'round_start',
    conditionDesc: 'Если ты доживаешь до раунда 3 не будучи исключённым',
    effectDesc: 'Твой голос считается дважды до конца игры.',
    check: (ctx, pid, gs) => gs.round >= 2 && !gs.players[pid]?.eliminated,
    apply: (pid, gs, ba) => {
      gs.extraVotes[pid] = (gs.extraVotes[pid] || 0) + 1;
      ba({ type:'log', msg:`🏅 «Ветеран» — ${gs.players[pid]?.name} пережил 3 раунда! Двойной голос до конца игры.` });
    },
  },

  {
    id: 'survivor_bonus', icon: '🏆', name: 'Стойкий', isOneShot: true,
    trigger: 'round_start',
    conditionDesc: 'Если ты доживаешь до раунда 4 не будучи исключённым',
    effectDesc: 'Получаешь иммунитет в следующем голосовании.',
    check: (ctx, pid, gs) => gs.round >= 3 && !gs.players[pid]?.eliminated,
    apply: (pid, gs, ba) => {
      if (!gs.protectedIds.includes(pid)) gs.protectedIds.push(pid);
      ba({ type:'log', msg:`🏆 «Стойкий» — ${gs.players[pid]?.name} дожил до раунда 4! Иммунитет в следующем голосовании.` });
    },
  },

  {
    id: 'informer', icon: '🕵️', name: 'Информатор', isOneShot: true,
    trigger: 'round_start',
    conditionDesc: 'В начале раунда 2',
    effectDesc: 'Автоматически узнаёшь одну случайную закрытую карту случайного игрока.',
    check: (ctx, pid, gs) => gs.round === 1,
    apply: (pid, gs, ba, st) => {
      const others = Object.values(gs.players).filter(p => p.id !== pid && !p.eliminated && p.card);
      if (!others.length) return;
      const target = others[Math.floor(Math.random() * others.length)];
      const ALL_KEYS = ['profession','bio','health','superpower','character','phobia','hobby','baggage','fact'];
      const hidden = ALL_KEYS.filter(k => !(target.revealed||[]).includes(k));
      if (!hidden.length) return;
      const key = hidden[Math.floor(Math.random() * hidden.length)];
      const val = key === 'bio' ? target.card.bio : target.card[key];
      st(pid, { type:'peek_result', targetName: target.name, cardKey: key, value: val });
      ba({ type:'log', msg:`🕵️ «Информатор» ${gs.players[pid]?.name} в начале раунда 2 тайно разведал кое-что о ${target.name}.` });
    },
  },

  {
    id: 'spy_round4', icon: '🔭', name: 'Разведчик', isOneShot: true,
    trigger: 'round_start',
    conditionDesc: 'В начале раунда 4',
    effectDesc: 'Узнаёшь все раскрытые характеристики одного случайного игрока (включая закрытые, только тебе).',
    check: (ctx, pid, gs) => gs.round === 3 && !gs.players[pid]?.eliminated,
    apply: (pid, gs, ba, st) => {
      const others = Object.values(gs.players).filter(p => p.id !== pid && !p.eliminated && p.card);
      if (!others.length) return;
      const target = others[Math.floor(Math.random() * others.length)];
      const ALL_KEYS = ['profession','bio','health','superpower','character','phobia','hobby','baggage','fact'];
      for (const key of ALL_KEYS) {
        const val = key === 'bio' ? target.card.bio : target.card[key];
        st(pid, { type:'peek_result', targetName: target.name, cardKey: key, value: val });
      }
      ba({ type:'log', msg:`🔭 «Разведчик» ${gs.players[pid]?.name}: в раунде 4 тайно получил полное досье на ${target.name}!` });
    },
  },

  {
    id: 'paranoia_shield', icon: '😱', name: 'Паранойя', isOneShot: false,
    trigger: 'votes_against',
    conditionDesc: 'Если против тебя подано 3+ голоса, но тебя не исключили',
    effectDesc: 'Получаешь иммунитет в следующем голосовании.',
    check: (ctx, pid, gs) => {
      const vc = Object.values(gs.votes || {}).filter(v => v === pid).length;
      return vc >= 3 && !gs.players[pid]?.eliminated;
    },
    apply: (pid, gs, ba) => {
      if (!gs.protectedIds.includes(pid)) gs.protectedIds.push(pid);
      ba({ type:'log', msg:`😱 «Паранойя» ${gs.players[pid]?.name}: 3+ голосов против, но выжил — иммунитет в следующем голосовании!` });
    },
  },

  {
    id: 'mirror_reflect', icon: '🪞', name: 'Зеркало', isOneShot: true,
    trigger: 'votes_against',
    conditionDesc: 'Если ты в топе по голосам, но не единственный (ничья)',
    effectDesc: 'Голос первого проголосовавшего против тебя аннулируется.',
    check: (ctx, pid, gs) => {
      const tally = {};
      for (const t of Object.values(gs.votes||{})) tally[t] = (tally[t]||0)+1;
      const max = Math.max(0, ...Object.values(tally));
      const top = Object.keys(tally).filter(id => tally[id] === max);
      return top.includes(pid) && top.length > 1;
    },
    apply: (pid, gs, ba) => {
      const firstVoter = Object.entries(gs.votes||{}).find(([,t]) => t === pid)?.[0];
      if (firstVoter && gs.votes) {
        delete gs.votes[firstVoter];
        ba({ type:'log', msg:`🪞 «Зеркало» ${gs.players[pid]?.name}: голос ${gs.players[firstVoter]?.name} аннулирован!` });
      }
    },
  },

  {
    id: 'vote_cancel', icon: '🚫', name: 'Отмена приговора', isOneShot: true,
    trigger: 'player_eliminated',
    conditionDesc: 'Если тебя исключают ровно одним голосом (минимальный перевес)',
    effectDesc: 'Голосование аннулируется — никто не исключается в этом туре.',
    check: (ctx, pid) => ctx.eliminatedId === pid,
    apply: (pid, gs, ba) => {
      gs._cancelElimination = pid;
      ba({ type:'log', msg:`🚫 «Отмена приговора» ${gs.players[pid]?.name}: исключён одним голосом — голосование аннулировано! Игра продолжается.` });
    },
    special: 'cancel_elim',
  },

  {
    id: 'reveal_trigger', icon: '🔦', name: 'Детектор', isOneShot: true,
    trigger: 'card_revealed',
    conditionDesc: 'Когда любой игрок раскрывает Суперсилу',
    effectDesc: 'Ты тайно узнаёшь одну закрытую карту этого игрока.',
    check: (ctx, pid, gs) => ctx.cardKey === 'superpower' && ctx.playerId !== pid && !gs.players[pid]?.eliminated,
    apply: (pid, gs, ba, st, ctx) => {
      const target = gs.players[ctx.playerId];
      if (!target || !target.card) return;
      const ALL_KEYS = ['profession','bio','health','character','phobia','hobby','baggage','fact'];
      const hidden = ALL_KEYS.filter(k => !(target.revealed||[]).includes(k));
      if (!hidden.length) return;
      const key = hidden[Math.floor(Math.random() * hidden.length)];
      const val = key === 'bio' ? target.card.bio : target.card[key];
      st(pid, { type:'peek_result', targetName: target.name, cardKey: key, value: val });
      ba({ type:'log', msg:`🔦 «Детектор» ${gs.players[pid]?.name} сработал — тайно узнал кое-что о ${target.name}!` });
    },
  },

  {
    id: 'health_reveal_bonus', icon: '🩺', name: 'Медик', isOneShot: true,
    trigger: 'card_revealed',
    conditionDesc: 'Когда ты раскрываешь карту «Здоровье»',
    effectDesc: 'В следующем голосовании твой голос считается дважды (бонус за честность).',
    check: (ctx, pid) => ctx.cardKey === 'health' && ctx.playerId === pid,
    apply: (pid, gs, ba) => {
      gs.extraVotes[pid] = (gs.extraVotes[pid] || 0) + 1;
      ba({ type:'log', msg:`🩺 «Медик» ${gs.players[pid]?.name} раскрыл здоровье — двойной голос в следующем голосовании!` });
    },
  },

  {
    id: 'last_survivor', icon: '💀', name: 'Последний', isOneShot: true,
    trigger: 'round_end',
    conditionDesc: 'Если после голосования остаётся ровно один лишний (мест+1 в живых)',
    effectDesc: 'Немедленно получаешь иммунитет — следующее голосование тебя миновало.',
    check: (ctx, pid, gs) => {
      const alive = Object.values(gs.players).filter(p => !p.eliminated).length;
      return alive === gs.bunkerSize + 1 && !gs.players[pid]?.eliminated;
    },
    apply: (pid, gs, ba) => {
      if (!gs.protectedIds.includes(pid)) gs.protectedIds.push(pid);
      ba({ type:'log', msg:`💀 «Последний» ${gs.players[pid]?.name}: ставки максимальны — иммунитет в следующем голосовании!` });
    },
  },
];

const CONDITION_BY_ID = {};
for (const c of CONDITION_CARDS) CONDITION_BY_ID[c.id] = c;

/**
 * Проверяет все карты условий игроков на срабатывание для данного события.
 * @param {object} ctx - { gs, broadcastAll, sendTo }
 * @param {string} eventName - тип события
 * @param {object} eventCtx - данные события (eliminatedId, cardKey, playerId, ...)
 */
function fireEvent(ctx, eventName, eventCtx = {}) {
  const { gs, broadcastAll, sendTo } = ctx;
  for (const [pid, p] of Object.entries(gs.players)) {
    if (!p.card || !p.card.conditionCard) continue;
    const def = CONDITION_BY_ID[p.card.conditionCard.id];
    if (!def || def.trigger !== eventName) continue;
    if (def.isOneShot && gs.conditionTriggered[pid]) continue;
    if (!def.check || !def.check(eventCtx, pid, gs)) continue;

    gs.conditionTriggered[pid] = true;
    gs.conditionActive[pid] = { id: def.id, icon: def.icon, name: def.name };
    broadcastAll({
      type: 'condition_triggered', playerId: pid, playerName: p.name,
      conditionName: def.name, conditionIcon: def.icon,
      conditionDesc: def.conditionDesc, effectDesc: def.effectDesc,
    });
    if (def.apply) def.apply(pid, gs, broadcastAll, sendTo, eventCtx);
  }
}

module.exports = { CONDITION_CARDS, CONDITION_BY_ID, fireEvent };
