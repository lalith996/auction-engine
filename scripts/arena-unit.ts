import assert from 'node:assert/strict';
import { project } from '../src/evidence';
import {
  scouts,
  coach,
  bestXI,
  forecast,
  intent,
  fitByClub,
} from '../src/committee';
import { players, teamIds, roles } from '../src/pool';
import {
  act,
  create,
  marketValue,
  appraisal,
  limit,
} from '../src/engine';
const e = create('mini', teamIds, 'signal');
const g = e.g;
assert.equal(new Set(Object.values(fitByClub).map((a) => a.join(','))).size, 10);
const id = g.queue[0],
  r = roles.indexOf(players[id].role);
const before = intent(g, 'MI', r);
assert(act(e, 'MI', { type: 'bid' }));
assert(intent(g, 'MI', r) > before);
assert(act(e, 'CSK', { type: 'bid' }));
assert(act(e, 'MI', { type: 'bid' }));
assert.equal(g.observations.MI[r], 1);
assert(Math.abs(roles.reduce((s, _, k) => s + intent(g, 'MI', k), 0) - 1) < 1e-9);
for (const p of players) {
  const s = scouts[p.id];
  assert(
    Number.isFinite(s.ability) &&
      s.potential >= 0 &&
      s.potential <= 1 &&
      s.probability >= 0 &&
      s.probability <= 1,
  );
  if (!s.balls) assert.equal(g.trials![p.id], 0);
  assert(appraisal(g, 'DC', p.id).value <= limit(g.teams.DC, p.id));
}
const estimate = (n: number) =>
  project({ bat: [n, 1.65 * n, 0, 0, 0, 0], bowl: [], games: 10, sources: ['sma'] }, 0, 0.25, 20);
assert(estimate(180).sd < estimate(12).sd);
assert(estimate(180).breakout > estimate(12).breakout);
assert.equal(
  bestXI(
    players
      .filter((p) => p.role !== 'Keeper')
      .slice(0, 25)
      .map((p) => p.id),
    scouts,
  ),
  null,
);
assert.equal(
  bestXI(
    players
      .filter((p) => p.foreign)
      .slice(0, 20)
      .map((p) => p.id),
    scouts,
  ),
  null,
);
const prices = players.map((p) => marketValue(g, p.id));
assert.deepEqual(
  forecast(g, 'MI', e.books.MI, prices, 2),
  forecast(g, 'MI', e.books.MI, prices, 2),
);
assert.equal(forecast(g, 'MI', [], prices, 2).replacement, 0);
const xi = coach(g.teams.CSK, scouts).xi!;
assert(xi);
for (const i of xi.ids) assert(g.teams.CSK.ids.includes(i));
console.log('Evidence, uncertainty, posterior, rollouts, ceilings and XI constraints passed');
// Slot reservation must agree with independently rebuilding the full XI after
// an acquisition, including the overseas limit and bench displacement.
for (const t of teamIds) {
  const team = g.teams[t],
    sheet = coach(team, scouts);
  for (const p of players.filter((p) => !p.mini && limit(team, p.id) >= p.base)) {
    const after = bestXI([...team.ids, p.id], scouts);
    const delta = sheet.impact(p.id);
    assert.equal(delta.completes, !sheet.xi && !!after);
    if (!sheet.xi || !after) continue;
    assert(Math.abs(after.score - sheet.xi.score - delta.gain) < 1e-8);
    const topSeven = (ids: number[]) =>
      ids
        .map((i) => scouts[i].ability)
        .sort((a, b) => b - a)
        .slice(0, 7)
        .reduce((a, b) => a + b, 0);
    const depth =
      topSeven([...team.ids, p.id].filter((i) => !after.ids.includes(i))) -
      topSeven(sheet.reserves);
    assert(Math.abs(depth - delta.depth) < 1e-8, p.name + ' bench for ' + t);
  }
}
console.log('Marginal strength matches full re-optimization for all eligible opening lots');
