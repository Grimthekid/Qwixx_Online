'use strict';
/* Qwixx: static, peer-to-peer. The host (or the single device) owns the game state. */
let joinTimer = null;
const invited = (new URLSearchParams(location.search).get('room') || '').toUpperCase().slice(0, 4);
const COLORS = ['Red', 'Yellow', 'Green', 'Blue'];
const $ = s => document.querySelector(s);
const app = $('#app');
const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const value = (r, i) => S.layout[r][i];          // index 0..10 -> printed number

const VARIANTS = {
  classic: { label: 'Classic', info: 'The original rows.', need: 5, maxPen: 4 },
  mirror:  { label: 'Mirror', info: 'Red and Yellow count down, Green and Blue count up.', need: 5, maxPen: 4 },
  mixed:   { label: 'Mixed Numbers', info: 'Each row is shuffled. The last number locks it.', need: 5, maxPen: 4 },
  sprint:  { label: 'Sprint', info: 'Lock with 4 crosses. 3 Missed Throws end the game.', need: 4, maxPen: 3 }
};
let variantPick = 'classic';
const rules = () => VARIANTS[S.variant];

function makeLayout(variant) {
  return [0, 1, 2, 3].map(r => {
    const row = Array.from({ length: 11 }, (_, i) => i + 2);
    if (variant === 'mixed') {
      for (let i = 10; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [row[i], row[j]] = [row[j], row[i]];
      }
    } else if ((r >= 2) !== (variant === 'mirror')) row.reverse();
    return row;
  });
}

function variantHTML() {
  return `<label>Variant <select id="variant">${Object.entries(VARIANTS).map(([k, v]) =>
    `<option value="${k}" title="${v.info}" ${k === variantPick ? 'selected' : ''}>${v.label}</option>`).join('')}</select></label>
    <small id="variantInfo">${VARIANTS[variantPick].info}</small>`;
}

let S = null;            // shared game state
let mode = null;         // 'solo' | 'local' | 'host' | 'guest'
let myId = 0;
let net = null, botTimer = null, beat = null, notice = '';
let rollStart = 0, rollTimer = null, heardAt = 0;
const ROLL_MS = 2400;
let seats = new Map();   // host only: guest key -> { id, seen }
let lastRoll = 0, lastSeen = { marks: 0, locks: 0, over: false };
let coachOn = true, soundOn = true, audio = null;

/* ---------- Rules ---------- */
const newPlayer = (id, name, bot = false) =>
  ({ id, name, bot, connected: true, rows: [[], [], [], []], pen: 0, done: false, marked: false });

let version = 0, openCount = 0;
const HOLD_MS = 5000;                       // results stay on screen before the next roll
let holdUntil = 0, holdTimer = null, lastPhase = '', lastTurn = -1, lockCount = 0;
let seen = new Set(), seenBefore = new Set();

/* True the first time something is drawn, so it animates only once. */
const isNew = key => { seen.add(key); return !seenBefore.has(key); };

function toast(text) {
  const el = document.createElement('div');
  el.className = 'toast'; el.textContent = text;
  document.body.append(el);
  setTimeout(() => el.remove(), 2200);
}

function confetti() {
  for (let k = 0; k < 90; k++) {
    const el = document.createElement('i');
    el.className = `confetti r${k % 4}`;
    el.style.left = `${Math.random() * 100}vw`;
    el.style.animationDelay = `${Math.random() * 1.2}s`;
    document.body.append(el);
    setTimeout(() => el.remove(), 5000);
  }
}
let startPick = 'random';      // 'random', 'high' or a seat number

