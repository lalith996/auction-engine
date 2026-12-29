// Local-v3 market forecast boundaries. tsx scripts/policy-demand-unit.ts
import assert from 'node:assert/strict';
import { create } from '../src/engine';
import { nextOffer, players, teamIds } from '../src/pool';
import { placed } from '../src/scouts';
import { NEXT, type View } from '../src/policy/core';
import { demand } from '../src/policy/demand';
import { clearing } from '../src/policy/market';
import { viewOf } from '../src/policy/view';

for (const mode of ['mini', 'mega'] as const) {
  const e = create(mode, [], 'tune:demand-boundary', true, {
    version: NEXT,
    realism: 'competitive',
  });
  const v = viewOf(e.g, teamIds[0]!);
  const eco = clearing(v, placed, NEXT);
  const base = players[v.id]!.base,
    step = nextOffer(base, base);
  const before = JSON.stringify(e);
  const distribution = demand(v, eco);
  const forbidden = new Set(['bids', 'passed', 'price', 'leader', 'rival', 'ask', 'worth']);
  const masked = new Proxy(v, {
    get(target, k, receiver) {
      assert(!forbidden.has(String(k)));
      return Reflect.get(target, k, receiver);
    },
  });
  assert.deepEqual(distribution, demand(masked, eco));
  assert.deepEqual(distribution, demand(viewOf(e.g, teamIds[2]!), eco));
  assert.deepEqual(JSON.stringify(e), before);
  function limited(...amounts: number[]) {
    const seats = [v.me, ...v.others].map((s, i) => ({
      ...s,
      cash: amounts[i] ?? 0,
      legal: amounts[i] ?? 0,
    }));
    const view: View = { ...v, me: seats[0]!, others: seats.slice(1) };
    const d = demand(view, clearing(view, placed, NEXT));
    assert.equal(d.eligible, amounts.filter((x) => x >= base).length);
    assert(Math.abs(d.single + d.multiple + d.unsold - 1) < 1e-9);
    assert([d.single, d.multiple, d.unsold].every((x) => x >= 0 && x <= 1));
    assert(
      d.expectedBidders >= d.single + 2 * d.multiple - 1e-9 && d.expectedBidders <= d.eligible,
    );
    assert.equal(d.forecast, d.p50);
    const ladder = new Set([base]);
    const [first = 0, second = 0] = [...amounts].sort((a, b) => b - a);
    for (let x = base; x <= second && nextOffer(base, x) <= first; x = nextOffer(base, x))
      ladder.add(nextOffer(base, x));
    const prices = [d.p10, d.p25, d.p50, d.p75, d.p90];
    assert.deepEqual(
      prices,
      [...prices].sort((a, b) => a - b),
    );
    assert(prices.every((x) => ladder.has(x)));
    assert(d.mean >= base && d.mean <= Math.max(...ladder));
    return d;
  }
  assert.equal(limited(base - 1, base - 1).unsold, 1);
  assert.equal(limited(4000, base - 1).p90, base);
  assert.equal(limited(base, base).multiple, 0);
  assert.equal(limited(step - 1, base).mean, base);
  assert(limited(step, base).multiple > 0);
  const two = limited(step, ...teamIds.slice(1).map(() => base));
  assert.equal(two.eligible, teamIds.length);
  assert.equal(two.expectedBidders, two.single + 2 * two.multiple);
  assert(limited(4000, base).p90 <= step);
  limited(2000, 2000, 2000);
  limited(4000, 850, base);
}
console.log(
  'Demand boundaries, visible information, legal price ladder and seat symmetry passed in both modes',
);
