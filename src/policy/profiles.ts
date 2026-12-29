// Who each franchise is: a cricket philosophy (which players it likes) and a temperament (how it
// behaves in the room). SYNTHETIC: apart from two things, these are design choices for this game
// and not findings about real franchises. The first philosophy of each club is estimated from its
// recent recruitment by role, overseas and uncapped players (recentRecruitment.json), and how far a
// player suits a philosophy is read from his own record.
import { byClub, players, roles, stats, teamIds, type Club } from '../pool';
import { clamp, type Evidence } from '../evidence';
import { fitByClub, roleStyle } from '../committee';
import { homeFit } from '../home';
import type { Scouts } from '../scouts';
import type { Taste } from './core';
import ages from '../ages2027.json';
import phases from '../phases.json';

/** Preferences run from -1 to 1 and other traits from 0 to 1, where 0.5 is neutral. */
export type Traits = {
  star: number;
  youth: number;
  experience: number;
  domestic: number;
  overseas: number;
  bowling: number;
  batting: number;
  depth: number;
  bargain: number;
  leader: number;
  patience: number;
  discipline: number;
  nerve: number;
  speed: number;
  adaptability: number;
};
const neutral: Traits = {
  star: 0, youth: 0, experience: 0, domestic: 0, overseas: 0, bowling: 0, batting: 0,
  depth: 0, bargain: 0, leader: 0,
  patience: 0.5, discipline: 0.5, nerve: 0.5, speed: 0.5,
  adaptability: 0.5,
};
/** Temperaments. */
export const archetypes: Record<string, { name: string; traits: Partial<Traits> }> = {
  marquee: { name: 'Marquee buyer', traits: { star: 1, leader: 0.4, speed: 0.85, patience: 0.2 } },
  value: { name: 'Value hunter', traits: { bargain: 1, patience: 0.9, discipline: 0.9, speed: 0.2 } },
  youth: { name: 'Youth developer', traits: { youth: 1, experience: -0.6, patience: 0.6 } },
  veteran: { name: 'Experience collector', traits: { experience: 1, youth: -0.5, leader: 0.6 } },
  domestic: { name: 'Indian core builder', traits: { domestic: 0.9, overseas: -0.5 } },
  overseas: { name: 'Overseas recruiter', traits: { overseas: 0.9, domestic: -0.2 } },
  bowling: { name: 'Bowling first', traits: { bowling: 1, batting: -0.4 } },
  batting: { name: 'Batting first', traits: { batting: 1, bowling: -0.4 } },
  balanced: { name: 'Balanced builder', traits: { adaptability: 0.8, discipline: 0.6 } },
  opportunist: { name: 'Opportunist', traits: { nerve: 1, speed: 0.6, bargain: 0.3 } },
  cautious: { name: 'Careful planner', traits: { discipline: 1, nerve: 0, speed: 0.3 } },
  closer: { name: 'Late-auction specialist', traits: { patience: 1, bargain: 0.5, speed: 0.35 } },
  analytics: { name: 'Data-led recruiter', traits: { discipline: 0.8, adaptability: 0.9, star: -0.2, bargain: 0.4 } },
  depth: { name: 'Depth builder', traits: { depth: 1, star: -0.4, patience: 0.6 } },
};

/** Pairs that would cancel each other out in one club. */
const against = [
  ['marquee', 'value'], ['youth', 'veteran'], ['domestic', 'overseas'], ['bowling', 'batting'],
  ['opportunist', 'cautious'],
  ['youngsters', 'proven'], ['pace', 'spin'], ['explosive', 'attack'],
];
const clash = (a: string, b: string) => against.some((p) => p.includes(a) && p.includes(b));

// ---------------------------------------------------------------- what a player is like
const mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / Math.max(1, a.length);
const facts = players.map((p) => (phases as Record<string, Evidence>)[p.name]);
const age = players.map((p) => (ages as Record<string, number>)[p.name]);
const role = players.map((p) => roles.indexOf(p.role));
/**
 * Runs or bowling impact per ball against the average of this pool, in one part of an innings
 * (0 powerplay, 1 middle, 2 death). From -1 to 1; 0 for fewer than 30 balls. scouts[].phase does not
 * say whether an all-rounder's figures are for batting or bowling, so its source is read directly.
 */
function edge(skill: 'bat' | 'bowl', phase: number) {
  const rows = facts.map((f) => [f?.[skill][2 * phase] ?? 0, f?.[skill][2 * phase + 1] ?? 0] as const),
    balls = rows.reduce((n, r) => n + r[0], 0),
    par = rows.reduce((n, r) => n + r[1], 0) / Math.max(1, balls),
    rate = rows.map(([n, sum]) => (n < 30 ? 0 : (sum - par * n) / (n + 55))),
    seen = rate.filter((_, i) => rows[i]![0] >= 30),
    sd = Math.sqrt(mean(seen.map((x) => x * x))) || 1;
  return rate.map((x) => clamp(x / (2 * sd), -1, 1));
}
const death = { bat: edge('bat', 2), bowl: edge('bowl', 2) },
  middle = edge('bowl', 1),
  start = edge('bat', 0);