function starterHTML(names) {
  const options = [['random', 'Random'], ['high', 'Highest dice roll'], ...names.map((n, k) => [String(k), n])];
  return `<label>Who starts? <select id="starter">${options.map(([v, t]) =>
    `<option value="${v}" ${v === startPick ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></label>`;
}

/* Sets the first active player and announces how they were picked. */
function pickStarter(game) {
  const ps = game.players;
  let first = Number(startPick);
  if (startPick === 'high') {
    game.phase = 'opening';
    game.open = { pool: ps.map(p => p.id), rolls: {} };
    game.log = 'Everyone rolls two dice. The highest total starts.';
    return game;
  }
  if (startPick === 'random') first = Math.floor(Math.random() * ps.length);
  game.active = ps[first] ? first : 0;
  game.log = `${ps[game.active].name} starts.`;
  return game;
}

function openingRoll(p) {
  const o = S.open;
  if (!o.pool.includes(p.id) || o.rolls[p.id]) return;
  o.rolls[p.id] = [0, 0].map(() => 1 + Math.floor(Math.random() * 6));
  if (!o.pool.every(id => o.rolls[id])) return;
  const total = id => o.rolls[id][0] + o.rolls[id][1];
  const best = Math.max(...o.pool.map(total));
  const tied = o.pool.filter(id => total(id) === best);
  const line = o.pool.map(id => `${S.players.find(x => x.id === id).name} ${total(id)}`).join(', ');
  if (tied.length > 1) {
    S.open = { pool: tied, rolls: {}, last: o.rolls };
    S.log = `Tie (${line}). Tied players roll again.`;
  } else {
    S.active = S.players.findIndex(x => x.id === tied[0]);
    S.phase = 'roll';
    S.log = `${S.players[S.active].name} starts with ${best} (${line}).`;
  }
}

function openingHTML() {
  return S.open.pool.map(id => {
    const p = S.players.find(x => x.id === id), r = S.open.rolls[id] || S.open.last?.[id];
    const fresh = S.open.rolls[id] ? 'pop' : 'old';
    return `<div class="opening"><b>${esc(p.name)}</b><span class="${r && (fresh === 'old' || isNew(`o-${id}-${r}`)) ? fresh : ''}">${r ? r.map(v => '⚀⚁⚂⚃⚄⚅'[v - 1]).join(' ') : '…'}</span><b>${r ? r[0] + r[1] : ''}</b></div>`;
  }).join('');
}

const waitingToRoll = () => S.players.filter(p => S.open.pool.includes(p.id) && !S.open.rolls[p.id]);

function newGame(players) {
  return pickStarter({ variant: variantPick, layout: makeLayout(variantPick), phase: 'roll', active: 0, dice: null, rollId: 0, closed: [false, false, false, false],
    pending: [], log: '', players: players.map(p => newPlayer(p.id, p.name, p.bot)) });
}

/* Left-to-right rule; the last number needs 5 crosses first. Index 11 is the lock. */
function canMark(p, r, i) {
  const row = p.rows[r];
  const last = row.length ? row[row.length - 1] : -1;
  return !S.closed[r] && i > last && i >= 0 && i <= 10 && (i < 10 || row.length >= rules().need);
}

/* All legal moves for a player right now, with the dice that produce them. */
function legalMoves(p) {
  const out = [];
  if (!S || !p || !S.dice) return out;
  const [w1, w2] = S.dice;
  const white = S.phase === 'white' && !p.done;
  const color = S.phase === 'color' && p === S.players[S.active];
  if (!white && !color) return out;
  for (let r = 0; r < 4; r++) for (let i = 0; i < 11; i++) {
    if (!canMark(p, r, i)) continue;
    const v = value(r, i), c = S.dice[r + 2];
    let tip = '';
    if (white && w1 + w2 === v) tip = `White (${w1}) + White (${w2}) = ${v}`;
    if (color) {
      const w = [w1, w2].find(x => x + c === v);
      if (w !== undefined) tip = `White (${w}) + ${COLORS[r]} (${c}) = ${v}`;
    }
    if (tip) out.push({ r, i, tip });
  }
  return out;
}

/* Apply one validated action on the authoritative state. */
function apply(id, a) {
  const p = S.players.find(x => x.id === id);
  if (!p || !a) return;
  const act = S.players[S.active];

  if (a.t === 'open' && S.phase === 'opening') openingRoll(p);
  else if (a.t === 'roll' && S.phase === 'roll' && p === act) {
    S.dice = Array.from({ length: 6 }, () => 1 + Math.floor(Math.random() * 6));
    S.rollId++; S.phase = 'white';
    S.players.forEach(x => { x.done = false; x.marked = false; });
  } else if (a.t === 'mark') {
    if (!legalMoves(p).some(m => m.r === a.r && m.i === a.i)) return;
    p.rows[a.r].push(a.i); p.marked = true;
    if (a.i === 10) {                         // lock bonus
      p.rows[a.r].push(11);
      if (!S.pending.includes(a.r)) S.pending.push(a.r);
      S.log = `${p.name} locked the ${COLORS[a.r]} row!`;
    }
    if (S.phase === 'white') { p.done = true; endWhite(); } else endTurn();
  } else if (a.t === 'skip') {
    if (S.phase === 'white' && !p.done) { p.done = true; endWhite(); }
    else if (S.phase === 'color' && p === act) endTurn();
  }
}

function closeRows() {
  S.pending.forEach(r => (S.closed[r] = true));
  S.pending = [];
  const over = S.closed.filter(Boolean).length >= 2 || S.players.some(p => p.pen >= rules().maxPen);
  if (over) S.phase = 'over';
  return over;
}

function endWhite() {
  if (S.players.every(p => p.done) && !closeRows()) S.phase = 'color';
}

function endTurn() {
  const act = S.players[S.active];
  if (!act.marked) act.pen++;
  if (closeRows()) return;
  S.active = (S.active + 1) % S.players.length;
  S.phase = 'roll';
}

function score(p) {
  const rows = p.rows.map(r => r.length * (r.length + 1) / 2);
  return { rows, pen: p.pen * -5, total: rows.reduce((a, b) => a + b, 0) - p.pen * 5 };
}

/* ---------- Bots: prefer moves that skip as few numbers as possible ---------- */
function botAction(p) {
  if (S.phase === 'opening') return { t: 'open' };
  if (S.phase === 'roll') return { t: 'roll' };
  const gap = m => m.i - (p.rows[m.r].length ? p.rows[m.r].at(-1) : -1) - 1;
  const limit = S.phase === 'white' ? 1 : p.marked ? 2 : 5;
  const good = legalMoves(p).filter(m => gap(m) <= limit);
  const pick = good[Math.floor(Math.random() * good.length)];
  const lazy = S.phase === 'white' && Math.random() < 0.3;
  return pick && !lazy ? { t: 'mark', r: pick.r, i: pick.i } : { t: 'skip' };
}

function scheduleBot() {
  clearTimeout(botTimer);
  if (mode === 'guest' || !S || S.phase === 'over' || S.phase === 'lobby') return;
  const bot = S.phase === 'opening' ? waitingToRoll().find(p => p.bot)
    : S.phase === 'white'
    ? S.players.find(p => p.bot && !p.done)
    : [S.players[S.active]].find(p => p.bot);
  if (bot) botTimer = setTimeout(() => { apply(bot.id, botAction(bot)); sync(); }, Math.max(900, (S.phase === 'roll' ? holdUntil : rollStart + ROLL_MS + 600) - Date.now()));
}

/* ---------- Networking ---------- */
function sync() {
  if (mode === 'host') {
    S.v = ++version;
    seats.forEach((_, key) => net.to(key, { t: 'state', s: S }));
  }
  render();
  scheduleBot();
}

function send(a) {
  if (mode === 'guest') return net.send({ t: 'act', a });
  apply(viewer().id, a);
  sync();
}

function reset() {
  if (mode === 'guest') net?.send({ t: 'bye' });
  if (mode === 'host') seats.forEach((_, key) => net.to(key, { t: 'bye' }));
  mode = null;
  [botTimer, joinTimer, rollTimer, holdTimer].forEach(clearTimeout);
  holdUntil = 0; lastPhase = ''; lastTurn = -1; lockCount = 0; seenBefore = new Set(); lastSeen = { marks: 0, locks: 0, over: false };
  clearInterval(beat);
  net?.close();
  net = S = null;
  seats = new Map(); myId = 0; lastRoll = 0; rollStart = 0; notice = '';
}

function createRoom(name) {
  reset(); mode = 'host';
  if (!window.mqtt) return home('Could not load the network library. Check your connection and reload.');
  const code = Array.from({ length: 4 }, () => 'ABCDEFGHJKLMNPQRSTUVWXYZ'[Math.floor(Math.random() * 24)]).join('');
  app.innerHTML = '<div class="panel center"><div class="spinner"></div><p>Creating room…</p></div>';
  let nextId = 1;
  joinTimer = setTimeout(() => home('Could not reach the relay servers. Try another network.', name), 15000);
  net = hostNet(code, () => {
    clearTimeout(joinTimer);
    S = { phase: 'lobby', code, players: [newPlayer(0, name)] };
    render();
  }, (key, m) => {
    if (!S) return;
    let seat = seats.get(key);
    if (!seat) {
      if (m.t !== 'join') return;
      if (S.phase !== 'lobby' || S.players.length >= 5) {
        net.to(key, { t: 'deny', why: 'That room is full or the game has already started.' });
        return;
      }
      seats.set(key, (seat = { id: nextId++ }));
      S.players.push(newPlayer(seat.id, String(m.name).slice(0, 14) || 'Guest'));
    }
    seat.seen = Date.now();
    const p = S.players.find(x => x.id === seat.id);
    if (!p) return;
    const back = !p.connected;
    if (back) { p.connected = true; p.bot = false; }
    if (m.t === 'bye') { drop(key, p); sync(); }
    else if (m.t === 'join') { net.to(key, { t: 'welcome', id: seat.id }); sync(); }
    else if (m.t === 'act' && S.phase !== 'lobby') { apply(seat.id, m.a); sync(); }
    else {
      net.to(key, m.v === S.v ? { t: 'pong' } : { t: 'state', s: S });
      if (back) sync();
    }
  });
  // Silent guest: flagged after 20 s, replaced by a bot after 60 s (the seat comes back if they return).
  beat = setInterval(() => {
    let changed = false;
    seats.forEach((seat, key) => {
      const p = S.players.find(x => x.id === seat.id), quiet = Date.now() - seat.seen;
      if (!p) return;
      if (S.phase === 'lobby' && quiet > 45000) { drop(key, p); changed = true; return; }
      const connected = quiet < 20000, bot = quiet > 60000;
      if (p.connected !== connected || p.bot !== bot) { p.connected = connected; p.bot = bot; changed = true; }
    });
    if (changed) sync();
  }, 4000);
}

function drop(key, p) {
  seats.delete(key);
  if (S.phase === 'lobby') S.players = S.players.filter(x => x !== p);
  else { p.connected = false; p.bot = true; }
}

function joinRoom(name, code) {
  const retry = msg => home(msg, name, code);
  if (!/^[A-Z]{4}$/.test(code)) return retry('Enter the 4-letter room code.');
  reset(); mode = 'guest';
  if (!window.mqtt) return retry('Could not load the network library. Check your connection and reload.');
  let key = Math.random().toString(36).slice(2, 12);
  try {                                          // the same tab gets its seat back after a reload
    key = sessionStorage.getItem('qwixx-key') || key;
    sessionStorage.setItem('qwixx-key', key);
  } catch { /* storage unavailable */ }
  app.innerHTML = `<div class="panel center"><div class="spinner"></div><h2>Joining ${code}</h2><button data-do="home">Cancel</button></div>`;
  joinTimer = setTimeout(() => retry('No answer from that room. Check the code and keep the host’s page open.'), 25000);
  net = guestNet(code, key, () => net.send({ t: 'join', name }), m => {
    heardAt = Date.now();
    if (m.t === 'welcome') { myId = m.id; clearTimeout(joinTimer); }
    else if (m.t === 'deny') retry(m.why);
    else if (m.t === 'bye') retry('The host closed the room.');
    else if (m.t === 'state' && (!S || m.s.v > S.v)) { S = m.s; render(); }
  });
  beat = setInterval(() => {
    if (!S) return;
    net.send({ t: 'ping', v: S.v });
    if (Date.now() - heardAt > 20000) $('#coach').textContent = 'Connection to the host lost. Trying to reconnect…';
  }, 4000);
}

/* ---------- Sound (Web Audio, no files) ---------- */
function beep(freqs, step = 0.07, type = 'triangle') {
  if (!soundOn || !audio) return;
  freqs.forEach((f, k) => {
    const o = audio.createOscillator(), g = audio.createGain(), t = audio.currentTime + k * step;
    o.type = type; o.frequency.value = f;
    g.gain.setValueAtTime(0.12, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + step * 1.5);
    o.connect(g).connect(audio.destination);
    o.start(t); o.stop(t + step * 1.6);
  });
}

/* Dice on wood: a rattle in the hand, then impacts timed with the tumble animation. */
function diceSound() {
  if (!soundOn || !audio) return;
  audio.resume();
  const rate = audio.sampleRate, now = audio.currentTime, rnd = Math.random;
  const buf = audio.createBuffer(1, rate * 0.05, rate), data = buf.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = (rnd() * 2 - 1) * Math.exp(-i / (rate * 0.004));
  const play = (src, node, vol, t) => {
    const g = audio.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.09);
    node.connect(g).connect(audio.destination);
    src.start(t); src.stop(t + 0.1);
  };
  const click = (at, vol, freq) => {             // hard plastic "clack"
    const src = audio.createBufferSource(), f = audio.createBiquadFilter();
    src.buffer = buf; f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = 2.5;
    src.connect(f); play(src, f, vol, now + at);
  };
  const thud = (at, vol) => {                    // resonance of the table
    const o = audio.createOscillator();
    o.frequency.setValueAtTime(190, now + at);
    o.frequency.exponentialRampToValueAtTime(70, now + at + 0.08);
    play(o, o, vol, now + at);
  };
  for (let k = 0; k < 18; k++) click(rnd() * 0.65, 0.2 + rnd() * 0.3, 2800 + rnd() * 2500);
  [[0.84, 1], [1.08, 0.45], [1.8, 0.55], [2.15, 0.28], [2.3, 0.15]].forEach(([at, v]) => {
    thud(at, 0.25 * v);
    for (let d = 0; d < 6; d++) click(at + rnd() * 0.1, v * (0.4 + rnd() * 0.8), 1400 + rnd() * 2600);
  });
}

/* ---------- Rendering ---------- */
function viewer() {
  if (mode !== 'local') return S.players.find(p => p.id === myId) || S.players[0];
  if (S.phase === 'opening') return waitingToRoll()[0] || S.players[0];
  if (S.phase !== 'white') return S.players[S.active];
  const n = S.players.length;               // pass the device, starting with the roller
  return S.players.map((_, k) => S.players[(S.active + k) % n]).find(p => !p.done);
}

function home(msg = '', name = '', code = invited) {
  reset(); notice = msg;
  $('#coach').textContent = '';
  const tiles = [...'QWIXX'].map((l, k) => `<span class="tile r${k % 4}">${l}</span>`).join('');
  app.innerHTML = `
  <div class="hero">${tiles}<p>Roll. Cross. Lock. 2 to 5 players.</p></div>
  ${notice ? `<p class="alert" role="alert">⚠️ ${esc(notice)}</p>` : ''}
  <div class="line"><input id="name" maxlength="14" value="${esc(name)}" placeholder="Your nickname" aria-label="Nickname"></div>
  <div class="cards">
    <div class="card r0"><b>🏠</b><h2>Host a game</h2><p>Get a code and invite friends.</p><button data-do="create">Create Room</button></div>
    <div class="card r3"><b>🤝</b><h2>Join friends</h2><input id="code" maxlength="4" size="6" value="${esc(code)}" placeholder="CODE" aria-label="Room code"><button data-do="join">Join Room</button></div>
    <div class="card r2"><b>🎲</b><h2>This device</h2><label>Players <select id="count"><option>2</option><option>3</option><option>4</option><option>5</option></select></label>
      ${variantHTML()}
      ${starterHTML(['Player 1 (you)', 'Player 2', 'Player 3', 'Player 4', 'Player 5'])}
      <button data-do="solo">Solo vs AI Bots</button><button data-do="local">Local Pass &amp; Play</button></div>
  </div>`;
}

function coachText(me) {
  const act = S.players[S.active], sum = S.dice ? S.dice[0] + S.dice[1] : 0;
  const stuck = legalMoves(me).length ? '' : ' You have no legal move, so skip.';
  if (S.phase === 'opening') return waitingToRoll().includes(me) ? `${me.name}, roll two dice to decide who starts.` : 'Waiting for the other opening rolls…';
  if (S.phase === 'over') return 'Game over! See the final scores below.';
  if (S.phase === 'roll') return me === act ? `${me.name}, roll the dice.` : `Waiting for ${act.name} to roll…`;
  if (S.phase === 'white') return me.done
    ? 'Phase 1: Waiting for the other players…'
    : `Phase 1 (${me.name}): Everyone may cross off ${sum} (White + White) in any color, or skip.${stuck}`;
  if (me !== act) return `Phase 2: Waiting for ${act.name} to combine 1 White + 1 Colored die…`;
  return `Phase 2: Combine 1 White + 1 Colored die, or end your turn.${me.marked ? '' : ' Skipping now costs a Missed Throw (-5).'}${stuck}`;
}

function diceHTML() {
  if (!S.dice) return '<p>The dice are ready.</p>';
  const PIPS = ['', '4', '2 6', '2 4 6', '0 2 6 8', '0 2 4 6 8', '0 2 3 5 6 8'];
  const FACE = ['', '', 'rotateY(90deg)', 'rotateX(90deg)', 'rotateX(-90deg)', 'rotateY(-90deg)', 'rotateY(180deg)'];
  const SHOW = ['', '', 'rotateY(-90deg)', 'rotateX(-90deg)', 'rotateX(90deg)', 'rotateY(90deg)', 'rotateY(180deg)'];
  return S.dice.map((v, d) => {
    if (d > 1 && (S.closed[d - 2] || S.pending.includes(d - 2))) return '';
    const faces = [1, 2, 3, 4, 5, 6].map(n => `<div class="face" style="transform:${FACE[n]} translateZ(24px)">${
      [...Array(9).keys()].map(k => `<i class="${PIPS[n].split(' ').includes(String(k)) ? 'on' : ''}"></i>`).join('')}</div>`).join('');
    const name = d < 2 ? 'White' : COLORS[d - 2];
    return `<div class="die d${d}" role="img" aria-label="${name} die: ${v}" style="transform:translateZ(-24px) ${SHOW[v]}">${faces}</div>`;
  }).join('');
}

function sheetHTML(p) {
  const moves = legalMoves(p);
  const rows = COLORS.map((color, r) => {
    const marks = p.rows[r], last = marks.length ? marks.at(-1) : -1;
    const cells = [...Array(12).keys()].map(i => {
      const m = moves.find(x => x.r === r && x.i === i), x = marks.includes(i);
      const label = i === 11 ? '🔒' : value(r, i);
      return `<button class="cell ${x && isNew(`${p.id}-${r}-${i}`) ? 'new' : ''} ${x ? 'x' : (i < last || S.closed[r]) ? 'dead' : ''} ${m ? 'legal' : ''}"
        ${m ? `data-r="${r}" data-i="${i}" data-tip="${m.tip}"` : 'disabled'}
        aria-label="${color} ${label}${x ? ', crossed' : ''}">${label}</button>`;
    }).join('');
    return `<div class="row r${r}">${cells}</div><div class="tally r${r}">${color}: ${marks.length} ✕ = ${score(p).rows[r]} pts</div>`;
  }).join('');
  const pens = [...Array(rules().maxPen).keys()].map(k => `<span>${k < p.pen ? '✕' : ''}</span>`).join('');
  return `<div class="sheet"><div class="head"><b>${esc(p.name)}’s sheet</b><span class="total">${score(p).total} pts</span></div>${rows}<div class="pens">Missed Throws (-5) ${pens}</div></div>`;
}

function minisHTML(me) {
  return `<div class="minis">${S.players.filter(p => p !== me).map(p => `
    <div class="mini ${p === S.players[S.active] ? 'active' : ''}"><b>${esc(p.name)} · ${score(p).total} pts</b>
    ${p.rows.map((marks, r) => `<div class="mrow r${r}">${[...Array(12).keys()].map(i =>
      `<i class="${marks.includes(i) ? `x ${isNew(`m${p.id}-${r}-${i}`) ? 'new' : ''}` : ''}">${marks.includes(i) ? '✕' : i === 11 ? '🔒' : value(r, i)}</i>`).join('')}</div>`).join('')}
    <div>Missed: ${p.pen}/${rules().maxPen}</div>
    <small>${!p.connected ? 'Disconnected' : p.bot ? 'AI bot' : 'Connected'}${S.phase === 'white' && p.done ? ', ready' : ''}</small></div>`).join('')}</div>`;
}

function resultsHTML() {
  const res = S.players.map(p => ({ p, ...score(p) })).sort((a, b) => b.total - a.total);
  const winners = res.filter(x => x.total === res[0].total).map(x => esc(x.p.name)).join(' & ');
  return `<div class="panel"><h2>${winners} ${res.filter(x => x.total === res[0].total).length > 1 ? 'tie!' : 'wins!'}</h2>
    <div class="sheet scroll"><table><tr><th>Player</th>${COLORS.map(c => `<th>${c}</th>`).join('')}<th>Penalties</th><th>Total</th></tr>
    ${res.map(x => `<tr><th>${esc(x.p.name)}</th>${x.rows.map(v => `<td>${v}</td>`).join('')}<td>${x.pen}</td><td><b>${x.total}</b></td></tr>`).join('')}</table></div>
    <div class="line">${mode === 'guest' ? 'Waiting for the host to start a new game…' : '<button class="primary" data-do="again">Play Again</button>'}<button data-do="home">Main menu</button></div></div>`;
}

function render() {
  if (!S) return;
  if (S.phase === 'lobby') {
    $('#coach').textContent = 'Share the room code. The host starts once 2 to 5 players have joined.';
    app.innerHTML = `<div class="panel line"><span>Room code</span><strong class="code">${S.code}</strong><button data-do="invite">Copy invite link</button></div>
      <div class="panel">${S.players.map((p, k) => `<p><span class="avatar r${k % 4}">${esc(p.name[0] || '?')}</span> ${esc(p.name)}${p.id === 0 ? ' 👑' : ''}</p>`).join('')}
      <div class="line">${mode === 'host' ? `${variantHTML()}${starterHTML(S.players.map(p => p.name))}<button class="primary" data-do="start" ${S.players.length < 2 ? 'disabled' : ''}>Start game</button>` : 'Waiting for the host…'}
      <button data-do="home">Leave</button></div></div>`;
    return;
  }
  if (!S.dice) lastRoll = 0;           // a new game restarts the roll numbering
  const me = viewer(), act = S.players[S.active], fresh = S.rollId !== lastRoll && !!S.dice;
  if (fresh) {
    rollStart = Date.now();
    clearTimeout(rollTimer);
    rollTimer = setTimeout(render, ROLL_MS + 30);
  }
  const elapsed = Date.now() - rollStart, rolling = elapsed < ROLL_MS;
  if (S.phase === 'roll' && lastPhase !== 'roll' && (S.dice || S.open)) {
    holdUntil = Date.now() + HOLD_MS;
    clearTimeout(holdTimer);
    holdTimer = setTimeout(render, HOLD_MS + 30);
  }
  lastPhase = S.phase;
  const holding = S.phase === 'roll' && Date.now() < holdUntil;
  if (!S.players.some(p => p.pen || p.rows.flat().length) && !S.dice && S.phase === 'opening' && !Object.keys(S.open.rolls).length) seenBefore = new Set();
  seen = new Set();
  const canSkip = (S.phase === 'white' && !me.done) || (S.phase === 'color' && me === act);
  $('#coach').textContent = rolling ? 'The dice are rolling…' : coachText(me);
  app.innerHTML = `${S.phase === 'over' ? resultsHTML() : ''}
    <div class="track">${[['roll', '🎲 Roll'], ['white', '⚪ White dice'], ['color', '🌈 Color die']].map(([k, t]) => `<span class="${S.phase === k ? 'now' : ''}">${t}</span>`).join('')}</div>
    <p class="center"><b>${rules().label}</b>: ${rules().info}</p>
    <p class="center" aria-live="polite">${S.phase === 'opening' ? '' : `${esc(act.name)}’s turn. `}${esc(S.log)}</p>
    <div class="dice ${rolling ? 'rolling' : ''}" style="--skip:-${elapsed}ms">${S.phase === 'opening' || (!S.dice && S.open) ? openingHTML() : diceHTML()}</div>
    <div class="line">
      ${S.phase === 'opening' && waitingToRoll().includes(me) ? '<button class="primary" data-do="open">Roll my 2 dice</button>' : ''}
      ${S.phase === 'roll' && me === act ? `<button class="primary" data-do="roll" ${holding ? 'disabled' : ''}>${holding ? 'Look at the results…' : 'Roll dice'}</button>` : ''}
      ${canSkip ? `<button data-do="skip">${S.phase === 'white' ? 'Skip White Dice' : 'End turn'}</button>` : ''}
      ${S.phase !== 'over' ? '<button data-do="home">Quit</button>' : ''}
    </div><div class="${rolling ? 'busy' : ''}">${sheetHTML(me)}</div>${minisHTML(me)}`;

  seenBefore = seen;
  // Banners and confetti
  if (S.phase !== 'over' && S.phase !== 'opening' && S.active !== lastTurn) toast(`${act.name}’s turn`);
  lastTurn = S.phase === 'opening' ? -1 : S.active;
  const locks = S.closed.filter(Boolean).length + S.pending.length;
  if (locks > lockCount) toast('🔒 Row locked!');
  lockCount = locks;
  if (S.phase === 'over' && !lastSeen.over) confetti();
  // Sound cues from state changes
  const opened = S.phase === 'opening' ? Object.keys(S.open.rolls).length : 0;
  if (opened > openCount) diceSound();
  openCount = opened;
  const now = { marks: S.players.reduce((n, p) => n + p.rows.flat().length + p.pen, 0),
    locks: S.closed.filter(Boolean).length, over: S.phase === 'over' };
  if (fresh) diceSound();
  else if (now.over && !lastSeen.over) beep([523, 659, 784, 1047], 0.15);
  else if (now.locks > lastSeen.locks) beep([880, 660, 440], 0.1);
  else if (now.marks > lastSeen.marks) beep([620]);
  lastSeen = now; lastRoll = S.rollId;
}

/* ---------- Events ---------- */
document.addEventListener('click', e => {
  audio ||= window.AudioContext ? new AudioContext() : null;
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.r) return send({ t: 'mark', r: +b.dataset.r, i: +b.dataset.i });
  const d = b.dataset.do;
  if (d === 'invite') {
    const url = `${location.origin}${location.pathname}?room=${S.code}`;
    navigator.clipboard?.writeText(url).then(() => (b.textContent = 'Link copied ✓'), () => prompt('Copy this link:', url));
    return;
  }
  if (d === 'roll' || d === 'skip' || d === 'open') return send({ t: d });
  if (d === 'home') return home();
  if (d === 'create') return createRoom($('#name').value.trim() || 'Host');
  if (d === 'join') return joinRoom($('#name').value.trim() || 'Guest', $('#code').value.trim().toUpperCase());
  if (d === 'solo' || d === 'local') {
    const n = +$('#count').value, name = $('#name').value.trim() || 'You';
    reset(); mode = d;
    S = newGame([...Array(n).keys()].map(k => d === 'local'
      ? { id: k, name: k === 0 && name !== 'You' ? name : `Player ${k + 1}` }
      : { id: k, name: k === 0 ? name : `Bot ${k}`, bot: k > 0 }));
    return sync();
  }
  if (d === 'start' && S.players.length >= 2) { S = newGame(S.players); return sync(); }
  if (d === 'again') {
    S = newGame(S.players.filter(p => mode !== 'host' || p.connected));
    lastRoll = 0;
    return sync();
  }
});

document.addEventListener('change', e => { if (e.target.id === 'starter') startPick = e.target.value;
  if (e.target.id === 'variant') {
    variantPick = e.target.value;
    $('#variantInfo').textContent = VARIANTS[variantPick].info;
  }
});
$('#helpBtn').onclick = () => $('#help').showModal();
$('#closeHelp').onclick = () => $('#help').close();
document.querySelectorAll('[data-tab]').forEach(t => (t.onclick = () => {
  document.querySelectorAll('#help section').forEach((s, k) => (s.hidden = k !== +t.dataset.tab));
  document.querySelectorAll('[data-tab]').forEach(x => x.classList.toggle('sel', x === t));
}));
$('#coachBtn').onclick = e => {
  coachOn = !coachOn;
  $('#coach').classList.toggle('off', !coachOn);
  e.target.textContent = `Coach: ${coachOn ? 'On' : 'Off'}`;
};
$('#soundBtn').onclick = e => { soundOn = !soundOn; e.target.textContent = `Sound: ${soundOn ? 'On' : 'Off'}`; };

home();
