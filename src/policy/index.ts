// Runs the desks. The engine asks one question whenever public state changes: whose move comes
// next, and when? The answer depends only on that state and on keyed draws, so asking again after
// a pause, a reload or a fast-forward gives the same one.
// `e.desks!` is safe throughout: the engine calls in here only when `g.policy` is set, `create` makes
// both together, and a save with one but not the other is refused (`playable` in session.ts).
import { demand, type Distribution } from './demand';
import { ratingsOf } from '../scouts';
import { byClub, players, teamIds, type Club } from '../pool';
import { ask, ceiling, floorOpen, limit, pushUp, tieAllowed, GOING, LAST_CALL, type Engine, type Game } from '../engine';
import { fresh, hear, replyChance } from './beliefs';
import { decide } from './conduct';
import {
  draw, shipped, usesPlaced, V3, PRIOR, VERSION, type Version,
  type Desks, type Economy, type Flags, type Key, type Proposal, type Realism, type Stand,
} from './core';
import { shelve, complete } from './budget';
import { lineupOf } from './lineup';
import { clearing, economy } from './market';
import { after, attach, calm } from './mood';
import { assign, tasteOf, traitsOf } from './profiles';
import { bookOf, publicBook } from './scouting';
import { note, pack, push, TRACE } from './trace';
import { forecastSquad, nextTuning, prepare, priorTuning, tuning, type Breakdown, type Kit } from './valuation';
import { viewOf } from './view';

export type Profile = { philosophy: string[]; temper: string[] };
export type Options = {
  realism?: Realism;
  flags?: Partial<Flags>;
  /** Clubs run by the old engine. Benchmarks only. */
  legacy?: Club[];
  /** Clubs playing as in PRIOR, and the version the room is judged by. Benchmarks only. */
  prior?: Club[];
  own?: Desks['own'];
  as?: Desks['as'];
  version?: Version;
  profiles?: Partial<Record<Club, Profile>>;
};
/** People need this long to step into a gap on the floor. */
const GAP = 1500;

export function setup(seed: string, o: Options): Desks {
  const realism = o.realism ?? 'realistic',
    flags = { ...shipped, ...o.flags };
  if (realism === 'competitive') flags.errors = false;
  if (o.version === V3) {
    flags.errors = false;
    flags.pressure = false;
    flags.budget = true;
  }
  return {
    version: o.version ?? VERSION,
    ...(o.prior && { prior: o.prior }),
    ...(o.own && { own: o.own }),
    ...(o.as && { as: o.as }),
    realism,
    flags,
    legacy: o.legacy ?? [],
    beliefs: fresh(),
    floorAt: 0,
    ties: 0,
    desk: byClub((club) => {
      const k: Key = { seed, club, round: 0, lot: 0, id: 0, call: 0 },
        profile = o.profiles?.[club] ?? assign(club, draw(k, 'philosophy'), draw(k, 'temper'));
      return {
        philosophy: profile.philosophy,
        temper: profile.temper,
        mood: calm(),
        targets: [],
        opening: 0,
        stand: null,
        pressed: false,
        erred: -99,
        trace: [],
        notes: [],
      };
    }),
  };
}

type Fixed = Omit<Kit, 'mood' | 'flags' | 'set'>;
/** The version one club plays by. The same for all of them outside benchmarks. */
const versionOf = (d: Desks, club: Club): Version =>
  d.prior?.includes(club) ? PRIOR : (d.as?.[club] ?? d.version);
