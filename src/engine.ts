import { ratingsOf, scouts, coach, type Scouts, fitByClub, roleStyle, forecast, demand as rivalDemand } from './committee';
import { clamp } from './evidence';
import { homeFit } from './home';
import { answerPress, type Quote } from './press';
import * as policy from './policy';
import type { Desks, Options } from './policy';
import ages from './ages2027.json';
import {
  players,
  stats,
  teamIds,
  byClub,
  miniSize,
  count,
  roles,
  nextOffer,
  franchises,
  megaPurse,
  megaSets,
  type Club,
  type Mode,
} from './pool';
export type Phase =
  | 'bid'
  | 'sealed'
  | 'hammer'
  | 'break'
  | 'nominate'
  | 'end';
export type Team = {
  cash: number;
  ids: number[];
  held: number[];
  captainId?: number;
  /** What this desk has told the press. Public, like everything in a Game. */
  press?: Quote[];
};
export type Sale = {
  id: number;
  price: number;
  winner: Club | null;
  round: number;
  via: string;
  premium: number;
  /** Everyone who bid, latest first, and how many calls it took. Absent in older saves. */
  bidders?: Club[];
  calls?: number;
  /** Public market estimate when the hammer fell. */
  value?: number;
};
type Bid = { team: Club; price: number };
export type Game = {
  mode: Mode;
  observations: Record<Club, number[]>;
  humans: Club[];
  teams: Record<Club, Team>;
  phase: Phase;
  seq: number;
  remaining: number;
  span: number;
  round: number;
  queue: number[];
  pending: number[];
  sold: Sale[];
  price: number;
  leader: Club | null;
  bids: Bid[];
  passed: Club[];
  ready: Club[];
  tied: Club[];
  premium: number;
  via: string;
  paused: boolean;
  /** Public market conditions for this room (indexes into moods). */
  market?: number[];
  trials?: number[];
  /** Scheduled breaks: opening-round sales that must be complete before each one. */
  breaks?: { name: 'Lunch' | 'Tea'; after: number }[];
  /** Breaks already taken. */
  rested?: number;
  /** Which bidding engine runs the other desks. Absent means the original one. */
  policy?: policy.Version;
  style?: Desks['realism'];
};
export type Engine = {
  g: Game;
  advice: Partial<Record<Club, Advice>>;
  books: Record<Club, number[]>;
  seed: string;
  botIn: number;
  forms: Partial<Record<Club, number[]>>;
  envelopes: Partial<Record<Club, number>>;
  auto: Club[];
  /** Private records of the local-v2 desks. Never copied into a Game or sent to a player. */
  desks?: Desks;
  /**
   * What people did and when, so that the auction can be played again from its seed. Kept from
   * `local-v2.2` on: position in the auction (sales, phase, bids, passes, milliseconds left), club, command.
   */
  log?: Step[];
};
export type Step = [number, Game['phase'], number, number, number, Club, Command];
export type Command = {
  type:
    | 'captain'
    | 'nominate'
    | 'bid'
    | 'pass'
    | 'seal'
    | 'finish'
    | 'next'
    | 'pause'
    | 'press'
    | 'auto';
  ids?: number[];
  amount?: number;
};
export const roleGoals = [5, 2, 4, 5, 3];
// Target rank trades off strength gain against clearing cost. Franchise history
// breaks close calls without granting a bonus for previous ownership.
function targetScore(
  sheet: ReturnType<typeof coach>,
  table: Scouts,
  t: Club,
  i: number,
  price: number,
  cash: number,
) {
  const cost = Math.max(players[i].base, price);
  const quality = sheet.impact(i).utility + 0.12 * table[i]!.potential;
  return (quality * homeFit[t][i]! * (0.9 + 0.1 * fitByClub[t][i])) / (1 + (0.7 * cost) / Math.max(100, cash));
}
const roll = (key: string) => {
  let h = 1779033703;
  for (const c of key) h = Math.imul(h ^ c.charCodeAt(0), 3432918353);
  h = Math.imul(h ^ (h >>> 16), 2246822507);
  return ((h ^ (h >>> 13)) >>> 0) / 4294967296;
};
export function limit(team: Team, id: number) {
  if (
    !players[id] ||
    scouts[id].available === 0 ||
    team.ids.length >= 25 ||
    team.ids.includes(id) ||
    (players[id].foreign && count(team.ids, (p) => p.foreign) >= 8)
  )
    return 0;
  return Math.max(0, team.cash - 30 * Math.max(0, 17 - team.ids.length));
}
export const ask = (g: Game) => nextOffer(players[g.queue[0]]?.base ?? 0, g.price);
/** The two teams trading bids: the leader first, then the last rival still in. */
export function onFloor(g: Game): Club[] {
  if (!g.leader) return [];
  const id = g.queue[0];
  const rival = g.bids.find((b) => b.team !== g.leader)?.team;
  return rival && !g.passed.includes(rival) && limit(g.teams[rival], id) >= ask(g)
    ? [g.leader, rival]
    : [g.leader];
}
/** Only two teams bid at a time. A third may come in once one drops out, or on "going once". */
export function floorOpen(g: Game, t: Club) {
  const pair = onFloor(g);
  return pair.length < 2 || pair.includes(t) || g.remaining <= GOING;
}
/** Game seconds per real second at 1×. Simulation and replays use game time directly. */
export const NORMAL_RATE = 0.85;
export const GOING = 4000,
  /** "Going twice". Anybody waiting to come in has done so by now. */
  LAST_CALL = 2000;
export const canBid = (g: Game, t: Club) =>
  g.phase === 'bid' &&
  t !== g.leader &&
  floorOpen(g, t) &&
  !g.passed.includes(t) &&
  ask(g) <= limit(g.teams[t], g.queue[0]);
export const tieAllowed = (g: Game, t: Club) =>
  g.phase === 'bid' &&
  g.leader &&
  g.leader !== t &&
  !g.passed.includes(t) &&
  limit(g.teams[t], g.queue[0]) === g.price &&
  limit(g.teams[g.leader], g.queue[0]) === g.price &&
  // Two exhausted purses may not shut out a club that can still pay more: it has until "going
  // twice" to come in. Auctions with the original rivals keep the rule they were played with.
  (!g.policy ||
    g.remaining <= LAST_CALL ||
    !teamIds.some(
      (c) => c !== t && c !== g.leader && !g.passed.includes(c) && limit(g.teams[c], g.queue[0]) >= ask(g),
    ));
