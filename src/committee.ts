import { players, roles, teamIds, byClub, type Club } from './pool';
import type { Game, Team } from './engine';
import { learn } from './evidence';
import { measured, placed, ratingsOf, scouts, type Scouts } from './scouts';
import recent from './recentRecruitment.json';

export { measured, placed, ratingsOf, scouts, type Scouts };
const preferences = learn(recent);
export const fitByClub = byClub((t) =>
  players.map((p) => preferences[t](roles.indexOf(p.role), p.foreign, !p.cap)),
);
export const roleStyle = byClub((t) => roles.map((_, r) => preferences[t](r)));

// Exact group knapsack. For a given role and nationality split the strongest
// prefix dominates every other selection of the same size.
export const xiMinimum = [2, 1, 1, 2, 1];
type XI = { ids: number[]; score: number };
export function bestXI(ids: number[], table: Scouts): XI | null {
  return select(ids, table);
}
// Reserve one place for a hypothetical purchase. Of all possible incoming
// players only the role and overseas flag affect the other ten selections.
function select(ids: number[], scouts: Scouts, reservedRole = -1, overseasSeat = 0): XI | null {
  const size = reservedRole < 0 ? 11 : 10;
  if (ids.length < size) return null;
  let states = new Map<number, XI>([[overseasSeat, { ids: [], score: 0 }]]);
  for (const [r, role] of roles.entries()) {
    const next = new Map<number, XI>();
    const group = ids
      .filter((i) => players[i].role === role)
      .sort((i, j) => scouts[j].ability - scouts[i].ability);
    const local = group.filter((i) => !players[i].foreign),
      overseas = group.filter((i) => players[i].foreign);
    for (const [key, prior] of states) {
      const spots = size - prior.ids.length;
      for (let f = 0; f <= Math.min(overseas.length, 4 - (key % 5), spots); f++)
        for (
          let d = Math.max(0, xiMinimum[r] - Number(r === reservedRole) - f);
          d <= Math.min(local.length, spots - f);
          d++
        ) {
          const k = key + 5 * (d + f) + f;
          const add = local.slice(0, d).concat(overseas.slice(0, f));
          const score = add.reduce((v, i) => v + scouts[i].ability, prior.score);
          if (score > (next.get(k)?.score ?? -1))
            next.set(k, { ids: prior.ids.concat(add), score });
        }
    }
    states = next;
  }
  return (
    [...states.values()]
      .filter((v) => v.ids.length === size)
      .sort((a, b) => b.score - a.score)[0] ?? null
  );
}
const sheets = new WeakMap<Scouts, WeakMap<Team, ReturnType<typeof buildSheet>>>();
const roleIndex = players.map((p) => roles.indexOf(p.role));
function buildSheet(team: Team, scouts: Scouts, stamp: string) {
  const xi = bestXI(team.ids, scouts);
  const needs = roles.map((role, r) =>
    Math.max(0, xiMinimum[r] - team.ids.filter((i) => players[i].role === role).length),
  );
  const starters = new Set(xi?.ids ?? []);
  const reserves = team.ids
    .filter((i) => !starters.has(i))
    .sort((a, b) => scouts[b].ability - scouts[a].ability);
  // Avoid being one injury away from an impossible XI. Once a core
  // exists, prioritise the first reserve for a role at its minimum count.
  const exposed = roles.map(
    (_, r) => !!xi && team.ids.filter((i) => roleIndex[i] === r).length === xiMinimum[r],
  );
  const backup = roles.map((_, r) => reserves.find((i) => roleIndex[i] === r));
  const benchFloor = reserves.length >= 7 ? scouts[reserves[6]].ability : 0;
  const thresholds = new Map<number, { floor: number; benchDelta: number }>();
  const total = (ids: number[]) => ids.slice(0, 7).reduce((v, i) => v + scouts[i].ability, 0);
  const benchTotal = total(reserves);
  function impact(id: number) {
    const r = roleIndex[id],
      os = Number(players[id].foreign),
      key = r * 2 + os;
    let swap = thresholds.get(key);
    if (!swap) {
      const rest = select(team.ids, scouts, r, os);
      // A new starter moves a different player to the bench. Recalculate
      // the seven strongest reserves after that move, without double counting.
      const displaced =
        xi && rest
          ? team.ids
              .filter((i) => !rest.ids.includes(i))
              .sort((a, b) => scouts[b].ability - scouts[a].ability)
          : [];
      swap = {
        floor: rest ? (xi ? xi.score - rest.score : 0) : Infinity,
        benchDelta: total(displaced) - benchTotal,
      };
      thresholds.set(key, swap);
    }
    const { floor, benchDelta } = swap;
    const ability = scouts[id].ability;
    const completes = !xi && Number.isFinite(floor);
    const gain = xi && ability - floor > 1e-9 ? ability - floor : 0;
    const core = xi ? gain : ability * (needs[r] ? 0.88 : 0.52);
    const cover = backup[r] === undefined ? 0 : scouts[backup[r]].ability;
    const depth = xi ? (gain > 0 ? benchDelta : Math.max(0, ability - benchFloor)) : 0;
    const coverGain = xi && !gain ? Math.max(0, ability - cover) : 0;
    const utility =
      Math.max(0, core + (11 / 28) * depth + 0.09 * coverGain) +
      (needs[r] > 0 ? 0.14 : 0) +
      (completes ? 0.4 : 0) +
      (exposed[r] ? (os ? 0.055 : 0.11) : 0);
    return { gain, completes, depth, utility, addsCover: exposed[r] };
  }
  return { stamp, xi, needs, impact, reserves };
}
export function coach(team: Team, table: Scouts) {
  const stamp = team.ids.join(',');
  let kept = sheets.get(table);
  if (!kept) sheets.set(table, (kept = new WeakMap()));
  const hit = kept.get(team);
  if (hit?.stamp === stamp) return hit;
  const sheet = buildSheet(team, table, stamp);
  kept.set(team, sheet);
  return sheet;
}
export function squadScore(team: Team, scouts: Scouts) {
  const { xi, reserves } = coach(team, scouts);
  if (
    !xi ||
    team.ids.length < 18 ||
    team.ids.length > 25 ||
    team.ids.filter((i) => players[i].foreign).length > 8
  )
    return null;
  const starters = (100 * xi.score) / 11;
  const bench = (100 * reserves.slice(0, 7).reduce((v, i) => v + scouts[i].ability, 0)) / 7;
  return { starters, bench, score: 0.8 * starters + 0.2 * bench };
}

