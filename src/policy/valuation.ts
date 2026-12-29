// What one player is worth to one club, kept in separate parts so that nothing is counted twice:
//   cricket   ability alone, out of 100
//   market    what the room should pay
//   value     break-even price: signing and losing leave the club equally strong
//   legal     money that must stay for a legal squad
//   planned   money that must stay for a competitive one
//   cap       the ordinary maximum, never above what those reserves allow
import { players, roles, count } from '../pool';
import { clamp } from '../evidence';
import { bestXI, xiMinimum, type Scouts } from '../committee';
import { homeFit } from '../home';
import { strategy, interpretation } from './strategy';
import { usesPlaced, V3, type Book, type Economy, type Flags, type Mood, type Stand, type Taste, type Version, type View } from './core';
import { complete, ordinaryCeiling, safeSpend, shelve, MAX_SQUAD, MIN_SQUAD } from './budget';
import { breakEven, fieldOf, outlook, withPlayer, squadMost } from './horizon';
import { alternatives, elevenCost, evenLevel, rank } from './plan';
import type { Lineup } from './lineup';
import { lean } from './profiles';
import { urgencyOf } from './mood';
import type { Traits } from './profiles';

/** Settings chosen on the tuning seeds. See docs/arena/BENCHMARKS.md. */
export const tuning = {
  /** How far one signing may lower the level of the rest of the eleven. */
  slip: 0.06,
  /** How strongly philosophy colours quality, in ability. */
  taste: 0.03,
  /** Money never becomes cheaper than this share of its opening price. */
  spare: 0.05,
  /** Nobody pays more than this multiple of the expected price. */
  most: 3,
  /**
   * Most of its opening purse a club puts into one player, unless he is needed for a legal squad.
   * At 75% the capped club lost no squad strength and gained bench; at 60% and below it got worse.
   */
  share: 0.75,
  /**
   * What players still to come should cost in the opening round of a mega auction, against today's
   * forecast. Clubs that lose out keep their money, and it returns as higher prices in the later
   * rounds; planning without that let anybody who simply bought early finish near the top. In mini
   * auctions late prices fall and a correction changed nothing, so there is none.
   */
  later: 1.3,
  /** Share of the ability a squad has no place for that is left out. The rest covers injuries. */
  unused: 0.25,
};
/** The settings of `local-v2.1`, for auctions that began with it. */
export const priorTuning: typeof tuning = { ...tuning, spare: 0.25, most: 2, later: 1.1, unused: 0 };
/**
 * The settings of `local-v2.3`. Money left over buys nothing under the rules, so it has no value of
 * its own; what holds a price down is what else the money could buy. And no fixed share of the purse
 * stands in the way: 75% of the second purse had become the price of anybody scarce.
 */
export const nextTuning: typeof tuning = { ...tuning, spare: 0, share: 1 };
export type Memory = {
  /** Price of money in the first plan, in squad points per lakh. */
  opening: number;
  targets: number[];
};
export type Kit = { book: Book; taste: Taste; traits: Traits; mood: Mood; flags: Flags; scouts: Scouts; set: typeof tuning; version: Version; lineup: Lineup };

/** Ability as this club sees it: its own scouting, its pitch and its taste. */
const qualities = new WeakMap<Book, { taste: Taste; on: boolean; list: Float64Array }>();
function qualityOf(v: View, kit: Kit) {
  const hit = qualities.get(kit.book);
  if (hit && hit.taste === kit.taste && hit.on === kit.flags.philosophy) return hit.list;
  const list = new Float64Array(players.length);
  for (const p of players) {
    const i = p.id;
    list[i] =
      kit.book.ability[i] * (1 - 0.05 * kit.book.risk[i]) +
      0.15 * (kit.book.promise[i] - kit.book.ability[i]) +
      (kit.version === V3 && kit.flags.interpretation !== false && kit.flags.philosophy ? interpretation(kit, i) : 0) +
      0.6 * (homeFit[v.club][i]! - 1) +
      (kit.flags.philosophy
        ? kit.set.taste * kit.taste.player[i] +
          0.04 * (kit.taste.roles[roles.indexOf(p.role)] - 1)
        : 0);
  }
  qualities.set(kit.book, { taste: kit.taste, on: kit.flags.philosophy, list });
  return list;
}
/**
 * The same, less part of what this squad could not use, for a player whose place is taken by
 * somebody better. Leaving all of it out made every reserve look alike, and clubs kept their money.
 */