export function trend(g: Game, id: number) {
  const role = players[id].role;
  const recent = g.sold.filter((s) => s.winner && players[s.id].role === role).slice(-8);
  const ratio = recent.reduce(
    (v, s) => v + Math.min(2, s.price / (players[s.id].base + 1200 * stats[s.id].strength ** 2)),
    0,
  );
  return (4 + ratio) / (4 + recent.length);
}
// Each room draws its own conditions, so no two auctions price the same segments alike.
export const moods: { name: string; note: string; lift: (id: number) => number }[] = [
  {
    name: 'Pace famine',
    note: 'Overseas quicks are scarce; desks chase them hard.',
    lift: (i) => (players[i].foreign && players[i].role === 'Pacer' ? 1.35 : 1),
  },
  {
    name: 'Spin-friendly season',
    note: 'Slow pitches make proven spinners premium.',
    lift: (i) => (players[i].role === 'Spinner' ? 1.3 : 1),
  },
  {
    name: 'Finisher hunt',
    note: 'Desks want power at the death: batters and keepers rise.',
    lift: (i) => (['Batter', 'Keeper'].includes(players[i].role) ? 1.2 : 1),
  },
  {
    name: 'All-rounder premium',
    note: 'Two-skill players stretch thin squads further.',
    lift: (i) => (players[i].role === 'All-rounder' ? 1.25 : 1),
  },
  {
    name: 'Youth movement',
    note: 'Uncapped Indian talent draws long bidding.',
    lift: (i) => (!players[i].cap ? 1.4 : 1),
  },
  {
    name: 'Home core',
    note: 'Capped Indians are prized; overseas demand cools.',
    lift: (i) => (players[i].foreign ? 0.9 : players[i].cap ? 1.2 : 1),
  },
  { name: 'Tight purses', note: 'Desks are cautious; prices settle lower.', lift: () => 0.88 },
  { name: 'Big-money room', note: 'Owners have licence to spend.', lift: () => 1.15 },
];
function pickMoods(seed: string) {
  const first = Math.floor(roll(seed + 'mood') * moods.length);
  let second = Math.floor(roll(seed + 'mood2') * (moods.length - 1));
  if (second >= first) second++;
  // Opposite money moods cancel out; keep the more specific pair instead.
  if ([first, second].sort().join() === '6,7') second = (first + 3) % 6;
  return [first, second];
}
const moodLift = (g: Game, id: number) =>
  (g.market ?? []).reduce((v, m) => v * (moods[m]?.lift(id) ?? 1), 1);
// Auction-set priority is an independent signal for players with sparse match data.
// All prices are lakhs. Dated replays supply their own age sheets.
const fullRebuild = (g: Game) =>
  g.mode === 'mega' || teamIds.reduce((n, t) => n + g.teams[t].held.length, 0) < 100;
const profiles = players.map((p) => {
  const q = stats[p.id].strength;
  const group = Number(p.set.match(/\d+$/)?.[0] ?? 1);
  const first = group === 1;
  // The mega list places every player in a set of its own.
  const code = p.mega ?? p.set;
  const tier = Number(code.match(/\d+$/)?.[0] ?? 1);
  const marquee = /^M\d/.test(code);
  const age = (ages as Record<string, number>)[p.name];
  const pace = p.role === 'Pacer';
  const fade = age >= 34 ? 0.52 : age >= 31 ? 0.78 : 1;
  const prospect = age && age <= 21;
  let mini: number, mega: number;
  if (!p.foreign && !p.cap) {
    mini = (first ? 86 : group === 2 ? 45 : 18) * (0.6 + q * 2.5) * (prospect ? 1.65 : fade);
    mega = (tier === 1 ? 155 : tier === 2 ? 73 : 27) * (0.4 + q * 3);
  } else {
    const early = first ? 1 : group === 2 ? 0.65 : 0.36;
    const quality = (q / 0.55) ** 2;
    mini = p.foreign
      ? (pace
          ? (first ? 1950 : group === 2 ? 1220 : 490) *
            (age <= 25 && q >= 0.52 ? 1.65 : age ? 1 : 1.12)
          : (p.role === 'All-rounder' ? 470 : 235) * early) *
        quality *
        fade *
        (p.role === 'Batter' && age <= 27 ? Math.min(5, 1 + Math.max(0, q - 0.53) * 43) : 1)
      : (first ? 745 : group === 2 ? 540 : 310) * (0.12 + 0.88 * quality) * (pace ? 1.3 : 1) * fade;
    const place = tier === 1 ? 1 : tier === 2 ? 0.65 : 0.36;
    mega = marquee
      ? (p.foreign ? 1600 : 1950) * (tier === 1 ? 1.08 : tier === 2 ? 1 : 0.92) * (0.65 + 0.45 * q)
      : (p.foreign ? 1020 : 1260) * place * (0.22 + 0.78 * (q / 0.73) ** 2) * (pace ? 1.16 : 1);
  }
  // history.json columns are defined by scripts/train-franchises.py.
  // Shrink rate estimates with a neutral prior. Sparse historical fixtures lack this block.
  const h = stats[p.id].h;
  let form = 1;
  if (h) {
    const v = (i: number) => Number(h[i] ?? 0);
    const deathShare = v(8) / (v(7) + 80);
    const wicketsPer24 = (24 * (v(19) + 5)) / (v(21) + 100);
    const economy = (6 * (v(20) + 140)) / (v(21) + 100);
    const strikeRate = (100 * (v(11) + 65)) / (v(12) + 50);
    if (pace && p.foreign) {
      form += Math.max(0, deathShare - 0.2) * 2.5;
      if (v(15) >= 72 && v(13) * 24 < v(15) * 0.8) form *= 0.57;
      if (v(21) >= 90)
        form *= Math.min(2.3, Math.max(0.65, (wicketsPer24 / 1.35) ** 1.45 * (8.5 / economy)));
    } else if (!p.cap && !p.foreign) {
      const batting = v(18) >= 90 ? (v(17) + 130) / (v(18) + 100) / 1.35 : 1;
      const bowling = v(21) >= 90 ? ((wicketsPer24 / 1.25) * 8.5) / economy : 1;
      form = Math.min(2.6, Math.max(batting, bowling) ** 2);
    } else if (p.role === 'Batter' || p.role === 'Keeper') {
      if (v(12) >= 40) form = Math.min(1.25, Math.max(0.52, (strikeRate / 140) ** 2));
      else if (v(1) >= 6 && v(10) < 3) form = 0.72;
    }
  }
  const s = scouts[p.id];
  const adjusted = clamp(1 + (s.ability - q) * 0.8, 0.8, 1.24) * (s.available ?? 1);
  // A multi-skill player frees a specialist slot. Scale by available
  // evidence and auction-set priority, never by the player's identity.
  const flexibility =
    p.role === 'All-rounder' ? 1.55 + Math.min(0.55, s.confidence) : p.role === 'Keeper' ? 1.45 : 1;
  mini *= form * adjusted * flexibility * (1 + 0.4 * s.support);
  if (p.cap && p.foreign && p.role === 'All-rounder' && first)
    mini = Math.max(mini, Math.min(1350, 4.5 * p.base) * (q / 0.5) * adjusted);
  mega *= adjusted;
  return { mini, mega, first, group, prospect };
});
// Scale the mega estimates so that the squads the room can fill cost what it has to spend.
const FULL = 23;
const par = profiles
  .filter((_, i) => players[i].mega)
  .map((f) => f.mega)
  .sort((a, b) => b - a)
  .slice(0, teamIds.length * FULL)
  .reduce((a, b) => a + b, 0);