/** Place in a list from -1 (lowest) to 1, among players of the same role. */
function standing(of: (id: number) => number) {
  const out = players.map(() => 0);
  for (const r of roles.keys()) {
    const ids = players.filter((p) => role[p.id] === r).map((p) => p.id);
    ids.sort((a, b) => of(a) - of(b) || a - b);
    ids.forEach((id, i) => (out[id] = (2 * i) / Math.max(1, ids.length - 1) - 1));
  }
  return out;
}

// ---------------------------------------------------------------- philosophies
type Look = { club: Club; worth: (id: number) => number; scouts: Scouts };
type Philosophy = {
  name: string;
  /** Share of spending for batters, keepers, all-rounders, pacers and spinners. Averages 1. */
  roles: number[];
  /** How well a player suits it, about -1 to 1. Later centred, so no philosophy likes everybody. */
  suits: (look: Look) => (id: number) => number;
};
const even = [1, 1, 1, 1, 1];
export const philosophies: Record<string, Philosophy> = {
  explosive: {
    name: 'Explosive batting',
    roles: [1.2, 1.1, 1.05, 0.85, 0.8],
    suits: () => (i) => (role[i]! <= 2 ? 0.6 * death.bat[i]! + 0.4 * start[i]! : 0),
  },
  attack: {
    name: 'Bowling dominance',
    roles: [0.85, 0.85, 1, 1.15, 1.15],
    suits: () => (i) => (role[i]! >= 2 ? 0.5 * death.bowl[i]! + 0.5 * middle[i]! : 0),
  },
  spin: {
    name: 'Spin-heavy attack',
    roles: [0.95, 0.95, 1, 0.85, 1.25],
    suits: () => (i) => (role[i] === 4 ? 0.5 + 0.5 * middle[i]! : 0),
  },
  pace: {
    name: 'Pace-heavy attack',
    roles: [0.95, 0.95, 0.95, 1.3, 0.85],
    suits: () => (i) => (role[i] === 3 ? 0.4 + 0.6 * death.bowl[i]! : 0),
  },
  core: {
    name: 'Strong Indian core',
    roles: even,
    suits: () => (i) => (players[i]!.foreign ? -0.6 : players[i]!.cap ? 0.8 : 0.2),
  },
  rounders: {
    name: 'All-rounder-heavy side',
    roles: [0.9, 0.95, 1.3, 0.95, 0.9],
    suits: () => (i) => Number(role[i] === 2),
  },
  moneyball: {
    name: 'Moneyball',
    roles: even,
    // Better than the price list makes him look.
    suits: ({ worth, scouts }) => {
      const able = standing((i) => scouts[i]!.ability),
        dear = standing(worth);
      return (i) => clamp(1.5 * (able[i]! - dear[i]!), -1, 1);
    },
  },
  youngsters: {
    name: 'Youth development',
    roles: even,
    suits: () => (i) => (age[i] === undefined ? 0 : clamp((26 - age[i]!) / 5, -1, 1)),
  },
  proven: {
    name: 'Experience',
    roles: even,
    suits: () => (i) =>
      0.3 * Number(players[i]!.cap) + (age[i] === undefined ? 0 : 0.7 * clamp((age[i]! - 27) / 5, -1, 1)),
  },
  mixed: { name: 'Balanced squad', roles: even, suits: () => () => 0 },
  home: {
    name: 'Home-ground specialists',
    roles: even,
    suits: ({ club }) => (i) => 10 * (homeFit[club][i]! - 1),
  },
  // SYNTHETIC: the repository holds no captaincy record for any player, so nobody is called a leader.
  // The club only leans mildly towards capped players with a long recent record.
  captaincy: {
    name: 'Captaincy first',
    roles: even,
    suits: () => (i) => 0.4 * Number(players[i]!.cap && Number(stats[i]!.h?.[1] ?? 0) >= 30),
  },
};

// Which way does each club's recent recruiting differ most from the other nine? Only the share of
// each kind of player is known, so batting-heavy recruiting is the nearest sign of "explosive".
const share = (t: Club, keep: (i: number) => boolean) =>
  mean(players.filter((p) => keep(p.id)).map((p) => fitByClub[t][p.id]!));
