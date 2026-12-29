// What happens on the floor when people behave awkwardly, checked in the real engine:
//   1. a pass in the last moment of a call does not silence the desks on later lots;
//   2. a person who could step in delays the desks but never changes which of them bids;
//   3. nominations are planned with real prices, not reserves;
//   4. ties: nobody who can still pay more is shut out, and a pause cannot change the winner;
//   5. an agent keeps to the limit its person was shown;
//   6. broken commands are refused rather than thrown;
//   7. people see the price forecast their rivals work from, and it gives nothing away.
import assert from 'node:assert/strict';
import {
  act, advanceClock, ask, canBid, create, estimate, limit, marketValue, onFloor, tieAllowed, GOING, LAST_CALL, type Engine,
} from '../src/engine';
import { nextMove, standOf } from '../src/policy';
import { placed } from '../src/scouts';
import { clearing } from '../src/policy/market';
import { viewOf } from '../src/policy/view';
import { players, teamIds, type Club, type Mode } from '../src/pool';

const copy = <T>(x: T): T => JSON.parse(JSON.stringify(x));
const me: Club = 'CSK';
/** Moves on to the next thing that can happen. */
const step = (e: Engine) => advanceClock(e, Math.max(0.1, Math.min(e.g.remaining, e.botIn)));
const others = teamIds.filter((t) => t !== me);

// ---- 1. A late pass
let sales = 0;
for (const [mode, seed] of [['mini', 'floor:0'], ['mini', 'floor:1'], ['mega', 'floor:2']] as [Mode, string][])
  for (const left of [300, 1000, 1500]) {
    const e = create(mode, [me], seed, false, { version: 'local-v2.3' });
    let passedAt = -1;
    while (e.g.phase !== 'end' && (passedAt < 0 || e.g.sold.length < passedAt + 25)) {
      const g = e.g;
      if (g.phase === 'nominate' && !g.ready.includes(me)) act(e, me, { type: 'finish' }, true);
      if (g.phase !== 'bid' || passedAt >= 0) { step(e); continue; }
      // Hold the floor against one desk, let the call run down and step back at the last moment.
      if (onFloor(g)[1] === me) {
        if (g.remaining > left + 1) advanceClock(e, Math.max(0.1, Math.min(e.botIn, g.remaining - left)));
        else {
          assert(act(e, me, { type: 'pass' }));
          passedAt = g.sold.length;
        }
      } else if (g.leader && canBid(g, me)) act(e, me, { type: 'bid' });
      else step(e);
    }
    assert(passedAt >= 0, 'the test never got to pass late');
    const after = e.g.sold.slice(passedAt + 1);
    assert(after.filter((s) => s.winner).length >= 3, `${mode} ${left} ms: the desks went quiet after a late pass`);
    sales += after.length;
  }

// ---- 2. People delay a desk; they do not choose which one bids
let gaps = 0, moved = 0;
for (const [mode, seed] of [['mini', 'floor:3'], ['mega', 'floor:4']] as [Mode, string][]) {
  const e = create(mode, [me], seed, false, { version: 'local-v2.3' });
  while (e.g.phase !== 'end' && gaps < (mode === 'mini' ? 60 : 160)) {
    if (e.g.phase === 'nominate' && !e.g.ready.includes(me)) act(e, me, { type: 'finish' }, true);
    if (e.g.phase === 'bid' && e.desks!.floorAt > 0) {
      const run = (humans: Club[]) => {
        const x = copy(e);
        x.g.humans = humans;
        for (let n = 0; n < 50; n++) {
          const m = nextMove(x, others);
          if (m.act !== 'wait') return { who: m.act === 'tie' ? m.club : m.proposal.club, at: x.g.span - x.g.remaining };
          if (m.ms >= x.g.remaining) return null;
          x.g.remaining -= m.ms;
        }
        throw Error('no answer');
      };
      const alone = run([]), watched = run([me]);
      if (alone && watched) {
        assert.equal(watched.who, alone.who, 'a person in the room changed who bid');
        assert(watched.at >= e.desks!.floorAt + 1500 - 1e-6 || !(limit(e.g.teams[me], e.g.queue[0]!) >= ask(e.g)), 'no time to step in');
        moved += Number(watched.at > alone.at);
        gaps++;
      }
    }
    step(e);
  }
}
assert(gaps >= 100 && moved > 0);

// ---- 3. Prices at the nomination table
for (const [mode, seed] of [['mini', 'floor:5'], ['mega', 'floor:6']] as [Mode, string][]) {
  const e = create(mode, [me], seed, false, { version: 'local-v2.3' });
  while (e.g.phase !== 'nominate') step(e);
  const eco = clearing(viewOf(e.g, 'MI'), placed, 'local-v2.3'),
    dear = e.g.queue.filter((i) => eco.expect(i) > players[i]!.base).length;
  assert(dear > 0, mode + ': every name was expected to go at its reserve');
}

