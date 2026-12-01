'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { WebSocketServer } = require('ws');
const { Game, team } = require('./game');

const PORT = process.env.PORT || 3000;
const PUBLIC = path.join(__dirname, 'public');
// Nur diese Dateien werden ausgeliefert
const FILES = {
  '/': ['index.html', 'text/html; charset=utf-8', 'no-cache'],
  '/index.html': ['index.html', 'text/html; charset=utf-8', 'no-cache'],
  '/manifest.webmanifest': ['manifest.webmanifest', 'application/manifest+json', 'public, max-age=3600'],
  '/icon-180.png': ['icon-180.png', 'image/png', 'public, max-age=86400'],
  '/icon-512.png': ['icon-512.png', 'image/png', 'public, max-age=86400'],
};
const BOT_NAMES = ['Sepp', 'Resi', 'Hias', 'Vroni', 'Xaver', 'Zenzi', 'Wastl', 'Burgl', 'Ferdl', 'Gretl'];
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const MAX_LEAGUE = 4; // 5 Ligen: 0 … 4
const cleanLeague = (l) => (Number.isInteger(l) && l >= 0 && l <= MAX_LEAGUE ? l : 0);

const rooms = new Map();

// ---------------- HTTP ----------------
const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname === '/healthz') { res.writeHead(200); return res.end('ok'); }
  const f = FILES[url.pathname];
  if (f) {
    return fs.readFile(path.join(PUBLIC, f[0]), (err, data) => {
      if (err) { res.writeHead(404); return res.end('Nicht gefunden'); }
      res.writeHead(200, { 'Content-Type': f[1], 'Cache-Control': f[2] });
      res.end(data);
    });
  }
  res.writeHead(404); res.end('Nicht gefunden');
});

// ---------------- Räume ----------------
function newCode() {
  let c;
  do { c = Array.from({ length: 4 }, () => CODE_CHARS[crypto.randomInt(CODE_CHARS.length)]).join(''); }
  while (rooms.has(c));
  return c;
}

function createRoom() {
  const room = { code: newCode(), seats: [null, null, null, null], host: 0, botTimer: null, lastActive: Date.now() };
  room.game = new Game(() => update(room));
  rooms.set(room.code, room);
  return room;
}

const isBot = (room, i) => !!room.seats[i] && (room.seats[i].bot || room.seats[i].auto);

function send(ws, msg) { if (ws && ws.readyState === 1) ws.send(JSON.stringify(msg)); }

function view(room, me) {
  const g = room.game;
  return {
    t: 'state',
    room: room.code,
    me,
    host: room.host,
    seats: room.seats.map((s) => s && {
      name: s.name, bot: s.bot, auto: s.auto, connected: s.bot || s.connected, league: s.bot ? null : (s.league || 0),
    }),
    promo: room.promo || null,
    ...g.publicState(),
    hand: g.handView(me),
    canRaise: g.canRaise(me),
  };
}

// Gewinner-Team steigt eine Liga auf (Bots haben keine Liga)
function promote(room) {
  const g = room.game;
  room.promo = [];
  room.seats.forEach((s, i) => {
    if (!s || s.bot || i % 2 !== g.winner) return;
    const from = s.league || 0, to = Math.min(MAX_LEAGUE, from + 1);
    s.league = to;
    room.promo.push({ seat: i, from, to });
    if (s.ws) send(s.ws, { t: 'league', league: to });
  });
}

function update(room) {
  if (room.game.phase === 'gameEnd' && !room.promoted) { room.promoted = true; promote(room); }
  room.seats.forEach((s, i) => { if (s && s.ws) send(s.ws, view(room, i)); });
  scheduleBots(room);
}

function scheduleBots(room) {
  clearTimeout(room.botTimer);
  room.botTimer = null;
  const g = room.game;
  const actors = g.whoActs();
  if (!actors.length || !actors.every((i) => isBot(room, i))) return;
  const delay = g.pending ? 1600 : 800 + Math.random() * 900;
  room.botTimer = setTimeout(() => {
    const a = g.whoActs();
    if (a.length && a.every((i) => isBot(room, i))) {
      g.botAct(a[Math.floor(Math.random() * a.length)]);
      update(room);
    }
  }, delay);
}

