// Set-level planning: who to chase, what to do when a target goes, and how much money a
// competitive squad still needs. Works from the whole-auction plan or, without it, on its own.
import { players, roles } from '../pool';
import { xiMinimum } from '../committee';
import type { Options, View } from './core';
import { groupOf, type Field, type Outlook } from './horizon';

const roleOf = players.map((p) => roles.indexOf(p.role));

/**
 * What it costs to finish the starting eleven when nobody below `bar` is good enough. Places that
 * no remaining player can fill cost nothing: money cannot fix them.
 */
export function elevenCost(
  squad: readonly number[],
  ahead: readonly number[],
  quality: ArrayLike<number>,
  price: ArrayLike<number>,
  bar: number,
) {
  const have = roles.map(() => 0),
    cheapest: number[][] = roles.map(() => []);
  for (const i of squad) if (quality[i] >= bar) have[roleOf[i]]++;
  for (const i of ahead) if (quality[i] >= bar) cheapest[roleOf[i]].push(price[i]);
  let cost = 0,
    places = 11;
  const spare: number[] = [];
  for (let r = 0; r < roles.length; r++) {
    const list = cheapest[r].sort((a, b) => a - b),
      need = Math.max(0, xiMinimum[r] - have[r]);
    for (const p of list.slice(0, need)) cost += p;
    places -= Math.max(have[r], xiMinimum[r]);
    spare.push(...list.slice(need, need + 11));
  }
  spare.sort((a, b) => a - b);
  for (const p of spare.slice(0, Math.max(0, places))) cost += p;
  return cost;
}
/** The best level at which the club can still afford a whole eleven. */
export function evenLevel(
  squad: readonly number[],
  ahead: readonly number[],
  quality: ArrayLike<number>,
  price: ArrayLike<number>,
  cash: number,
) {
  let lo = 0,
    hi = 1;
  for (let n = 0; n < 7; n++) {
    const mid = (lo + hi) / 2;
    if (elevenCost(squad, ahead, quality, price, mid) <= cash) lo = mid;
    else hi = mid;
  }
  return lo;
}

/** Targets of a plan, dearest loss first: what the squad gives up if the next best man plays. */
export function rank(
  f: Field,
  plan: Outlook,
  quality: ArrayLike<number>,
  price: ArrayLike<number>,
) {
  const picked = new Set(plan.buys),
    fallback = new Map<number, number>();
  for (let k = f.owned; k < f.id.length; k++) {
    const i = f.id[k];
    if (picked.has(i)) continue;
    const net = 7 * quality[i] - plan.rate * price[i];
    if (net > (fallback.get(groupOf[i]) ?? -Infinity)) fallback.set(groupOf[i], net);
  }
  const loss = (i: number) =>
    7 * quality[i] - plan.rate * price[i] - (fallback.get(groupOf[i]) ?? -2);
  return plan.buys
    .map((i) => ({ i, loss: loss(i) }))
    .sort((a, b) => b.loss - a.loss || a.i - b.i)
    .map((x) => x.i);
}

const cdf = (z: number) => 1 / (1 + Math.exp(-1.7 * z));
/** Chance of signing a player for no more than `most`, when prices miss the forecast by about 30%. */
export const chance = (most: number, expected: number) =>
  most <= 0 ? 0 : cdf(Math.log(most / Math.max(1, expected)) / 0.3);

/** Names to turn to in the same role, and the chance that one of them can be signed. */
export function alternatives(
  v: View,
  quality: ArrayLike<number>,
  price: ArrayLike<number>,
  cap: number,
  safe: number,
) {
  const o: Options = { affordable: -1, equivalent: -1, cheaper: -1 },
    id = v.id,
    r = roleOf[id],
    full = v.me.foreign >= 8;
  let missed = 1;
  const better = (a: number, b: number, score: (i: number) => number) =>
    b < 0 || score(a) > score(b) ? a : b;
  const quick = (i: number) => quality[i] - price[i] / 6000;
  for (const i of v.ahead) {
    if (roleOf[i] !== r || (full && players[i].foreign) || players[i].base > safe) continue;
    if (price[i] <= safe) o.affordable = better(i, o.affordable, (x) => quality[x]);
    if (price[i] < price[id] * 0.7) o.cheaper = better(i, o.cheaper, quick);
    if (quality[i] >= quality[id] - 0.04) {
      o.equivalent = better(i, o.equivalent, (x) => -price[x]);
      missed *= 1 - chance(Math.min(safe, cap), price[i]);
    }
  }
  return { options: o, replace: 1 - missed };
}