if (par) for (const f of profiles) f.mega *= (0.95 * megaPurse * teamIds.length) / par;
function scouting(seed: string, rebuild: boolean) {
  // Room noise changes the price of supported prospects only. A missing
  // scorecard cannot generate a jackpot, even in a very aggressive room.
  return players.map((p) => {
    const s = scouts[p.id];
    if (p.foreign || p.cap || s.balls < 48 || s.breakout < 0.1) return 0;
    const interest = 0.85 + 0.3 * roll(seed + ':trial:' + p.name);
    // Require corroborating market evidence for a large premium. Later
    // sets and low-confidence projections get a much smaller position.
    const signal =
      (profiles[p.id].first ? 1 : 0.6) *
      (profiles[p.id].prospect ? 1 : 0.74) *
      (1 + 0.5 * s.support);
    const premium = (rebuild ? 1250 : 1750) * signal * Math.min(1, (s.breakout / 0.69) ** 4);
    return Math.round(premium * interest * (s.available ?? 1));
  });
}
const boards = new WeakMap<Game, { key: string; values: number[]; rebuild: boolean }>();
function board(g: Game) {
  const key = g.market?.join() + ':' + g.mode;
  let cached = boards.get(g);
  if (cached?.key === key) return cached;
  const rebuild = fullRebuild(g);
  const values = profiles.map(
    (f, i) =>
      Math.max(rebuild ? f.mega : f.mini, (g.trials?.[i] ?? 0) * (rebuild ? 0.38 : 1)) *
      moodLift(g, i),
  );
  cached = { key, values, rebuild };
  boards.set(g, cached);
  return cached;
}
export const marketValue = (g: Game, id: number) => board(g).values[id];
/** The public price estimate people see: the forecast that this room's rivals work from. */
export const estimate = (g: Game, id: number) =>
  g.policy === undefined ? marketValue(g, id) : policy.forecast(g, id);
const marketMemo = new WeakMap<Game, Map<number, ReturnType<typeof readMarket>>>();
function readMarket(g: Game, id: number) {
  const p = players[id],
    { values, rebuild } = board(g),
    worth = values[id];
  const r = roles.indexOf(p.role);
  let supply = 0;
  for (const list of [g.queue, g.pending])
    for (const i of list)
      if (
        i !== id &&
        players[i].role === p.role &&
        players[i].foreign === p.foreign &&
        values[i] >= worth * 0.82
      )
        supply++;
  let demand = 0;
  for (const t of teamIds) {
    const team = g.teams[t];
    if (
      limit(team, id) >= Math.max(p.base, worth * 0.55) &&
      count(team.ids, (x) => x.role === p.role) < roleGoals[r]
    )
      demand++;
  }
  const market = trend(g, id);
  const scarcity = Math.min(1.25, Math.max(0.84, ((demand + 2) / (supply + 2)) ** 0.18));
  return { supply, demand, worth, rebuild, market, scarcity, pace: rebuild ? pacing(g) : 1 };
}
/**
 * In a mega auction every desk can count the purses and the names still to come. Money left per
 * unit of talent left rises when the room has been careful and falls when it has overspent.
 */
function pacing(g: Game) {
  const { values } = board(g),
    places = teamIds.reduce((n, t) => n + Math.max(0, FULL - g.teams[t].ids.length), 0),
    money = teamIds.reduce((n, t) => n + g.teams[t].cash, 0),
    talent = [...new Set([...g.queue, ...g.pending])]
      .map((i) => Math.max(values[i], players[i].base))
      .sort((a, b) => b - a)
      .slice(0, places)
      .reduce((a, b) => a + b, 0);
  return clamp(money / Math.max(1, talent), 0.55, 1.8);
}
function marketFor(g: Game, id: number) {
  let memo = marketMemo.get(g);
  if (!memo) {
    memo = new Map();
    marketMemo.set(g, memo);
  }
  let m = memo.get(id);
  if (!m) {
    m = readMarket(g, id);
    memo.set(id, m);
  }
  return m;
}
// Two desks have to agree on a price, so the winner lands above the average estimate.
const PACE = 0.86;
export function appraisal(g: Game, t: Club, id: number) {
  const p = players[id],
    team = g.teams[t],
    r = roles.indexOf(p.role),
    depth = count(team.ids, (x) => x.role === p.role),
    gap = roleGoals[r] - depth;
  const { supply, demand, worth, rebuild, market, scarcity, pace } = marketFor(g, id);
  const rivalry = teamIds.filter(
    (c) => c !== t && g.observations[c][r] >= 2 && limit(g.teams[c], id) >= p.base,
  ).length;
  const coachReport = coach(team, ratingsOf(g));
  const rivalInterest = rivalDemand(g, t, id);
  const impact = coachReport.impact(id);
  const style = 1 + 0.15 * (fitByClub[t][id] - 1);
  const upgrade = coachReport.xi
    ? clamp(0.44 + impact.utility * 3.8, 0.44, 1.85)
    : clamp(0.65 + impact.utility, 0.65, 1.7);
  const open = 25 - team.ids.length;
  const budget = team.cash / Math.max(1, open);
  const fit =
    impact.gain > 0.05 || impact.completes ? 1.1 : gap > 0 ? 1.04 : gap === 0 ? 0.81 : 0.56;
  const health = Math.min(1.28, Math.max(0.7, (budget / 300) ** 0.23));
  const urgency = rebuild ? 1 : 1 + clamp((budget - 160) / 850, 0, 0.32) * (gap > 0 ? 1 : 0.35);
  const foreign = p.foreign && count(team.ids, (x) => x.foreign) >= 6 ? 0.84 : 1;
  const price =
    (rebuild ? worth * pace * PACE : Math.max(worth, impact.utility * 2250)) *
    fit *
    style *
    homeFit[t][id]! *
    // From an empty squad everyone looks like an upgrade, so that signal counts for less.
    (rebuild ? upgrade ** 0.35 : upgrade) *
    clamp(1 + 0.035 * (rivalInterest - 2), 0.93, 1.12) *
    (rebuild ? health ** 0.6 : health) *
    urgency *
    foreign *
    scarcity *
    (0.94 + 0.09 * market + Math.min(0.08, rivalry * 0.015));
  const fraction = rebuild ? Math.min(0.7, 0.17 + 1.25 / open) : Math.min(0.95, 0.72 + 1 / open);
  const value = Math.min(
    limit(team, id),
    Math.round(Math.min(price, team.cash * fraction) / 5) * 5,
  );
  return {
    gap,
    supply,
    market,
    depth,
    competing: Math.max(
      0,
      demand - Number(gap > 0 && limit(team, id) >= Math.max(p.base, worth * 0.55)),
    ),
    rivalry,
    rivalInterest,
    impact,
    tacticalFit: style * upgrade * fit,
    value,
  };
}
function targetReserve(g: Game, t: Club, id: number, options: number[]) {
  const team = g.teams[t],
    prices = board(g).values;
  const sheet = coach(team, ratingsOf(g));
  const now = sheet.impact(id).utility;
  const next = options.find(
    (i) =>
      i !== id &&
      sheet.impact(i).utility > Math.max(0.12, now * 1.5) &&
      limit(team, i) >= Math.max(players[i].base, prices[i] * 0.6),
  );
  if (next === undefined) return 0;
  if (
    team.ids.length === 24 ||
    (players[next].foreign && players[id].foreign && count(team.ids, (p) => p.foreign) === 7)
  )
    return team.cash;
  return Math.floor(Math.min(team.cash * 0.6, Math.max(players[next].base, prices[next] * 0.85)));
}
// A bounded lookahead is shared across raises until new evidence arrives.
const scenarios = new WeakMap<
  Game,
  Map<Club, { key: string; result: ReturnType<typeof forecast> }>
