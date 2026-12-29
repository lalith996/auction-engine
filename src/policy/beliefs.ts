// What the room can learn by watching: who answers when outbid, who lets go, who only runs prices
// up. Built from public events alone and the same for every desk, so one table serves all ten.
// The question counted here is narrow: "an affordable bid displaced this leader; did it answer?"
import { nextOffer, players, roles, teamIds, type Club } from '../pool';
import { clamp } from '../evidence';
import { xiMinimum } from '../committee';
import { MAX_SQUAD } from './budget';
import type { Beliefs, Sold, View } from './core';

export type Heard =
  | { type: 'bid'; club: Club; price: number; displaced: Club | null }
  | { type: 'pass'; club: Club; forced: boolean }
  | { type: 'close' };

/** Lots after which an observation counts half. */
const HALF = 24;
/** Weight of the prior a club's own record is measured against. */
const PRIOR = 4;
const fade = (lots: number) => 0.5 ** (Math.max(0, lots) / HALF);
const roleOf = players.map((p) => roles.indexOf(p.role));
const round = (x: number) => Math.round(x * 1000) / 1000;

export const fresh = (): Beliefs => ({ clubs: {}, awaiting: null });

/** A club's [answered, passed, silent], with older lots counting less. */
function record(b: Beliefs, club: Club, lot: number) {
  const row = b.clubs[club] ?? [0, 0, 0, lot],
    f = fade(lot - row[3]);
  return [row[0] * f, row[1] * f, row[2] * f] as const;
}
function note(b: Beliefs, outcome: 0 | 1 | 2, lot: number) {
  if (b.awaiting) {
    const row = record(b, b.awaiting, lot).map(round) as [number, number, number];
    row[outcome] = round(row[outcome] + 1);
    b.clubs[b.awaiting] = [...row, lot];
  }
  b.awaiting = null;
}

/** Updates the room's shared table in place, and returns it. Call before the state changes. */
export function hear(b: Beliefs, v: View, event: Heard): Beliefs {
  if (event.type === 'bid') {
    if (b.awaiting === event.club) note(b, 0, v.lot);
    // Somebody else stepping in took the chance to answer away, so that trial is not counted.
    b.awaiting = null;
    const out = event.displaced;
    if (!out || out === event.club || v.id < 0) return b;
    const seat = v.me.club === out ? v.me : v.others.find((s) => s.club === out);
    // Outbid beyond its legal limit (or level with it, as in a tie-break): it has no choice to reveal.
    if (seat && seat.legal >= nextOffer(players[v.id].base, event.price)) b.awaiting = out;
    return b;
  }
  if (event.type === 'pass') {
    if (b.awaiting !== event.club) return b;
    if (event.forced) b.awaiting = null;
    else note(b, 1, v.lot);
    return b;
  }
  // Closing: no answer by the hammer is silence, kept apart from a refusal. The view may already be
  // past the award.
  note(b, 2, v.id < 0 ? v.lot - 1 : v.lot);
  return b;
}

/**
 * Chance that `club` answers when outbid: its own record, leaning on the room's until there is
 * enough of it. Records by role and price band, with separate discounts for silence, were tried
 * first and had more than twice the error (docs/arena/BENCHMARKS.md).
 * `seen` counts answers and passes only: silence tells us nothing certain about a club.
 */
export function replyChance(b: Beliefs, v: View, club: Club) {
  let yes = 1,
    all = 2;
  for (const c of teamIds) {
    const [a, p, s] = record(b, c, v.lot);
    yes += a;
    all += a + p + s;
  }
  const [a, p, s] = record(b, club, v.lot);
  return { q: (a + (PRIOR * yes) / all) / (a + p + s + PRIOR), seen: a + p };
}

// ------------------------------------------------------------ what completed sales say
type Tally = { lots: number; won: number; pushed: number; role: number[] };
type Tallies = { lots: number; club: Partial<Record<Club, Tally>> };
const tallies = new WeakMap<readonly Sold[], { n: number; all: Tallies }>();
/** One pass over the sales for all clubs. The view keeps the same array until another lot closes. */
function tally(sales: readonly Sold[]): Tallies {
  const hit = tallies.get(sales);
  if (hit?.n === sales.length) return hit.all;
  const all: Tallies = { lots: 0, club: {} };
  sales.forEach((s, i) => {
    const f = fade(sales.length - 1 - i);
    if (!s.bidders.length) return;
    all.lots += f;
    // Latest first, so the first who is not the winner set the price. Earlier leavers did not.
    const second = s.bidders.find((c) => c !== s.winner);
    for (const c of s.bidders) {
      const t = (all.club[c] ??= { lots: 0, won: 0, pushed: 0, role: roles.map(() => 0) });
      t.lots += f;
      t.role[roleOf[s.id]] += f;
      if (c === s.winner) t.won += f;
      if (c === second && s.winner && s.value > 0 && s.price >= s.value) t.pushed += f;
    }
  });
  tallies.set(sales, { n: sales.length, all });
  return all;
}

