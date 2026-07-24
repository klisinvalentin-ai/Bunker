/**
 * gameLogic.js — центральная игровая логика «Бункера»
 *
 * createGame(broadcastAll, sendTo) возвращает объект-движок игры:
 * он хранит текущее состояние партии (gs) и предоставляет методы для
 * всех игровых действий (раздача карт, голосование, исключение, etc).
 * Все обращения извне идут через этот объект — никаких глобальных
 * переменных модуля не остаётся.
 */

const {
  CATASTROPHES, SUPERPOWER, CHARACTER, PHOBIAS, HOBBIES,
  BAGGAGE, FACTS, FACTS_ADULT, PROFESSIONS, PROFESSIONS_ADULT,
  SUPERPOWER_ADULT, BIO_GENDER, BIO_AGE, BIO_ORIENTATION, HEALTH,
} = require('./gameData');
const { ACTION_CARDS, playActionCard } = require('./actionCards');
const { CONDITION_CARDS, CONDITION_BY_ID, fireEvent } = require('./conditionCards');

const ROUNDS_TABLE = {
  4:[0,0,0,1,1], 5:[0,0,1,1,1], 6:[0,0,1,1,1],
  7:[0,1,1,1,1], 8:[0,1,1,1,1], 9:[0,1,1,1,2], 10:[0,1,1,1,2],
  11:[0,1,1,2,2],12:[0,1,1,2,2],13:[0,1,2,2,2],14:[0,1,2,2,2],
  15:[0,2,2,2,2],16:[0,2,2,2,2],
};
const BUNKER_TABLE = {4:2,5:2,6:3,7:3,8:4,9:4,10:5,11:5,12:6,13:6,14:7,15:7,16:8};

const BUNKER_EQUIPMENT = [
  '🔧 Мастерская с полным набором инструментов',
  '💊 Медпункт с запасом медикаментов на год',
  '🌱 Гидропонная ферма для выращивания овощей',
  '🔋 Резервный генератор на 10 лет работы',
  '📻 Коротковолновая радиостанция',
  '🧪 Химическая лаборатория',
  '📚 Библиотека из 5000 книг по всем наукам',
  '🔫 Оружейная комната с запасом патронов',
  '🐄 Животноводческий отсек (козы, куры)',
  '🍄 Грибная ферма в подземном отсеке',
  '🗺️ Полный архив карт и военных схем',
  '🌡️ Система климат-контроля и очистки воздуха',
  '🚿 Система рекуперации воды',
  '🔬 Биологическая лаборатория',
  '⚡ Солнечные батареи на крыше',
  '🎭 Комната психологической разгрузки',
  '🛠️ Станция 3D-печати для запчастей',
  '💧 Станция опреснения и фильтрации воды',
];

const THREATS = [
  {icon:'🐀',name:'Нашествие крыс',      desc:'Уничтожают запасы еды. Нужен охотник или специалист.'},
  {icon:'💧',name:'Заражение воды',       desc:'Водопровод заражён патогеном. Нужен химик или биолог.'},
  {icon:'🔥',name:'Пожар в бункере',      desc:'Неисправная проводка. Нужен электрик или пожарный.'},
  {icon:'😤',name:'Психологический срыв', desc:'Напряжение достигло предела. Нужен психолог.'},
  {icon:'🤒',name:'Эпидемия в бункере',   desc:'Вирус распространяется внутри. Нужен врач.'},
  {icon:'⚙️',name:'Поломка генератора',   desc:'Нужен механик или инженер.'},
  {icon:'🍖',name:'Нехватка еды',         desc:'Запасы заканчиваются. Нужен агроном.'},
  {icon:'☢️',name:'Радиационная утечка',  desc:'Уровень радиации растёт. Нужен ядерный физик.'},
  {icon:'👊',name:'Внутренний конфликт',  desc:'Жестокая драка за ресурсы. Нужен миротворец.'},
  {icon:'🧱',name:'Обвал тоннеля',        desc:'Заблокирован выход. Нужен инженер или взрывотехник.'},
  {icon:'📡',name:'Радиомолчание',        desc:'Связь потеряна. Нужен радиолюбитель.'},
  {icon:'🌬️',name:'Отказ вентиляции',    desc:'Воздух непригоден. Нужен инженер или химик.'},
];

