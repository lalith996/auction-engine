// Policy experiments for local-v3 only. Both objectives constrain one shared buy/pass
// comparison. Committee members supply evidence in their own units, never ten votes.
import { bestXI, coach, xiMinimum } from '../committee';
import { players, roles } from '../pool';
import { RUN_PLACED } from '../scouts';
import { MAX_FOREIGN, MAX_SQUAD, MIN_SQUAD } from './budget';
import type { Economy, View } from './core';
import { breakEven, fieldOf, outlook, RESERVE, STARTER, withPlayer, type Outlook } from './horizon';
import type { Kit } from './valuation';

type Context = {
  v: View; kit: Kit; eco: Economy; prices: Float64Array; quality: Float64Array;
  cover: Float64Array; lost: Outlook; floor: number; safe: number; value: number;
  market: number; legalReserve: number; planned: number; details: boolean;
};
type Proposal = {
  state: string; limit: number; alternative?: Outlook; excluded?: number;
  alternativeLimit?: number; tactical?: number;
};
const counts = (ids: readonly number[]) =>
  roles.map((role) => ids.reduce((n, i) => n + Number(players[i].role === role), 0));
const sheets = new WeakMap<readonly number[], ReturnType<typeof coach>>();
function assessment({ v, kit }: Context) {
  const ids = v.me.ids;
  let sheet = sheets.get(ids);
  if (!sheet || sheet.stamp !== ids.join(',')) {
    sheet = coach({ ids: [...ids], held: [], cash: 0 }, kit.scouts);
    sheets.set(ids, sheet);
  }
  const impact = sheet.impact(v.id);
  return { sheet, impact };
}
type Assessment = ReturnType<typeof assessment>;
type Objective = (c: Context, a: Assessment, gap: number) => Proposal;

// Additional risk tolerance changes only disputed evidence and prospective development.
// Confidence is sample support, not a claimed prediction interval. SYNTHETIC coefficients.
export function interpretation(kit: Kit, i: number) {
  const t = kit.traits, b = kit.book;
  const upside = Math.max(0, b.promise[i] - b.ability[i]);
  return (0.2 * (t.youth - t.experience) * upside +
    0.12 * (t.nerve - t.discipline) * b.risk[i] * Math.max(0, b.ability[i]));
}

const mini: Objective = (c, { sheet, impact }, gap) => {
  const { v, kit, eco, value, lost } = c;
  if (!sheet.xi || gap < 0) return { state: 'SCARCITY_RESPONSE', limit: value };
  const id = v.id, p = players[id], skill = kit.lineup.skills[id];
  const usable = Math.max(0, RUN_PLACED * skill.alone - kit.lineup.overlap(v.me.ids)[id]);
  // The legal score and innings assignment measure the same skill. Use the binding
  // one for a starter, then count only the change in the seven separate reserves.
  const core = Math.min(impact.gain, usable);
  // A player who cannot deliver the projected starter upgrade also cannot reliably
  // release that incumbent for the bench. Scale the displacement credit by the
  // fraction of the upgrade we can use. A direct reserve needs no displacement.
  const release = impact.gain > 0 ? core / impact.gain : 1;
  const points = STARTER * core + RESERVE * Math.max(0, impact.depth) * release;
  // A first reserve protects against losing the only legal XI. The horizon already
  // prices that contingency. Otherwise refuse to turn surplus into a depth premium.
  const ceiling = gap === 0 ? value : p.base + eco.point * points;
  const state = v.me.ids.length === MAX_SQUAD - 1 ? 'FINAL_OPPORTUNITY'
    : !points && gap > 0 ? 'SQUAD_SATISFACTION'
    : lost.cost + c.market < v.me.cash ? 'SURPLUS_CAPITAL'
    : c.safe < c.market ? 'BUDGET_RECOVERY'
    : kit.mood.recovery > 0.25 ? 'REPLACEMENT_SEARCH' : 'PRECISION_RECRUITMENT';
  return { state, limit: Math.min(value, ceiling), tactical: usable };
};

const mega: Objective = (c, { sheet }, gap) => {
  const { v, value, market, lost, quality, cover, prices, floor, kit } = c;
  const { ids, cash } = v.me, id = v.id;
  const state = !ids.length ? 'FOUNDATION_BUILDING'
    : v.me.foreign >= MAX_FOREIGN - 1 && !players[id].foreign ? 'DOMESTIC_CORE'
    : c.safe < market ? 'FINANCIAL_RECOVERY'
    : sheet.xi && gap >= 0 ? 'DEPTH_BUILDING'
    : ids.length < MIN_SQUAD ? 'BALANCED_CONSTRUCTION' : 'SQUAD_COMPLETION';
  // Run an additional paired portfolio when this bid would displace at least one
  // average future starter. Assume the most expensive planned signing is lost.
  const excluded = lost.buys.reduce((a, i) => a < 0 || prices[i] > prices[a] ? i : a, -1);
  if (excluded < 0 || Math.min(value, c.safe) < cash / Math.max(1, 11 - ids.length))
    return { state, limit: value };
  const pool = v.ahead.filter((i) => i !== excluded);
  const field = fieldOf(ids, pool, quality, prices, cash, cover);
  const backup = outlook(field, cash, floor);
  if (backup.starters < 11 || backup.cost > cash)
    return { state: 'EMERGENCY_RECONSTRUCTION', limit: value };
  const alt = breakEven(withPlayer(field, id, quality[id], cover[id]), backup, cash, floor, true);
  // Robust reservation price. Only downside matters. Exposure to losing a target
  // rises with financially eligible competitors, with a prior of one equal bidder.
  const bidders = v.others.filter((s) => s.cash >= prices[excluded] &&
    s.ids.length < MAX_SQUAD && (!players[excluded].foreign || s.foreign < MAX_FOREIGN)).length;
  const risk = bidders / (1 + bidders) * (0.5 + 0.5 * kit.traits.discipline);
  const limit = value - risk * Math.max(0, value - alt);
  return { state: 'MARQUEE_ACQUISITION', limit, alternative: backup, excluded, alternativeLimit: alt };
};
const engines: Record<View['mode'], Objective> = { mini, mega };