const fixed = new WeakMap<Desks, Partial<Record<Club, Fixed>>>();
/** Opinions that last the whole auction. Derived from the seed, so they need not be saved. */
function kitOf(e: Engine, d: Desks, club: Club): Kit {
  let all = fixed.get(d);
  if (!all) fixed.set(d, (all = {}));
  const desk = d.desk[club];
  let kit = all[club];
  if (!kit) {
    const traits = traitsOf(desk.temper),
      scouts = ratingsOf({ policy: versionOf(d, club) });
    kit = all[club] = {
      scouts,
      traits,
      version: versionOf(d, club),
      lineup: lineupOf(versionOf(d, club)),
      book: d.flags.scouting ? bookOf(e.seed, club, traits, scouts, versionOf(d, club)) : publicBook(scouts),
      taste: tasteOf(club, desk.philosophy, (i) => viewOf(e.g, club).worth(i), scouts, traits),
    };
  }
  return {
    ...kit,
    mood: desk.mood,
    flags: versionOf(d, club) === PRIOR ? { ...d.flags, lineup: false } : { ...d.flags, ...d.own?.[club]?.flags,
      ...(kit.version === V3 && { budget: true, pressure: false, errors: false }) },
    set: versionOf(d, club) === PRIOR ? priorTuning : { ...(usesPlaced(versionOf(d, club)) ? nextTuning : tuning), ...d.own?.[club]?.tuning },
  };
}
const markets = new WeakMap<Game, { key: string; eco: Economy }>();
function marketOf(g: Game, version: Version) {
  const key = [g.sold.length, g.round, g.phase === 'bid', g.queue[0], version].join();
  const hit = markets.get(g);
  if (hit?.key === key) return hit.eco;
  const eco = (version === PRIOR ? economy : clearing)(viewOf(g, teamIds[0]!), ratingsOf({ policy: version }), version);
  markets.set(g, { key, eco });
  return eco;
}
// Render snapshots shallow-copy Game, so key the opening forecast by the shared team table.
// No current bid, private opinion or controller identity participates in this calculation.
const distributions = new WeakMap<Game['teams'], { key: string; result: Distribution }>();
export function distribution(g: Game): Distribution | undefined {
  if (g.policy !== V3 || (g.phase !== 'bid' && g.phase !== 'sealed') || !g.queue.length) return;
  const key = [g.sold.length, g.round, g.queue[0]].join();
  const hit = distributions.get(g.teams);
  if (hit?.key === key) return hit.result;
  const result = demand(viewOf(g, teamIds[0]!), marketOf(g, V3));
  distributions.set(g.teams, { key, result });
  return result;
}
export const forecast = (g: Game, id: number) =>
  (id === g.queue[0] ? distribution(g)?.forecast : undefined) ?? marketOf(g, g.policy!).expect(id);
/** The club's position on this lot, worked out once and then only compared against. */
export function standOf(e: Engine, d: Desks, club: Club): Stand {
  const desk = d.desk[club],
    lot = e.g.sold.length;
  if (desk.stand?.lot === lot && desk.stand.id === e.g.queue[0]) return desk.stand;
  desk.pressed = false;
  const id = e.g.queue[0] ?? -1,
    wanted = desk.targets.indexOf(id),
    attached = desk.mood.attached.indexOf(id);
  desk.stand = { ...prepare(viewOf(e.g, club), kitOf(e, d, club), marketOf(e.g, versionOf(d, club)), desk), wanted, attached };
  if (d.flags.mood) desk.mood = attach(desk.mood, desk.targets);
  return desk.stand;
}
/** The same position with its reasons. Works on a copy of the desk's memory, so nothing changes. */
export function explain(e: Engine, club: Club): Breakdown | null {
  const d = e.desks!,
    { opening, targets } = d.desk[club];
  let out: Breakdown | null = null;
  prepare(viewOf(e.g, club), kitOf(e, d, club), marketOf(e.g, versionOf(d, club)), { opening, targets }, (b) => (out = b));
  return out;
}
export type Prepared = { id: number; lot: number; desks: Desks; forecast?: Distribution };
const upcoming = new WeakMap<Engine, Prepared>();
export function cacheNext(e: Engine, result: Prepared) {
  if (e.g.policy === V3 && result.desks.version === V3 && e.g.sold.length === result.lot &&
      (e.g.phase === 'hammer' || e.g.phase === 'break')) upcoming.set(e, result);
}
/** Works out what each person's own staff think of the lot, for their advice and their agent. */
export function brief(e: Engine) {
  const ready = upcoming.get(e);
  if (ready) {
    upcoming.delete(e);
    const g = e.g;
    if (g.policy === V3 && ready.lot === g.sold.length && ready.id === g.queue[0]) {
      e.desks = ready.desks;
      if (ready.forecast) distributions.set(g.teams, {
        key: [g.sold.length, g.round, ready.id].join(), result: ready.forecast,
      });
      return;
    }
  }
  for (const club of e.g.humans) standOf(e, e.desks!, club);
}
/** A desk's sealed offer in lakhs. Depends on the tie alone, so a pause cannot change the winner. */
export const offer = (e: Engine, club: Club) =>
  1 + Math.floor(100 * draw({ ...keyOf(e, club), call: e.desks!.ties }, 'offer'));
