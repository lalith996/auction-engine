// The two files an auction can leave behind.
//
//   ledger      public facts, for anybody: rules, versions, squads and sales.
//   diagnosis   for developers, and only when nobody can profit from it any more: every desk's
//               position on every lot and every bid and pass, with the reasons.
//
// The diagnosis is not stored while people play. An auction is fully determined by its seed, its
// settings and what the people in it did, so it is played again and written down on the way. If the
// second auction differs from the first in a single sale, the file says so.
import { advanceClock, act, ask, create, estimate, type Engine, type Game } from '../engine';
import { franchises, megaPurse, players, teamIds, type Club } from '../pool';
import type { Proposal, Stand } from './core';
import { nextTuning, priorTuning, tuning } from './valuation';
import { usesPlaced, V3 } from './core';
import { distribution, explain, listeners } from './index';
import { describe } from './profiles';
import { lineupOf } from './lineup';
import { placed2027, ratings2027, ratingsOf } from '../scouts';
import type { Breakdown } from './valuation';

export const FORMAT = 3;
/** What the forecast in a sale means. Exports without a format number called it `value` and nothing more. */
const VALUE =
  'Public forecast of the selling price in lakhs when the hammer fell. Not a rating of the player and not what any club was prepared to pay.';
/** Which files the desks worked from. Change with the files. */
export const DATA = {
  [V3]: { players: 'season2027', ratings: 'placed2027 (v2.3 scoring, v3 recruitment)' },
  'local-v2.3': { players: 'season2027', ratings: 'placed2027 (ball by ball to 2026-12-15, against spare players of the same place)' },
  'local-v2.2': { players: 'season2027', ratings: 'ratings2027 (ball by ball to 2026-12-15)' },
  'local-v2.1': { players: 'season2027', ratings: 'classic (price tags, season totals, leaderboards)' },
  legacy: { players: 'season2027', ratings: 'classic (price tags, season totals, leaderboards)' },
} as const;

/** Short fingerprint of a table, so that two exports can be compared. Not for security. */
export function fingerprint(x: unknown) {
  let a = 0xdeadbeef,
    b = 0x41c6ce57;
  for (const c of JSON.stringify(x)) {
    const n = c.charCodeAt(0);
    a = Math.imul(a ^ n, 2654435761);
    b = Math.imul(b ^ n, 1597334677);
  }
  return [a, b].map((n) => (n >>> 0).toString(16).padStart(8, '0')).join('');
}
/** What the less obvious figures of a diagnosis are. */
const FIELDS = {
  steps: 'Every command a person gave: [sales so far, phase, bids, passes, milliseconds left on the call, club, command].',
  controls: 'Those of the steps that changed who bids or how fast: auto hands the club to its staff, finish lets the lot or the rest run, pause and next move the clock.',
  forecast: 'Public price forecast when the hammer fell. positions.market is what one club expected before the first bid.',
  'positions.value': 'Strategic maximum: the price at which signing him and losing him leave the club equally strong.',
  'positions.cap': 'Ordinary maximum: value after the limits. why.limit names the limit that decided.',
  'positions.safe': 'Most it can spend and still finish the squad it needs.',
  'positions.legal, planned': 'Money kept back for a legal squad and for the rest of a competitive eleven.',
  'positions.needs': 'Places its eleven still misses: batters, keepers, all-rounders, pacers, spinners.',
  'positions.options, replace': 'Best alternatives still to come (affordable, as good, cheaper; -1 for none) and the chance that one as good can be signed.',
  'why.signed, missed': 'Squad it expects to finish with if it signs him at the price expected, and if it does not.',
  'why.instead, insteadPrices': 'Whom it would sign with the money instead, and what they should cost.',
  'why.crore, place': 'What one more crore and the place in the squad are worth to it, in squad points.',
  'why.idleSigned, idleMissed': 'Money its plan leaves over. Under the rules it is worth nothing at the end.',
  'why.sideGain': 'Batting and bowling runs gained across the squad before selecting a legal eleven.',
  moves: 'Executed desk bids and passes. ask is the price to be met, left the milliseconds on the call, think the milliseconds it took.',
} as const;
const CONTROLS = ['auto', 'finish', 'pause', 'next'];