export function strategy(c: Context) {
  const { v, kit, lost, market, safe } = c;
  const id = v.id, role = roles.indexOf(players[id].role), own = counts(v.me.ids);
  const gap = own[role] - xiMinimum[role];
  const a = assessment(c);
  const plan = engines[v.mode](c, a, gap);
  const limit = Math.max(0, Math.floor(plan.limit));
  if (!c.details) return { limit, state: plan.state };
  const { sheet, impact } = a;
  const updated = impact.gain > 0 ? bestXI([...v.me.ids, id], kit.scouts) : null;
  const displaced = updated ? sheet.xi?.ids.filter((i) => !updated.ids.includes(i)) ?? [] : [];
  const job = gap < 0 ? 'required starter' : impact.gain > 0 ? 'XI upgrade'
    : !sheet.xi ? 'foundation option' : impact.addsCover ? 'injury cover'
    : impact.depth > 0 ? 'reserve upgrade' : plan.tactical ? 'tactical alternative' : 'duplicate';
  const portfolio = (o: Outlook) => ({
    cost: Math.round(o.cost), starters: o.starters, buys: o.buys, value: o.value,
    exposure: roles.map((r) => Math.round(o.buys.reduce((sum, i) =>
      sum + (players[i].role === r ? c.prices[i] : 0), 0))),
    overseas: o.buys.filter((i) => players[i].foreign).length,
  });
  const gaps = own.map((n, r) => {
    const spare = n - xiMinimum[r];
    return spare < 0 ? 'CRITICAL' : spare === 0 ? 'HIGH' : spare === 1 ? 'MEDIUM'
      : spare === 2 ? 'LOW' : spare === 3 ? 'OPTIONAL' : 'SATURATED';
  });
  const skill = kit.lineup.skills[id];
  const trigger: Record<string, string> = {
    FOUNDATION_BUILDING: 'The squad is empty.',
    MARQUEE_ACQUISITION: 'The outlay could displace another starting player.',
    DOMESTIC_CORE: 'At most one overseas squad place remains.',
    FINANCIAL_RECOVERY: 'Our protected budget leaves less than the expected cost.',
    BUDGET_RECOVERY: 'The price we expect exceeds our safe spending limit.',
    SURPLUS_CAPITAL: 'The plan leaves more cash than this signing is expected to cost.',
    EMERGENCY_RECONSTRUCTION: 'The fallback plan cannot fund a complete eleven.',
    FINAL_OPPORTUNITY: 'Only one squad place remains.',
    SCARCITY_RESPONSE: 'We still lack a legal eleven or a required role.',
    SQUAD_SATISFACTION: 'The role has cover and no measured upgrade remains.',
    REPLACEMENT_SEARCH: 'We recently missed a priority signing.',
    PRECISION_RECRUITMENT: 'We are comparing this player with our existing eleven.',
    DEPTH_BUILDING: 'We have a legal eleven and already cover this role.',
    BALANCED_CONSTRUCTION: 'We still need to build the minimum squad.',
    SQUAD_COMPLETION: 'The squad has reached its minimum size.',
  };
  const detail = {
    trigger: trigger[plan.state],
    state: plan.state, role: job, gap: gaps[role], gaps, displaced,
    xiGain: sheet.xi ? impact.gain : null, benchGain: sheet.xi ? impact.depth : null,
    tactical: plan.tactical, investmentLimit: limit, remainingSlots: MAX_SQUAD - v.me.ids.length,
    overseasSlots: MAX_FOREIGN - v.me.foreign, leadership: null,
    alternatives: [portfolio(lost), ...(plan.alternative ? [portfolio(plan.alternative)] : [])],
    excluded: plan.excluded, alternativeLimit: plan.alternativeLimit,
    committee: {
      owner: { discipline: kit.traits.discipline, nerve: kit.traits.nerve },
      director: { job, gap: gaps[role] }, headCoach: { displaced, completes: impact.completes },
      battingCoach: { runsByPlace: skill.bat }, bowlingCoach: { runs: skill.balls * skill.bowl, balls: skill.balls },
      scout: { ability: kit.book.ability[id], support: kit.book.sure[id] },
      analyst: { horizonLakh: c.value, passPoints: lost.value },
      finance: { cash: v.me.cash, legalMaximum: v.me.legal, protected: c.legalReserve,
        competitive: c.planned, safe, idleIfPassed: Math.max(0, v.me.cash - Math.round(lost.cost)) },
      market: { planningPrice: Math.round(market), lakhPerPoint: c.eco.point },
      strategist: { state: plan.state, limit },
    },
    explanation: v.me.legal < players[id].base ? 'We cannot legally meet the reserve price.'
      : safe < limit ? 'We need the remaining money to complete the squad.'
      : limit < Math.floor(c.value) && v.mode === 'mini'
      ? 'We limited spending to what the player adds to our eleven and its reserves.'
      : limit < Math.floor(c.value) ? 'We kept more money in case our most expensive alternative goes elsewhere.'
      : 'We compared signing this player with spending the money on the remaining pool.',
  };
  return { limit, state: plan.state, detail };
}
