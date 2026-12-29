// The whole-auction plan. It answers one question: with this squad and this much money, how strong
// a squad can the club still expect to finish with?
//
// Money is priced instead of enumerated. For any price of money (squad points per lakh) the best
// squad falls out of a few sorted picks, and the right price is the one at which that squad costs
// what the club has. This is the Lagrangian dual of the squad knapsack: a slight overestimate of
// the best squad, but smooth in cash and cheap enough to run for every club on every lot.
import { players, roles } from '../pool';
import { xiMinimum } from '../committee';
import { MAX_FOREIGN, MAX_SQUAD, XI_FOREIGN } from './budget';

/** Squad points for one unit of ability: a starter, one of seven reserves, and depth after that. */
export const STARTER = 80 / 11,
  RESERVE = 20 / 7,
  DEPTH = 0.25;
const RESERVES = 7,
  EXTRAS = 5,
  KEEP = 7;
/**
 * Most names a club signs in one role. Without it the points alone would allow a squad with nine
 * keepers, which no cricket club would pick. A plain limit beat a graded penalty: that cost squad
 * strength and made a better player sometimes look worth less.
 */
export const squadMost = [9, 4, 9, 10, 5];
/**
 * Squad points a club gives up for a role with nobody in reserve: one injury there and it may have
 * no legal XI at all. The score itself does not see this, so the plan has to.
 */
export const weights = { cover: 3 };
/** Points lost for each place in the XI that nobody left can fill. */
const HOLE = 25;
export const groupOf = players.map((p) => roles.indexOf(p.role) * 2 + Number(p.foreign));
const GROUPS = roles.length * 2;

/** Everybody who could be in the final squad: those already signed (free) and those to come. */
export type Field = {
  id: number[];
  quality: number[];
  price: number[];
  group: number[];
  owned: number;
  foreign: number;
  /** What each is worth as a reserve, where that differs from what he adds to the eleven. */
  cover?: number[];
};
/**
 * Drops names that at least `KEEP` others in the same role beat on both quality and price: they
 * can never be picked. `quality` and `price` are indexed by player id.
 */
export function fieldOf(
  squad: readonly number[],
  ahead: readonly number[],
  quality: ArrayLike<number>,
  price: ArrayLike<number>,
  most: number,
  cover?: ArrayLike<number>,
): Field {
  const f: Field = { id: [], quality: [], price: [], group: [], owned: squad.length, foreign: 0, ...(cover && { cover: [] }) };
  const add = (i: number, cost: number) => {
    f.cover?.push(cover![i]);
    f.id.push(i);
    f.quality.push(quality[i]);
    f.price.push(cost);
    f.group.push(groupOf[i]);
  };
  for (const i of squad) {
    add(i, 0);
    f.foreign += Number(players[i].foreign);
  }
  const groups: number[][] = Array.from({ length: GROUPS }, () => []);
  for (const i of ahead) if (players[i].base <= most) groups[groupOf[i]].push(i);
  for (const list of groups) {
    list.sort((a, b) => quality[b] - quality[a] || price[a] - price[b] || a - b);
    const cheap: number[] = [];
    for (const i of list) {
      let better = 0;
      // The list is in order of what they add to the eleven, so only the other two need comparing.
      for (const c of cheap) if (price[c] <= price[i] && (!cover || cover[c] >= cover[i])) better++;
      if (better >= KEEP) continue;
      cheap.push(i);
      add(i, price[i]);
    }
  }
  return f;
}
/** The same field with one more player already signed. */
export function withPlayer(f: Field, i: number, quality: number, cover = quality): Field {
  return {
    ...(f.cover && { cover: [cover, ...f.cover] }),
    id: [i, ...f.id],
    quality: [quality, ...f.quality],
    price: [0, ...f.price],
    group: [groupOf[i], ...f.group],
    owned: f.owned + 1,
    foreign: f.foreign + Number(players[i].foreign),
  };
}

/** At the critical charge two players tie, and the pick can stop short of four overseas starters. */
function fillOverseas(f: Field, net: Float64Array, xi: number[]) {
  const role = roles.map((_, r) => xi.filter((k) => f.group[k] >> 1 === r).length);
  let away = xi.filter((k) => f.group[k] & 1).length,
    seats = MAX_FOREIGN - f.foreign - xi.filter((k) => f.group[k] & 1 && k >= f.owned).length;
  const places = MAX_SQUAD - f.owned;
  while (away < XI_FOREIGN) {
    let gain = 1e-9,
      out = -1,
      into = -1;
    for (let g = 1; g < GROUPS; g += 2)
      for (let n = 0; n < sizes[g]; n++) {
        const o = heads[g][n];
        if (xi.includes(o) || (o >= f.owned && (seats <= 0 || places <= 0))) continue;
        for (let a = 0; a < xi.length; a++) {
          const r = f.group[xi[a]] >> 1;
          if (r !== g >> 1 && role[r] <= xiMinimum[r]) continue;
          if (net[o] - net[xi[a]] > gain) [gain, out, into] = [net[o] - net[xi[a]], a, o];
        }
        break;
      }
    if (out < 0) return;
    role[f.group[xi[out]] >> 1]--;
    role[f.group[into] >> 1]++;
    away += 1 - (f.group[xi[out]] & 1);
    seats -= Number(into >= f.owned);
    xi[out] = into;
  }
}

