// Independent review fixtures. Named examples live only here. Never use attack: seeds for tuning.
import assert from 'node:assert/strict';
import {
  act,
  advanceClock,
  create,
  estimate,
  limit,
  type Engine,
} from '../src/engine';
import {
  franchises,
  megaPurse,
  players,
  roles,
  teamIds,
  type Club,
  type Mode,
} from '../src/pool';
import { bestXI, placed, xiMinimum } from '../src/committee';
import {
  distribution,
  explain,
  listeners,
  nextMove,
  standOf,
  type Version,
} from '../src/policy';
import { diagnose, ledger } from '../src/policy/diagnose';
import { lineupOf } from '../src/policy/lineup';
import { report } from '../src/policy/report';
import { nextTuning, prepare } from '../src/policy/valuation';
import { traitsOf, tasteOf } from '../src/policy/profiles';
import { viewOf } from '../src/policy/view';
import { clearing } from '../src/policy/market';
import { publicBook } from '../src/policy/scouting';
import { playable } from '../src/saves';

const baseline = 'local-v2.3',
  candidate = 'local-v3';
const club = 'LSG';
const named = (name: string) => {
  const p = players.find((x) => x.name === name);
  assert(p, name);
  return p.id;
};
const target = named('Shimron Hetmyer');
const focus = {
  mini: ['Abishek Porel', 'Avesh Khan', 'Atharva Taide', 'Rahmanullah Gurbaz', 'Shimron Hetmyer'],
  mega: [
    'Ruturaj Gaikwad',
    'Rishabh Pant',
    'Rahmanullah Gurbaz',
    'Abhishek Sharma',
    'Sai Sudharsan',
    'Vaibhav Sooryavanshi',
  ],
};
const step = (e: Engine) =>
  advanceClock(e, Math.max(0.1, Math.min(e.g.remaining, e.g.phase === 'bid' ? e.botIn : Infinity)));
const start = (mode: Mode, seed: string, version: Version, humans: Club[] = []) =>
  create(mode, humans, seed, true, { version, realism: 'competitive' });
