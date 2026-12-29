// Interviews. The reporter asks about things that really happened in this auction, and the only
// person ever quoted is you. Your answers change the headlines, never the bidding.
import { players, franchises, money, roles, count, teamIds, type Club } from './pool';
import type { Game, Sale } from './engine';

/** How an answer sounds. The closing headline follows the tone you used most. */
export type Tone = 'bold' | 'open' | 'guarded' | 'wry';
/**
 * What an answer commits you to. Each one is checked against what your team really did, and
 * counts toward your final score. Answers without a claim are safe and earn nothing.
 */
export type Claim =
  | 'win' // finish in the top three
  | 'calm' // do not pay over the odds afterwards
  | 'spend' // make another big signing afterwards
  | 'role' // sign another player for the role in question
  | 'value' // this price really was below the market estimate
  | 'over' // you admit you paid over the odds, and you did
  | 'full' // finish with a legal, balanced squad
  | 'bench'; // finish with cover in every role
type Mark = Tone | `${Tone}:${Claim}`;
type Follow = { ask: string; answers: Record<string, Mark> };
type Line = { say: string; tone: Tone; claim?: Claim; then: Follow };
type Topic = { ask: string; lines: Line[] };
export type Answer = { say: string; tone: Tone; claim?: Claim; next?: Question };
export type Question = { ask: string; answers: Answer[] };

export type Kind =
  | 'marquee'
  | 'stretch'
  | 'steal'
  | 'duel'
  | 'tie'
  | 'comeback'
  | 'record';
/** A sale worth asking you about. `at` is its place in the sales ledger. */
export type Moment = { at: number; kind: Kind; weight: number };
/** `at` is the sale it was about, or -1 to -4 for the closing press meet. `after` is when it was said. */
export type Quote = {
  at: number;
  after: number;
  about: string;
  say: string;
  tone: Tone;
  claim?: Claim;
  role?: number;
};

