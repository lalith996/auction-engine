// What a player adds to the side he would actually play in. Ability alone says a fourth opener is
// worth as much as the first; an innings has two opening places. Everything here is in runs per
// game above a fringe IPL player, from ratings2027.json.
//
// Measured on the ball-by-ball data (docs/arena/VALUATION_AUDIT.md): openers and number threes score
// 0.09 to 0.20 runs a ball less when they bat lower, while batters from the middle order lose
// nothing by moving up. There is no limit on keepers or on any other label: only places count.
import { usesPlaced } from './core';
import { players, roles } from '../pool';
import { measured, placed, placed2027, ratings2027, RUN, RUN_PLACED, type Rating, type Scout } from '../scouts';

/** Batting places by group (openers, 3, 4 and 5, 6 and 7) and the balls one place faces. */
const PLACES = [2, 1, 2, 2] as const,
  BALLS = [20.7, 18.1, 15.3, 8.5, 2.5] as const;
/** Runs per ball lost by a player whose usual group is the row, batting in the column. */
const MOVE = [
  [0, 0.1, 0.09, 0.2],
  [0.05, 0, 0.09, 0.14],
  [0, 0, 0, 0.08],
  [0, 0, 0, 0],
  [0, 0, 0, 0],
];
/** More balls than usual are worth something, but nobody's innings grows without end. */
const LONGER = 1.3,
  OVERS = 120;
/** Runs per ball a spare player manages in each group, against average: see `placed` in player-ratings.py. */
const SPARE = [-0.092, -0.173, -0.181, -0.224, -0.224];
type Skill = {
  /** Runs added in each batting group. */
  bat: number[];
  /** Runs added per ball bowled, and balls bowled in a game. */
  bowl: number;
  balls: number;
  /** The most this player can add to any side. */
  alone: number;
};
type Table = readonly (Scout & { runs: number })[];
/** `nobody`: runs of a player without any record, when a place has to beat its own spare player. */
const skillsFrom = (table: Table, facts: Record<string, Rating>, nobody?: number): readonly Skill[] =>
  players.map((p, id) => {
    const r = facts[p.name],
      role = roles.indexOf(p.role),
      // The rating after unproven records were discounted, split as the record itself is.
      total = nobody === undefined ? table[id]!.runs : Math.max(0, table[id]!.runs - nobody),
      share = r && r.raw > 0.5 ? r.bat[0]! / r.raw : [1, 1, 0.5, 0, 0][role]!,
      faced = r ? r.slot.reduce((a, b) => a + b, 0) : 0,
      usual = faced >= 60 ? r!.slot.indexOf(Math.max(...r!.slot)) : [1, 2, 3, 4, 4][role]!,
      // In a place where spare players are worse, the same innings is worth more.
      scarce = (g: number) => (nobody === undefined ? 0 : SPARE[usual]! - SPARE[g]!),
      bat = PLACES.map((_, g) =>
        Math.max(0, total * share * Math.min(LONGER, BALLS[g]! / BALLS[usual]!) - (MOVE[usual]![g]! - scarce(g)) * BALLS[g]!),
      ),
      balls = Math.max(6, r?.bowl[2] ?? [6, 6, 12, 18, 18][role]!),
      bowl = (total * (1 - share)) / balls;
    return { bat, bowl, balls, alone: Math.max(...bat) + bowl * balls };
  });
const size = PLACES.reduce<number>((n, c) => n * (c + 1), 1);
/** Everything one table of skills can answer. `run` is the ability one run a game stands for. */
function lineup(skills: readonly Skill[], run: number) {
  /** Best batting value for every number of places used in each group. */
  function innings(squad: readonly number[]) {
    let f = new Float64Array(size);
    for (const id of squad) {
      const v = skills[id]!.bat,
        next = f.slice();
      for (let s = 0; s < size; s++)
        for (let g = 0, step = 1; g < PLACES.length; step *= PLACES[g]! + 1, g++)
          if (Math.floor(s / step) % (PLACES[g]! + 1) > 0) next[s] = Math.max(next[s]!, f[s - step]! + v[g]!);
      f = next;
    }
    return f;
  }
  const byBowling = (a: number, b: number) => skills[b]!.bowl - skills[a]!.bowl || a - b;
  /** Runs added over twenty overs when the best bowlers, given in that order, bowl what they usually do. */
  function attack(squad: readonly number[], extra = -1) {
    let left = OVERS,
      runs = 0,
      waiting = extra >= 0;
    const add = (s: Skill) => {
      const n = Math.min(left, s.balls);
      runs += n * s.bowl;
      left -= n;
    };
    for (const id of squad) {
      if (waiting && skills[extra]!.bowl > skills[id]!.bowl) {
        add(skills[extra]!);
        waiting = false;
      }
      add(skills[id]!);
      if (left <= 0) break;
    }
    if (waiting) add(skills[extra]!);
    return runs;
  }
  const known = new Map<string, Float64Array>();
  /**
   * For a squad: how much of every other player's ability would go unused in it, in ability from 0 to
   * 1. Zero while his places are free, and more as better players hold them. Depends on the squad
   * alone, which is public, so all desks share the answer.
   */
  function overlap(squad: readonly number[]): Float64Array {
    const key = squad.join();
    let out = known.get(key);
    if (out) return out;
    const f = innings(squad),
      last = size - 1,
      order = [...squad].sort(byBowling),
      bowling = attack(order);
    out = Float64Array.from(skills, (s, id) => {
      let best = f[last]!;
      for (let g = 0, step = 1; g < PLACES.length; step *= PLACES[g]! + 1, g++)
        best = Math.max(best, f[last - step]! + s.bat[g]!);
      const added = best - f[last]! + (s.bowl > 0 ? attack(order, id) - bowling : 0);
      return run * Math.max(0, s.alone - added);
    });
    // Ten squads are alive at a time; the rest are from earlier lots or other rooms.
    if (known.size >= 64) known.clear();
    known.set(key, out);
    return out;
  }
  /** Runs a side of eleven adds per game: batting in seven places and twenty overs of bowling. */
  const sideRuns = (eleven: readonly number[]) => innings(eleven)[size - 1]! + attack([...eleven].sort(byBowling));
  return { skills, overlap, sideRuns };
}
export type Lineup = ReturnType<typeof lineup>;
const first = lineup(skillsFrom(measured, ratings2027), RUN),
  second = lineup(skillsFrom(placed, placed2027, 0.338), RUN_PLACED);
/** For `local-v2.2`, and for the two versions before it, which only show these figures. */
export const { skills, overlap, sideRuns } = first;
export const lineupOf = (version: string | undefined): Lineup => (usesPlaced(version) ? second : first);
