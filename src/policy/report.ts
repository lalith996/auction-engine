// The desks' private records, opened up once nobody can profit from them. This is the only way a
// screen gets to see them: it answers nothing while an auction with people in it is still running.
import { teamIds, type Club } from '../pool';
import type { Engine } from '../engine';
import type { Mood, Realism } from './core';
import { describe } from './profiles';
import { unpack, type Decision } from './trace';

export type DeskReport = {
  club: Club;
  philosophy: string;
  temper: string;
  mood: Mood;
  /** Every signing and the contests that mattered most, in auction order. */
  decisions: Decision[];
  /** The last few moves, whatever they were about. */
  latest: Decision[];
};
export type Report = { realism: Realism; desks: DeskReport[] };

export function report(e: Engine | null): Report | null {
  const d = e?.desks;
  if (!e || !d || e.g.phase !== 'end') return null;
  return {
    realism: d.realism,
    // A person's own record is left out: it holds only what their agent did for them.
    desks: teamIds
      .filter((club) => !e.g.humans.includes(club) && !d.legacy.includes(club))
      .map((club) => {
        const desk = d.desk[club];
        return {
          club,
          philosophy: describe(desk.philosophy),
          temper: describe(desk.temper),
          mood: desk.mood,
          decisions: desk.notes.map(unpack).sort((a, b) => a.lot - b.lot),
          latest: desk.trace.map(unpack),
        };
      }),
  };
}
