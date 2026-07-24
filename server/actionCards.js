/**
 * actionCards.js — карты действия (разовый активируемый эффект)
 * Список карт + обработчик playActionCard, который применяет эффект
 * к текущему игровому состоянию.
 */

const ALL_KEYS = ['profession','bio','health','superpower','character','phobia','hobby','baggage','fact'];

const ACTION_CARDS = [
  { id:'peek',      icon:'🔍', name:'Разведка',        timing:'discussion',
    desc:'Подсмотри одну закрытую карту любого игрока. Ты выбираешь — какую именно. Только ты увидишь результат.' },
  { id:'expose',    icon:'📢', name:'Разоблачение',     timing:'discussion',
    desc:'Принуди любого игрока немедленно раскрыть одну закрытую характеристику публично. Ты выбираешь — какую именно.' },
  { id:'extravote', icon:'🗳️', name:'Двойной голос',    timing:'voting',
    desc:'В этом голосовании твой голос считается дважды.' },
  { id:'protect',   icon:'🛡️', name:'Щит',              timing:'voting',
    desc:'Сыграй до подсчёта голосов. В этом голосовании тебя нельзя изгнать.' },
  { id:'swap',      icon:'🔄', name:'Обмен картами',    timing:'discussion',
    desc:'Обменяйся одной раскрытой характеристикой с другим игроком.' },
  { id:'silence',   icon:'🤫', name:'Молчание',         timing:'discussion',
    desc:'Один игрок на 60 секунд не имеет права участвовать в дискуссии.' },
  { id:'steal',     icon:'🦅', name:'Кража карты',      timing:'discussion',
    desc:'Возьми одну закрытую характеристику у любого игрока — ты выбираешь какую. Она переходит к тебе.' },
  { id:'redirect',  icon:'↩️', name:'Перенаправление',  timing:'voting',
    desc:'Перенаправь один голос против тебя на другого игрока.' },
  { id:'amnesty',   icon:'🕊️', name:'Амнистия',         timing:'anytime',
    desc:'Один изгнанный игрок возвращается в игру с правом попасть в бункер.' },
  { id:'alliance',  icon:'🤝', name:'Союз',              timing:'discussion',
    desc:'Заключи тайный союз с одним игроком. Вы не можете голосовать друг против друга в следующем голосовании.' },
];

/**
 * Применяет эффект карты действия к игровому состоянию.
 * @param {object} ctx - { gs, broadcastAll, sendTo, getPublicState }
 * @param {string} pid - id играющего
 * @param {string|null} targetId - id цели (если нужна)
 * @param {string|null} chosenKey - выбранная характеристика (если нужна)
 */
