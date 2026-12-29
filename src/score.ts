// Final standings: squad strength, how well the XI suits its home pitch, and keeping your word.
import { count, roles, teamIds, type Club } from './pool';
import type { Game } from './engine';
import { coach, ratingsOf, squadScore, xiMinimum } from './committee';
import { homePoints } from './home';
import { judge, pressPoints, type Verdict } from './press';

export type Standing = {
  club: Club;
  squad: { starters: number; bench: number; score: number } | null;
  home: number;
  press: number;
  words: Verdict[];
  total: number | null;
};
export function standings(g: Game): Standing[] {
  const table = ratingsOf(g);
  const strength = teamIds
    .map((club) => ({ club, squad: squadScore(g.teams[club], table) }))
    .sort((a, b) => (b.squad?.score ?? -1) - (a.squad?.score ?? -1));
  return strength
    .map(({ club, squad }, i): Standing => {
      const team = g.teams[club],
        xi = coach(team, table).xi?.ids ?? [],
        cover = roles.every((role, r) => count(team.ids, (p) => p.role === role) > xiMinimum[r]!),
        words = judge(g, club, i + 1, !!squad, cover),
        home = squad ? homePoints(club, xi) : 0,
        press = pressPoints(words);
      return { club, squad, home, press, words, total: squad ? squad.score + home + press : null };
    })
    .sort((a, b) => (b.total ?? -1) - (a.total ?? -1));
}
