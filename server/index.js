#!/usr/bin/env node
/**
 * index.js — точка входа сервера «Бункер»
 *
 * Поднимает HTTP-сервер (отдаёт public/index.html) и WebSocket-сервер
 * (без внешних зависимостей, протокол реализован в websocket.js).
 * Вся игровая логика делегирована в gameLogic.js через объект `game`.
 *
 * Запуск: node server/index.js   (или просто start.bat / start.command)
 */

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const os = require('os');

const { encodeMessage, decodeMessage, frameLength, buildUpgradeResponse } = require('./websocket');
const { createGame } = require('./gameLogic');

const PORT = process.env.PORT ? Number(process.env.PORT) : 3000;
const PUBLIC_DIR = path.join(__dirname, '..', 'public');

// ─── Доставка сообщений клиентам ───────────────────────────────────────────
const clients = {};            // connectionId -> socket
const connectionPlayers = {};  // connectionId -> playerId (для переподключений)

function getPlayerId(cid) { return connectionPlayers[cid] || cid; }

function broadcastAll(data) {
  for (const s of Object.values(clients)) {
    if (!s.destroyed) { try { s.write(encodeMessage(data)); } catch {} }
  }
}
function sendTo(id, data) {
  const s = clients[id];
  if (s && !s.destroyed) { try { s.write(encodeMessage(data)); } catch {} }
}

// ─── Игровой движок ─────────────────────────────────────────────────────────
const game = createGame(broadcastAll, sendTo);

// ─── Роутер входящих сообщений от клиента ──────────────────────────────────
function handleMessage(cid, msg) {
  const pid = getPlayerId(cid);
  const gs = game.getGs();
  const p = gs.players[pid];

  switch (msg.action) {
    case 'join': {
      const name = (msg.name || '').trim().slice(0, 24);
      if (!name) return;
      const isConnectionTaken = (playerId) => Object.values(connectionPlayers).includes(playerId);
      const resolvedId = game.joinOrReconnect(cid, name, msg.playerId, isConnectionTaken);
      if (resolvedId) connectionPlayers[cid] = resolvedId;
      break;
    }
    case 'start':
      if (cid !== gs.hostId || gs.phase !== 'lobby') return;
      if (Object.keys(gs.players).length < 2) { sendTo(cid, { type: 'error', msg: 'Нужно минимум 2 игрока' }); return; }
      game.startGame();
      break;
    case 'reveal':
      if (gs.phase !== 'discussion') return;
      game.revealCard(pid, msg.cardKey);
      break;
    case 'ready':
      game.handleReady(pid);
      break;
    case 'vote':
      if (gs.phase !== 'voting' && gs.phase !== 'tiebreak') return;
      game.castVote(pid, msg.targetId);
      break;
    case 'play_card':
      if (!p) return;
      if (msg.cardType === 'action') game.playAction(pid, msg.targetId || null, msg.chosenKey || null);
      else if (msg.cardType === 'condition') game.playCondition(pid, msg.targetId || null);
      break;
    case 'restart':
      if (cid !== gs.hostId) return;
      game.restart(cid, p ? p.name : null);
      break;
    case 'chat':
      if (!p) return;
      game.chat(pid, msg.text);
      break;
  }
}

// ─── HTTP-сервер: отдаёт клиентский index.html ─────────────────────────────
const clientHtml = fs.readFileSync(path.join(PUBLIC_DIR, 'index.html'));

const server = http.createServer((req, res) => {
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end(clientHtml);
});

// ─── WebSocket upgrade + фрейминг ───────────────────────────────────────────
server.on('upgrade', (req, socket) => {
  if (req.headers['upgrade'] !== 'websocket') { socket.destroy(); return; }
  socket.write(buildUpgradeResponse(req.headers['sec-websocket-key']));

  const id = crypto.randomBytes(6).toString('hex');
  clients[id] = socket;
  let buf = Buffer.alloc(0);

  socket.on('data', chunk => {
    buf = Buffer.concat([buf, chunk]);
    while (buf.length >= 2) {
      const msg = decodeMessage(buf);
      if (!msg) break;
      buf = buf.slice(frameLength(buf));
      if (msg.type === 'close') { socket.destroy(); break; }
      if (msg.type === 'message' && msg.data) handleMessage(id, msg.data);
    }
  });

  socket.on('close', () => {
    const pid = getPlayerId(id);
    game.playerDisconnected(pid);
    delete connectionPlayers[id];
    delete clients[id];
  });

  socket.on('error', () => socket.destroy());
});

// ─── Консольные команды (вводятся прямо в окне терминала сервера) ──────────
function listConnectedNames() {
  const gs = game.getGs();
  const names = Object.values(gs.players).map(p => `${p.name}${p.eliminated ? ' (изгнан)' : ''}${p.id === gs.hostId ? ' [хост]' : ''}`);
  return names.length ? names.join(', ') : '(никого)';
}

