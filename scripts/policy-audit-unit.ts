// One check for every defect the audit of local-v2.1 confirmed (docs/arena/VALUATION_AUDIT.md).
// The fixture holds four moments of a real exported mega auction.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { advanceClock, create, type Engine, type Game } from '../src/engine';
import { players, teamIds, type Club, type Mode } from '../src/pool';
import source from '../src/source.json';
import { measured, ratings2027, ratingsOf, scouts } from '../src/scouts';
import { PRIOR, VERSION, type Version } from '../src/policy/core';
import { overlap, skills } from '../src/policy/lineup';
import { clearing, economy } from '../src/policy/market';
import { viewOf } from '../src/policy/view';

const idOf = (name: string) => players.findIndex((p) => p.name === name),
  ability = (name: string) => measured[idOf(name)]!.ability;
type Moment = {
  lot: number; exported: number; round: number; queue: number[]; pending: number[];
  teams: Record<Club, { cash: number; ids: number[] }>;
  sold: [number, Club | null, number, number, number][];
};
const moments = JSON.parse(readFileSync(join(__dirname, 'fixtures/endgame-mega.json'), 'utf8')) as Moment[];
function at(m: Moment, richer = 1): Game {
  const g = create('mega', [], 'fixture', false, { realism: 'competitive' }).g;
  for (const t of teamIds) Object.assign(g.teams[t], { cash: m.teams[t].cash * richer, ids: [...m.teams[t].ids] });
  return Object.assign(g, {
    round: m.round, queue: [...m.queue], pending: [...m.pending], phase: 'bid' as const,
    sold: m.sold.map(([id, winner, price, round, value]) => ({ id, winner, price, round, value, via: '', premium: 0 })),
  });
}

// 1. The richest purse was exported as the value of ordinary players at the end of the auction.
for (const m of moments) {
  const g = at(m), v = viewOf(g, 'CSK'), id = m.queue[0]!,
    purses = teamIds.filter((t) => g.teams[t].ids.length < 25).map((t) => g.teams[t].cash).sort((a, b) => b - a);
  assert.equal(economy(v, scouts).expect(id), m.exported, `lot ${m.lot}: the old forecast is not the exported value`);
  const now = clearing(v, measured).expect(id);
  assert(now <= Math.max(players[id]!.base, purses[1]!), 'a forecast above what a second club could pay');
  if (m.exported > 1000) {
    assert.equal(m.exported, purses[0], 'the fixture no longer shows the defect');
    assert(now <= 3 * players[id]!.base, `lot ${m.lot}: ${players[id]!.name} forecast at ${now}`);
  }
}
// 2. Money changes what the room may pay, never how good a player is.
{
  const m = moments[0]!, poor = clearing(viewOf(at(m), 'CSK'), measured), rich = clearing(viewOf(at(m, 5), 'CSK'), measured);
  const before = measured.map((s) => s.ability);
  assert(m.queue.some((i) => rich.expect(i) > poor.expect(i)));
  assert(m.queue.every((i) => rich.expect(i) >= poor.expect(i)));
  assert.deepEqual(measured.map((s) => s.ability), before);
}
// 3. A place among last season's run scorers or wicket takers lifted a player to 0.59 or more,
//    whatever his record. The new ratings do not know the list.
{
  const names = Object.keys(source.leaders).filter((n) => idOf(n) >= 0);
  assert(names.length > 20 && names.every((n) => scouts[idOf(n)]!.ability >= 0.55), 'the old floor is gone from the old table');
  assert(names.some((n) => ability(n) < 0.35), 'every season leader is still rated highly');
  // The clearest case: a much longer and better record has to count for more.
  assert(ability('Jasprit Bumrah') > ability('Rasikh Dar') && ability('Jasprit Bumrah') > ability('Prince Yadav'));
}
// 4. Good figures over a few balls are not proof. Without an IPL record a forecast stays near average.
for (const [name, r] of Object.entries(ratings2027)) {
  assert(r.trust >= 0.1 - 1e-9 && r.trust <= 1 && r.total >= 0, name);
  if (r.trust <= 0.105) assert(Math.abs(r.total - 1.5) <= 0.11 * Math.abs(r.raw - 1.5) + 0.02, `${name} is rated on an unproven record`);
}
assert(measured.every((s) => s.ability > 0 && s.ability <= 1 && s.potential >= 0 && s.risk >= 0 && s.risk <= 1));
// 5. A place in the side can be filled once. Openers crowd each other out; no label is limited.
{
  const best = (g: number) => players.map((p) => p.id)
    .filter((i) => (ratings2027[players[i]!.name]?.slot ?? []).indexOf(Math.max(...(ratings2027[players[i]!.name]?.slot ?? [0]))) === g && skills[i]!.bowl === 0)
    .sort((a, b) => skills[b]!.alone - skills[a]!.alone || a - b);
  const [a, b, c, d, e] = best(0) as [number, number, number, number, number], middle = best(2)[0]!;
  assert.equal(overlap([])[a], 0);
  assert(overlap([a, b, c, d])[e]! > overlap([a, b])[e]! + 0.03, 'a fifth opener is worth as much as a third');
  const share = (i: number) => overlap([a, b, c, d])[i]! / skills[i]!.alone;
  assert(share(e) > share(middle), 'openers crowd out the middle order more than each other');
  // Four keepers who bat in different places are four batters.
  const keepers = players.filter((p) => p.role === 'Keeper').map((p) => p.id);
  assert(keepers.some((i) => keepers.some((j) => i !== j && overlap([j])[i] === 0)));
}
// 6. Auctions saved under earlier versions, and those of the original engine, play on unchanged.
{
  const play = (e: Engine) => {
    for (let n = 0; e.g.phase !== 'end' && n < 400000; n++)
      advanceClock(e, Math.max(0.1, Math.min(e.g.remaining, e.g.phase === 'bid' ? e.botIn : Infinity)));
    return JSON.stringify(e.g.sold);
  };
  const hash = (mode: Mode, n: number, version?: Version) => {
    const h = createHash('sha256');
    for (let s = 0; s < n; s++) h.update(play(create(mode, [], 'same-' + s, true, version && { realism: 'competitive', version })));
    return h.digest('hex').slice(0, 16);
  };
  assert.equal(hash('mini', 4, PRIOR), '20ca99c06c7f9421');
  assert.equal(hash('mega', 2, PRIOR), 'c4bf165e8a6f6a96');
  assert.equal(hash('mini', 4, VERSION), '0c6314fe2fbdba52');
  assert.equal(hash('mega', 2, VERSION), '51a15fab038ee371');
  assert.equal(hash('mini', 4), '7a961ad3cfd1f674');
  assert.equal(ratingsOf({ policy: PRIOR }), scouts);
  assert.equal(ratingsOf({}), scouts);
  assert.equal(ratingsOf({ policy: VERSION }), measured);
}
console.log('audit: all six confirmed defects stay fixed, older auctions play as they did');