const topics: Record<Kind, Topic> = {
  marquee: {
    ask: '{p} is yours for {price}. That is a statement. Why this player?',
    lines: [
      {
        say: 'We build around {p}. Simple as that.',
        tone: 'bold',
        then: {
          ask: 'Build around {p} means pressure from day one. Is that fair on a player?',
          answers: {
            'Big players want that pressure.': 'bold',
            'The pressure is mine. The player just plays.': 'open',
            'We will manage the workload and the noise.': 'guarded',
          },
        },
      },
      {
        say: 'Our numbers said go, so we went.',
        tone: 'guarded',
        then: {
          ask: 'Did the numbers say {price}, or did the room push you there?',
          answers: {
            'We stopped exactly where we planned to.': 'guarded:value',
            'The room pushed us. I would do it again.': 'open:over',
            'Numbers do not raise paddles. I do.': 'bold',
          },
        },
      },
      {
        say: 'Honestly? I could not watch another team get {p}.',
        tone: 'open',
        then: {
          ask: 'So your heart was bidding. Does the rest of your squad pay for it?',
          answers: {
            'Yes, a little. We will find value later.': 'open:calm',
            '{cash} is still plenty. Watch us.': 'bold:spend',
            'My finance team has asked the same question.': 'wry',
          },
        },
      },
      {
        say: 'My arm got stuck in the air.',
        tone: 'wry',
        then: {
          ask: 'Very good. Seriously, what does your team have now that it lacked this morning?',
          answers: {
            'A match-winner. Seriously.': 'bold:win',
            'Balance. It was our first gap to close.': 'guarded:full',
            'A much smaller bank balance.': 'wry',
          },
        },
      },
    ],
  },
  stretch: {
    ask: 'Our market estimate for {p} was about {value}. You paid {price}. Did you overpay?',
    lines: [
      {
        say: 'Estimates do not win matches. {p} will.',
        tone: 'bold',
        then: {
          ask: 'And if {p} has a quiet season, whose call was it?',
          answers: {
            'Mine. Put my name on it.': 'bold',
            'We decide as a group and we own it as a group.': 'guarded',
            'I will have changed my number by then.': 'wry',
          },
        },
      },
      {
        say: 'Yes, we went past our number. The need was real.',
        claim: 'over',
        tone: 'open',
        then: {
          ask: 'What was the need? You had other options left in the pool.',
          answers: {
            'Not at that quality. The list drops off fast.': 'guarded',
            'We had waited too long already.': 'open:over',
            'We needed a {role} and we got the best one.': 'bold',
          },
        },
      },
      {
        say: 'Scarcity sets the price. There are few players like this.',
        tone: 'guarded',
        then: {
          ask: 'Rivals now know you will chase. Will they run your next price up?',
          answers: {
            'Let them try. They may be left holding the player.': 'bold',
            'Possibly. We will pick our moments.': 'guarded:calm',
            'I plan to look very bored from now on.': 'wry',
          },
        },
      },
    ],
  },
  steal: {
    ask: '{p} for only {price}. Were you surprised nobody pushed you?',
    lines: [
      {
        say: 'Stunned. We had set aside far more.',
        tone: 'open',
        then: {
          ask: 'So where does the money you saved go?',
          answers: {
            'Straight into the next big name.': 'bold:spend',
            'Nowhere yet. Patience paid once today.': 'guarded:calm',
            'I am not telling you that with nine rivals listening.': 'wry',
          },
        },
      },
      {
        say: 'We did our homework. Others did not.',
        claim: 'value',
        tone: 'bold',
        then: {
          ask: 'What did you see in {p} that the rest of the room missed?',
          answers: {
            'A role that fits our side perfectly.': 'guarded',
            'Hunger. You cannot put that in a spreadsheet.': 'open',
            'The price tag. It was tiny.': 'wry:value',
          },
        },
      },
      {
        say: 'Timing. The room had gone quiet and we had not.',
        tone: 'guarded',
        then: {
          ask: 'Is {p} a starter for you, or cover?',
          answers: {
            'A starter. Price has nothing to do with it.': 'bold',
            'That gets decided in the nets.': 'guarded',
            'Cover today. I would love to be proved wrong.': 'open',
          },
        },
      },
    ],
  },
  duel: {
    ask: '{r} beat you to {p} at {price}, after {n} bids. How much does that hurt?',
    lines: [
      {
        say: 'It hurts. {p} was high on our list.',
        tone: 'open',
        then: {
          ask: 'You had {cash} left. Why stop there?',
          answers: {
            'Because the next bid breaks the rest of the plan.': 'guarded:calm',
            'I ask myself the same thing.': 'open',
            'One player does not make a team.': 'bold:full',
          },
        },
      },
      {
        say: 'We had a limit and {r} went past it. Good luck to them.',
        tone: 'guarded',
        then: {
          ask: 'Was some of that about making {r} spend?',
          answers: {
            'If it was, I would never admit it.': 'wry',
            'No. We wanted the player.': 'open',
            'Every rupee they spend helps us.': 'bold',
          },
        },
      },
      {
        say: '{r} paid too much. We will be fine.',
        claim: 'full',
        tone: 'bold',
        then: {
          ask: 'Fine how? What is plan B for a {role}?',
          answers: {
            'We have two more names. Both are better value.': 'bold:role',
            'We look at the pool again tonight.': 'open',
            'You will see it when the paddle goes up.': 'guarded:role',
          },
        },
      },
      {
        say: 'I have asked for a rematch.',
        tone: 'wry',
        then: {
          ask: 'Will you go harder when you next meet {r} in a bidding war?',
          answers: {
            'Harder, and first.': 'bold:spend',
            'Only if the player is worth it.': 'guarded:calm',
            'I am sending them flowers first.': 'wry',
          },
        },
      },
    ],
  },
  tie: {
    ask: 'It took a sealed tie-break to land {p}. What goes through your mind at that table?',
    lines: [
      {
        say: 'Total calm. We had the number ready.',
        tone: 'bold',
        then: {
          ask: 'The premium comes on top. Was it worth it?',
          answers: {
            'Every lakh.': 'bold',
            'Ask me in May.': 'guarded',
            'I have not told the accountants yet.': 'wry',
          },
        },
      },
      {
        say: 'Pure guesswork, if I am honest.',
        tone: 'open',
        then: {
          ask: 'A guess with that much money on it?',
          answers: {
            'An educated guess.': 'guarded',
            'Sometimes you have to trust your gut.': 'open',
            'I closed my eyes and wrote a number.': 'wry',
          },
        },
      },
      {
        say: 'You think about what the other desk is thinking.',
        tone: 'guarded',
        then: {
          ask: 'And did you read them right?',
          answers: {
            'We won, so yes.': 'bold',
            'We will never know how close it was.': 'open',
            'I am keeping that to myself.': 'guarded',
          },
        },
      },
    ],
  },
  comeback: {
    ask: 'You released {p}, and now you have paid {price} to bring {p} back. Explain that one.',
    lines: [
      {
        say: 'We always wanted {p}, just at the right price.',
        tone: 'guarded',
        then: {
          ask: 'Does {p} see it that way?',
          answers: {
            'We spoke before the auction. No surprises.': 'guarded',
            'I owe {p} a dinner.': 'wry',
            'We will talk tonight, openly.': 'open',
          },
        },
      },
      {
        say: 'We made a mistake and we fixed it.',
        tone: 'open',
        then: {
          ask: 'It is rare to hear that. What changed your mind?',
          answers: {
            'Seeing who else was left in the pool.': 'open',
            'Our plans changed and the role came back.': 'guarded',
            'Another paddle going up.': 'wry',
          },
        },
      },
      {
        say: 'Look at the price. Releasing was the smart move.',
        claim: 'value',
        tone: 'bold',
        then: {
          ask: 'So would you do the same with other players?',
          answers: {
            'If the market lets us, yes.': 'bold:calm',
            'Case by case. It carries a risk.': 'guarded',
            'My nerves could not take it.': 'open',
          },
        },
      },
    ],
  },
  record: {
    ask: '{r} have just set the highest price of the auction: {price} for {p}. Your reaction?',
    lines: [
      {
        say: 'Great for them. We like our own plan.',
        tone: 'guarded',
        then: {
          ask: 'Does it change what you will pay for the next big name?',
          answers: {
            'No. Our limits were set last week.': 'guarded:calm',
            'It has to. The market just moved.': 'open:spend',
            'It means one rival has less to spend.': 'bold',
          },
        },
      },
      {
        say: 'Too much. That money could buy half a team.',
        tone: 'bold',
        then: {
          ask: 'You still have {cash}. Is that half a team?',
          answers: {
            'Count again at the end of the day.': 'bold:full',
            'It is enough, if we stay patient.': 'guarded:calm',
            'It depends how well you count.': 'wry',
          },
        },
      },
      {
        say: 'I am a little jealous.',
        tone: 'open',
        then: {
          ask: 'Then why was your paddle not up at the end?',
          answers: {
            'We would have had to give up too much.': 'guarded',
            'I wanted to. The table said no.': 'open',
            'Someone was sitting on it.': 'wry',
          },
        },
      },
    ],
  },
};