>();
function outlook(g: Game, t: Club, options: number[], interest: number) {
  let cache = scenarios.get(g);
  if (!cache) {
    cache = new Map();
    scenarios.set(g, cache);
  }
  const key = [
    g.queue[0],
    g.sold.length,
    g.teams[t].cash,
    Math.round(interest * 10),
    ...options.slice(0, 6),
  ].join('/');
  const hit = cache.get(t);
  if (hit?.key === key) return hit.result;
  const result = forecast(g, t, options, board(g).values, interest);
  cache.set(t, { key, result });
  return result;
}
function opportunity(team: Team, f: ReturnType<typeof forecast>) {
  const budgetRisk = clamp(f.p90Spend / Math.max(1, team.cash) - 0.45);
  return 1.04 - 0.14 * f.replacement - 0.08 * budgetRisk;
}
export function ceiling(e: Engine, t: Club, id: number) {
  const g = e.g,
    team = g.teams[t],
    p = players[id],
    cap = limit(team, id);
  if (cap < p.base) return 0;
  const short = team.ids.length < 18,
    open = 25 - team.ids.length;
  const { worth, rebuild } = marketFor(g, id);
  const a = appraisal(g, t, id);
  const gaps = roles.reduce(
    (n, role, r) => n + Math.max(0, roleGoals[r] - count(team.ids, (x) => x.role === role)),
    0,
  );
  const needs = coach(team, ratingsOf(g)).needs;
  const missing = needs.reduce((a, b) => a + b, 0);
  const essential = needs[roles.indexOf(p.role)] > 0;
  if (!essential && open <= missing) return 0;
  const rescue = short && g.round >= 2 && !p.foreign && p.base === 30;
  if (
    !rescue &&
    a.gap <= 0 &&
    ((open <= gaps && a.impact.gain < 0.06) || (a.gap <= -2 && stats[id].strength < 0.65))
  )
    return 0;
  const key = e.seed + ':' + t + ':' + p.name + ':' + p.set;
  const priority = e.books[t].indexOf(id),
    note = e.advice[t];
  const active =
    note &&
    note.expires >= g.sold.length &&
    note.order.includes(id) &&
    a.value >= p.base &&
    a.value * note.factor <= cap &&
    Number.isFinite(note.factor) &&
    note.factor >= 0.85 &&
    note.factor <= 1.15
      ? note
      : undefined;

  const favored =
    priority === 0 ||
    (a.impact.addsCover && !p.foreign && p.base <= 50 && g.round >= 1) ||
    (essential && (open <= missing + 2 || g.round >= 2));
  const interest = Math.min(
    0.97,
    (worth / (rebuild ? 1050 : 1150)) ** 1.45 +
      (a.gap > 0 ? 0.1 : 0.025) +
      (short ? 0.045 : 0) +
      Math.min(0.8, a.impact.utility * 2.8) +
      (g.round >= 2 ? 0.045 : 0),
  );
  if (
    !(rebuild && team.ids.length < 23 && p.base === 30 && g.round >= 1 && !p.foreign) &&
    !rescue &&
    !favored &&
    roll(key + ':join:' + g.round) > interest
  )
    return 0;
  // Pivot only if there is a comparable replacement this desk can actually sign.
  const pressure =
    g.bids.length >= 2 &&
    a.supply >= 3 &&
    e.books[t].some(
      (i) =>
        i !== id &&
        players[i].role === p.role &&
        coach(team, ratingsOf(g)).impact(i).utility >= a.impact.utility * 0.9 &&
        limit(team, i) >= players[i].base,
    );
  const adjustment =
    (id === g.queue[0] && g.phase !== 'nominate'
      ? opportunity(team, outlook(g, t, e.books[t], a.rivalInterest))
      : 1) *
    (!rebuild && worth > 1000 && a.supply < 3 ? 1.14 : 1) *
    (active?.factor ?? 1) *
    (pressure ? 0.9 : 1) *
    (favored ? 1.09 : 1);
  const offer = Math.round(
    a.value *
      adjustment *
      (0.82 + 0.36 * roll(key + ':max')) *
      (0.92 + 0.16 * roll(e.seed + ':temper:' + t)),
  );
  const bench = rebuild && team.ids.length < 23 && p.base === 30 && !p.foreign;
  const reserve = e.books[t]
    .filter((i) => i !== id && players[i].role !== p.role)
    .slice(0, 2)
    .reduce((v, i) => v + players[i].base, 0);
  // Keep a route to the best remaining target, releasing the money immediately
  // when it sells. An equally valuable alternative can use the same funds.
  const protectedCash =
    !rescue && !essential
      ? targetReserve(g, t, id, e.books[t])
      : 0;
  const available = Math.max(
    0,
    Math.min(cap, team.cash - (rescue || bench ? 0 : Math.max(reserve, protectedCash))),
  );
  if (
    offer < p.base &&
    !rescue &&
    !favored &&
    (!short || p.base > 50) &&
    roll(key + ':base') > 0.22
  )
    return 0;
  return Math.min(
    rebuild && !rescue && team.ids.length < 23
      ? team.cash - 30 * (22 - team.ids.length)
      : available,
    available,
    Math.max(p.base, rescue ? p.base : Math.min(offer, Math.floor(worth * 3.9))),
  );
}
function bots(e: Engine) {
  return teamIds.filter((t) => !e.g.humans.includes(t) || e.auto.includes(t));
}
function enter(e: Engine, phase: Phase, ms: number) {
  const g = e.g;
  g.seq++;
  g.phase = phase;
  g.remaining = g.span = ms;
  // The local-v2 desks work out their own timing, so they are simply asked straight away.
  e.botIn = e.desks ? 0 : 850 + Math.floor(roll(e.seed + '-' + g.seq) * 830);
}
/**
 * Breaks are opt-in: they move `seq`, which seeds every later roll of a replay. Passing options
 * chooses the local-v2 desks for the whole auction; without them the original engine runs.
 */
