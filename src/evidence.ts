import recruitment from './recruitment.json';

export type Evidence = { bat: number[]; bowl: number[]; games: number; sources: string[] };
export const clamp = (x: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, x));

// Normal prior on excess impact per weighted ball. Performance threshold, not sale probability.
function skill(row: number[], par: number[], noise: number) {
  let n = 0,
    excess = 0;
  const phase = par.map((rate, k) => {
    const balls = row[k * 2] ?? 0;
    const delta = (row[k * 2 + 1] ?? 0) - rate * balls;
    n += balls;
    excess += delta;
    return delta / (balls + 55);
  });
  const mean = excess / (n + 90),
    sd = noise / Math.sqrt(n + 90);
  return { n, mean, sd, phase };
}
export function project(data: Evidence | undefined, role: number, rating: number, age?: number) {
  const bat = skill(data?.bat ?? [], [1.12, 1.08, 1.27], 1.85);
  const bowl = skill(data?.bowl ?? [], [-0.98, -0.94, -1.04], 2.45);
  const best = role < 2 ? bat : role > 2 ? bowl : bat.mean > bowl.mean ? bat : bowl;
  const confidence = best.n / (best.n + 100);
  const development = age === undefined ? 0 : clamp((26 - age) * 0.009, -0.06, 0.06);
  const z = (best.mean + development - 0.21) / best.sd;
  // Logistic approximation to the Gaussian CDF.
  const probability = 1 / (1 + Math.exp(-1.7 * z));
  const breakout = confidence * probability;
  const ability = clamp(rating + 0.38 * best.mean, 0.05, 1);
  const potential = clamp(ability + development + 0.35 * breakout);
  return {
    ability,
    potential,
    probability,
    breakout,
    confidence,
    sd: best.sd,
    risk: 1 - confidence,
    phase: best.phase,
    balls: Math.round(best.n),
    sources: data?.sources ?? [],
  };
}

// Counts by primary role followed by overseas and uncapped counts. More recent
// cohorts weigh more. Shrinking to league shares avoids a hard team stereotype.
type Counts = Record<string, number[]>;
export function learn(cohorts: Counts[] = Object.values(recruitment)) {
  const clubs = Object.keys(cohorts[0]);
  const total = Array(7).fill(0);
  const rows = clubs.map((t) => {
    const row = Array(7).fill(0);
    cohorts.forEach((cohort, j) =>
      cohort[t].forEach((v, k) => {
        const amount = v * 0.7 ** (cohorts.length - j - 1);
        row[k] += amount;
        total[k] += amount;
      }),
    );
    return row;
  });
  const sum = (a: number[]) => a.slice(0, 5).reduce((x, y) => x + y, 0);
  const shares = total.map((v) => v / sum(total));
  return Object.fromEntries(
    clubs.map((t, j) => {
      const rates = rows[j].map((v, k) => (v + 18 * shares[k]) / (sum(rows[j]) + 18));
      return [
        t,
        (r: number, foreign?: boolean, uncapped?: boolean) => {
          const binary = (k: number, yes?: boolean) =>
            yes === undefined ? 1 : yes ? rates[k] / shares[k] : (1 - rates[k]) / (1 - shares[k]);
          return clamp(
            (rates[r] / shares[r]) ** 0.65 * binary(5, foreign) ** 0.5 * binary(6, uncapped) ** 0.5,
            0.72,
            1.35,
          );
        },
      ];
    }),
  );
}
