// Long-term money: a legal squad is not enough. Whole auctions between ten desks must leave every
// club able to lose a player in any role and still field a legal eleven, and no desk may commit its
// whole purse to one player while others of his kind are still to come.
import assert from 'node:assert/strict';
import { advanceClock, create } from '../src/engine';
import { bestXI, measured, xiMinimum } from '../src/committee';
import { count, players, roles, teamIds, type Mode } from '../src/pool';
import { tuning } from '../src/policy/valuation';

let clubs = 0, rushed = 0;
const rooms: [Mode, string][] = [
  // Seeds where clubs used to end one short: too poor for the old mega reserve, or counting on
  // names that could no longer be called.
  ['mega', 'tune:c4'], ['mega', 'tune:c7'], ['mega', 'tune:c0'],
  ...[0, 1, 2, 3, 4, 5].map((n): [Mode, string] => ['mini', 'cover:' + n]),
];
for (const [mode, seed] of rooms) {
  const e = create(mode, [], seed, false, { version: 'local-v2.3' });
  while (e.g.phase !== 'end') {
    if (e.g.phase === 'bid')
      for (const t of teamIds) {
        const s = e.desks!.desk[t].stand;
        if (!s || s.id !== e.g.queue[0]) continue;
        // What a legal squad and the rest of the eleven need is never offered for one player.
        if (!s.emergency && !s.completing)
          assert(s.cap <= Math.min(s.safe, e.g.teams[t].cash - s.legal) + 1, `${seed} ${t}: would put ${s.cap} of ${e.g.teams[t].cash} into one player`);
        if (!s.emergency) continue;
        const role = players[s.id]!.role,
          left = [...e.g.queue.slice(1), ...e.g.pending].filter(
            (i) => players[i]!.role === role && players[i]!.base <= e.g.teams[t].cash,
          ).length;
        if (left < 6) continue;
        assert(s.cap <= Math.max(s.value, tuning.most * s.market) + 1, `${seed} ${t}: ${s.cap} for a player expected at ${s.market}`);
        rushed++;
      }
    advanceClock(e, Math.max(0.1, Math.min(e.g.remaining, e.botIn)));
  }
  for (const t of teamIds) {
    const ids = e.g.teams[t].ids;
    assert(bestXI(ids, measured), `${seed} ${t} has no legal eleven`);
    roles.forEach((role, r) =>
      assert(count(ids, (p) => p.role === role) > xiMinimum[r]!, `${seed} ${t} has nobody behind its ${role}s`),
    );
    clubs++;
  }
}
console.log(`Every club has cover in every role { clubs: ${clubs}, emergencyPositionsChecked: ${rushed} }`);