export function create(
  mode: Mode,
  humans: Club[],
  seed: string,
  breaks = false,
  options?: Options,
): Engine {
  const teams = byClub((t) => {
    const ids = mode === 'mini' ? players.filter((p) => p.mini === t).map((p) => p.id) : [];
    return {
      ids,
      held: [...ids],
      cash: mode === 'mini' ? franchises[t].purse : megaPurse,
    };
  });
  const e: Engine = {
    advice: {},
    books: byClub(() => []),
    seed,
    botIn: 0,
    forms: {},
    envelopes: {},
    auto: [],
    g: {
      mode,
      trials: scouting(
        seed,
        mode === 'mega' || teamIds.reduce((n, t) => n + teams[t].held.length, 0) < 100,
      ),
      observations: byClub(() => roles.map(() => 0)),
      teams,
      humans,
      phase: 'bid',
      seq: 0,
      remaining: 0,
      span: 0,
      round: 0,
      queue: [],
      pending: [],
      sold: [],
      price: 0,
      leader: null,
      bids: [],
      passed: [],
      ready: [],
      tied: [],
      premium: 0,
      via: '',
      paused: false,
      market: pickMoods(seed),
      ...(breaks && { breaks: [], rested: 0 }),
    },
  };
  if (options) {
    e.desks = policy.setup(seed, options);
    e.g.policy = e.desks.version;
    e.g.style = e.desks.realism;
    if (e.desks.version !== 'local-v2.1') e.log = [];
  }
  order(e);
  return e;
}
const codes: Record<string, string> = {
  M: 'Marquee',
  BA: 'Batters', WK: 'Keepers', AL: 'All-rounders', FA: 'Pacers', SP: 'Spinners',
  UBA: 'Uncapped batters', UWK: 'Uncapped keepers', UAL: 'Uncapped all-rounders',
  UFA: 'Uncapped pacers', USP: 'Uncapped spinners',
};
/** Sets called in list order. Teams nominate from the rest of the list in the accelerated round. */
const OPENING_SETS = 23;
const miniSets = [...new Set(players.filter((p) => !p.mini).map((p) => p.set))].map((code) => ({
  code,
  ids: players.filter((p) => !p.mini && p.set === code).map((p) => p.id),
}));
const setsOf = (g: Game) => (g.mode === 'mega' ? megaSets : miniSets);
/** Which set a lot belongs to and, while sets are called in order, how far through it we are. */
export function lotSet(g: Game, id: number) {
  const set = setsOf(g).find((s) => s.ids.includes(id));
  if (!set) return { name: 'Added player', at: 0, of: 0 };
  const [, kind = '', n = ''] = /^([A-Z]+)(\d*)$/.exec(set.code) ?? [];
  const name = codes[kind] ? codes[kind] + (n ? ' ' + n : '') : 'Set ' + set.code;
  return g.round ? { name, at: 0, of: 0 } : { name, at: set.ids.indexOf(id) + 1, of: set.ids.length };
}
/** Breaks wait for the end of a set: the ones closest to a third and two thirds of the way. */
function restAfter(g: Game, share: number) {
  const ends: number[] = [];
  g.queue.forEach((id, i) => {
    const here = lotSet(g, id).name,
      next = g.queue[i + 1];
    if (next !== undefined && lotSet(g, next).name !== here) ends.push(i + 1);
  });
  const goal = g.queue.length * share;
  return ends.sort((a, b) => Math.abs(a - goal) - Math.abs(b - goal))[0] ?? Math.round(goal);
}
function order(e: Engine) {
  const g = e.g,
    owned = new Set(teamIds.flatMap((t) => g.teams[t].ids)),
    pool =
      g.mode === 'mega'
        ? megaSets.flatMap((s) => s.ids)
        : players.filter((p) => !owned.has(p.id)).map((p) => p.id),
    cut =
      g.mode === 'mega'
        ? megaSets.slice(0, OPENING_SETS).reduce((n, s) => n + s.ids.length, 0)
        : 87;
  if (g.mode === 'mini' && pool.length !== miniSize) throw Error('Pool mismatch');
  g.queue = pool.slice(0, cut);
  g.pending = pool.slice(cut);
  if (g.breaks)
    g.breaks = [
      { name: 'Lunch', after: restAfter(g, 1 / 3) },
      { name: 'Tea', after: restAfter(g, 2 / 3) },
    ];
  open(e);
}
function open(e: Engine) {
  marketMemo.delete(e.g);
  const g = e.g;
  g.price = 0;
  g.leader = null;
  g.bids = [];
  g.passed = [];
  g.premium = 0;
  g.via = '';
  g.tied = [];
  e.envelopes = {};
  if (teamIds.every((t) => g.teams[t].ids.length === 25)) {
    g.queue = [];
    enter(e, 'end', 0);
    return;
  }
  if (g.queue.length) {
    enter(e, 'bid', g.round ? 6500 : 9500);
    if (e.desks) policy.brief(e);
    rebuild(e);
    return;
  }
  const purchased = new Set(g.sold.filter((s) => s.winner).map((s) => s.id));
  const unsold = Array.from(
    new Set(g.sold.filter((s) => !s.winner && !purchased.has(s.id)).map((s) => s.id)),
  );
  const short = teamIds.some((t) => g.teams[t].ids.length < 18);
  if (
    g.round >= 3 ||
    (g.round >= 2 && !short && !g.sold.some((s) => s.round === g.round && s.winner))
  ) {
    enter(e, 'end', 0);
    return;
  }
  g.round++;
  g.queue = [...new Set([...g.pending, ...unsold])].filter((i) =>
    teamIds.some((t) => limit(g.teams[t], i) >= players[i].base),
  );
  g.pending = [];
  if (!g.queue.length) {
    enter(e, 'end', 0);
    return;
  }
  g.ready = [];
  e.forms = {};
  enter(e, 'nominate', 90000);
}
function resolveForms(e: Engine) {
  marketMemo.delete(e.g);
  const g = e.g;
  rebuild(e);
  const selected = new Set(Object.values(e.forms).flat()),
    planners = bots(e).filter((t) => e.desks && !e.desks.legacy.includes(t));
  for (const t of planners) for (const i of policy.nominations(e, t)) selected.add(i);
  for (const t of bots(e).filter((c) => !planners.includes(c)))
    for (const i of e.books[t])
      if (g.queue.includes(i) && limit(g.teams[t], i) >= players[i].base) selected.add(i);
  for (const t of bots(e).filter((c) => !planners.includes(c))) {
    const needed = Math.max(0, 18 - g.teams[t].ids.length);
    const sheet = coach(g.teams[t], ratingsOf(g)),
      prices = board(g).values;
    const ranks = new Map(
      g.queue.map((i) => [i, targetScore(sheet, ratingsOf(g), t, i, prices[i], g.teams[t].cash)]),
    );
    const options = g.queue
      .filter((i) => ceiling(e, t, i) >= players[i].base)
      .sort((a, b) => ranks.get(b)! - ranks.get(a)!);
    for (const i of options.slice(0, Math.min(25 - g.teams[t].ids.length + 3, needed + 7)))
      selected.add(i);
  }
  if (g.round >= 2) {
    // Distinct low-cost alternatives prevent all short teams nominating the same few names.
    const missing = bots(e).reduce((n, t) => n + Math.max(0, 18 - g.teams[t].ids.length), 0);
    if (missing)
      for (const i of g.queue
        .filter((i) => !players[i].foreign && players[i].base === 30)
        .slice(0, missing + 10))
        selected.add(i);
  }
  const queue = g.queue.filter((i) => selected.has(i));
  g.pending = g.queue.filter((i) => !selected.has(i));
  g.queue = queue;
  g.ready = [];
  e.forms = {};
  if (!queue.length) {
    enter(e, 'end', 0);
    return;
  }
  open(e);
}
/** Desks run by the original engine. */
const originals = (e: Engine) => (e.desks ? e.desks.legacy : teamIds);
/** Steps back from a lot. Public, and final for that lot. */
function stepBack(e: Engine, t: Club) {
  if (e.desks) policy.heardPass(e, t);
  e.g.passed.push(t);
  if (e.desks) e.botIn = 0;
}
function raise(e: Engine, t: Club) {
  const g = e.g;
  if (e.desks) policy.heardBid(e, t);
  if (!g.bids.some((b) => b.team === t))
    g.observations[t][roles.indexOf(players[g.queue[0]].role)]++;
  g.price = ask(g);
  g.leader = t;
  g.bids.unshift({ team: t, price: g.price });
  enter(e, 'bid', g.round ? 6500 : 9500);
  for (const club of originals(e)) {
    if (club !== t && e.books[club].includes(g.queue[0]) && ceiling(e, club, g.queue[0]) < ask(g))
      e.books[club] = e.books[club].filter((i) => i !== g.queue[0]);
  }
}
function award(e: Engine) {
  const g = e.g,
    id = g.queue[0],
    t = g.leader,
    value = Math.round(estimate(g, id));
  if (e.desks) policy.settle(e);
  if (t) {
    const a = g.teams[t];
    if (g.price > limit(a, id) || g.price < players[id].base) throw Error('Invalid award');
    delete e.advice[t];
    a.cash -= g.price;
    a.ids.push(id);
  }
  for (const c of teamIds) {
    e.books[c] = e.books[c].filter((i) => i !== id);
    const note = e.advice[c];
    if (note) {
      note.order = note.order.filter((i) => i !== id);
      if (!note.order.length || note.expires <= g.sold.length) delete e.advice[c];
    }
  }
  g.sold.push({
    id,
    winner: t,
    price: g.price,
    round: g.round,
    via: g.via,
    premium: g.premium,
    bidders: [...new Set(g.bids.map((b) => b.team))],
    calls: g.bids.length,
    value,
  });
  enter(e, 'hammer', 3200);
}
function seals(e: Engine) {
  const g = e.g;
  const best = Math.max(...g.tied.map((t) => e.envelopes[t] ?? 0));
  const winners = g.tied.filter((t) => e.envelopes[t] === best);
  if (winners.length > 1) {
    if (e.desks) e.desks.ties++;
    g.tied = winners;
    e.envelopes = {};
    g.ready = [];
    enter(e, 'sealed', 14000);
    return;
  }
  if (winners.length) g.leader = winners[0];
  g.premium = best;
  g.via = 'Tie-break';
  g.ready = [];
  g.tied = [];
  e.envelopes = {};
  award(e);
}
export const BREAK_MS = 45000;
/** The break the room is on, or the next one scheduled. */
export const currentBreak = (g: Game) =>
  g.breaks?.[(g.rested ?? 0) - (g.phase === 'break' ? 1 : 0)];
