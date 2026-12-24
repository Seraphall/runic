import { describe, expect, test } from 'vitest';
import { CARDS, deckList, ELEMENTS, type Element } from './cards';
import { chooseAction } from './bot';
import { apply, canTap, castLevel, checkCast, createGame, freeTap, IllegalAction, startHp, type Action, type GameState } from './engine';
import { cardArt } from '../art';

/** Seat 0 is in its Play phase with these cards and one ready Rune of each given level. */
function table(hand: string[], opts: { runes?: number[]; foeHand?: string[]; seed?: number } = {}): GameState {
  let s = createGame([{ name: 'A', element: 'air' }, { name: 'B', element: 'fire' }], opts.seed ?? 1);
  s = apply(s, s.actor, { type: 'first', seat: 0 });
  s = apply(s, 0, { type: 'mulligan', cards: [] });
  s = apply(s, 1, { type: 'mulligan', cards: [] });
  s = apply(s, 0, { type: 'rune', slot: 0 });
  const make = (ids: string[], from: number) => ids.map((id, i) => ({ uid: from + i, id }));
  s.players[0]!.hand = make(hand, 1000);
  s.players[1]!.hand = make(opts.foeHand ?? [], 2000);
  for (const p of s.players) p.runes = (opts.runes ?? [3, 3, 3, 3]).map((level) => ({ level, depleted: false }));
  return s;
}

/** Casts the first copy of a card, aimed the usual way unless told otherwise. */
function cast(s: GameState, id: string, opts: { targets?: number[]; pick?: string; skip?: number[] } = {}): GameState {
  const seat = s.actor;
  const card = s.players[seat]!.hand.find((c) => c.id === id)!;
  const check = checkCast(s, seat, card.uid);
  const action: Action = {
    type: 'cast',
    card: card.uid,
    rune: check.runes[0] ?? null,
    targets: opts.targets ?? CARDS.get(id)!.aims.map((aim) => (aim === 'foe' ? 1 - seat : seat)),
  };
  if (opts.skip) action.skip = opts.skip;
  if (opts.pick) action.pick = s.constants.find((c) => c.id === opts.pick)!.uid;
  return apply(s, seat, action);
}

/** Ends the turn and brings the other seat to its Play phase. */
function pass(s: GameState): GameState {
  const next = apply(s, s.actor, { type: 'end' });
  return next.phase === 'rune' ? apply(next, next.actor, { type: 'rune', slot: next.players[next.actor]!.runes.findIndex((r) => r.level < 3) >= 0 ? next.players[next.actor]!.runes.findIndex((r) => r.level < 3) : next.players[next.actor]!.runes.length }) : next;
}
const passes = (s: GameState, n: number) => Array.from({ length: n }).reduce<GameState>((x) => pass(x), s);
const hp = (s: GameState) => s.players.map((p) => p.hp);
const inPlay = (s: GameState) => s.constants.map((c) => c.id);

/** Runes are fixed at [3,3,3,3] in tables, so nothing is left to place. */
function noRunes(s: GameState): GameState {
  for (const p of s.players) p.runePile = 0;
  return s;
}

describe('decks', () => {
  test.each(ELEMENTS)('%s has 30 spells, with art for each', (element) => {
    const deck = deckList(element);
    expect(deck).toHaveLength(30);
    const art = new Set(cardArt.map((a) => a.id));
    for (const id of deck) expect(art).toContain(id);
  });
  test('every finished card is in a deck, and level 3 spells are single copies', () => {
    expect(CARDS.size).toBe(cardArt.length);
    for (const c of CARDS.values()) if (c.level === 3) expect(c.copies).toBe(1);
  });
});

