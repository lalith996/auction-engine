// Public, pre-bid distribution for the current lot. Only completed sales enter the
// estimate. Never consult live bids, a desk record, the seed or the human roster.
import { nextOffer, players, roles } from '../pool';
import { placed } from '../scouts';
import { NEXT, type Economy, type View } from './core';
import { breakEven, fieldOf, outlook, squadMost, withPlayer } from './horizon';
import { lineupOf } from './lineup';

export type Distribution = {
  unsold: number;
  single: number;
  multiple: number;
  eligible: number;
  expectedBidders: number;
  /** All price statistics are conditional on a sale, in lakhs. Reserve if no sale is possible. */
  p10: number;
  p25: number;
  p50: number;
  p75: number;
  p90: number;
  mean: number;
  forecast: number;
};

const quality = Float64Array.from(
  placed,
  (s) => s.ability * (1 - 0.05 * s.risk) + 0.15 * (s.potential - s.ability),
);
const floor = 2e-5;

/**
 * A neutral buyer on each public roster. Estimate the opportunity cost against the
 * remaining pool, including the price of using a slot. The planner's own expenditure
 * assumptions are an input, never recursively replaced by this distribution.
 */
function demandLevels(v: View, eco: Economy) {
  const { id } = v,
    p = players[id]!,
    role = roles.indexOf(p.role);
  const prices = new Float64Array(players.length);
  for (const i of v.ahead) prices[i] = eco.expect(i) * (v.mode === 'mega' && !v.round ? 1.3 : 1);
  const buyers = [v.me, ...v.others].filter((s) => s.legal >= p.base);
  const neutral = buyers
    .map((s) => {
      if (s.ids.filter((i) => players[i]!.role === p.role).length >= squadMost[role]!) return 0;
      const lost = lineupOf(NEXT).overlap(s.ids),
        fitted = quality.map((a, i) => a - lost[i]!);
      for (const i of s.ids) fitted[i] = quality[i]!;
      const field = fieldOf(s.ids, v.ahead, fitted, prices, s.cash, quality);
      const pass = outlook(field, s.cash, floor);
      const buy = withPlayer(field, id, fitted[id]!, quality[id]!);
      return Math.min(s.legal, breakEven(buy, pass, s.cash, floor));
    })
    .sort((a, b) => b - a);
  return {
    limits: buyers.map((s) => s.legal).sort((a, b) => b - a),
    first: neutral[0] ?? 0,
    second: neutral[1] ?? 0,
  };
}

// Rounded empirical priors on simulated tuning lots. Entries are no sale, sole
// bidder, mean participants in a contest, competitive price ratio and log spread.
// A willingness to pay reserve does not guarantee a turn on the two-bidder floor.
type Prior = [number, number, number, number, number];
function prior(mini: boolean, first: number, second: number, base: number): Prior {
  if (second > 3 * base)
    return mini ? [0.08, 0.12, 2.8, 0.85, 0.28] : [0.002, 0.01, 3.6, 0.98, 0.11];
  if (second > 1.1 * base)
    return mini ? [0.35, 0.5, 2.1, 1.6, 0.35] : [0.06, 0.16, 2.7, 0.93, 0.16];
  if (first > 0.9 * base) return mini ? [0.6, 0.32, 2.2, 2.5, 0.3] : [0.29, 0.51, 2.1, 1.2, 0.15];
  if (base < 75) return mini ? [0.71, 0.24, 2.1, 2, 0.35] : [0.47, 0.4, 2.1, 1.2, 0.15];
  return [0.75, 0.2, 2.1, 1.6, 0.25];
}

/** Pre-bid probability of zero, one or multiple participants plus the sale-price distribution. */
export function demand(v: View, eco: Economy): Distribution {
  const base = players[v.id]!.base;
  const { limits, first, second } = demandLevels(v, eco);
  const eligible = limits.length;
  const [none, alone, count, ratio, spread] = prior(v.mode === 'mini', first, second, base);
  // Accelerated lots were nominated. A sole interested club is likelier to
  // appear than on the unfiltered list. Transfer probability within the
  // zero/one hurdle only, keeping the evidence for a contest unchanged.
  const shift = v.round ? -0.25 * none : Math.min(alone, 0.2 * none);
  const unsold = eligible ? none + shift : 1;
  const sale = 1 - unsold;
  const step = nextOffer(base, base);
  const multiple = eligible > 1 && limits[0]! >= step ? Math.max(0, 1 - none - alone) : 0;
  const single = sale - multiple;
  // A new visible participant needs a distinct rung. Assign the cheapest
  // unused rung to the poorest remaining seat that can reach it.
  let reachable = 0, rung = base;
  for (let i = limits.length - 1; i >= 0; i--) {
    if (limits[i]! < rung) continue;
    reachable++;
    rung = nextOffer(base, rung);
  }
  const expectedBidders = single + multiple * Math.min(reachable, count);

  // In a contest at least two clubs can afford the penultimate bid, and at
  // least one can afford the last. Integrate the tail on the actual bid ladder.
  const centre = Math.max(base, second) * ratio;
  const cuts = [0.1, 0.25, 0.5, 0.75, 0.9],
    prices: number[] = [];
  let mean = base,
    last = base;
  if (multiple > 0) {
    for (
      let price = step;
      price <= limits[0]! && last <= limits[1]!;
      price = nextOffer(base, price)
    ) {
      const tail =
        (multiple / sale) *
        (price === step ? 1 : 1 / (1 + ((last + price) / (2 * centre)) ** (1 / spread)));
      while (prices.length < cuts.length && cuts[prices.length]! <= 1 - tail) prices.push(last);
      mean += (price - last) * tail;
      last = price;
    }
  }
  while (prices.length < cuts.length) prices.push(last);
  return {
    unsold,
    single,
    multiple,
    eligible,
    expectedBidders,
    p10: prices[0]!,
    p25: prices[1]!,
    p50: prices[2]!,
    p75: prices[3]!,
    p90: prices[4]!,
    mean: Math.round(mean),
    forecast: prices[2]!,
  };
}