const breakDue = (g: Game) => {
  const next = g.breaks?.[g.rested ?? 0];
  return !!next && g.round === 0 && g.queue.length > 0 && g.sold.length >= next.after;
};
function expire(e: Engine) {
  const g = e.g;
  switch (g.phase) {
    case 'bid':
      award(e);
      break;
    case 'sealed':
      seals(e);
      break;
    case 'nominate':
      resolveForms(e);
      break;
    case 'hammer':
      g.queue.shift();
      if (breakDue(g)) {
        Object.assign(g, { price: 0, leader: null, bids: [], passed: [], premium: 0, via: '' });
        g.rested = (g.rested ?? 0) + 1;
        enter(e, 'break', BREAK_MS);
      } else open(e);
      break;
    case 'break':
      open(e);
      break;
    case 'end':
      break;
  }
}
/**
 * Play up the opponent: one more bid past our own limit, to make a richer rival pay. Judged from
 * public facts only (the market estimate, purses and the bidding so far), never a rival's limit,
 * and only at a price we could live with if the hammer fell on us.
 */
export function pushUp(e: Engine, t: Club) {
  const g = e.g,
    id = g.queue[0],
    team = g.teams[t],
    lead = g.leader;
  if (!lead || g.round > 0 || team.ids.length >= 23) return false;
  const next = ask(g),
    worth = marketValue(g, id),
    keen = g.bids.filter((b) => b.team === lead).length;
  if (keen < 2 || next < 200 || next > worth * 0.7 || next > limit(team, id)) return false;
  if (g.teams[lead].cash - next < team.cash * 0.5 || next > team.cash * 0.3) return false;
  if (players[id].foreign && count(team.ids, (p) => p.foreign) >= 7) return false;
  const nerve = 0.12 + 0.3 * roll(e.seed + ':nerve:' + t);
  return roll(e.seed + ':push:' + t + ':' + g.sold.length + ':' + g.bids.length) < nerve;
}
function robots(e: Engine) {
  const g = e.g,
    ai = bots(e),
    id = g.queue[0];
  e.botIn = 1e9;
  if (g.phase === 'bid' && e.desks) {
    const move = policy.nextMove(e, ai);
    if (move.act === 'wait') e.botIn = move.ms;
    else if (move.act === 'tie') {
      g.tied = [g.leader!, move.club];
      enter(e, 'sealed', 14000);
    } else {
      const { proposal } = move;
      if (proposal.kind === 'bid' && (!canBid(g, proposal.club) || proposal.price !== ask(g)))
        throw Error('Invalid proposal');
      policy.record(e, proposal);
      if (proposal.kind === 'bid') raise(e, proposal.club);
      else stepBack(e, proposal.club);
    }
  } else if (g.phase === 'bid') {
    const eligible = ai.filter((t) => canBid(g, t) && ceiling(e, t, id) >= ask(g));
    if (eligible.length) {
      raise(e, eligible[Math.floor(roll(e.seed + g.seq + 'turn') * eligible.length)]);
      return;
    }
    const rival = onFloor(g)[1];
    if (rival && ai.includes(rival)) {
      if (pushUp(e, rival)) return raise(e, rival);
      // Beaten: step back in public, which lets a third team in.
      g.passed.push(rival);
      // People get a moment longer to step into the gap.
      const open = g.humans.some((t) => !ai.includes(t) && canBid(g, t));
      e.botIn = (open ? 1500 : 420) + Math.floor(roll(e.seed + g.seq + rival) * 500);
      return;
    }
    // A human has the next call. Other desks wait for "going once".
    if (rival && g.remaining > GOING) {
      e.botIn = g.remaining - GOING + 350;
      return;
    }
    const tie = ai.find((t) => tieAllowed(g, t) && ceiling(e, t, id) >= g.price);
    if (tie) {
      g.tied = [g.leader!, tie];
      enter(e, 'sealed', 14000);
    }
  } else if (g.phase === 'sealed') {
    for (const t of g.tied)
      if (ai.includes(t) && !g.ready.includes(t)) {
        e.envelopes[t] = e.desks
          ? policy.offer(e, t)
          : 1 + Math.floor(100 * roll(e.seed + t + g.seq));
        g.ready.push(t);
      }
    if (g.ready.length === g.tied.length) seals(e);
  } else if (
    g.phase === 'nominate' &&
    g.humans.every((t) => ai.includes(t) || g.ready.includes(t))
  )
    resolveForms(e);
}
export function advanceClock(e: Engine, dt: number) {
  const g = e.g;
  if (g.paused) return;
  while (dt > 0 && g.phase !== 'end') {
    const step = Math.min(dt, g.remaining, e.botIn ?? Infinity);
    dt -= step;
    g.remaining -= step;
    e.botIn = (e.botIn ?? Infinity) - step;
    if (g.remaining <= 0) expire(e);
    else if (e.botIn <= 0) robots(e);
  }
}
export function act(e: Engine, t: Club, a: Command, solo = false) {
  const { sold, phase, bids, passed, remaining } = e.g,
    at: Step = [sold.length, phase, bids.length, passed.length, Math.round(remaining * 1000) / 1000, t, a],
    done = obey(e, t, a, solo);
  // Pausing stops the clock and talking changes no bid, so neither matters to a replay.
  if (done && phase !== 'end' && a.type !== 'pause' && a.type !== 'press') e.log?.push(at);
  return done;
}
function obey(e: Engine, t: Club, a: Command, solo: boolean) {
  const g = e.g,
    ids = a.ids ?? [];
  if (!g.humans.includes(t)) return false;
  if (a.type === 'press') {
    // Talking to the press never touches the call in progress, so it is allowed at any time.
    const said =
      Number.isInteger(a.amount) && Array.isArray(ids) ? answerPress(g, t, a.amount!, ids) : null;
    if (!said) return false;
    (g.teams[t].press ??= []).push(...said);
    return true;
  }
  if (g.phase === 'end') {
    // Only the owner can choose, replace or clear a captain on the final roster.
    if (a.type !== 'captain' || !Array.isArray(a.ids) || a.ids.length > 1) return false;
    const team = g.teams[t];
    if (a.ids.length === 0) delete team.captainId;
    else if (team.ids.includes(a.ids[0])) team.captainId = a.ids[0];
    else return false;
    // The auction call is over. Other seats can pick independently on the same sequence.
    return true;
  }
  if (a.type === 'captain') return false;
  if (a.type === 'pause' && t === g.humans[0]) {
    g.paused = !g.paused;
    g.seq++;
    return true;
  }
  if (g.paused) return false;
  if (a.type === 'auto' && solo && g.phase === 'bid') {
    const round = g.round;
    e.auto = [t];
    let n = 0;
    // One more desk is at work, so ask again once; after that, jump from move to move.
    if (e.desks) e.botIn = 0;
    while (e.desks && !['nominate', 'end'].includes(g.phase) && g.round === round && n++ < 200000)
      advanceClock(e, Math.max(0.1, Math.min(g.remaining, g.phase === 'bid' ? e.botIn : Infinity)));
    while (
      !e.desks &&
      !['nominate', 'end'].includes(g.phase) &&
      g.round === round &&
      g.remaining > 0 &&
      n++ < 20000
    ) {
      e.botIn = 0;
      advanceClock(e, Math.min(g.remaining, 100));
      if (e.botIn >= 1e8) advanceClock(e, g.remaining);
    }
    e.auto = [];
    return true;
  }
  if (g.phase === 'bid') {
    if (a.type === 'bid' && canBid(g, t)) {
      raise(e, t);
      return true;
    }
    if (a.type === 'pass' && t !== g.leader && !g.passed.includes(t)) {
      stepBack(e, t);
      return true;
    }
    if (a.type === 'seal' && tieAllowed(g, t)) {
      g.tied = [g.leader!, t];
      enter(e, 'sealed', 14000);
      return true;
    }
    if (a.type === 'finish' && solo) {
      if (t !== g.leader && !g.passed.includes(t)) stepBack(e, t);
      while (e.g.phase === 'bid')
        advanceClock(e, Math.min(g.remaining, e.botIn ?? Infinity) || 0.1);
      return true;
    }
  }
  if ((g.phase === 'hammer' || g.phase === 'break') && a.type === 'next' && solo) {
    expire(e);
    return true;
  }
  if (
    g.phase === 'sealed' &&
    a.type === 'seal' &&
    g.tied.includes(t) &&
    !g.ready.includes(t) &&
    Number.isInteger(a.amount) &&
    a.amount! > 0 &&
    a.amount! <= 10000
  ) {
    e.envelopes[t] = a.amount;
    g.ready.push(t);
    if (g.ready.length === g.tied.length) seals(e);
    return true;
  }
  if (
    g.phase === 'nominate' &&
    a.type === 'nominate' &&
    !g.ready.includes(t) &&
    Array.isArray(ids) &&
    ids.length <= players.length &&
    ids.every((i) => Number.isInteger(i) && g.queue.includes(i))
  ) {
    e.forms[t] = [...ids];
    g.ready.push(t);
    if (g.humans.every((c) => g.ready.includes(c) || e.auto.includes(c))) resolveForms(e);
    return true;
  }
  return false;
}
export const phaseName = (g: Game) =>
  ({
    bid:
      g.remaining <= 2000
        ? 'Going twice'
        : g.remaining <= 4000
          ? 'Going once'
          : g.leader
            ? 'Bid from ' + g.leader
            : 'Open for bids',
    sealed: 'Silent tie-break',
    hammer: g.leader ? 'Sold to ' + g.leader : 'Unsold',
    break: currentBreak(g)?.name ?? 'Break',
    nominate: 'Nominations',
    end: 'Auction closed',
  })[g.phase];
