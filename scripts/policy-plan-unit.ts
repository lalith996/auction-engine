// The whole-auction planner, checked against exact answers and against its own economics.
import assert from 'node:assert/strict';
import { players, teamIds, count, roles } from '../src/pool';
import { bestXI, scouts, xiMinimum } from '../src/committee';
import { best, breakEven, fieldOf, outlook, withPlayer, RESERVE, STARTER } from '../src/policy/horizon';
import { elevenCost, evenLevel } from '../src/policy/plan';

let state = 27;
const rnd = () => (state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 4294967296;
const sample = (n: number, from: number[]) => {
  const a = [...from];
  return Array.from({ length: n }, () => a.splice(Math.floor(rnd() * a.length), 1)[0]!);
};
const all = players.map((p) => p.id),
  quality = all.map((i) => scouts[i]!.ability),
  price = all.map((i) => Math.max(players[i]!.base, Math.round(3000 * Math.max(0, quality[i]! - 0.3) ** 2 * (0.6 + rnd()))));
let gap = 0,
  games = 0,
  over = 0,
  pairs = 0,
  drop = 0,
  poorer = 0;
const times: number[] = [];
for (let n = 0; n < 300; n++) {
  // With nothing to buy, the plan is the exact best XI plus the best seven reserves.
  const squad = sample(16 + Math.floor(rnd() * 9), all);
  if (count(squad, (p) => p.foreign) > 8) continue;
  const xi = bestXI(squad, scouts),
    pick = best(fieldOf(squad, [], quality, price, 0), 0);
  if (xi) {
    const got = pick.chosen.slice(0, pick.starters),
      points = got.reduce((s, k) => s + quality[squad[k]!]!, 0);
    games++;
    assert.equal(pick.starters, 11);
    gap = Math.max(gap, xi.score - points);
    assert(points <= xi.score + 1e-9);
    assert(count(got.map((k) => squad[k]!), (p) => p.foreign) <= 4);
    roles.forEach((role, r) => assert(count(got.map((k) => squad[k]!), (p) => p.role === role) >= xiMinimum[r]!));
  }
}
console.log('XI against the exact solver', { games, worstGap: gap.toFixed(4) });
assert(gap < 0.05);
for (let n = 0; n < 120; n++) {
  const pool = sample(260, all),
    squad = sample(Math.floor(rnd() * 14), pool).filter((_, i) => i < 14);
  if (count(squad, (p) => p.foreign) > 7) continue;
  const ahead = pool.filter((i) => !squad.includes(i)),
    id = ahead.pop()!,
    cash = 1500 + Math.floor(rnd() * 11000);
  const start = performance.now(),
    field = fieldOf(squad, ahead, quality, price, cash),
    lost = outlook(field, cash, 2e-5),
    worth = breakEven(withPlayer(field, id, quality[id]!), lost, cash, 2e-5),
    level = evenLevel(squad, ahead, quality, price, cash);
  times.push(performance.now() - start);
  assert(lost.cost <= cash, 'a plan never spends more than the purse');
  assert(squad.length + lost.buys.length <= 25);
  assert(count([...squad, ...lost.buys], (p) => p.foreign) <= 8);
  assert(Number.isFinite(worth) && worth >= 0);
  assert(elevenCost(squad, ahead, quality, price, level) <= cash);
  // More money never makes the outlook worse, and a better player is never worth less.
  const richer = outlook(field, cash + 1000, 2e-5);
  if (lost.value - richer.value > 0.5) poorer++;
  const better = breakEven(withPlayer(field, id, Math.min(1, quality[id]! + 0.1)), lost, cash, 2e-5);
  drop = Math.max(drop, (worth - better) / cash);
  // Signing at the break-even price really does leave the squad about as strong.
  if (worth > 0 && worth < cash * 0.7) {
    const won = outlook(withPlayer(field, id, quality[id]!), cash - worth, 2e-5);
    pairs++;
    over += Math.abs(won.value - lost.value);
  }
}
times.sort((a, b) => a - b);
console.log('Break-even', { pairs, meanMiss: (over / pairs).toFixed(3) + ' squad points', p50ms: times[times.length >> 1]!.toFixed(3), p95ms: times[Math.floor(times.length * 0.95)]!.toFixed(3) });
assert(over / pairs < 0.5);
console.log('Largest fall in worth when a player gets better, share of purse', drop.toFixed(3));
assert(drop < 0.02);
assert(STARTER > RESERVE && teamIds.length === 10);
console.log('Plans that look over half a point worse with more money', poorer, 'of', times.length);
assert(poorer <= 0.02 * times.length);
