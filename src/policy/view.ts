// The only place where a bidding desk touches the game. It copies out public facts and the desk's
// own squad; plans, beliefs and limits of other desks cannot be reached from a View.
import { ask, limit, marketValue, onFloor, type Game } from '../engine';
import { count, teamIds, type Club } from '../pool';
import type { Seat, Sold, View } from './core';

/** Second recall: the engine opens no round after it. */
export const LAST_ROUND = 3;

type Room = Omit<View, 'club' | 'me' | 'others'> & { seats: readonly Seat[] };
const rooms = new WeakMap<Game, { key: string; room: Room }>();
const history = new WeakMap<Game, { n: number; sales: Sold[] }>();

function sales(g: Game) {
  const hit = history.get(g);
  if (hit?.n === g.sold.length) return hit.sales;
  const list = g.sold.map((s) => ({
    id: s.id,
    price: s.price,
    winner: s.winner,
    round: s.round,
    value: s.value ?? marketValue(g, s.id),
    bidders: s.bidders ?? [],
  }));
  history.set(g, { n: g.sold.length, sales: list });
  return list;
}
/** Facts every desk shares. They change only with the public state, so one copy serves all ten. */
function look(g: Game): Room {
  const key = [g.phase, g.round, g.sold.length, g.queue.length, g.bids.length, g.passed.length].join();
  const hit = rooms.get(g);
  if (hit?.key === key) return hit.room;
  const live = g.phase === 'bid' || g.phase === 'sealed',
    id = live ? (g.queue[0] ?? -1) : -1,
    // Between lots the head of the queue is still to come, except while its hammer is falling.
    next = live || g.phase === 'hammer' ? 1 : 0,
    floor = live ? onFloor(g) : [];
  const room: Room = {
    mode: g.mode,
    round: g.round,
    lot: g.sold.length,
    id,
    price: g.price,
    ask: id < 0 ? 0 : ask(g),
    leader: live ? g.leader : null,
    rival: floor[1] ?? null,
    bids: g.bids,
    passed: g.passed,
    seats: teamIds.map((club) => {
      const team = g.teams[club];
      return {
        club,
        cash: team.cash,
        ids: team.ids,
        foreign: count(team.ids, (p) => p.foreign),
        legal: id < 0 ? 0 : limit(team, id),
      };
    }),
    // Nobody can be called back after the last recall, so names not called by then are gone.
    ahead: [...g.queue.slice(next), ...(g.round >= LAST_ROUND ? [] : g.pending)],
    called: Math.max(0, g.queue.length - next),
    sales: sales(g),
    worth: (i) => marketValue(g, i),
  };
  rooms.set(g, { key, room });
  return room;
}
export function viewOf(g: Game, club: Club): View {
  const { seats, ...shared } = look(g);
  return {
    ...shared,
    club,
    me: seats.find((s) => s.club === club)!,
    others: seats.filter((s) => s.club !== club),
  };
}
