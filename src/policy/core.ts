// Shared types for the local-v2 bidding policy. Plain data only: desk records are saved with the room.
import type { Club, Mode } from '../pool';

/**
 * Change this whenever the desks would play a saved auction differently, or a desk's record changes
 * shape. New auctions are started with `latest`. One saved under an earlier version is still played
 * exactly as it began, and saves from any other version are refused.
 */
export const VERSION = 'local-v2.2',
  PRIOR = 'local-v2.1',
  /** What people play against. docs/arena/V23_REPORT.md has the evidence. */
  NEXT = 'local-v2.3',
  V3 = 'local-v3';
export const usesPlaced = (version?: string) => version === NEXT || version === V3;
export const preview = { version: V3, realism: 'competitive' } as const;
/** The one kind of opponent the game offers. The others stay for saved auctions and benchmarks. */
export const latest = { version: NEXT, realism: 'competitive' } as const;
export const versions = [PRIOR, VERSION, NEXT, V3] as const;
export type Version = (typeof versions)[number];
/** Part of every draw. Kept apart from the version so that benchmark seeds keep their meaning. */
const SALT = 'local-v2';
/** How much human variation the desks show. Never extra money, information or rules. */
export type Realism = 'competitive' | 'realistic' | 'casual';
/** One switch per idea, so a benchmark can show what each of them is worth. */
export type Flags = {
  /** Reserve cash for a legal squad (Rmin). Off only in ablations. */
  budget: boolean;
  /** Reserve cash for a competitive squad (Rplan), not only a legal one. */
  quality: boolean;
  /** Set-level contingency plans. */
  planning: boolean;
  /** Whole-auction plan. */
  horizon: boolean;
  market: boolean;
  /** Count only what a player adds to the batting order and the twenty overs. Absent in PRIOR. */
  lineup?: boolean;
  philosophy: boolean;
  scouting: boolean;
  /** Learn from public counterbids and passes. */
  opponents: boolean;
  mood: boolean;
  timing: boolean;
  /** Candidate-only ablations. Absent in old saves. */
  strategy?: boolean;
  interpretation?: boolean;
  pressure: boolean;
  errors: boolean;
};
export const allFlags: Flags = {
  budget: true, quality: true, planning: true, horizon: true, market: true, lineup: true, philosophy: true,
  scouting: true, opponents: true, mood: true, timing: true, pressure: true, errors: true,
};
/**
 * What the game plays with. Pressure bids stay off: predictions of who would answer were no better
 * than a coin at the moments that matter, and bids made on them did not help the club making them.
 */
export const shipped: Flags = { ...allFlags, pressure: false };

// ---------------------------------------------------------------- what a desk may see
export type Seat = {
  readonly club: Club;
  readonly cash: number;
  readonly ids: readonly number[];
  readonly foreign: number;
  /** The most the rules let this club bid for the player being sold; 0 when it cannot sign them. */
  readonly legal: number;
};
export type Sold = {
  readonly id: number;
  readonly price: number;
  readonly winner: Club | null;
  readonly round: number;
  /** Public market estimate when the hammer fell. */
  readonly value: number;
  readonly bidders: readonly Club[];
};
/**
 * Everything one desk may know: public facts and its own squad. Whether a club is run by a person
 * is deliberately missing, so no desk can single that club out.
 */
export type View = {
  readonly club: Club;
  readonly mode: Mode;
  readonly round: number;
  /** Lots closed so far. Also the ordinal of the lot being sold. */
  readonly lot: number;
  /** Player being sold, or -1 between lots. */
  readonly id: number;
  readonly price: number;
  readonly ask: number;
  readonly leader: Club | null;
  /** The leader's opponent, while two clubs hold the floor. */
  readonly rival: Club | null;
  /** Bids made on this lot, latest first. */
  readonly bids: readonly { readonly team: Club; readonly price: number }[];
  readonly passed: readonly Club[];
  readonly me: Seat;
  readonly others: readonly Seat[];
  /** Players still to come after this one, in calling order. */
  readonly ahead: readonly number[];
  /** How many of `ahead` are certain to be called in this round. The rest need a nomination. */
  readonly called: number;
  readonly sales: readonly Sold[];
  /** Public market estimate in lakhs. */
  readonly worth: (id: number) => number;
};

