# Auction Engine

A standalone TypeScript engine for ten-team cricket auctions. It runs locally with no browser, server, API keys or model calls. Mini auctions start with retained squads. Mega auctions start with empty squads and have no right to match.

## Run an auction

Use Node.js 22 or newer and npm.

```sh
npm ci
npm run demo
npm run demo -- mega demo
```

The demo takes an auction mode and an optional seed. It simulates all ten teams and prints the standings, squad sizes and remaining budgets. Amounts in the engine are integer INR lakhs.

## Use the engine

```ts
import { advanceClock, create } from './src/engine';
import { latest } from './src/policy/core';
import { standings } from './src/score';

const engine = create('mini', [], 'demo', false, latest);
while (engine.g.phase !== 'end') advanceClock(engine, 60_000);
console.table(standings(engine.g));
```

- `create(mode, humans, seed, breaks, options)` starts an auction. Pass an empty array for automatic play or club IDs from `src/pool.ts` for human seats. Pass `latest` to use the competitive local-v2.3 policy. Omitting options selects the legacy engine.
- `advanceClock(engine, milliseconds)` mutates the engine. The same seed, settings and timed commands produce the same auction.
- `act(engine, club, command)` returns whether the engine accepted a human action. The `Command` type in `src/engine.ts` lists the actions.
- `engine.g` holds public game state. Keep the full engine private. It includes each team's plans and sealed offers. Each automated desk receives its own view through `src/policy/view.ts`.

The season lists and ratings are bundled snapshots for the simulation. The source comments refer to the original Arena project's data preparation scripts and research notes.

## Checks

```sh
npm run typecheck
npm test
```

The tests cover bidding, budget reserves, squad constraints, scouting, information isolation and deterministic replay. Run an individual suite with `npx tsx scripts/policy-fair-unit.ts`.