describe('turns', () => {
  test('the first player skips the first draw, the second does not', () => {
    let s = createGame([{ name: 'A', element: 'air' }, { name: 'B', element: 'fire' }], 3);
    s = apply(s, s.actor, { type: 'first', seat: 1 });
    s = apply(s, 1, { type: 'mulligan', cards: [s.players[1]!.hand[0]!.uid] });
    s = apply(s, 0, { type: 'mulligan', cards: [] });
    expect(s.players.map((p) => p.hand.length)).toEqual([5, 5]);
    s = apply(s, 1, { type: 'rune', slot: 0 });
    s = apply(s, 1, { type: 'end' });
    expect(s.actor).toBe(0);
    expect(s.players[0]!.hand).toHaveLength(6);
  });

  test('a player who cannot draw loses', () => {
    const s = table([]);
    s.players[1]!.deck = [];
    expect(apply(s, 0, { type: 'end' }).winner).toBe(0);
  });

  test('ending with more than 6 cards asks for discards', () => {
    let s = table(Array(8).fill('air/wind-whip'));
    s = apply(s, 0, { type: 'end' });
    expect(s.phase).toBe('discard');
    expect(() => apply(s, 0, { type: 'discard', cards: [1000] })).toThrow(IllegalAction);
    s = apply(s, 0, { type: 'discard', cards: [1000, 1001] });
    expect(s.players[0]!.hand).toHaveLength(6);
    expect(s.actor).toBe(1);
  });

  test('Rune Tap and Cycle work once each per turn', () => {
    let s = table(['air/gust', 'air/gust']);
    s = apply(s, 0, { type: 'tap', rune: 0 });
    expect(s.players[0]!.hand).toHaveLength(3);
    expect(() => apply(s, 0, { type: 'tap', rune: 1 })).toThrow(IllegalAction);
    s = apply(s, 0, { type: 'cycle', card: 1000 });
    expect(s.players[0]!.hand).toHaveLength(3);
    expect(() => apply(s, 0, { type: 'cycle', card: 1001 })).toThrow(IllegalAction);
  });

  test("the second player's Rune Tap is free on their first two turns", () => {
    const tapped = (s: GameState, rune: number | null) => apply(s, s.actor, { type: 'tap', rune });
    let s = noRunes(table([]));
    expect(() => tapped(s, null)).toThrow(IllegalAction);
    for (let turn = 1; turn <= 3; turn++) {
      s = pass(s);
      const cards = s.players[1]!.hand.length;
      if (turn <= 2) {
        expect(() => tapped(s, 0)).toThrow(IllegalAction);
        s = tapped(s, null);
        expect(s.players[1]!.runes.every((r) => !r.depleted)).toBe(true);
        expect(canTap(s, 1)).toBe(false);
      } else {
        expect(() => tapped(s, null)).toThrow(IllegalAction);
        s = tapped(s, 0);
        expect(s.players[1]!.runes[0]!.depleted).toBe(true);
      }
      expect(s.players[1]!.hand).toHaveLength(cards + 1);
      s = pass(s);
    }
  });

  test('only the seat being waited on can act', () => {
    expect(() => apply(table([]), 1, { type: 'end' })).toThrow(IllegalAction);
  });
});

describe('Runes and stacking', () => {
  test('a higher Rune casts a lower spell and is used up whole', () => {
    const s = cast(table(['air/wind-whip', 'air/wind-whip'], { runes: [3] }), 'air/wind-whip');
    expect(hp(s)).toEqual([30, 26]);
    expect(checkCast(s, 0, 1001).ok).toBe(false);
  });

  test('two level 1 Runes do not cast a level 2 spell', () => {
    expect(checkCast(table(['air/wind-slash'], { runes: [1, 1] }), 0, 1000).ok).toBe(false);
  });

  test('Wind Slash straight after Wind Whip costs a level 1 Rune', () => {
    let s = table(['air/wind-whip', 'air/wind-slash'], { runes: [1, 1] });
    s = cast(cast(s, 'air/wind-whip'), 'air/wind-slash');
    expect(hp(s)).toEqual([30, 18]);
  });

  test('another spell in between closes the stack', () => {
    let s = table(['air/wind-whip', 'air/gust', 'air/wind-slash'], { runes: [1, 1, 1] });
    s = cast(cast(s, 'air/wind-whip'), 'air/gust');
    expect(checkCast(s, 0, 1002).ok).toBe(false);
  });

  test('Fury of Earth stacks after Gaping Chasm or Raging Earth, then every following spell stacks', () => {
    for (const before of ['earth/gaping-chasm', 'earth/raging-earth']) {
      let s = noRunes(table([before, 'earth/fury-of-earth', 'earth/tremor'], { runes: [3, 2, 1] }));
      expect(castLevel(s, 0, s.players[0]!.hand[1]!)).toBe(3);
      s = cast(cast(s, before), 'earth/fury-of-earth');
      expect(s.players[0]!.hand.map((c) => c.id)).toEqual(['earth/tremor']);
      expect(castLevel(s, 0, s.players[0]!.hand[0]!)).toBe(1);
    }
  });

  test("Ocean's Calm readies a level 1 Rune only", () => {
    let s = table(['water/tidal-wave', 'water/oceans-calm'], { runes: [1, 2] });
    s = cast(cast(s, 'water/tidal-wave'), 'water/oceans-calm');
    expect(s.players[0]!.runes.map((r) => r.depleted)).toEqual([false, false]);
  });
});

