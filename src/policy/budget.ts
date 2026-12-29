// What a desk must keep back. All money is whole lakhs and all reserves are for spending after
// the purchase being considered.
import { players, roles } from '../pool';
import { xiMinimum } from '../committee';

export const MIN_SQUAD = 18,
  MAX_SQUAD = 25,
  MAX_FOREIGN = 8,
  XI_FOREIGN = 4;
const roleOf = players.map((p) => roles.indexOf(p.role));

/** Players still to come, split by role and nationality and sorted by reserve price. */
export type Shelf = number[][];
export function shelve(pool: Iterable<number>): Shelf {
  const shelf: Shelf = Array.from({ length: roles.length * 2 }, () => []);
  for (const id of new Set(pool)) shelf[roleOf[id] * 2 + Number(players[id].foreign)].push(id);
  for (const group of shelf) group.sort((a, b) => players[a].base - players[b].base || a - b);
  return shelf;
}
export type Completion = { cost: number; picks: number[] };

/**
 * The cheapest legal way to finish a squad at reserve prices: at least 18 players, a possible XI
 * (role minimums with at most four overseas starters) and at most eight overseas players.
 * Returns null when the remaining pool cannot do it. Signing everyone at reserve is a best case,
 * so this is a floor for the reserve, not a promise.
 */
export function complete(squad: number[], shelf: Shelf, without = -1): Completion | null {
  const local = roles.map(() => 0),
    overseas = roles.map(() => 0);
  for (const i of squad) (players[i].foreign ? overseas : local)[roleOf[i]]++;
  const abroad = overseas.reduce((a, b) => a + b, 0);
  const needs = xiMinimum.map((n, r) => Math.max(0, n - local[r] - overseas[r]));
  const needed = needs.reduce((a, b) => a + b, 0);
  const places = Math.max(MIN_SQUAD - squad.length, needed);
  // Signing extra domestic starters can be the only way out when overseas players fill the XI.
  const most = Math.min(MAX_SQUAD - squad.length, Math.max(places, 0) + 7 - XI_FOREIGN);
  if (squad.length + needed > MAX_SQUAD || abroad > MAX_FOREIGN) return null;

  // Ignoring nationality, "so many from each role, then the cheapest others" is solved exactly by
  // taking the cheapest each time. If that answer happens to be legal, it is the best one.
  const at = shelf.map(() => 0);
  const peek = (k: number) => {
    if (shelf[k][at[k]] === without) at[k]++;
    return shelf[k][at[k]];
  };
  const quick: number[] = [];
  const cheapest = (groups: number[]) => {
    let best = -1;
    for (const k of groups) {
      const id = peek(k);
      if (id !== undefined && (best < 0 || players[id].base < players[peek(best)].base)) best = k;
    }
    if (best < 0) return false;
    quick.push(shelf[best][at[best]++]);
    return true;
  };
  let ok = true;
  for (let r = 0; r < roles.length; r++)
    for (let n = 0; n < needs[r]; n++) ok &&= cheapest([2 * r, 2 * r + 1]);
  // Domestic groups first, so equal prices never use up an overseas place.
  const all = roles.flatMap((_, r) => 2 * r).concat(roles.map((_, r) => 2 * r + 1));
  while (ok && quick.length < places) ok = cheapest(all);
  if (!ok) return null;
  const l = [...local];
  let f = abroad;
  for (const i of quick)
    if (players[i].foreign) f++;
    else l[roleOf[i]]++;
  const starters = xiMinimum.reduce((n, m, r) => n + Math.max(0, m - l[r]), 0);
  if (f <= MAX_FOREIGN && starters <= XI_FOREIGN)
    return { cost: quick.reduce((n, i) => n + players[i].base, 0), picks: quick };

  // Otherwise search counts by role. State: players added, overseas added, overseas starters forced.
  type Node = { cost: number; picks: number[] };
  let states = new Map<number, Node>([[0, { cost: 0, picks: [] }]]);
  for (let r = 0; r < roles.length; r++) {
    const home = shelf[2 * r].filter((i) => i !== without),
      away = shelf[2 * r + 1].filter((i) => i !== without);
    const next = new Map<number, Node>();
    for (const [key, node] of states) {
      const n = Math.floor(key / 100),
        a = Math.floor((key % 100) / 10),
        s = key % 10;
      let homeCost = 0;
      for (let d = 0; d <= Math.min(home.length, most - n); d++) {
        if (d) homeCost += players[home[d - 1]].base;
        const forced = Math.max(0, xiMinimum[r] - local[r] - d);
        if (s + forced > XI_FOREIGN) continue;
        let awayCost = 0;
        const room = Math.min(away.length, most - n - d, MAX_FOREIGN - abroad - a);
        for (let o = 0; o <= room; o++) {
          if (o) awayCost += players[away[o - 1]].base;
          if (overseas[r] + o < forced) continue;
          const k = (n + d + o) * 100 + (a + o) * 10 + s + forced,
            cost = node.cost + homeCost + awayCost;
          if (cost < (next.get(k)?.cost ?? Infinity))
            next.set(k, { cost, picks: [...node.picks, ...home.slice(0, d), ...away.slice(0, o)] });
        }
      }
    }
    states = next;
  }
  let best: Node | null = null;
  for (const [key, node] of states)
    if (Math.floor(key / 100) >= places && node.cost < (best?.cost ?? Infinity)) best = node;
  return best;
}

/** The most a desk may commit to this player without giving up something it must keep. */
export const safeSpend = (legal: number, cash: number, ...reserves: number[]) =>
  Math.max(0, Math.floor(Math.min(legal, cash - Math.max(0, ...reserves))));
export const ordinaryCeiling = (safe: number, willingness: number) =>
  Math.max(0, Math.min(safe, Math.floor(willingness)));