const keyOf = (e: Engine, club: Club): Key => ({
  seed: e.seed,
  club,
  round: e.g.round,
  lot: e.g.sold.length,
  id: e.g.queue[0] ?? -1,
  call: e.g.bids.length,
});

function propose(e: Engine, d: Desks, club: Club): Proposal {
  const v = viewOf(e.g, club),
    desk = d.desk[club],
    key = keyOf(e, club);
  if (d.legacy.includes(club)) {
    // The old rules, for mixed tables in benchmarks.
    const bid = ceiling(e, club, v.id) >= v.ask,
      bluff = !bid && v.rival === club && pushUp(e, club);
    return {
      club, price: v.ask, think: 850 + Math.floor(830 * draw(key, 'legacy')), reply: -1,
      kind: bid || bluff ? 'bid' : v.rival === club ? 'pass' : 'watch',
      state: 'observing', motive: bluff ? 'pressure' : 'ordinary',
      why: bid ? 'Below our maximum' : 'Above our maximum',
    };
  }
  const stand = standOf(e, d, club),
    kit = kitOf(e, d, club),
    lead = v.others.find((s) => s.club === v.leader);
  return decide({
    v, stand, key,
    traits: kit.traits,
    mood: desk.mood,
    // An agent bidding for a person keeps to the limit that person was shown.
    flags: kit.version === V3 ? kit.flags : e.g.humans.includes(club) ? { ...d.flags, errors: false } : d.flags,
    realism: d.realism,
    pressed: desk.pressed,
    erredAgo: v.lot - desk.erred,
    reply: () =>
      d.flags.opponents && v.leader
        ? replyChance(d.beliefs, v, v.leader)
        : { q: 0, seen: 0 },
    lead: lead?.legal ?? 0,
  });
}
export type Move =
  | { act: 'wait'; ms: number }
  | { act: 'bid' | 'pass'; proposal: Proposal }
  | { act: 'tie'; club: Club };

/** The earliest valid proposal wins. A proposal due at the moment the call expires is too late. */
export function nextMove(e: Engine, bots: readonly Club[]): Move {
  const g = e.g,
    d = e.desks!,
    now = g.span - g.remaining,
    people = g.humans.filter((t) => !bots.includes(t));
  let first: Proposal | null = null,
    due = Infinity,
    order = 0;
  for (const club of bots) {
    if (club === g.leader || g.passed.includes(club)) continue;
    const outside = !floorOpen({ ...g, remaining: g.span }, club);
    const p = propose(e, d, club);
    if (p.kind === 'watch') continue;
    if (p.kind === 'bid' && limit(g.teams[club], g.queue[0]) < p.price) continue;
    // A third club waits for a gap, or for "going once".
    const at = (outside ? g.span - GOING : d.floorAt) + p.think;
    const turn = draw(keyOf(e, club), 'turn');
    if (at < due || (at === due && turn < order)) [first, due, order] = [p, at, turn];
  }
  // The first desk ready still goes first; it only waits until people have had their moment.
  if (
    first?.kind === 'bid' && d.floorAt > 0 &&
    people.some((t) => t !== g.leader && !g.passed.includes(t) && limit(g.teams[t], g.queue[0]) >= ask(g))
  )
    due = Math.max(due, d.floorAt + GAP);
  if (first && due < g.span)
    return due <= now + 1e-6
      ? { act: first.kind === 'bid' ? 'bid' : 'pass', proposal: first }
      : { act: 'wait', ms: due - now };
  const late = g.span - LAST_CALL,
    tie = bots.find((t) => tieAllowed({ ...g, remaining: Math.min(g.remaining, LAST_CALL) }, t) && willing(e, t) >= g.price);
  if (tie) return tieAllowed(g, tie) && now >= 1200 ? { act: 'tie', club: tie } : { act: 'wait', ms: (tieAllowed(g, tie) ? 1200 : late) - now };
  return { act: 'wait', ms: 1e9 };
}
const willing = (e: Engine, t: Club) =>
  e.desks!.legacy.includes(t) ? ceiling(e, t, e.g.queue[0]) : standOf(e, e.desks!, t).cap;