const wonBy = (s: Sale, t: Club) => s.winner === t;
/** The most newsworthy thing about one sale from your side of the room, if there is one. */
export function moment(g: Game, t: Club, at: number): Moment | null {
  const s = g.sold[at];
  if (!s?.winner) return null;
  const { price, value = 0, bidders = [] } = s;
  const before = g.sold.slice(0, at).reduce((m, x) => (x.winner ? Math.max(m, x.price) : m), 0);
  const found = (kind: Kind, weight: number): Moment => ({ at, kind, weight });
  if (wonBy(s, t)) {
    if (s.via === 'Tie-break') return found('tie', 95);
    if (g.mode === 'mini' && players[s.id].owner === t && price >= 200)
      return found('comeback', 75 + price / 100);
    if (price >= 1500 || (price >= 800 && price > before)) return found('marquee', 80 + price / 50);
    if (price >= 400 && value > 0 && price >= value * 1.8) return found('stretch', 72 + price / 60);
    if (price >= 800) return found('marquee', 60 + price / 50);
    if (value >= 300 && price <= value * 0.4) return found('steal', 50 + (value - price) / 40);
    return null;
  }
  if (bidders[1] === t && price >= 400) return found('duel', 55 + price / 50);
  if (at >= 5 && price >= 1200 && price > before) return found('record', 40 + price / 100);
  return null;
}

function facts(g: Game, t: Club, s: Sale): Record<string, string> {
  return {
    p: players[s.id].name,
    role: players[s.id].role.toLowerCase(),
    price: money(s.price),
    value: money(s.value ?? s.price),
    r:
      s.winner && s.winner !== t
        ? franchises[s.winner].name
        : (s.bidders?.find((b) => b !== t) ?? 'the room'),
    n: String(s.calls ?? 0),
    cash: money(g.teams[t].cash),
  };
}
const fill = (text: string, f: Record<string, string>) =>
  text.replace(/\{(\w+)\}/g, (_, k: string) => {
    const v = f[k];
    if (v === undefined) throw Error('No fact for {' + k + '} in: ' + text);
    return v;
  });