describe('Block and Reflect', () => {
  test('Water Shield gives Block 3 on two opposing turns, without adding up', () => {
    let s = noRunes(table(['water/water-shield'], { foeHand: Array(6).fill('water/tidal-wave') }));
    s = pass(cast(s, 'water/water-shield'));
    s = cast(cast(s, 'water/tidal-wave'), 'water/tidal-wave');
    expect(hp(s)[0]).toBe(25);
    s = pass(s);
    expect(s.constants[0]!.shield).toBe(3);
    s = cast(pass(s), 'water/tidal-wave');
    expect(hp(s)[0]).toBe(24);
    s = pass(s);
    expect(inPlay(s)).toEqual([]);
  });

  test('Stone Wall stays until its full amount is absorbed', () => {
    let s = noRunes(table(['earth/stone-wall'], { foeHand: ['fire/ignite', 'fire/burst-blaze'] }));
    s = cast(pass(cast(s, 'earth/stone-wall')), 'fire/ignite');
    expect(s.constants[0]!.shield).toBe(2);
    s = cast(s, 'fire/burst-blaze');
    expect(hp(s)).toEqual([26, 27]);
    expect(inPlay(s)).toEqual(['fire/ignite']);
  });

  test("Water's Reflection sends up to 4 damage back", () => {
    let s = noRunes(table(['water/waters-reflection'], { foeHand: ['fire/phoenix'] }));
    s = cast(pass(cast(s, 'water/waters-reflection')), 'fire/phoenix');
    expect(hp(s)).toEqual([24, 26]);
    expect(inPlay(s)).toEqual(['fire/phoenix']);
  });

  test('Meltdown switches Block off without removing it', () => {
    let s = noRunes(table(['earth/stone-wall'], { foeHand: ['fire/meltdown', 'water/tidal-wave'] }));
    s = cast(cast(pass(cast(s, 'earth/stone-wall')), 'fire/meltdown'), 'water/tidal-wave');
    expect(hp(s)[0]).toBe(26);
    expect(inPlay(s)).toContain('earth/stone-wall');
  });
});