export function ledger(g: Game) {
  return {
    format: FORMAT,
    game: 'Auction 27 Arena',
    engine: g.policy ?? 'legacy',
    difficulty: g.style ?? 'original',
    data: DATA[g.policy ?? 'legacy'],
    mode: g.mode,
    finished: g.phase === 'end',
    clubsRunByPeople: g.humans,
    rules: { squad: [18, 25], overseas: 8, overseasInEleven: 4, purse: g.mode === 'mega' ? megaPurse : 'by club' },
    meaning: { money: 'lakhs of rupees', value: VALUE },
    start: Object.fromEntries(
      teamIds.map((t) => [t, { cash: g.mode === 'mega' ? megaPurse : franchises[t].purse, ids: g.teams[t].held }]),
    ),
    teams: g.teams,
    players: players.map((p) => p.name),
    sales: g.sold,
  };
}

type Position = Stand & { why: Breakdown | null; transition?: { from: string; to: string; reason: string } };
type Lot = {
  lot: number;
  round: number;
  id: number;
  name: string;
  base: number;
  winner: Club | null;
  price: number;
  distribution?: ReturnType<typeof distribution>;
  forecast: number;
  /** Where every club stood, bidders or not. */
  positions: Partial<Record<Club, Position>>;
  /** Cash, names and overseas names of each club before the sale. */
  clubs: Record<Club, [number, number, number]>;
  moves: (Omit<Proposal, 'reply'> & { ask: number; leader: Club | null; left: number; reply: number | null })[];
};
export type Diagnosis = ReturnType<typeof diagnose>;

/** The auction played again as far as it got. `ready` gets the new one before anything happens in it. */
export function replay(e: Pick<Engine, 'g' | 'desks' | 'log' | 'seed'>, ready: (again: Engine) => void = () => {}) {
  const d = e.desks!,
    again = create(e.g.mode, e.g.humans, e.seed, !!e.g.breaks, {
      realism: d.realism, flags: d.flags, version: d.version, legacy: d.legacy,
      ...(d.prior && { prior: d.prior }), ...(d.own && { own: d.own }), ...(d.as && { as: d.as }),
    }),
    g = again.g,
    log = e.log ?? [];
  ready(again);
  const step = (most = Infinity) =>
    advanceClock(again, Math.max(0.001, Math.min(g.remaining, again.botIn, most)));
  // Every step ends in an event, and no auction has this many.
  let left = 2_000_000;
  for (const [sales, phase, bids, passes, remaining, club, command] of log) {
    const there = () =>
      g.sold.length === sales && g.phase === phase && g.bids.length === bids && g.passed.length === passes;
    while (g.phase !== 'end' && left-- > 0 && !(there() && g.remaining - remaining < 0.002)) step(there() ? g.remaining - remaining : Infinity);
    if (!there() || !act(again, club, command, e.g.humans.length === 1)) break;
  }
  while (g.phase !== 'end' && g.sold.length < e.g.sold.length && left-- > 0) step();
  while (e.g.phase === 'end' && g.phase !== 'end' && left-- > 0) step();
  return again;
}
export const sameSales = (a: Game, b: Game) =>
  a.sold.length === b.sold.length &&
  a.sold.every((s, i) => s.id === b.sold[i]!.id && s.winner === b.sold[i]!.winner && s.price === b.sold[i]!.price);

