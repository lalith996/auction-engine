import type { Engine } from './engine';
import { versions } from './policy/core';

/**
 * An auction ends with the rivals it began with. Saves from before the choice have neither mark and
 * stay with the original engine; one from another version, or without its desks, cannot go on.
 */
const sameRivals = (e: Engine) =>
  e.g.policy === undefined && !e.desks
    ? true
    : versions.some((v) => v === e.g.policy) && e.desks?.version === e.g.policy;
/** Mega auctions saved before the 59-set list had retentions and other lots: they cannot go on. */
export const playable = (e: Engine | null) =>
  !!e?.g?.teams?.[e.g.humans[0]!] &&
  Array.isArray(e.g.sold) &&
  !(e.g.mode === 'mega' && 'rtm' in e.g.teams[e.g.humans[0]!]) &&
  sameRivals(e);
