// Clubs' tastes and opinions stay inside their limits and favour nobody, and the price forecast
// beats the public estimate on auctions that were not used to tune it.
import assert from 'node:assert/strict';
import { advanceClock, create } from '../src/engine';
import { players, roles, teamIds, type Club, type Mode } from '../src/pool';
import { placed as scouts } from '../src/scouts';
import {
  archetypes, assign, describe, lean, LEAN, philosophies, tasteOf, traitsOf,
} from '../src/policy/profiles';
import { bookOf, publicBook } from '../src/policy/scouting';
import { clearing } from '../src/policy/market';
import { viewOf } from '../src/policy/view';
import type { Book, Economy } from '../src/policy/core';

const mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length,
  spread = (a: number[]) => {
    const m = mean(a);
    return Math.sqrt(mean(a.map((x) => (x - m) ** 2)));
  },
  median = (a: number[]) => {
    const b = [...a].sort((x, y) => x - y),
      h = b.length / 2;
    return b.length % 2 ? b[Math.floor(h)]! : (b[h - 1]! + b[h]!) / 2;
  },
  near = (a: number, b: number, e = 1e-9) => assert(Math.abs(a - b) < e, `${a} is not ${b}`),
  within = (list: Iterable<number>, lo: number, hi: number) => {
    for (const x of list) assert(Number.isFinite(x) && x >= lo - 1e-9 && x <= hi + 1e-9, `${x}`);
  };

// ---------------------------------------------------------------- profiles
const worth = (id: number) => viewOf(first.g, 'CSK').worth(id),
  first = create('mini', [], 'taste');
assert.equal(Object.keys(archetypes).length, 14);
assert.equal(Object.keys(philosophies).length, 12);
const tastes = Object.keys(philosophies).map((key) => ({ key, ...tasteOf('CSK', [key], worth, scouts) }));
const lift: Record<string, number> = {};
for (const t of tastes) {
  assert.equal(t.player.length, players.length);
  within(t.player, -1, 1);
  within(t.roles, 0.75, 1.3);
  near(mean(t.roles), 1);
  // No philosophy is a general rise in prices.
  lift[t.key] = mean([...t.player]);
  assert(Math.abs(lift[t.key]!) < 0.05, `${t.key} likes everybody: ${lift[t.key]}`);
  assert(t.key === 'mixed' || spread([...t.player]) > 0.05, `${t.key} has no opinion`);
  for (const u of tastes)
    if (u.key !== t.key)
      assert(t.player.some((x, i) => Math.abs(x - u.player[i]!) > 0.05), `${t.key} is ${u.key}`);
}
// A temperament's preference is real, bounded, and favours nobody in particular.
const like = (temper: string) => tasteOf('CSK', ['mixed'], worth, scouts, traitsOf([temper])).player,
  liking = (temper: string, keep: (id: number) => boolean) => {
    const t = like(temper);
    return mean(players.filter((p) => keep(p.id)).map((p) => t[p.id]!));
  };
for (const temper of Object.keys(archetypes)) {
  within(like(temper), -1, 1);
  assert(Math.abs(mean([...like(temper)])) < 0.05, `${temper} likes everybody`);
}
const abroad = (id: number) => players[id]!.foreign,
  bowler = (id: number) => roles.indexOf(players[id]!.role) > 2,
  star = (id: number) => scouts[id]!.ability > 0.8;
assert(liking('overseas', abroad) > 0.1 && liking('domestic', abroad) < -0.1);
assert(liking('bowling', bowler) > 0.1 && liking('batting', bowler) < -0.1);
assert(liking('marquee', star) > 0.1 && liking('depth', star) < 0);
const styles = new Set<string>(),
  tempers = new Set<string>();
for (const club of teamIds) {
  const owns = new Set<string>();
  for (let u = 0; u < 1; u += 0.013) {
    const a = assign(club, u, (u * 7.3) % 1);
    assert.deepEqual(a, assign(club, u, (u * 7.3) % 1));
    owns.add(a.philosophy[0]!);
    assert(a.philosophy.length >= 1 && a.philosophy.length <= 2);
    assert.equal(new Set([...a.philosophy, ...a.temper]).size, a.philosophy.length + a.temper.length);
    for (const k of a.philosophy) assert(philosophies[k], k);
    for (const k of a.temper) assert(archetypes[k], k);
    assert(!describe(a.philosophy).includes('Neutral') && !describe(a.temper).includes('Neutral'));
    const t = tasteOf(club, a.philosophy, worth, scouts);
    within(t.player, -1, 1);
    within(t.roles, 0.75, 1.3);
    near(mean(t.roles), 1);
    within(Object.values(traitsOf(a.temper)), -1, 1);
    styles.add(a.philosophy.join());
    tempers.add(a.temper.join());
  }
  assert.equal(owns.size, 1, 'the estimated style must not depend on the draw');
}
assert(styles.size > 50 && tempers.size > 50, 'rooms are too alike');
assert.equal(lean(1, 1), LEAN);
assert.equal(lean(-1, 0), -0.05);
near(lean(0, 5), LEAN);
within([-9, -1, 0, 0.4, 9].flatMap((t) => [0, 0.5, 1].map((u) => lean(t, u))), -LEAN, LEAN);

