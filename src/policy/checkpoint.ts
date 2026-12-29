// Solo v3 saves contain public play and the human command log only. Rebuild the
// desks on restore. This protects against accidental disclosure, not a modified client.
import { advanceClock, type Engine, type Game } from '../engine';
import { teamIds } from '../pool';
import { V3, preview } from './core';
import { fingerprint, replay } from './diagnose';
import { setup } from './index';

type Frame = Pick<Engine, 'seed' | 'log' | 'g'>;
export type Checkpoint = { format: 'arena27-v3'; frame: Frame; check: string };
export function checkpoint(e: Engine): Checkpoint {
  if (e.g.policy !== V3 || !e.log || e.g.humans.length !== 1) throw Error('Expected a solo v3 session');
  const frame = { seed: e.seed, log: e.log, g: e.g };
  return { format: 'arena27-v3', frame, check: fingerprint(frame) };
}
function position(g: Game) {
  return [g.sold.length, g.phase, g.round, g.queue[0], g.bids.length, g.passed.length, g.ready.length].join('/');
}
export function resumeCheckpoint(save: Checkpoint): Engine {
  const { frame } = save;
  if (save.format !== 'arena27-v3' || save.check !== fingerprint(frame) || !Array.isArray(frame.log) ||
      frame.g.policy !== V3 || frame.g.style !== preview.realism || frame.g.humans.length !== 1)
    throw Error('Invalid solo checkpoint');
  const goal = frame.g;
  // Reuse the same replay code as the diagnostic export, including the last human command.
  const e = replay({ ...frame, desks: setup(frame.seed, preview) });
  const g = e.g;
  let left = 100000;
  while (position(g) !== position(goal) && g.phase !== 'end' && left-- > 0)
    advanceClock(e, Math.max(0.001, Math.min(g.remaining, e.botIn)));
  if (position(g) !== position(goal) || g.remaining < goal.remaining - 0.003 || goal.remaining < 0 ||
      !Number.isFinite(goal.remaining) || e.log?.length !== frame.log.length)
    throw Error('Checkpoint position diverged');
  advanceClock(e, Math.max(0, g.remaining - goal.remaining));
  const publicState = (x: Game) => [x.sold, x.bids, x.passed, x.leader, x.price, x.queue, x.pending, x.ready,
    teamIds.map(t => [x.teams[t].ids,x.teams[t].cash])];
  if (position(g) !== position(goal) || fingerprint(publicState(g)) !== fingerprint(publicState(goal)))
    throw Error('Checkpoint auction diverged');
  // Pauses, press answers and the final captain do not participate in bidding.
  const club = goal.humans[0];
  if (goal.teams[club].press) g.teams[club].press = goal.teams[club].press;
  if (goal.phase === 'end' && goal.teams[club].captainId !== undefined)
    g.teams[club].captainId = goal.teams[club].captainId;
  g.seq = goal.seq;
  g.paused = goal.paused;
  return e;
}
