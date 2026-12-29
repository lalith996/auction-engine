// Fair play for the local-v2 desks, checked in the real engine:
//   1. a desk's move never depends on another desk's private record, or on who is human;
//   2. nothing private is in the part of the engine that reaches a screen;
//   3. pausing, saving, reloading and fast-forwarding never change what happens;
//   4. without options the original engine runs, with no trace of the new desks.
import { playable } from '../src/saves';
import assert from 'node:assert/strict';
import { act, advanceClock, ask, canBid, create, type Engine } from '../src/engine';
import { placed, squadScore } from '../src/committee';
import { nextMove } from '../src/policy';
import { latest } from '../src/policy/core';
import { report } from '../src/policy/report';
import { viewOf } from '../src/policy/view';
import { teamIds, type Mode } from '../src/pool';

let state = 91;
const rnd = () => (state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 4294967296;
const copy = <T>(x: T): T => JSON.parse(JSON.stringify(x));
const step = (e: Engine, ms: number) => advanceClock(e, ms);

// ---- 1. Other desks' secrets
let asked = 0;
function secrets(mode: Mode, seed: string) {
  const e = create(mode, [], seed, true, { version: 'local-v2.3' });
  for (let n = 0; e.g.phase !== 'end' && n < 400; n++) {
    step(e, 300 + rnd() * (mode === 'mega' ? 60000 : 25000));
    if (e.g.phase !== 'bid') continue;
    for (const club of [teamIds[n % 10]!, teamIds[(n + 3) % 10]!]) {
      const plain = copy(e),
        spoiled = copy(e);
      for (const other of teamIds) {
        if (other === club) continue;
        const d = spoiled.desks!.desk[other];
        Object.assign(d, { targets: [1, 2, 3], rate: 9, opening: 9, pressed: true, erred: 5, trace: [], notes: [] });
        Object.assign(d.mood, { urgency: 1, regret: 1, rivalry: 1, attached: [4, 5] });
        d.temper = [];
        d.philosophy = [];
        if (d.stand) Object.assign(d.stand, { cap: 9999, value: 9999, safe: 9999, market: 1 });
      }
      assert.deepEqual(nextMove(spoiled, [club]), nextMove(plain, [club]), club + ' was moved by a secret');
      asked++;
    }
  }
}
secrets('mini', 'fair:0');
secrets('mega', 'fair:1');
// The view a desk works from does not say who is human.
{
  const a = create('mini', ['CSK'], 'fair:2', false, { version: 'local-v2.3' }),
    b = create('mini', [], 'fair:2', false, { version: 'local-v2.3' });
  assert.equal(JSON.stringify(viewOf(a.g, 'MI')), JSON.stringify(viewOf(b.g, 'MI')));
  assert(!/human/i.test(Object.keys(viewOf(a.g, 'MI')).join()));
}

// ---- 2. What a screen receives
{
  const e = create('mega', ['CSK'], 'fair:3', true, { version: 'local-v2.3' });
  for (let n = 0; n < 40; n++) step(e, 9000);
  const sent = JSON.stringify(e.g);
  for (const word of ['desk', 'mood', 'philosophy', 'temper', 'targets', 'belief', 'trace', '"cap":', '"safe"', 'opening"'])
    assert(!sent.includes(word), 'the public game carries ' + word);
  assert.equal(e.g.policy, latest.version);
  // The rivals' records stay shut until the last hammer, and never include the person's seat.
  assert.equal(report(e), null);
  advanceClock(e, 1e9);
  for (let n = 0; e.g.phase !== 'end' && n < 400; n++) {
    if (e.g.phase === 'nominate') act(e, 'CSK', { type: 'finish' }, true);
    advanceClock(e, 1e7);
  }
  assert.equal(e.g.phase, 'end');
  const open = report(e)!;
  assert.equal(open.desks.length, 9);
  assert(!open.desks.some((x) => x.club === 'CSK'));
  for (const x of open.desks)
    for (const q of [...x.decisions, ...x.latest]) {
      assert(q.why && q.state && q.kind && q.motive && q.needs.length === 5);
      for (const n of [q.ask, q.cricket, q.market, q.value, q.cap, q.safe, q.legal, q.planned, q.replace, q.priority, q.risk])
        assert(Number.isFinite(n) && n >= 0);
      if (q.kind === 'bid') assert(q.ask <= q.safe, 'a recorded bid was above the safe maximum');
    }
}

// ---- 3. Same auction, however time passes
/** A person who bids by a rule fixed on the public state, at a fixed moment of each call. */
function person(e: Engine) {
  const g = e.g;
  if (g.phase === 'nominate' && !g.ready.includes('CSK')) act(e, 'CSK', { type: 'finish' }, true);
  if (g.phase !== 'bid' || !canBid(g, 'CSK') || g.passed.includes('CSK')) return;
  if (g.leader !== 'CSK' && ask(g) < 40 + ((g.queue[0]! * 37) % 400)) act(e, 'CSK', { type: 'bid' });
}
const result = (e: Engine) =>
  JSON.stringify([e.g.sold.map((s) => [s.id, s.winner, s.price, s.calls]), teamIds.map((t) => [e.g.teams[t].cash, e.g.teams[t].ids])]);
let paths = 0;
for (const [mode, seed] of [['mini', 'fair:4'], ['mini', 'fair:5'], ['mega', 'fair:6']] as [Mode, string][]) {
  const whole = create(mode, [], seed, true, { version: 'local-v2.3' });
  advanceClock(whole, 1e9);
  const cut = (() => {
    let e = create(mode, [], seed, true, { version: 'local-v2.3' });
    for (let n = 0; e.g.phase !== 'end' && n < 1e6; n++) {
      step(e, rnd() < 0.02 ? 20000 * rnd() : 40 + 400 * rnd());
      if (rnd() < 0.01) {
        e.g.paused = true;
        e.g.seq++;
        step(e, 5000);
        e = copy(e);
        e.g.paused = false;
        e.g.seq++;
      }
    }
    return e;
  })();
  assert.equal(result(cut), result(whole), `${mode} ${seed}: pausing or reloading changed the auction`);
  paths++;
}
// With a person at the table the ticks have to be the same; saves and reloads still must not matter.
for (const mode of ['mini', 'mega'] as const) {
  const play = (reload: boolean) => {
    let e = create(mode, ['CSK'], 'fair:7', false, { version: 'local-v2.3' });
    for (let n = 0; e.g.phase !== 'end' && n < 1e6; n++) {
      step(e, 250);
      person(e);
      if (reload && n % 37 === 0) e = copy(e);
    }
    assert.equal(e.g.phase, 'end');
    return result(e);
  };
  assert.equal(play(true), play(false), mode + ': a reload changed an auction with a person in it');
  paths++;
}

// ---- 4. The original engine is untouched
{
  const e = create('mini', ['CSK'], 'fair:8', true);
  assert.equal(e.desks, undefined);
  assert.equal(e.g.policy, undefined);
  assert(!JSON.stringify(e).includes('local-v2'));
  // A save goes on with the rivals it began with, or not at all.
  const v2 = create('mini', ['CSK'], 'fair:8', true, { version: 'local-v2.3' }),
    { desks, ...stripped } = copy(v2);
  assert(playable(copy(e)) && playable(copy(v2)));
  assert(!playable(stripped), 'a save that lost its desks would switch engines');
  assert(!playable({ ...copy(v2), desks: { ...desks!, version: 'local-v9' as never } }));
}
// ---- 5. "Let my agent play the rest of this round" really plays the round, without a long freeze
let slowest = 0;
for (const mode of ['mini', 'mega'] as const) {
  const e = create(mode, ['CSK'], 'fair:9', true, { version: 'local-v2.3' });
  for (let n = 0; e.g.phase !== 'end' && n < 40000; n++) {
    if (e.g.phase === 'bid') {
      const round = e.g.round,
        start = performance.now();
      assert(act(e, 'CSK', { type: 'auto' }, true));
      slowest = Math.max(slowest, performance.now() - start);
      assert(e.g.phase === 'nominate' || e.g.phase === 'end' || e.g.round > round, 'the round was not finished');
    }
    advanceClock(e, 500);
  }
  assert.equal(e.g.phase, 'end');
  assert(squadScore(e.g.teams.CSK, placed), mode + ': the agent left the person without a legal XI');
}
// ---- 6. Losing a player it had planned for is felt by a desk, and then fades
{
  const e = create('mini', [], 'fair:10', false, { version: 'local-v2.3' }),
    high = { urgency: 0, recovery: 0 };
  let wanted = 0;
  while (e.g.phase !== 'end') {
    const before = e.g.sold.length,
      plans = teamIds.map((t) => e.desks!.desk[t].stand?.wanted ?? -1);
    advanceClock(e, Math.max(0.1, Math.min(e.g.remaining, e.botIn)));
    if (e.g.sold.length === before) continue;
    const last = e.g.sold[before]!;
    teamIds.forEach((t, i) => {
      const { mood } = e.desks!.desk[t];
      if (last.winner && last.winner !== t && plans[i]! >= 0 && plans[i]! < 3) {
        wanted++;
        assert(mood.urgency > 0, t + ' did not notice losing a target');
      }
      high.urgency = Math.max(high.urgency, mood.urgency);
      high.recovery = Math.max(high.recovery, mood.recovery);
    });
  }
  assert(wanted > 5 && high.urgency < 1 && high.recovery < 1);
}
console.log('Slowest round played by the agent', slowest.toFixed(0) + ' ms');
console.log('Fair play holds', { movesCheckedAgainstSecrets: asked, auctionsReplayed: paths });