function getRandom(arr) { return arr[Math.floor(Math.random() * arr.length)]; }
function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/**
 * Раздаёт N значений из пула без повторов внутри одной партии.
 * Если игроков больше, чем элементов в пуле — пул перемешивается
 * заново и "докручивается" по новому кругу (так чтобы функция
 * никогда не падала и не возвращала undefined), но при этом
 * в рамках одного "прохода" по пулу повторов не будет.
 * Возвращает массив длины n.
 */
function drawUnique(pool, n) {
  const result = [];
  let shuffled = shuffle(pool);
  let idx = 0;
  for (let i = 0; i < n; i++) {
    if (idx >= shuffled.length) {
      shuffled = shuffle(pool); // пул закончился — начинаем новый перемешанный круг
      idx = 0;
    }
    result.push(shuffled[idx]);
    idx++;
  }
  return result;
}

/**
 * Генерирует уникальные карточки персонажей для списка игроков (playerIds).
 * Каждое поле раздаётся без повторов в рамках одной партии — два игрока
 * никогда не получат одинаковую профессию, суперсилу, факт и т.д.
 * Если игроков больше чем значений в каком-то пуле — для этого поля
 * начинается новый перемешанный круг (повторы возможны только тогда,
 * когда уникальных вариантов физически не хватает на всех).
 * @param {string[]} playerIds
 * @param {boolean} adultMode
 * @returns {Object<string, object>} playerId -> card
 */
function generateUniqueCards(playerIds, adultMode) {
  const n = playerIds.length;
  const factsPool = adultMode ? FACTS_ADULT : FACTS;
  const professionsPool = adultMode ? PROFESSIONS_ADULT : PROFESSIONS;
  const superpowerPool = adultMode ? SUPERPOWER_ADULT : SUPERPOWER;

  // BIO_GENDER и BIO_ORIENTATION в исходных данных содержат намеренные
  // повторы для распределения вероятностей (например "Гетеросексуал"
  // встречается чаще). Для гарантии уникальности убираем дубликаты
  // перед раздачей — иначе два игрока могли бы законно получить
  // одинаковое значение из разных "слотов" одного пула.
  const genderPool = [...new Set(BIO_GENDER)];
  const orientationPool = [...new Set(BIO_ORIENTATION)];

  const professions  = drawUnique(professionsPool, n);
  const superpowers   = drawUnique(superpowerPool, n);
  const characters     = drawUnique(CHARACTER, n);
  const phobias          = drawUnique(PHOBIAS, n);
  const hobbies            = drawUnique(HOBBIES, n);
  const baggages             = drawUnique(BAGGAGE, n);
  const facts                  = drawUnique(factsPool, n);
  const healths                   = drawUnique(HEALTH, n);
  const genders                      = drawUnique(genderPool, n);
  const ages                            = drawUnique(BIO_AGE, n);
  const orientations                       = drawUnique(orientationPool, n);
  const actionCards                           = drawUnique(ACTION_CARDS, n);
  const conditionCards                           = drawUnique(CONDITION_CARDS, n);

  const cards = {};
  // Ensure that within a single player's card no two textual characteristics
  // are identical (e.g. profession != fact != hobby). We try to pick an
  // alternative from the original pool when a collision is detected.
  function normKey(v) { return v === null || v === undefined ? String(v) : (typeof v === 'object' ? JSON.stringify(v) : String(v)); }
  function pickAlternative(pool, assignedSet, fallback) {
    for (const cand of pool) {
      const k = normKey(cand);
      if (!assignedSet.has(k)) { assignedSet.add(k); return cand; }
    }
    // nothing available — return fallback (may be duplicate)
    assignedSet.add(normKey(fallback));
    return fallback;
  }

  playerIds.forEach((pid, i) => {
    const assigned = new Set();
    const prof = pickAlternative(professionsPool, assigned, professions[i]);
    const hp = pickAlternative(HEALTH, assigned, healths[i]);
    const sp = pickAlternative(superpowerPool, assigned, superpowers[i]);
    const ch = pickAlternative(CHARACTER, assigned, characters[i]);
    const ph = pickAlternative(PHOBIAS, assigned, phobias[i]);
    const hb = pickAlternative(HOBBIES, assigned, hobbies[i]);
    const bg = pickAlternative(BAGGAGE, assigned, baggages[i]);
    const fc = pickAlternative(factsPool, assigned, facts[i]);

    // bio fields: gender/age/orientation — avoid duplication with other fields
    const g = pickAlternative(genderPool, assigned, genders[i]);
    const a = pickAlternative(BIO_AGE, assigned, ages[i]);
    const o = pickAlternative(orientationPool, assigned, orientations[i]);

    cards[pid] = {
      profession: prof,
      bio: { gender: g, age: a, orientation: o },
      health: hp,
      superpower: sp,
      character: ch,
      phobia: ph,
      hobby: hb,
      baggage: bg,
      fact: fc,
      actionCard: actionCards[i],
      conditionCard: conditionCards[i],
    };
  });
  return cards;
}