const local = (i: number) => !players[i]!.foreign && players[i]!.cap;
const signs = byClub((t) => {
  const [bat, keep, all, pace, spin] = roleStyle[t] as [number, number, number, number, number],
    foreign = share(t, (i) => players[i]!.foreign) / share(t, local),
    fresh = share(t, (i) => !players[i]!.cap) / share(t, local);
  return {
    explosive: (bat * keep) ** 0.5, attack: (pace * spin) ** 0.5, spin, pace, rounders: all,
    core: 1 / foreign, youngsters: fresh, proven: 1 / fresh,
  };
});
const estimated = byClub((t) => {
  let best = 'mixed',
    most = 1;
  for (const k of Object.keys(signs[t]) as (keyof (typeof signs)['CSK'])[]) {
    const all = teamIds.map((c) => Math.log(signs[c][k])),
      m = mean(all),
      z = (Math.log(signs[t][k]) - m) / (Math.sqrt(mean(all.map((x) => (x - m) ** 2))) || 1);
    // Within one spread of the average a club has no style worth naming.
    if (z > most) [best, most] = [k, z];
  }
  return best;
});

const pick = (from: string[], u: number) => from[Math.min(from.length - 1, Math.floor(u * from.length))]!;
export type Profile = { philosophy: string[]; temper: string[] };
/** Fixed until the auction ends. u1 and u2 are uniform draws made for this room. */
export function assign(t: Club, u1: number, u2: number): Profile {
  const first = estimated[t],
    second = pick(Object.keys(philosophies).filter((k) => k !== first && !clash(k, first)), u1),
    styles = Object.keys(archetypes),
    one = pick(styles, u2),
    // The part of the draw that did not choose the first style chooses the second.
    two = pick(styles.filter((k) => k !== one && !clash(k, one)), (u2 * styles.length) % 1);
  // Drawing "mixed" second means the club simply follows its own style.
  return { philosophy: second === 'mixed' ? [first] : [first, second], temper: [one, two] };
}
export function traitsOf(temper: string[]): Traits {
  const out = { ...neutral };
  for (const key of Object.keys(out) as (keyof Traits)[]) {
    const set = temper
      .map((p) => archetypes[p]?.traits[key])
      .filter((v): v is number => v !== undefined);
    if (set.length) out[key] = mean(set);
  }
  return out;
}
/** For example "Pace-heavy attack and Moneyball". Works for philosophies and temperaments. */
export const describe = (keys: string[]) =>
  keys.map((k) => philosophies[k]?.name ?? archetypes[k]?.name ?? 'Neutral').join(' and ');

/** What a temperament looks for in a player, on the same scale as a philosophy. */
function leaning(t: Traits, worth: (id: number) => number, scouts: Scouts) {
  const able = standing((i) => scouts[i]!.ability),
    dear = standing(worth),
    leads = philosophies.captaincy!.suits({ club: teamIds[0]!, worth, scouts });
  return (i: number) => {
    const p = players[i]!,
      old = age[i] === undefined ? 0 : clamp((age[i]! - 27) / 5, -1, 1);
    return (
      (t.star - t.depth) * able[i]! ** 3 +
      t.bargain * clamp(1.5 * (able[i]! - dear[i]!), -1, 1) +
      (t.experience - t.youth) * old +
      (p.foreign ? t.overseas : t.domestic) +
      (role[i]! < 2 ? t.batting : role[i]! > 2 ? t.bowling : 0) +
      t.leader * leads(i)
    );
  };
}
/** Weight of temperament against philosophy. Its sum never leaves -1 to 1. */
const TEMPER = 0.5;
export function tasteOf(
  club: Club, philosophy: string[], worth: (id: number) => number, scouts: Scouts, traits?: Traits,
): Taste {
  const chosen = philosophy.map((k) => philosophies[k]).filter((p): p is Philosophy => !!p),
    player = new Float64Array(players.length);
  const add = (suits: (i: number) => number, weight: number) => {
    const raw = players.map((_, i) => suits(i)),
      m = mean(raw);
    raw.forEach((x, i) => (player[i]! += weight * clamp(x - m, -1, 1)));
  };
  for (const p of chosen) add(p.suits({ club, worth, scouts }), 1 / chosen.length);
  if (traits) {
    add(leaning(traits, worth, scouts), TEMPER);
    player.forEach((x, i) => (player[i] = clamp(x, -1, 1)));
  }
  return { player, roles: roles.map((_, r) => (chosen.length ? mean(chosen.map((p) => p.roles[r]!)) : 1)) };
}
/** The most that philosophy and urgency together may move a valuation. */
export const LEAN = 0.06;
/** One bounded adjustment, rather than a bonus for each matching trait. Urgency runs from 0 to 1. */
export const lean = (taste: number, urgency: number) =>
  clamp(0.05 * taste + 0.06 * clamp(urgency), -LEAN, LEAN);