const fitted = new WeakMap<Book, { squad: string; list: Float64Array }>();
function fittedOf(v: View, kit: Kit) {
  const list = qualityOf(v, kit);
  if (!kit.flags.lineup) return list;
  const squad = v.me.ids.join(),
    hit = fitted.get(kit.book);
  if (hit?.squad === squad) return hit.list;
  const lost = kit.lineup.overlap(v.me.ids),
    mine = new Set(v.me.ids),
    // From NEXT on all of it goes: what he is worth as cover is judged apart, by `coverOf`.
    share = usesPlaced(kit.version) ? 1 : kit.set.unused,
    out = list.map((q, i) => (mine.has(i) ? q : q - share * lost[i]!));
  fitted.set(kit.book, { squad, list: out });
  return out;
}
/** What a player is worth on the bench, where his places being taken does not matter. Only in NEXT. */
const coverOf = (v: View, kit: Kit) => (usesPlaced(kit.version) ? qualityOf(v, kit) : undefined);
const prices = new Float64Array(players.length);
/** What this club expects to pay for a player: the room's price, seen through its own eyes. */
function reader(v: View, kit: Kit, eco: Economy) {
  const room = kit.flags.market ? eco.expect : (i: number) => v.worth(i);
  return (i: number) => Math.max(players[i].base, room(i) * kit.book.price[i]);
}

/**
 * Reserve prices are a best case: other clubs want the last players of a role too. For every place
 * the eleven still misses, keep the difference between the reserve and what they should sell for.
 */
function scramble(v: View, id: number, needs: number[]) {
  let extra = 0;
  needs.forEach((need, r) => {
    const short = need - Number(roles.indexOf(players[id].role) === r);
    if (short <= 0) return;
    const over = v.ahead
      .filter((i) => players[i].role === roles[r])
      .sort((a, b) => prices[a] - prices[b])
      .slice(0, short + 1)
      .map((i) => prices[i] - players[i].base);
    extra += short * Math.max(0, ...over, 0.5 * CHEAP);
  });
  return Math.ceil(extra);
}
const sum = (list: number[]) => list.reduce((a, b) => a + b, 0);
const CHEAP = 100,
  /** With this few names of a role still to come, a club without a reserve there takes a cheap one. */
  COVER = 4;