describe('Constants', () => {
  test('Fire Shower hits on play and on two ticks, then expires', () => {
    let s = noRunes(table(['fire/fire-shower']));
    s = cast(s, 'fire/fire-shower');
    expect(hp(s)[1]).toBe(27);
    s = passes(s, 2);
    expect(hp(s)[1]).toBe(24);
    s = passes(s, 2);
    expect(hp(s)[1]).toBe(21);
    expect(inPlay(s)).toEqual([]);
  });

  test('Overheat then Fire Shower does 6, 6, 6', () => {
    let s = noRunes(table(['fire/overheat', 'fire/fire-shower']));
    s = cast(cast(s, 'fire/overheat'), 'fire/fire-shower');
    expect(inPlay(s)).toEqual(['fire/fire-shower']);
    expect(hp(passes(s, 4))[1]).toBe(12);
  });

  test('Heatstroke takes 2 off the next spell', () => {
    let s = noRunes(table(['fire/heatstroke'], { foeHand: ['fire/ignite'] }));
    s = cast(pass(cast(s, 'fire/heatstroke')), 'fire/ignite');
    expect(hp(passes(s, 2))[0]).toBe(30);
  });

  test('ticks that differ follow the printed order', () => {
    let s = noRunes(table(['fire/flash-fire']));
    s = cast(s, 'fire/flash-fire');
    const seen = [hp(s)[1]];
    for (let i = 0; i < 3; i++) seen.push(hp((s = passes(s, 2)))[1]);
    expect(seen).toEqual([25, 22, 20, 19]);
  });

  test('Headwind adds 1 to each hit and does not grow', () => {
    let s = noRunes(table(['air/headwind', 'air/wind-whip', 'air/wind-whip', 'air/wind-whip']));
    s = cast(cast(s, 'air/headwind'), 'air/wind-whip');
    expect(hp(s)[1]).toBe(25);
    s = cast(passes(s, 2), 'air/wind-whip');
    expect(hp(s)[1]).toBe(20);
    s = cast(passes(s, 2), 'air/wind-whip');
    expect(hp(s)[1]).toBe(16);
  });

  test('a flipped Constant skips its effect and its tick, then carries on', () => {
    let s = noRunes(table(['fire/fire-shower'], { foeHand: ['air/gust'] }));
    s = cast(pass(cast(s, 'fire/fire-shower')), 'air/gust', { pick: 'fire/fire-shower' });
    s = pass(s);
    expect(hp(s)[1]).toBe(27);
    expect(s.constants[0]).toMatchObject({ flipped: false, ticksLeft: 2 });
    expect(hp(passes(s, 4))[1]).toBe(21);
  });

  test('Whirlpool flips everything and hits each affected player once', () => {
    let s = noRunes(table(['earth/stone-wall', 'earth/stone-wall', 'water/whirlpool']));
    s = cast(cast(cast(s, 'earth/stone-wall'), 'earth/stone-wall'), 'water/whirlpool');
    expect(hp(s)).toEqual([27, 30]);
  });

  test('Binding Roots stops Constants but not other spells', () => {
    let s = noRunes(table(['earth/binding-roots'], { foeHand: ['fire/ignite', 'fire/burst-blaze', 'fire/fireball'] }));
    s = pass(cast(s, 'earth/binding-roots'));
    const ok = (id: string) => checkCast(s, 1, s.players[1]!.hand.find((c) => c.id === id)!.uid).ok;
    expect([ok('fire/ignite'), ok('fire/burst-blaze'), ok('fire/fireball')]).toEqual([false, true, true]);
    s = pass(s);
    expect(hp(s)[1]).toBe(24);
    expect(inPlay(s)).toEqual([]);
  });

  test('Phoenix returns to hand when it expires, but not when destroyed', () => {
    let s = noRunes(table(['fire/phoenix']));
    s = cast(s, 'fire/phoenix');
    const expired = passes(s, 6);
    expect(expired.players[0]!.hand.map((c) => c.id)).toContain('fire/phoenix');
    s.players[0]!.hand = [{ uid: 1, id: 'air/gale-force' }];
    s = cast(s, 'air/gale-force', { pick: 'fire/phoenix' });
    expect(s.players[0]!.discard.map((c) => c.id)).toContain('fire/phoenix');
  });

  test('Maelstrom can end Phoenix Guardian early, which still brings Phoenix back once', () => {
    let s = noRunes(table(['water/maelstrom'], { runes: [3, 2], foeHand: ['fire/phoenix-guardian', 'fire/phoenix'] }));
    s = pass(cast(s, 'water/maelstrom'));
    s = cast(s, 'fire/phoenix-guardian');
    s.constants.push({ uid: 2001, id: 'fire/phoenix', caster: 1, targets: [], mod: 0, ticksLeft: 1, shield: 0, flipped: false });
    s.players[1]!.hand = [];
    s = pass(s);
    expect(inPlay(s)).toEqual(['water/maelstrom']);
    expect(s.players[1]!.hand.map((c) => c.id)).toEqual(['fire/phoenix']);
    expect(s.log!.filter((l) => l.text === 'Phoenix expired')).toEqual([]);
  });

  test('Pyroclasm hits each player 5 for each of their Constants', () => {
    let s = noRunes(table(['fire/ignite', 'fire/pyroclasm'], { foeHand: ['earth/stone-wall', 'earth/stone-wall'] }));
    s = cast(cast(pass(s), 'earth/stone-wall'), 'earth/stone-wall');
    s = cast(cast(pass(s), 'fire/ignite'), 'fire/pyroclasm');
    expect(hp(s)).toEqual([25, 20]);
    expect(inPlay(s)).toEqual([]);
  });

  test('Swift Current hurts whoever cast the Constant', () => {
    let s = noRunes(table(['water/swift-current'], { foeHand: ['earth/stone-wall'] }));
    s = cast(pass(cast(pass(s), 'earth/stone-wall')), 'water/swift-current', { pick: 'earth/stone-wall' });
    expect(hp(s)).toEqual([30, 28]);
    expect(inPlay(s)).toEqual([]);
  });

  test('Dissipation returns a level 1 Constant, and cannot pick a higher one', () => {
    let s = noRunes(table(['air/dissipation'], { foeHand: ['fire/ignite', 'fire/flame-shield'] }));
    s = pass(cast(pass(s), 'fire/flame-shield'));
    expect(checkCast(s, 0, 1000).ok).toBe(false);
    s = pass(cast(pass(s), 'fire/ignite'));
    expect(() => cast(s, 'air/dissipation', { pick: 'fire/flame-shield' })).toThrow(IllegalAction);
    s = cast(s, 'air/dissipation', { pick: 'fire/ignite' });
    expect(s.players[1]!.hand.map((c) => c.id)).toEqual(expect.arrayContaining(['fire/ignite']));
    expect(inPlay(s)).toEqual(['fire/flame-shield']);
  });

  test('Phoenix Guardian blocks for one turn, then brings Phoenix back from play but not from the discard', () => {
    for (const phoenix of ['play', 'discard']) {
      let s = noRunes(table(['fire/phoenix', 'fire/phoenix-guardian'], { runes: [3, 2, 1], foeHand: Array(3).fill('air/wind-whip') }));
      s = cast(s, 'fire/phoenix');
      if (phoenix === 'discard') {
        s.constants = [];
        s.players[0]!.discard.push({ uid: 1000, id: 'fire/phoenix' });
      }
      s = pass(cast(s, 'fire/phoenix-guardian'));
      for (let i = 0; i < 3; i++) s = cast(s, 'air/wind-whip');
      expect(hp(s)[0]).toBe(28);
      s = pass(s);
      const back = phoenix === 'play';
      expect(s.players[0]!.hand.some((c) => c.id === 'fire/phoenix')).toBe(back);
      expect(s.players[0]!.discard.map((c) => c.id)).toEqual([...(back ? [] : ['fire/phoenix']), 'fire/phoenix-guardian']);
      expect(inPlay(s)).toEqual([]);
    }
  });

  test("Maelstrom takes a tick off opponents' timed Constants and leaves the rest alone", () => {
    let s = noRunes(table(['water/maelstrom', 'water/drowning-tide'], { foeHand: ['fire/flash-fire', 'earth/earthquake', 'earth/stone-wall'] }));
    s = pass(cast(cast(s, 'water/maelstrom'), 'water/drowning-tide'));
    s = cast(cast(cast(s, 'fire/flash-fire'), 'earth/earthquake'), 'earth/stone-wall');
    const before = hp(s)[0]!;
    s = pass(s);
    expect(inPlay(s)).toEqual(['water/maelstrom', 'water/drowning-tide', 'fire/flash-fire', 'earth/stone-wall']);
    expect(s.constants.map((c) => c.ticksLeft)).toEqual([null, 3, 2, null]);
    expect(hp(s)[0]).toBe(before);
    s = pass(s);
    // Its first tick is gone, so it carries on with the one marked 2.
    expect(hp(s)[0]).toBe(before - 2);
  });

  test('Hurricane returns a Constant to the hand of whoever cast it', () => {
    let s = noRunes(table(['air/hurricane'], { foeHand: ['fire/overheat'] }));
    s = cast(pass(cast(pass(s), 'fire/overheat')), 'air/hurricane', { pick: 'fire/overheat' });
    expect(s.players[1]!.hand.map((c) => c.id)).toContain('fire/overheat');
  });
});

