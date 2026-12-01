'use strict';
// Watten – Spiellogik (bayerische Variante, 32 Karten, 2 gegen 2)

const SUITS = ['E', 'G', 'H', 'S']; // Eichel, Gras, Herz, Schellen
const RANKS = ['7', '8', '9', '10', 'U', 'O', 'K', 'A'];
// Die drei "Kritischen" – stechen alles
const CRIT = {
  HK: { tag: 'maxi', p: 1000 },  // Maxi: Herz-König
  S7: { tag: 'belle', p: 990 },  // Belle: Schellen-Sieben
  E7: { tag: 'spitz', p: 980 },  // Spitz: Eichel-Sieben
};
const TARGET = Number(process.env.WATTEN_TARGET) || 18; // nur zum Testen änderbar
const BASE_STAKE = 2;
const MAX_STAKE = 5;

const card = (id) => ({ id, s: id[0], r: id.slice(1) });
const team = (seat) => seat % 2;

function info(c, ctx) {
  const crit = CRIT[c.id];
  if (crit) return { p: crit.p, tag: crit.tag };
  const ri = RANKS.indexOf(c.r);
  if (ctx.schlag && c.r === ctx.schlag) {
    return c.s === ctx.farbe ? { p: 900, tag: 'guter' } : { p: 800, tag: 'schlag' };
  }
  if (ctx.farbe && c.s === ctx.farbe) return { p: 500 + ri, tag: 'farbe' };
  if (ctx.led && c.s === ctx.led) return { p: 100 + ri, tag: '' };
  return { p: 0, tag: '' };
}

// Index (im Stich) der aktuell höchsten Karte; bei Gleichstand gewinnt die zuerst gespielte
function bestIndex(trick, ctx) {
  const c2 = { ...ctx, led: trick[0].card.s };
  let best = 0;
  let bp = info(trick[0].card, c2).p;
  for (let i = 1; i < trick.length; i++) {
    const p = info(trick[i].card, c2).p;
    if (p > bp) { best = i; bp = p; }
  }
  return best;
}