// ---- 4. Ties
function level(seed: string) {
  // Two clubs with exactly the price left to spend. Everybody else keeps what they had.
  const e = create('mega', [me], seed, false, { version: 'local-v2.3' });
  while (e.g.sold.length < 60 || e.g.phase !== 'bid') step(e);
  const g = e.g, id = g.queue[0]!;
  g.price = players[id]!.base;
  g.leader = 'MI';
  g.passed = [];
  g.bids = [{ team: 'MI', price: g.price }, { team: 'DC', price: g.price }];
  for (const t of ['MI', 'DC'] as const) g.teams[t].cash -= limit(g.teams[t], id) - g.price;
  g.remaining = g.span;
  return e;
}
{
  const { g } = level('floor:7');
  assert(teamIds.some((t) => t !== 'MI' && t !== 'DC' && limit(g.teams[t], g.queue[0]!) >= ask(g)));
  assert(!tieAllowed(g, 'DC'), 'a tie closed the lot on clubs with money left');
  assert(!tieAllowed({ ...g, remaining: GOING }, 'DC'));
  assert(tieAllowed({ ...g, remaining: LAST_CALL }, 'DC'));
  const rest = teamIds.filter((t) => t !== 'MI' && t !== 'DC');
  assert(tieAllowed({ ...g, passed: rest }, 'DC'), 'with everybody else out there is nothing to wait for');
  assert(tieAllowed({ ...g, policy: undefined }, 'DC'), 'the original rivals keep their rule');
}
let ties = 0;
for (let n = 0; n < 12; n++) {
  const e = level('floor:tie' + n);
  e.g.phase = 'sealed';
  e.g.tied = ['MI', 'DC'];
  e.g.ready = [];
  e.g.remaining = e.g.span = 14000;
  e.botIn = 0;
  const finish = (pauses: number) => {
    const x = copy(e);
    for (let i = 0; i < 2 * pauses; i++) act(x, me, { type: 'pause' });
    while (x.g.phase === 'sealed') step(x);
    return x.g.leader + ' ' + x.g.premium;
  };
  const once = finish(0);
  for (const pauses of [1, 2, 5]) assert.equal(finish(pauses), once, 'a pause changed a tie-break');
  ties += Number(once.startsWith('MI'));
}
assert(ties > 0 && ties < 12, 'one side always wins ties');

// ---- 5. The agent and the advice
let agent = 0;
for (const [mode, seed] of [['mini', 'floor:8'], ['mini', 'floor:9'], ['mega', 'floor:10']] as [Mode, string][]) {
  const e = create(mode, [me], seed, false, { realism: 'casual', version: 'local-v2.3' });
  const shown = new Map<number, number>();
  e.auto = [me];
  while (e.g.phase !== 'end') {
    if (e.g.phase === 'bid' && !shown.has(e.g.sold.length)) {
      // What the card shows is worked out when the lot opens, before anybody asks for it.
      assert.equal(e.desks!.desk[me].stand?.id, e.g.queue[0]);
      shown.set(e.g.sold.length, standOf(e, e.desks!, me).cap);
    }
    step(e);
  }
  e.g.sold.forEach((s, lot) => {
    if (s.winner !== me) return;
    assert(s.price <= shown.get(lot)!, 'the agent paid more than the limit it had shown');
    agent++;
  });
}
assert(agent > 20);

// ---- 6. Broken commands
{
  const e = create('mini', [me], 'floor:11', true, { version: 'local-v2.3' }), before = JSON.stringify(e);
  for (const ids of ['abc', { length: 1 }, null, 7])
    assert.equal(act(e, me, { type: 'press', amount: 0, ids } as never), false);
  assert.equal(JSON.stringify(e), before);
}

// ---- 7. The estimate on the screen
let seen = 0;
for (const mode of ['mini', 'mega'] as Mode[]) {
  const e = create(mode, [me], 'floor:12', false, { version: 'local-v2.3' });
  let lot = -1,
    first = 0;
  while (e.g.phase !== 'end' && e.g.sold.length < 60) {
    if (e.g.phase === 'bid') {
      const id = e.g.queue[0]!,
        shown = estimate(e.g, id);
      if (lot !== e.g.sold.length) [lot, first] = [e.g.sold.length, shown];
      assert.equal(shown, first, 'the estimate moved while a player was being sold');
      // Worked out from the public record alone: a copy without any private records agrees.
      assert.equal(estimate(copy(e.g), id), shown);
      seen++;
    }
    step(e);
  }
  for (const s of e.g.sold) assert(s.value! >= players[s.id]!.base);
}
const older = create('mini', [me], 'floor:12').g;
for (const p of players) assert.equal(estimate(older, p.id), marketValue(older, p.id));

console.log(`policy-floor-unit: ok (${sales} lots after late passes, ${gaps} gaps, 12 ties, ${agent} agent signings, ${seen} estimates)`);