describe('choosing effects', () => {
  const facing = (hand: string[], foe: string) => {
    const s = noRunes(table(hand, { foeHand: [foe] }));
    return pass(cast(pass(s), foe));
  };

  test('healing stops at the starting Hit Points when they were changed', () => {
    const s = createGame([{ name: 'A', element: 'earth' }, { name: 'B', element: 'fire' }], 1, 50);
    expect(hp(s)).toEqual([50, 50]);
    const t = { ...table(['earth/seed-of-life', 'earth/seed-of-life']), maxHp: 50 };
    t.players[0]!.hp = 43;
    const once = cast(t, 'earth/seed-of-life');
    expect(hp(once)[0]).toBe(48);
    expect(hp(cast(once, 'earth/seed-of-life'))[0]).toBe(50);
  });

  test('starting Hit Points stay between 10 and 100', () => {
    expect([0, 9, 10, 57.4, 100, 999, NaN].map(startHp)).toEqual([10, 10, 10, 57, 100, 100, 30]);
  });

  test('healing stops at 30', () => {
    const s = table(['earth/seed-of-life', 'earth/seed-of-life']);
    s.players[0]!.hp = 23;
    const once = cast(s, 'earth/seed-of-life');
    expect(hp(once)[0]).toBe(28);
    expect(hp(cast(once, 'earth/seed-of-life'))[0]).toBe(30);
  });

  test('a card with two effects may leave the Constant alone', () => {
    const s = cast(facing(['air/gale-force'], 'fire/overheat'), 'air/gale-force');
    expect(inPlay(s)).toEqual(['fire/overheat']);
  });

  test('or skip the damage, but not both', () => {
    const s = facing(['air/gale-force'], 'water/waters-reflection');
    const after = cast(s, 'air/gale-force', { pick: 'water/waters-reflection', skip: [0] });
    expect(hp(after)).toEqual([30, 30]);
    expect(inPlay(after)).toEqual([]);
    expect(() => cast(s, 'air/gale-force', { skip: [0] })).toThrow(IllegalAction);
  });

  test('a card with one effect must do it', () => {
    const s = facing(['air/dissipation'], 'fire/flame-shield');
    expect(() => cast(s, 'air/dissipation')).toThrow(IllegalAction);
    expect(checkCast(table(['air/dissipation']), 0, 1000).ok).toBe(false);
  });

  test("Burst Blaze's damage to its caster is not optional", () => {
    expect(() => cast(table(['fire/burst-blaze']), 'fire/burst-blaze', { skip: [1] })).toThrow(IllegalAction);
  });
});

