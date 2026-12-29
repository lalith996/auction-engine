// What players should cost from here on. Everything used is public, so all desks share one answer,
// and it never looks at the bidding in progress: a forecast must not move while a player is sold.
//
// The idea is that prices have to add up. The money left in the room will buy the places left in
// it: each at its reserve, and the rest shared out by how much better a player is than the one who
// would otherwise fill the place. So prices rise when clubs still hold money and good players run
// out, and fall when the money has gone. An earlier model followed recent prices, role by role; it
// forecast single sales better, but the desks that used it held back early and overpaid late.
import { players, teamIds } from '../pool';
import type { Scouts } from '../committee';
import { MAX_FOREIGN, MAX_SQUAD, MIN_SQUAD } from './budget';
import { RESERVE, STARTER } from './horizon';
import { lineupOf } from './lineup';
import { LAST_ROUND } from './view';
import { usesPlaced, type Economy, type Version, type View } from './core';

/** Names per club that matter when judging what a replacement looks like. */
const SQUAD = 18,
  /** Lakhs the rules keep back for every place a squad still has to fill. */
  CHEAPEST = 30;

/** The forecast of `local-v2.1`, kept for auctions that began with it. */
export function economy(v: View, scouts: Scouts): Economy {
  // Unsold players come back in the next round, if there is one.
  const pool = new Set(v.ahead),
    signed = new Set<number>();
  if (v.id >= 0) pool.add(v.id);
  for (const s of v.sales) if (s.winner) signed.add(s.id);
  if (v.round < LAST_ROUND)
    for (const s of v.sales) if (!s.winner && !signed.has(s.id)) pool.add(s.id);

  let cash = 0,
    places = 0;
  const levels = [...pool].map((id) => scouts[id]!.ability);
  for (const seat of [v.me, ...v.others]) {
    const open = MAX_SQUAD - seat.ids.length;
    if (open > 0) {
      cash += seat.cash;
      places += open;
    }
    for (const id of seat.ids) levels.push(scouts[id]!.ability);
  }
  levels.sort((a, b) => b - a);
  const at = (n: number) => levels[Math.min(levels.length - 1, n * teamIds.length)] ?? 0,
    starter = at(11),
    reserve = at(SQUAD);
  /** Squad points above the player who would fill the place instead. */
  const gain = (id: number) => {
    const q = scouts[id]!.ability;
    return STARTER * Math.max(0, q - starter) + RESERVE * Math.max(0, Math.min(q, starter) - reserve);
  };
  let gains = 0,
    floor = 0;
  for (const id of [...pool].sort((a, b) => gain(b) - gain(a) || a - b).slice(0, places)) {
    gains += gain(id);
    floor += players[id]!.base;
  }
  const point = Math.max(0, cash - floor) / Math.max(1e-6, gains);
  // Nobody can be sold for more than the richest club could pay and still fill its squad. Taken from
  // the purses: the legal limit is zero between lots, when clubs choose their nominations.
  const richest = Math.max(
    0,
    ...[v.me, ...v.others]
      .filter((seat) => seat.ids.length < MAX_SQUAD)
      .map((seat) => seat.cash - CHEAPEST * Math.max(0, MIN_SQUAD - 1 - seat.ids.length)),
  );
  return {
    point,
    expect: (id) =>
      Math.max(players[id]!.base, Math.round(Math.min(richest, players[id]!.base + point * gain(id)))),
  };
}

/** Settings of `clearing`, chosen on the tuning seeds. */
export const forecasting = {
  /** How far money may lose value against the start of the auction before a forecast ignores it. */
  easiest: 3,
  /** Share of the ability a club has no place for that it will not pay for. */
  unused: 0.25,
};
/**
 * The same idea with two faults of `economy` put right. Late in an auction it divided a rich club's
 * money by the tiny gains that were left, and then called the richest purse the price of ordinary
 * players. But a club does not pay for an improvement its own squad does not get, and a price stops
 * at what the second most eager club would pay. So each club is asked in turn, from public facts
 * only: squad, purse and overseas places.
 */
