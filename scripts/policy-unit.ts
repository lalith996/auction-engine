// The local-v2 budget rules, checked against exhaustive search on small random pools.
import assert from 'node:assert/strict';
import { complete, ordinaryCeiling, safeSpend, shelve } from '../src/policy/budget';
import { players, roles } from '../src/pool';
import { bestXI, scouts, xiMinimum } from '../src/committee';

let state = 20261226;
const rnd = () => (state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 4294967296;
const sample = (n: number, from: number[]) => {
  const a = [...from];
  return Array.from({ length: n }, () => a.splice(Math.floor(rnd() * a.length), 1)[0]!);
};
const r = (i: number) => roles.indexOf(players[i]!.role);
function legal(ids: number[]) {
  if (ids.length < 18 || ids.length > 25) return false;
  if (ids.filter((i) => players[i]!.foreign).length > 8) return false;
  return bestXI(ids, scouts) !== null;
}
function brute(squad: number[], pool: number[]) {
  let best = Infinity;
  for (let mask = 0; mask < 1 << pool.length; mask++) {
    const add = pool.filter((_, i) => mask & (1 << i)),
      cost = add.reduce((n, i) => n + players[i]!.base, 0);
    if (cost < best && legal([...squad, ...add])) best = cost;
  }
  return best;
}
const all = players.map((p) => p.id),
  abroad = all.filter((i) => players[i]!.foreign),
  home = all.filter((i) => !players[i]!.foreign);
let feasible = 0,
  impossible = 0,
  slow = 0;
for (let k = 0; k < 700; k++) {
  // Lean towards overseas-heavy squads with thin roles, where the simple answer is wrong.
  const gone = Math.floor(rnd() * 3),
    skew = k % 3;
  const missing = skew ? roles[Math.floor(rnd() * 5)] : '';
  const f = Math.min(8, Math.floor(rnd() * 9) + (skew === 2 ? 4 : 0));
  const local = home.filter((i) => players[i]!.role !== missing);
  const squad = [...sample(f, abroad), ...sample(16 + gone - f, local)];
  const pool = sample(
    9,
    all.filter((i) => !squad.includes(i)),
  );
  const got = complete(squad, shelve(pool)),
    want = brute(squad, pool);
  assert.equal(got?.cost ?? Infinity, want, `case ${k}`);
  if (got) {
    feasible++;
    assert(legal([...squad, ...got.picks]));
    assert.equal(new Set(got.picks).size, got.picks.length);
    if (got.picks.length > Math.max(18 - squad.length, 0)) slow++;
  } else impossible++;
  const skip = pool[0]!;
  const left = complete(squad, shelve(pool), skip);
  assert.equal(left?.cost ?? Infinity, brute(squad, pool.slice(1)));
}
assert(feasible > 100 && impossible > 30 && slow > 10, 'test cases are too easy');

assert.equal(safeSpend(840, 900, 60, 240, 0), 660);
assert.equal(ordinaryCeiling(660, 710.9), 660);
assert.equal(ordinaryCeiling(660, 263.9), 263);
assert.equal(safeSpend(100, 50, 80), 0);
assert.equal(xiMinimum.length, roles.length);
void r;
console.log('Budget rules match exhaustive search', { feasible, impossible, slow });
