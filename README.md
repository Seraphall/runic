# Runic

A card game as an installable web app (PWA), built with React, TypeScript and Vite.

```sh
npm install
npm run dev      # local development
npm test         # rules tests and full bot matches
npm run build    # type check and production build
npm run preview  # serve the build, with offline support
```

Every push to `main` is tested, built and deployed to https://seraphall.github.io/runic/ by `.github/workflows/pages.yml`.

- `art/cards/`: card images, found automatically and shrunk at build time
- `src/game/cards.ts`: every card's level, copies and effect
- `src/game/engine.ts`: the rules, as a pure `apply(state, seat, action)`
- `src/game/bot.ts`: the bot
- `src/net/room.ts`: the host's side of an online room: seats, bots, drop-outs
- `src/net/session.ts`: connections between devices
- `src/ui/`, `src/App.tsx`: the screens
- `public/`: app icons (placeholders for now)

## Balance changes being playtested

These differ from the printed cards. They are marked `playtest` in `cards.ts`, and the game shows the new text over the art.

| Card | Printed | Playtest |
|---|---|---|
| Cleansing Water | +5 | +3 |
| Swift Current | Destroy a Level 1 Constant, -3 to its caster | Destroy a Level 1 Constant, -2 to its caster |
| Flash Flood | -5 | -4 |
| Crashing Waves | -6, then -3, -1 | -5, then -2, -1 |
| Water Shield | Block 5 | Block 3 |
| Soothing Wind | +3 | +5 |
| Wind Slash | -6 | -8 |
| Gale Force | -5, destroy a Constant | -7, destroy a Constant |
| Tremor | -6 | -8 |
| Flash Fire | -4, then -3, -2, -1 | -5, then -3, -2, -1 |

Phoenix Guardian and Maelstrom took Fire and Water to 31 spells. To stay at 30, Spitfire is down to 3 copies and Cleansing Water to 4 until the real counts are settled.

Everyone except the first player gets a free Rune Tap on their first two turns: they draw without using up a Rune (`FREE_TAP_TURNS` in `engine.ts`). The first player is otherwise a Rune ahead all match.

## Rulings the cards don't spell out

Apart from the changes above, the printed cards decide what a card does. These are the readings the engine
uses where neither the cards nor the written rules say:

- Chance is a 50/50 coin flip.
- Healing stops at 30 Hit Points.
- Stacking only looks at spells cast this turn. With Fury of Earth in play, the first spell of a turn still pays full level.
- On a card with several effects ("do X, do Y"), at least one must be done and the rest are optional. Burst Blaze's damage to yourself and Swift Current's damage to the Constant's caster are not optional.
- A card whose only effect has nothing to act on, such as Dissipation with no level 1 Constant in play, can't be cast. If one is in play it must be chosen, even your own.
- Hurricane returns a Constant to the hand of whoever cast it, like Tornado.
- Headwind, Overheat and Heatstroke count for every hit of a spell, including damage to yourself. Overheat and Heatstroke also change healing, Block and Reflect.
- Block also absorbs damage you do to yourself. Reflect doesn't, and reflected damage can't be reflected again.
- Under Binding Roots, Fireball and Flash Flood can be cast but never stay as Constants.
- A flipped Constant turns face up in its caster's next Resolve phase instead of ticking.
- With 3 or 4 players, whoever wins the toss picks to go first or last. When a player falls, their Constants leave play, along with any aimed at them.
- Timed Block is refilled once per round, on its caster's turn, however many opponents there are.
- Maelstrom takes a tick off every opponent's timed Constants on each of its ticks. The tick is lost, not played early, and at 0 the Constant expires. Constants with no number and flipped ones are untouched.
- Phoenix Guardian brings Phoenix back from play or from the discard, whichever it is in. Its Block 10 lasts until it expires, even when used up.
- "Level 1 Constant" means the level printed on the card, however it was cast.
- If the last players fall to the same spell, the match is a draw.

## Online play

Devices connect straight to each other with WebRTC. PeerJS's free public server only introduces them, using the room code. The host's device runs the match and sends each player only what they may see, so the host has to stay connected. A bot plays for anyone gone for 30 seconds, and they get their seat back when they return.

Some networks block direct connections. The relay in `src/net/session.ts` is a free shared one and may not always work.

To try it without the public server, run `npx peer --port 9000`, then build with `VITE_PEER_PORT=9000`.