function getVotesSchedule(n) {
  return ROUNDS_TABLE[Math.min(Math.max(n, 4), 16)] || [0, 1, 1, 1, 1];
}

const ALL_CHAR_KEYS = ['profession','bio','health','superpower','character','phobia','hobby','baggage','fact'];

function newGameState(hostId = null, hostName = null) {
  const state = {
    phase: 'lobby', players: {}, catastrophe: null, bunkerCards: [],
    round: 0, votesSchedule: [], votingIndex: 0, votes: {}, tieIds: [],
    bunkerSize: 0, eliminatedHistory: [], hostId,
    protectedIds: [], extraVotes: {}, silencedIds: [], alliancePairs: [],
    burdenTargets: {}, conditionActive: {}, skipVoters: [],
    redirects: {},
    conditionTriggered: {},
    _cancelElimination: null,
  };
  if (hostId && hostName) {
    state.players[hostId] = { id: hostId, name: hostName, card: null, revealed: [], eliminated: false, ready: false, actionUsed: false, conditionUsed: false };
  }
  return state;
}

/**
 * Создаёт игровой движок, привязанный к функциям доставки сообщений.
 * @param {function} broadcastAll - (data) => void, отправка всем клиентам
 * @param {function} sendTo - (playerId, data) => void, отправка одному клиенту
 */