// Dirichlet posterior over roles on distinct contested lots. Count a desk once
// per lot so repeated raises are not independent evidence.
export function intent(g: Game, t: Club, r: number) {
  const prior = roleStyle[t];
  return (
    (g.observations[t][r] + 2 * prior[r]) /
    (g.observations[t].reduce((a, b) => a + b, 0) + 2 * prior.reduce((a, b) => a + b, 0))
  );
}
export function demand(g: Game, t: Club, id: number) {
  const r = roles.indexOf(players[id].role);
  let interest = 0;
  for (const c of teamIds) {
    if (
      c === t ||
      g.teams[c].cash < players[id].base ||
      g.teams[c].ids.length >= 25 ||
      g.passed.includes(c)
    )
      continue;
    if (players[id].foreign && g.teams[c].ids.filter((i) => players[i].foreign).length >= 8)
      continue;
    interest += g.bids.some((b) => b.team === c) ? 1 : intent(g, c, r);
  }
  return interest;
}

// Bounded rollouts of the next viable alternatives, conditional on still
// needing the role. Spend and slots carry across lots within each scenario.
export function forecast(g: Game, t: Club, options: number[], prices: number[], rivals: number) {
  const team = g.teams[t],
    id = g.queue[0],
    role = players[id].role;
  const scouts = ratingsOf(g),
    sheet = coach(team, scouts);
  const target = sheet.impact(id).utility;
  const remaining = options.filter((i) => i !== id).slice(0, 5);
  const substitutes = new Set(
    remaining.filter(
      (i) =>
        players[i].role === role &&
        sheet.impact(i).utility >= target * 0.8 &&
        scouts[i].ability >= scouts[id].ability * 0.8,
    ),
  );
  let state =
    (Math.imul(id + 1, 2654435761) ^ Math.imul(teamIds.indexOf(t) + 1, 7919) ^ g.sold.length) >>> 0;
  const draw = () => (state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 4294967296;
  const costs: number[] = [];
  let covered = 0;
  const foreign = team.ids.filter((i) => players[i].foreign).length;
  const scenarios = 32;
  for (let run = 0; run < scenarios; run++) {
    let cash = team.cash,
      size = team.ids.length,
      os = foreign,
      found = false;
    for (const i of remaining) {
      if (size === 25) break;
      const p = players[i];
      if (p.foreign && os === 8) continue;
      const comparable = substitutes.has(i);
      const pressure = comparable ? rivals : 2;
      const cost = Math.max(
        p.base,
        Math.round(prices[i] * (0.48 + draw() * 0.85 + 0.055 * pressure)),
      );
      if (cost > cash - 30 * Math.max(0, 17 - size) || cost > prices[i] * 1.16 + p.base * 0.25)
        continue;
      cash -= cost;
      size++;
      os += Number(p.foreign);
      if (comparable) {
        found = true;
        break;
      }
    }
    if (found) covered++;
    costs.push(team.cash - cash);
  }
  costs.sort((a, b) => a - b);
  return {
    replacement: covered / scenarios,
    medianSpend: costs[16],
    p90Spend: costs[28],
    scenarios,
  };
}