function reassignHost(room) {
  const s = room.seats[room.host];
  if (s && !s.bot) return;
  const h = room.seats.findIndex((x) => x && !x.bot && x.connected);
  const any = room.seats.findIndex((x) => x && !x.bot);
  room.host = h >= 0 ? h : (any >= 0 ? any : 0);
}

function cleanName(n) {
  n = String(n || '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 16);
  return n || 'Spieler';
}

function attach(ws, room, seatIdx) {
  const s = room.seats[seatIdx];
  if (s.ws && s.ws !== ws) { s.ws.ctx = null; try { s.ws.close(4000, 'replaced'); } catch {} }
  s.ws = ws; s.connected = true; s.auto = false;
  clearTimeout(s.discTimer);
  ws.ctx = { room, token: s.token };
  send(ws, { t: 'joined', room: room.code, token: s.token, seat: seatIdx });
  reassignHost(room);
  update(room);
}

function seatOf(ws) {
  const c = ws.ctx;
  if (!c) return -1;
  return c.room.seats.findIndex((s) => s && s.token === c.token);
}

function onClose(ws) {
  const c = ws.ctx;
  if (!c) return;
  const room = c.room;
  const i = seatOf(ws);
  if (i < 0) return;
  const s = room.seats[i];
  if (s.ws !== ws) return;
  s.ws = null; s.connected = false;
  clearTimeout(s.discTimer);
  if (room.game.phase === 'lobby') {
    s.discTimer = setTimeout(() => {
      const j = room.seats.indexOf(s);
      if (j >= 0 && !s.connected && room.game.phase === 'lobby') { room.seats[j] = null; reassignHost(room); update(room); }
    }, 20000);
  } else {
    s.discTimer = setTimeout(() => { if (!s.connected) { s.auto = true; update(room); } }, 15000);
  }
  reassignHost(room);
  update(room);
}

// ---------------- Nachrichten ----------------
function handle(ws, m) {
  if (!m || typeof m.t !== 'string') return;
  const err = (msg) => send(ws, { t: 'error', msg });

  if (m.t === 'create') {
    const room = createRoom();
    room.seats[0] = { name: cleanName(m.name), league: cleanLeague(m.league), token: crypto.randomUUID(), bot: false, auto: false, connected: true };
    room.host = 0;
    return attach(ws, room, 0);
  }

  if (m.t === 'join') {
    const room = rooms.get(String(m.room || '').toUpperCase().trim());
    if (!room) return err('Diesen Tisch gibt es nicht (mehr). Bitte Code prüfen.');
    room.lastActive = Date.now();
    const known = typeof m.token === 'string' && room.seats.findIndex((s) => s && s.token === m.token);
    if (known !== false && known >= 0) {
      if (m.name) room.seats[known].name = cleanName(m.name);
      return attach(ws, room, known);
    }
    if (m.rejoinOnly) return err('Dein Platz ist nicht mehr frei.');
    if (room.game.phase !== 'lobby') return err('An diesem Tisch wird schon gespielt.');
    const free = room.seats.findIndex((s) => !s);
    if (free < 0) return err('Der Tisch ist voll.');
    room.seats[free] = { name: cleanName(m.name), league: cleanLeague(m.league), token: crypto.randomUUID(), bot: false, auto: false, connected: true };
    return attach(ws, room, free);
  }

  const me = seatOf(ws);
  if (me < 0) return;
  const room = ws.ctx.room;
  const g = room.game;
  room.lastActive = Date.now();
  const isHost = room.host === me;
  let e = null;

  switch (m.t) {
    case 'sit': {
      const to = m.seat;
      if (g.phase !== 'lobby' || !Number.isInteger(to) || to < 0 || to > 3 || room.seats[to]) return;
      room.seats[to] = room.seats[me]; room.seats[me] = null;
      if (room.host === me) room.host = to;
      break;
    }
    case 'addBot': {
      const to = m.seat;
      if (!isHost || g.phase !== 'lobby' || !Number.isInteger(to) || to < 0 || to > 3 || room.seats[to]) return;
      const used = new Set(room.seats.filter(Boolean).map((s) => s.name));
      const name = BOT_NAMES.filter((n) => !used.has(n))[Math.floor(Math.random() * 4)] || 'Bot';
      room.seats[to] = { name, token: crypto.randomUUID(), bot: true, auto: false, connected: true };
      break;
    }
    case 'removeBot': {
      const s = room.seats[m.seat];
      if (!isHost || g.phase !== 'lobby' || !s || !s.bot) return;
      room.seats[m.seat] = null;
      break;
    }
    case 'start':
      if (!isHost) return err('Nur der Gastgeber kann das Spiel starten.');
      if (g.phase !== 'lobby' && g.phase !== 'gameEnd') return;
      if (room.seats.some((s) => !s)) return err('Es braucht vier Spieler.');
      room.promoted = false; room.promo = null;
      g.startGame();
      break;
    case 'lobby':
      if (!isHost || g.phase !== 'gameEnd') return;
      g.clearTimers(); g.phase = 'lobby'; g.resetRoundState(); g.score = [0, 0]; g.hands = [[], [], [], []];
      room.promoted = false; room.promo = null;
      room.seats.forEach((s, i) => { if (s && s.auto) room.seats[i] = null; });
      break;
    case 'leave': {
      const s = room.seats[me];
      ws.ctx = null; clearTimeout(s.discTimer);
      if (g.phase === 'lobby') room.seats[me] = null;
      else { s.ws = null; s.connected = false; s.auto = true; }
      reassignHost(room);
      break;
    }
    case 'swap': e = g.requestSwap(me); break;
    case 'swapAnswer': e = g.answerSwap(me, !!m.accept); break;
    case 'schlag': e = g.chooseSchlag(me, m.rank); break;
    case 'farbe': e = g.chooseFarbe(me, m.suit); break;
    case 'play': e = g.playCard(me, m.card); break;
    case 'raise': e = g.raise(me); break;
    case 'answer': e = g.answer(me, !!m.accept); break;
    case 'emote': {
      const now = Date.now();
      if (typeof m.id !== 'string' || !/^[a-z0-9_]{1,20}$/.test(m.id)) return;
      if (now - (ws.lastEmote || 0) < 1200) return;
      ws.lastEmote = now;
      room.seats.forEach((s) => { if (s && s.ws) send(s.ws, { t: 'emote', seat: me, id: m.id }); });
      return;
    }
    default: return;
  }
  if (e) return err(e);
  update(room);
}

// ---------------- WebSocket ----------------
const wss = new WebSocketServer({ server, maxPayload: 4096 });
wss.on('connection', (ws) => {
  ws.isAlive = true;
  ws.on('pong', () => { ws.isAlive = true; });
  ws.on('message', (data) => {
    let m;
    try { m = JSON.parse(data); } catch { return; }
    try { handle(ws, m); } catch (ex) { console.error(ex); }
  });
  ws.on('close', () => onClose(ws));
});

setInterval(() => {
  for (const ws of wss.clients) {
    if (!ws.isAlive) { ws.terminate(); continue; }
    ws.isAlive = false; ws.ping();
  }
  const now = Date.now();
  for (const [code, room] of rooms) {
    const anyone = room.seats.some((s) => s && !s.bot && s.connected);
    if (!anyone && now - room.lastActive > 30 * 60 * 1000) {
      room.game.destroy(); clearTimeout(room.botTimer); rooms.delete(code);
    }
    if (anyone) room.lastActive = now;
  }
}, 25000);

server.listen(PORT, () => console.log(`Watten läuft auf http://localhost:${PORT}`));