export const roundName = (g: Game) =>
  ['Regular', 'Accelerated', 'Recall I', 'Recall II'][g.round] ?? 'Closed';

// Each desk owns its shortlist. Nothing under Engine.advice is in a Game snapshot.
export type Advice = {
  order: number[];
  factor: number;
  reason: string;
  commentary: string;
  expires: number;
  role: string;
  model?: string;
};
export function analyst(g: Game, t: Club) {
  const team = g.teams[t],
    lot = g.queue[0];
  const gaps = roles
    .map((role, r) => ({
      role,
      gap: roleGoals[r] - count(team.ids, (p) => p.role === role),
      priority:
        ((roleGoals[r] - count(team.ids, (p) => p.role === role)) / roleGoals[r]) *
        (0.9 + 0.1 * roleStyle[t][r]),
    }))
    .sort((a, b) => b.priority - a.priority);
  const open = g.queue
    .concat(g.pending)
    .filter((i) => i !== lot && limit(team, i) >= players[i].base);
  const need =
    gaps.find((x) => x.gap > 0 && open.some((i) => players[i].role === x.role))?.role ??
    players[lot]?.role ??
    roles[0];
  const focus = players[lot]?.role ?? need;
  const sheet = coach(team, ratingsOf(g)),
    prices = board(g).values;
  const targets = open;
  const scores = new Map(targets.map((i) => [i, targetScore(sheet, ratingsOf(g), t, i, prices[i], team.cash)]));
  const evaluate = (i: number) => scores.get(i)!;
  targets.sort((a, b) => evaluate(b) - evaluate(a));
  // Keep substitutes in view even when another role has a larger squad deficit.
  const backups = gaps.some((x) => x.role === focus && x.gap > 0)
    ? targets.filter((i) => players[i].role === focus).slice(0, 2)
    : [];
  const prospects = Array.from(new Set([...backups, ...targets])).slice(0, 7);
  const reserve = Math.min(
    Math.max(0, team.cash - 30 * Math.max(0, 17 - team.ids.length)),
    prospects
      .filter((i) => players[i].role !== focus)
      .slice(0, 2)
      .reduce((v, i) => v + players[i].base, 0),
  );
  return {
    need,
    gaps,
    prospects,
    reserve:
      lot !== undefined && !fullRebuild(g)
        ? Math.max(reserve, targetReserve(g, t, lot, prospects))
        : reserve,
  };
}
export function strategy(g: Game, t: Club, note?: Advice) {
  const id = g.queue[0],
    p = players[id],
    team = g.teams[t],
    a = appraisal(g, t, id),
    report = analyst(g, t);
  const allowed = limit(team, id);
  const current =
    note &&
    note.expires >= g.sold.length &&
    note.order.some((i) => i === id || report.prospects.includes(i))
      ? note
      : undefined;
  const order = Array.from(
    new Set([
      ...(current?.order ?? []).filter((i) => report.prospects.includes(i)),
      ...report.prospects,
    ]),
  );
  const pressure = new Set(g.bids.filter((b) => b.team !== t).map((b) => b.team)).size;
  const substitute = order.find((i) => players[i].role === p.role);
  const pivot =
    substitute !== undefined &&
    coach(team, ratingsOf(g)).impact(substitute).utility >= a.impact.utility * 0.94 &&
    pressure >= 2;
  const scarce = a.gap > 0 && a.supply < 3;
  const scenarios = outlook(g, t, order, a.rivalInterest);
  const adjust =
    opportunity(team, scenarios) *
    (current?.order.includes(id) ? current.factor : 1) *
    (pivot ? 0.89 : scarce && g.mode !== 'mini' ? 1.12 : 1);
  const maxSpend = Math.max(
    0,
    Math.min(
      allowed,
      team.cash - report.reserve,
      fullRebuild(g) ? team.cash - 30 * Math.max(0, 22 - team.ids.length) : allowed,
    ),
  );
  const ceiling = Math.min(maxSpend, Math.round((a.value * adjust) / 5) * 5);
  const pursue =
    ceiling >= (g.leader === t ? g.price : ask(g)) &&
    !g.passed.includes(t) &&
    g.phase !== 'hammer';
  const shortlist = (pursue ? [id, ...order] : order).slice(0, 3);
  const why = !allowed
    ? 'No legal room for this player'
    : g.phase === 'hammer'
      ? 'Rebuilding after the hammer'
      : g.passed.includes(t)
        ? 'You passed this lot'
        : !pursue
          ? team.cash - report.reserve < ask(g) && report.reserve > 0
            ? 'Keeping funds for alternatives'
            : 'Price exceeds our valuation'
          : pivot
            ? 'Comparable option available'
            : scarce
              ? 'Few replacements remain'
              : a.impact.completes
                ? 'Completes a playable XI'
                : a.impact.gain > 0.001
                  ? 'Improves the starting XI'
                  : a.gap > 0
                    ? 'Fills a role shortage'
                    : 'Depth signing only';
  return {
    ...a,
    ...report,
    scenarios,
    scout: ratingsOf(g)[id]!,
    shortlist,
    ceiling,
    adjust,
    pressure,
    why,
    pursue,
    advice: current,
  };
}