describe('level 3 spells', () => {
  test('Clash of Wind Dragons damages one player and heals another', () => {
    const before = table(['air/clash-of-wind-dragons']);
    before.players[0]!.hp = 10;
    const s = cast(before, 'air/clash-of-wind-dragons');
    expect(hp(s)).toEqual([20, 20]);
  });

  test('West Wind Dragon lets the target choose 3 discards, not itself', () => {
    let s = table(['air/west-wind-dragon']);
    s.players[0]!.discard = [1, 2, 3, 4].map((uid) => ({ uid, id: 'air/gust' }));
    s = cast(s, 'air/west-wind-dragon');
    expect(s.phase).toBe('recover');
    expect(() => apply(s, 0, { type: 'recover', cards: [1, 2, 1000] })).toThrow(IllegalAction);
    s = apply(s, 0, { type: 'recover', cards: [1, 2, 4] });
    expect(s.players[0]!.hand).toHaveLength(3);
    expect(s.phase).toBe('play');
  });

  test('What Lurks Beneath draws from the bottom, free for this turn only', () => {
    let s = noRunes(table(['water/what-lurks-beneath'], { runes: [3] }));
    const bottom = s.players[0]!.deck.slice(-3).map((c) => c.uid).reverse();
    s = cast(s, 'water/what-lurks-beneath');
    expect(s.players[0]!.hand.map((c) => c.uid)).toEqual(bottom);
    expect(s.players[0]!.hand.every((c) => castLevel(s, 0, c) === 0)).toBe(true);
    s = pass(s);
    expect(s.players[0]!.hand.some((c) => c.free)).toBe(false);
  });

  test('Tsunami hits for 10 and discards 3 at random', () => {
    const s = cast(table(['water/tsunami'], { foeHand: Array(5).fill('fire/ignite') }), 'water/tsunami');
    expect(hp(s)[1]).toBe(20);
    expect(s.players[1]!.hand).toHaveLength(2);
  });

  test('East Wind Dragon hits for 6 and discards 3 at random', () => {
    const s = cast(table(['air/east-wind-dragon'], { foeHand: Array(5).fill('fire/ignite') }), 'air/east-wind-dragon');
    expect(hp(s)[1]).toBe(24);
    expect(s.players[1]!.hand).toHaveLength(2);
  });

  test('Maelstrom hits for 5 once, when played', () => {
    const s = cast(noRunes(table(['water/maelstrom'])), 'water/maelstrom');
    expect(hp(s)[1]).toBe(25);
    expect(hp(pass(pass(s)))[1]).toBe(25);
  });
});

test('Spitfire hits the caster on about half of casts', () => {
  let self = 0;
  for (let seed = 0; seed < 400; seed++) {
    const s = cast(table(['fire/spitfire'], { seed }), 'fire/spitfire');
    expect(hp(s)[0]! + hp(s)[1]!).toBe(57);
    if (hp(s)[0] === 27) self++;
  }
  expect(self).toBeGreaterThan(160);
  expect(self).toBeLessThan(240);
});

