// Feelings that build up over an auction and fade. They only colour a choice between things the
// desk could sensibly do anyway: every reading is clamped, none of them sees money, and pressure
// bids never ask for one. SYNTHETIC: the sizes below are design settings, not measurements.
import { clamp } from '../evidence';
import type { Mood } from './core';
import type { Traits } from './profiles';

export type Turn =
  | { type: 'won'; id: number; price: number; expected: number; wasTarget: boolean }
  /** `attachedRank` is the player's place in `attached`, or -1. */
  | { type: 'lost'; id: number; wasTarget: boolean; attachedRank: number }
  | { type: 'closed' };

export const calm = (): Mood => ({
  confidence: 0.5, urgency: 0, patience: 0.5, regret: 0, scarcity: 0, rivalry: 0, recovery: 0,
  attached: [],
});
/** One closed lot: halfway back to calm after ten. */
const FADE = 0.5 ** (1 / 10);
const feelings = [
  'confidence', 'urgency', 'patience', 'regret', 'scarcity', 'rivalry', 'recovery',
] as const;
const shift = (m: Mood, by: Partial<Record<(typeof feelings)[number], number>>, gone: number) => {
  const next = { ...m, attached: m.attached.filter((i) => i !== gone) };
  for (const k of feelings) next[k] = clamp(m[k] + (by[k] ?? 0));
  return next;
};

/** The players this desk has set its heart on, best first. Set by the planner. */
export const attach = (m: Mood, ids: readonly number[]): Mood => ({
  ...m, attached: [...new Set(ids)].slice(0, 3),
});

export function after(m: Mood, event: Turn, t: Traits): Mood {
  if (event.type === 'closed') {
    const rest = calm(),
      next = { ...m, attached: [...m.attached] };
    for (const k of feelings) next[k] = clamp(rest[k] + (m[k] - rest[k]) * FADE);
    return next;
  }
  if (event.type === 'won') {
    // Paying well over the going rate spoils part of the pleasure.
    const over = clamp(event.price / Math.max(1, event.expected) - 1);
    return shift(
      m,
      {
        confidence: (event.wasTarget ? 0.2 : 0.08) - 0.2 * over,
        urgency: event.wasTarget ? -0.25 : -0.1,
        regret: 0.3 * over,
        scarcity: -0.1,
        recovery: -0.2,
      },
      event.id,
    );
  }
  if (!event.wasTarget && event.attachedRank < 0) return shift(m, {}, event.id);
  // Losing the first choice hurts most; an adaptable desk moves on sooner.
  const hurt =
    (event.attachedRank < 0 ? 0.6 : 1 - 0.2 * Math.min(2, event.attachedRank)) *
    (1.25 - 0.5 * t.adaptability);
  return shift(
    m,
    {
      confidence: -0.12 * hurt,
      urgency: 0.5 * hurt,
      patience: -0.1 * hurt,
      regret: 0.25 * hurt,
      scarcity: 0.5 * hurt,
      rivalry: 0.3 * hurt,
      recovery: 0.5 * hurt,
    },
    event.id,
  );
}

/** 0 to 1: how pressed the desk feels to land somebody soon. */
export const urgencyOf = (m: Mood, t: Traits) =>
  clamp((0.5 * m.urgency + 0.25 * m.scarcity + 0.25 * m.recovery) * (1.25 - 0.5 * t.patience));
/** Milliseconds added to a desk's thinking time, within 250 either way. */
export const pace = (m: Mood, t: Traits) =>
  Math.round(
    250 *
      clamp(
        (2 * m.patience - 1 + 0.5 * m.regret - m.urgency - 0.5 * m.rivalry - (m.confidence - 0.5)) *
          (1.25 - 0.5 * t.discipline),
        -1,
        1,
      ),
  );