/**
 * 0 to 1: does this club keep setting high prices for players it then leaves to others? Compared
 * with how often that happens to anybody in this room, and discounted for clubs that bid rarely.
 */
export function inflating(_b: Beliefs, v: View, club: Club): number {
  const all = tally(v.sales),
    own = all.club[club];
  if (!own) return 0;
  let lots = 0,
    pushed = 0;
  for (const c of teamIds) {
    if (c === club) continue;
    lots += all.club[c]?.lots ?? 0;
    pushed += all.club[c]?.pushed ?? 0;
  }
  const usual = lots > 0 ? pushed / lots : 0,
    rate = (own.pushed + PRIOR * usual) / (own.lots + PRIOR),
    often = clamp(own.lots / Math.max(1, lots / (teamIds.length - 1)));
  return usual >= 1 ? 0 : clamp((rate - usual) / (1 - usual)) * often;
}

const everyRole = roles.map((_, r) => r);
/** `spread` is a standard deviation: near 0.2 means little is known yet. */
export type Estimate = { value: number; spread: number };
export type Rival = {
  club: Club;
  /** Share of its interest by role; sums to 1. */
  wants: Estimate[];
  /** Cash per place it may still fill against the room; 1 is on par. */
  flexibility: number;
  /** How often it joins the bidding; 0.5 is the room's average. */
  aggression: Estimate;
  /** How often it answers when outbid. */
  persistence: Estimate;
  /** Players still missing for a legal XI, by role. */
  needs: number[];
  /** Names to come in the same role that it can sign and afford, dearest first. */
  next: number[];
  style: string;
};
const beta = (yes: number, no: number, m = 0.5): Estimate => {
  const a = yes + PRIOR * m,
    n = yes + no + PRIOR,
    value = a / n;
  return { value, spread: Math.sqrt((value * (1 - value)) / (n + 1)) };
};
/** Cash per place it may still fill. Most squads pass the legal minimum early, so count to the top. */
const freedom = (s: { cash: number; ids: readonly number[] }) =>
  s.ids.length < MAX_SQUAD ? s.cash / (MAX_SQUAD - s.ids.length) : 0;

/** Everything here is an estimate from public facts; limits and plans of others are never read. */
export function rivalOf(b: Beliefs, v: View, club: Club): Rival {
  const seat = v.me.club === club ? v.me : v.others.find((s) => s.club === club)!;
  const all = tally(v.sales),
    own = all.club[club],
    lots = own?.lots ?? 0;
  const needs = [...xiMinimum];
  for (const i of seat.ids) if (needs[roleOf[i]] > 0) needs[roleOf[i]]--;

  // What it has bid for, on top of a prior shaped by what it still must sign.
  const lack = needs.map((n) => 1 + n),
    total = lack.reduce((x, y) => x + y, 0);
  const wants = everyRole.map((r) => {
    const seen = own?.role[r] ?? 0;
    return beta(seen, lots - seen, lack[r] / total);
  });

  const seats = [v.me, ...v.others];
  const mean = seats.reduce((n, s) => n + freedom(s), 0) / seats.length;
  const flexibility = freedom(seat) / Math.max(1, mean);

  const joined = teamIds.reduce((n, c) => n + (all.club[c]?.lots ?? 0), 0),
    par = all.lots ? joined / teamIds.length / all.lots : 0.3,
    joins = beta(lots, all.lots - lots, par),
    aggression = {
      value: joins.value / (joins.value + par),
      spread: (joins.spread * par) / (joins.value + par) ** 2,
    };
  const [yes, no] = record(b, club, v.lot),
    persistence = beta(yes, no);

  const role =
    v.id >= 0
      ? roleOf[v.id]
      : wants.reduce((best, w, r) => (w.value > wants[best].value ? r : best), 0);
  const money = seat.cash - 30 * Math.max(0, 17 - seat.ids.length);
  const next: number[] = [];
  if (seat.ids.length < MAX_SQUAD)
    for (const i of v.ahead) {
      const p = players[i];
      if (roleOf[i] !== role || (p.foreign && seat.foreign >= 8)) continue;
      if (Math.max(p.base, v.worth(i)) > money) continue;
      let at = next.length;
      while (at > 0 && v.worth(next[at - 1]) < v.worth(i)) at--;
      if (at < 3) next.splice(at, 0, i);
      if (next.length > 3) next.pop();
    }

  const style =
    lots + yes + no < 3
      ? 'Too early to say'
      : inflating(b, v, club) > 0.4
        ? 'Runs prices up, then lets go'
        : flexibility < 0.5
          ? 'Short of money'
          : persistence.value > 0.65 && yes + no >= 3
            ? 'Hard to shift'
            : aggression.value > 0.6
              ? 'Bids on almost everything'
              : aggression.value < 0.4
                ? 'Picks its moments'
                : 'Steady';
  return { club, wants, flexibility, aggression, persistence, needs, next, style };
}