/** Told of every bid and pass just before it takes effect, and of every lot just before it closes. */
export const listeners = new WeakMap<Engine, { move: (p: Proposal) => void; close: () => void }>();
/** Called just before a bot's bid or pass takes effect. */
export function record(e: Engine, p: Proposal) {
  listeners.get(e)?.move(p);
  const d = e.desks!,
    desk = d.desk[p.club];
  if (d.legacy.includes(p.club) || !desk.stand) return;
  if (p.motive === 'pressure') desk.pressed = true;
  if (p.motive === 'error') desk.erred = e.g.sold.length;
  push(desk.trace, pack(desk.stand, ask(e.g), p), TRACE);
}
/** Public events, heard by everybody. Call before the state changes. */
export function heardBid(e: Engine, club: Club) {
  const g = e.g,
    v = viewOf(g, club);
  hear(e.desks!.beliefs, v, { type: 'bid', club, price: v.ask, displaced: g.leader });
  e.desks!.floorAt = 0;
}
export function heardPass(e: Engine, club: Club) {
  const g = e.g,
    v = viewOf(g, club),
    held = v.rival === club;
  hear(e.desks!.beliefs, v, { type: 'pass', club, forced: limit(g.teams[club], g.queue[0]) < v.ask });
  if (held) e.desks!.floorAt = Math.round(g.span - g.remaining);
}
/** Settles a lot: memory of the contest, moods, and the record each desk keeps. */
export function settle(e: Engine) {
  const g = e.g,
    d = e.desks!,
    id = g.queue[0],
    winner = g.leader;
  listeners.get(e)?.close();
  hear(d.beliefs, viewOf(g, teamIds[0]!), { type: 'close' });
  // The gap belongs to this lot. Left standing, one late pass would hold up every later lot.
  d.floorAt = 0;
  d.ties = 0;
  for (const club of teamIds) {
    const desk = d.desk[club],
      stand = desk.stand;
    if (d.legacy.includes(club)) continue;
    const here = stand?.lot === g.sold.length && stand.id === id,
      rank = here ? stand.wanted : desk.targets.indexOf(id),
      heart = here ? stand.attached : desk.mood.attached.indexOf(id),
      kit = kitOf(e, d, club);
    if (d.flags.mood) {
      if (winner === club)
        desk.mood = after(desk.mood, { type: 'won', id, price: g.price, expected: here ? stand.market : g.price, wasTarget: rank >= 0 }, kit.traits);
      else if (winner && (rank >= 0 || heart >= 0))
        desk.mood = after(desk.mood, { type: 'lost', id, wasTarget: rank >= 0 && rank < 3, attachedRank: heart }, kit.traits);
      desk.mood = after(desk.mood, { type: 'closed' }, kit.traits);
    }
    const last = desk.trace[desk.trace.length - 1];
    if (here && last && last[0] === stand.lot && last[1] === id && g.bids.some((b) => b.team === club))
      note(desk.notes, last, g.price, winner === club);
    desk.targets = desk.targets.filter((i) => i !== id);
    desk.stand = null;
  }
}
/** Names a club wants called again: its plan, a fallback for each part of it, and cheap cover. */
export function nominations(e: Engine, club: Club): number[] {
  const d = e.desks!,
    g = e.g,
    desk = d.desk[club],
    team = g.teams[club];
  if (team.ids.length >= 25) return [];
  const pool = g.queue.filter((i) => limit(team, i) >= players[i].base),
    v = { ...viewOf(g, club), ahead: pool },
    wanted = forecastSquad(v, kitOf(e, d, club), marketOf(e.g, versionOf(d, club)), desk),
    cheap = complete(team.ids, shelve(pool));
  return [...new Set([...wanted, ...(cheap?.picks ?? [])])];
}
export { VERSION };
export type { Desks, Version };