export function clearing(v: View, scouts: Scouts, version?: Version): Economy {
  const { overlap } = lineupOf(version),
    next = usesPlaced(version);
  const pool = new Set(v.ahead),
    signed = new Set<number>(),
    price = new Map<number, number>();
  if (v.id >= 0) pool.add(v.id);
  for (const s of v.sales)
    if (s.winner) {
      signed.add(s.id);
      price.set(s.id, s.price);
    }
  if (v.round < LAST_ROUND)
    for (const s of v.sales) if (!s.winner && !signed.has(s.id)) pool.add(s.id);

  const seats = [v.me, ...v.others].sort((a, b) => teamIds.indexOf(a.club) - teamIds.indexOf(b.club)),
    able = (id: number) => scouts[id]!.ability,
    levels = [...pool, ...seats.flatMap((s) => s.ids)].map(able).sort((a, b) => b - a),
    at = (list: number[], n: number) => list[Math.min(list.length - 1, n)] ?? 0,
    starter = at(levels, 11 * teamIds.length),
    reserve = at(levels, SQUAD * teamIds.length);
  const above = (q: number, first: number, bench: number, cover = q) =>
    STARTER * Math.max(0, q - first) + RESERVE * Math.max(0, Math.min(cover, first) - bench);
  // What each club's own eleventh and eighteenth names set as the bar, never below the room's.
  const buying = seats.filter((s) => s.ids.length < MAX_SQUAD).map((s) => {
    const own = s.ids.map(able).sort((a, b) => b - a);
    return {
      purse: s.cash - CHEAPEST * Math.max(0, MIN_SQUAD - 1 - s.ids.length),
      full: s.foreign >= MAX_FOREIGN,
      first: Math.max(starter, own.length >= 11 ? own[10]! : 0),
      bench: Math.max(reserve, own.length >= SQUAD ? own[SQUAD - 1]! : 0),
      lost: overlap(s.ids),
    };
  });
  /**
   * Squad points a club gains from a player, counting what it has no place for only in part. In NEXT he
   * adds to the eleven only what his free places allow, and to the bench all he can do.
   */
  const gain = (b: (typeof buying)[number], id: number) =>
    b.full && players[id]!.foreign ? 0
    : next ? above(able(id) - b.lost[id]!, b.first, b.bench, able(id))
    : above(able(id) - forecasting.unused * b.lost[id]!, b.first, b.bench);
  // Money chases the gains that somebody has to be outbid for: those of the second most eager club.
  const wanted = [...pool].map((id) => {
    let top = 0,
      second = 0;
    for (const b of buying) {
      const x = gain(b, id);
      if (x > top) [top, second] = [x, top];
      else if (x > second) second = x;
    }
    return { gain: second, base: players[id]!.base };
  });
  /** Lakhs per squad point when this much money is shared out over the best of these names. */
  const share = (cash: number, places: number, names: { gain: number; base: number }[]) => {
    let gains = 0,
      floor = 0;
    for (const x of names.sort((a, b) => b.gain - a.gain || a.base - b.base).slice(0, places)) {
      gains += x.gain;
      floor += x.base;
    }
    return Math.max(0, cash - floor) / Math.max(1e-6, gains);
  };
  const open = seats.reduce((n, s) => n + MAX_SQUAD - s.ids.length, 0),
    cash = seats.reduce((n, s) => n + (s.ids.length < MAX_SQUAD ? s.cash : 0), 0),
    spent = [...price.values()].reduce((a, b) => a + b, 0),
    opening = share(
      seats.reduce((n, s) => n + s.cash, 0) + spent,
      open + signed.size,
      [...pool, ...signed].map((id) => ({ gain: above(able(id), starter, reserve), base: players[id]!.base })),
    ),
    point = Math.min(share(cash, open, wanted), forecasting.easiest * opening);
  return {
    point,
    expect: (id) => {
      const base = players[id]!.base;
      let top = 0,
        second = 0;
      for (const b of buying) {
        const most = Math.min(b.purse, base + point * gain(b, id));
        if (most > top) [top, second] = [most, top];
        else if (most > second) second = most;
      }
      return Math.max(base, Math.round(second));
    },
  };
}
