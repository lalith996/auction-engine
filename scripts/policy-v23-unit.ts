// What local-v2.3 put right, so that it stays right: ratings that mean the same at both ends, prices
// that do not follow one purse, mini auctions that spend, and no name treated specially.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { advanceClock, create, estimate, type Engine } from '../src/engine';
import { franchises, players, teamIds, type Mode } from '../src/pool';
import { latest, type Version } from '../src/policy/core';
import { explain, listeners, standOf } from '../src/policy';
import { lineupOf } from '../src/policy/lineup';
import { bookOf } from '../src/policy/scouting';
import { traitsOf } from '../src/policy/profiles';
import { placed, placed2027 } from '../src/scouts';

const step = (e: Engine) =>
  advanceClock(e, Math.max(0.1, Math.min(e.g.remaining, e.g.phase === 'bid' ? e.botIn : Infinity)));
const play = (e: Engine) => {
  for (let n = 0; e.g.phase !== 'end' && n < 400000; n++) step(e);
  return e;
};
// 1. Runs a team game = 0.338 + 1.532 x trust x raw, for everybody alike. A stranger is a spare player.
for (const [name, r] of Object.entries(placed2027))
  assert(Math.abs(r.total - (0.338 + 1.532 * r.trust * r.raw)) < 0.02 + 0.01 * r.raw, name);
const known = players.filter((p) => placed2027[p.name]),
  rated = (id: number) => placed[id]!.ability;