describe('three and four players', () => {
  /** Seat 0 to play, everyone holding one level 3 Rune and an empty hand. */
  const group = (n: number, hand: string[]) => {
    let s = createGame(ELEMENTS.slice(0, n).map((element) => ({ name: element, element })), 5);
    s = apply(s, s.actor, { type: 'first', seat: 0 });
    for (let i = 0; i < n; i++) s = apply(s, i, { type: 'mulligan', cards: [] });
    s = apply(s, 0, { type: 'rune', slot: 0 });
    for (const p of s.players) {
      p.runes = [3, 3, 3, 3].map((level) => ({ level, depleted: false }));
      p.runePile = 0;
      p.hand = [];
    }
    s.players[0]!.hand = hand.map((id, i) => ({ uid: 1000 + i, id }));
    return s;
  };

  test('everyone after the first player gets two free Rune Taps', () => {
    let s = group(4, []);
    const free: number[] = [];
    for (let turn = 0; turn < 12; turn++) {
      if (freeTap(s, s.actor)) {
        free.push(s.actor);
        s = apply(s, s.actor, { type: 'tap', rune: null });
      }
      s = apply(s, s.actor, { type: 'end' });
    }
    expect(free).toEqual([1, 2, 3, 1, 2, 3]);
  });

  test('turns go around the table and skip fallen players', () => {
    let s = group(4, ['fire/burst-blaze']);
    s.players[1]!.hp = 6;
    s = cast(s, 'fire/burst-blaze', { targets: [1] });
    expect(s.players[1]!.out).toBe(true);
    expect(s.phase).toBe('play');
    const order = [];
    for (let i = 0; i < 4; i++) order.push((s = pass(s)).actor);
    expect(order).toEqual([2, 3, 0, 2]);
  });

  test('Raging Earth hits every opponent and nobody else', () => {
    expect(hp(cast(group(4, ['earth/raging-earth']), 'earth/raging-earth'))).toEqual([30, 26, 26, 26]);
  });

  test('area spells hit every opponent and need no target', () => {
    for (const [id, now, later] of [['water/tidal-wave', 26, 26], ['earth/rockslide', 27, 25], ['fire/fire-shower', 27, 24]] as const) {
      const s = cast(group(4, [id]), id);
      expect(hp(s)).toEqual([30, now, now, now]);
      expect(hp(passes(s, 4))).toEqual([30, later, later, later]);
    }
  });

  test('Earthquake hits one opponent, then its tick hits them all', () => {
    const s = cast(group(4, ['earth/earthquake']), 'earth/earthquake', { targets: [2] });
    expect(hp(s)).toEqual([30, 30, 25, 30]);
    expect(hp(passes(s, 4))).toEqual([30, 28, 23, 28]);
  });

  test('Earthquake stays for its tick when the player it was aimed at falls, but not when its caster does', () => {
    for (const early of [true, false]) {
      let s = group(4, ['earth/earthquake', 'fire/burst-blaze']);
      s.players[2]!.hp = early ? 5 : 11;
      s = cast(s, 'earth/earthquake', { targets: [2] });
      if (!early) s = cast(s, 'fire/burst-blaze', { targets: [2] });
      expect([s.players[2]!.out, inPlay(s)]).toEqual([true, ['earth/earthquake']]);
      const before = hp(s);
      s = passes(s, 3);
      expect(hp(s)).toEqual([before[0], 28, before[2], 28]);
    }
    let s = cast(group(4, ['earth/earthquake', 'fire/burst-blaze']), 'earth/earthquake', { targets: [2] });
    s.players[0]!.hp = 3;
    s = cast(s, 'fire/burst-blaze', { targets: [1] });
    expect(inPlay(s)).toEqual([]);
  });

  test("a fallen player's Constants leave play, and so do those aimed at them", () => {
    let s = group(3, ['fire/ignite', 'fire/burst-blaze']);
    s.constants.push({ uid: 1, id: 'fire/ignite', caster: 1, targets: [2], mod: 0, ticksLeft: 4, shield: 0, flipped: false });
    s = cast(s, 'fire/ignite', { targets: [1] });
    s.players[1]!.hp = 6;
    s = cast(s, 'fire/burst-blaze', { targets: [1] });
    expect(inPlay(s)).toEqual([]);
    expect(s.winner).toBeNull();
  });

  test('a player who cannot draw is out, and the rest play on', () => {
    const s = group(3, []);
    s.players[1]!.deck = [];
    const next = apply(s, 0, { type: 'end' });
    expect([next.players[1]!.out, next.actor, next.winner]).toEqual([true, 2, null]);
  });

  test('falling on your own turn passes it on', () => {
    const s = group(3, ['fire/burst-blaze']);
    s.players[0]!.hp = 3;
    const next = cast(s, 'fire/burst-blaze', { targets: [2] });
    expect([next.players[0]!.out, next.actor]).toEqual([true, 1]);
  });

  test('Reflect sends damage back to whoever dealt it', () => {
    let s = group(3, ['water/waters-reflection']);
    s = pass(pass(cast(s, 'water/waters-reflection')));
    s.players[2]!.hand = [{ uid: 1, id: 'earth/stone-spike' }];
    expect(hp(cast(s, 'earth/stone-spike', { targets: [0] }))).toEqual([30, 30, 26]);
  });
});