const copy = (e: Engine): Engine => JSON.parse(JSON.stringify(e));
const round = (x: number) => Number(x.toFixed(4));
function inspect(e: Engine, t: Club = club) {
  const { g, desks } = e;
  assert(desks && g.phase === 'bid');
  const s = standOf(e, desks, t),
    b = explain(e, t);
  assert(b);
  assert(
    Number.isInteger(s.cap) && s.cap >= 0 && s.cap <= s.safe && s.safe <= limit(g.teams[t], s.id),
  );
  assert(b.instead.every((i) => g.queue.slice(1).includes(i) || g.pending.includes(i)));
  const strategy = b.strategy;
  if (desks.version === candidate) {
    assert(strategy);
    const team = g.teams[t],
      xi = bestXI(team.ids, placed);
    if (xi && limit(team, s.id) > 0) {
      const later = bestXI([...team.ids, s.id], placed);
      assert(later && strategy.xiGain !== null && strategy.benchGain !== null);
      const bench = (ids: number[], used: number[]) =>
        ids
          .filter((i) => !used.includes(i))
          .map((i) => placed[i].ability)
          .sort((a, b) => b - a)
          .slice(0, 7)
          .reduce((a, b) => a + b, 0);
      const gain = later.score - xi.score,
        reserve = bench([...team.ids, s.id], later.ids) - bench(team.ids, xi.ids);
      assert(Math.abs(gain - strategy.xiGain) < 1e-8, 'XI delta differs from exact score');
      assert(
        Math.abs(reserve - strategy.benchGain) < 1e-8,
        'reserve delta differs from exact score',
      );
    }
    assert.equal(strategy.investmentLimit, s.value);
    assert.equal(strategy.leadership, null);
    if (strategy.excluded !== undefined) {
      assert(strategy.alternatives[0].buys.includes(strategy.excluded));
      assert(!strategy.alternatives[1].buys.includes(strategy.excluded));
    }
    for (const plan of strategy.alternatives) {
      assert(
        plan.cost <= team.cash &&
          plan.overseas + team.ids.filter((i) => players[i].foreign).length <= 8,
      );
      assert(
        plan.buys.length + team.ids.length <= 25 && new Set(plan.buys).size === plan.buys.length,
      );
      assert(plan.buys.every((i) => !team.ids.includes(i) && i !== s.id));
    }
    const market = distribution(g);
    assert(market && Math.abs(market.unsold + market.single + market.multiple - 1) < 1e-9);
    assert(
      market.eligible ===
        teamIds.filter((c) => limit(g.teams[c], s.id) >= players[s.id].base).length,
    );
    assert(market.expectedBidders <= market.eligible && market.expectedBidders >= 0);
    const ladder = [players[s.id].base, market.p10, market.p25, market.p50, market.p75, market.p90];
    assert.deepEqual(
      ladder,
      [...ladder].sort((a, b) => a - b),
    );
  }
  return {
    forecast: Math.round(estimate(g, s.id)),
    gain: round(b.sideGain),
    priceOfCash: round(b.crore),
    slot: round(b.place),
    idle: Math.round(b.idleMissed),
    breakEven: b.breakEven,
    cap: s.cap,
    safe: s.safe,
    ...(strategy && {
      state: strategy.state,
      role: strategy.role,
      xi: strategy.xiGain === null ? null : round(strategy.xiGain),
      bench: strategy.benchGain === null ? null : round(strategy.benchGain),
      portfolios: strategy.alternatives.length,
    }),
  };
}
function surplus(version: Version) {
  const original = start('mini', 'attack:surplus', version);
  for (let i = 0; i < 500 && !(original.g.phase === 'bid' && original.g.queue[0] === target); i++)
    step(original);
  assert.equal(original.g.queue[0], target);
  const { skills } = lineupOf(baseline);
  const incoming = teamIds
    .filter((t) => t !== club)
    .flatMap((t) => original.g.teams[t].ids)
    .sort((a, b) => skills[b].bat[3] - skills[a].bat[3] || a - b)
    .slice(0, 4);
  function transfer(n: number, swap: boolean) {
    const e = copy(original),
      team = e.g.teams[club];
    assert(e.desks && !e.desks.desk[club].stand);
    const weakest = team.ids
      .filter((i) => !players[i].foreign)
      .sort((a, b) => skills[a].alone - skills[b].alone || a - b);
    for (const [k, id] of incoming.slice(0, n).entries()) {
      const donor = Object.values(e.g.teams).find((t) => t.ids.includes(id));
      assert(donor);
      if (swap) {
        donor.ids[donor.ids.indexOf(id)] = weakest[k];
        team.ids[team.ids.indexOf(weakest[k])] = id;
      } else {
        donor.ids.splice(donor.ids.indexOf(id), 1);
        team.ids.push(id);
      }
    }
    assert.equal(team.cash, 5085);
    return inspect(e);
  }
  const additions = [0, 1, 2, 3, 4].map((n) => transfer(n, false)),
    swapped = transfer(4, true);
  console.log(version, 'surplus', JSON.stringify({ incoming, additions, swapped }));
  assert(additions[4].gain < additions[0].gain / 3);
  if (version === baseline) {
    assert.deepEqual(
      additions.map((s) => s.cap),
      [3901, 4171, 4805, 5085, 5085],
    );
    assert.equal(swapped.cap, 5085);
    return;
  }
  assert(
    additions[4].cap < additions[4].safe && swapped.cap < swapped.safe,
    'surplus exhausted the purse',
  );
  assert(
    additions[2].breakEven < 4825 && additions[3].breakEven < 5085,
    'signed plan did not bracket costly cash',
  );
  const vary = (change: (e: Engine) => void) => {
    const e = copy(original);
    change(e);
    return inspect(e);
  };
  const thin = vary((e) => {
    for (const t of teamIds) if (t !== club) e.g.teams[t].cash = 0;
  });
  assert.equal(
    thin.forecast,
    players[target].base,
    'one possible bidder cannot bid against itself',
  );
  const poor = vary((e) => {
    e.g.teams[club].cash = 1000;
  });
  assert(poor.cap <= 1000);
  const profile = vary((e) => {
    assert(e.desks);
    e.desks.desk[club].philosophy = ['explosive'];
    e.desks.desk[club].temper = ['veteran', 'overseas'];
  });
  assert.equal(
    profile.forecast,
    additions[0].forecast,
    'a private profile moved the public forecast',
  );
  const reversed = vary((e) => {
    e.g.queue = [target, ...e.g.queue.slice(1).reverse()];
  });
  const expensive = original.g.queue
    .slice(1)
    .sort((a, b) => placed[b].ability - placed[a].ability)[0];
  const withoutBest = vary((e) => {
    e.g.queue = e.g.queue.filter((i) => i !== expensive);
  });
  const scarce = vary((e) => {
    const keep = (i: number) => i === target || players[i].role !== players[target].role;
    e.g.queue = e.g.queue.filter(keep);
    e.g.pending = e.g.pending.filter(keep);
  });
  // Release the same four specialists from their former squads into the remaining pool.
  const more = vary((e) => {
    for (const t of teamIds)
      e.g.teams[t].ids = e.g.teams[t].ids.filter((i) => !incoming.includes(i));
    e.g.queue.push(...incoming);
  });
  const bench = (e: Engine, count: number, foreign: boolean, keeper = false) => {
    const pool = teamIds
      .filter((t) => t !== club)
      .flatMap((t) => e.g.teams[t].ids)
      .filter((i) => players[i].foreign === foreign && (players[i].role === 'Keeper') === keeper)
      .sort((a, b) => skills[a].alone - skills[b].alone || a - b)
      .slice(0, count);
    assert.equal(pool.length, count);
    for (const t of teamIds) e.g.teams[t].ids = e.g.teams[t].ids.filter((i) => !pool.includes(i));
    e.g.teams[club].ids.push(...pool);
  };
  const foreign = 8 - original.g.teams[club].ids.filter((i) => players[i].foreign).length;
  const blocked = vary((e) => bench(e, foreign, true));
  const open = vary((e) => {
    bench(e, foreign - 1, true);
    bench(e, 1, false);
  });
  assert.equal(blocked.safe, 0);
  assert(open.safe > 0);
  const last = vary((e) => bench(e, 24 - e.g.teams[club].ids.length, false));
  const full = vary((e) => bench(e, 25 - e.g.teams[club].ids.length, false));
  assert.equal(full.cap, 0);
  const pant = named('Rishabh Pant');
  const keeper = (crowded: boolean) =>
    vary((e) => {
      for (const t of teamIds) e.g.teams[t].ids = e.g.teams[t].ids.filter((i) => i !== pant);
      e.g.queue.unshift(pant);
      if (crowded)
        bench(
          e,
          4 - e.g.teams[club].ids.filter((i) => players[i].role === 'Keeper').length,
          false,
          true,
        );
    });
  const four = keeper(true);
  assert.equal(four.cap, 0);
  console.log(
    'roster shocks',
    JSON.stringify({ blocked, open, last, full, pant: keeper(false), four }),
  );
  // Hold ability fixed while changing assessed risk in an isolated cautious desk's book.
  const risk = (amount: number) => {
    const v = viewOf(original.g, club),
      traits = traitsOf(['cautious']),
      book = publicBook(placed);
    assert(original.desks);
    book.risk[target] = amount;
    return prepare(
      v,
      {
        traits,
        book,
        taste: tasteOf(club, ['mixed'], v.worth, placed, traits),
        flags: original.desks.flags,
        scouts: placed,
        mood: original.desks.desk[club].mood,
        version,
        lineup: lineupOf(version),
        set: nextTuning,
      },
      clearing(v, placed, version),
      { opening: 0, targets: [] },
    );
  };
  const low = risk(0),
    high = risk(1);
  assert(high.cricket <= low.cricket);
  console.log('risk alone', [low.cricket, low.cap], [high.cricket, high.cap]);
  console.log(
    'mini shocks',
    JSON.stringify({
      thin,
      poor,
      rich: vary((e) => {
        e.g.teams[club].cash += 2000;
      }),
      profile,
      reversed,
      removed: players[expensive].name,
      withoutBest,
      scarce,
      more,
    }),
  );
}
surplus(baseline);
if (process.argv.includes('--baseline')) process.exit(0);
surplus(candidate);