// ---------------------------------------------------------------- what the modules exchange
/** One desk's lasting opinion of every player, indexed by player id. Fixed for the auction. */
export type Book = {
  /** Current ability from 0 to 1, on the same scale as scouts[].ability. */
  ability: Float64Array;
  /** Ability plus what the desk expects the player to grow into. */
  promise: Float64Array;
  /** How solid the evidence is, 0 to 1. */
  sure: Float64Array;
  /** Multiplier on the public estimate: what this desk thinks the room will pay. */
  price: Float64Array;
  /** Chance of the signing going wrong, 0 to 1. */
  risk: Float64Array;
};
/** What a club's cricket philosophy asks for, indexed by player id. Fixed for the auction. */
export type Taste = {
  /** -1 (against the plan) to 1 (exactly the plan). */
  player: Float64Array;
  /** Share of spending wanted for each role; averages 1. */
  roles: number[];
};
/** Public state of the market. The same for every desk, so it is computed once per lot. */
export type Economy = {
  /** Expected selling price in lakhs of any player still to come, or being sold. */
  expect: (id: number) => number;
  /** What one squad point above replacement costs in this room, in lakhs. */
  point: number;
};
export type Options = {
  affordable: number;
  equivalent: number;
  cheaper: number;
};
/** A desk's position on one lot. Prepared once when the lot opens; bids only compare against it. */
export type Stand = {
  strategyState?: string;
  lot: number;
  id: number;
  /** Ability out of 100; then what the room should pay and what this club gains, in lakhs. */
  cricket: number;
  market: number;
  value: number;
  /** Protected cash: enough for a legal squad, and enough for the squad planned. */
  legal: number;
  planned: number;
  safe: number;
  /** Ordinary maximum: never above `safe`. */
  cap: number;
  /** 0 to 1: how much this club's plan depends on this player. */
  priority: number;
  /** The squad cannot be completed without someone like this and few are left. */
  emergency: boolean;
  /** Signing is about filling places at the minimum price. */
  completing: boolean;
  /** Best alternatives still to come, or -1. */
  options: Options;
  /** Chance that a comparable player can still be signed for no more than `cap`. */
  replace: number;
  risk: number;
  /** Places still wanted by role. */
  needs: number[];
  /** Place of this player in the plan, and among the names the desk had its heart on, before the lot
   * opened; -1 when he was in neither. The plan made during the lot looks past him. */
  wanted: number;
  attached: number;
};
export type State =
  | 'observing' | 'interested' | 'waiting' | 'evaluating' | 'pursuing' | 'leading'
  | 'reconsidering' | 'pressing' | 'withdrawing' | 'pivoting' | 'emergency' | 'completing';
/** Why a proposal was made. Kept apart in telemetry so one kind is never counted as another. */
export type Motive = 'ordinary' | 'pressure' | 'error' | 'completion' | 'emergency';
export type Proposal = {
  club: Club;
  kind: 'bid' | 'pass' | 'watch';
  price: number;
  /** Milliseconds of thought after the floor became this desk's to use. */
  think: number;
  state: State;
  motive: Motive;
  /** The one reason that settled it. */
  why: Why;
  /** Chance that the club being bid against answers, or -1 when it was not asked. */
  reply: number;
};
export const whys = [
  'Below our maximum',
  'Above our maximum',
  'Would break the protected budget',
  'No legal room',
  'Similar player still to come',
  'Room is likely to answer, and we can live with winning',
  'Only this player completes the squad',
  'Fills a place at the minimum price',
  'Close call, misjudged',
  'Not in our plans',
  'Already leading',
  'Already out',
] as const;
export type Why = (typeof whys)[number];

// ---------------------------------------------------------------- what is remembered
/** Slow-moving feelings, each 0 to 1 and fading. They never touch protected cash. */
export type Mood = {
  confidence: number;
  urgency: number;
  patience: number;
  regret: number;
  scarcity: number;
  rivalry: number;
  recovery: number;
  /** Players the desk has set its heart on, best first. At most three. */
  attached: number[];
};
/**
 * Public behaviour, counted with decay. Every desk watches the same room, so one table serves all.
 * Must stay plain JSON and small: a whole room's record is limited to 64 KiB.
 */
export type Beliefs = {
  /** When outbid with money left: answered, passed, silent, and the lot of the last entry. */
  clubs: Partial<Record<Club, [number, number, number, number]>>;
  /** Displaced leader whose answer is awaited. */
  awaiting: Club | null;
};
/** One desk's private record. Never placed in a Game and never read by another desk. */
export type Desk = {
  philosophy: string[];
  temper: string[];
  mood: Mood;
  /** Targets in order: plan A, B, C, then further names. */
  targets: number[];
  /** Price of money in the first plan, in squad points per lakh. */
  opening: number;
  stand: Stand | null;
  /** A pressure bid was made on the current lot. */
  pressed: boolean;
  /** Lots closed when this desk last misjudged a close call; -99 for never. */
  erred: number;
  /** Recent decisions and the ones worth remembering, packed by trace.ts. */
  trace: number[][];
  notes: number[][];
};
export type Own = { flags?: Partial<Flags>; tuning?: Record<string, number> };
export type Desks = {
  version: Version;
  realism: Realism;
  flags: Flags;
  desk: Record<Club, Desk>;
  /** Clubs still run by the old engine. Used by benchmarks only. */
  legacy: Club[];
  /** Clubs playing by the rules of PRIOR inside a newer auction. Used by benchmarks only. */
  prior?: Club[];
  /** Clubs playing by the rules of another version. Used by benchmarks only. */
  as?: Partial<Record<Club, Version>>;
  /** Settings of single clubs that differ from the room's. Used by benchmarks only. */
  own?: Partial<Record<Club, Own>>;
  beliefs: Beliefs;
  /** When the floor last changed without a bid, in milliseconds into the call. */
  floorAt: number;
  /** Times this lot's sealed offers came out equal. */
  ties: number;
};
export type Key = {
  seed: string;
  club: Club;
  round: number;
  lot: number;
  id: number;
  call: number;
};
/**
 * A uniform draw that depends only on what is being decided, never on how often it is asked.
 * Pausing, reloading or fast-forwarding therefore cannot change an answer.
 */
export function draw(k: Key, purpose: string) {
  let h = 0x9747b28c;
  const text = [SALT, k.seed, k.club, k.round, k.lot, k.id, k.call, purpose].join('|');
  for (let i = 0; i < text.length; i++) {
    h = Math.imul(h ^ text.charCodeAt(i), 0xcc9e2d51);
    h = (h << 13) | (h >>> 19);
    h = (Math.imul(h, 5) + 0xe6546b64) | 0;
  }
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
