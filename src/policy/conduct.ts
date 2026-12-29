// The moment of decision. Everything slow was worked out when the lot opened, so a call is only a
// few comparisons against the prepared Stand. Every bid leaves through `bid` below, which refuses
// anything beyond protected cash; no other path can produce one.
import { nextOffer, players, roles, teamIds } from '../pool';
import { clamp } from '../evidence';
import { xiMinimum } from '../committee';
import {
  draw, type Flags, type Key, type Mood, type Motive, type Proposal, type Realism, type Stand,
  type State, type View, type Why,
} from './core';
import type { Traits } from './profiles';
import { pace } from './mood';

export type Question = {
  v: View;
  stand: Stand;
  traits: Traits;
  mood: Mood;
  flags: Flags;
  realism: Realism;
  key: Key;
  /** This desk has already made a pressure bid on this lot. */
  pressed: boolean;
  /** Lots closed since this desk last misjudged a call; large when it never has. */
  erredAgo: number;
  /** Chance that the leader answers a bid at the current ask. Asked only when it matters. */
  reply: () => { q: number; seen: number };
  /** What the leader could still legally pay. */
  lead: number;
};
/** Clubs that share the benefit when one club is made to spend more. */
const SHARED = teamIds.length - 1;
/** A pressure bid must be worth at least one lakh on average. */
const FRICTION = 1;
export const slips: Record<Realism, number> = { competitive: 0, realistic: 0.02, casual: 0.05 };

/**
 * Expected worth in lakhs of one bid past our own limit. If the leader answers, it spends one more
 * step, and that weakens one rival out of nine, so a ninth of the step is what it is worth to us.
 * Nervous desks count on less. If it does not answer, we own the player and lose `loss`.
 */
export const pressureWorth = (q: number, step: number, loss: number, nerve: number) =>
  (q * step * clamp(0.5 + nerve)) / SHARED - (1 - q) * loss - FRICTION;

/** Milliseconds of thought. The last digit differs between clubs, so two desks can never tie. */
function ponder(x: Question, eager: boolean) {
  const { v, stand, traits: t, key } = x;
  const digit = (teamIds.indexOf(v.club) + key.lot + key.call) % 10;
  const chance = draw(key, 'think');
  if (!x.flags.timing) return 900 + 10 * Math.floor(30 * chance) + digit;
  const near = v.ask / Math.max(1, stand.cap);
  let ms = 600 + 300 * (0.5 - t.speed) + 150 * (t.patience - 0.5) + 350 * chance;
  if (x.flags.mood) ms += pace(x.mood, t);
  // Hesitate around the limit, on either side of it. Easy calls and desperate ones go quickly.
  if (eager) ms -= 250;
  else ms += 500 * clamp(1 - Math.abs(near - 1) / 0.3) - 200 * clamp(1 - 2 * near);
  if (x.realism === 'casual') ms *= 1.2;
  return 10 * Math.floor(clamp(ms, 250, 1790) / 10) + digit;
}

export function decide(x: Question): Proposal {
  const { v, stand } = x,
    me = v.club,
    cash = v.me.cash;
  const say = (
    kind: Proposal['kind'], state: State, motive: Motive, why: Why, think = 0, reply = -1,
  ): Proposal => ({ club: me, kind, price: kind === 'bid' ? v.ask : 0, think, state, motive, why, reply });

  if (v.leader === me) return say('watch', 'leading', 'ordinary', 'Already leading');
  if (v.passed.includes(me)) return say('watch', 'observing', 'ordinary', 'Already out');
  // A position prepared for another lot says nothing about this one.
  if (v.id < 0 || stand.id !== v.id || stand.lot !== v.lot)
    return say('watch', 'observing', 'ordinary', 'Not in our plans');

  const ask = v.ask,
    most = Math.min(stand.safe, v.me.legal),
    cap = Math.min(stand.cap, most),
    held = v.rival === me,
    mandatory = stand.emergency || stand.completing;
  const think = ponder(x, mandatory);

  const no = (motive: Motive, why?: Why): Proposal => {
    const other = stand.options.equivalent >= 0;
    const reason: Why =
      why ??
      (ask > v.me.legal
        ? 'No legal room'
        : ask > stand.safe
          ? 'Would break the protected budget'
          : cap <= 0
            ? 'Not in our plans'
            : other
              ? 'Similar player still to come'
              : 'Above our maximum');
    if (!held) return say('watch', 'observing', motive, reason, think);
    return say('pass', other ? 'pivoting' : 'withdrawing', motive, reason, think);
  };
  const bid = (state: State, motive: Motive, why: Why, reply = -1): Proposal =>
    ask <= most ? say('bid', state, motive, why, think, reply) : no('ordinary');

  const step = nextOffer(players[v.id].base, ask) - ask;
  const willing = ask <= cap;

  // One step either side of the limit, and only when nothing depends on it. Letting go too early
  // needs the floor: elsewhere it would be a silent "watch" that nobody could count or limit.
  const chance = x.flags.errors ? slips[x.realism] : 0;
  if (
    chance > 0 &&
    cap > 0 &&
    ask <= most &&
    (held || !willing) &&
    Math.abs(ask - cap) <= Math.min(step, 0.005 * cash) &&
    x.erredAgo >= 20 &&
    !x.pressed &&
    !mandatory &&
    !essential(v) &&
    draw(x.key, 'error') < chance
  )
    return willing
      ? no('error', 'Close call, misjudged')
      : bid('evaluating', 'error', 'Close call, misjudged');

  if (willing) {
    if (stand.emergency) return bid('emergency', 'emergency', 'Only this player completes the squad');
    if (stand.completing) return bid('completing', 'completion', 'Fills a place at the minimum price');
    const state = ask + step > cap ? 'evaluating' : ask < cap / 2 ? 'interested' : 'pursuing';
    return bid(state, 'ordinary', 'Below our maximum');
  }

  // Pressure: a real offer we would rather lose. `cap` is where buying and waiting are equally
  // good, so measuring from it also charges for the alternative we would give up.
  const loss = ask - Math.min(stand.value, cap);
  if (
    x.flags.pressure &&
    held &&
    v.leader &&
    v.round === 0 &&
    cap > 0 &&
    ask <= most &&
    !x.pressed &&
    x.erredAgo > 0 &&
    !mandatory &&
    loss <= Math.min(ask - v.price, Math.floor(0.01 * cash)) &&
    x.lead >= ask + step &&
    !essential(v)
  ) {
    const { q, seen } = x.reply();
    if (seen >= 4 && pressureWorth(q, step, loss, x.traits.nerve) > 0)
      return bid('pressing', 'pressure', 'Room is likely to answer, and we can live with winning', q);
  }
  return no('ordinary');
}

/** The squad still lacks a starter in this player's role. */
function essential(v: View) {
  const role = players[v.id].role;
  let have = 0;
  for (const i of v.me.ids) if (players[i].role === role) have++;
  return have < xiMinimum[roles.indexOf(role)];
}
