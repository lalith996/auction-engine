// What each club privately thinks of every player. All clubs start from the same dated evidence
// and disagree more where it is thin. For every player the ten opinions average out to the public
// estimate, so no club is systematically smarter. SYNTHETIC: the widths are design settings.
import { players, teamIds, type Club } from '../pool';
import type { Scouts } from '../scouts';
import { draw, usesPlaced, type Book, type Version } from './core';
import type { Traits } from './profiles';

/** Typical spread of ability opinions, in points on the 0 to 1 scale: solid evidence, and extra for none. */
const ABILITY = [0.012, 0.048] as const,
  /** Widest disagreement about the market, as a share of price. */
  PRICE = [0.04, 0.08] as const,
  /** No opinion lies further out than this many typical spreads. */
  FAR = 2,
  /** How far a club's belief in youth stretches or shrinks expected growth. */
  BELIEF = 0.5;
const width = ([solid, thin]: readonly [number, number], sure: number) => solid + thin * (1 - sure);

type Views = Record<'ability' | 'price', Float64Array[]>;
/** Opinions of all ten clubs with the average taken out, in units of `width`. */
function opinions(seed: string): Views {
  const ten = (id: number, purpose: string) =>
    teamIds.map((club) => 2 * draw({ seed, club, round: 0, lot: 0, id, call: 0 }, purpose) - 1);
  const out = { ability: [], price: [] } as Views;
  for (const about of ['ability', 'price'] as const) {
    // Clubs read whole types of player differently: roles, and unproven domestic players.
    const types = new Map<string, number[]>();
    out[about] = teamIds.map(() => new Float64Array(players.length));
    for (const p of players) {
      const type = p.role + (p.cap ? ' capped' : ' uncapped');
      let shared = types.get(type);
      if (!shared) types.set(type, (shared = ten(-1, `${about} of ${type}`)));
      const own = ten(p.id, about),
        // Spread of 1 for ability: a uniform draw from -1 to 1 has a spread of 0.58.
        raw = own.map((x, c) => (0.8 * x + 0.6 * shared[c]!) * (about === 'ability' ? 1.8 : 1)),
        mean = raw.reduce((a, b) => a + b, 0) / raw.length,
        limit = about === 'ability' ? FAR : 1,
        // Drawing all ten in together keeps the average at zero, which clipping one would not.
        tight = Math.max(1, ...raw.map((x) => Math.abs(x - mean) / limit));
      raw.forEach((x, c) => (out[about][c]![p.id] = (x - mean) / tight));
    }
  }
  return out;
}
let last: { seed: string; views: Views } | null = null;

/**
 * One club's lasting opinions. Depends on the seed and the club only.
 *
 * From NEXT on an unknown is rated close to nothing, which is the bottom of the scale. Closing up there
 * would make all ten clubs agree about the very players nobody has seen, so an opinion may fall below it:
 * this scout thinks he is worse than the spare players anybody can have.
 */
export function bookOf(seed: string, club: Club, traits: Traits, scouts: Scouts, version?: Version): Book {
  // Clubs of a room are asked for one after another and share the drawing above.
  if (last?.seed !== seed) last = { seed, views: opinions(seed) };
  const c = teamIds.indexOf(club),
    { ability, price } = last.views;
  return book(
    scouts,
    // Near either end of the scale opinions close up, so that none has to be cut off.
    (id, a) => ability[c]![id]! * Math.min(width(ABILITY, scouts[id]!.confidence), usesPlaced(version) ? Infinity : a / FAR, (1 - a) / FAR),
    (id) => price[c]![id]! * width(PRICE, scouts[id]!.confidence),
    1 + BELIEF * traits.youth,
  );
}
/** The evidence as it stands, with no disagreement. */
export const publicBook = (scouts: Scouts): Book => book(scouts, () => 0, () => 0, 1);

function book(
  scouts: Scouts,
  ability: (id: number, known: number) => number,
  price: (id: number) => number,
  belief: number,
): Book {
  const own = Float64Array.from(scouts, (s, id) => s.ability + ability(id, s.ability));
  return {
    ability: own,
    promise: own.map((a, id) =>
      Math.min(1, Math.max(0, a + belief * (scouts[id]!.potential - scouts[id]!.ability))),
    ),
    sure: Float64Array.from(scouts, (s) => s.confidence),
    price: own.map((_, id) => 1 + price(id)),
    risk: Float64Array.from(scouts, (s) => s.risk),
  };
}