export type Pick = { value: number; cost: number; chosen: number[]; starters: number; bench: number };
const heads = Array.from({ length: GROUPS }, () => new Int32Array(12));
const sizes = new Int32Array(GROUPS);
// Work space, filled afresh on every call and never read across calls.
const net = new Float64Array(players.length + 1),
  worth = new Float64Array(players.length + 1),
  used = new Uint8Array(players.length + 1),
  next = new Int32Array(GROUPS);
/** Best squad when every lakh costs `rate` points. `value` already has the money taken off. */
export function best(f: Field, rate: number, bench = 0.33): Pick {
  const n = f.id.length,
    first = f.owned,
    cover = f.cover ?? f.quality;
  used.fill(0, 0, n);
  // Someone good enough for the bench anyway adds less by starting: count only the difference.
  for (let k = 0; k < n; k++) {
    const cost = rate * f.price[k];
    net[k] = STARTER * f.quality[k] - cost - Math.max(0, RESERVE * (cover[k] - bench) - cost);
  }
  // The best dozen of each role and nationality, by insertion.
  sizes.fill(0);
  for (let k = 0; k < n; k++) {
    const g = f.group[k],
      list = heads[g];
    let at = sizes[g];
    if (at === 12 && net[k] <= net[list[11]]) continue;
    if (at < 12) sizes[g]++;
    else at = 11;
    while (at > 0 && net[list[at - 1]] < net[k]) {
      list[at] = list[at - 1];
      at--;
    }
    list[at] = k;
  }
  // Taking each role's minimum and then the best of the rest is exact once overseas starters carry
  // the right charge, so raise that charge until no more than four are picked.
  let xi: number[] = [];
  let away = 0;
  const eleven = (charge: number) => {
    next.fill(0);
    const list: number[] = [];
    away = 0;
    let seats = MAX_FOREIGN - f.foreign,
      places = MAX_SQUAD - f.owned;
    const take = (from: number, to: number) => {
      let g = -1,
        top = -Infinity;
      for (let j = from; j < to; j++) {
        // Nobody can sign past the squad limits, but owned players further down still count.
        if (places <= 0 || (j & 1 && seats <= 0))
          while (next[j] < sizes[j] && heads[j][next[j]] >= first) next[j]++;
        if (next[j] >= sizes[j]) continue;
        const x = net[heads[j][next[j]]] - (j & 1 ? charge : 0);
        if (x > top) [g, top] = [j, x];
      }
      if (g < 0) return;
      const k = heads[g][next[g]++];
      list.push(k);
      away += g & 1;
      if (k >= first) {
        places--;
        seats -= g & 1;
      }
    };
    for (let r = 0; r < roles.length; r++)
      for (let m = 0; m < xiMinimum[r]; m++) take(2 * r, 2 * r + 2);
    for (let have = -1; list.length < 11 && have < list.length; ) {
      have = list.length;
      take(0, GROUPS);
    }
    return away <= XI_FOREIGN ? list : null;
  };
  const free = eleven(0);
  if (free) xi = free;
  else {
    let lo = 0,
      hi = 2 * STARTER;
    xi = eleven(hi) ?? [];
    for (let n = 0; n < 9; n++) {
      const mid = (lo + hi) / 2,
        list = eleven(mid);
      if (list) {
        hi = mid;
        if (list.length >= xi.length) xi = list;
        // A charge that leaves exactly four overseas starters has found the best eleven.
        if (away === XI_FOREIGN && list.length === 11) break;
      } else lo = mid;
    }
    fillOverseas(f, net, xi);
  }
  let value = -HOLE * (11 - xi.length);
  for (const k of xi) {
    used[k] = 1;
    value += STARTER * f.quality[k] - rate * f.price[k];
  }
  const chosen = xi.slice();
  let seats = MAX_FOREIGN - f.foreign,
    places = MAX_SQUAD - f.owned,
    cost = 0;
  for (const k of xi)
    if (k >= first) {
      places--;
      seats -= f.group[k] & 1;
      cost += f.price[k];
    }
  const held = roles.map((_, r) => xi.filter((k) => f.group[k] >> 1 === r).length);
  // The best spare name in every role that has only its minimum in the XI also brings cover.
  const spare = roles.map(() => -1);
  for (let k = 0; k < n; k++) {
    const r = f.group[k] >> 1;
    if (used[k] || held[r] > xiMinimum[r]) continue;
    if (k >= first && (places <= 0 || (f.group[k] & 1 && seats <= 0))) continue;
    const b = spare[r];
    if (b < 0 || RESERVE * cover[k] - rate * f.price[k] > RESERVE * cover[b] - rate * f.price[b])
      spare[r] = k;
  }
  for (let r = 0; r < roles.length; r++) if (held[r] <= xiMinimum[r]) value -= weights.cover;
  // Reserves and depth: free players first come out of the same comparison.
  const rest: number[] = [];
  for (let k = 0; k < n; k++) {
    if (used[k]) continue;
    worth[k] = RESERVE * cover[k] - rate * f.price[k];
    if (spare[f.group[k] >> 1] === k) worth[k] += weights.cover;
    let at = rest.length;
    if (at === 24 && worth[k] <= worth[rest[23]]) continue;
    if (at === 24) at--;
    while (at > 0 && worth[rest[at - 1]] < worth[k]) {
      rest[at] = rest[at - 1];
      at--;
    }
    rest[at] = k;
  }
  let reserves = 0,
    last = 0;
  for (const k of rest) {
    const bought = k >= first;
    if (bought && (places <= 0 || (f.group[k] & 1 && seats <= 0))) continue;
    const r = f.group[k] >> 1;
    if (bought && held[r] >= squadMost[r]) continue;
    if (reserves < RESERVES) {
      value += worth[k];
      last = cover[k];
    } else {
      const extra = DEPTH * cover[k] - rate * f.price[k] + (spare[r] === k ? weights.cover : 0);
      if (reserves >= RESERVES + EXTRAS || extra <= 0) continue;
      value += extra;
    }
    reserves++;
    held[r]++;
    chosen.push(k);
    if (bought) {
      places--;
      seats -= f.group[k] & 1;
      cost += f.price[k];
    }
  }
  return { value, cost, chosen, starters: xi.length, bench: last };
}

