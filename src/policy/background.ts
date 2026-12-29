// Only the manager handles the complete checkpoint. A desk still receives its own View.
// The next public nomination is known during the hammer. Prepare it on a disposable copy.
import { advanceClock, type Engine } from '../engine';
import { teamIds } from '../pool';
import { V3 } from './core';
import { distribution, standOf, type Prepared } from './index';
import { resumeCheckpoint, type Checkpoint } from './checkpoint';

export type Job = { kind: 'prepare'; engine: Engine } | { kind: 'restore'; save: Checkpoint };
export function prepareNext(e: Engine): Prepared | null {
  if (!e.desks || e.g.policy !== V3 || !['hammer','break'].includes(e.g.phase)) return null;
  e.g.paused = false;
  advanceClock(e, e.g.remaining);
  if (e.g.phase !== 'bid') return null;
  for (const club of teamIds) standOf(e, e.desks, club);
  return { id: e.g.queue[0], lot: e.g.sold.length, desks: e.desks, forecast: distribution(e.g) };
}

export function execute(job: Job) {
  return job.kind === 'prepare' ? prepareNext(job.engine) : resumeCheckpoint(job.save);
}