/** Null while people are still bidding, and for auctions whose engine kept no log. */
export function diagnose(e: Engine | null) {
  const d = e?.desks;
  if (!e || !d || !e.log || e.g.phase !== 'end') return null;
  const lots: Lot[] = [];
  const priorState = new Map<Club, string>();
  let moves: Lot['moves'] = [];
  const again = replay(e, (x) =>
    listeners.set(x, {
      move: (p) =>
        moves.push({
          ...p, reply: p.reply < 0 ? null : p.reply, ask: ask(x.g), leader: x.g.leader, left: Math.round(x.g.remaining),
        }),
      // Every lot closes here, also the ones nobody bid for and those sold while the staff bid.
      close: () => {
        const g = x.g,
          id = g.queue[0]!,
          base = players[id]!.base,
          positions: Lot['positions'] = {};
        for (const t of teamIds) {
          const s = x.desks!.desk[t].stand;
          if (!s || s.lot !== g.sold.length || s.id !== id) continue;
          // Also for clubs that never came near a bid: why nobody wanted a player is a question too.
          const why = round(explain(x, t)), from = priorState.get(t), to = s.strategyState;
          const position: Position = { ...s, why };
          if (to) {
            if (from && from !== to)
              position.transition = { from, to, reason: why?.strategy?.trigger ?? to };
            priorState.set(t, to);
          }
          positions[t] = position;
        }
        lots.push({
          lot: g.sold.length, round: g.round, id, name: players[id]!.name, base,
          ...(g.policy === V3 && { distribution: distribution(g) }),
          winner: g.leader, price: g.price, forecast: Math.round(estimate(g, id)), positions, moves,
          clubs: Object.fromEntries(
            teamIds.map((t) => {
              const { cash, ids } = g.teams[t];
              return [t, [cash, ids.length, ids.filter((i) => players[i]!.foreign).length]];
            }),
          ) as Lot['clubs'],
        });
        moves = [];
      },
    }),
  );
  return {
    ...ledger(e.g),
    kind: 'diagnosis',
    seed: e.seed,
    flags: d.flags,
    settings: d.version === 'local-v2.1' ? priorTuning : usesPlaced(d.version) ? nextTuning : tuning,
    build: process.env.NEXT_PUBLIC_BUILD ?? 'development',
    fields: d.version === V3 ? { ...FIELDS,
      distribution: 'Opening public probabilities and conditional sale prices in lakh. The forecast is p50.',
      'positions.market': 'Private cost assumption for portfolio planning, separate from the opening sale prediction.',
      'why.strategy': 'XI and bench deltas in additive ability units, department costs in role order. Unknown leadership is null.',
    } : FIELDS,
    fingerprints: { players: fingerprint(players), ratings: fingerprint(usesPlaced(e.g.policy) ? placed2027 : ratings2027) },
    steps: e.log,
    controls: e.log.filter((s) => CONTROLS.includes(s[6].type)),
    /** Whether playing the auction again gave exactly the same sales. If not, do not trust `lots`. */
    exact: sameSales(e.g, again.g),
    /** What every desk starts from, the same for all: the public ratings, by role as far as the data go. */
    ratings: Object.fromEntries(players.map((p) => [p.name, roleSheet(e.g.policy, p.id)])),
    desks: Object.fromEntries(
      teamIds.map((t) => [t, { philosophy: describe(d.desk[t].philosophy), temper: describe(d.desk[t].temper) }]),
    ),
    lots,
  };
}
const two = (x: number) => Math.round(100 * x) / 100;
/** One player's roles as runs added per game, with the evidence behind them. Null where nothing is on record. */
function roleSheet(version: Game['policy'], id: number) {
  const s = ratingsOf({ policy: version })[id]!,
    k = lineupOf(version).skills[id]!,
    r = (usesPlaced(version) ? placed2027 : ratings2027)[players[id]!.name];
  return {
    ability: two(s.ability),
    // 1 is a long IPL record, 0.1 none at all.
    trust: r ? r.trust : null,
    batting: { opener: two(k.bat[0]!), three: two(k.bat[1]!), middle: two(k.bat[2]!), finisher: two(k.bat[3]!) },
    bowling: { runs: two(k.bowl * k.balls), balls: two(k.balls) },
    /** Powerplay, middle and death overs. Batting: balls, runs, outs, boundaries. Bowling: balls, runs, wickets. */
    record: r ? { batting: r.batting, bowling: r.bowling } : null,
  };
}
const round = (b: Breakdown | null): Breakdown | null =>
  b && (Object.fromEntries(Object.entries(b).map(([k, v]) => [k, typeof v === 'number' ? Math.round(v * 100) / 100 : v])) as Breakdown);