function shuffle(a) {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

class Game {
  constructor(onChange, opts = {}) {
    this.onChange = onChange || (() => {});
    this.trickDelay = opts.trickDelay ?? 2000;
    this.roundDelay = opts.roundDelay ?? 5500;
    this.timers = new Set();
    this.phase = 'lobby';
    this.round = 0;
    this.score = [0, 0];
    this.hands = [[], [], [], []];
    this.dealer = Math.floor(Math.random() * 4);
    this.resetRoundState();
  }

  resetRoundState() {
    this.schlag = null;
    this.farbe = null;
    this.trick = [];
    this.trickWinner = null;
    this.tricksWon = [0, 0];
    this.tricksBySeat = [0, 0, 0, 0];
    this.schlagBy = null;   // wer den Schlag ansagt
    this.farbBy = null;     // wer die Trumpffarbe ansagt
    this.swapAsk = false;   // Tausch-Anfrage offen?
    this.swapUsed = false;  // Tausch pro Runde nur einmal fragen
    this.stake = BASE_STAKE;
    this.lastRaiser = null;
    this.pending = null;
    this.roundResult = null;
    this.turn = null;
    this.lastEvent = null;
  }

  later(fn, ms) {
    const t = setTimeout(() => { this.timers.delete(t); fn(); this.onChange(); }, ms);
    this.timers.add(t);
  }
  clearTimers() { for (const t of this.timers) clearTimeout(t); this.timers.clear(); }
  destroy() { this.clearTimers(); }

  get vorhand() { return (this.dealer + 1) % 4; }
  get farbWaehler() { return (this.dealer + 2) % 4; }
  ctx() { return { schlag: this.schlag, farbe: this.farbe }; }

  startGame() {
    this.clearTimers();
    this.score = [0, 0];
    this.winner = null;
    this.dealer = Math.floor(Math.random() * 4);
    this.startRound();
  }

  startRound() {
    this.resetRoundState();
    this.round++;
    const deck = shuffle(SUITS.flatMap((s) => RANKS.map((r) => card(s + r))));
    this.hands = [0, 1, 2, 3].map((i) => deck.slice(i * 5, i * 5 + 5));
    this.phase = 'schlag';
    this.schlagBy = this.vorhand;
    this.farbBy = this.farbWaehler;
    this.turn = this.schlagBy;
  }

  // Schlag-Ansager fragt den Farb-Ansager, ob sie die Rollen tauschen
  requestSwap(seat) {
    if (this.phase !== 'schlag' || seat !== this.schlagBy || this.swapAsk) return 'Tauschen ist gerade nicht möglich.';
    if (this.swapUsed) return 'Pro Runde kann nur einmal gefragt werden.';
    this.swapAsk = true;
    this.turn = this.farbBy;
    this.lastEvent = { type: 'swapAsk', seat };
    return null;
  }

  answerSwap(seat, accept) {
    if (this.phase !== 'schlag' || !this.swapAsk || seat !== this.farbBy) return 'Keine Tausch-Anfrage an dich.';
    this.swapAsk = false;
    this.swapUsed = true;
    if (accept) [this.schlagBy, this.farbBy] = [this.farbBy, this.schlagBy];
    this.turn = this.schlagBy;
    this.lastEvent = { type: accept ? 'swapYes' : 'swapNo', seat };
    return null;
  }

  chooseSchlag(seat, rank) {
    if (this.phase !== 'schlag' || seat !== this.schlagBy || this.swapAsk) return 'Du bist nicht dran.';
    if (!RANKS.includes(rank)) return 'Ungültiger Schlag.';
    this.schlag = rank;
    this.phase = 'farbe';
    this.turn = this.farbBy;
    return null;
  }

  chooseFarbe(seat, suit) {
    if (this.phase !== 'farbe' || seat !== this.farbBy) return 'Du bist nicht dran.';
    if (!SUITS.includes(suit)) return 'Ungültige Farbe.';
    this.farbe = suit;
    this.phase = 'play';
    this.turn = this.vorhand;
    return null;
  }

  canRaise(seat) {
    return this.phase === 'play' && this.turn === seat && !this.pending &&
      this.lastRaiser !== team(seat) && this.stake < MAX_STAKE;
  }

  raise(seat) {
    if (!this.canRaise(seat)) return 'Erhöhen ist gerade nicht möglich.';
    this.pending = { team: team(seat), seat, to: this.stake + 1 };
    this.lastEvent = { type: 'raise', seat, to: this.stake + 1 };
    return null;
  }

  answer(seat, accept) {
    if (this.phase !== 'play' || !this.pending) return 'Nix zum Beantworten.';
    if (team(seat) === this.pending.team) return 'Dein Team hat selbst erhöht.';
    const p = this.pending;
    this.pending = null;
    if (accept) {
      this.stake = p.to;
      this.lastRaiser = p.team;
      this.lastEvent = { type: 'accept', seat, to: p.to };
    } else {
      this.lastEvent = { type: 'fold', seat };
      this.endRound(p.team, this.stake, 'gepasst', seat);
    }
    return null;
  }

  playCard(seat, id) {
    if (this.phase !== 'play' || this.turn !== seat) return 'Du bist nicht dran.';
    if (this.pending) return 'Erst muss auf das Watten geantwortet werden.';
    const hand = this.hands[seat];
    const idx = hand.findIndex((c) => c.id === id);
    if (idx < 0) return 'Die Karte hast du nicht.';
    const [c] = hand.splice(idx, 1);
    this.trick.push({ seat, card: c });
    this.lastEvent = null;
    if (this.trick.length < 4) {
      this.turn = (seat + 1) % 4;
      return null;
    }
    const w = this.trick[bestIndex(this.trick, this.ctx())].seat;
    this.trickWinner = w;
    this.tricksWon[team(w)]++;
    this.tricksBySeat[w]++;
    this.phase = 'trickEnd';
    this.turn = null;
    this.later(() => {
      if (this.tricksWon[team(w)] >= 3) {
        this.endRound(team(w), this.stake, 'stiche');
      } else {
        this.trick = [];
        this.trickWinner = null;
        this.phase = 'play';
        this.turn = w;
      }
    }, this.trickDelay);
    return null;
  }

  endRound(winTeam, points, reason, foldSeat = null) {
    this.score[winTeam] += points;
    this.roundResult = { team: winTeam, points, reason, foldSeat, tricks: [...this.tricksWon] };
    this.pending = null;
    this.turn = null;
    if (this.score[winTeam] >= TARGET) {
      this.phase = 'gameEnd';
      this.winner = winTeam;
      return;
    }
    this.phase = 'roundEnd';
    this.later(() => {
      this.dealer = (this.dealer + 1) % 4;
      this.startRound();
    }, this.roundDelay);
  }

  // Wer muss gerade handeln?
  whoActs() {
    switch (this.phase) {
      case 'schlag': return [this.swapAsk ? this.farbBy : this.schlagBy];
      case 'farbe': return [this.farbBy];
      case 'play':
        if (this.pending) return [0, 1, 2, 3].filter((s) => team(s) !== this.pending.team);
        return [this.turn];
      default: return [];
    }
  }

  publicState() {
    const ctx = this.ctx();
    const led = this.trick[0]?.card.s;
    return {
      tricksBySeat: this.tricksBySeat,
      led: led || null,
      trickBest: this.trick.length ? this.trick[bestIndex(this.trick, ctx)].seat : null,
      phase: this.phase,
      round: this.round,
      dealer: this.dealer,
      vorhand: this.vorhand,
      farbWaehler: this.farbWaehler,
      schlagBy: this.schlagBy,
      farbBy: this.farbBy,
      swapAsk: this.swapAsk,
      swapUsed: this.swapUsed,
      turn: this.turn,
      schlag: this.schlag,
      farbe: this.farbe,
      score: this.score,
      target: TARGET,
      tricksWon: this.tricksWon,
      stake: this.stake,
      maxStake: MAX_STAKE,
      lastRaiser: this.lastRaiser,
      pending: this.pending,
      trick: this.trick.map((t) => ({ seat: t.seat, card: t.card, tag: info(t.card, { ...ctx, led }).tag })),
      trickWinner: this.trickWinner,
      roundResult: this.roundResult,
      winner: this.winner ?? null,
      lastEvent: this.lastEvent,
      counts: this.hands.map((h) => h.length),
    };
  }

  handView(seat) {
    const ctx = this.ctx();
    // Würde die Karte den aktuellen Stich übernehmen?
    let bestP = null, c2 = null;
    if (this.phase === 'play' && this.trick.length) {
      c2 = { ...ctx, led: this.trick[0].card.s };
      bestP = info(this.trick[bestIndex(this.trick, ctx)].card, c2).p;
    }
    return this.hands[seat]
      .map((c) => ({ ...c, ...info(c, ctx), beats: bestP !== null && info(c, c2).p > bestP }))
      .sort((a, b) => b.p - a.p || RANKS.indexOf(b.r) - RANKS.indexOf(a.r) || a.s.localeCompare(b.s));
  }

  // ---------- Bot ----------
  strength(seat) {
    return this.hands[seat].reduce((sum, c) => {
      const { tag, p } = info(c, this.ctx());
      if (['maxi', 'belle', 'spitz'].includes(tag)) return sum + 3;
      if (tag === 'guter') return sum + 2.5;
      if (tag === 'schlag') return sum + 1.6;
      if (tag === 'farbe') return sum + (p >= 505 ? 1 : 0.5);
      return sum;
    }, 0);
  }

  botAct(seat) {
    const hand = this.hands[seat];
    if (this.phase === 'schlag') {
      const cnt = {};
      for (const c of hand) if (!CRIT[c.id]) cnt[c.r] = (cnt[c.r] || 0) + 1;
      const best = Object.entries(cnt).sort((a, b) => b[1] - a[1] || RANKS.indexOf(b[0]) - RANKS.indexOf(a[0]))[0];
      const pair = best && best[1] >= 2;
      if (this.swapAsk) return this.answerSwap(seat, pair || Math.random() < 0.35);
      if (!this.swapUsed && !pair && Math.random() < 0.4) return this.requestSwap(seat);
      return this.chooseSchlag(seat, best ? best[0] : RANKS[Math.floor(Math.random() * 8)]);
    }
    if (this.phase === 'farbe') {
      const cnt = { E: 0, G: 0, H: 0, S: 0 };
      for (const c of hand) if (!CRIT[c.id] && c.r !== this.schlag) cnt[c.s] += 1 + Math.random() * 0.5;
      const suit = Object.entries(cnt).sort((a, b) => b[1] - a[1])[0][0];
      return this.chooseFarbe(seat, suit);
    }
    if (this.phase !== 'play') return null;
    if (this.pending) {
      const s = this.strength(seat);
      return this.answer(seat, s >= 2.5 || Math.random() < 0.3);
    }
    if (this.canRaise(seat) && this.strength(seat) >= 5 && Math.random() < 0.5) return this.raise(seat);

    const ctx = this.ctx();
    let choice;
    if (this.trick.length === 0) {
      const sorted = hand.map((c) => ({ c, p: info(c, { ...ctx, led: c.s }).p })).sort((a, b) => b.p - a.p);
      choice = Math.random() < 0.55 ? sorted[0].c : sorted[sorted.length - 1].c;
    } else {
      const led = this.trick[0].card.s;
      const c2 = { ...ctx, led };
      const bi = bestIndex(this.trick, ctx);
      const bestP = info(this.trick[bi].card, c2).p;
      const partnerWins = team(this.trick[bi].seat) === team(seat);
      const scored = hand.map((c) => ({ c, p: info(c, c2).p })).sort((a, b) => a.p - b.p || RANKS.indexOf(a.c.r) - RANKS.indexOf(b.c.r));
      const winners = scored.filter((x) => x.p > bestP);
      choice = (!partnerWins && winners.length) ? winners[0].c : scored[0].c;
    }
    return this.playCard(seat, choice.id);
  }
}

module.exports = { Game, info, bestIndex, team, SUITS, RANKS, TARGET };