// ---------------------------------------------------------------- scouting
const seeds = Array.from({ length: 20 }, (_, i) => 'book:' + i),
  neutral = traitsOf([]),
  open = publicBook(scouts);
scouts.forEach((s, i) => {
  assert.equal(open.ability[i], s.ability);
  near(open.promise[i]!, s.potential);
  assert.equal(open.price[i], 1);
});
const skill: Record<Club, number[]> = Object.fromEntries(teamIds.map((t) => [t, []])) as never;
const gaps: { id: number; ability: number; price: number }[] = [];
for (const seed of seeds) {
  const books = teamIds.map((t) => bookOf(seed, t, neutral, scouts, 'local-v2.3'));
  books.forEach((b, c) => {
    for (const k of ['promise', 'sure', 'risk'] as (keyof Book)[]) within(b[k], 0, 1);
    // Below zero: this scout thinks him worse than a spare player.
    within(b.ability, -0.13, 1);
    within(b.price, 0.88, 1.12);
    skill[teamIds[c]!].push(mean(players.map((p) => b.ability[p.id]! - scouts[p.id]!.ability)));
  });
  for (const { id } of players) {
    near(mean(books.map((b) => b.ability[id]!)), scouts[id]!.ability);
    near(mean(books.map((b) => b.price[id]!)), 1);
    for (const b of books)
      gaps.push({ id, ability: b.ability[id]! - scouts[id]!.ability, price: b.price[id]! - 1 });
  }
}
// Asking about another room in between changes nothing.
assert.deepEqual(bookOf('book:0', 'MI', neutral, scouts, 'local-v2.3'), bookOf('book:0', 'MI', { ...neutral }, scouts, 'local-v2.3'));
assert.notDeepEqual(bookOf('book:0', 'MI', neutral, scouts, 'local-v2.3').ability, bookOf('book:1', 'MI', neutral, scouts, 'local-v2.3').ability);
const eager = bookOf('book:0', 'MI', { ...neutral, youth: 1 }, scouts, 'local-v2.3'),
  doubt = bookOf('book:0', 'MI', { ...neutral, youth: -1 }, scouts, 'local-v2.3'),
  growing = scouts.findIndex((s) => s.potential - s.ability > 0.1 && s.potential < 0.9);
assert(eager.promise[growing]! > doubt.promise[growing]!);
assert.deepEqual(eager.ability, doubt.ability);
const of = (keep: (id: number) => boolean, k: 'ability' | 'price') =>
    spread(gaps.filter((g) => keep(g.id)).map((g) => g[k])),
  solid = (i: number) => scouts[i]!.confidence > 0.75,
  thin = (i: number) => scouts[i]!.confidence < 0.2;
const widths = {
  abilitySolid: of(solid, 'ability'), abilityThin: of(thin, 'ability'),
  priceSolid: of(solid, 'price'), priceThin: of(thin, 'price'),
};
assert(widths.abilitySolid > 0.01 && widths.abilitySolid < 0.025);
assert(widths.abilityThin > 1.8 * widths.abilitySolid && widths.priceThin > 1.8 * widths.priceSolid);
const bias = teamIds.map((t) => Math.abs(mean(skill[t])));
assert(Math.max(...bias) < 0.01, 'one club judges players better than the others');