export type Outlook = {
  /** Squad points the club can expect, and what one more lakh would add. */
  value: number;
  rate: number;
  /** Players the plan would sign, starters first. */
  buys: number[];
  cost: number;
  starters: number;
  /** Ability of the last reserve in the plan: the standard a starter is measured against. */
  bench: number;
};
/**
 * The best squad at one price of money. How good a reserve has to be depends on the squad and the
 * squad on that, so it is solved twice from the same start and the better answer kept. Starting
 * from an earlier answer instead made the same position worth different amounts.
 */
function solve(f: Field, rate: number): Pick {
  const first = best(f, rate),
    again = best(f, rate, first.bench);
  return again.value > first.value ? again : first;
}
/** Finds the price of money at which the best squad costs what the club can spend. */
export function outlook(f: Field, cash: number, floor: number): Outlook {
  // The bound is lowest at the right rate, so the lowest value met on the way is the closest.
  let value = Infinity;
  const at = (rate: number) => {
    const p = solve(f, rate);
    value = Math.min(value, p.value + rate * cash);
    return p;
  };
  let lo = Math.max(floor, 1e-6),
    rate = lo,
    pick = at(lo);
  if (pick.cost > cash) {
    // Bracket, then halve. Cost falls as money gets dearer.
    let hi = lo;
    for (let n = 0; pick.cost > cash && n < 24; n++) {
      lo = hi;
      hi *= 2;
      pick = at(hi);
    }
    rate = hi;
    for (let n = 0; n < 7; n++) {
      const mid = Math.sqrt(lo * hi),
        p = at(mid);
      if (p.cost > cash) lo = mid;
      else {
        hi = rate = mid;
        pick = p;
      }
    }
  }
  return {
    value,
    rate,
    buys: pick.chosen.filter((k) => k >= f.owned).map((k) => f.id[k]),
    cost: pick.cost,
    starters: pick.starters,
    bench: pick.bench,
  };
}
/**
 * The price at which signing a player leaves the club exactly as well off as losing them. With the
 * player signed the squad is worth min over rates of value(rate) + rate x (cash - price), so the
 * break-even price is the smallest of (value(rate) + rate x cash - lost) / rate. That curve has one
 * valley, so look around the losing rate and then close in on it.
 */
export function breakEven(won: Field, lost: Outlook, cash: number, floor: number, bracket = false) {
  const worth = (step: number) => {
    const rate = Math.max(floor, lost.rate * 2 ** step);
    return (solve(won, rate).value + rate * cash - lost.value) / rate;
  };
  let at = 0,
    price = worth(0);
  for (const step of [-0.7, 0.7, 1.4, 2.1]) {
    const x = worth(step);
    if (x < price) [price, at] = [x, step];
  }
  // When the losing plan leaves cash idle, buying can make money much dearer.
  // Extend only the candidate branch, stopping at the first rise or a bounded work limit.
  if (bracket && at === 2.1) {
    for (let n = 0; n < 18; n++) {
      const x = worth(at + 0.7);
      if (x >= price) break;
      price = x;
      at += 0.7;
    }
  }
  for (let wide = 0.35; wide > 0.03; wide /= 2) {
    const middle = at;
    for (const step of [middle - wide, middle + wide]) {
      const x = worth(step);
      if (x < price) [price, at] = [x, step];
    }
  }
  return Math.max(0, price);
}
