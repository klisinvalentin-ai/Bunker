/**
 * websocket.js — минимальная реализация протокола WebSocket (RFC 6455)
 * без внешних зависимостей. Используется только текстовый JSON-фрейм.
 */

const crypto = require('crypto');

function generateAcceptKey(key) {
  return crypto.createHash('sha1')
    .update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11')
    .digest('base64');
}

/** Кодирует JS-объект в одиночный текстовый WebSocket-фрейм */
function encodeMessage(data) {
  const buf = Buffer.from(JSON.stringify(data), 'utf8');
  const len = buf.length;
  let h;
  if (len < 126) {
    h = Buffer.alloc(2); h[0] = 0x81; h[1] = len;
  } else if (len < 65536) {
    h = Buffer.alloc(4); h[0] = 0x81; h[1] = 126; h.writeUInt16BE(len, 2);
  } else {
    h = Buffer.alloc(10); h[0] = 0x81; h[1] = 127; h.writeBigUInt64BE(BigInt(len), 2);
  }
  return Buffer.concat([h, buf]);
}

/**
 * Декодирует один фрейм из начала буфера.
 * Возвращает { type: 'message'|'close', data? } или null если фрейм неполный/невалидный.
 * ВАЖНО: не сдвигает буфер сам — это делает вызывающий код через consumedBytes().
 */
function decodeMessage(buf) {
  if (buf.length < 2) return null;
  const op = buf[0] & 0x0f;
  if (op === 0x8) return { type: 'close' };
  if (!(buf[0] & 0x80)) return null; // fin bit not set — игнорируем фрагментацию

  const masked = (buf[1] & 0x80) !== 0;
  let len = buf[1] & 0x7f, off = 2;
  if (len === 126) { len = buf.readUInt16BE(2); off = 4; }
  else if (len === 127) { len = Number(buf.readBigUInt64BE(2)); off = 10; }
  if (buf.length < off + (masked ? 4 : 0) + len) return null; // ждём остальные байты

  let payload;
  if (masked) {
    const m = buf.slice(off, off + 4); off += 4;
    payload = Buffer.alloc(len);
    for (let i = 0; i < len; i++) payload[i] = buf[off + i] ^ m[i % 4];
  } else {
    payload = buf.slice(off, off + len);
  }

  try {
    return { type: 'message', data: JSON.parse(payload.toString('utf8')) };
  } catch {
    return null;
  }
}

/** Считает сколько байт от начала буфера занимает текущий фрейм (для сдвига буфера) */
function frameLength(buf) {
  let len = buf[1] & 0x7f, off = 2;
  if (len === 126) { len = buf.readUInt16BE(2); off = 4; }
  else if (len === 127) { len = Number(buf.readBigUInt64BE(2)); off = 10; }
  const masked = (buf[1] & 0x80) !== 0;
  return off + (masked ? 4 : 0) + len;
}

/** Формирует HTTP-ответ для апгрейда соединения до WebSocket */
function buildUpgradeResponse(secWebSocketKey) {
  const accept = generateAcceptKey(secWebSocketKey);
  return 'HTTP/1.1 101 Switching Protocols\r\n' +
         'Upgrade: websocket\r\n' +
         'Connection: Upgrade\r\n' +
         `Sec-WebSocket-Accept: ${accept}\r\n\r\n`;
}

module.exports = { encodeMessage, decodeMessage, frameLength, buildUpgradeResponse };