function createGame(broadcastAll, sendTo) {
  let gs = newGameState();
  let adultMode = false; // настройка сервера, не партии — переживает restart

  function getGs() { return gs; }
  function isAdultMode() { return adultMode; }
  function setAdultMode(value) {
    adultMode = !!value;
    return adultMode;
  }

  function getPublicState() {
    const players = {};
    for (const [id, p] of Object.entries(gs.players)) {
      const rv = {};
      for (const k of (p.revealed || [])) if (p.card) rv[k] = p.card[k];
      players[id] = {
        id, name: p.name, revealed: p.revealed, revealedValues: rv,
        eliminated: p.eliminated, ready: p.ready,
        voteCount: Object.values(gs.votes).filter(v => v === id).length,
        actionUsed: p.actionUsed || false,
        conditionUsed: p.conditionUsed || false,
        conditionTriggered: !!(gs.conditionTriggered[id]),
        conditionActive: gs.conditionActive[id] || null,
        isProtected: gs.protectedIds.includes(id),
        isSilenced: gs.silencedIds.includes(id),
        extraVotes: gs.extraVotes[id] || 0,
        burdenVotes: gs.burdenTargets[id] || 0,
        willSkipVote: !!(gs.skipVoters && gs.skipVoters.includes(id)),
      };
    }
    const totalPlayers = Object.keys(gs.players).length;
    const survivingPlayers = Object.values(gs.players).filter(p => !p.eliminated).length;
    const needToEliminate = survivingPlayers - gs.bunkerSize;
    return {
      type: 'state', phase: gs.phase, players,
      catastrophe: gs.catastrophe, bunkerCards: gs.bunkerCards,
      round: gs.round, votesSchedule: gs.votesSchedule, votingIndex: gs.votingIndex,
      tieIds: gs.tieIds, bunkerSize: gs.bunkerSize,
      totalPlayers, survivingPlayers, needToEliminate,
      eliminatedHistory: gs.eliminatedHistory, hostId: gs.hostId,
      alliancePairs: gs.alliancePairs,
    };
  }

  function sendPrivateCard(pid) {
    const p = gs.players[pid];
    if (p && p.card) sendTo(pid, { type: 'card', card: p.card });
  }

  function fire(eventName, eventCtx) {
    fireEvent({ gs, broadcastAll, sendTo }, eventName, eventCtx);
  }

  function startGame() {
    const ids = Object.keys(gs.players);
    if (ids.length < 2) return;
    const n = ids.length;
    gs.catastrophe = getRandom(CATASTROPHES);
    gs.bunkerSize = BUNKER_TABLE[Math.min(n, 16)] || Math.floor(n / 2);
    const sb = shuffle(BUNKER_EQUIPMENT), th = shuffle(THREATS);
    gs.bunkerCards = Array.from({ length: 5 }, (_, i) => ({
      bunker: sb[i] || getRandom(BUNKER_EQUIPMENT),
      threat: th[i] || getRandom(THREATS),
      revealed: false,
    }));
    gs.round = 0; gs.votingIndex = 0; gs.votesSchedule = getVotesSchedule(n);
    gs.phase = 'discussion'; gs.votes = {}; gs.tieIds = []; gs.eliminatedHistory = [];
    gs.protectedIds = []; gs.extraVotes = {}; gs.silencedIds = []; gs.alliancePairs = [];
    gs.burdenTargets = {}; gs.conditionActive = {}; gs.skipVoters = []; gs.redirects = {};
    gs.conditionTriggered = {}; gs._cancelElimination = null;
    for (const id of ids) {
      const p = gs.players[id];
      p.revealed = []; p.eliminated = false; p.ready = false;
      p.actionUsed = false; p.conditionUsed = false;
    }
    const uniqueCards = generateUniqueCards(ids, adultMode);
    for (const id of ids) gs.players[id].card = uniqueCards[id];
    if (gs.bunkerCards[0]) gs.bunkerCards[0].revealed = true;
    broadcastAll(getPublicState());
    for (const id of ids) sendPrivateCard(id);
    broadcastAll({ type: 'log', msg: `🚨 Катастрофа: ${gs.catastrophe.title}` });
    broadcastAll({ type: 'log', msg: `📊 Игроки: ${n} · 🏚️ Бункер: ${gs.bunkerSize} мест · Нужно изгнать: ${n - gs.bunkerSize}` });
    broadcastAll({ type: 'log', msg: `📋 Голосований по раундам: ${gs.votesSchedule.join(', ')}` });
    if (adultMode) broadcastAll({ type: 'log', msg: `🔥 Режим 18+ включён — факты персонажей содержат дерзкий юмор.` });
    fire('round_start', { round: 0 });
    broadcastAll(getPublicState());
  }

  function revealCard(pid, cardKey) {
    const p = gs.players[pid];
    if (!p || gs.phase !== 'discussion') return;
    if (!ALL_CHAR_KEYS.includes(cardKey) || p.revealed.includes(cardKey)) return;
    p.revealed.push(cardKey);
    const val = cardKey === 'bio' ? p.card.bio : p.card[cardKey];
    broadcastAll({ type: 'reveal', playerId: pid, playerName: p.name, cardKey, value: val });
    broadcastAll(getPublicState());
    fire('card_revealed', { playerId: pid, cardKey });
    broadcastAll(getPublicState());
  }

  function openVoting(tiebreakIds = null) {
    gs.phase = tiebreakIds ? 'tiebreak' : 'voting';
    gs.votes = {}; gs.tieIds = tiebreakIds || [];
    broadcastAll(getPublicState());
    if (tiebreakIds) {
      broadcastAll({ type: 'log', msg: `⚖️ Ничья! Повторное голосование: ${tiebreakIds.map(id => gs.players[id]?.name).join(' vs ')}` });
    } else {
      broadcastAll({ type: 'log', msg: `🗳️ Голосование ${gs.votingIndex + 1}! Выберите кого изгнать.` });
    }
  }

  function castVote(voterId, targetId) {
    if (gs.phase !== 'voting' && gs.phase !== 'tiebreak') return;
    const voter = gs.players[voterId];
    if (!voter || voter.eliminated) {
      sendTo(voterId, { type: 'error', msg: 'Изгнанные игроки не голосуют' });
      return;
    }
    if (gs.skipVoters && gs.skipVoters.includes(voterId)) {
      sendTo(voterId, { type: 'error', msg: 'Ты пропускаешь это голосование (карта условий)' });
      return;
    }
    const target = gs.players[targetId];
    if (!target || target.eliminated || voterId === targetId) return;
    if (gs.phase === 'tiebreak' && !gs.tieIds.includes(targetId)) return;
    const allied = gs.alliancePairs.some(pair => pair.includes(voterId) && pair.includes(targetId));
    if (allied) { sendTo(voterId, { type: 'error', msg: 'Вы союзники — нельзя голосовать друг против друга' }); return; }
    gs.votes[voterId] = targetId;
    broadcastAll(getPublicState());
    const activeVoters = Object.values(gs.players).filter(p => !p.eliminated);
    if (activeVoters.filter(p => gs.votes[p.id] !== undefined).length >= activeVoters.length) resolveVoting();
  }

  function resolveVoting() {
    for (const pid of Object.keys(gs.players)) {
      if (gs.players[pid].eliminated) continue;
      fire('votes_against', { pid, votes: { ...gs.votes } });
    }

    const tally = {};
    for (const [vid, tid] of Object.entries(gs.votes)) {
      const allied = gs.alliancePairs.some(p => p.includes(vid) && p.includes(tid));
      if (allied) continue;
      const bonus = gs.extraVotes[vid] || 0;
      tally[tid] = (tally[tid] || 0) + 1 + bonus;
    }
    for (const [tid, extra] of Object.entries(gs.burdenTargets)) {
      if (extra > 0) tally[tid] = (tally[tid] || 0) + extra;
    }
    for (const [from, to] of Object.entries(gs.redirects || {})) {
      if (tally[from] > 0) { tally[from]--; tally[to] = (tally[to] || 0) + 1; }
    }

    let maxV = 0;
    for (const c of Object.values(tally)) if (c > maxV) maxV = c;
    let topIds = Object.entries(tally).filter(([, v]) => v === maxV).map(([id]) => id);
    const unprot = topIds.filter(id => !gs.protectedIds.includes(id));
    if (unprot.length === 0) {
      broadcastAll({ type: 'log', msg: '🛡️ Все кандидаты под защитой — никто не изгнан.' });
      afterElimination(true);
      return;
    }
    topIds = unprot;
    const maxU = Math.max(...topIds.map(id => tally[id] || 0));
    topIds = topIds.filter(id => (tally[id] || 0) === maxU);

    if (topIds.length > 1) {
      if (gs.phase === 'tiebreak') {
        const mirrorId = topIds.find(id => gs.players[id]?.card?.conditionCard?.id === 'mirror_reflect');
        eliminatePlayer(mirrorId || topIds[Math.floor(Math.random() * topIds.length)], maxV, true);
        afterElimination();
      } else {
        openVoting(topIds);
      }
      return;
    }

    const elimId = topIds[0];

    gs._cancelElimination = null;
    fire('player_eliminated', { eliminatedId: elimId, votes: { ...gs.votes } });
    if (gs._cancelElimination === elimId) {
      broadcastAll({ type: 'log', msg: `🚫 Голосование аннулировано — никто не изгнан!` });
      afterElimination(true);
      return;
    }

    const pCard = gs.players[elimId]?.card?.conditionCard;
    const hasCoinFlip = pCard?.id === 'lucky' && !gs.conditionTriggered[elimId];
    if (hasCoinFlip) {
      gs.conditionTriggered[elimId] = true;
      gs.conditionActive[elimId] = { id: 'lucky', icon: '🍀', name: 'Счастливчик' };
      broadcastAll({
        type: 'condition_triggered', playerId: elimId, playerName: gs.players[elimId].name,
        conditionName: 'Счастливчик', conditionIcon: '🍀',
        conditionDesc: 'Если тебя изгоняют', effectDesc: 'Монета решает судьбу',
      });
      const heads = Math.random() < 0.5;
      broadcastAll({ type: 'log', msg: `🍀 «Счастливчик» ${gs.players[elimId].name} — монета: ${heads ? 'ОРЁЛ! Остаётся!' : 'РЕШКА! Изгнан!'}` });
      if (heads) { afterElimination(true); return; }
    }

    eliminatePlayer(elimId, maxV, false);
    afterElimination();
  }

  function eliminatePlayer(id, votes, byLot) {
    const p = gs.players[id]; if (!p) return;
    p.eliminated = true;
    for (const k of ALL_CHAR_KEYS) if (!p.revealed.includes(k)) p.revealed.push(k);
    gs.eliminatedHistory.push({ id, name: p.name, round: gs.round + 1, card: p.card });
    const suf = byLot ? ' (жребий)' : `(${votes} гол.)`;
    broadcastAll({ type: 'log', msg: `❌ ${p.name} изгнан! ${suf} — все карты раскрыты.` });
    
    // Show progress towards bunker capacity
    const survivors = Object.values(gs.players).filter(pl => !pl.eliminated).length;
    const needToEliminate = survivors - gs.bunkerSize;
    if (needToEliminate > 0) {
      broadcastAll({ type: 'log', msg: `📊 Прогресс: осталось ${survivors} выживших · нужно изгнать ещё ${needToEliminate}` });
    } else if (needToEliminate <= 0) {
      broadcastAll({ type: 'log', msg: `✅ В бункере достаточно мест! Осталось ${survivors} выживших (нужно ${gs.bunkerSize})` });
    }
    
    broadcastAll(getPublicState());
  }

  function afterElimination(noOne = false) {
    gs.tieIds = [];
    const survivors = Object.values(gs.players).filter(p => !p.eliminated);
    if (survivors.length <= gs.bunkerSize) { endGame(survivors); return; }
    gs.votingIndex++;
    const vthr = gs.votesSchedule[gs.round] || 0;
    if (gs.votingIndex < vthr && !noOne) { openVoting(); return; }
    gs.round++;
    if (gs.round >= 5) { endGame(survivors); return; }
    advanceToNextRound();
  }

  function advanceToNextRound() {
    gs.votingIndex = 0; gs.votes = {}; gs.phase = 'discussion';
    gs.protectedIds = []; gs.redirects = {}; gs.burdenTargets = {}; gs.skipVoters = [];
    for (const p of Object.values(gs.players)) p.ready = false;
    if (gs.bunkerCards[gs.round]) gs.bunkerCards[gs.round].revealed = true;
    broadcastAll(getPublicState());
    broadcastAll({ type: 'log', msg: `▶️ Раунд ${gs.round + 1}. Обсуждайте и раскрывайте карты!` });
    fire('round_start', { round: gs.round });
    fire('survived_to_round', { round: gs.round });
    broadcastAll(getPublicState());
  }

  function endGame(survivors) {
    gs.phase = 'ended';
    // Финальное раскрытие: выжившие тоже показывают все оставшиеся закрытые карты,
    // как и изгнанные при исключении — никаких тайн после игры не остаётся.
    for (const p of survivors) {
      for (const k of ALL_CHAR_KEYS) if (!p.revealed.includes(k)) p.revealed.push(k);
    }
    broadcastAll(getPublicState());
    broadcastAll({ type: 'log', msg: `🏆 Игра окончена! В бункере: ${survivors.map(p => p.name).join(', ')}` });
    broadcastAll({ type: 'final_reveal', survivorIds: survivors.map(p => p.id) });
    fire('round_end', { final: true });
  }

  function playAction(pid, targetId, chosenKey) {
    playActionCard({ gs, broadcastAll, sendTo, getPublicState }, pid, targetId, chosenKey);
  }

  function playCondition(pid, targetId) {
    const p = gs.players[pid]; if (!p || !p.card) return;
    if (p.conditionUsed) { sendTo(pid, { type: 'error', msg: 'Карта условий уже использована' }); return; }
    const card = p.card.conditionCard; if (!card) return;
    const def = CONDITION_BY_ID[card.id];
    if (!def || def.trigger !== 'manual') {
      sendTo(pid, { type: 'error', msg: 'Эта карта срабатывает автоматически — ждите нужного события' });
      return;
    }
    p.conditionUsed = true;
    gs.conditionTriggered[pid] = true;
    broadcastAll({
      type: 'condition_triggered', playerId: pid, playerName: p.name,
      conditionName: def.name, conditionIcon: def.icon,
      conditionDesc: def.conditionDesc, effectDesc: def.effectDesc,
    });
    if (def.apply) def.apply(pid, gs, broadcastAll, sendTo, { targetId });
    broadcastAll(getPublicState());
  }

  function joinOrReconnect(cid, name, requestedPlayerId, isConnectionTaken) {
    if (requestedPlayerId && gs.players[requestedPlayerId] && gs.players[requestedPlayerId].name === name) {
      if (isConnectionTaken(requestedPlayerId)) {
        sendTo(cid, { type: 'error', msg: 'Соединение уже активно' });
        return null;
      }
      sendTo(cid, { type: 'joined', playerId: requestedPlayerId });
      sendTo(cid, getPublicState());
      if (gs.players[requestedPlayerId].card) sendTo(cid, { type: 'card', card: gs.players[requestedPlayerId].card });
      return requestedPlayerId;
    }
    if (gs.phase !== 'lobby') { sendTo(cid, { type: 'error', msg: 'Игра уже идёт' }); return null; }
    const isFirst = Object.keys(gs.players).length === 0;
    gs.players[cid] = { id: cid, name, card: null, revealed: [], eliminated: false, ready: false, actionUsed: false, conditionUsed: false };
    if (isFirst) gs.hostId = cid;
    sendTo(cid, { type: 'joined', playerId: cid });
    broadcastAll({ type: 'log', msg: `👤 ${name} зашёл в лобби` });
    broadcastAll(getPublicState());
    return cid;
  }

  function handleReady(pid) {
    const p = gs.players[pid];
    if (!p || p.eliminated) return;
    p.ready = true;
    broadcastAll(getPublicState());
    const active = Object.values(gs.players).filter(pl => !pl.eliminated);
    if (active.every(pl => pl.ready) && gs.phase === 'discussion') {
      const vthr = gs.votesSchedule[gs.round] || 0;
      if (vthr > 0) {
        openVoting();
      } else {
        gs.round++;
        if (gs.round >= 5) { endGame(Object.values(gs.players).filter(pl => !pl.eliminated)); return; }
        advanceToNextRound();
      }
    }
  }

  function restart(cid, hostName) {
    gs = newGameState(cid, hostName);
    broadcastAll(getPublicState());
    broadcastAll({ type: 'log', msg: '🔄 Игра сброшена.' });
  }

  /**
   * Полный сброс партии, инициированный из консоли сервера (не игроком).
   * Лобби становится пустым — все клиенты увидят пустой список и должны
   * заново ввести имя через 'join', хост определится по первому вошедшему.
   */
  function forceRestart(reason) {
    gs = newGameState();
    broadcastAll(getPublicState());
    broadcastAll({ type: 'log', msg: reason || '🔄 Сессия перезапущена администратором сервера.' });
  }

  function chat(pid, text) {
    const p = gs.players[pid]; if (!p) return;
    const trimmed = (text || '').trim().slice(0, 300);
    if (!trimmed) return;
    broadcastAll({ type: 'chat', name: p.name, text: trimmed, eliminated: p.eliminated });
  }

  function playerDisconnected(pid) {
    const pp = gs.players[pid];
    if (pp) broadcastAll({ type: 'log', msg: `⚠️ ${pp.name} потерял соединение` });
    broadcastAll(getPublicState());
  }

  return {
    getGs, getPublicState, isAdultMode, setAdultMode,
    startGame, revealCard, castVote, playAction, playCondition,
    joinOrReconnect, handleReady, restart, forceRestart, chat, playerDisconnected,
  };
}

module.exports = { createGame, newGameState };
