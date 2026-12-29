// Decision records, packed as numbers so that a whole room's history stays small. They hold
// calculated facts only: nothing here is written by a language model.
import { roles } from '../pool';
import { whys, type Motive, type Proposal, type Stand, type State, type Why } from './core';

const states: State[] = [
  'observing', 'interested', 'waiting', 'evaluating', 'pursuing', 'leading', 'reconsidering',
  'pressing', 'withdrawing', 'pivoting', 'emergency', 'completing',
];
const motives: Motive[] = ['ordinary', 'pressure', 'error', 'completion', 'emergency'];
const kinds: Proposal['kind'][] = ['bid', 'pass', 'watch'];
export const TRACE = 16,
  NOTES = 30;

export type Decision = {
  lot: number;
  id: number;
  ask: number;
  cricket: number;
  market: number;
  value: number;
  cap: number;
  safe: number;
  /** Money kept for a legal squad and for a competitive one. */
  legal: number;
  planned: number;
  alternative: number;
  cheaper: number;
  replace: number;
  priority: number;
  risk: number;
  /** Places still wanted, by role. */
  needs: number[];
  /** Chance the rival answers, or null when it was not estimated. */
  reply: number | null;
  think: number;
  state: State;
  kind: Proposal['kind'];
  motive: Motive;
  why: Why;
  /** Filled in when the lot closes: price, and whether this club signed the player. */
  sold: number | null;
  won: boolean;
};
export function pack(s: Stand, ask: number, p: Proposal): number[] {
  return [
    s.lot, s.id, ask, s.cricket, s.market, s.value, s.cap, s.safe, s.legal, s.planned,
    s.options.equivalent >= 0 ? s.options.equivalent : s.options.affordable, s.options.cheaper,
    Math.round(100 * s.replace), Math.round(100 * s.priority), Math.round(100 * s.risk),
    s.needs.reduce((n, x) => n * 4 + Math.min(3, x), 0),
    p.reply < 0 ? -1 : Math.round(100 * p.reply), p.think,
    states.indexOf(p.state) * 100 + kinds.indexOf(p.kind) * 10 + motives.indexOf(p.motive),
    whys.indexOf(p.why),
  ];
}
export function unpack(row: number[]): Decision {
  const at = (i: number) => row[i] ?? 0;
  const needs = roles.map((_, r) => Math.floor(at(15) / 4 ** (roles.length - 1 - r)) % 4);
  return {
    lot: at(0), id: at(1), ask: at(2), cricket: at(3), market: at(4), value: at(5), cap: at(6),
    safe: at(7), legal: at(8), planned: at(9), alternative: at(10), cheaper: at(11),
    replace: at(12) / 100, priority: at(13) / 100, risk: at(14) / 100, needs,
    reply: at(16) < 0 ? null : at(16) / 100, think: at(17),
    state: states[Math.floor(at(18) / 100)], kind: kinds[Math.floor(at(18) / 10) % 10],
    motive: motives[at(18) % 10], why: whys[at(19)],
    sold: row.length > 20 ? at(20) : null, won: at(21) === 1,
  };
}
export function push(list: number[][], row: number[], most: number) {
  list.push(row);
  if (list.length > most) list.splice(0, list.length - most);
}
/** Keeps every signing and, of the rest, the contests that mattered most. */
export function note(list: number[][], row: number[], price: number, won: boolean) {
  list.push([...row, price, Number(won)]);
  if (list.length <= NOTES) return;
  let least = -1;
  for (let i = 0; i < list.length; i++)
    if (!list[i][21] && (least < 0 || list[i][5] < list[least][5])) least = i;
  list.splice(Math.max(0, least), 1);
}