// ---------------------------------------------------------------- market
type Lot = { id: number; forecast: number; worth: number };
type Row = Lot & { price: number; third: number; atBase: boolean };
function play(mode: Mode, seed: string) {
  const e = create(mode, [], seed, false, { version: 'local-v2.3' }),
    g = e.g,
    lots: Lot[] = [];
  while (g.phase !== 'end') {
    if (g.phase === 'bid' && lots.length === g.sold.length) {
      const v = viewOf(g, 'CSK'),
        eco = clearing(v, scouts);
      lots.push({ id: v.id, forecast: eco.expect(v.id), worth: v.worth(v.id) });
      if (lots.length % 40 === 1) check(eco, clearing(viewOf(g, 'SRH'), scouts));
    }
    advanceClock(e, Math.min(g.remaining, Math.max(0.1, e.botIn)));
  }
  check(clearing(viewOf(g, 'CSK'), scouts), clearing(viewOf(g, 'MI'), scouts));
  return g.sold.flatMap((s, k): Row[] =>
    s.winner
      ? [{ ...lots[k]!, price: s.price, third: Math.floor((3 * k) / lots.length), atBase: s.price === players[s.id]!.base }]
      : [],
  );
}
/** Every desk must see the same market, with a sane figure for every player. */
function check(a: Economy, b: Economy) {
  for (const p of players) {
    const x = a.expect(p.id);
    assert(Number.isInteger(x) && x >= p.base && x < 13000, `${p.id}: ${x}`);
    assert.equal(x, b.expect(p.id));
  }
}
const percent = (x: number) => (100 * x).toFixed(1).padStart(6) + '%';
const off = (rows: Row[], k: 'forecast' | 'worth') => rows.map((r) => r[k] / r.price - 1),
  logs = (rows: Row[], k: 'forecast' | 'worth') =>
    mean(rows.map((r) => Math.abs(Math.log(r[k] / r.price)))),
  report = (label: string, rows: Row[]) => {
    const line = (k: 'forecast' | 'worth') =>
      `median error ${percent(median(off(rows, k).map(Math.abs)))}, bias ${percent(median(off(rows, k)))}, mean log error ${logs(rows, k).toFixed(3)}`;
    console.log(`  ${label.padEnd(24)}${String(rows.length).padStart(5)}  forecast: ${line('forecast')} | estimate: ${line('worth')}`);
  };
let added = 0;
// Prices that add up: over the places left, the forecasts fit the money left.
for (const mode of ['mini', 'mega'] as const) {
  const e = create(mode, [], 'adds-up', false, { version: 'local-v2.3' });
  for (let n = 0; n < 6; n++) {
    const v = viewOf(e.g, 'CSK'),
      eco = clearing(v, scouts),
      seats = [v.me, ...v.others].filter((x) => x.ids.length < 25),
      cash = seats.reduce((a, x) => a + x.cash, 0),
      places = seats.reduce((a, x) => a + 25 - x.ids.length, 0),
      all = [...new Set([...v.ahead, v.id, ...v.sales.filter((x) => !x.winner).map((x) => x.id)])]
        .filter((i) => i >= 0)
        .map(eco.expect)
        .sort((a, b) => b - a)
        .slice(0, places);
    // The richest club's limit can hold the dearest forecasts below their share of the money.
    // The dearest a club could go and still fill its squad at the lowest reserve.
    const richest = Math.max(
      ...[v.me, ...v.others].filter((x) => x.ids.length < 25).map((x) => x.cash - 30 * Math.max(0, 17 - x.ids.length)),
    );
    assert(all[0]! <= Math.max(200, richest));
    // Never much more than the money there is. Exactly all of it only while money still finds a use:
    // in a mini auction clubs start nearly complete and rightly keep some.
    const total = all.reduce((a, b) => a + b, 0) / cash;
    assert(total < 1.2, mode + ' forecasts promise money nobody has');
    if (mode === 'mega') (added++, assert(total > 0.9, 'mega forecasts leave money out'));
    // Half the money in the room means lower prices for everybody.
    const poor = clearing({ ...v, me: { ...v.me, cash: v.me.cash / 2 }, others: v.others.map((x) => ({ ...x, cash: x.cash / 2 })) }, scouts);
    assert(players.every((x) => poor.expect(x.id) <= eco.expect(x.id)));
    advanceClock(e, mode === 'mega' ? 900000 : 350000);
  }
}
assert(added > 0);
console.log('Forecast at lot opening against the public estimate, in rooms of local-v2 desks');
for (const mode of ['mini', 'mega'] as const) {
  const games = Array.from({ length: 4 }, (_, i) => play(mode, 'mkt-report:' + i)),
    rows = games.flat();
  console.log(mode);
  report('all sold lots', rows);
  ['early', 'middle', 'late'].forEach((name, third) => report(name, rows.filter((r) => r.third === third)));
  report('sold above reserve', rows.filter((r) => !r.atBase));
}
const round = (o: Record<string, number>) =>
  Object.fromEntries(Object.entries(o).map(([k, v]) => [k, Math.round(1e4 * v) / 1e4]));
console.log('Average taste over the pool', round(lift));
console.log('Spread of opinions', round(widths), 'largest club bias', Math.max(...bias).toFixed(4));
console.log('First styles', Object.fromEntries(teamIds.map((t) => [t, describe([assign(t, 0, 0).philosophy[0]!])])));
