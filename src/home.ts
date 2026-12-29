// Home pitches. Half of a league season is played at one ground, so squads should suit it.
// grounds.json is measured from real matches by scripts/home-grounds.py.
import grounds from './grounds.json';
import { byClub, players, roles, type Club } from './pool';
import { clamp, scouts } from './scouts';

export type Ground = (typeof grounds)['CSK'];
const short: Record<string, string> = {
  'MA Chidambaram Stadium': 'Chepauk, Chennai',
  'Arun Jaitley Stadium': 'Arun Jaitley Stadium, Delhi',
  'Narendra Modi Stadium': 'Narendra Modi Stadium, Ahmedabad',
  'Eden Gardens': 'Eden Gardens, Kolkata',
  'Bharat Ratna Shri Atal Bihari Vajpayee Ekana Cricket Stadium': 'Ekana Stadium, Lucknow',
  'Wankhede Stadium': 'Wankhede Stadium, Mumbai',
  'Maharaja Yadavindra Singh International Cricket Stadium': 'New Chandigarh',
  'M Chinnaswamy Stadium': 'Chinnaswamy Stadium, Bengaluru',
  'Sawai Mansingh Stadium': 'Sawai Mansingh Stadium, Jaipur',
  'Rajiv Gandhi International Stadium': 'Uppal, Hyderabad',
};
export const homeOf = (t: Club) => {
  const g: Ground = grounds[t];
  return { ...g, name: short[g.ground] ?? g.ground };
};

// Batting strength by phase, on a common scale, so a big hitter and an accumulator can be told apart.
const batters = players.filter((p) => roles.indexOf(p.role) < 2 && scouts[p.id].balls >= 60);
const spread = [1, 2].map((k) => {
  const v = batters.map((p) => scouts[p.id].phase[k]!),
    mean = v.reduce((a, b) => a + b, 0) / v.length;
  return { mean, sd: Math.sqrt(v.reduce((a, b) => a + (b - mean) ** 2, 0) / v.length) || 1 };
});
const z = (id: number, k: 1 | 2) =>
  scouts[id].balls < 60
    ? 0
    : clamp((scouts[id].phase[k]! - spread[k - 1]!.mean) / spread[k - 1]!.sd, -2, 2);

/** How well each player suits each home pitch; 1 is neutral, within about 10% either way. */
export const homeFit = byClub((t) => {
  const g = homeOf(t);
  return players.map((p) => {
    const shift =
      p.role === 'Pacer'
        ? 0.11 * g.pace
        : p.role === 'Spinner'
          ? 0.11 * g.spin
          : p.role === 'All-rounder'
            ? 0.03 * (g.pace + g.spin)
            : // Small, quick grounds reward hitters at the death; slow ones reward the middle overs.
              0.3 * g.sixes * z(p.id, 2) - 0.45 * Math.min(0, g.scoring) * z(p.id, 1);
    return clamp(1 + shift, 0.9, 1.1);
  });
});
/** What the pitch asks for, in words. */
export function pitchPlan(t: Club) {
  const g = homeOf(t);
  const best = g.pace > g.spin ? 'pace' : 'spin';
  const helps =
    Math.max(g.pace, g.spin) >= 0.15
      ? Math.min(g.pace, g.spin) >= 0.15
        ? 'It helps pace and spin alike'
        : 'It helps ' + best
      : 'Bowlers get little help';
  const hurts =
    Math.min(g.pace, g.spin) <= -0.3
      ? ', and ' + (g.pace < g.spin ? 'fast bowlers' : 'spinners') + ' tend to suffer'
      : '';
  const bat =
    g.sixes >= 0.06
      ? 'Sixes come easily, so look for power at the death.'
      : g.sixes <= -0.08
        ? 'Sixes are rare, so look for batters who score through the middle overs.'
        : 'Batting conditions are close to the league average.';
  return {
    ground: g.name,
    text: helps + hurts + '. ' + bat,
    par: g.firstInnings,
    chase: g.chaseWins,
    games: g.games,
  };
}
/** Points the pitch adds to or takes from a playing XI: half the games are at home. */
export const homePoints = (t: Club, xi: number[]) =>
  xi.length
    ? clamp(((xi.reduce((s, i) => s + homeFit[t][i]!, 0) / xi.length - 1) * 100) / 2, -4, 4)
    : 0;