function playActionCard(ctx, pid, targetId, chosenKey) {
  const { gs, broadcastAll, sendTo, getPublicState } = ctx;
  const p = gs.players[pid]; if (!p || !p.card) return;
  if (p.actionUsed) { sendTo(pid, { type:'error', msg:'Карта действия уже использована' }); return; }
  const card = p.card.actionCard; if (!card) return;
  p.actionUsed = true;
  const target = targetId ? gs.players[targetId] : null;
  const tname = target ? target.name : '?';

  switch (card.id) {
    case 'peek': {
      if (!target || !target.card) { sendTo(pid, { type:'error', msg:'Укажи цель' }); p.actionUsed = false; return; }
      const hidden = ALL_KEYS.filter(k => !target.revealed.includes(k));
      if (!hidden.length) { sendTo(pid, { type:'error', msg:'Нет закрытых карт' }); p.actionUsed = false; return; }
      const key = (chosenKey && hidden.includes(chosenKey)) ? chosenKey : hidden[Math.floor(Math.random()*hidden.length)];
      const val = key === 'bio' ? target.card.bio : target.card[key];
      sendTo(pid, { type:'peek_result', targetName:tname, cardKey:key, value:val });
      broadcastAll({ type:'log', msg:`🔍 ${p.name} подсмотрел закрытую карту ${tname}.` });
      break;
    }
    case 'expose': {
      if (!target) { sendTo(pid, { type:'error', msg:'Укажи цель' }); p.actionUsed = false; return; }
      const hidden2 = ALL_KEYS.filter(k => !target.revealed.includes(k));
      if (!hidden2.length) { sendTo(pid, { type:'error', msg:'Нет закрытых карт' }); p.actionUsed = false; return; }
      const expKey = (chosenKey && hidden2.includes(chosenKey)) ? chosenKey : hidden2[0];
      if (!target.revealed.includes(expKey)) target.revealed.push(expKey);
      const expVal = expKey === 'bio'
        ? `${target.card.bio.gender}, ${target.card.bio.age} лет, ${target.card.bio.orientation}`
        : target.card[expKey];
      broadcastAll({ type:'log', msg:`📢 ${p.name} разоблачил ${tname}: ${expKey} = ${expVal}` });
      break;
    }
    case 'extravote':
      gs.extraVotes[pid] = (gs.extraVotes[pid] || 0) + 1;
      broadcastAll({ type:'log', msg:`🗳️ ${p.name} — двойной голос!` });
      break;
    case 'protect':
      gs.protectedIds.push(pid);
      broadcastAll({ type:'log', msg:`🛡️ ${p.name} — щит! Нельзя изгнать.` });
      break;
    case 'swap': {
      if (!target) { sendTo(pid, { type:'error', msg:'Укажи цель' }); p.actionUsed = false; return; }
      const mr = p.revealed.filter(k => !['bio'].includes(k));
      const tr = target.revealed.filter(k => !['bio'].includes(k));
      if (!mr.length || !tr.length) { sendTo(pid, { type:'error', msg:'Нет раскрытых карт для обмена' }); p.actionUsed = false; return; }
      const mk = mr[0], tk = tr[0];
      const tmp = p.card[mk]; p.card[mk] = target.card[tk]; target.card[tk] = tmp;
      broadcastAll({ type:'log', msg:`🔄 ${p.name} обменялся с ${tname} (${mk}↔${tk})` });
      sendTo(pid, { type:'card', card:p.card }); sendTo(targetId, { type:'card', card:target.card });
      break;
    }
    case 'silence':
      if (!target) { sendTo(pid, { type:'error', msg:'Укажи цель' }); p.actionUsed = false; return; }
      gs.silencedIds.push(targetId);
      broadcastAll({ type:'log', msg:`🤫 ${p.name} — ${tname} молчит 60 секунд!` });
      setTimeout(() => {
        gs.silencedIds = gs.silencedIds.filter(id => id !== targetId);
        broadcastAll({ type:'log', msg:`🔊 Молчание ${tname} снято.` });
        broadcastAll(getPublicState());
      }, 60000);
      break;
    case 'steal': {
      if (!target) { sendTo(pid, { type:'error', msg:'Укажи цель' }); p.actionUsed = false; return; }
      const stealable = ['profession','health','superpower','character','phobia','hobby','baggage','fact']
        .filter(k => !target.revealed.includes(k));
      if (!stealable.length) { sendTo(pid, { type:'error', msg:'Нет закрытых карт для кражи' }); p.actionUsed = false; return; }
      const stKey = (chosenKey && stealable.includes(chosenKey)) ? chosenKey : stealable[Math.floor(Math.random()*stealable.length)];
      p.card[stKey] = target.card[stKey];
      if (!p.revealed.includes(stKey)) p.revealed.push(stKey);
      broadcastAll({ type:'log', msg:`🦅 ${p.name} украл у ${tname}: ${stKey} = ${target.card[stKey]}` });
      sendTo(pid, { type:'card', card:p.card });
      break;
    }
    case 'redirect':
      if (!target) { sendTo(pid, { type:'error', msg:'Укажи цель' }); p.actionUsed = false; return; }
      if (!gs.redirects) gs.redirects = {};
      gs.redirects[pid] = targetId;
      broadcastAll({ type:'log', msg:`↩️ ${p.name} — один голос против него перейдёт на ${tname}.` });
      break;
    case 'amnesty':
      if (!target || !target.eliminated) { sendTo(pid, { type:'error', msg:'Укажи изгнанного' }); p.actionUsed = false; return; }
      target.eliminated = false; target.ready = false;
      gs.eliminatedHistory = gs.eliminatedHistory.filter(e => e.id !== targetId);
      broadcastAll({ type:'log', msg:`🕊️ ${p.name} — амнистия! ${tname} возвращается!` });
      break;
    case 'alliance':
      if (!target || targetId === pid) { sendTo(pid, { type:'error', msg:'Укажи другого игрока' }); p.actionUsed = false; return; }
      gs.alliancePairs.push([pid, targetId]);
      broadcastAll({ type:'log', msg:`🤝 ${p.name} и ${tname} — союз!` });
      break;
  }
  broadcastAll(getPublicState());
}

module.exports = { ACTION_CARDS, playActionCard, ALL_KEYS };