// Reopen a live lot with cold caches. Accessing ANY other desk fails, even if the read wouldn't alter the bid.
function isolate(original: Engine) {
  for (const t of teamIds) {
    const e = copy(original),
      desks = e.desks;
    assert(desks);
    desks.desk[t].stand = null;
    for (const other of teamIds)
      if (other !== t)
        Object.defineProperty(desks.desk, other, {
          get() {
            throw Error(t + ' accessed ' + other);
          },
        });
    const plain = copy(original);
    assert(plain.desks);
    plain.desks.desk[t].stand = null;
    assert.deepEqual(inspect(e, t), inspect(plain, t));
    assert.deepEqual(nextMove(e, [t]), nextMove(plain, [t]));
  }
}
function publicOnly(x: unknown) {
  assert.doesNotMatch(
    JSON.stringify(x),
    /"(?:seed|desk|desks|mood|targets|temper|trace|committee|philosophy|strategy|cap|investmentLimit|safe|breakEven|alternatives)":/,
  );
}
function openings(mode: Mode) {
  const seed = 'attack:rules:' + mode;
  const e = start(mode, seed, candidate, [club]);
  const unsafe = create(mode, [], seed, true, {
    version: candidate,
    flags: { pressure: true, errors: true, budget: false },
  });
  assert(
    unsafe.desks &&
      unsafe.desks.flags.budget &&
      !unsafe.desks.flags.errors &&
      !unsafe.desks.flags.pressure,
  );
  assert(playable(copy(e)));
  const broken = copy(e);
  assert(broken.desks);
  broken.desks.version = baseline;
  assert(!playable(broken));
  delete broken.desks;
  assert(!playable(broken));
  assert.equal(report(e), null);
  assert.equal(diagnose(e), null);
  assert.equal(act(e, club, { type: 'captain', ids: [e.g.queue[0]] }), false);
  assert.equal(act(e, club, { type: 'nominate', ids: [-1] }), false);
  assert(act(e, club, { type: 'pause' }));
  const frozen = JSON.stringify(e.g);
  advanceClock(e, 1e6);
  assert.equal(JSON.stringify(e.g), frozen);
  assert(!act(e, club, { type: 'bid' }));
  assert(act(e, club, { type: 'pause' }));
  const empty = copy(e);
  empty.g.teams[club].cash = 0;
  assert(!act(empty, club, { type: 'bid' }));
  const init = start(mode, seed, candidate);
  publicOnly(ledger(e.g));
  assert.equal(estimate(init.g, init.g.queue[0]), estimate(e.g, e.g.queue[0]));
  assert(act(e, club, { type: 'bid' }));
  assert(!act(e, club, { type: 'bid' }), 'rebid against oneself');
  assert.equal(estimate(init.g, init.g.queue[0]), estimate(copy(e).g, e.g.queue[0]));
  assert.equal(report(init), null);
  assert.equal(diagnose(init), null);
  isolate(init);
}
function play(mode: Mode, reload: boolean) {
  let e = start(mode, 'attack:named:' + mode, candidate);
  const wanted = new Set(focus[mode].map(named)),
    namedLots: {
      name: string;
      paid: number | null;
      bids: number;
      top: ReturnType<typeof inspect>;
      second: number;
    }[] = [];
  const moves: string[] = [];
  let closed = 0;
  const attach = () =>
    listeners.set(e, {
      move(p) {
        const { g, desks } = e;
        const s = desks?.desk[p.club].stand;
        assert(s && g.phase === 'bid' && g.leader !== p.club && !g.passed.includes(p.club));
        assert(
          !['pressure', 'error'].includes(p.motive),
          'competitive desks must not push or slip',
        );
        if (p.kind === 'bid') {
          const ask =
            g.price === 0
              ? players[s.id].base
              : g.price + (g.price < 100 ? 5 : g.price < 200 ? 10 : g.price < 500 ? 20 : 25);
          assert.equal(p.price, ask);
          assert(
            Number.isInteger(p.price) &&
              p.price <= s.cap &&
              p.price <= s.safe &&
              p.price <= limit(g.teams[p.club], s.id),
          );
        }
        moves.push(JSON.stringify([g.sold.length, p]));
      },
      close() {
        const { g } = e,
          id = g.queue[0];
        assert.equal(g.sold.length, closed++);
        assert(g.round >= 0 && g.round <= 3);
        if (wanted.delete(id)) {
          assert(g.phase === 'bid');
          const byCap = teamIds.map((t) => inspect(e, t)).sort((a, b) => b.cap - a.cap);
          namedLots.push({
            name: players[id].name,
            paid: g.leader ? g.price : null,
            bids: g.bids.length,
            top: byCap[0],
            second: byCap[1].cap,
          });
        }
      },
    });
  attach();
  if (reload) {
    for (let n = 0; n < 200000 && e.g.phase !== 'end'; n++) {
      advanceClock(e, 40 + ((n * 73) % 661));
      if (n % 409 === 0) {
        e = copy(e);
        attach();
      }
    }
  } else advanceClock(e, 1e9);
  const { g } = e;
  assert.equal(g.phase, 'end', 'auction did not finish');
  assert.equal(closed, g.sold.length);
  assert.equal(wanted.size, 0, 'named lot was never reviewed');
  publicOnly(g);
  publicOnly(ledger(g));
  const owned = new Set<number>();
  for (const t of teamIds) {
    const team = g.teams[t],
      purchases = g.sold.filter((s) => s.winner === t);
    assert.equal(
      team.cash,
      (mode === 'mini' ? franchises[t].purse : megaPurse) -
        purchases.reduce((sum, x) => sum + x.price, 0),
    );
    assert(Number.isInteger(team.cash) && team.cash >= 0);
    assert.deepEqual(team.ids, [...team.held, ...purchases.map((p) => p.id)]);
    if (mode === 'mega') assert.equal(team.held.length, 0);
    assert(
      team.ids.length >= 18 &&
        team.ids.length <= 25 &&
        team.ids.filter((i) => players[i].foreign).length <= 8,
    );
    assert(team.ids.filter((i) => players[i].role === 'Keeper').length <= 4);
    for (const id of team.ids) {
      assert(!owned.has(id), 'duplicate ownership');
      owned.add(id);
    }
    const xi = bestXI(team.ids, placed);
    assert(xi && xi.ids.length === 11 && xi.ids.filter((i) => players[i].foreign).length <= 4);
    roles.forEach((r, k) =>
      assert(xi.ids.filter((i) => players[i].role === r).length >= xiMinimum[k]),
    );
  }
  if (!reload) console.log(mode, JSON.stringify({ closed, moves: moves.length, namedLots }));
  return { moves, namedLots, sales: g.sold, teams: g.teams };
}
for (const mode of ['mini', 'mega'] as const) {
  openings(mode);
  assert.deepEqual(play(mode, true), play(mode, false), mode + ' changed after a reload');
}