/** How a maximum came about, for the developer export. Abilities are out of 100, squads in points. */
export type Breakdown = {
  strategy?: ReturnType<typeof strategy>['detail'];
  interpretation?: number;
  /** The public rating, this club's own reading of it, and what the pitch, taste and squad change. */
  rating: number;
  scouted: number;
  growth: number;
  doubt: number;
  pitch: number;
  taste: number;
  /** Ability his places in this squad leave unused, and the part of it that is taken off. */
  unused: number;
  overlap: number;
  /** Runs per game the present side gains by adding him. */
  sideGain: number;
  /**
   * Squad the club expects to finish with if it signs him, at the expected price or its own maximum
   * if that is lower, and if it does not. Null when the money left could not finish a legal squad.
   */
  signed: number | null;
  missed: number;
  /** One crore kept back, in squad points. */
  crore: number;
  /** Whom it would sign instead, best first, with what they should cost. */
  instead: number[];
  insteadPrices: number[];
  /** What the place in the squad he would take is worth to this club, in squad points. */
  place: number;
  /** Money its plan leaves over, with him and without him. Worth nothing at the end of the auction. */
  idleSigned: number;
  idleMissed: number;
  /** Before the limits, though never above the whole purse; and the limit that decided. */
  breakEven: number;
  limit: 'worth' | 'price' | 'purse' | 'reserve' | 'squad' | 'finish';
};
/** Prepares a club's position on the player being sold. Runs once per lot. */
export function prepare(
  v: View, kit: Kit, eco: Economy, memory: Memory, tell?: (b: Breakdown) => void,
): Omit<Stand, 'wanted' | 'attached'> {
  const { flags, traits, mood, book } = kit,
    id = v.id,
    me = v.me,
    p = players[id],
    r0 = roles.indexOf(p.role),
    quality = fittedOf(v, kit),
    asCover = coverOf(v, kit),
    { overlap, sideRuns } = kit.lineup;
  const read = reader(v, kit, eco);
  for (const i of v.ahead) prices[i] = read(i) * (v.mode === 'mega' && v.round === 0 ? kit.set.later : 1);
  const market = (prices[id] = read(id));

  const shelf = shelve(v.ahead),
    after = complete([...me.ids, id], shelf, id),
    without = complete([...me.ids], shelf, id);
  // Mega clubs aim for 22 names. A club too poor for that still spends what it has on names at the
  // lowest price: that is what the money was kept for.
  const mega =
    v.mode === 'mega' ? Math.min(30 * Math.max(0, 22 - me.ids.length), Math.max(0, me.cash - 30)) : 0;
  const needs = roles.map((role, k) =>
    Math.max(0, xiMinimum[k] - count([...me.ids], (x) => x.role === role)),
  );

  // One injury in a role without a reserve could leave no legal eleven. So for every such role with
  // somebody affordable still to come, keep a place in the squad and the price of the cheapest.
  const bare = (k: number) => count([...me.ids], (x) => x.role === roles[k]) <= xiMinimum[k],
    cover = roles.flatMap((role, k) => {
      if (role === p.role || !bare(k)) return [];
      const least = Math.min(...v.ahead.filter((i) => players[i].role === role).map((i) => players[i].base));
      return least <= me.cash ? [least] : [];
    });

  const legal = flags.budget
    ? Math.max((after?.cost ?? 0) + scramble(v, id, needs), mega, sum(cover))
    : 0;

  // Money the rest of a competitive eleven needs.
  let planned = 0;
  if (flags.quality && me.legal > 0) {
    const bench = 30 * Math.max(0, MIN_SQUAD - 1 - me.ids.length - 11 + Math.min(11, me.ids.length)),
      level = evenLevel(me.ids, v.ahead, quality, prices, me.cash - bench);
    planned = elevenCost([...me.ids, id], v.ahead, quality, prices, level - kit.set.slip) + bench;
    // A club already below par has nothing left to protect but its legal squad.
    if (planned > me.cash) planned = 0;
  }
  let safe = safeSpend(me.legal, me.cash, legal, planned);

  const field = fieldOf(me.ids, v.ahead, quality, prices, me.cash, asCover);
  // Money's opening price sets a floor for the rest of the auction, this lot included.
  if (!memory.opening) memory.opening = outlook(field, me.cash, 2e-5).rate;
  const floor = Math.max(2e-5, kit.set.spare * memory.opening),
    lost = outlook(field, me.cash, floor);
  const plan = flags.planning
    ? rank(field, lost, quality, prices)
    : lost.buys;
  let value: number;
  // Never sign somebody who would leave too few places for the roles still missing.
  const blocks = !after && !!without;
  const crowded = count([...me.ids], (x) => x.role === p.role) >= squadMost[roles.indexOf(p.role)];
  const held = !bare(roles.indexOf(p.role)) && MAX_SQUAD - me.ids.length <= cover.length;
  if (me.legal <= 0 || blocks || crowded || held) value = 0;
  else if (flags.horizon) value = breakEven(withPlayer(field, id, quality[id], asCover?.[id]), lost, me.cash, floor, kit.version === V3);
  else {
    // Without the long view: the public price, moved by how much the player improves the squad.
    const appraise = (i: number) => {
      const same = me.ids.filter((x) => players[x].role === players[i].role),
        weakest = same.length > xiMinimum[roles.indexOf(players[i].role)] + 1
          ? Math.min(...same.map((x) => quality[x]))
          : 0.35;
      return prices[i] * clamp(0.75 + 1.6 * (quality[i] - weakest), 0.3, 1.5);
    };
    value = appraise(id);
  }
  const urgency = flags.mood ? urgencyOf(mood, traits) : 0,
    tilt = lean(flags.philosophy ? kit.taste.player[id] : 0, urgency);
  const plain = value;
  const opening = me.cash + v.sales.reduce((n, x) => n + (x.winner === v.club ? x.price : 0), 0);
  value = Math.min(value * (1 + tilt), kit.set.most * market, kit.set.share * opening);
  const recommendation = kit.version === V3 && flags.strategy !== false
    ? strategy({ v, kit, eco, prices, quality, cover: asCover ?? quality, lost, floor, safe, value,
        market, legalReserve: legal, planned, details: !!tell })
    : undefined;
  if (recommendation) value = recommendation.limit;
  const short = me.ids.length < MIN_SQUAD || needs.some(Boolean) || !bestXI([...me.ids], kit.scouts),
    // Clubs that still need this role compete for the few players left in it.
    r = roles.indexOf(p.role),
    left = v.ahead.filter((i) => players[i].role === p.role && players[i].base <= me.cash).length,
    rivals = v.others.filter(
      (s) => count([...s.ids], (x) => x.role === p.role) < xiMinimum[r] && s.legal >= p.base,
    ).length,
    // The legal minimum may be out of reach without this player.
    emergency =
      me.legal >= p.base && short && !!after && (!without || (needs[r] > 0 && (v.round >= 2 || left <= 2 * (needs[r] + rivals)))),
    completing =
      !crowded && !!after && p.base <= 30 && value < p.base * 2 && me.legal >= p.base &&
      // Any cheap name once the squad is late and short, or while this role has no reserve; earlier
      // only if few of the role are left.
      ((v.round >= 1 && (short || bare(r))) || (bare(r) && left <= COVER));
  let cap = ordinaryCeiling(safe, value);
  if (emergency || completing) {
    // Finishing the squad outranks the wider reserves, though never the cost of the other places.
    const free = Math.max(0, Math.min(me.legal, me.cash - (flags.budget ? after!.cost : 0)));
    // Everything goes only on the last way to a legal squad. With others of the role still to come,
    // the usual limit on overpaying holds.
    const last = !without || left < needs[r];
    cap = Math.max(cap, Math.min(free, !emergency ? p.base : last ? free : Math.round(kit.set.most * market)));
    safe = Math.max(safe, cap);
  }
  const { options, replace } = alternatives(v, quality, prices, cap, safe);
  if (tell) {
    const won = withPlayer(field, id, quality[id], asCover?.[id]),
      // At the price expected, or at this club's own maximum where that is lower.
      paid = Math.max(p.base, Math.min(market, cap, value)),
      win = outlook(won, Math.max(0, me.cash - paid), floor),
      instead = plan.filter((i) => !win.buys.includes(i)).slice(0, 3),
      r = kit.scouts[id]!.ability,
      lost100 = 100 * (overlap(me.ids)[id] ?? 0),
      starters = me.ids.length ? sideRuns(me.ids) : 0,
      raised = value !== ordinaryCeiling(safe, value) && cap > value;
    const detail = recommendation?.detail;
    if (detail && (emergency || completing)) {
      detail.state = emergency ? 'EMERGENCY_COMPLETION' : 'SQUAD_COMPLETION';
      detail.trigger = emergency ? 'Few ways remain to finish a legal squad.' : 'A minimum-price signing would fill a gap.';
      detail.explanation = detail.trigger;
      detail.committee.strategist.state = detail.state;
      detail.committee.finance.safe = safe;
    }
    tell({
      ...(recommendation && { strategy: recommendation.detail,
        interpretation: flags.interpretation !== false && flags.philosophy ? 100 * interpretation(kit, id) : 0 }),
      rating: 100 * r,
      scouted: 100 * (book.ability[id] - r),
      growth: 15 * (book.promise[id] - book.ability[id]),
      doubt: -5 * book.ability[id] * book.risk[id],
      pitch: 60 * (homeFit[v.club][id]! - 1),
      taste: flags.philosophy
        ? 100 * (kit.set.taste * kit.taste.player[id] + 0.04 * (kit.taste.roles[r0] - 1))
        : 0,
      unused: lost100,
      overlap: flags.lineup ? -(usesPlaced(kit.version) ? 1 : kit.set.unused) * lost100 : 0,
      sideGain: sideRuns([...me.ids, id]) - starters,
      signed: win.value < 0 ? null : win.value,
      missed: lost.value,
      crore: 100 * lost.rate,
      instead,
      insteadPrices: instead.map((i) => Math.round(prices[i]!)),
      // Somebody of no use in his place shows what the place itself could have held.
      place: Math.max(0, lost.value - outlook(withPlayer(field, id, 0, 0), me.cash, floor).value),
      idleSigned: Math.max(0, me.cash - paid - win.cost),
      idleMissed: Math.max(0, me.cash - lost.cost),
      breakEven: Math.round(Math.min(plain, me.cash)),
      limit:
        (emergency || completing) && raised ? 'finish'
        : me.legal <= 0 || blocks || crowded || held ? 'squad'
        : cap < Math.floor(value) ? 'reserve'
        : value >= kit.set.share * opening - 1 ? 'purse'
        : value >= kit.set.most * market - 1 ? 'price'
        : 'worth',
    });
  }
  const at = plan.indexOf(id);
  memory.targets = plan.slice(0, 5);
  return {
    ...(recommendation && { strategyState: emergency ? 'EMERGENCY_COMPLETION'
      : completing ? 'SQUAD_COMPLETION' : recommendation.state }),
    lot: v.lot,
    id,
    cricket: Math.round(100 * clamp(quality[id])),
    market: Math.round(market),
    value: Math.round(value),
    legal,
    planned: Math.round(planned),
    safe,
    cap,
    priority: clamp(0.5 + (value / Math.max(1, market) - 1) * (1 - 0.4 * replace) + (at >= 0 ? 0.1 : 0)),
    emergency,
    completing,
    options,
    replace,
    risk: book.risk[id],
    needs,
  };
}

/** The players a club would sign from those still to come, with one fallback for each. */
export function forecastSquad(v: View, kit: Kit, eco: Economy, memory: Memory): number[] {
  const quality = fittedOf(v, kit),
    cover = coverOf(v, kit),
    wanted: number[] = [];
  const read = reader(v, kit, eco);
  for (const i of v.ahead) prices[i] = read(i);
  const floor = Math.max(2e-5, kit.set.spare * memory.opening);
  let left = v.ahead;
  for (let turn = 0; turn < 2; turn++) {
    const plan = outlook(fieldOf(v.me.ids, left, quality, prices, v.me.cash, cover), v.me.cash, floor);
    wanted.push(...plan.buys);
    left = left.filter((i) => !plan.buys.includes(i));
  }
  return wanted;
}
