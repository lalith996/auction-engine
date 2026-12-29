// Beliefs, moods and the decision itself, checked on fixtures and many random positions.
import assert from 'node:assert/strict';
import { fresh, hear, inflating, replyChance, rivalOf } from '../src/policy/beliefs';
import { decide, pressureWorth, type Question } from '../src/policy/conduct';
import {
  after, attach, calm, pace, urgencyOf,
} from '../src/policy/mood';
import {
  allFlags, whys, type Beliefs, type Mood, type Realism, type Seat, type Sold, type Stand, type View,
} from '../src/policy/core';
import { archetypes, traitsOf } from '../src/policy/profiles';
import { nextOffer, players, roles, teamIds, type Club } from '../src/pool';

let state = 27012026;
const rnd = () => (state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 4294967296;
const int = (lo: number, hi: number) => lo + Math.floor(rnd() * (hi - lo + 1));
const one = <T>(a: readonly T[]) => a[int(0, a.length - 1)]!;
const near = (a: number, b: number, by = 0.002) => assert(Math.abs(a - b) <= by, `${a} is not ${b}`);
const copy = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T;

const all = players.map((p) => p.id);
const ofRole = (r: number, n: number) => all.filter((i) => players[i]!.role === roles[r]).slice(0, n);
/** Four of every role: nothing essential is missing. */
const full = roles.flatMap((_, r) => ofRole(r, 4));
const seat = (club: Club, over: Partial<Seat> = {}): Seat => ({
  club, cash: 3610, ids: full, foreign: 4, legal: 3610, ...over,
});
function view(over: Partial<View> = {}, me: Partial<Seat> = {}): View {
  const club = over.club ?? 'DC';
  return {
    club, mode: 'mini', round: 0, lot: 8, id: 8, price: 260, ask: 280, leader: 'KKR', rival: club,
    bids: [], passed: [], me: seat(club, me), others: teamIds.filter((t) => t !== club).map((t) => seat(t)),
    ahead: [], called: 0, sales: [], worth: () => 400, ...over,
  };
}
const none = { affordable: -1, equivalent: -1, cheaper: -1 };
const stand = (over: Partial<Stand> = {}): Stand => ({
  lot: 8, id: 8, cricket: 263, market: 300, value: 263, legal: 0, planned: 0, safe: 900, cap: 263,
  priority: 0.3, emergency: false, completing: false, options: none, replace: 0.5, risk: 0.2,
  needs: [0, 0, 0, 0, 0], ...over,
});
const ask = (over: Partial<Question> = {}): Question => {
  const v = over.v ?? view();
  return {
    v, stand: stand(), traits: traitsOf(['opportunist']), mood: calm(), flags: allFlags,
    realism: 'competitive', pressed: false, erredAgo: 99, lead: 5000, reply: () => ({ q: 0.99, seen: 10 }),
    key: { seed: 'unit', club: v.club, round: v.round, lot: v.lot, id: v.id, call: 3 }, ...over,
  };
};

// ---------------------------------------------------------------- the DC and KKR regression
const first = decide(ask());
assert.deepEqual([first.kind, first.motive, first.state, first.price], ['bid', 'pressure', 'pressing', 280]);
assert.equal(decide(ask({ pressed: true })).kind, 'pass', 'only one push per lot');
const second = (over: Partial<Question> = {}) =>
  decide(ask({ v: view({ price: 300, ask: 320 }), reply: () => ({ q: 1, seen: 99 }), ...over }));
for (const pressed of [true, false]) assert.equal(second({ pressed }).kind, 'pass', '320 is always refused');
const refused: [string, Partial<Question>][] = [
  ['an ordinary answer rate', { reply: () => ({ q: 0.85, seen: 10 }) }],
  ['thin evidence', { reply: () => ({ q: 0.99, seen: 3.9 }) }],
  ['no legal answer', { lead: 299 }],
  ['a later round', { v: view({ round: 1 }) }],
  ['not on the floor', { v: view({ rival: 'MI' }) }],
  ['pressure off', { flags: { ...allFlags, pressure: false } }],
  ['a small purse', { v: view({}, { cash: 1600 }) }],
  ['a missing starter', { v: view({}, { ids: full.filter((i) => players[i]!.role !== players[8]!.role) }) }],
  ['a mistake on this lot', { erredAgo: 0 }],
  ['a true worth below the cap', { stand: stand({ value: 250 }) }],
  ['a worth above the cap (waiting is as good)', { stand: stand({ value: 400, cap: 255 }) }],
  ['no interest at all', { stand: stand({ value: 0, cap: 0 }) }],
  ['protected cash', { stand: stand({ safe: 270 }) }],
];
for (const [why, over] of refused) assert.equal(decide(ask(over)).kind === 'bid', false, why);

// ---------------------------------------------------------------- plain answers
const plain = (over: Partial<View>, s: Partial<Stand>, me: Partial<Seat> = {}) =>
  decide(ask({ v: view(over, me), stand: stand(s), reply: () => ({ q: 0, seen: 0 }) }));
assert.equal(plain({ leader: 'DC' }, {}).state, 'leading');
assert.equal(plain({ passed: ['DC'] }, { cap: 800 }).why, 'Already out');
assert.equal(plain({}, { cap: 800, lot: 7 }).kind, 'watch', 'a stale position never bids');
assert.equal(plain({ id: -1, ask: 0 }, { cap: 800 }).kind, 'watch');
assert.equal(plain({}, { cap: 290 }).state, 'evaluating');
assert.equal(plain({}, { cap: 400 }).state, 'pursuing');
assert.equal(plain({}, { cap: 800 }).state, 'interested');
assert.equal(plain({}, { cap: 290, emergency: true }).motive, 'emergency');
assert.equal(plain({}, { cap: 290, completing: true }).motive, 'completion');
assert.equal(plain({}, {}).state, 'withdrawing');
// A cap above `safe` breaks the contract. Even an emergency is then held to `safe`.
assert.equal(plain({}, { cap: 300, safe: 100, emergency: true }).why, 'Would break the protected budget');
assert.equal(plain({}, { options: { ...none, equivalent: 20 } }).state, 'pivoting');
assert.equal(plain({ rival: null }, {}).kind, 'watch');
assert.equal(plain({ rival: null }, { cap: 0 }).why, 'Not in our plans');
assert.equal(plain({ rival: null }, { safe: 270 }).why, 'Would break the protected budget');
assert.equal(plain({ rival: null }, {}, { legal: 0 }).why, 'No legal room');

// ---------------------------------------------------------------- random positions
const temper = Object.keys(archetypes);
const mood = (): Mood => ({
  confidence: rnd(), urgency: rnd(), patience: rnd(), regret: rnd(), scarcity: rnd(), rivalry: rnd(),
  recovery: rnd(), attached: rnd() < 0.5 ? [] : [1, 2],
});
const seen = { bid: 0, pass: 0, watch: 0, ordinary: 0, pressure: 0, error: 0, completion: 0, emergency: 0 };
let edges = 0;
const questions: Question[] = [];
for (let n = 0; n < 200_000; n++) {
  const club = one(teamIds),
    id = one(all),
    cash = int(100, 12000),
    legal = int(0, cash),
    safe = int(0, legal),
    base = players[id]!.base;
  let price = 0;
  for (let k = int(0, 25); k > 0; k--) price = nextOffer(base, price);
  const next = nextOffer(base, price),
    // Half of the positions sit close to the limit, where the interesting rules live.
    cap = Math.max(0, Math.min(safe, rnd() < 0.5 ? next + int(-30, 30) : int(0, safe))),
    leader = price ? one(teamIds) : null,
    rival = leader && rnd() < 0.7 ? one(teamIds.filter((t) => t !== leader)) : null;
  const v = view(
    { club, id, price, ask: next, leader, rival, lot: n % 300, round: one([0, 0, 0, 1, 2]) },
    { cash, legal, ids: rnd() < 0.2 ? [] : full },
  );
  const q = ask({
    v, traits: traitsOf([one(temper), one(temper)]), mood: mood(),
    stand: stand({
      lot: v.lot, id, safe, cap, value: Math.max(0, cap + int(-20, 60)),
      emergency: rnd() < 0.03, completing: rnd() < 0.05,
    }),
    flags: { ...allFlags, timing: rnd() < 0.9, mood: rnd() < 0.8 },
    realism: one<Realism>(['competitive', 'realistic', 'casual']),
    pressed: rnd() < 0.2, erredAgo: int(0, 60), lead: int(0, 12000),
    reply: () => ({ q: 0.97, seen: 6 }),
  });
  if (n < 40_000) questions.push(q);
  const p = decide(q);
  assert.deepEqual(decide(q), p, 'the same question has one answer');
  assert(whys.includes(p.why));
  seen[p.kind]++;
  if (p.kind === 'bid') {
    assert(p.price === next && next <= safe && next <= legal, 'protected cash was used');
    assert(leader !== club, 'bid against itself');
    seen[p.motive]++;
    if (!['pressure', 'error'].includes(p.motive)) assert(next <= cap, 'an ordinary bid over the cap');
  }
  if (p.kind === 'pass') assert.equal(rival, club, 'only the club on the floor steps back');
  if (p.motive === 'pressure') {
    assert(!q.pressed && v.round === 0 && rival === club && !q.stand.emergency && !q.stand.completing);
    assert(next > cap && next - cap <= Math.min(next - price, Math.floor(cash / 100)));
  }
  if (p.motive === 'error') {
    if (p.kind !== 'bid') seen.error++;
    assert(q.realism !== 'competitive' && q.erredAgo >= 20 && !q.pressed);
    assert(!q.stand.emergency && !q.stand.completing);
    assert(Math.abs(next - cap) <= Math.min(nextOffer(base, next) - next, 0.005 * cash));
    assert(p.kind !== 'watch', 'a slip nobody can record');
  }
  if (p.think) {
    assert(Number.isInteger(p.think) && p.think >= 250 && p.think < 1800, `think ${p.think}`);
    if (p.think < 260 || p.think >= 1790) edges++;
  }
}
assert(seen.pressure > 50 && seen.error > 50 && seen.emergency > 50 && seen.completion > 50);

// How often a close call goes wrong, and never two within twenty lots.
const slipped: Record<string, number> = {};
for (const realism of ['competitive', 'realistic', 'casual'] as Realism[]) {
  let wrong = 0;
  for (let lot = 0; lot < 40_000; lot++)
    wrong += Number(
      decide(ask({ v: view({ lot }), stand: stand({ lot, cap: 285 }), realism })).motive === 'error',
    );
  slipped[realism] = wrong / 40_000;
}
assert.equal(slipped.competitive, 0);
near(slipped.realistic!, 0.02, 0.004);
near(slipped.casual!, 0.05, 0.006);
let last = -99;
for (let lot = 0; lot < 3000; lot++) {
  const p = decide(
    ask({ v: view({ lot }), stand: stand({ lot, cap: 285 }), realism: 'casual', erredAgo: lot - last }),
  );
  if (p.motive !== 'error') continue;
  assert(lot - last >= 20);
  last = lot;
}

// Two equal desks never tie, with or without personal timing.
for (const timing of [true, false])
  for (let lot = 0; lot < 400; lot++) {
    const t = teamIds.map((club) => {
      const v = view({ club, lot, leader: null, rival: null, price: 0, ask: 200 });
      return decide(ask({ v, stand: stand({ lot }), flags: { ...allFlags, timing } })).think;
    });
    assert.equal(new Set(t).size, 10);
    if (!timing) assert(t.every((x) => x >= 900 && x <= 1200));
  }
// Timing and mood never change the answer itself.
for (const q of questions.slice(0, 5000)) {
  const a = decide(q),
    b = decide({ ...q, mood: mood(), flags: { ...q.flags, timing: false, mood: false } });
  assert.deepEqual({ ...a, think: 0 }, { ...b, think: 0 });
}

// ---------------------------------------------------------------- beliefs
const bid = (club: Club, price: number, displaced: Club | null) => ({ type: 'bid', club, price, displaced }) as const;
const pass = (club: Club, forced = false) => ({ type: 'pass', club, forced }) as const;
const close = { type: 'close' } as const;
{
  // MI answers four times and then lets go.
  const b = fresh(),
    v = view();
  for (const p of [200, 300, 400, 420]) {
    hear(b, v, bid('KKR', p, 'MI'));
    hear(b, v, bid('MI', p + 10, 'KKR'));
  }
  hear(b, v, bid('KKR', 440, 'MI'));
  hear(b, v, pass('MI'));
  hear(b, v, close);
  assert.deepEqual(b.clubs.MI, [4, 1, 0, v.lot]);
  assert.equal(b.awaiting, null);
  assert.deepEqual(copy(b), b);
}
{
  // Silence is kept apart: it lowers the chance, but never counts as a refusal or as evidence.
  const b = fresh(),
    v = view();
  hear(b, v, bid('KKR', 400, 'MI'));
  hear(b, v, bid('MI', 420, 'KKR'));
  hear(b, v, close);
  const before = replyChance(b, v, 'MI');
  for (let k = 0; k < 6; k++) {
    hear(b, v, bid('KKR', 400, 'MI'));
    // After the hammer the view has no player and one more lot closed.
    hear(b, view({ id: -1, lot: v.lot + 1 }), close);
  }
  assert.equal(b.clubs.MI![1], 0);
  assert.equal(b.clubs.MI![2], 6);
  const now = replyChance(b, v, 'MI');
  assert(now.q < before.q && now.q > 0);
  near(now.seen, before.seen);
}
{
  // Nothing is learnt when there was no free choice, or when a third club took the chance away.
  const b = fresh();
  const poor = view({ others: teamIds.filter((t) => t !== 'DC').map((t) => seat(t, { legal: 410 })) });
  hear(b, poor, bid('KKR', 400, 'MI'));
  assert.equal(b.awaiting, null);
  hear(b, poor, close);
  hear(b, view(), bid('KKR', 400, 'MI'));
  hear(b, view(), pass('MI', true));
  hear(b, view(), close);
  hear(b, view(), bid('KKR', 400, 'MI'));
  hear(b, view(), bid('GT', 420, null));
  hear(b, view(), close);
  assert.deepEqual(b, fresh());
}
{
  // Half-life, and falling back on the room.
  const b = fresh();
  assert.deepEqual(replyChance(b, view(), 'MI'), { q: 0.5, seen: 0 });
  hear(b, view({ lot: 10 }), bid('KKR', 400, 'MI'));
  hear(b, view({ lot: 10 }), bid('MI', 420, 'KKR'));
  hear(b, view({ lot: 10 }), pass('KKR'));
  hear(b, view({ lot: 10 }), close);
  near(replyChance(b, view({ lot: 10 }), 'MI').seen, 1);
  near(replyChance(b, view({ lot: 34 }), 'MI').seen, 0.5);
  near(replyChance(b, view({ lot: 58 }), 'MI').seen, 0.25);
  const q = (club: Club) => replyChance(b, view({ lot: 10 }), club).q;
  assert(q('MI') > q('GT') && q('GT') > q('KKR'));
}
// A whole auction's worth of behaviour: small, plain, and right about who answers.
const book = fresh(),
  sales: Sold[] = [];
const habit = (c: Club) => 0.35 + 0.06 * teamIds.indexOf(c);
let slowest = 0;
for (let lot = 0; lot < 300; lot++) {
  const id = one(all),
    worth = int(60, 1500),
    [a, z] = [one(teamIds), one(teamIds)];
  if (a === z) continue;
  const v = view({ lot, id, sales, worth: () => worth });
  let price = Math.round(worth * (0.4 + 0.6 * rnd())),
    leader = a,
    other = z,
    open = true;
  hear(book, v, bid(a, price, null));
  while (open) {
    price = nextOffer(30, price);
    hear(book, v, bid(other, price, leader));
    [leader, other] = [other, leader];
    if (rnd() > habit(other)) {
      open = false;
      if (rnd() < 0.7) hear(book, v, pass(other));
    }
  }
  const began = performance.now();
  hear(book, v, close);
  slowest = Math.max(slowest, performance.now() - began);
  sales.push({ id, price, winner: leader, round: 0, value: worth, bidders: [leader, other] });
}
const size = JSON.stringify(book).length;
assert(size < 1024, `beliefs take ${size} bytes`);
assert.deepEqual(copy(book), book);
// Runs prices up and lets go, against clubs that sometimes win and sometimes lose.
const past: Sold[] = [];
for (let k = 0; k < 40; k++) {
  const pusher = k % 2 === 0,
    [w, l] = [teamIds[k % 9]!, pusher ? 'SRH' : teamIds[(k + 4) % 9]!] as [Club, Club];
  past.push({ id: k, price: 600, winner: w, round: 0, value: 400, bidders: [w, l] });
}
const history = view({ sales: past, lot: 40 }),
  signs = teamIds.map((t) => inflating(fresh(), history, t));
assert.equal(Math.max(...signs), signs[teamIds.indexOf('SRH')]);
assert(signs[teamIds.indexOf('SRH')]! > 0.4 && signs.every((s) => s >= 0 && s <= 1));
const cheap = view({ sales: past.map((s) => ({ ...s, price: 200 })), lot: 40 });
assert(teamIds.every((t) => inflating(fresh(), cheap, t) === 0), 'losing cheap lots is not inflating');
assert(teamIds.every((t) => inflating(fresh(), view(), t) === 0));

{
  // It learns who really answers: habit() rises from the first club to the last.
  const q = teamIds.map((c) => replyChance(book, view({ lot: 300 }), c).q),
    mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length;
  assert(mean(q.slice(5)) > mean(q.slice(0, 5)) + 0.1);
}
const about = rivalOf(book, view({ lot: 300, sales, ahead: all.slice(20, 200) }), 'SRH');
near(about.wants.reduce((n, w) => n + w.value, 0), 1, 1e-9);
assert(about.next.length <= 3 && about.next.every((i) => players[i]!.role === players[8]!.role));
assert(about.needs.every((n) => n === 0));
assert.equal(rivalOf(fresh(), view(), 'MI').style, 'Too early to say');
assert.equal(rivalOf(book, history, 'SRH').style, 'Runs prices up, then lets go');
{
  // Equal purses: one place more or less must not make a club look poor.
  const flex = (n: number) =>
    rivalOf(fresh(), view({}, { ids: all.slice(0, n) }), 'DC').flexibility;
  assert(flex(18) / flex(16) > 1 && flex(18) / flex(16) < 1.35);
  assert.equal(flex(25), 0);
}
const blank = rivalOf(fresh(), view({}, { ids: [] }), 'DC');
assert.deepEqual(blank.needs, [2, 1, 1, 2, 1]);
assert(rivalOf(book, view({ lot: 300, sales }), 'SRH').persistence.spread < blank.persistence.spread);

// ---------------------------------------------------------------- moods
const t0 = traitsOf([]);
{
  let m = after(calm(), { type: 'lost', id: 5, wasTarget: true, attachedRank: 0 }, t0);
  const [urgency, regret, sure] = [m.urgency, m.regret, 0.5 - m.confidence];
  assert(urgency > 0 && urgencyOf(m, t0) > urgencyOf(calm(), t0));
  for (let k = 0; k < 10; k++) m = after(m, { type: 'closed' }, t0);
  near(m.urgency, urgency / 2);
  near(m.regret, regret / 2);
  near(0.5 - m.confidence, sure / 2);
  assert.deepEqual(attach(calm(), [4, 4, 5, 6, 7]).attached, [4, 5, 6]);
  assert.deepEqual(
    after(attach(calm(), [4, 5]), { type: 'won', id: 4, price: 9, expected: 9, wasTarget: true }, t0).attached,
    [5],
  );
}
for (let run = 0; run < 400; run++) {
  const t = traitsOf([one(temper), one(temper)]);
  let m = calm();
  for (let k = 0; k < 60; k++) {
    const old = copy(m),
      id = int(0, 9),
      e = one([
        { type: 'won', id, price: int(20, 900), expected: int(0, 500), wasTarget: rnd() < 0.5 },
        { type: 'lost', id, wasTarget: rnd() < 0.7, attachedRank: int(-1, 2) },
        { type: 'closed' },
      ] as const);
    const next = after(attach(m, [id, 3, 4]), e, t);
    assert.deepEqual(m, old, 'the earlier mood is left alone');
    m = next;
    for (const x of Object.values(m)) if (typeof x === 'number') assert(x >= 0 && x <= 1);
    assert(m.attached.length <= 3);
    const [u, p] = [urgencyOf(m, t), pace(m, t)];
    assert(u >= 0 && u <= 1);
    assert(Number.isInteger(p) && Math.abs(p) <= 250);
  }
}

// ---------------------------------------------------------------- speed and what pressure is worth
const time = (n: number, fn: (i: number) => void) => {
  const began = performance.now();
  for (let i = 0; i < n; i++) fn(i);
  return +((1000 * (performance.now() - began)) / n).toFixed(2);
};
const late = view({ lot: 300, sales, ahead: all.slice(0, 300) });
const speed = {
  decide: time(40_000, (i) => decide(questions[i]!)),
  replyChance: time(20_000, () => replyChance(book, late, 'MI')),
  rivalOf: time(5000, (i) => rivalOf(book, late, teamIds[i % 10]!)),
  // A new array every time, so the running count of sales is never reused.
  rivalOfCold: time(1000, (i) => rivalOf(book, { ...late, sales: [...sales] }, teamIds[i % 10]!)),
  closeSlowest: +(1000 * slowest).toFixed(2),
};
assert(speed.decide < 100 && speed.rivalOfCold < 300);
/** The answer rate above which a push `loss` lakhs past the limit pays, for a fearless desk. */
const breakEven = (step: number, loss: number) => {
  for (let q = 0; q <= 1; q += 0.001) if (pressureWorth(q, step, loss, 1) > 0) return +q.toFixed(3);
  return null;
};
console.log('Conduct, beliefs and moods hold', { ...seen, clampEdges: edges });
console.log('Slip rate on close calls', slipped);
console.log('Beliefs after 300 lots', { bytes: size, cells: Object.keys(book.clubs).length });
console.log('Microseconds per call', speed);
console.log('Answer rate a push needs', {
  'step 20': Object.fromEntries([1, 2, 5, 10, 17, 20].map((l) => ['loss ' + l, breakEven(20, l)])),
  'step 25': Object.fromEntries([1, 2, 5, 10, 17, 25].map((l) => ['loss ' + l, breakEven(25, l)])),
  'step 5 or 10': [breakEven(5, 1), breakEven(10, 1)],
});
console.log('Chance of an answer learnt in 300 lots (true, estimated, seen)',
  teamIds.map((c) => {
    const { q, seen: n } = replyChance(book, view({ lot: 300 }), c, 8, 400);
    return [c, +habit(c).toFixed(2), +q.toFixed(2), +n.toFixed(1)].join(' ');
  }),
);