function build(topic: Topic, f: Record<string, string>): Question {
  return {
    ask: fill(topic.ask, f),
    answers: topic.lines.map((l) => ({
      say: fill(l.say, f),
      tone: l.tone,
      claim: l.claim,
      next: {
        ask: fill(l.then.ask, f),
        answers: Object.entries(l.then.answers).map(([say, mark]) => {
          const [tone, claim] = mark.split(':') as [Tone, Claim | undefined];
          return { say: fill(say, f), tone, claim };
        }),
      },
    })),
  };
}
/** Two questions about one sale; the second depends on how you answer the first. */
export const interview = (g: Game, t: Club, m: Moment): Question =>
  build(topics[m.kind], facts(g, t, g.sold[m.at]!));
export const subject = (g: Game, m: Moment) => players[g.sold[m.at]!.id];

/** Every sale worth asking you about so far, best first. Offered at lunch and at tea. */
export function waiting(g: Game, t: Club, done: number[]): Moment[] {
  return g.sold
    .map((_, at) => (done.includes(at) ? null : moment(g, t, at)))
    .filter((m): m is Moment => !!m)
    .sort((a, b) => b.weight - a.weight);
}
const heat = (q: Quote) => (q.tone === 'bold' ? 2 : 0) + (q.claim ? 1 : 0);
const line = (say: string, tone: Tone, claim?: Claim): Answer => ({ say, tone, claim });
/** The closing press meet: five questions built from your whole auction. */
export function pressMeet(g: Game, t: Club, quotes: Quote[]): Question[] {
  const mine = g.sold.filter((s) => wonBy(s, t)).sort((a, b) => b.price - a.price),
    lost = g.sold
      .map((_, at) => moment(g, t, at))
      .filter((m) => m?.kind === 'duel')
      .sort((a, b) => b!.weight - a!.weight)[0],
    team = g.teams[t],
    top = mine[0],
    cash = money(team.cash),
    size = team.ids.length;
  const thin = roles
    .map((r) => ({ r, n: count(team.ids, (p) => p.role === r) }))
    .sort((a, b) => a.n - b.n)[0]!;
  const out: Question[] = [];
  if (top) {
    const f = facts(g, t, top);
    out.push({
      ask: fill(
        'Your auction is over. {p} at {price} was your biggest signing. What does it say about your side?',
        f,
      ),
      answers: [
        {
          ...line('That we came here to win.', 'bold'),
          next: {
            ask: 'Then nothing less than the trophy will do?',
            answers: [
              line('Nothing less. Quote me.', 'bold', 'win'),
              line('A final would be a good start.', 'guarded'),
              line('We want people to enjoy watching us.', 'open'),
            ],
          },
        },
        {
          ...line('That we knew the one player we needed.', 'guarded'),
          next: {
            ask: fill('What if {p} is not fit for the opening match?', f),
            answers: [
              line('We have cover. That is why you buy a squad.', 'guarded', 'bench'),
              line('Then we have a problem, honestly.', 'open'),
              line('Please do not say that out loud.', 'wry'),
            ],
          },
        },
        {
          ...line('That it was a long, hard day and we got our reward.', 'open'),
          next: {
            ask: 'What was the hardest moment?',
            answers: [
              line('Letting players go that we love.', 'open'),
              line('Sitting still while others spent.', 'guarded'),
              line('Lunch. We had no time to eat it.', 'wry'),
            ],
          },
        },
        {
          ...line('That I should not be left alone with a paddle.', 'wry'),
          next: {
            ask: fill('Your owners may be watching. Was {price} a joke too?', f),
            answers: [
              line('No. That one we meant completely.', 'bold'),
              line('It was inside the plan. Just.', 'guarded', 'value'),
              line('Can we cut that last part?', 'wry'),
            ],
          },
        },
      ],
    });
  } else
    out.push({
      ask: 'You leave without a single signing. How do you explain that to the fans?',
      answers: (
        [
          ['Our squad was already strong enough.', 'bold'],
          ['The prices never came to us.', 'guarded'],
          ['I cannot. We got it wrong today.', 'open'],
        ] as const
      ).map(([say, tone]) => ({
        ...line(say, tone),
        next: {
          ask: 'Would you do anything differently?',
          answers: [
            line('No. Judge us at the end of the season.', 'bold', 'win'),
            line('We would bid earlier.', 'open'),
            line('We will review it, privately.', 'guarded'),
          ],
        },
      })),
    });
  if (lost) {
    const f = facts(g, t, g.sold[lost.at]!);
    out.push({
      ask: fill('{r} took {p} from you at {price}. Is that the one that got away?', f),
      answers: [
        line(fill('Yes. I will think about {p} all season.', f), 'open'),
        line('No. We walked away on purpose.', 'guarded'),
        line(fill('Wait until {r} have to play us.', f), 'bold'),
        line('Which one? I have blocked it out.', 'wry'),
      ],
    });
  } else
    out.push({
      ask: 'You hardly got dragged into a bidding war all day. Was that the plan?',
      answers: [
        line('Discipline wins auctions.', 'guarded', 'value'),
        line('We got who we wanted. Why fight?', 'bold', 'full'),
        line('We could have been braver.', 'open'),
      ],
    });
  // Bring back the boldest thing you said, preferring words that can be checked.
  const said = quotes.length ? quotes.reduce((a, b) => (heat(b) > heat(a) ? b : a)) : null;
  if (said)
    out.push({
      ask: 'Earlier, on ' + said.about + ', you told us: “' + said.say + '” Do you stand by it?',
      answers: [
        line('Every word.', 'bold', said.claim),
        line('It was said in the heat of the moment.', 'open'),
        line('You are quoting me out of context.', 'guarded'),
        line('That does not sound like me at all.', 'wry'),
      ],
    });
  else if (team.cash >= 500)
    out.push({
      ask: 'You finish with ' + cash + ' unspent. Why not use it?',
      answers: [
        line('Money left is better than money wasted.', 'guarded'),
        line('We ran out of players we wanted.', 'open'),
        line('Because we did not need to.', 'bold', 'full'),
      ],
    });
  else
    out.push({
      ask: 'You finish with ' + cash + ' in the purse. Did you spend too early?',
      answers: [
        line('We spent it exactly when it mattered.', 'bold', 'full'),
        line('Perhaps. The last hour was tight.', 'open'),
        line('The purse is there to be used.', 'guarded'),
      ],
    });
  out.push(
    size < 18
      ? {
          ask: 'You have ' + size + ' players, and the minimum is 18. How did that happen?',
          answers: [
            line('We misjudged the last rounds. That is on me.', 'open'),
            line('We refused to fill places for the sake of it.', 'bold'),
            line('We are talking to the league.', 'guarded'),
          ],
        }
      : {
          ask:
            'You have ' +
            size +
            ' players but only ' +
            thin.n +
            ' ' +
            plural(thin.r, thin.n) +
            '. Can this squad win the title?',
          answers: [
            line('Yes. Remember that you asked me.', 'bold', 'win'),
            line('If we start well, we can go all the way.', 'open', 'full'),
            line('One match at a time.', 'guarded'),
            line('Give me until the second match.', 'wry'),
          ],
        },
  );
  return out;
}
const plural = (role: string, n: number) => role.toLowerCase() + (n === 1 ? '' : 's');

