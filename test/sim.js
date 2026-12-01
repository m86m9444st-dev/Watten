const { Game, info, bestIndex } = require('../game');
// Unit checks
const c = (id) => ({ id, s: id[0], r: id.slice(1) });
const ctx = { schlag: 'O', farbe: 'G' };
const t = (ids) => ids.map((id, i) => ({ seat: i, card: c(id) }));
const eq = (a, b, m) => { if (a !== b) { console.error('FAIL', m, a, b); process.exit(1); } };
eq(bestIndex(t(['GA', 'HK', 'S7', 'E7']), ctx), 1, 'Maxi sticht alles');
eq(bestIndex(t(['GA', 'E7', 'S7', 'GO']), ctx), 2, 'Belle sticht Spitz');
eq(bestIndex(t(['GO', 'E7', 'GA', 'HO']), ctx), 1, 'Spitz sticht Guter');
eq(bestIndex(t(['EO', 'HO', 'GA', 'E9']), ctx), 0, 'erster Schlag gewinnt bei Gleichstand');
eq(bestIndex(t(['EO', 'GO', 'GA', 'E9']), ctx), 1, 'Guater > Schlag');
eq(bestIndex(t(['E9', 'EA', 'E8', 'HA']), ctx), 1, 'Eichel-Ass ist jetzt normale Karte');
eq(bestIndex(t(['E9', 'E10', 'G7', 'HA']), ctx), 2, 'Trumpf sticht');
eq(bestIndex(t(['E9', 'E10', 'H8', 'HA']), ctx), 1, 'angespielte Farbe');
eq(bestIndex(t(['E9', 'S8', 'H8', 'HA']), ctx), 0, 'fremde Farbe sticht nie');
// Full bot games
let rounds = 0, raises = 0;
for (let n = 0; n < 300; n++) {
  const g = new Game(null, { trickDelay: 0, roundDelay: 0 });
  g.later = (fn) => fn(); // synchron
  g.startGame();
  let steps = 0;
  while (g.phase !== 'gameEnd') {
    const a = g.whoActs();
    if (!a.length) throw new Error('stuck in ' + g.phase);
    const before = g.phase;
    const e = g.botAct(a[0]);
    if (e) throw new Error('bot error: ' + e + ' in ' + before);
    if (g.pending) raises++;
    if (g.round > rounds) rounds = g.round;
    if (++steps > 20000) throw new Error('endless');
  }
  if (Math.max(...g.score) < 18) throw new Error('bad score');
  const total = g.hands.flat().length;
}
// Tausch beim Ansagen
{
  const g = new Game(null); g.startGame();
  const a = g.schlagBy, b = g.farbBy;
  eq(g.requestSwap(b), 'Tauschen ist gerade nicht möglich.', 'nur Schlag-Ansager fragt');
  eq(g.requestSwap(a), null, 'Anfrage'); eq(g.whoActs()[0], b, 'Farb-Ansager antwortet');
  eq(g.chooseSchlag(a, 'O'), 'Du bist nicht dran.', 'kein Schlag während Anfrage');
  eq(g.answerSwap(b, true), null, 'annehmen'); eq(g.schlagBy, b, 'getauscht'); eq(g.farbBy, a, 'getauscht 2');
  eq(g.requestSwap(b), 'Pro Runde kann nur einmal gefragt werden.', 'nur einmal');
  eq(g.chooseSchlag(b, 'O'), null, 'neuer Schlag-Ansager'); eq(g.chooseFarbe(a, 'H'), null, 'neuer Farb-Ansager');
  eq(g.turn, g.vorhand, 'Vorhand spielt aus');
}
console.log('OK – 300 Partien, max Runden/Partie', rounds, 'Wattn-Ansagen', raises);
