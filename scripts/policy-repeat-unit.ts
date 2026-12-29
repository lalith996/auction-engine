// Working out the same position again gives the same worth. The planner once started from its
// previous answer, and a second look could move a price by half.
import assert from 'node:assert/strict';
import { advanceClock, create } from '../src/engine';
import { standOf } from '../src/policy';
import { teamIds } from '../src/pool';

const looks = { mini: 0, mega: 0 };
for (const [mode, seed] of [['mini', 'repeat:0'], ['mega', 'repeat:1']] as const) {
  const e = create(mode, [], seed, false, { version: 'local-v2.3' }),
    d = e.desks!;
  let seen = -1;
  while (e.g.phase !== 'end') {
    advanceClock(e, Math.max(0.1, Math.min(e.g.remaining, e.botIn)));
    if (e.g.phase !== 'bid' || seen === e.g.sold.length) continue;
    // Desks look at a lot a moment after it opens, so wait until most of them have.
    if (teamIds.filter((t) => d.desk[t].stand).length < 6) continue;
    seen = e.g.sold.length;
    for (const t of teamIds) {
      const { stand } = d.desk[t];
      if (!stand) continue;
      const again = { ...d, desk: { ...d.desk, [t]: { ...structuredClone(d.desk[t]), stand: null } } },
        fresh = standOf({ ...e, desks: again }, again, t);
      assert.deepEqual([fresh.value, fresh.safe], [stand.value, stand.safe], `${mode} lot ${seen}: ${t} changed its mind`);
      looks[mode]++;
    }
  }
}
// Every lot has to have been looked at by several clubs, or the check says nothing.
assert(looks.mini > 300 && looks.mega > 1000, JSON.stringify(looks));
console.log('The same position is always worth the same', looks);