/**
 * Turn a choice into quotes. `path` picks the answer, then the follow-up. The server does this
 * itself, so a client can only ever send which button it pressed.
 */
export function answerPress(g: Game, t: Club, at: number, path: number[]): Quote[] | null {
  const past = g.teams[t].press ?? [];
  if (past.some((q) => q.at === at) || !path.length || !path.every(Number.isInteger)) return null;
  let q: Question | undefined, about: string, role: number | undefined;
  if (at >= 0) {
    const m = moment(g, t, at);
    if (!m) return null;
    q = interview(g, t, m);
    about = subject(g, m).name;
    role = roles.indexOf(subject(g, m).role);
  } else {
    if (g.phase !== 'end') return null;
    q = pressMeet(
      g,
      t,
      past.filter((x) => x.at >= 0),
    )[-1 - at];
    about = 'the season';
  }
  const out: Quote[] = [];
  for (const k of path) {
    const a: Answer | undefined = q?.answers[k];
    if (!a) return null;
    out.push({
      at,
      after: g.sold.length,
      about,
      say: a.say,
      tone: a.tone,
      ...(a.claim && { claim: a.claim }),
      ...(role !== undefined && { role }),
    });
    q = a.next;
  }
  return q ? null : out;
}

export type Verdict = Quote & { kept: boolean; why: string };
/** Check every claim against what the team did. `place` is its rank on squad strength alone. */
export function judge(g: Game, t: Club, place: number, sound: boolean, cover: boolean): Verdict[] {
  const mine = g.sold.filter((s) => s.winner === t),
    over = (s: Sale) => s.price >= 200 && !!s.value && s.price > s.value * 1.3;
  return (g.teams[t].press ?? []).flatMap((q): Verdict[] => {
    if (!q.claim) return [];
    const later = g.sold.slice(q.after).filter((s) => s.winner === t),
      about = q.at >= 0 ? g.sold[q.at] : undefined,
      give = (kept: boolean, yes: string, no: string) => [{ ...q, kept, why: kept ? yes : no }];
    switch (q.claim) {
      case 'win':
        return give(
          place <= 3,
          'Your squad ranks in the top three.',
          'Your squad ranks ' + place + ' of ' + teamIds.length + '.',
        );
      case 'calm': {
        const slip = later.find(over);
        return give(
          !slip,
          'You never paid over the odds after that.',
          slip ? 'You then paid ' + money(slip.price) + ' for ' + players[slip.id].name + '.' : '',
        );
      }
      case 'spend': {
        const big = later.filter((s) => s.price >= 600).sort((a, b) => b.price - a.price)[0];
        return give(
          !!big,
          big
            ? 'You went on to sign ' + players[big.id].name + ' for ' + money(big.price) + '.'
            : '',
          'No big signing followed.',
        );
      }
      case 'role': {
        const next = later.find((s) => roles.indexOf(players[s.id].role) === q.role);
        return give(
          !!next,
          next ? players[next.id].name + ' was your answer.' : '',
          'You never signed another ' + roles[q.role ?? 0]!.toLowerCase() + '.',
        );
      }
      case 'value': {
        const s = about ?? mine.slice().sort((a, b) => b.price - a.price)[0];
        const fair = !!s && s.price <= (s.value ?? s.price) * 1.1;
        return give(
          fair,
          'The market estimate agrees.',
          s ? 'The market estimate was ' + money(s.value ?? s.price) + '.' : 'You signed nobody.',
        );
      }
      case 'over':
        return give(
          !!about && over(about),
          'An honest answer: it was above the estimate.',
          'The price was not above the estimate.',
        );
      case 'full':
        return give(
          sound,
          'You finished with a full, balanced squad.',
          'Your squad is not complete.',
        );
      case 'bench':
        return give(cover, 'You have cover in every role.', 'At least one role has no cover.');
    }
  });
}
/** Points for keeping your word: at most three either way. */
export const pressPoints = (v: { kept: boolean }[]) =>
  Math.max(
    -3,
    Math.min(
      3,
      v.reduce((n, x) => n + (x.kept ? 0.75 : -0.75), 0),
    ),
  );

