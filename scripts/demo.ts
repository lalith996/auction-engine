import { advanceClock, create } from '../src/engine';
import { latest } from '../src/policy/core';
import { standings } from '../src/score';

const mode = process.argv[2] ?? 'mini';
if (mode !== 'mini' && mode !== 'mega') throw Error('Choose mini or mega');
const engine = create(mode, [], process.argv[3] ?? 'demo', false, latest);
advanceClock(engine, 1e9);
const { g } = engine;
if (g.phase !== 'end') throw Error('Auction did not finish');
console.log(mode, g.policy, g.sold.filter(s => s.winner).length, 'players signed');
console.table(standings(g).map(({ club, total }) => ({
  club, players: g.teams[club].ids.length, remainingLakhs: g.teams[club].cash, total
})));
