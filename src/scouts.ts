// One dated scouting estimate per player, shared by every desk. There are three tables, and an auction
// keeps the one it began with (`ratingsOf`):
//   scouts    the first ratings: price tags, three-season totals and a floor for season leaders
//   measured  runs per game above a fringe IPL player, from ball-by-ball data
//   placed    the same data against a spare player of the same batting place, and at its true scale
import { usesPlaced } from './policy/core';
import { players, stats, roles } from './pool';
import { clamp, project, type Evidence } from './evidence';
import phases from './phases.json';
import ages from './ages2027.json';
import domestic from './domestic.json';
import availability from './availability.json';
import ratings from './ratings2027.json';
import placedRatings from './placed2027.json';

export { clamp };
const reports: Record<string, { fraction: number; source: string; asOf: string }> = availability;
export const scouts = players.map((p) => {
  const s = project(
    (phases as Record<string, Evidence>)[p.name],
    roles.indexOf(p.role),
    stats[p.id].strength,
    (ages as Record<string, number>)[p.name],
  );
  // Sparse tournament summaries never substitute for phase-level deliveries.
  const notes = (domestic as Record<string, (string | number)[][]>)[p.name] ?? [];
  let support = 0;
  for (const [source, games, runs, wickets, sr] of notes) {
    const weight = source === 'VHT' || source === 'U19' ? 0.35 : 1;
    const rate = Math.max(Number(runs) / Number(games) / 35, Number(wickets) / Number(games) / 1.5);
    support +=
      ((weight * Number(games)) / (Number(games) + 6)) *
      clamp((rate - 1) * 0.6 + Math.max(0, Number(sr) - 145) / 110);
  }
  s.potential = clamp(s.potential + 0.09 * support);
  s.sources = [...s.sources, ...notes.map((n) => String(n[0]))];
  const report = reports[p.name];
  const available =
    report &&
    report.asOf < '2026-12-16' &&
    /^https:\/\//.test(report.source) &&
    Number.isFinite(report.fraction)
      ? clamp(report.fraction)
      : undefined;
  return { ...s, support, available, risk: 1 - (1 - s.risk) * (available ?? 1) };
});

export type Scout = (typeof scouts)[number] & { /** Expected runs per game above a fringe IPL player. */ runs?: number };
export type Scouts = readonly Scout[];

/**
 * What scripts/player-ratings.py writes for a player it could find in the ball-by-ball data. This is
 * the seam for a separate player-intelligence project: any source that fills these fields will do.
 */
export type Rating = {
  /** Expected runs per game above a fringe IPL player: demonstrated performance. */
  total: number;
  /** The same before unproven records are discounted: projected talent. */
  raw: number;
  /** How far the record is trusted, from 0.1 for nobody seen in the IPL towards 1. */
  trust: number;
  /** Runs per game, runs per ball and balls per game, batting and bowling. */
  bat: number[];
  bowl: number[];
  /** Balls faced as opener, at 3, at 4 or 5, at 6 or 7, and lower. */
  slot: number[];
  /** Powerplay, middle overs and death: balls, runs, dismissals and boundaries. */
  batting: number[][];
  /** Powerplay, middle overs and death: balls, runs conceded and wickets. */
  bowling: number[][];
};
export const ratings2027 = ratings as Record<string, Rating>;
/** The same players for `local-v2.3`. `player-ratings.py --placed` writes the file. */
export const placed2027 = placedRatings as Record<string, Rating>;
/** Nobody's record at all counts as an unproven player who has shown nothing yet. */
/** Ability for one run a game, set so that the best player of the pool comes out just under 1. */
export const RUN = 0.16;
const UNSEEN = { total: 1.35, raw: 0, trust: 0.1 },
  /** Runs a game that count as no ability at all. */
  ZERO = 0.44,
  /** Share of undemonstrated talent that counts as room to grow. */
  UPSIDE = 0.25;
export const measured: readonly (Scout & { runs: number })[] = scouts.map((s, id) => {
  const p = players[id]!,
    r = ratings2027[p.name] ?? UNSEEN,
    age = (ages as Record<string, number>)[p.name],
    ability = clamp(RUN * (r.total - ZERO), 0.02, 1),
    confidence = clamp((r.trust - 0.1) / 0.45);
  return {
    ...s,
    ability,
    runs: r.total,
    potential: clamp(
      ability +
        (age === undefined ? 0 : clamp((26 - age) * 0.009, -0.06, 0.06)) +
        RUN * UPSIDE * Math.max(0, r.raw - r.total) +
        0.09 * s.support,
    ),
    confidence,
    risk: 1 - confidence * (s.available ?? 1),
  };
});
/** Runs a team game that count as no ability in `placed`: what somebody with no record at all adds. */
const NOBODY = 0.338;
/** Ability for one run a game in `placed`, again set so that the best player comes out under 1. */
export const RUN_PLACED = 0.125;
export const placed: readonly (Scout & { runs: number })[] = measured.map((s, id) => {
  const p = players[id]!,
    r = placed2027[p.name] ?? { total: NOBODY, raw: 0 },
    age = (ages as Record<string, number>)[p.name],
    // Strangers stay a hair above zero, so that somebody is always better than nobody.
    ability = clamp(RUN_PLACED * (r.total - NOBODY), 0.01, 1);
  return {
    ...s,
    ability,
    runs: r.total,
    potential: clamp(
      ability +
        (age === undefined ? 0 : clamp((26 - age) * 0.009, -0.06, 0.06)) +
        RUN_PLACED * UPSIDE * Math.max(0, r.raw - r.total) +
        0.09 * s.support,
    ),
  };
});
/** The ratings an auction is played and judged with. */
export const ratingsOf = (g: { policy?: string }): Scouts =>
  g.policy === undefined || g.policy === 'local-v2.1' ? scouts : usesPlaced(g.policy) ? placed : measured;