/** The back page: the tone you used most decides how the papers saw you. */
export function verdict(
  t: Club,
  answers: { tone: Tone }[],
  signings: number,
): { title: string; text: string } {
  const tally = new Map<Tone, number>();
  for (const a of answers) tally.set(a.tone, (tally.get(a.tone) ?? 0) + 1);
  const lead = (['bold', 'open', 'wry', 'guarded'] as const).reduce((a, b) =>
      (tally.get(b) ?? 0) > (tally.get(a) ?? 0) ? b : a,
    ),
    name = franchises[t].name,
    bought = signings === 1 ? 'one signing' : signings + ' signings';
  return {
    bold: {
      title: name + ' talk like champions',
      text: 'After ' + bought + ', you left no doubt. Everyone will remember the quotes in May.',
    },
    open: {
      title: name + ' boss lays it bare',
      text: 'After ' + bought + ', you told it straight, doubts included. The press room liked it.',
    },
    guarded: {
      title: name + ' keep their cards close',
      text:
        'After ' + bought + ', you gave little away. Rivals will have to find out on the pitch.',
    },
    wry: {
      title: name + ' steal the show at the mic',
      text:
        'After ' + bought + ', you had the press room laughing. Now the cricket has to match it.',
    },
  }[lead];
}
/** Your words as they run along the bottom of the screen. */
export const headline = (t: Club, q: Quote) => t + ' on ' + q.about + ': “' + q.say + '”';
