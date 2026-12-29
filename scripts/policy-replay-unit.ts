// An auction with a person in it can be played again, sale for sale, from its seed and commands;
// and nobody can open the desks' records while it is still running.
import assert from 'node:assert/strict';
import { act, advanceClock, ask, canBid, create, estimate, type Engine } from '../src/engine';
import { diagnose, fingerprint, ledger, replay, sameSales } from '../src/policy/diagnose';
import { latest, NEXT, PRIOR, VERSION, type Version } from '../src/policy/core';
import { players, teamIds, type Mode } from '../src/pool';
import { playable } from '../src/saves';

function person(mode: Mode, seed: string, version: Version = VERSION) {
  const you = teamIds[seed.length % 10]!,
    e: Engine = create(mode, [you], seed, true, { realism: 'realistic', version });
  let h = 11;
  for (const c of seed) h = (Math.imul(h, 31) + c.charCodeAt(0)) >>> 0;
  const u = () => (h = (Math.imul(h, 1664525) + 1013904223) >>> 0) / 4294967296;
  let refused = 0;
  for (let n = 0; e.g.phase !== 'end' && n < 200000; n++) {
    const g = e.g, id = g.queue[0]!;
    if (n === 400) assert.equal(diagnose(e), null, 'records opened during an auction'), refused++;
    // Irregular ticks, like a browser that stutters.
    advanceClock(e, 20 + 180 * u());
    const x = u();
    if (g.phase === 'bid') {
      if (canBid(g, you) && ask(g) < estimate(g, id) * 1.1 && x < 0.08) act(e, you, { type: 'bid' }, true);
      else if (x > 0.995) act(e, you, { type: 'pass' }, true);
      else if (x > 0.99) act(e, you, { type: 'finish' }, true);
      else if (x > 0.985) { act(e, you, { type: 'pause' }, true); advanceClock(e, 5000); act(e, you, { type: 'pause' }, true); }
    } else if (g.phase === 'nominate') act(e, you, { type: 'nominate', ids: g.queue.filter((_, i) => i % 9 === 0) }, true);
    else if (g.phase === 'sealed') act(e, you, { type: 'seal', amount: 40 }, true);
    else if (x < 0.2) act(e, you, { type: 'next' }, true);
    // Hands the rest of the opening round to the staff, now and then.
    if (g.phase === 'bid' && g.sold.length === 60 && x < 0.02) act(e, you, { type: 'auto' }, true);
    // A save and a reload in the middle.
    if (n === 900) Object.assign(e, JSON.parse(JSON.stringify(e)));
  }
  assert.equal(e.g.phase, 'end');
  assert(refused || e.g.sold.length < 40);
  return e;
}
let lots = 0, moves = 0, quiet = 0, size = 0, log = 0;
for (const [mode, seed, version] of [['mini', 'r1', VERSION], ['mini', 'rep22', NEXT], ['mega', 'rp3', NEXT]] as const) {
  const e = person(mode, seed, version), d = diagnose(e)!;
  assert(d.build && d.fingerprints.ratings.length === 16 && d.engine === version);
  assert(d.controls.length > 0 && d.controls.every((s) => d.steps.includes(s)));
  assert(d.exact, mode + ' did not replay');
  assert(sameSales(e.g, replay(e).g));
  assert.equal(d.lots.length, e.g.sold.length);
  log = Math.max(log, JSON.stringify(e.log).length);
  size = Math.max(size, JSON.stringify(d).length);
  for (const l of d.lots) {
    const sale = e.g.sold[l.lot]!;
    assert.deepEqual([l.id, l.winner, l.price, l.forecast], [sale.id, sale.winner, sale.price, sale.value]);
    // Every rival's position is there whether or not anybody bid.
    for (const t of teamIds) if (!e.g.humans.includes(t)) assert(l.positions[t], `${t} missing on lot ${l.lot}`);
    for (const m of l.moves) {
      const p = l.positions[m.club]!;
      if (m.kind === 'bid' && m.motive === 'ordinary') assert(m.ask <= p.cap, 'bid above the maximum on record');
      if (p.why && p.cap >= m.ask) assert(p.why.signed! > 0 && p.why.missed > 0, 'a bidder whose squad cannot be finished');
      if (p.why) assert(p.why.instead.length === p.why.insteadPrices.length && p.why.place >= 0 && p.why.idleMissed >= 0);
      if (p.why) assert(Object.values(p.why).every((x) => typeof x !== 'number' || (Number.isFinite(x) && Math.abs(x) < 20000)));
    }
    lots++; moves += l.moves.length; quiet += Number(!l.moves.some((m) => m.kind === 'bid'));
  }
}
// What the game starts now, and that a table's fingerprint notices one changed figure.
assert.equal(create('mini', ['CSK'], 'new', true, latest).g.policy, NEXT);
assert.notEqual(fingerprint([1, 2]), fingerprint([1, 3]));
// Auctions begun under the first version go on, but kept no log.
const old = create('mini', ['CSK'], 'old', true, { realism: 'competitive', version: PRIOR });
assert(playable(old) && old.g.policy === PRIOR && !old.log && diagnose({ ...old, g: { ...old.g, phase: 'end' } }) === null);
assert(!playable({ ...old, g: { ...old.g, policy: 'local-v1' as typeof PRIOR } }));
// The public file names its engine, difficulty and data, and explains its one ambiguous number.
const pub = ledger(old.g);
assert.equal(pub.engine, PRIOR);
assert.equal(pub.difficulty, 'competitive');
assert(/forecast/i.test(pub.meaning.value) && !('seed' in pub) && !('desks' in pub));
assert.equal(ledger(create('mini', ['CSK'], 'x').g).engine, 'legacy');
assert(players.length === pub.players.length);
console.log(`replay: ${lots} lots and ${moves} moves rebuilt exactly, ${quiet} of them without a bid; log at most ${log} B, diagnosis at most ${(size / 1e6).toFixed(1)} MB`);