function printStatus() {
  const gs = game.getGs();
  const phaseNames = { lobby: 'лобби', discussion: 'обсуждение', voting: 'голосование', tiebreak: 'ничья', ended: 'финал' };
  console.log('');
  console.log(`  Фаза:    ${phaseNames[gs.phase] || gs.phase}`);
  console.log(`  Раунд:   ${gs.round + 1} из 5`);
  console.log(`  Игроки:  ${listConnectedNames()}`);
  if (gs.catastrophe) console.log(`  Катастрофа: ${gs.catastrophe.title}`);
  console.log(`  Режим 18+: ${game.isAdultMode() ? 'ВКЛЮЧЁН 🔥' : 'выключен'}`);
  console.log('');
}

function printHelp() {
  console.log('');
  console.log('  Доступные команды:');
  console.log('    restart     — сбросить текущую сессию для всех игроков (новое лобби)');
  console.log('    status      — показать текущую фазу, раунд, игроков и режим 18+');
  console.log('    players     — показать только список подключённых игроков');
  console.log('    adult on    — включить режим 18+ (дерзкие факты персонажей)');
  console.log('    adult off   — выключить режим 18+ (по умолчанию)');
  console.log('    say <текст> — отправить системное сообщение всем в чат/лог');
  console.log('    stop        — остановить сервер и закрыть окно');
  console.log('    help        — показать эту справку');
  console.log('');
  console.log('  Режим 18+ применяется при следующем старте игры (restart → adult on → restart игры).');
  console.log('  Факты и профессии персонажей становятся дерзкими/чёрно-юмористическими (без откровенного контента).');
  console.log('');
}

function handleConsoleCommand(line) {
  const trimmed = line.trim();
  if (!trimmed) return;
  const spaceIdx = trimmed.indexOf(' ');
  const cmd = (spaceIdx === -1 ? trimmed : trimmed.slice(0, spaceIdx)).toLowerCase();
  const rest = spaceIdx === -1 ? '' : trimmed.slice(spaceIdx + 1).trim();

  switch (cmd) {
    case 'restart': {
      const playersBefore = listConnectedNames();
      game.forceRestart('🔄 Сессия перезапущена администратором сервера. Введите имя снова, чтобы войти.');
      console.log(`  ✔ Сессия сброшена (были: ${playersBefore}). Игроки увидят пустое лобби.`);
      break;
    }
    case 'status':
      printStatus();
      break;
    case 'players':
      console.log(`  Игроки: ${listConnectedNames()}`);
      break;
    case 'adult': {
      const arg = rest.toLowerCase();
      if (arg === 'on') {
        game.setAdultMode(true);
        console.log('  🔥 Режим 18+ включён. Дерзкие факты и профессии персонажей появятся при следующем старте партии.');
        console.log('     Если игра уже идёт — текущие карты не меняются, эффект только на новую партию.');
      } else if (arg === 'off') {
        game.setAdultMode(false);
        console.log('  ✔ Режим 18+ выключен. Будут использоваться обычные факты и профессии персонажей.');
      } else {
        console.log(`  Текущий режим 18+: ${game.isAdultMode() ? 'включён 🔥' : 'выключен'}`);
        console.log('  Использование: adult on  |  adult off');
      }
      break;
    }
    case 'say':
      if (!rest) { console.log('  Использование: say <текст>'); break; }
      broadcastAll({ type: 'log', msg: `📢 [Сервер]: ${rest}` });
      console.log(`  ✔ Отправлено всем: ${rest}`);
      break;
    case 'stop':
    case 'exit':
    case 'quit':
      console.log('  Останавливаю сервер...');
      process.exit(0);
      break;
    case 'help':
    case '?':
      printHelp();
      break;
    default:
      console.log(`  Неизвестная команда: "${cmd}". Введите "help" для списка команд.`);
  }
}

function startConsole() {
  if (!process.stdin.isTTY) return; // нет интерактивного терминала — пропускаем (например запуск как сервис)
  process.stdin.setEncoding('utf8');
  console.log('Консоль управления активна. Введите "help" для списка команд (например: restart).');
  process.stdin.on('data', (data) => {
    data.toString().split('\n').forEach(line => {
      if (line.trim()) handleConsoleCommand(line);
    });
  });
}

// ─── Запуск ─────────────────────────────────────────────────────────────────
function getLocalIp() {
  for (const iface of Object.values(os.networkInterfaces())) {
    for (const addr of iface) {
      if (addr.family === 'IPv4' && !addr.internal) return addr.address;
    }
  }
  return 'localhost';
}

server.listen(PORT, '0.0.0.0', () => {
  const ip = getLocalIp();
  console.log('');
  console.log('╔══════════════════════════════════════════╗');
  console.log('║       🏚️  БУНКЕР — сервер запущен         ║');
  console.log('╠══════════════════════════════════════════╣');
  console.log(`║  Локально:  http://localhost:${PORT}          ║`);
  console.log(`║  По сети:   http://${ip}:${PORT}       ║`);
  console.log('╚══════════════════════════════════════════╝');
  console.log('');
  console.log('Окно можно свернуть. Чтобы остановить сервер — закройте это окно или нажмите Ctrl+C.');
  startConsole();
});
