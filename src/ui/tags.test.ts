import { expect, test } from 'vitest';
import { cardDef, CARDS } from '../game/cards';
import type { Constant } from '../game/engine';
import { cardTags, constantTag } from './tags';

const constant = (id: string, more: Partial<Constant> = {}): Constant =>
  ({ uid: 1, id, caster: 0, targets: [], mod: 0, ticksLeft: null, shield: 0, flipped: false, ...more });

test('every card in the game has a tag for the hand', () => {
  for (const def of CARDS.values()) expect(cardTags(def), def.id).not.toHaveLength(0);
});

test('every Constant has a tag for the table', () => {
  for (const def of CARDS.values()) {
    if (def.ticks === undefined) continue;
    const ticksLeft = def.ticks === 'open' ? null : def.ticks;
    expect(constantTag(constant(def.id, { ticksLeft })), def.id).not.toBeNull();
  }
});

test('a Constant shows its next tick, with any change to it', () => {
  expect(constantTag(constant('earth/rockslide', { ticksLeft: 2 }))?.text).toBe('−2');
  expect(constantTag(constant('earth/rockslide', { ticksLeft: 1 }))?.text).toBe('−1');
  expect(constantTag(constant('fire/fire-shower', { ticksLeft: 2, mod: 3 }))?.text).toBe('−6');
});

test('a shield shows what it has left', () => {
  expect(constantTag(constant('fire/flame-shield', { shield: 4 }))?.text).toBe('Block 4');
});

test('a card shows what playing it does', () => {
  expect(cardTags(cardDef('air/gale-force')).map((t) => t.text)).toEqual(['−7', 'Destroy']);
  expect(cardTags(cardDef('water/maelstrom')).map((t) => t.text)).toEqual(['−5', 'Ticks −1']);
});