describe('2v2', () => {
  /** Seat 0 to play, partnered with seat 2, everyone holding only these cards. */
  const teams = (...hands: string[][]) => {
    let s = createGame(ELEMENTS.map((element) => ({ name: element, element })), 5, 30, true);
    s = apply(s, s.actor, { type: 'first', seat: 0 });
    for (let i = 0; i < 4; i++) s = apply(s, i, { type: 'mulligan', cards: [] });
    s = apply(s, 0, { type: 'rune', slot: 0 });
    s.players.forEach((p, i) => {
      p.runes = [3, 3, 3, 3].map((level) => ({ level, depleted: false }));
      p.runePile = 0;
      p.hand = (hands[i] ?? []).map((id, j) => ({ uid: 1000 + 100 * i + j, id }));
    });
    return s;
  };

  test('needs four players', () => {
    expect(() => createGame([{ name: 'A', element: 'air' }, { name: 'B', element: 'fire' }], 1, 30, true)).toThrow();
  });

  test('"all opponents" leaves the partner out, on play and on ticks', () => {
    const s = cast(teams(['fire/fire-shower']), 'fire/fire-shower');
    expect(hp(s)).toEqual([30, 27, 30, 27]);
    expect(hp(passes(s, 4))).toEqual([30, 24, 30, 24]);
  });

  test("Maelstrom leaves the partner's Constants alone", () => {
    let s = teams(['water/maelstrom']);
    for (const caster of [1, 2]) s.constants.push({ uid: caster, id: 'air/tailwind', caster, targets: [], mod: 0, ticksLeft: 4, shield: 1, flipped: false });
    s = passes(cast(s, 'water/maelstrom', { targets: [1] }), 4);
    expect(s.constants.filter((c) => c.id === 'air/tailwind').map((c) => c.ticksLeft)).toEqual([2, 3]);
  });

  test('a partner can be healed', () => {
    const s = teams(['earth/seed-of-life']);
    s.players[2]!.hp = 10;
    expect(hp(cast(s, 'earth/seed-of-life', { targets: [2] }))).toEqual([30, 30, 15, 30]);
  });

  test('West Wind Dragon on a partner lets them choose, then play goes on', () => {
    let s = teams(['air/west-wind-dragon']);
    s.players[2]!.discard = [{ uid: 1, id: 'fire/ignite' }];
    s = cast(s, 'air/west-wind-dragon', { targets: [2] });
    expect([s.phase, s.actor]).toEqual(['recover', 2]);
    s = apply(s, 2, { type: 'recover', cards: [1] });
    expect([s.phase, s.actor, s.players[2]!.hand.length]).toEqual(['play', 0, 1]);
  });

  test('a team wins when both opponents are out, even with a partner down', () => {
    let s = teams(['fire/burst-blaze', 'air/wind-whip']);
    s.players[1]!.hp = 6;
    s.players[3]!.hp = 4;
    s.players[2]!.out = true;
    s = cast(s, 'fire/burst-blaze', { targets: [1] });
    expect(s.winner).toBeNull();
    s = cast(s, 'air/wind-whip', { targets: [3] });
    expect([s.phase, s.winner]).toEqual(['over', 0]);
    expect(s.log!.at(-1)!.text).toBe('{0} and {2} won the match');
  });

  test('falling to your own spell still wins if it takes out the last opponent', () => {
    let s = teams(['fire/burst-blaze']);
    s.players[0]!.hp = 3;
    s.players[1]!.hp = 6;
    s.players[3]!.out = true;
    s = cast(s, 'fire/burst-blaze', { targets: [1] });
    expect(s.winner).toBe(2);
  });

  test('a bot heals its partner when they need it more', () => {
    const s = teams(['earth/seed-of-life']);
    s.players[2]!.hp = 3;
    s.players[0]!.hp = 25;
    s.tapped = s.cycled = true;
    expect(chooseAction(s, () => 0.5)).toMatchObject({ type: 'cast', targets: [2] });
  });
});

describe('whole matches', () => {
  const run = (elements: Element[], seed: number, teams = false) => {
    let s = createGame(elements.map((element) => ({ name: element, element })), seed, 30, teams);
    for (let steps = 0; s.phase !== 'over'; steps++) {
      expect(steps).toBeLessThan(3000);
      s = apply(s, s.actor, chooseAction(s));
      s = JSON.parse(JSON.stringify(s)) as GameState;
      const cards = [...s.players.flatMap((p) => [...p.deck, ...p.hand, ...p.discard]), ...s.constants].map((c) => c.uid);
      expect(new Set(cards).size).toBe(30 * elements.length);
      expect(cards).toHaveLength(30 * elements.length);
    }
    return s;
  };
  test.each(ELEMENTS.flatMap((a) => ELEMENTS.map((b) => [a, b] as const)))('bots finish %s against %s', (a, b) => {
    expect(run([a, b], 7).winner).not.toBeNull();
  }, 30_000);
  test.each([3, 4])('bots finish matches with %i players', (n) => {
    for (let seed = 1; seed <= 3; seed++) expect(run(ELEMENTS.slice(0, n), seed).winner).not.toBeNull();
  }, 60_000);
  test('bots finish 2v2 matches, and one whole team is out', () => {
    for (let seed = 1; seed <= 3; seed++) {
      const s = run(ELEMENTS, seed, true);
      expect(s.players[0]!.out && s.players[2]!.out).not.toBe(s.players[1]!.out && s.players[3]!.out);
    }
  }, 60_000);
});