// Carry viable backups forward after losses. A win triggers a new needs assessment.
export function rebuild(e: Engine, only?: Club) {
  const g = e.g;
  for (const t of only ? [only] : originals(e)) {
    const team = g.teams[t],
      prior = e.books[t],
      won = g.sold.at(-1)?.winner === t;
    const { values: prices } = board(g);
    const foreignOpen = count(team.ids, (p) => p.foreign) < 8;
    const cash = team.cash - 30 * Math.max(0, 17 - team.ids.length);
    const active =
      team.ids.length === 25
        ? []
        : g.queue
            .concat(g.pending)
            .filter(
              (i) =>
                scouts[i].available !== 0 &&
                cash >= players[i].base &&
                (foreignOpen || !players[i].foreign),
            );
    const notes = e.advice[t];
    const suggested =
      notes && notes.expires >= g.sold.length
        ? notes.order.filter((i) => {
            if (!active.includes(i)) return false;
            const value = appraisal(g, t, i).value * notes.factor;
            return value >= players[i].base && value <= limit(team, i);
          })
        : [];
    const sheet = coach(team, ratingsOf(g));
    const viable = active;
    const rank = (i: number) =>
      targetScore(sheet, ratingsOf(g), t, i, prices[i], team.cash) + (prior.includes(i) && !won ? 0.003 : 0);
    const score = new Map(viable.map((i) => [i, rank(i)]));
    viable.sort((a, b) => score.get(b)! - score.get(a)!);
    const backups = viable
      .filter((i) => players[i].role === players[g.queue[0]]?.role && i !== g.queue[0])
      .slice(0, 2);
    e.books[t] = [...new Set([...suggested, ...viable.slice(0, 3), ...backups, ...viable])]
      .filter((i) => score.has(i))
      .slice(0, 5);
  }
}