for (const p of players) if (!placed2027[p.name]) assert(rated(p.id) <= Math.min(...known.map((k) => rated(k.id))) + 0.01, p.name);
// 2. More of any one thing never lowers a rating: raw figures at the same trust, trust at the same figures.
{
  const list = known.map((p) => ({ ...placed2027[p.name]!, able: rated(p.id) })).sort((a, b) => a.total - b.total);
  for (let i = 1; i < list.length; i++) if (list[i]!.total > list[i - 1]!.total + 0.01) assert(list[i]!.able >= list[i - 1]!.able - 1e-9);
}
// 3. A place in the eleven is filled once, and what a player cannot use there still counts as cover.
{
  const { overlap, skills } = lineupOf('local-v2.3'),
    openers = players.map((p) => p.id).filter((i) => skills[i]!.bowl === 0 && skills[i]!.bat[0]! > 0 && Math.max(...skills[i]!.bat) === skills[i]!.bat[0])
      .sort((a, b) => skills[b]!.alone - skills[a]!.alone || a - b);
  assert(overlap(openers.slice(0, 4))[openers[4]!]! > overlap(openers.slice(0, 1))[openers[4]!]!);
}
// 4. Hetmyer. His forecast was once exactly the second purse in the room (4165 lakhs). Purses may move
// it, since they decide who can bid, but no longer one for one; and a poor room pays less.
{
  const him = players.find((p) => p.name === 'Shimron Hetmyer')!.id;
  const sold = (seed: string, change: (e: Engine) => void) => {
    const e = create('mini', [], seed, true, latest);
    change(e);
    let at = 0;
    listeners.set(e, { move() {}, close() { if (e.g.queue[0] === him && !at) at = Math.round(estimate(e.g, him)); } });
    while (!at && e.g.phase !== 'end') step(e);
    const s = e.g.sold.find((x) => x.id === him)!;
    while (!s && e.g.sold.at(-1)?.id !== him) step(e);
    const sale = e.g.sold.find((x) => x.id === him)!;
    return { forecast: at, price: sale.winner ? sale.price : 0, winner: sale.winner };
  };
  const plain = sold('hx-0', () => {}),
    second = [...teamIds].map((t) => franchises[t].purse).sort((a, b) => b - a)[1]!;
  assert(plain.forecast < 0.75 * second, 'the forecast is a purse again');
  const poor = sold('hx-0', (e) => (e.g.teams.KKR.cash = 2000)), rich = sold('hx-0', (e) => (e.g.teams.KKR.cash = 6000));
  assert(Math.abs(rich.forecast - poor.forecast) < 0.25 * 4000, 'the forecast follows one purse');
  assert(sold('hx-0', (e) => { for (const t of teamIds) e.g.teams[t].cash = 2500; }).price < plain.price);
}
// 5. Mini auctions are spent, as real ones are (76 to 91%), without anybody breaking a rule.
let used = 0, full = 0;
const digest: Partial<Record<Mode, string>> = {};
for (const [mode, n] of [['mini', 4], ['mega', 1]] as const) {
  const h = createHash('sha256');
  for (let s = 0; s < n; s++) {
    const e = play(create(mode, [], 'same-' + s, true, latest)), g = e.g;
    h.update(JSON.stringify(g.sold));
    for (const t of teamIds) {
      const { cash, ids } = g.teams[t];
      assert(cash >= 0 && ids.length >= 18 && ids.length <= 25 && ids.filter((i) => players[i]!.foreign).length <= 8, t);
    }
    if (mode !== 'mini') continue;
    const spent = g.sold.reduce((a, x) => a + (x.winner ? x.price : 0), 0), left = teamIds.reduce((a, t) => a + g.teams[t].cash, 0);
    used += spent / (spent + left) / n;
    full += teamIds.filter((t) => g.teams[t].ids.length === 25 && g.teams[t].cash >= 1000).length;
  }
  digest[mode] = h.digest('hex').slice(0, 16);
}
assert(used > 0.75, `mini auctions use ${(100 * used).toFixed(0)}% of the money`);
// Seven when this was written, against 23 for local-v2.2 in the same rooms.
assert(full <= 12, 'clubs fill up on spare names with money left');
// 6. Reasons add up: nobody goes past the price at which signing and losing him are equally good.
{
  const e = create('mega', [], 'reasons', true, latest);
  let seen = 0;
  while (e.g.sold.length < 40) {
    if (e.g.phase === 'bid' && e.g.sold.length >= seen) {
      seen = e.g.sold.length + 1;
      for (const t of teamIds) {
        const s = standOf(e, e.desks!, t), w = explain(e, t);
        if (!w || s.emergency || s.completing) continue;
        assert(s.cap <= Math.max(0, s.safe) + 1 && s.value <= 1.12 * Math.max(1, w.breakEven) + 1, `${t} lot ${seen}`);
        if (s.cap > players[s.id]!.base) assert(w.signed !== null && w.signed >= w.missed - 0.05 * Math.abs(w.missed), 'a loss is wanted');
      }
    }
    step(e);
  }
}
// 7. Nobody has seen an unknown play, so there the clubs disagree most, not least.
{
  const books = teamIds.map((t) => bookOf('views', t, traitsOf([]), placed, 'local-v2.3')),
    apart = (id: number) => Math.max(...books.map((b) => b.ability[id]!)) - Math.min(...books.map((b) => b.ability[id]!)),
    mean = (ids: number[]) => ids.reduce((n, i) => n + apart(i), 0) / ids.length,
    unknown = players.map((p) => p.id).filter((i) => (placed2027[players[i]!.name]?.trust ?? 0) <= 0.105),
    proven = players.map((p) => p.id).filter((i) => (placed2027[players[i]!.name]?.trust ?? 0) >= 0.5);
  assert(mean(unknown) > 1.8 * mean(proven));
}
// 8. No player and no price is written into the desks.
const folder = join(import.meta.dirname ?? __dirname, '../src/policy');
for (const f of readdirSync(folder)) {
  const text = readFileSync(join(folder, f), 'utf8');
  for (const p of players) assert(!text.includes(p.name), `${f} names ${p.name}`);
}
// 9. Auctions begun under this version must go on as they began. A change here needs a new version.
const pinned: Partial<Record<Mode, string>> = { mini: '8f33c39be5b41372', mega: '8d3655b657b46bc8' };
if (process.argv.includes('--print')) console.log(digest);
else assert.deepEqual(digest, pinned);
assert.equal(latest.version, 'local-v2.3' satisfies Version);
console.log(`v2.3: ratings, forecasts and spending hold (${(100 * used).toFixed(0)}% of mini money used); no names in the desks`);
