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
- `public/`: app icons, drawn from `art/ui/icon.svg`

## Balance

The numbers match the printed cards, last tuned on 2026-12-23. To try a number before changing the card file, set `playtest: true` on the card in `cards.ts` and the game shows the new text over the art.

Rockslide, Fire Shower, Tidal Wave and Earthquake's tick hit all opponents, to even out matches with 3 or 4 players.

The weakest level 3 spells were raised after measuring what each one adds once it can be cast: East Wind Dragon also hits for 6, Maelstrom also hits for 5, Raging Earth hits for 4 and Gaping Chasm blocks 6.

Fire and Water have 30 spells each with 3 Spitfires and 4 Cleansing Waters, which makes room for Phoenix Guardian and Maelstrom.

Everyone except the first player gets a free Rune Tap on their first two turns: they draw without using up a Rune (`FREE_TAP_TURNS` in `engine.ts`). The first player is otherwise a Rune ahead all match.

## Rulings the cards don't spell out

The printed cards decide what a card does. These are the readings the engine
uses where neither the cards nor the written rules say:

- Chance is a 50/50 coin flip.
- Everyone starts with 30 Hit Points unless whoever sets up the match picks another number, from 10 to 100. Healing stops at the starting number.
- Stacking only looks at spells cast this turn. With Fury of Earth in play, the first spell of a turn still pays full level.
- On a card with several effects ("do X, do Y"), at least one must be done and the rest are optional. Burst Blaze's damage to yourself and Swift Current's damage to the Constant's caster are not optional.
- A card whose only effect has nothing to act on, such as Dissipation with no level 1 Constant in play, can't be cast. If one is in play it must be chosen, even your own.
- Hurricane returns a Constant to the hand of whoever cast it, like Tornado.
- Headwind, Overheat and Heatstroke count for every hit of a spell, including damage to yourself. Overheat and Heatstroke also change healing, Block and Reflect.
- Block also absorbs damage you do to yourself. Reflect doesn't, and reflected damage can't be reflected again.
- Under Binding Roots, Fireball and Flash Flood can be cast but never stay as Constants.
- A flipped Constant turns face up in its caster's next Resolve phase instead of ticking.
- With 3 or 4 players, whoever wins the toss picks to go first or last. When a player falls, their Constants leave play, along with any aimed at them. Earthquake stays, because its tick hits all opponents.
- Timed Block is refilled once per round, on its caster's turn, however many opponents there are.
- Maelstrom takes a tick off every opponent's timed Constants on each of its ticks. The tick is lost, not played early, and at 0 the Constant expires. Constants with no number and flipped ones are untouched.
- Phoenix Guardian only brings Phoenix back from play, not from the discard. Its Block 10 lasts until it expires, even when used up.
- "Level 1 Constant" means the level printed on the card, however it was cast.
- If the last players fall to the same spell, the match is a draw.

In 2v2, partners sit across from each other, so turns alternate between the teams:

- Each player has their own Hit Points, deck, hand and Runes. Partners don't see each other's hands.
- "All opponents" and "opponent" leave the partner out. Cards that say "all Constants" or "each player" still include them.
- "Target" can be anyone, so heals, Headwind, Overheat and the like can go to a partner. Block and Reflect only ever protect their caster.
- A fallen player's partner plays on alone. A team wins when both opponents are out, and both partners win.

## Online play

Devices connect straight to each other with WebRTC. PeerJS's free public server only introduces them, using the room code. The host's device runs the match and sends each player only what they may see, so the host has to stay connected. A bot plays for anyone gone for 30 seconds, and they get their seat back when they return.

Some networks block direct connections. The relays in `src/net/relays.ts` are free shared ones and may not always work. When joining fails, the game says which of them that device can reach.

To try it without the public server, run `npx peer --port 9000`, then build with `VITE_PEER_PORT=9000`.
